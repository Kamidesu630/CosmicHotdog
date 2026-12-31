import { BlockInputEvents, Color, EventTouch, Graphics, Label, Node, Sprite, UITransform } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { RewardAdType } from './rewardAdPopUpWindow';
import type { LobbyPage } from './lobbyPage';

/** 五页共享同一显示规则。体力恢复只由常驻大厅驱动。 */
export class LobbyHud {
    /** 换页动画期间新旧两页都需要刷新。 */
    private static readonly visible = new Set<LobbyHud>();
    /** 最近一次大厅计时结果，子页打开时直接展示。 */
    private static countdown = '';
    /** 现有军事界面切图。 */
    static readonly frames = ['avatar','airborne_face','marine_face','coin','energy','bar','plus','lock'];
    /** 顶栏容器，以屏幕上边中点为原点。 */
    readonly root = new Node('lobbyHud');
    /** 当前账号字段。 */
    private readonly gold: Label;
    private readonly stamina: Label;
    private readonly time: Label;
    private readonly nickname: Label;
    private readonly level: Label;
    private readonly face: Sprite;
    /** 唯一的两项获取入口。 */
    private readonly rewards: Node[] = [];
    /** 交易失败后不再打开获取入口。 */
    private frozen = false;
    /** 头像热区，仅大厅沿用原头像选择。 */
    readonly avatar: Node;

    constructor(private readonly page: LobbyPage, home: boolean) {
        this.root.layer = page.root.layer;
        page.root.addChild(this.root);
        this.root.addComponent(UITransform).setContentSize(750,108);
        this.root.getComponent(UITransform).setAnchorPoint(0.5,1);
        this.root.addComponent(BlockInputEvents);
        /** 深色底板与分隔线。 */
        const bg = this.root.addComponent(Graphics);
        bg.fillColor = new Color(6,17,33,248);
        bg.rect(-375,-108,750,108);
        bg.fill();
        bg.fillColor = new Color(77,105,137);
        bg.rect(-375,-108,750,2);
        bg.fill();
        this.face = this.image('airborne_face',64,53,74,74);
        this.avatar = this.image('avatar',64,53,94,94).node;
        this.nickname = this.label('nickname',228,31,217,27);
        this.level = this.label('level',228,76,217,24);
        this.level.color = new Color(255,211,101);
        for (let i=0;i<2;i++) {
            /** 金币与体力各占一行。 */
            const y = 27 + i*52;
            this.image('bar',527,y,371,44).type = Sprite.Type.SLICED;
            this.image(i ? 'energy' : 'coin',375,y,37,37);
            /** 触控区与相邻的加号不重叠。 */
            const plus = this.image('plus',696,y,51,51).node;
            this.rewards.push(plus);
            plus.on(Node.EventType.TOUCH_END,(event: EventTouch)=>{
                if (event.getUILocation().subtract(event.getUIStartLocation()).length() > 15) return;
                this.openReward(i === 0);
            });
        }
        this.label('currency',430,27,68,22).string = '金币';
        this.gold = this.label('gold',563,27,193,26);
        // 大厅原余额槽指向共享显示，保留通过原图层读取的接口。
        if (home) page.layers[11] = this.gold.node;
        this.stamina = this.label('physical',475,79,150,24);
        this.time = this.label('countdown',607,79,113,21);
        this.time.color = new Color(255,211,101);
        if (home) LobbyHud.countdown = '';
        LobbyHud.visible.add(this);
        this.root.once(Node.EventType.NODE_DESTROYED,()=>LobbyHud.visible.delete(this));
        this.refresh();
    }

    /** 顶栏内的固定坐标，页面缩放由 LobbyPage 处理。 */
    private node(name: string,x: number,y: number,w: number,h: number) {
        /** 显示节点。 */
        const child = new Node(name);
        child.layer = this.root.layer;
        this.root.addChild(child);
        child.setPosition(x-375,-y);
        child.addComponent(UITransform).setContentSize(w,h);
        return child;
    }

    private image(id: string,x: number,y: number,w: number,h: number) {
        /** 复用各页资源包的同名切图。 */
        const sprite = this.node(id,x,y,w,h).addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this.page.frame(id);
        return sprite;
    }

    private label(id: string,x: number,y: number,w: number,size: number) {
        /** 长昵称或大额余额完整缩放到固定宽度。 */
        const label = this.node(id,x,y,w,42).addComponent(Label);
        label.overflow = Label.Overflow.SHRINK;
        label.enableWrapText = false;
        label.fontSize = size;
        label.lineHeight = size+5;
        label.isBold = true;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        return label;
    }

    /** 统一刷新资料与钱包，不修改账号。 */
    refresh() {
        /** 已授权资料与当前玩家。 */
        const profile = app.iaaMgr.getAuthorizedUserProfile();
        const user = app.userModel;
        this.nickname.string = profile === null ? '幸存者' : Array.from(profile.nickname).slice(0,9).join('');
        this.level.string = 'Lv.' + user.level;
        this.face.spriteFrame = this.page.frame(user.displayHeroId === 1 ? 'airborne_face' : 'marine_face');
        this.gold.string = this.frozen || user.trainingWriteBlocked ? '待核对' : String(user.gold);
        this.stamina.string = user.physical.physical + '/' + user.physical.maxPhysical;
        this.time.string = LobbyHud.countdown;
        for (const plus of this.rewards) plus.active = !this.frozen && !user.trainingWriteBlocked;
    }

    /** 训练回执不明时所有已挂载页同步停用，禁止显示未核对的金额。 */
    freeze() {
        this.frozen = true;
        for (const hud of LobbyHud.visible) hud.refresh();
    }

    /** 大厅唯一计时器输出。新开子页本身不调时间服务。 */
    static text(field: 'physical'|'time',value: string) {
        if (field === 'time') LobbyHud.countdown = value;
        for (const hud of LobbyHud.visible) {
            if (field === 'time') hud.time.string = value;
            else hud.stamina.string = value;
        }
    }

    /** 两种奖励弹窗和商店的同币入口共享加载锁。 */
    opening = false;

    async openReward(gold: boolean) {
        if (this.opening || this.page.isSwitching || this.frozen || app.userModel.trainingWriteBlocked) return;
        app.audioMgr.playClickClip();
        this.opening = true;
        try {
            await app.uiMgr.showUniqueWindow(gold ? AppEventType.GAME_GET_GOLD_WINDOW : AppEventType.GAME_GET_PHYSICAL_WINDOW,
                { rewardType:gold ? RewardAdType.GOLD : RewardAdType.PHYSICAL, goldFrame:gold ? this.page.frame('coin') : undefined });
        } catch (error) {
            console.warn('[大厅] 奖励入口打开失败',error);
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW,'加载失败，请重试');
        } finally {
            this.opening = false;
        }
    }
}
