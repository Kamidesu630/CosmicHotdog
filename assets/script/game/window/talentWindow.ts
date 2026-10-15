import { _decorator, Color, instantiate, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UITransform, Vec2, Widget, isValid } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BaseWindow } from '../../framework/base/baseWindow';
import { getTalentDescription, TALENT_PRESENTATION, TalentRow } from '../../model/talentData';

const { ccclass } = _decorator;

/** 复用天赋项的固定节点缓存 */
interface TalentItem {
    /** 列表项根节点，固定位置供连线使用 */
    node: Node;
    /** 图标和详情共同缩放的展示节点 */
    layout: Node;
    /** 天赋图标节点 */
    mainIcon: Node;
    /** 天赋图标精灵 */
    icon: Sprite;
    /** 等级文本 */
    level: Label;
    /** 锁定图标 */
    lock: Node;
    /** 已进化标记 */
    check: Node;
    /** 详情背景 */
    background: Node;
    /** 详情父节点 */
    description: Node;
    /** 属性说明 */
    text: Label;
    /** 确认区域 */
    confirm: Node;
    /** 金币价格 */
    price: Label;
    /** 通往下一等级的连接线 */
    line: Sprite;
    /** 锁定时需要变色的精灵 */
    sprites: Sprite[];
    /** 锁定时需要变色的文本 */
    labels: Label[];
    /** 当前绑定配置下标，负一表示未绑定 */
    index: number;
    /** 异步图标绑定版本 */
    iconVersion: number;
    /** 当前图标资源路径 */
    iconPath: string;
}

@ccclass('talentWindow')
export class TalentWindow extends BaseWindow {
    /** 滚动组件 */
    private _scroll: ScrollView;
    /** 内容容器 */
    private _content: Node;
    /** 复用节点池 */
    private _items: TalentItem[] = [];
    /** 当前展开详情的配置下标 */
    private _selected = 0;
    /** 单项固定高度 */
    private _step = 200;
    /** 视口高度 */
    private _viewHeight = 0;
    /** 内容总高度 */
    private _contentHeight = 0;
    /** 首尾留白，确保端点也能居中 */
    private _padding = 0;
    /** 锁定节点颜色 */
    private readonly _lockedColor = new Color(75, 75, 75, 255);
    /** 已解锁节点颜色 */
    private readonly _unlockedColor = new Color(255, 255, 255, 255);
    /** 图标加载任务缓存，同一资源仅加载一次 */
    private readonly _icons = new Map<string, Promise<SpriteFrame>>();

    constructor() {
        super();
        this.views['close'] = null;
        this.views['list'] = null;
        this.views['content'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 绑定固定节点与事件，按视口容量创建复用项 */
    private addListener() {
        this.bindClickEvent(this.views['close'], () => this.closeSelf(), true, 'close');
        this.views['close'].setSiblingIndex(this.node.children.length - 1);
        this._scroll = this.views['list'].getComponent(ScrollView);
        this._content = this.views['content'];
        this._content.getComponent(Layout).enabled = false;
        /** 首个天赋节点模板 */
        const template = this._content.getChildByName('content_1');
        this._step = template.getComponent(UITransform).height;
        this.views['list'].getComponent(Widget).updateAlignment();
        this._scroll.view.getComponent(Widget).updateAlignment();
        this._viewHeight = this._scroll.view.getComponent(UITransform).height;
        this._padding = this._viewHeight / 2;
        this._contentHeight = this._viewHeight + (app.userModel.talent.rows.length - 1) * this._step;
        this._content.getComponent(UITransform).setContentSize(this._scroll.view.getComponent(UITransform).width, this._contentHeight);
        /** 视口容量加前后各一个缓冲项 */
        const count = Math.min(app.userModel.talent.rows.length, Math.ceil(this._viewHeight / this._step) + 2);
        for (let index = 0; index < count; index++) {
            /** 当前复用项 */
            const node = index === 0 ? template : instantiate(template);
            node.parent = this._content;
            this._items.push(this.createItem(node));
        }
        this._selected = Math.min(app.userModel.talent.level, app.userModel.talent.rows.length - 1);
        this._scroll.node.on(ScrollView.EventType.SCROLLING, this.refreshVisible, this);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshState, this);
        this.centerSelected(0);
    }

    /** 缓存固定子节点；保留预制体现有名称 */
    private createItem(node: Node): TalentItem {
        /** 图标与详情共同父节点 */
        const layout = node.getChildByName('layout');
        layout.getComponent(Layout).enabled = false;
        layout.setPosition(-120, 0, 0);
        /** 天赋图标父节点 */
        const mainIcon = layout.getChildByName('mainIcon');
        mainIcon.setPosition(0, 0, 0);
        mainIcon.getComponent(UITransform).setContentSize(180, 170);
        /** 详情节点 */
        const description = layout.getChildByName('mainDesc');
        description.setPosition(160, 0, 0);
        /** 详情字段布局 */
        const fields = description.getChildByName('layout');
        fields.getComponent(Layout).enabled = false;
        fields.setPosition(0, 0, 0);
        /** 进化按钮区域 */
        const confirm = fields.getChildByName('confirm');
        confirm.setPosition(0, -30, 0);
        confirm.getChildByName('btn_1').setPosition(75, 0, 0);
        confirm.getChildByName('num').setPosition(-85, 0, 0);
        confirm.getChildByName('num').getComponent(Label).fontSize = 18;
        /** 属性说明文本 */
        const text = fields.getChildByName('txt_1').getComponent(Label);
        text.node.setPosition(-70, 28, 0);
        text.fontSize = 23;
        /** 天赋详情背景 */
        const background = mainIcon.getChildByName('mainDescBg');
        background.getComponent(UITransform).setContentSize(330, 100);
        background.setScale(1, 1.4, 1);
        /** 连接线保持固定间距，不随展示节点缩放 */
        const line = node.getChildByName('line').getComponent(Sprite);
        line.node.setPosition(-120, 0, 0);
        line.node.getComponent(UITransform).setContentSize(38, this._step);
        /** 完整缓存复用项 */
        const item: TalentItem = {
            node, layout, mainIcon, description, confirm, text, background, line,
            icon: mainIcon.getChildByName('iconBig').getChildByName('icon').getComponent(Sprite),
            level: mainIcon.getChildByName('levelBg').getChildByName('txt').getComponent(Label),
            lock: mainIcon.getChildByName('lock'), check: mainIcon.getChildByName('check'),
            price: confirm.getChildByName('num').getComponent(Label),
            sprites: mainIcon.getComponentsInChildren(Sprite).filter(sprite => sprite.node.name !== 'lock'),
            labels: mainIcon.getComponentsInChildren(Label), index: -1, iconVersion: 0, iconPath: '',
        };
        item.icon.sizeMode = Sprite.SizeMode.CUSTOM;
        item.icon.node.getComponent(UITransform).setContentSize(100, 100);
        this.bindClickEvent(mainIcon, () => {
            this._selected = item.index;
            this.refreshState();
            this.centerSelected(0.25);
        });
        this.bindClickEvent(confirm.getChildByName('btn_1'), () => this.evolve(item));
        return item;
    }

    /** 按滚动范围复用节点，只重绑发生变化的配置 */
    private refreshVisible() {
        /** 当前内容从顶部向下的滚动距离 */
        const offset = this._scroll.getScrollOffset().y;
        /** 可见底部对应的最低等级下标，额外保留一项 */
        const first = Math.max(0, Math.min(app.userModel.talent.rows.length - this._items.length,
            Math.floor((this._contentHeight - offset - this._viewHeight - this._padding) / this._step) - 1));
        for (let index = 0; index < this._items.length; index++) {
            /** 环形复用项，跨过一格只换绑一个节点 */
            const item = this._items[(first + index) % this._items.length];
            /** 本项配置下标 */
            const dataIndex = first + index;
            if (item.index !== dataIndex) {
                item.index = dataIndex;
                item.node.setPosition(0, -this._contentHeight + this._padding + dataIndex * this._step, 0);
                this.renderItem(item);
            }
            /** 展示中心到视口中心的距离 */
            const distance = Math.abs(-item.node.position.y - offset - this._viewHeight / 2);
            /** 在一个节点间距内平滑放大至一点二倍 */
            const scale = 1 + 0.2 * Math.max(0, 1 - distance / this._step);
            item.layout.setScale(scale, scale, 1);
        }
    }

    /** 选中和进化后刷新复用项状态 */
    private refreshState() {
        for (const item of this._items) this.renderItem(item);
    }

    /** 渲染锁定、可进化和已进化三种状态 */
    private renderItem(item: TalentItem) {
        /** 当前配置 */
        const row = app.userModel.talent.rows[item.index];
        /** 是否已完成进化 */
        const evolved = row.level <= app.userModel.talent.level;
        /** 是否尚未解锁 */
        const locked = row.level > app.userModel.talent.level + 1;
        /** 是否正在显示详情 */
        const selected = item.index === this._selected;
        /** 对应状态颜色 */
        const color = locked ? this._lockedColor : this._unlockedColor;
        for (const sprite of item.sprites) sprite.color = color;
        for (const label of item.labels) label.color = color;
        item.line.color = color;
        item.line.node.active = item.index < app.userModel.talent.rows.length - 1;
        item.lock.active = locked;
        item.check.active = evolved;
        item.level.string = String(row.level);
        item.background.active = selected;
        item.description.active = selected;
        item.confirm.active = !locked && !evolved;
        item.text.node.setPosition(-70, !locked && !evolved ? 28 : 0, 0);
        item.text.string = getTalentDescription(row);
        item.text.color = locked ? this._lockedColor : this._unlockedColor;
        item.price.string = `x${row.price}`;
        this.refreshIcon(item, row).catch(error => console.error('[TalentWindow] 天赋图标加载失败', error));
    }

    /** 共用图标加载任务，异步返回时检查节点销毁和换绑 */
    private async refreshIcon(item: TalentItem, row: TalentRow) {
        /** 天赋图标编号 */
        const icon = TALENT_PRESENTATION[row.talentType].icon;
        /** 图标所属资源包 */
        const bundle = icon === 0 ? 'common' : 'shopUpgradeWindow';
        /** 图标资源路径 */
        const path = icon === 0 ? 'icon/icon_common_healthRegen_lobby/spriteFrame' : `img2/icon_shopUpgrade_${icon}/spriteFrame`;
        if (item.iconPath === path) return;
        item.iconPath = path;
        item.icon.spriteFrame = null;
        /** 本次异步请求版本 */
        const version = ++item.iconVersion;
        /** 相同图标共用加载任务 */
        let task = this._icons.get(path);
        if (task === undefined) {
            task = app.loadResMgr.loadAsset<SpriteFrame>(path, SpriteFrame, bundle);
            this._icons.set(path, task);
        }
        /** 完成加载的图标 */
        const frame = await task;
        if (!isValid(item.node, true) || version !== item.iconVersion) return;
        item.icon.spriteFrame = frame;
    }

    /** 将选中天赋滚动到屏幕中心，首尾通过留白保证可达 */
    private centerSelected(duration: number) {
        this._scroll.stopAutoScroll();
        this._scroll.scrollToOffset(new Vec2(0, (app.userModel.talent.rows.length - 1 - this._selected) * this._step), duration);
        this.refreshVisible();
    }

    /** 进化同步扣费和存档，金币不足按业务提示 */
    private evolve(item: TalentItem) {
        /** 本次进化结果 */
        const result = app.userModel.evolveTalent(app.userModel.talent.rows[item.index].level);
        if (result === 'insufficientGold') {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '金币不足');
            return;
        }
        if (result === 'success') {
            app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        }
    }

    protected onDestroy() {
        this._scroll.node.off(ScrollView.EventType.SCROLLING, this.refreshVisible, this);
        super.onDestroy();
    }
}
