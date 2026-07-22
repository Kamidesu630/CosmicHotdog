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

    /** 血条类型 */
    private _type: HpBarType = HpBarType.ENEMY;

    /** 血条目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 血条隐藏倒计时 */
    private _countDown: number = 0;

    /**血条持续时间*/
    private _hideTime: number = 3;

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
        this.node.active = true;

        this._target = data.target;
        this._ownerStats = data.ownerStats;
        this._type = data.type ? data.type : HpBarType.ENEMY;
        this._maxHp = data.maxHp;
        this._curHp = data.curHp;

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
        if (maxHp !== undefined) {
            this._maxHp = Math.max(1, maxHp);
        }

        this._curHp = Math.max(0, Math.min(curHp, this._maxHp));

        const ratio = this._curHp / this._maxHp;

        const sprite = this.views["fill"].getComponent(Sprite);
        sprite.fillRange = ratio;
    }

    /** 按血条定位挂点刷新坐标 */
    public updatePos() {
        this._target.getWorldPosition(this._targetWorldPosition);
        this.node.setWorldPosition(this._targetWorldPosition);
    }

    /** 每帧跟随血条定位挂点并推进隐藏计时 */
    protected update(dt: number) {
        this._countDown -= dt;
        if (this._countDown <= 0) {
            this.reset();
            return;
        }
        this.updatePos();
    }

    /** 更新隐藏计时 */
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
        this.reset();
    }

    /**
     * 根据类型应用样式
     */
    private _applyStyle() {
        const fill = this.views["fill"];
        const sprite = fill.getComponent(Sprite);

        switch (this._type) {
            case HpBarType.PLAYER:
                sprite.color = new Color(240, 73, 151, 255);
                break;

            case HpBarType.ENEMY:
                sprite.color = new Color(255, 0, 0, 255);
                break;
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
        this._countDown = 0;

        app.objectPoolManager.recycle('hpBar', this.node);
    }
}
