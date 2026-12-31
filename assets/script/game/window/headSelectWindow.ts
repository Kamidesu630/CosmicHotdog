import { _decorator, Color, instantiate, isValid, Label, Layout, Node, Prefab, Sprite, SpriteFrame, UITransform } from 'cc';
import { LobbyEquipmentSkin } from './equipPopWindow';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { HeroRuntime } from '../../cfg/heroRuntimeData';
const { ccclass } = _decorator;

@ccclass('HeadSelectWindow')
export class HeadSelectWindow extends CommonPopupWindow {
    /** 仅用于本窗实例的大厅皮肤 */
    private readonly _skin = new LobbyEquipmentSkin();
    /** 头像列表容器 */
    private _heroHeadLayoutNode: Node = null;

    /** 头像项预制体 */
    private _heroHeadPrefab: Prefab = null;

    /** 英雄头像项索引 */
    private _heroHeadNodeMap: Map<number, Node> = new Map();

    /** 头像资源刷新序号 */
    private _heroHeadRefreshVersion: number = 0;

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['layout'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    private async addListener() {
        this._heroHeadLayoutNode = this.views['layout'];
        /** 小窗底板与头像边框共用同次资源加载 */
        const style = this._skin.load(['panel', 'title', 'tile', 'tile_on', 'btn_gold', 'btn_dark']);
        /** 保留通用弹窗的关闭和外围点击 */
        const background = await this.spawnWindowBg('选择展示角色', 'prefab/windowMinBg_1');
        if (!background || this.isClosing) return;
        for (const sprite of background.getComponentsInChildren(Sprite)) sprite.spriteFrame = null;
        /** 原关闭按钮的热点不变 */
        const close = background.getChildByName('close').getChildByName('btn');
        this._skin.text(close, 'cross', '×', 52).getComponent(Label).color = Color.WHITE;
        await style;
        if (!isValid(this.node, true) || this.isClosing) return;
        this._skin.image(close.getChildByName('img'), 'btn_dark', 82, 82);
        /** 上锚点对应原两片拦截层顶部 */
        const panel = background.getChildByName('bg_2');
        panel.setPosition(0, 304);
        this._skin.image(panel, 'panel', 680, 536);
        /** 标题与选择范围说明 */
        const title = background.getChildByName('title');
        this._skin.image(title, 'title', 420, 100);
        title.getChildByName('titleTxt').getComponent(Label).color = new Color(255, 219, 101);
        this._skin.text(background, 'scope', '仅更换展示角色，不改变出战与配装', 26).setPosition(0, 163);
        this.initializeHeroHeadList();
    }

    /** 初始化已解锁英雄头像列表 */
    private async initializeHeroHeadList() {
        /** 本次头像资源刷新序号 */
        const refreshVersion = ++this._heroHeadRefreshVersion;
        await app.heroRuntimeData.ensureInitialized();
        /** 英雄头像项预制体 */
        const heroHeadPrefab = await app.loadResMgr.loadAsset<Prefab>('prefab/heroHead', Prefab, 'common');
        if (!this.isHeroHeadRefreshValid(refreshVersion)) {
            return;
        }
        this._heroHeadPrefab = heroHeadPrefab;
        await this.buildHeroHeadList(refreshVersion);
    }

    /** 创建已解锁英雄的头像项 */
    private async buildHeroHeadList(refreshVersion: number) {
        this._heroHeadLayoutNode.destroyAllChildren();
        this._heroHeadNodeMap.clear();

        /** 全部英雄运行时列表 */
        const heroRuntimeList = Array.from(app.heroRuntimeData.heroRuntimeMap.values());
        heroRuntimeList.sort((left, right) => left.heroId - right.heroId);
        /** 单人和双人均在面板内居中，未解锁角色不创建点击项 */
        const layout = this._heroHeadLayoutNode.getComponent(Layout);
        layout.spacingX = 58;
        this._heroHeadLayoutNode.setPosition(0, -16);
        this._heroHeadLayoutNode.getComponent(UITransform).setContentSize(480, 160);
        /** 头像加载任务列表 */
        const loadTaskList: Promise<void>[] = [];
        for (let i = 0; i < heroRuntimeList.length; i++) {
            /** 当前英雄运行时数据 */
            const heroRuntime = heroRuntimeList[i];
            if (!app.heroDataSystem.isHeroUnlocked(heroRuntime.heroId)) {
                continue;
            }
            /** 当前英雄头像项 */
            const heroHeadNode = instantiate(this._heroHeadPrefab);
            heroHeadNode.getComponent(UITransform).setContentSize(160, 160);
            this._skin.image(heroHeadNode.getChildByName('bg'), 'tile', 160, 160);
            /** 选中框置于头像下方，避免挡住角色 */
            const selected = heroHeadNode.getChildByName('scele');
            selected.setSiblingIndex(1);
            selected.setPosition(0, 0);
            this._skin.image(selected, 'tile_on', 160, 160);
            /** 头像原资源到达前不展示预制体占位图 */
            const face = heroHeadNode.getChildByName('head');
            face.getComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
            face.getComponent(Sprite).spriteFrame = null;
            face.getComponent(UITransform).setContentSize(126, 126);
            /** 展示状态与原表角色名称 */
            const status = heroHeadNode.getChildByName('stats');
            status.setPosition(0, -136);
            this._skin.image(status, 'btn_gold', 134, 44);
            /** 姓名与展示标志区分层次 */
            const name = this._skin.text(heroHeadNode, 'heroName', heroRuntime.name, 26);
            name.setPosition(0, -97);
            name.getComponent(Label).color = Color.WHITE;
            this._heroHeadLayoutNode.addChild(heroHeadNode);
            this._heroHeadNodeMap.set(heroRuntime.heroId, heroHeadNode);
            this.bindClickEvent(heroHeadNode, () => {
                this.selectDisplayHero(heroRuntime.heroId);
            });
            loadTaskList.push(this.loadHeroHeadSprite(heroHeadNode, heroRuntime, refreshVersion));
        }
        layout.paddingLeft = this._heroHeadNodeMap.size === 1 ? 160 : 51;
        this.refreshHeroHeadState();
        await Promise.all(loadTaskList);
    }

    /** 加载单个头像项的角色头像 */
    private async loadHeroHeadSprite(heroHeadNode: Node, heroRuntime: HeroRuntime, refreshVersion: number) {
        /** 角色头像资源 */
        const heroHeadSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            (heroRuntime.heroId === 1 ? 'airborne_face' : 'marine_face') + '/spriteFrame',
            SpriteFrame,
            'lobbyArt',
        );
        if (!this.isHeroHeadRefreshValid(refreshVersion) || !isValid(heroHeadNode, true)) {
            return;
        }
        heroHeadNode.getChildByName('head').getComponent(Sprite).spriteFrame = heroHeadSpriteFrame;
    }

    /** 选择启动页展示英雄 */
    private selectDisplayHero(heroId: number) {
        app.userModel.displayHeroId = heroId;
        this.closeSelf();
    }

    /** 刷新头像选中与展示状态 */
    private refreshHeroHeadState() {
        for (const [heroId, heroHeadNode] of this._heroHeadNodeMap) {
            /** 当前展示状态与出战状态相互独立 */
            const isDisplaying = heroId === app.userModel.displayHeroId;
            heroHeadNode.getChildByName('scele').active = isDisplaying;
            /** 展示状态文本 */
            const displayStateLabel = heroHeadNode.getChildByName('stats').getChildByName('txt').getComponent(Label);
            displayStateLabel.enableOutline = false;
            displayStateLabel.color = new Color(40, 26, 10);
            displayStateLabel.fontSize = 23;
            displayStateLabel.string = '展示中';
            heroHeadNode.getChildByName('stats').active = isDisplaying;
        }
    }

    /** 判断头像资源刷新是否仍有效 */
    private isHeroHeadRefreshValid(refreshVersion: number) {
        return this._heroHeadRefreshVersion === refreshVersion && isValid(this.node, true);
    }
}
