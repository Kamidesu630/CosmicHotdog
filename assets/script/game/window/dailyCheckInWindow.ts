import { _decorator, Animation, Button, Color, EventTouch, isValid, Label, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BaseWindow } from '../../framework/base/baseWindow';
import type { ItemDescData } from '../common/itemDesc';
// import type { EquipPopWindowData } from './equipPopWindow';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 每天签到展示使用的固定组件 */
interface DailySignView {
    // /** 是否为允许预览详情的装备奖励，详情入口暂不开放 */
    // isEquipment: boolean;
    /** 当前奖励的名称和描述 */
    description: ItemDescData;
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
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.closeSelf, true, 'close');
        this.bindClickEvent(this.views['touch'], this.closeSelf, true, 'close');
        for (const reward of app.userModel.dailySign.rewards) {
            /** 当前累计签到天数 */
            const day = reward.day;
            /** 当前签到格子的根容器 */
            const root = this.views[`content_${day}`].getChildByName('root');
            /** 当前奖励的配置及描述 */
            const tableName = reward.rewardIds === 501 ? 'dropItemData' :
                app.dataConfig.getTable('equipmentData')[String(reward.rewardIds)] !== undefined ? 'equipmentData' : 'consumableData';
            /** 配置表中对应的名称和描述 */
            const row = app.dataConfig.getTable<Record<string, { name: string; desc: string }>>(tableName)[String(reward.rewardIds)];
            /** 当前签到格子的组件，仅初始化时查找 */
            const view: DailySignView = {
                // isEquipment: app.dataConfig.getTable('equipmentData')[String(reward.rewardIds)] !== undefined,
                description: row,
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
        await Promise.all(app.userModel.dailySign.rewards.map(async (reward, index) => {
            /** 当前奖励所属配置表 */
            const tableName = reward.rewardIds === 501 ? 'dropItemData' :
                app.dataConfig.getTable('equipmentData')[String(reward.rewardIds)] !== undefined ? 'equipmentData' : 'consumableData';
            /** 奖励物品配置 */
            const row = app.dataConfig.getTable<Record<string, { itemPath: string }>>(tableName)[String(reward.rewardIds)];
            /** 物品图片资源 */
            const frame = await app.loadResMgr.loadAsset<SpriteFrame>(`${row.itemPath}/spriteFrame`, SpriteFrame, 'common');
            // 图片异步返回时窗口可能已经关闭，仅在仍有效时写入。
            if (isValid(this.node, true)) this._days[index].icon.spriteFrame = frame;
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
        if (app.userModel.dailySign.getStatus(day) === 'claimable') {
            this.claim(day);
        }
        // 装备详情入口暂时关闭，后续需要时恢复此分支及相关声明。
        // else if (this._days[day - 1].isEquipment) {
        //     /** 当前奖励对应的装备配置编号 */
        //     const itemId = app.userModel.dailySign.rewards[day - 1].rewardIds;
        //     /** 复用局内只读详情参数，使用奖励装备的初始强化等级 */
        //     const data: EquipPopWindowData = {
        //         item: { itemId, enhanceLevel: app.userModel.equipment.getRow(itemId).initEnhanceLevel },
        //     };
        //     app.uiMgr.showUniqueWindow(AppEventType.GAME_EQUIP_POP_WINDOW, data).catch(error => {
        //         console.error('[DailyCheckInWindow] 签到装备详情打开失败', error);
        //     });
        // }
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
            app.uiMgr.showUniqueWindow(AppEventType.GAME_GET_ITEM_WINDOW, {
                items: [{ itemId: reward.rewardIds, count: reward.rewardCounts }],
            }).catch(error => {
                console.error('[DailyCheckInWindow] 签到奖励弹窗打开失败', error);
            });
        }
    }

    protected onDestroy() {
        this.hideTips();
        app.timeMgr.unregisterSecondTick(this._secondTick);
        super.onDestroy();
    }
}
