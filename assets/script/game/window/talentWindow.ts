import { _decorator, Animation, Color, ParticleSystem2D, Prefab, instantiate, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, tween, Tween, UITransform, Vec2, Widget, isValid } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BaseWindow } from '../../framework/base/baseWindow';
import { getTalentDescription, TALENT_PRESENTATION, TalentRow } from '../../model/talentData';
import { RewardAdType } from './rewardAdPopUpWindow';

const { ccclass } = _decorator;

/** 天赋升级特效的全局对象池键 */
const TALENT_UPGRADE_EFFECT_POOL_KEY = 'talentUpgradeEffect';

/** 单次升级特效的播放及回收状态 */
interface TalentUpgradeEffect {
    /** 从对象池取出的特效节点 */
    node: Node;
    /** 特效主体动画 */
    animation: Animation;
    /** 特效内的粒子组件 */
    particles: ParticleSystem2D[];
    /** 主体动画结束后的尾效检查入口 */
    onFinished: () => void;
    /** 等待粒子全部消散后回收的检查回调 */
    checkRecycle: () => void;
}

/** 复用天赋项的固定节点缓存 */
interface TalentItem {
    /** 列表项根节点，固定位置供连线使用 */
    node: Node;
    /** 图标和详情共同缩放的展示节点 */
    layout: Node;
    /** 图标和详情的自动布局组件 */
    layoutComponent: Layout;
    /** 属性与确认区域的自动布局组件 */
    descriptionLayout: Layout;
    /** 天赋图标节点 */
    mainIcon: Node;
    /** 升级特效的固定挂载节点 */
    iconBig: Node;
    /** 天赋图标外框精灵 */
    iconBigSprite: Sprite;
    /** 当前绑定版本，防止异步特效出现在已复用的其他等级 */
    bindingVersion: number;
    /** 本项正在播放的升级特效，空值表示没有特效 */
    upgradeEffect: TalentUpgradeEffect | null;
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
    /** 通往下一等级的连接线填充进度 */
    lineBar: Sprite;
    /** 当前连接线是否正在播放进化动画 */
    lineBarAnimating: boolean;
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
    /** 玩家持有金币文本 */
    private _goldText: Label;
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
    /** 天赋连接线填充动画时长，单位秒 */
    private _lineBarAnimationDuration = 0.5;
    /** 已扣费升级但仍在等待连接线填充完成的等级 */
    private readonly _pendingUpgradeLevels = new Set<number>();
    /** 特效生命周期版本，关闭或隐藏窗口时使待处理请求失效 */
    private _upgradeEffectVersion = 0;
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
        this.views['userGold'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 绑定固定节点与事件，按视口容量创建复用项 */
    private addListener() {
        this.uiReady = this.prepareUpgradeEffect();
        this._goldText = this.views['userGold'].getChildByName('txt').getComponent(Label);
        this.bindClickEvent(this.views['userGold'].getChildByName('btn'), this.showGoldRewardWindow, true);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        this.updateGold();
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
        // 滚动事件随子节点销毁自动清理，窗口销毁时不再访问已释放的 ScrollView。
        this._scroll.node.on(ScrollView.EventType.SCROLLING, this.refreshVisible, this);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshState, this);
        this.centerSelected(0);
    }

    /** 金币变化时更新缓存文本，升级扣费与奖励共用现有通知 */
    private updateGold() {
        this._goldText.string = app.userModel.gold.toString();
    }

    /** 与商城一致，点击金币加号打开金币奖励弹窗 */
    private showGoldRewardWindow() {
        app.uiMgr.showUniqueWindow(AppEventType.GAME_GET_GOLD_WINDOW, {
            rewardType: RewardAdType.GOLD,
        });
    }

    /** 缓存固定子节点；保留预制体现有名称 */
    private createItem(node: Node): TalentItem {
        /** 图标与详情共同父节点 */
        const layout = node.getChildByName('layout');
        /** 天赋图标父节点 */
        const mainIcon = layout.getChildByName('mainIcon');
        /** 详情节点 */
        const description = layout.getChildByName('mainDesc');
        /** 详情字段布局 */
        const fields = description.getChildByName('layout');
        /** 进化按钮区域 */
        const confirm = fields.getChildByName('confirm');
        /** 属性说明文本 */
        const text = fields.getChildByName('txt_1').getComponent(Label);
        /** 天赋详情背景 */
        const background = mainIcon.getChildByName('mainDescBg');
        /** 连接线保持固定间距，不随展示节点缩放 */
        const line = node.getChildByName('line').getComponent(Sprite);
        line.node.getComponent(UITransform).setContentSize(38, this._step);
        /** 完整缓存复用项 */
        const item: TalentItem = {
            node, layout, mainIcon, description, confirm, text, background, line,
            iconBig: mainIcon.getChildByName('iconBig'),
            iconBigSprite: mainIcon.getChildByName('iconBig').getComponent(Sprite),
            bindingVersion: 0,
            upgradeEffect: null,
            lineBar: node.getChildByName('lineBar').getComponent(Sprite),
            lineBarAnimating: false,
            layoutComponent: layout.getComponent(Layout),
            descriptionLayout: fields.getComponent(Layout),
            icon: mainIcon.getChildByName('iconBig').getChildByName('icon').getComponent(Sprite),
            level: mainIcon.getChildByName('levelBg').getChildByName('txt').getComponent(Label),
            lock: mainIcon.getChildByName('lock'), check: mainIcon.getChildByName('check'),
            price: confirm.getChildByName('num').getComponent(Label),
            sprites: mainIcon.getComponentsInChildren(Sprite).filter(sprite => sprite.node.name !== 'lock'),
            labels: mainIcon.getComponentsInChildren(Label), index: -1, iconVersion: 0, iconPath: '',
        };
        item.icon.sizeMode = Sprite.SizeMode.CUSTOM;
        item.icon.node.getComponent(UITransform).setContentSize(100, 100);
        // 在填充精灵所属节点销毁时停止动画，不在窗口销毁后访问子组件。
        item.lineBar.node.on(Node.EventType.NODE_DESTROYED, () => Tween.stopAllByTarget(item.lineBar), this);
        this.bindClickEvent(mainIcon, () => {
            this._selected = item.index;
            this.refreshState();
            this.centerSelected(1.5);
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
        /** 仅在复用节点换绑后更新绘制顺序 */
        let orderChanged = false;
        for (let index = 0; index < this._items.length; index++) {
            /** 环形复用项，跨过一格只换绑一个节点 */
            const item = this._items[(first + index) % this._items.length];
            /** 本项配置下标 */
            const dataIndex = first + index;
            if (item.index !== dataIndex) {
                orderChanged = true;
                // 复用项换绑时结束旧等级动画，新进度由存档状态直接恢复。
                Tween.stopAllByTarget(item.lineBar);
                if (item.lineBarAnimating) this.finishUpgradeIcon(item.index + 2);
                item.lineBarAnimating = false;
                this.recycleUpgradeEffect(item);
                item.bindingVersion++;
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
        if (orderChanged) {
            // 低等级先绘制，让上方天赋图标遮住下方节点延伸出的连线。
            for (let index = 0; index < this._items.length; index++) {
                this._items[(first + index) % this._items.length].node.setSiblingIndex(index);
            }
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
        /** 图标与外框在升级且连接线填充完成后恢复白色 */
        const iconColor = evolved && !this._pendingUpgradeLevels.has(row.level) ? this._unlockedColor : this._lockedColor;
        item.iconBigSprite.color = iconColor;
        item.icon.color = iconColor;
        // 上方连接线与图标同步，等待本级进度条填满后再变白。
        item.line.color = iconColor;
        item.line.node.active = item.index < app.userModel.talent.rows.length - 1;
        item.lineBar.node.active = item.line.node.active;
        if (!item.lineBarAnimating) {
            // 当前节点的线段连接下一等级，第一级无需填充前置连线。
            item.lineBar.fillRange = row.level + 1 <= app.userModel.talent.level ? 1 : 0;
        }
        item.lock.active = locked;
        item.check.active = evolved && !this._pendingUpgradeLevels.has(row.level);
        item.level.string = String(row.level);
        item.background.active = selected;
        item.description.active = selected;
        item.confirm.active = !locked && !evolved;
        item.text.string = getTalentDescription(row);
        item.text.color = locked ? this._lockedColor : this._unlockedColor;
        item.price.string = `x${row.price}`;
        // 详情与确认区域显隐后，由预制体布局自动排列子节点。
        item.descriptionLayout.updateLayout();
        item.layoutComponent.updateLayout();
        this.refreshIcon(item, row).catch(error => console.error('[TalentWindow] 天赋图标加载失败', error));
    }

    /** 共用图标加载任务，异步返回时检查节点销毁和换绑 */
    private async refreshIcon(item: TalentItem, row: TalentRow) {
        /** 天赋图标编号 */
        const icon = TALENT_PRESENTATION[row.talentType].icon;
        /** 图标所属资源包 */
        const bundle = icon === 0 ? 'common' : 'shopUpgradeWindow';
        /** 图标资源路径 */
        const path = icon === 0 ? 'icon/icon_common_healthRegen_lobby/spriteFrame' : `img/icon_shopUpgrade_${icon}/spriteFrame`;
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
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '勾玉不足');
            return;
        }
        if (result === 'success') {
            this.playLineBarAnimation(app.userModel.talent.rows[item.index].level, item);
            app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        }
    }

    /** 从第二级开始，成功进化后填充连接前一级与本级的线段 */
    private playLineBarAnimation(level: number, targetItem: TalentItem) {
        /** 本次成功升级时的目标绑定版本 */
        const bindingVersion = targetItem.bindingVersion;
        /** 本次成功升级时的窗口生命周期版本 */
        const effectVersion = this._upgradeEffectVersion;
        if (level === 1) {
            this.playUpgradeEffect(targetItem, bindingVersion, effectVersion);
        }
        for (const item of this._items) {
            if (item.index === level - 2) {
                this._pendingUpgradeLevels.add(level);
                Tween.stopAllByTarget(item.lineBar);
                item.lineBar.fillRange = 0;
                item.lineBarAnimating = true;
                tween(item.lineBar)
                    .to(this._lineBarAnimationDuration, { fillRange: 1 }, { easing: 'quadOut' })
                    .call(() => {
                        item.lineBarAnimating = false;
                        this.finishUpgradeIcon(level);
                        this.playUpgradeEffect(targetItem, bindingVersion, effectVersion);
                    })
                    .start();
            }
        }
    }

    /** 连接线完成或因节点复用结束时，将对应已升级图标恢复白色 */
    private finishUpgradeIcon(level: number) {
        if (this._pendingUpgradeLevels.delete(level)) {
            for (const item of this._items) {
                if (item.index === level - 1) {
                    item.iconBigSprite.color = this._unlockedColor;
                    item.icon.color = this._unlockedColor;
                    item.line.color = this._unlockedColor;
                    item.check.active = true;
                }
            }
        }
    }

    /** 窗口打开时准备特效，失败显式记录且不影响加点数据 */
    private async prepareUpgradeEffect() {
        try {
            /** 升级特效预制体，固定音效由音频管理器持有 */
            const prefab = await app.loadResMgr.loadAsset<Prefab>('prefab/upgradeEffect', Prefab, 'shopUpgradeWindow');
            app.globalObjectPoolManager.registerConfig(TALENT_UPGRADE_EFFECT_POOL_KEY, prefab, 1, 8);
            return true;
        } catch (error) {
            console.error('[TalentWindow] 升级特效准备失败', error);
            return false;
        }
    }

    /** 进度条完成后，在本次升级图标处播放特效与音效 */
    private async playUpgradeEffect(item: TalentItem, bindingVersion: number, effectVersion: number) {
        /** 资源加载结果，失败已在准备入口记录 */
        const ready = await this.uiReady;
        // 等待资源期间允许关闭窗口或滚动换绑，此时取消这次表现请求。
        if (!ready || !isValid(this.node, true) || effectVersion !== this._upgradeEffectVersion
            || bindingVersion !== item.bindingVersion) return;
        this.recycleUpgradeEffect(item);
        /** 已准备好的对象池同步取用，不在挂载后引入异步等待 */
        const node = app.globalObjectPoolManager.spawnImmediately(TALENT_UPGRADE_EFFECT_POOL_KEY, item.iconBig);
        node.setPosition(0, 0, 0);
        node.setScale(1, 1, 1);
        /** 本次特效播放状态 */
        const effect: TalentUpgradeEffect = {
            node,
            animation: node.getComponent(Animation),
            particles: node.getComponentsInChildren(ParticleSystem2D),
            onFinished: () => this.schedule(effect.checkRecycle, 0.05),
            checkRecycle: () => {
                if (effect.particles.every(particle => !particle.active && particle.particleCount === 0)) {
                    this.recycleUpgradeEffect(item);
                    // 当前升级的尾效结束后切换下一档，满级保持当前档位。
                    if (item.index + 1 === app.userModel.talent.level && item.index + 1 < app.userModel.talent.rows.length) {
                        this._selected = item.index + 1;
                        this.refreshState();
                        this.centerSelected(1.5);
                    }
                }
            },
        };
        item.upgradeEffect = effect;
        node.active = true;
        for (const particle of effect.particles) particle.resetSystem();
        effect.animation.once(Animation.EventType.FINISHED, effect.onFinished, this);
        effect.animation.play();
        app.audioMgr.playUpgradeEffectClip();
    }

    /** 播放完毕、列表项换绑或窗口关闭时，将活跃特效归还全局池 */
    private recycleUpgradeEffect(item: TalentItem) {
        /** 本项特效为空属于未播放或已回收的正常状态 */
        const effect = item.upgradeEffect;
        if (effect !== null) {
            item.upgradeEffect = null;
            this.unschedule(effect.checkRecycle);
            effect.animation.off(Animation.EventType.FINISHED, effect.onFinished, this);
            for (const particle of effect.particles) particle.stopSystem();
            app.globalObjectPoolManager.recycle(TALENT_UPGRADE_EFFECT_POOL_KEY, effect.node);
        }
    }

    /** 在子节点销毁前取消表现请求并回收活跃特效 */
    private stopUpgradeEffects() {
        this._upgradeEffectVersion++;
        for (const item of this._items) {
            Tween.stopAllByTarget(item.lineBar);
            if (item.lineBarAnimating) this.finishUpgradeIcon(item.index + 2);
            item.lineBarAnimating = false;
            this.recycleUpgradeEffect(item);
        }
    }

    public closeSelf(pop?: boolean) {
        this.stopUpgradeEffects();
        super.closeSelf(pop);
    }

    protected onDisable() {
        this.stopUpgradeEffects();
    }

}


