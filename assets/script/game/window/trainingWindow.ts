import { _decorator, Color, EventTouch, Graphics, isValid, Label, Node, Sprite, SpriteFrame, UITransform, Vec3, view } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BaseWindow } from '../../framework/base/baseWindow';
import type { TrainingQuote } from '../../model/trainingModel';
import type { TalentType } from '../../model/talentData';
import { LobbyPage } from './lobbyPage';
import { info, routes, TrainingPanel, type Layer } from './trainingPanel';

/** 使用大厅页面现有九宫切图。 */
const sliced = new Set(['frame','panel','bar','btn_gold','btn_gray']);

/** 训练区域复用正式预制体，公共顶栏和底栏由 LobbyPage 挂载。 */
@_decorator.ccclass('TrainingWindow')
export class TrainingWindow extends BaseWindow {
    /** 只记住本次运行的浏览路线，重启不写入账号。 */
    private static lastRoute = routes[0];
    /** 军事底板及原生底栏。 */
    private page: LobbyPage;
    /** 本页唯一交互状态。 */
    private panel: TrainingPanel;
    /** 多页共用的小图标。 */
    private readonly extra = new Map<string, SpriteFrame>();
    /** 不同渲染组件按顺序复用，切换路线不重复创建整页。 */
    private readonly pool = { text: [] as Node[], rect: [] as Node[], sprite: [] as Node[] };
    /** 页内接收触摸的区域不覆盖底栏。 */
    private content: Node;
    /** 手势开始时的目标与报价。 */
    private press: { id: number; target: string; x: number; y: number; quote: TrainingQuote | null; moved: boolean } | null = null;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    private addListener() {
        this.uiReady = this.mount();
    }

    private async mount() {
        /** 复用原预制体、背景和五个真实导航事件。 */
        const page = await LobbyPage.mount(this, '04_Talent');
        if (!isValid(this.node, true) || this.isClosing) return false;
        this.page = page;
        for (let i=2; i<120; i++) page.layers[i].active = false;
        // 底栏名称由 LobbyPage 统一设置。
        await Promise.all(['btn_dark'].map(async id => {
            this.extra.set(id, await app.loadResMgr.loadAsset<SpriteFrame>(id + '/spriteFrame', SpriteFrame, 'lobbyArt'));
        }));
        if (!isValid(this.node,true) || this.isClosing) return false;
        try {
            this.panel = new TrainingPanel(app.userModel.trainingSource);
            this.panel.route = TrainingWindow.lastRoute;
            this.panel.locate();
        } catch (error) {
            console.warn('[战术训练] 账号读取失败', error);
            page.hud.freeze();
            page.layers[5].active = true;
            page.layers[5].setPosition(-309,494);
            page.layers[4].active = true;
            page.layers[4].setPosition(0,0);
            page.layers[4].getComponent(UITransform).width = 665;
            page.text(4,'账号待核对 · 请重启后再试');
            return true;
        }
        this.content = new Node('trainingContent');
        this.content.layer = page.root.layer;
        page.root.addChild(this.content);
        this.content.addComponent(UITransform);
        this.content.on(Node.EventType.TOUCH_START, this.begin, this);
        this.content.on(Node.EventType.TOUCH_MOVE, this.movePress, this);
        this.content.on(Node.EventType.TOUCH_END, this.end, this);
        this.content.on(Node.EventType.TOUCH_CANCEL, this.cancelPress, this);
        page.root.on(Node.EventType.TOUCH_START, this.guardNavigation, this, true);
        page.root.on(Node.EventType.TOUCH_END, this.guardNavigation, this, true);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.refresh, this);
        view.on('canvas-resize', this.resizePanel, this);
        this.renderPanel();
        return true;
    }

    protected onDestroy() {
        view.off('canvas-resize', this.resizePanel, this);
        super.onDestroy();
    }

    private resizePanel() {
        this.press = null;
        this.renderPanel();
    }

    /** 底栏与交易共享互斥边界，另一指切页即撤销尚未抬起的购买。 */
    private guardNavigation(event: EventTouch) {
        if (event.target === this.content) return;
        this.press = null;
        if (this.panel.busy) event.propagationStopped = true;
    }

    private refresh() {
        if (this.panel.busy || this.panel.frozen || this.isClosing) return;
        try {
            this.panel.refresh();
        } catch (error) {
            this.panel.freeze(error);
        }
        this.renderPanel();
    }

    private renderPanel() {
        /** 版心与 LobbyPage 相同，短屏等比缩放，长屏将额外高度分给内容。 */
        const height = view.getVisibleSize().height / this.page.root.scale.y;
        if (this.panel.frozen) this.page.hud.freeze();
        this.panel.draw(height);
        this.content.setPosition(0,26);
        this.content.getComponent(UITransform).setContentSize(750,height-268);
        /** 仅按本次需要启用图层，未用尾节点不响应或渲染。 */
        const used = { text:0, rect:0, sprite:0 };
        this.panel.layers.forEach((layer,index) => {
            /** 同类组件复用队列。 */
            const nodes = this.pool[layer.type];
            /** 该类型下一可用位置。 */
            const slot = used[layer.type]++;
            if (slot === nodes.length) {
                /** 首次使用此序号时创建组件。 */
                const child = new Node(layer.type);
                child.layer = this.content.layer;
                this.content.addChild(child);
                child.addComponent(UITransform);
                if (layer.type === 'text') {
                    /** 文字组件只在首次分配时初始化。 */
                    const label = child.addComponent(Label);
                    label.overflow = Label.Overflow.SHRINK;
                    label.enableWrapText = false;
                    label.verticalAlign = Label.VerticalAlign.CENTER;
                    label.isBold = true;
                } else if (layer.type === 'sprite') {
                    child.addComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
                } else child.addComponent(Graphics);
                nodes.push(child);
            }
            /** 当前绘制节点。 */
            const child = nodes[slot];
            child.active = true;
            if (child.getSiblingIndex() !== index) child.setSiblingIndex(index);
            this.paint(child, layer);
        });
        for (const kind of ['text','rect','sprite'] as const) {
            for (let i=used[kind];i<this.pool[kind].length;i++) this.pool[kind][i].active = false;
        }
    }

    private paint(child: Node, layer: Layer) {
        /** 左上角坐标转为当前内容区的中心坐标。 */
        const ui = child.getComponent(UITransform);
        /** 图层相对内容区的纵坐标。 */
        const top = this.panel.height / 2 - this.content.position.y - layer.y;
        if (layer.type === 'text') {
            /** 本层复用的文字组件。 */
            const label = child.getComponent(Label);
            /** 水平对齐与锚点同步。 */
            const align = {left:0,center:1,right:2}[layer.align];
            ui.setAnchorPoint(align/2,0.5);
            ui.setContentSize(layer.w,Math.ceil(layer.size*1.5));
            child.setPosition(layer.x-375,top);
            label.horizontalAlign = align;
            label.fontSize = layer.size;
            label.lineHeight = Math.ceil(layer.size*1.2);
            label.color = new Color().fromHEX(layer.color);
            label.string = layer.id;
        } else if (layer.type === 'sprite') {
            /** 复用的军事切图。 */
            const sprite = child.getComponent(Sprite);
            sprite.type = sliced.has(layer.id) ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
            sprite.spriteFrame = this.extra.has(layer.id) ? this.extra.get(layer.id) : this.page.frame(layer.id);
            ui.setContentSize(layer.w,layer.h);
            child.setPosition(layer.x+layer.w/2-375,top-layer.h/2);
        } else {
            /** 进度条和遮罩绘制组件。 */
            const g = child.getComponent(Graphics);
            g.clear();
            if (!layer.w) return;
            child.setPosition(layer.x-375,top-layer.h);
            g.fillColor = new Color().fromHEX(layer.color);
            g.rect(0,0,layer.w,layer.h);
            g.fill();
        }
    }

    private point(event: EventTouch) {
        /** 使用实际根节点变换，兼容长屏及窗口动画。 */
        const pos = event.getUILocation();
        /** 页面本地坐标。 */
        const local = this.page.root.getComponent(UITransform).convertToNodeSpaceAR(new Vec3(pos.x,pos.y));
        return { x: local.x+375, y:this.panel.height/2-local.y };
    }

    private targetAt(x: number, y: number) {
        for (const hit of this.panel.hits) {
            if (x>=hit.x && x<hit.x+hit.w && y>=hit.y && y<hit.y+hit.h) return hit.id;
        }
        return '';
    }

    private begin(event: EventTouch) {
        if (this.isClosing || this.press || this.panel.busy || this.page.isSwitching) return;
        /** 报价在按下时固定；回执期间按下不能在回执结束后买入。 */
        const {x,y} = this.point(event);
        /** 按下时命中的操作。 */
        const target = this.targetAt(x,y);
        this.press = {id:event.getID(),target,x,y,quote:target==='buy'?this.panel.quote:null,moved:false};
    }

    private movePress(event: EventTouch) {
        if (!this.press || this.press.id !== event.getID()) return;
        const {x,y} = this.point(event);
        if (Math.hypot(x-this.press.x,y-this.press.y)>16) this.press.moved = true;
    }

    private cancelPress(event: EventTouch) {
        if (this.press && this.press.id === event.getID()) this.press = null;
    }

    private end(event: EventTouch) {
        /** 多点及拖动取消不得落到购买入口。 */
        const start = this.press;
        if (!start || start.id !== event.getID()) return;
        this.press = null;
        if (this.isClosing || this.panel.busy || this.page.isSwitching) return;
        const {x,y} = this.point(event);
        /** 判断横滑与拖离。 */
        const dx = x-start.x, dy = y-start.y;
        /** 只响应按下时选中的目标。 */
        const id = start.target;
        if (start.moved || Math.hypot(dx,dy)>16) {
            if ((id==='rail'||id.startsWith('rank')) && Math.abs(dx)>Math.max(35,Math.abs(dy))) {
                this.panel.scroll(-Math.sign(dx)*Math.max(1,Math.round(Math.abs(dx)/132)));
                this.renderPanel();
            }
            return;
        }
        if (!id || this.targetAt(x,y)!==id) return;
        if (id==='back') return this.closeSelf();
        if (id==='buy') {
            if (start.quote) this.purchase(start.quote);
            return;
        }
        if (id.startsWith('stat:')) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW,info[id.slice(5) as TalentType][2]);
            return;
        }
        this.panel.message = '';
        if (id.startsWith('route')) {
            this.panel.route = routes[Number(id.slice(5))];
            TrainingWindow.lastRoute = this.panel.route;
        }
        if (id.startsWith('rank')) this.panel.rank = Number(id.slice(4));
        else if (id!=='rail') this.panel.locate();
        this.renderPanel();
    }

    private async purchase(quote: TrainingQuote) {
        /** 只依据账号返回值发布成功，窗口已关闭时不操作场景。 */
        const result = this.panel.submit(quote);
        this.renderPanel();
        await result;
        if (!isValid(this.node,true) || this.isClosing) return;
        this.renderPanel();
        if (this.panel.receipt) {
            this.scheduleOnce(() => {
                this.panel.receipt = false;
                this.refresh();
            },0.75);
            app.audioMgr.playUpgradeEffectClip();
        }
    }
}
