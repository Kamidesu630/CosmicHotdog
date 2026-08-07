import { _decorator, Color, Node, Sprite, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';

const { ccclass } = _decorator;

@ccclass('EnemyHpBar')
export class EnemyHpBar extends BaseWindow {
    /** 跟随目标 */
    private _target: Node | null = null;

    /** 血条持有方 */
    private _ownerStats: any = null;

    /** 最大生命 */
    private _maxHp: number = 1;

    /** 当前生命 */
    private _curHp: number = 1;

    /** 血条目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 血条隐藏倒计时 */
    private _countDown: number = 0;

    /** 血条显示秒数 */
    private _hideTime: number = 3;

    /** 怪物血条容器 */
    private _hpNode: Node = null;

    /** 生命填充图像 */
    private _hpFillSprite: Sprite = null;

    public initUI(data?: {
        target?: Node,
        ownerStats?: any,
        maxHp?: number,
        curHp?: number,
    }) {
        super.initUI();
        this.node.active = true;
        this._target = data.target;
        this._ownerStats = data.ownerStats;
        this._maxHp = data.maxHp;
        this._curHp = data.curHp;

        this.cacheBarNodes();
        this._hpFillSprite.color = new Color(255, 0, 0, 255);
        this.updateHideTime();
        this.refreshHp(this._curHp, this._maxHp);
        this.updatePos();
        this._hpNode.active = true;
    }

    /** 刷新生命 */
    public refreshHp(curHp: number, maxHp?: number) {
        if (maxHp !== undefined) {
            this._maxHp = Math.max(1, maxHp);
        }
        this._curHp = Math.max(0, Math.min(curHp, this._maxHp));
        this._hpFillSprite.fillRange = this._curHp / this._maxHp;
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
        this._hpNode.active = false;
        this._target = null;
        this._ownerStats = null;
        this._curHp = 1;
        this._maxHp = 1;
        this._countDown = 0;
        app.objectPoolManager.recycle('enemyHpBar', this.node);
    }

    /** 每帧跟随怪物挂点并推进隐藏计时 */
    protected update(dt: number) {
        this._countDown -= dt;
        if (this._countDown <= 0) {
            this.reset();
            return;
        }
        this.updatePos();
    }

    /** 缓存怪物血条节点 */
    private cacheBarNodes() {
        this._hpNode = this.node.getChildByName('hp');
        this._hpFillSprite = this._hpNode.getChildByName('hpFill').getComponent(Sprite);
    }

    /** 按怪物血条挂点更新坐标 */
    private updatePos() {
        this._target.getWorldPosition(this._targetWorldPosition);
        this.node.setWorldPosition(this._targetWorldPosition);
    }

    /** 清理怪物持有的血条引用 */
    private clearOwnerHpUiRef() {
        if (this._ownerStats && this._ownerStats.hpUiNode && this._ownerStats.hpUiNode.node === this.node) {
            this._ownerStats.hpUiNode = null;
        }
    }
}
