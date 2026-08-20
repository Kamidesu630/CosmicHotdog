import { _decorator, Color, Node, Sprite, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';

const { ccclass } = _decorator;

@ccclass('HeroHpBar')
export class HeroHpBar extends BaseWindow {
    /** 跟随目标 */
    private _target: Node | null = null;

    /** 血条持有方 */
    private _ownerStats: any = null;

    /** 最大生命 */
    private _maxHp: number = 1;

    /** 当前生命 */
    private _curHp: number = 1;

    /** 当前护盾 */
    private _shieldValue: number = 0;

    /** 血条目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 血条隐藏倒计时 */
    private _countDown: number = 0;

    /** 血条显示秒数 */
    private _hideTime: number = 3;

    /** 生命与护盾共用的血条容器 */
    private _hpNode: Node = null;

    /** 护盾填充节点 */
    private _shieldFillNode: Node = null;

    /** 生命填充图像 */
    private _hpFillSprite: Sprite = null;

    /** 护盾填充图像 */
    private _shieldFillSprite: Sprite = null;

    /** 血条填充区域实际显示宽度 */
    private _fillWidth: number = 0;

    /** 填充区域左侧起始坐标 */
    private _fillStartX: number = 0;

    public initUI(data?: {
        target?: Node,
        ownerStats?: any,
        maxHp?: number,
        curHp?: number,
        shieldValue?: number,
    }) {
        super.initUI();
        this.node.active = true;
        this._target = data.target;
        this._ownerStats = data.ownerStats;
        this._maxHp = data.maxHp;
        this._curHp = data.curHp;
        this._shieldValue = data.shieldValue;

        this.cacheBarNodes();
        this._hpFillSprite.color = new Color(240, 73, 151, 255);
        this.refreshBarDisplay();
        this.updateHideTime();
        this.updatePos();
        this._hpNode.active = true;
    }

    /** 刷新生命 */
    public refreshHp(curHp: number, maxHp?: number) {
        /** 刷新前当前生命 */
        const previousHp = this._curHp;
        /** 刷新前最大生命 */
        const previousMaxHp = this._maxHp;
        if (maxHp !== undefined) {
            this._maxHp = Math.max(1, maxHp);
        }
        this._curHp = Math.max(0, Math.min(curHp, this._maxHp));
        this.refreshBarDisplay();
        this.refreshHideCountdown(previousHp !== this._curHp || previousMaxHp !== this._maxHp);
    }

    /** 刷新护盾 */
    public refreshShield(shieldValue: number) {
        /** 刷新前护盾 */
        const previousShieldValue = this._shieldValue;
        this._shieldValue = Math.max(0, shieldValue);
        this.refreshBarDisplay();
        this.refreshHideCountdown(previousShieldValue !== this._shieldValue);
    }

    /** 更新血条显示倒计时 */
    public updateHideTime() {
        this._countDown = this._hideTime;
    }

    /** 立即回收自身 */
    public recycleSelf() {
        this.reset();
    }

    /** 回收重置 */
    public reset() {
        this.clearOwnerHpUiRef();
        this._shieldFillNode.active = false;
        this._hpNode.active = false;
        this._target = null;
        this._ownerStats = null;
        this._curHp = 1;
        this._maxHp = 1;
        this._shieldValue = 0;
        this._countDown = 0;
        app.objectPoolManager.recycle('heroHpBar', this.node);
    }

    /** 每帧跟随英雄挂点，仅在满血且无护盾时推进隐藏计时 */
    protected update(dt: number) {
        if (this._curHp >= this._maxHp && this._shieldValue <= 0) {
            this._countDown -= dt;
            if (this._countDown <= 0) {
                this.reset();
                return;
            }
        }
        this.updatePos();
    }

    /** 缓存英雄血条节点 */
    private cacheBarNodes() {
        this._hpNode = this.node.getChildByName('hp');
        /** 生命填充节点 */
        const hpFillNode = this._hpNode.getChildByName('hpFill');
        this._shieldFillNode = this._hpNode.getChildByName('shieldFill');
        this._hpFillSprite = hpFillNode.getComponent(Sprite);
        this._shieldFillSprite = this._shieldFillNode.getComponent(Sprite);
        this._fillWidth = hpFillNode.getComponent(UITransform).width * hpFillNode.scale.x;
        this._fillStartX = hpFillNode.position.x;
    }

    /** 按生命与护盾总量刷新英雄血条分段 */
    private refreshBarDisplay() {
        /** 当前生命与护盾总显示量 */
        const totalDisplayValue = this._curHp + this._shieldValue;
        /** 超过最大生命时等比压缩，否则按最大生命固定比例显示 */
        const displayBaseValue = totalDisplayValue > this._maxHp ? totalDisplayValue : this._maxHp;
        /** 生命显示比例 */
        const hpRatio = this._curHp / displayBaseValue;
        /** 护盾显示比例 */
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

    /** 按满血状态维护血条回收倒计时 */
    private refreshHideCountdown(isDisplayChanged: boolean) {
        if (this._curHp < this._maxHp) {
            this._countDown = 0;
            return;
        }
        if (isDisplayChanged) {
            this.updateHideTime();
        }
    }

    /** 按英雄血条挂点更新坐标 */
    private updatePos() {
        this._target.getWorldPosition(this._targetWorldPosition);
        this.node.setWorldPosition(this._targetWorldPosition);
    }

    /** 清理英雄持有的血条引用 */
    private clearOwnerHpUiRef() {
        if (this._ownerStats && this._ownerStats.hpUiNode && this._ownerStats.hpUiNode.node === this.node) {
            this._ownerStats.hpUiNode = null;
        }
    }
}
