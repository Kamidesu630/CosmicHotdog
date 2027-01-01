import { Color, EventTouch, isValid, JsonAsset, Label, Mask, Node, Sprite, SpriteFrame, UITransform, view, tween, Tween, UIOpacity } from 'cc';
import app from '../../app';
import { LobbyHud } from './lobbyHud';
import { AppEventType } from '../../appEventType';
import { BaseWindow } from '../../framework/base/baseWindow';

/** 交付文件以左上为原点，文字坐标指向对齐边的垂直中心。 */
interface Layer {
    type: 'sprite' | 'text';
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    mode: 'cover' | 'contain' | 'stretch';
    angle: number;
    slice: number;
    opacity: number;
    text: string;
    align: 'left' | 'center' | 'right';
    max: number;
    size: number;
    color: string;
    stroke: number;
}

/** 底栏从左到右，中间一项回到常驻大厅。 */
const tabs = ['05_Shop', '02_Equipment', '01_Home', '03_Character', '04_Talent'];
/** 仅保留会话内的浏览选择，不写入出战存档。 */
export class LobbyPage {
    /** 大厅引导和全部底栏共用的已通关门槛。 */
    static readonly unlock = {hero:3,stats:2};
    /** 开发试用只放行入口，不改变账号进度或引导门槛。 */
    static isLocked(mapId: number) {
        return app.developmentAccess !== true && app.userModel.highestClearedMapId < mapId;
    }
    /** 顶栏展示与触控。 */
    hud: LobbyHud;
    /** 当前浏览的角色，零表示尚未选择 */
    static heroId = 0;
    /** 居中的设计画布 */
    root: Node;
    /** 按交付布局的绘制顺序索引 */
    readonly layers: Node[] = [];
    /** 本页包含的静态和动态切图 */
    private readonly frames = new Map<string, SpriteFrame>();
    /** 切页仅替换内容，常驻大厅由原窗口生命周期管理。 */
    private static home: LobbyPage;
    /** 在目标首屏就绪后，按窗口取回已挂载的页面。 */
    private static readonly pages = new WeakMap<BaseWindow, LobbyPage>();
    /** 保持在原捕获链内，不越过引导层和真正的弹窗。 */
    private navigation: Node;
    /** 正在加载的页签；负数表示空闲。 */
    private pending = -1;
    /** 仅最新一次点击有权提交页面。 */
    private version = 0;
    /** 底栏面板索引。 */
    private nav: number;
    /** 内容淡入层，不包含背景、顶栏和底栏。 */
    private fade: UIOpacity;
    /** 交易窗口在目标页加载完成前禁止接收新的购买手势。 */
    get isSwitching() { return this.pending >= 0 || this.opening || this.hud.opening; }
    /** 大厅独立窗口加载中。 */
    opening = false;

    static async load(name: string) {
        /** 当前页面实例 */
        const page = new LobbyPage();

        /** 布局和动态贴图清单 */
        const asset = await app.loadResMgr.loadAsset<JsonAsset>(name, JsonAsset, 'lobbyArt');
        /** 图层顺序与该页需要的图片名 */
        const layout = asset.json as { frames: string[], layers: Layer[] };
        await Promise.all(Array.from(new Set([...layout.frames,...LobbyHud.frames])).map(async id => {
            page.frames.set(id, await app.loadResMgr.loadAsset<SpriteFrame>(id + '/spriteFrame', SpriteFrame, 'lobbyArt'));
        }));
        return { page, layout };
    }

    static async mount(owner: BaseWindow, name: string) {
        owner.node.children.forEach(child => child.active = false);
        /** 只在挂载时创建场景节点 */
        const { page, layout } = await LobbyPage.load(name);
        if (!isValid(owner.node, true)) return page;
        page.root = new Node('lobbyPage');
        page.root.layer = owner.node.layer;
        page.root.addComponent(UITransform).setContentSize(750, 1334);
        owner.node.addChild(page.root);
        layout.layers.forEach(layer => page.add(layer));
        /** 底栏起点取最后一个面板，避免误用列表内的图标 */
        const nav = layout.layers.map(layer => layer.id).lastIndexOf('panel');
        page.nav = nav;
        page.navigation = new Node('lobbyNavigation');
        page.navigation.layer = page.root.layer;
        page.navigation.addComponent(UITransform).setContentSize(750,1334);
        page.root.addChild(page.navigation);
        for (const layer of page.layers.slice(nav)) layer.setParent(page.navigation);
        LobbyPage.pages.set(owner,page);
        // 五页共用底栏，第五项统一使用正式名称。
        page.text(nav + 15, '训练');
        /** 顶栏固定在屏幕上沿，保留各业务页面的原图层索引。 */
        const home = name === '01_Home';
        if (home) {
            for (let index=2;index<=17;index++) page.layers[index].active = false;
        }
        page.hud = new LobbyHud(page,home);
        // 在目标按钮执行前拦截跨页和未决账号写入，保留训练页退出。
        page.root.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
            if (owner.isClosing || page.opening || page.hud.opening
                || (page.pending >= 0 && event.target.parent !== page.navigation)) {
                event.propagationStopped = true;
                return;
            }
            if (!app.userModel.trainingWriteBlocked) return;
            if (!home && event.target === page.layers[nav+7]) return;
            if (name === '04_Talent' && (event.target === page.layers[5] || event.target.name === 'trainingContent')) return;
            event.propagationStopped = true;
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW,'账号待核对，请重启后再试');
        }, owner, true);
        /** 导航锁只控制显示，点击仍可查看具体解锁关卡。 */
        const locks = [3,4].map(index=>{
            /** 页签切图和右上锁标。 */
            const icon = page.layers[nav+2+3*index].getComponent(Sprite);
            const badge = new Node('navLock');
            badge.layer = page.root.layer;
            page.layers[nav+1+3*index].addChild(badge);
            badge.setPosition(40,38);
            badge.addComponent(UITransform).setContentSize(35,35);
            const lock = badge.addComponent(Sprite);
            lock.sizeMode = Sprite.SizeMode.CUSTOM;
            lock.spriteFrame = page.frame('lock');
            return {icon,badge,index};
        });
        /** 挂载时和关卡进度变化时同步，监听随窗口释放。 */
        const refresh = () => {
            page.hud.refresh();
            for (const {icon,badge,index} of locks) {
                badge.active = LobbyPage.isLocked(LobbyPage.unlockMap(index));
                icon.grayscale = badge.active;
            }
        };
        refresh();
        for (const event of [AppEventType.GAME_UPDATE_GOLD,AppEventType.UPDATE_LEVEL_RECORD_EVENT,
            AppEventType.UPDATE_HERO_PROFILE_EVENT,AppEventType.UPDATE_HERO_DISPLAY_EVENT]) {
            app.notification.on(event,refresh,owner);
        }
        /** 屏幕尺寸改变时重新定位背景和底栏 */
        const fit = () => {
            /** 可视范围与等比缩放系数 */
            const size = view.getVisibleSize();
            /** 保持界面宽高比 */
            const scale = Math.min(size.width / 750, size.height / 1334);
            page.root.setScale(scale, scale, 1);
            /** 背景铺满长屏，底栏紧贴屏幕下边 */
            const extra = size.height / scale / 2 - 667;
            page.hud.root.setPosition(0,667+extra);
            if (!home && name !== '04_Talent') {
                /** 仅在 1334 短屏附近压缩标题，避免碰到顶栏、角色名和商店柜台。 */
                const title = name === '05_Shop' ? 3 : 5;
                const center = Math.max(109,136-extra);
                const factor = Math.min(1,0.72+extra/150);
                page.layers[title].setPosition(0,667-center);
                page.layers[title].setScale(factor,factor,1);
                page.layers[title+1].setPosition(0,669-center);
                page.layers[title+1].setScale(factor,factor,1);
                if (name === '05_Shop') {
                    page.layers[5].setPosition(-306,667-center);
                    page.layers[5].setScale(0.87,0.87,1);
                }
            }
            page.layers[0].parent.getComponent(UITransform).setContentSize(size.width / scale, size.height / scale);
            /** 五页第 1 层均为全屏渐变 shade，按背景裁切区拉伸，避免长屏露出渐变边缘。 */
            page.layers[1].getComponent(UITransform).setContentSize(size.width / scale, size.height / scale);
            /** 背景按长边等比铺满 */
            const cover = Math.max(size.width / scale / 750, size.height / scale / 1334);
            page.layers[0].setScale(cover, cover, 1);
            for (let i = nav; i < page.layers.length; i++) {
                /** 底栏切图或文字的中心 */
                const layer = layout.layers[i];
                page.layers[i].setPosition(page.layers[i].position.x, 667 - layer.y - (layer.type === 'text' ? 0 : layer.h / 2) - extra);
            }
        };
        fit();
        view.on('canvas-resize', fit);
        page.root.once(Node.EventType.NODE_DESTROYED, () => view.off('canvas-resize', fit));
        /** 仅底栏走无整页位移的切换路径，引导仍使用原窗口流程。 */
        const current = tabs.indexOf(name);
        tabs.forEach((_, index) => page.click(nav + 1 + index * 3, () => page.navigate(owner, current, index)));
        if (home) {
            LobbyPage.home = page;
            page.root.once(Node.EventType.NODE_DESTROYED, () => {
                if (LobbyPage.home === page) LobbyPage.home = null;
            });
        } else {
            /** 商店和训练页的返回按钮 */
            const back = layout.layers.findIndex(layer => layer.id === 'back');
            if (back >= 0) page.click(back, () => page.navigate(owner, current, 2));
        }
        return page;
    }

    private static unlockMap(index: number) {
        return index === 3 ? LobbyPage.unlock.hero : index === 4 ? LobbyPage.unlock.stats : 0;
    }

    /** 首屏业务节点全部挂载后一次分层，坐标原点不变。 */
    private enter() {
        if (!this.fade) {
            /** 业务节点保持原绘制次序，整组淡入，不移动触控坐标。 */
            const content = new Node('lobbyContent');
            content.layer = this.root.layer;
            content.addComponent(UITransform).setContentSize(750,1334);
            /** 首屏已完成的节点快照。 */
            const children = this.root.children.slice();
            this.root.addChild(content);
            for (const child of children) {
                if (child !== this.layers[0].parent && child !== this.layers[1]
                    && child !== this.navigation && child !== this.hud.root) child.setParent(content);
            }
            this.navigation.setSiblingIndex(this.root.children.length - 1);
            this.fade = content.addComponent(UIOpacity);
        }
        Tween.stopAllByTarget(this.fade);
        this.fade.opacity = 155;
        tween(this.fade).to(0.16, { opacity:255 }, { easing:'quadOut' }).start();
    }

    /** 载入时立即突出目标图标；取消、失败、返回大厅都还原。 */
    private select(index: number) {
        if (this.pending >= 0) this.layers[this.nav+2+3*this.pending].setScale(1,1,1);
        this.pending = index;
        if (index >= 0) this.layers[this.nav+2+3*index].setScale(1.12,1.12,1);
    }

    private async navigate(owner: BaseWindow, current: number, index: number) {
        if (owner.isClosing || this.pending === index) return;
        if (current === index || index === 2) {
            ++this.version;
            this.select(-1);
            if (current !== index) {
                // 引导直达页可能还在旧入场动画中；先补齐展示回调，再关闭。
                // 常驻立绘必须经历隐藏与恢复，才能唤醒下一条引导。
                owner.notifyWindowShowFinished();
                owner.node.parent.active = false;
                owner.closeImmediately();
                if (LobbyPage.home && isValid(LobbyPage.home.root,true)) LobbyPage.home.enter();
            }
            return;
        }
        /** 角色和训练遵循大厅关卡解锁条件 */
        const mapId = LobbyPage.unlockMap(index);
        if (LobbyPage.isLocked(mapId)) {
            ++this.version;
            this.select(-1);
            /** 对应关卡的章节和小关编号 */
            const map = app.dataConfig.getTable<Record<string, { bigLevel: number; smallLevel: number }>>('mapData')[String(mapId)];
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, `需要通关${map.bigLevel}-${map.smallLevel}解锁`);
            return;
        }
        /** 旧请求无权覆盖新页，失败只提示仍在等待的那一次。 */
        const request = ++this.version;
        this.select(index);
        /** 隐藏初始化的窗口在切换成功前仍归本次请求所有。 */
        let target: BaseWindow = null;
        try {
            /** 五个页签对应的窗口，战斗页使用常驻大厅。 */
            const events = [AppEventType.GAME_SHOP_WINDOW, AppEventType.GAME_EQUIP_WINDOW, null,
                AppEventType.GAME_HERO_WINDOW, AppEventType.GAME_TALENT_WINDOW];
            target = await app.uiMgr.showWindow(events[index], undefined, false);
            if (target === null || !await target.uiReady || !isValid(target.node,true) || target.isClosing) {
                throw new Error('首屏初始化失败');
            }
            if (request !== this.version || !isValid(owner.node,true) || owner.isClosing) return;
            if (app.userModel.trainingWriteBlocked) {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW,'账号待核对，请重启后再试');
                return;
            }
            /** 新页面紧跟来源层，等待期间出现的确认窗口仍在其上。 */
            const source = current === 2 ? app.uiMgr.residentWindowNode : owner.node.parent;
            target.node.parent.setSiblingIndex(source.getSiblingIndex()+1);
            LobbyPage.pages.get(target).enter();
            target.node.parent.active = true;
            target.notifyWindowShowFinished();
            target = null;
            if (current !== 2) {
                // 新页先注册遮挡，旧页补齐生命周期并释放，避免中途恢复大厅引导。
                owner.notifyWindowShowFinished();
                source.active = false;
                owner.closeImmediately();
            }
        } catch (error) {
            if (request !== this.version || !isValid(owner.node,true) || owner.isClosing) return;
            console.error('[LobbyPage] 页面切换失败', error);
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '加载失败，请重试');
        } finally {
            if (target !== null && isValid(target.node,true) && !target.isClosing) {
                // Cocos 未激活的组件不会触发 onDestroy；同帧激活后立即隐藏，释放捕获监听。
                target.node.parent.active = true;
                target.node.parent.active = false;
                target.closeImmediately();
            }
            if (request === this.version && isValid(owner.node,true)) this.select(-1);
        }
    }

    private add(layer: Layer) {
        /** 每个图层独立成节点，按钮直接绑定到对应切图 */
        const node = new Node(layer.type === 'text' ? 'label' : layer.id);
        this.layers.push(node);
        node.layer = this.root.layer;
        this.root.addChild(node);
        /** 图层尺寸和锚点 */
        const ui = node.addComponent(UITransform);
        if (layer.type === 'text') {
            /** 文字横向对齐方式 */
            const align = { left: 0, center: 1, right: 2 }[layer.align];
            ui.setAnchorPoint(align / 2, 0.5);
            node.setPosition(layer.x - 375, 667 - layer.y);
            /** 可自适应缩小的文本组件 */
            const label = node.addComponent(Label);
            label.overflow = Label.Overflow.SHRINK;
            label.enableWrapText = false;
            label.horizontalAlign = align;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.fontSize = layer.size;
            label.lineHeight = Math.ceil(layer.size * 1.2);
            label.isBold = true;
            label.color = new Color().fromHEX(layer.color);
            label.enableOutline = layer.stroke > 0;
            label.outlineColor = new Color(6, 6, 10);
            label.outlineWidth = layer.stroke / 2;
            ui.setContentSize(layer.max, Math.ceil(layer.size * 1.5));
            label.string = layer.text;
            return;
        }
        /** 按原图比例居中包含或裁剪 */
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this.frame(layer.id);
        if (layer.slice) sprite.type = Sprite.Type.SLICED;
        sprite.color = new Color(255, 255, 255, Math.round(255 * layer.opacity));
        node.angle = -layer.angle;
        node.setPosition(layer.x + layer.w / 2 - 375, 667 - layer.y - layer.h / 2);
        ui.setContentSize(layer.w, layer.h);
        if (layer.mode === 'stretch') return;
        /** 图片的原始尺寸 */
        const size = sprite.spriteFrame.originalSize;
        /** 切图缩放比例 */
        const ratio = (layer.mode === 'cover' ? Math.max : Math.min)(layer.w / size.width, layer.h / size.height);
        ui.setContentSize(size.width * ratio, size.height * ratio);
        if (layer.mode === 'cover') {
            /** 仅裁切需要铺满的背景，避免影响其他可交互图层 */
            const clip = new Node('clip');
            clip.layer = node.layer;
            this.root.addChild(clip);
            clip.setPosition(node.position);
            clip.addComponent(UITransform).setContentSize(layer.w, layer.h);
            clip.addComponent(Mask);
            node.setParent(clip);
            node.setPosition(0, 0);
        }
    }

    frame(id: string) {
        return this.frames.get(id);
    }

    sprite(index: number, id: string) {
        this.layers[index].getComponent(Sprite).spriteFrame = this.frame(id);
    }

    text(index: number, value: string | number) {
        this.layers[index].getComponent(Label).string = String(value);
    }

    click(index: number, callback: () => void) {
        this.layers[index].on(Node.EventType.TOUCH_END, (event: EventTouch) => {
            if (event.getUILocation().subtract(event.getUIStartLocation()).length() > 15) return;
            app.audioMgr.playClickClip();
            callback();
        });
    }
}
