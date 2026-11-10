import { _decorator, Color, Node, Sprite, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import type { UnitStats } from '../../entity/unit/unitStats';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 精英、召唤物血条与 Boss 标识共用的初始化参数 */
interface EnemyHpBarData {
    /** 跟随挂点 */
    target: Node;
    /** 所属单位 */
    ownerStats: UnitStats;
    /** 最大生命 */
    maxHp: number;
    /** 当前生命 */
    curHp: number;
    /** 是否只显示 Boss 标识 */
    isBoss: boolean;
    /** 精英是否属于随机支线任务，仅任务精英显示标识 */
    showMarking: boolean;
    /** 友军召唤物使用绿色血条，其他单位保留原表现 */
    isPlayerSummon?: boolean;
}

/** 常驻精英、召唤物血条与 Boss 标识，随单位死亡或回收释放 */
@ccclass('EnemyHpBar')
export class EnemyHpBar extends BaseWindow {
    /** 跟随目标 */
    private _target: Node = null;
    /** 血条持有方 */
    private _ownerStats: UnitStats = null;
    /** 最大生命 */
    private _maxHp = 1;
    /** 跟随世界坐标缓存 */
    private _targetWorldPosition = new Vec3();
    /** 生命填充图像，精英和召唤物共用 */
    private _hpFillSprite: Sprite = null;
    /** 当前实例所属对象池 */
    private _poolKey = '';

    constructor() {
        super();
        this.views['hpFill'] = null;
        this.views['marking'] = null;
    }

    public initUI(data: EnemyHpBarData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化跟随对象及血条展示 */
    private addListener(data: EnemyHpBarData) {
        this._target = data.target;
        this._ownerStats = data.ownerStats;
        this._maxHp = data.maxHp;
        this._poolKey = data.isBoss ? 'marking' : 'enemyHpBar';
        this.node.active = true;
        if (!data.isBoss) {
            this._hpFillSprite = this.views['hpFill'].getComponent(Sprite);
            this._hpFillSprite.color = data.isPlayerSummon === true ? new Color(53, 210, 112, 255) : new Color(255, 0, 0, 255);
            this.views['marking'].active = data.showMarking;
            this.refreshHp(data.curHp, data.maxHp);
        }
        this.updatePos();
    }

    /** 生命变化时刷新血条，Boss 生命由顶部血条单独展示 */
    public refreshHp(curHp: number, maxHp: number) {
        if (this._poolKey === 'enemyHpBar') {
            this._maxHp = Math.max(1, maxHp);
            this._hpFillSprite.fillRange = Math.max(0, Math.min(curHp, this._maxHp)) / this._maxHp;
        }
    }

    /** 立即回收自身 */
    public recycleSelf() {
        this.reset();
    }

    /** 清理持有关系并归还对应对象池 */
    public reset() {
        // 异步创建结束时可能已属于新生命周期，只清理仍指向当前实例的引用。
        if (this._ownerStats.hpUiNode !== null && this._ownerStats.hpUiNode.node === this.node) {
            this._ownerStats.hpUiNode = null;
        }
        this._target = null;
        this._ownerStats = null;
        app.objectPoolManager.recycle(this._poolKey, this.node);
    }

    /** 常驻跟随，不执行受击隐藏倒计时 */
    protected lateUpdate() {
        this.updatePos();
    }

    /** 按单位挂点更新坐标 */
    private updatePos() {
        this._target.getWorldPosition(this._targetWorldPosition);
        this.node.setWorldPosition(this._targetWorldPosition);
    }
}
