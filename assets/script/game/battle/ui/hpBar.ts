import { _decorator, Color, Node, Vec3, Sprite, UITransform } from 'cc';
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

    /** 当前护盾值 */
    private _shieldValue: number = 0;

    /** 血条类型 */
    private _type: HpBarType = HpBarType.ENEMY;

    /** 血条目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 血条隐藏倒计时 */
    private _countDown: number = 0;

    /**血条持续时间*/
    private _hideTime: number = 3;

    /** 生命与护盾共用的血条容器节点 */
    private _hpNode: Node = null;

    /** 护盾填充节点 */
    private _shieldFillNode: Node = null;

    /** 护盾填充图像 */
    private _shieldFillSprite: Sprite = null;

    /** 生命填充图像 */
    private _hpFillSprite: Sprite = null;

    /** 血条填充区域实际显示宽度 */
    private _fillWidth: number = 0;

    /** 填充区域左侧起始坐标 */
    private _fillStartX: number = 0;

    constructor() {
        super();

    }

    public initUI(data?: {
        target?: Node,
        ownerStats?: any,
        type?: HpBarType,
        maxHp?: number,
        curHp?: number,
        shieldValue?: number,
    }) {
        super.initUI();
        this.node.active = true;

        this._target = data.target;
        this._ownerStats = data.ownerStats;
        this._type = data.type ? data.type : HpBarType.ENEMY;
        this._maxHp = data.maxHp;
        this._curHp = data.curHp;
        if (data.shieldValue !== undefined) {
            this._shieldValue = data.shieldValue;
        } else {
            this._shieldValue = 0;
        }

        this.addListener();
    }

    public addListener() {
        this.cacheBarNodes();
        this.updateHideTime();
        this._applyStyle();
        this.refreshHp(this._curHp, this._maxHp);
        this.refreshShield(this._shieldValue);
        this.updatePos();

        this._hpNode.active = true;
    }

    /**
     * 刷新血量
     */
    public refreshHp(curHp: number, maxHp?: number) {
        if (maxHp !== undefined) {
            this._maxHp = Math.max(1, maxHp);
        }

        this._curHp = Math.max(0, Math.min(curHp, this._maxHp));

        this.refreshBarDisplay();
    }

    /** 刷新护盾值 */
    public refreshShield(shieldValue: number) {
        this._shieldValue = Math.max(0, shieldValue);
        this.refreshBarDisplay();
        if (this._shieldValue <= 0) {
            this.updateHideTime();
        }
    }

    /** 按血条定位挂点刷新坐标 */
    public updatePos() {
        this._target.getWorldPosition(this._targetWorldPosition);
        this.node.setWorldPosition(this._targetWorldPosition);
    }

    /** 每帧跟随血条定位挂点并推进隐藏计时 */
    protected update(dt: number) {
        if (this._shieldValue > 0) {
            this.updatePos();
            return;
        }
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
        switch (this._type) {
            case HpBarType.PLAYER:
                this._hpFillSprite.color = new Color(240, 73, 151, 255);
                break;

            case HpBarType.ENEMY:
                this._hpFillSprite.color = new Color(255, 0, 0, 255);
                break;
        }
    }

    /** 缓存单血条结构节点与填充图像 */
    private cacheBarNodes() {
        this._hpNode = this.node.getChildByName('hp');
        this._shieldFillNode = this._hpNode.getChildByName('shieldFill');
        /** 生命填充节点 */
        const hpFillNode = this._hpNode.getChildByName('hpFill');
        this._shieldFillSprite = this._shieldFillNode.getComponent(Sprite);
        this._hpFillSprite = hpFillNode.getComponent(Sprite);
        this._fillWidth = hpFillNode.getComponent(UITransform).width * hpFillNode.scale.x;
        this._fillStartX = hpFillNode.position.x;
    }

    /** 按生命与护盾总量刷新单血条分段显示 */
    private refreshBarDisplay() {
        /** 当前生命和护盾的总显示量 */
        const totalDisplayValue = this._curHp + this._shieldValue;
        /** 超过最大生命时使用总显示量等比压缩，否则按最大生命固定比例显示 */
        const displayBaseValue = totalDisplayValue > this._maxHp ? totalDisplayValue : this._maxHp;
        /** 生命在血条内的显示比例 */
        const hpRatio = this._curHp / displayBaseValue;
        /** 护盾在血条内的显示比例 */
        const shieldRatio = this._shieldValue / displayBaseValue;

        this._hpFillSprite.fillRange = hpRatio;
        this._shieldFillNode.setPosition(
            this._fillStartX + this._fillWidth * hpRatio,
            this._shieldFillNode.position.y,
            this._shieldFillNode.position.z,
        );
        this._shieldFillSprite.fillRange = shieldRatio;
        this._shieldFillNode.active = shieldRatio > 0;
    }

    /**清理持有方血条引用*/
    private _clearOwnerHpUiRef() {
        if (this._ownerStats && this._ownerStats.hpUiNode && this._ownerStats.hpUiNode.node === this.node) {
            this._ownerStats.hpUiNode = null;
        }
    }

    /**执行节点回收*/
    private _recycleNode() {
        this._shieldFillNode.active = false;
        this._hpNode.active = false;

        this._target = null;
        this._ownerStats = null;
        this._curHp = 1;
        this._maxHp = 1;
        this._shieldValue = 0;
        this._countDown = 0;

        app.objectPoolManager.recycle('hpBar', this.node);
    }
}
