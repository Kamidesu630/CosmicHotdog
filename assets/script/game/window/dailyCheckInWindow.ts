import { _decorator, Animation, Button, Color, EventTouch, isValid, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BaseWindow } from '../../framework/base/baseWindow';
import type { ItemDescData } from '../common/itemDesc';
import { LobbyEquipmentSkin } from './equipPopWindow';
import { rewardInfo } from './getItemWindow';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 每天签到展示使用的固定组件 */
interface DailySignView {
    /** 当前奖励的名称和描述 */
    description: ItemDescData & { itemPath: string; bundle: string };
    /** 独立于按钮缩放目标的描述定位节点 */
    descriptionAnchor: Node;
    /** 签到按钮 */
    button: Button;
    /** 未开启背景 */
    locked: Node;
    /** 待领取背景 */
    claimable: Node;
    /** 已领取背景 */
    claimed: Node;
    /** 天数文本 */
    day: Label;
    /** 奖励图标 */
    icon: Sprite;
    /** 奖励数量 */
    num: Label;
    /** 领取成功勾 */
    check: Node;
    /** 状态文本 */
    stats: Label;
    /** 奖励流光动画 */
    mask: Animation;
}

/** 七日签到窗口，只在领取或跨日时刷新状态 */
@ccclass('dailyCheckInWindow')
export class DailyCheckInWindow extends BaseWindow {
    /** 七天固定视图缓存 */
    private _days: DailySignView[] = [];
    /** 回执打开期间防止第二次触摸弹出底层说明 */
    private _openingReceipt = false;
    /** 待领取文本颜色 */
    private readonly _claimableColor = new Color(255, 235, 0, 255);
    /** 最近展示日期 */
    private _displayDate = 0;
    /** 共用秒级调度，只比较日期，不重复刷新界面 */
    private readonly _secondTick = () => {
        if (this._displayDate !== app.userModel.dailySign.today) this.refreshStatus();
    };

    constructor() {
        super();
        this.views['close'] = null;
        this.views['touch'] = null;
        this.views['tips'] = null;
        for (let day = 1; day <= 7; day++) {
            this.views[`content_${day}`] = null;
            this.views[`dailySignDescAnchor_${day}`] = null;
        }
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 从签到格子逐层获取原名子节点，初始化时缓存组件并绑定交互 */
    private addListener() {
        /** 复用大厅动态文字，触摸层和原关闭按钮不动 */
        const skin = new LobbyEquipmentSkin();
        /** 卡片子树也有 bg，此处只取整窗底板 */
        const board = this.node.getChildByName('bg');
        skin.text(board, 'signTitle', '每日签到', 40).setPosition(0, 142);
        /** 累计规则提示 */
        const subtitle = skin.text(board, 'signRule', '累计签到 7 天，领取全部补给', 20);
        subtitle.setPosition(0, 84);
        subtitle.getComponent(Label).color = new Color(222, 235, 249);
        /** 关闭文案跟随原提示动画 */
        const hint = skin.text(this.views['tips'].getChildByName('txt'), 'dismiss', '点击空白处关闭', 24);
        hint.getComponent(Label).color = Color.WHITE;
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.closeSelf, true, 'close');
        this.bindClickEvent(this.views['touch'], this.closeSelf, true, 'close');
        for (const reward of app.userModel.dailySign.rewards) {
            /** 当前累计签到天数 */
            const day = reward.day;
            /** 当前签到格子的根容器 */
            const root = this.views[`content_${day}`].getChildByName('root');
            /** 当前签到格子的组件，仅初始化时查找 */
            const view: DailySignView = {
                description: rewardInfo(reward.rewardIds),
                descriptionAnchor: this.views[`dailySignDescAnchor_${day}`],
                button: this.views[`content_${day}`].getComponent(Button),
                locked: root.getChildByName('locked'),
                claimable: root.getChildByName('claimable'),
                claimed: root.getChildByName('claimed'),
                day: root.getChildByName('day').getComponent(Label),
                icon: root.getChildByName('icon').getComponent(Sprite),
                num: root.getChildByName('num').getComponent(Label),
                check: root.getChildByName('check'),
                stats: root.getChildByName('stats').getComponent(Label),
                mask: root.getChildByName('mask').getComponent(Animation),
            };
            this._days.push(view);
            if (reward.rewardIds === 20001 || reward.rewardIds === 20002) {
                // 宽格独立标明碎片和数量，避免把肖像误读成角色解锁。
                skin.text(root, 'fragment', '碎片', 19).setPosition(-58, 3);
                view.num.node.setPosition(60, 3);
                view.check.setPosition(-48, view.stats.node.position.y);
            }
            view.day.string = `第${day}天`;
            view.num.string = `x${reward.rewardCounts}`;
            view.button.node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
                this.onClickReward(day, event);
                app.audioMgr.playClickClip();
            }, this);
        }
        this.refreshStatus();
        app.timeMgr.registerSecondTick(this._secondTick);
        this.uiReady = this.loadRewardIcons().catch((error) => {
            console.error('[DailyCheckInWindow] 签到奖励图标加载失败', error);
            return false;
        });
    }

    /** 复用资源管理器缓存并行加载七个物品图片，错误统一在初始化入口记录 */
    private async loadRewardIcons() {
        /** 原说明组件支持实例金属底板，灰锁仅挂在未开启状态下。 */
        const accents = Promise.all(['panel', 'lock'].map(key =>
            app.loadResMgr.loadAsset<SpriteFrame>(key + '/spriteFrame', SpriteFrame, 'lobbyArt')));
        await Promise.all(this._days.map(async view => {
            /** 本格独立配置副本 */
            const row = view.description;
            /** 并行加载，不在关闭后写回节点 */
            const [frame, [panel, lock]] = await Promise.all([
                app.loadResMgr.loadAsset<SpriteFrame>(row.itemPath + '/spriteFrame', SpriteFrame, row.bundle), accents,
            ]);
            if (!isValid(this.node, true) || this.isClosing) return;
            view.icon.spriteFrame = frame;
            row.coinPanel = panel;
            /** 灰锁随原未开启底板显隐 */
            const badge = new Node('lock');
            badge.layer = view.locked.layer;
            view.locked.addChild(badge);
            badge.addComponent(Sprite).spriteFrame = lock;
            badge.getComponent(UITransform).setContentSize(17, 17);
            badge.setPosition(-38, 54);
        }));
        return true;
    }

    /** 统一刷新三态背景、按钮、勾选、流光及文字颜色 */
    private refreshStatus() {
        this.hideTips();
        this._displayDate = app.userModel.dailySign.today;
        for (let index = 0; index < this._days.length; index++) {
            /** 当前签到格子的视图 */
            const view = this._days[index];
            /** 当前领取状态 */
            const status = app.userModel.dailySign.getStatus(index + 1);
            view.locked.active = status === 'locked';
            view.claimable.active = status === 'claimable';
            view.claimed.active = status === 'claimed';
            view.check.active = status === 'claimed';
            view.button.interactable = true;
            view.stats.string = status === 'locked' ? '未开启' : status === 'claimable' ? '待领取' : '已领取';
            view.stats.color = status === 'claimable' ? Color.BLACK : Color.WHITE;
            view.day.color = status === 'claimable' ? this._claimableColor : Color.WHITE;
            /** 所有奖励仅在待领取时显示并播放流光 */
            const showMask = status === 'claimable';
            if (view.mask.node.active !== showMask) {
                if (showMask) {
                    view.mask.node.active = true;
                    view.mask.play();
                } else {
                    view.mask.stop();
                    view.mask.node.active = false;
                }
            }
        }
    }

    /** 待领取时发奖，其余状态切换物品描述 */
    private onClickReward(day: number, event?: EventTouch) {
        if (this._openingReceipt) return;
        if (app.userModel.dailySign.getStatus(day) === 'claimable') {
            this.claim(day);
        }
        else {
            /** 当前签到格子的描述及专用世界坐标锚点 */
            const view = this._days[day - 1];
            app.uiMgr.showItemDesc({
                ...view.description,
                owner: view.button.node,
                worldPosition: view.descriptionAnchor.worldPosition,
                event,
            }).catch(error => {
                console.error(`[DailyCheckInWindow] 签到物品描述展示失败: day=${day}`, error);
            });
        }
    }

    /** 隐藏当前描述，保留节点供下次复用 */
    private hideTips() {
        app.uiMgr.hideItemDesc(this.node);
    }

    /** 发奖完成后刷新状态并显示通用获得物品弹窗 */
    private claim(day: number) {
        /** 本次实际领取奖励，已领或未解锁时为空 */
        const reward = app.userModel.dailySign.claim(day);
        this.refreshStatus();
        if (reward !== null) {
            app.notification.emit(AppEventType.UPDATE_DAILY_SIGN_EVENT);
            this._openingReceipt = true;
            app.uiMgr.showUniqueWindow(AppEventType.GAME_GET_ITEM_WINDOW, {
                items: [{ itemId: reward.rewardIds, count: reward.rewardCounts }],
            }).then(receipt => {
                // 加载被取消或签到已经关闭时，不再操作提示层。
                if (!receipt || !isValid(this.node, true) || this.isClosing) return;
                this.views['tips'].active = false;
                receipt.node.once(Node.EventType.NODE_DESTROYED, () => {
                    if (isValid(this.node, true)) this.views['tips'].active = true;
                });
            }).catch(error => {
                console.error('[DailyCheckInWindow] 签到奖励弹窗打开失败', error);
            }).finally(() => {
                this._openingReceipt = false;
            });
        }
    }

    protected onDestroy() {
        this.hideTips();
        app.timeMgr.unregisterSecondTick(this._secondTick);
        super.onDestroy();
    }
}
