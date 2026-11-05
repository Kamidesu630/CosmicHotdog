import { Vec3 } from 'cc';
import app from '../../../app';
import type { HeroStats } from '../../entity/hero/heroStats';
import { BattleDangerZones, type BattleDangerSource } from './battleDangerZones';
import { BattleUnitType, type BattleUnitRuntime } from './unitRegistrySystem';
import { AutoPlayNavigation } from './autoPlayNavigation';
import type { DropRuntime } from './dropRegistrySystem';

/** 本局托管控制器，只在开启时由角色移动入口推进 */
export class BattleAutoPlay {
    /** 当前是否开启托管 */
    public enabled = false;
    /** 摇杆触摸期间由玩家临时接管，松手恢复 */
    private _joystickTouchActive = false;
    /** 托管优先搜索经验的世界距离 */
    private readonly _experienceSearchRadius = 300;
    /** 本轮优先拾取的经验实例 */
    private _experienceTarget: DropRuntime = null;
    /** 仍在运行的技能与敌方弹丸 */
    public readonly sources = new Set<BattleDangerSource>();
    /** 复用的危险区域缓冲 */
    private readonly _zones = new BattleDangerZones();
    /** 受阻时才启用的有界局部寻路 */
    private readonly _navigation = new AutoPlayNavigation();
    /** 附近单位查询缓存 */
    private readonly _nearby: BattleUnitRuntime[] = [];
    /** 当前目标及其出生身份 */
    private _target: BattleUnitRuntime = null;
    /** 当前输出方向 */
    private readonly _direction = new Vec3();
    /** 玩家坐标缓存 */
    private readonly _position = new Vec3();
    /** 目标坐标缓存 */
    private readonly _targetPosition = new Vec3();
    /** 索敌与避让共用的敌人坐标，统一支持缓存坐标与节点实时坐标 */
    private readonly _enemyPosition = new Vec3();
    /** 候选移动坐标 */
    private readonly _candidate = new Vec3();
    /** 碰撞修正后的坐标 */
    private readonly _resolved = new Vec3();
    /** 候选路径的上一步坐标 */
    private readonly _step = new Vec3();
    /** 下一次移动决策剩余秒数 */
    private _decisionRemaining = 0;
    /** 下一次重新索敌剩余秒数 */
    private _searchRemaining = 0;
    /** 预先计算的十六个候选方向 */
    private readonly _directions: Vec3[] = Array.from({ length: 16 }, (_, index) =>
        new Vec3(Math.cos(index * Math.PI / 8), Math.sin(index * Math.PI / 8), 0));

    /** 当前是否允许托管输出移动方向 */
    public get isRunning() {
        return this.enabled && !this._joystickTouchActive;
    }

    /** 人工触摸只暂停移动托管，不改变开关与自动施法设置 */
    public setJoystickTouchActive(active: boolean) {
        this._joystickTouchActive = active;
        this._searchRemaining = 0;
        this.suspend();
    }

    /** 按钮切换托管，同时控制主动技能自动施法 */
    public setEnabled(enabled: boolean) {
        this.enabled = enabled;
        this._target = null;
        this._experienceTarget = null;
        this._navigation.reset();
        this._direction.set(0, 0, 0);
        this._decisionRemaining = 0;
        this._searchRemaining = 0;
        app.combatData.joystickData.joystickDir.set(0, 0, 0);
        app.combatData.joystickData.joystickRawDir.set(0, 0, 0);
        app.userModel.isCastModeAuto = enabled;
    }

    /** 战斗退出时清理引用，不将托管状态带入下一局 */
    public reset() {
        this.enabled = false;
        this._joystickTouchActive = false;
        this._experienceTarget = null;
        this.sources.clear();
        this._navigation.reset();
        this._zones.clear();
        this._nearby.length = 0;
        this._target = null;
        this._direction.set(0, 0, 0);
        this._decisionRemaining = 0;
        this._searchRemaining = 0;
    }

    /** 只暂停决策，不跨暂停阶段沿用旧方向 */
    public suspend() {
        this._navigation.reset();
        this._decisionRemaining = 0;
        this._direction.set(0, 0, 0);
    }

    /** 每秒最多十次决策，目标搜索每秒最多五次 */
    public getDirection(deltaTime: number, stats: HeroStats) {
        this._decisionRemaining -= deltaTime;
        this._searchRemaining -= deltaTime;
        if (this._decisionRemaining > 0) return this._direction;
        this._decisionRemaining = 0.1;
        app.combatData.heroData.node.getWorldPosition(this._position);
        /** 当前战斗的单位索引 */
        const registry = app.combatData.unitRegistrySystem;
        // 死亡和对象池复用属于明确的跨帧生命周期变化，旧出生身份不能继续追踪。
        if (this._target !== null && (registry.getUnit(this._target.unitId) !== this._target || this._target.stats.isDead)) {
            this._target = null;
            this._navigation.reset();
            this._searchRemaining = 0;
        }
        if (this._searchRemaining <= 0) {
            /** 本轮搜索前的目标身份 */
            const previousTarget = this._target;
            this._searchRemaining = 0.2;
            /** 附近空间索引中的最近敌人 */
            const targetNode = registry.findNearestEnemyNodeByPosition(this._position, 1, 800);
            this._target = targetNode === null ? null : registry.getUnitByNode(targetNode);
            // 近处无目标时才扫描已加载敌人，避免以超大半径遍历空空间桶。
            if (this._target === null) {
                /** 当前最佳距离平方 */
                let nearestSq = Infinity;
                for (const enemy of registry.getUnitsByType(BattleUnitType.ENEMY)) {
                    if (enemy.stats.isDead || !enemy.node.activeInHierarchy) continue;
                    /** 候选与玩家距离平方 */
                    registry.getUnitWorldPositionByNode(enemy.node, this._enemyPosition);
                    const distanceSq = Vec3.squaredDistance(this._position, this._enemyPosition);
                    if (distanceSq < nearestSq) {
                        nearestSq = distanceSq;
                        this._target = enemy;
                    }
                }
            }
            if (previousTarget !== this._target) this._navigation.reset();
        }
        if (this._target !== null) registry.getUnitWorldPositionByNode(this._target.node, this._targetPosition);
        else this._targetPosition.set(this._position);

        /** 每轮重新查询地面经验，拾取、回收后不会追踪旧实例 */
        const experience = app.combatData.dropRegistrySystem.findNearestExperience(this._position, this._experienceSearchRadius);
        if (experience !== this._experienceTarget) this._navigation.reset();
        this._experienceTarget = experience;
        /** 经验存在时优先抵达掉落点，否则继续与敌人保持间隔 */
        const targetPosition = experience === null ? this._targetPosition : experience.worldPosition;
        /** 当前是否有需要靠近的目标 */
        const hasTarget = experience !== null || this._target !== null;

        this._zones.begin(this._position.x, this._position.y, stats.speed * 0.5 + stats.size + 8);
        for (const source of this.sources) source.collectAutoPlayDangers(this._zones);
        registry.getUnitsByTypeNearWorldPosition(this._position, stats.speed * 0.5 + stats.size + 120, BattleUnitType.ENEMY, this._nearby);
        for (const enemy of this._nearby) {
            if (enemy.stats.isDead) continue;
            registry.getUnitWorldPositionByNode(enemy.node, this._enemyPosition);
            this._zones.circle(this._enemyPosition.x, this._enemyPosition.y, enemy.stats.size, 0);
        }
        /** 以碰撞边缘计算间隔，避免大型首领与角色重叠 */
        const keepDistance = experience !== null ? 0 : app.combatData.battleSkillSystem.getAutoPlayKeepDistance()
            + stats.size + (this._target === null ? 0 : this._target.stats.size);
        /** 当前目标距离 */
        const currentDistance = Vec3.distance(this._position, targetPosition);
        if (hasTarget && currentDistance > keepDistance + 8) {
            this._navigation.update(0.1, this._position, targetPosition, stats.size, app.combatData.playerCollisionSystem);
        } else this._navigation.reset();
        /** 绕行期间以路点为追击方向，安全评分仍使用真实危险区 */
        const goal = this._navigation.active ? this._navigation.waypoint : targetPosition;
        /** 路点不需要保留敌人间隔 */
        const goalDistance = this._navigation.active ? 0 : keepDistance;
        /** 候选速度的最终选择 */
        let bestX = 0;
        let bestY = 0;
        /** 原地停留评分，保持距离时不会不断左右摆动 */
        let bestScore = this._zones.score(this._position.x, this._position.y, 0, 0, stats.size)
            - (hasTarget ? Math.max(0, Math.abs(Vec3.distance(this._position, goal) - goalDistance) - 8) : 0);
        /** 使用现有碰撞解算预测三百毫秒移动，不穿越薄障碍 */
        const duration = 0.3;
        /** 单步不超过现有角色移动步长 */
        const steps = Math.max(1, Math.ceil(stats.speed * duration / 8));
        for (const direction of this._directions) {
            this._resolved.set(this._position);
            this._candidate.set(this._position.x + direction.x * stats.speed * duration,
                this._position.y + direction.y * stats.speed * duration, this._position.z);
            if (app.combatData.playerCollisionSystem.isDirectPathClear(this._position, this._candidate, stats.size)) {
                this._resolved.set(this._candidate);
            } else {
                // 开阔区域只做一次通路检查，受阻方向才执行与角色相同的分步滑墙。
                for (let step = 0; step < steps; step++) {
                    this._step.set(this._resolved);
                    this._candidate.set(this._step.x + direction.x * stats.speed * duration / steps,
                        this._step.y + direction.y * stats.speed * duration / steps, this._step.z);
                    app.combatData.playerCollisionSystem.resolveWorldMovement(this._step, this._candidate, stats.size, this._resolved);
                }
            }
            /** 碰撞后的实际预测速度 */
            const velocityX = (this._resolved.x - this._position.x) / duration;
            const velocityY = (this._resolved.y - this._position.y) / duration;
            /** 与目标距离的误差，安全评分优先于追击 */
            const distanceError = hasTarget ? Math.max(0, Math.abs(Vec3.distance(this._resolved, goal) - goalDistance) - 8) : 0;
            /** 连续方向略加权，减少临界状态抖动；堵墙方向扣分 */
            const score = this._zones.score(this._position.x, this._position.y, velocityX, velocityY, stats.size)
                - distanceError + (direction.x * this._direction.x + direction.y * this._direction.y) * 2
                - (stats.speed - Math.hypot(velocityX, velocityY)) * 0.2 - 1;
            if (score > bestScore) {
                bestScore = score;
                bestX = direction.x;
                bestY = direction.y;
            }
        }
        this._direction.set(bestX, bestY, 0);
        return this._direction;
    }
}
