import { _decorator, Label, Tween, tween, Vec3 } from 'cc';
import app from '../../../../app';
import { Color, Sprite } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import type { EquipmentInstance } from '../../../../model/equipmentData';
import { ItemIcon } from '../../../common/itemIcon';

/** 组件注册装饰器 */
const { ccclass } = _decorator;
/** 提示弹出与收起动画时长 */
const NOTICE_MOVE_DURATION = 0.3;
/** 提示完全弹出后的停留秒数 */
const NOTICE_DISPLAY_SECONDS = 3;
/** 提示收起时的横坐标 */
const NOTICE_HIDDEN_X = 256;

/** 拾取时记录的单件装备展示信息 */
interface EquipmentNoticeData {
    /** 物品图标与强化等级 */
    item: Pick<EquipmentInstance, 'itemId' | 'enhanceLevel' | 'baseValues' | 'weaponFeatures' | 'weaponDamageBonusPercent'>;
    /** 装备名称 */
    name: string;
    /** 装备拾取时的战力 */
    power: number;
}

/** 局内装备获取提示，按拾取顺序逐个播放 */
@ccclass('EquipmentPickupNotice')
export class EquipmentPickupNotice extends BaseWindow {
    /** 尚未展示的装备队列 */
    private readonly _queue: EquipmentNoticeData[] = [];
    /** 通用物品图标组件 */
    private _itemIcon: ItemIcon;
    /** 当前是否存在正在展示的提示 */
    private _isShowing = false;
    /** 当前是否正在收起，防止重复点击触发下一项 */
    private _isClosing = false;
    /** 当前剩余停留秒数 */
    private _remainingSeconds = 0;
    /** 弹出位置，保留原纵坐标和层级坐标 */
    private readonly _shownPosition = new Vec3();
    /** 收起位置 */
    private readonly _hiddenPosition = new Vec3();

    constructor() {
        super();
        this.views['root'] = null;
        this.views['item'] = null;
        this.views['name'] = null;
        this.views['power'] = null;
        this.views['tips'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 绑定固定展示节点和点击事件，初始隐藏提示 */
    private addListener() {
        this._itemIcon = this.views['item'].getComponent(ItemIcon);
        this._itemIcon.initUI();
        this.views['root'].getPosition(this._shownPosition);
        this._shownPosition.x = 0;
        this._hiddenPosition.set(this._shownPosition);
        this._hiddenPosition.x = NOTICE_HIDDEN_X;
        this.views['root'].setPosition(this._hiddenPosition);
        this.bindClickEvent(this.views['root'], this.closeCurrent, false);
        this.node.active = false;
    }

    /** 装备拾取后逐件排队，数量为二时展示两次 */
    public enqueue(items: Pick<EquipmentInstance, 'itemId' | 'enhanceLevel' | 'baseValues' | 'weaponFeatures' | 'weaponDamageBonusPercent'>[]) {
        for (const item of items) {
            this._queue.push({
                item,
                name: app.userModel.equipment.getRow(item.itemId).name,
                power: app.userModel.equipment.getItemPower(item).totalPower,
            });
        }
        this.showNext();
    }

    /** 空闲时展示队首装备，其他提示等待当前收起 */
    private showNext() {
        if (this._isShowing || this._queue.length === 0) {
            return;
        }
        /** 当前队首装备的展示快照 */
        const data = this._queue.shift();
        this._isShowing = true;
        this._isClosing = false;
        this._remainingSeconds = NOTICE_DISPLAY_SECONDS;
        this.node.active = true;
        this._itemIcon.setData({ itemId: data.item.itemId, enhanceLevel: data.item.enhanceLevel, tagText: '临时' });
        this.views['name'].getComponent(Label).string = data.name;
        this.views['power'].getComponent(Label).string = `装备战力${data.power}`;
        /** 当前对局实际装备，排队期间换装后按最新穿戴比较。 */
        const equipment = app.combatData.battleEquipment;
        /** 新装备所属部位。 */
        const itemType = equipment.getRow(data.item.itemId).itemType;
        /** 当前角色同部位的穿戴实例，空槽按零战力比较。 */
        const equipped = equipment.getSlotInstances(app.userModel.useHeroId)
            .find(item => item !== null && equipment.getRow(item.itemId).itemType === itemType);
        /** 同部位已穿戴装备的最终战力。 */
        const equippedPower = equipped === undefined ? 0 : equipment.getPower(equipped.uid).totalPower;
        /** 战力变化箭头，持平隐藏，上升橙色向上，下降红色向下。 */
        const arrow = this.views['power'].getChildByName('arrow');
        arrow.active = data.power !== equippedPower;
        arrow.angle = data.power > equippedPower ? 0 : 180;
        arrow.getComponent(Sprite).color = data.power > equippedPower
            ? new Color(255, 133, 0, 255) : new Color(255, 0, 0, 255);
        this.refreshTips();
        this.views['root'].setPosition(this._hiddenPosition);
        tween(this.views['root'])
            .to(NOTICE_MOVE_DURATION, { position: this._shownPosition }, { easing: 'quadOut' })
            .call(() => this.schedule(this.tickCountdown, 1))
            .start();
    }

    /** 完全弹出后每秒刷新剩余时间，无常驻逐帧更新 */
    private tickCountdown() {
        this._remainingSeconds -= 1;
        this.refreshTips();
        if (this._remainingSeconds === 0) {
            this.closeCurrent();
        }
    }

    /** 更新关闭倒计时文本 */
    private refreshTips() {
        this.views['tips'].getComponent(Label).string = `${this._remainingSeconds}秒后自动关闭`;
    }

    /** 点击或到期后收起当前提示，再播放下一件 */
    private closeCurrent() {
        if (!this._isShowing || this._isClosing) {
            return;
        }
        this._isClosing = true;
        this.unschedule(this.tickCountdown);
        Tween.stopAllByTarget(this.views['root']);
        tween(this.views['root'])
            .to(NOTICE_MOVE_DURATION, { position: this._hiddenPosition }, { easing: 'quadOut' })
            .call(() => {
                this.node.active = false;
                this._isShowing = false;
                this._isClosing = false;
                this.showNext();
            })
            .start();
    }

    /** 战斗界面销毁时取消动画、倒计时与剩余队列 */
    protected onDestroy() {
        this.unschedule(this.tickCountdown);
        Tween.stopAllByTarget(this.views['root']);
        this._queue.length = 0;
        super.onDestroy();
    }
}
