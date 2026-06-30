import { _decorator } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { EnemyBrain } from './enemyBrain';
import { UnitAnimation } from './unitAnimation';
import { UnitAttackBase } from './unitAttackBase';
import { UnitBrainBase } from './unitBrainBase';
import { UnitMeleeAttack } from './unitMeleeAttack';
import { UnitMove } from './unitMove';
import { UnitRangedAttack } from './unitRangedAttack';
import { UnitStats } from './unitStats';

const { ccclass } = _decorator;

/** 单位大脑映射 */
const UNIT_BRAIN_MAP: Record<string, new () => UnitBrainBase> = {
    enemy: EnemyBrain,
};

/**
 * 怪物状态枚举
 */
export enum UnitStatus {
    /** 待机 */
    IDLE = 0,
    /** 追击 */
    CHASE = 1,
    /** 攻击 */
    ATTACK = 2,
    /** 死亡 */
    DIE = 3,
}

/**
 * UnitController - 通用单位控制器
 *
 * 用途
 * - 协调怪物的移动、动画、AI 决策；
 * - 维护待机、追击、攻击、死亡等基础状态；
 * - 当前版本已清理 boss 和掉落相关逻辑，仅保留普通敌人控制流程。
 */
@ccclass('UnitController')
export class UnitController extends BaseWindow {
    /** 单位配置数据 */
    public unitData: any = {};

    /** 动画脚本 */
    public unitAnimation: UnitAnimation = null;

    /** 移动脚本 */
    public unitMove: UnitMove = null;

    /** AI 决策脚本 */
    public unitBrain: UnitBrainBase = null;

    /** 数值脚本 */
    public unitStats: UnitStats = null;

    /** 攻击脚本 */
    public unitAttack: UnitAttackBase = null;

    /** 当前状态 */
    private _status: UnitStatus = null;

    /** 行为锁 */
    private _isBusy: boolean = false;

    /** 重生次数 */
    public respawnCount: number = 0;

    /** 是否发现目标 */
    public targetLoock: boolean = false;

    /** 单位唯一编号 */
    private _unitId: number = 0;

    /** 数值基数 */
    public baseMultiplier: number = 1;

    constructor() {
        super();
        this.views['enemyAnim'] = null;
        this.views['damagePos'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener(data);
    }

    /** 初始化各项脚本 */
    public addListener(data?: any) {
        this.unitData = data;
        this.baseMultiplier = this.readBaseMultiplier(data);

        this.respawnCount += 1;
        this.node.active = true;
        this.targetLoock = false;
        this._isBusy = false;

        this.unitStats = this.getComponent(UnitStats) || this.node.addComponent(UnitStats);
        this.unitStats.unitController = this;

        this.unitAnimation = this.views['enemyAnim'].getComponent(UnitAnimation) || this.views['enemyAnim'].addComponent(UnitAnimation);
        this.unitAnimation.unitStats = this.unitStats;
        this.unitAnimation.unitController = this;

        this.unitBrain = this._resolveUnitBrainComponent();
        this.unitBrain.unitController = this;
        this.unitBrain.unitStats = this.unitStats;
        this.unitAnimation.unitBrain = this.unitBrain;

        this.unitMove = this.getComponent(UnitMove) || this.node.addComponent(UnitMove);
        this.unitMove.unitStats = this.unitStats;

        this.unitAttack = this._resolveUnitAttackComponent();
        this.unitAttack.setupAttackContext(this, this.unitStats, this.unitBrain);
        this.unitAttack.initUI();
        
        this.unitStats.initUI();
        this.unitBrain.initUI();
        this.unitMove.initUI();
        this.unitAnimation.initUI();
        this.registerUnit();

        this.setStatus(UnitStatus.IDLE);
    }

    /** 注册怪物单位 */
    private registerUnit() {
        const runtime = app.combatData.unitRegistrySystem.registerUnit(
            this.node,
            BattleUnitType.ENEMY,
            2,
            this,
            this.unitStats,
            this.unitMove,
            this.views['damagePos'],
        );
        this._unitId = runtime.unitId;
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    update(dt: number) {
        if (this._isBusy || !this.unitBrain || !this.unitMove) {
            return;
        }

        if (this._status === UnitStatus.CHASE) {
            const playerPosition = this.unitBrain.attackTargetPosition;
            this.unitMove.moveTo(playerPosition);
            this.unitMove.faceTargetSmooth(playerPosition);
            this.targetLoock = true;
        }
    }

    /**
     * 设置并切换怪物状态
     * @param status 要切换的状态
     */
    public setStatus(status: UnitStatus) {
        if (this._isBusy) {
            if (status !== UnitStatus.DIE) {
                return;
            }
        }

        if (this._status === status) {
            if (status !== UnitStatus.ATTACK) {
                return;
            }
        }

        this._status = status;

        switch (this._status) {
            case UnitStatus.IDLE:
                this.unitAnimation.playIdleAnimation();
                this.unitMove.stop();
                this.targetLoock = false;
                break;
            case UnitStatus.CHASE:
                this.unitMove.moveTo(this.unitBrain.attackTargetPosition);
                this.unitAnimation.playRunAnimation();
                break;
            case UnitStatus.ATTACK: {
                this._isBusy = true;
                this.unitMove.stop();

                this.unitMove.faceTarget(this.unitBrain.attackTargetPosition);

                this.unitAnimation.playAttackAnimation(() => {
                    this._isBusy = false;
                    this.setStatus(UnitStatus.IDLE);
                });
                break;
            }
            case UnitStatus.DIE:
                this._isBusy = true;
                this.unitAnimation.playDeathAnimation(() => {
                    this.recycle();
                });
                this.unitMove.stop();
                this.targetLoock = false;
                break;
        }
    }

    /** 获取当前是否处于不可打断状态 */
    public isBusy(): boolean {
        return this._isBusy;
    }

    /** 获取当前状态 */
    public getCurrentStatus(): UnitStatus {
        return this._status;
    }

    /** 怪物死亡 */
    public die() {
        this.setStatus(UnitStatus.DIE);
    }

    /** 执行一次攻击 */
    public executeAttack() {
        this.unitAttack.executeAttack();
    }

    /** 怪物回收 */
    public recycle() {
        // app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        app.objectPoolManager.recycle(this.readPoolKey(), this.node);
        this.targetLoock = false;
        this._isBusy = false;
        this._status = UnitStatus.IDLE;
    }

    protected onDestroy() {
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
    }

    /** 根据配置获取敌人攻击组件 */
    private _resolveUnitAttackComponent() {
        const bulletId = Number(this.unitData.useBulletId);
        if (Number.isFinite(bulletId)) {
            if (bulletId > 0) {
                return this.getComponent(UnitRangedAttack) || this.node.addComponent(UnitRangedAttack);
            }
        }
        return this.getComponent(UnitMeleeAttack) || this.node.addComponent(UnitMeleeAttack);
    }

    /** 读取怪物基础倍率 */
    private readBaseMultiplier(data: { [key: string]: unknown }) {
        const rawValue = data.baseMultiplier;
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return 1;
        }
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
            throw new Error(`[UnitController] 单位基础倍率非法: unit=${data.name}, baseMultiplier=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取怪物对象池键 */
    private readPoolKey() {
        const poolKey = String(this.unitData.key).trim();
        if (poolKey.length <= 0) {
            throw new Error(`[UnitController] 单位对象池键为空: unit=${this.unitData.name}`);
        }
        return poolKey;
    }

    /** 根据配置解析单位大脑组件 */
    private _resolveUnitBrainComponent() {
        const brainKey = this.readBrainKey();
        const brainCtor = UNIT_BRAIN_MAP[brainKey];
        if (!brainCtor) {
            throw new Error(`[UnitController] 未注册的单位大脑: brain=${brainKey}, unit=${this.unitData.name}`);
        }
        return this.getComponent(brainCtor) || this.node.addComponent(brainCtor);
    }

    /** 读取单位大脑键 */
    private readBrainKey() {
        const brainKey = String(this.unitData.brain).trim();
        if (brainKey.length <= 0) {
            throw new Error(`[UnitController] 单位缺少 brain 配置: unit=${this.unitData.name}`);
        }
        return brainKey;
    }

}
