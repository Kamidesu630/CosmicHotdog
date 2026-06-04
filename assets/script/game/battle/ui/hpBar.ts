import { _decorator, Color, Node, Vec3, Sprite } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';

const { ccclass } = _decorator;

export enum HpBarType {
    PLAYER = 1,
    ENEMY = 2,
}

@ccclass('HpBar')
export class HpBar extends BaseWindow {
    /** 跟随目标 */
    private _target: Node | null = null;

    /** 血条持有方 */
    private _ownerStats: any = null;

    /** 最大血量 */
    private _maxHp: number = 1;

    /** 当前血量 */
    private _curHp: number = 1;

    /** 跟随偏移 */
    private _offset: Vec3 = new Vec3(0, 80, 0);

    /** 血条类型 */
    private _type: HpBarType = HpBarType.ENEMY;

    /**倒计时*/
    private _countDown: number = 0;

    /**血条持续时间*/
    private _hideTime: number = 3;

    /**是否等待下一帧回收*/
    private _isPendingRecycle: boolean = false;

    constructor() {
        super();

        this.views["bg"] = null;
        this.views["fill"] = null;
    }

    public initUI(data?: {
        target?: Node,
        ownerStats?: any,
        type?: HpBarType,
        maxHp?: number,
        curHp?: number,
    }) {
        super.initUI();

        this._target = data.target;
        this._ownerStats = data.ownerStats;
        this._type = data.type ? data.type : HpBarType.ENEMY;
        this._maxHp = data.maxHp;
        this._curHp = data.curHp;

        this._offset = this._getDefaultOffset(this._type);
        this._isPendingRecycle = false;
        this.addListener();
    }

    public addListener() {
        this.updateHideTime();
        this._applyStyle();
        this.refreshHp(this._curHp, this._maxHp);
        this.updatePos();

        this.views["bg"].active = true;
        this.views["fill"].active = true;
    }

    /**
     * 刷新血量
     */
    public refreshHp(curHp: number, maxHp?: number) {
        if (this._isPendingRecycle) {
            return;
        }

        if (maxHp !== undefined) {
            this._maxHp = Math.max(1, maxHp);
        }

        this._curHp = Math.max(0, Math.min(curHp, this._maxHp));

        const ratio = this._curHp / this._maxHp;

        const sprite = this.views["fill"].getComponent(Sprite);
        sprite.fillRange = ratio;
    }

    /**播放归零表现并在下一帧回收*/
    public playZeroAndRecycle() {
        this._isPendingRecycle = true;
        this._curHp = 0;

        const sprite = this.views["fill"].getComponent(Sprite);
        sprite.fillRange = 0;
    }

    /**
     * 设置跟随偏移
     */
    public setOffset(offset: Vec3) {
        this._offset = offset;
    }

    /**
     * 每帧跟随目标
     */
    protected update(dt: number) {
        if (this._isPendingRecycle) {
            this.recycleSelf();
            return;
        }

        this._countDown -= dt;

        if (!this._target || !this._target.isValid || this._countDown <= 0) {
            this.reset();
            return;
        }

        this.updatePos();
    }
    /**更新坐标*/
    public updatePos() {
        const targetWorldPos = app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this._target);
        this.node.setWorldPosition(
            targetWorldPos.x + this._offset.x,
            targetWorldPos.y + this._offset.y,
            targetWorldPos.z + this._offset.z
        );
    }


    /**更新隐藏时间*/
    public updateHideTime() {
        this._countDown = this._hideTime;
    }


    /**
     * 回收重置
     */
    public reset() {
        this._clearOwnerHpUiRef();
        this._recycleNode();
    }

    /**直接回收自身*/
    public recycleSelf() {
        this._recycleNode();
    }

    /**
     * 根据类型应用样式
     */
    private _applyStyle() {
        const fill = this.views["fill"] as Node;
        const sprite = fill.getComponent(Sprite);

        switch (this._type) {
            case HpBarType.PLAYER:
                sprite.color = new Color(0, 255, 0, 255);
                break;

            case HpBarType.ENEMY:
                sprite.color = new Color(255, 0, 0, 255);
                break;
        }
    }

    /**
     * 默认偏移
     */
    private _getDefaultOffset(type: HpBarType): Vec3 {
        switch (type) {
            case HpBarType.PLAYER:
                return new Vec3(0, 90, 0);

            case HpBarType.ENEMY:
                return new Vec3(0, 90, 0);

            default:
                return new Vec3(0, 70, 0);
        }
    }

    /**清理持有方血条引用*/
    private _clearOwnerHpUiRef() {
        if (this._ownerStats && this._ownerStats.hpUiNode && this._ownerStats.hpUiNode.node === this.node) {
            this._ownerStats.hpUiNode = null;
        }
    }

    /**执行节点回收*/
    private _recycleNode() {
        this.views["bg"].active = false;
        this.views["fill"].active = false;

        this._target = null;
        this._ownerStats = null;
        this._curHp = 1;
        this._maxHp = 1;
        this._isPendingRecycle = false;

        app.objectPoolManager.recycle('hpBar', this.node);
    }
}
