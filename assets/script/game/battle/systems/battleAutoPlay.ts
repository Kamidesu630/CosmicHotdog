import { Vec3 } from 'cc';
import app from '../../../app';
import type { HeroStats } from '../../entity/hero/heroStats';
import type { Node } from 'cc';
import { BattleDangerZones, type BattleDangerSource } from './battleDangerZones';
import { BattleUnitType, type BattleUnitRuntime } from './unitRegistrySystem';
import { AutoPlayNavigation } from './autoPlayNavigation';
import { AutoPlayEscape } from './autoPlayEscape';
import type { DropRuntime, TargetLootCollection } from './dropRegistrySystem';
import type { UnitController } from '../../entity/unit/unitController';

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
    /** 方向稳定、受困检测与短程突围预测 */
    private readonly _escape = new AutoPlayEscape();
    /** 附近单位查询缓存 */
    private readonly _nearby: BattleUnitRuntime[] = [];
    /** 当前目标及其出生身份 */
    private _target: BattleUnitRuntime = null;
    /** 附近优先锁定的精英或首领，离开解除范围前保持目标稳定 */
    private _priorityTarget: BattleUnitRuntime = null;
    /** 接近到两倍安全间隔时优先锁定精英或首领 */
    private readonly _priorityAcquireScale = 2;
    /** 离开稍大的范围才解除优先锁定，减少边界反复切换 */
    private readonly _priorityReleaseScale = 2.5;
    /** 当前死亡目标的收取批次，精英或首领接近时保留收取进度 */
    private _targetLoot: TargetLootCollection = null;
    /** 当前正在靠近的掉落点，切换掉落时立即重算绕行 */
    private _lootPosition: Vec3 = null;
    /** 当前输出方向 */
    private readonly _direction = new Vec3();
    /** 玩家坐标缓存 */
    private readonly _position = new Vec3();
    /** 目标坐标缓存 */
    private readonly _targetPosition = new Vec3();
    /** 非精英支线目标的世界坐标缓存 */
    private readonly _sideQuestPosition = new Vec3();
    /** 上次决策的支线目标，目标变更后重置绕行 */
    private _sideQuestTargetNode: Node = null;
    /** 索敌与避让共用的敌人坐标，统一支持缓存坐标与节点实时坐标 */
    private readonly _enemyPosition = new Vec3();
    /** 敌人实际速度复用缓存，供动态通道预测使用 */
    private readonly _enemyVelocity = new Vec3();
    /** 候选移动坐标 */
    private readonly _candidate = new Vec3();
    /** 碰撞修正后的坐标 */
    private readonly _resolved = new Vec3();
    /** 候选路径的上一步坐标 */
    private readonly _step = new Vec3();
    /** 下一次移动决策剩余秒数 */
    private _decisionRemaining = 0;
    /** 两次决策之间的实际累计时间 */
    private _decisionElapsed = 0;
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

    /** 按钮只切换移动托管，自动技能由独立按钮控制 */
    public setEnabled(enabled: boolean) {
        this._sideQuestTargetNode = null;
        this.enabled = enabled;
        this._target = null;
        this._priorityTarget = null;
        this._targetLoot = null;
        this._lootPosition = null;
        this._experienceTarget = null;
        this._navigation.reset();
        this._escape.reset();
        this._direction.set(0, 0, 0);
        this._decisionRemaining = 0;
        this._decisionElapsed = 0;
        this._searchRemaining = 0;
        app.combatData.joystickData.joystickDir.set(0, 0, 0);
        app.combatData.joystickData.joystickRawDir.set(0, 0, 0);
    }

    /** 战斗退出时清理引用，不将托管状态带入下一局 */
    public reset() {
        this._sideQuestTargetNode = null;
        this.enabled = false;
        this._joystickTouchActive = false;
        this._experienceTarget = null;
        this.sources.clear();
        this._navigation.reset();
        this._escape.reset();
        this._zones.clear();
        this._nearby.length = 0;
        this._target = null;
        this._priorityTarget = null;
        this._targetLoot = null;
        this._lootPosition = null;
        this._direction.set(0, 0, 0);
        this._decisionRemaining = 0;
        this._decisionElapsed = 0;
        this._searchRemaining = 0;
    }

    /** 只暂停决策，不跨暂停阶段沿用旧方向 */
    public suspend() {
        this._sideQuestTargetNode = null;
        this._navigation.reset();
        this._escape.reset();
        this._decisionRemaining = 0;
        this._decisionElapsed = 0;
        this._direction.set(0, 0, 0);
    }

    /** 在死亡掉落入队前锁定当前目标，按属性实例身份隔离其他怪物 */
    public beginTargetLoot(ownerStats: object) {
        if (!this.enabled || this._target === null || this._target.stats !== ownerStats) return null;
        if (this._targetLoot === null) this._targetLoot = { entries: [] };
        this._lootPosition = null;
        this._target = null;
        this._priorityTarget = null;
        this._experienceTarget = null;
        this._searchRemaining = 0;
        this.suspend();
        return this._targetLoot;
    }

    /** 每秒最多十次决策与优先目标检测，普通索敌每秒最多五次 */
    public getDirection(deltaTime: number, stats: HeroStats) {
        this._decisionElapsed += deltaTime;
        this._decisionRemaining -= deltaTime;
        this._searchRemaining -= deltaTime;
        if (this._decisionRemaining > 0) return this._direction;
        this._decisionRemaining = 0.1;
        /** 完整决策间隔用于受困检测和导航刷新 */
        const decisionDelta = this._decisionElapsed;
        this._decisionElapsed = 0;
        app.combatData.heroData.node.getWorldPosition(this._position);
        this._escape.begin(this._position, stats.speed, stats.size, decisionDelta);
        /** 当前战斗的单位索引 */
        const registry = app.combatData.unitRegistrySystem;
        /** 沿用角色初始经验拾取半径作为安全间隔 */
        const safeDistance = app.combatData.battleSkillSystem.getAutoPlayKeepDistance();
        /** 空间查询同时供优先目标识别与近身避让复用 */
        const nearbyRadius = Math.max(800, safeDistance * this._priorityReleaseScale + stats.size + 120);
        registry.getUnitsByTypeNearWorldPosition(this._position, nearbyRadius, BattleUnitType.ENEMY, this._nearby);
        /** 本轮开始时的优先目标，变化时立即丢弃旧绕行 */
        const previousPriority = this._priorityTarget;
        if (this._priorityTarget !== null) {
            // 检查出生身份，死亡或回池后的旧单位不能继续保持锁定。
            if (registry.getUnit(this._priorityTarget.unitId) !== this._priorityTarget
                || this._priorityTarget.stats.isDead || !this._priorityTarget.node.activeInHierarchy) {
                this._priorityTarget = null;
            } else {
                registry.getUnitWorldPositionByNode(this._priorityTarget.node, this._enemyPosition);
                /** 解除范围按双方碰撞边缘计算 */
                const releaseDistance = safeDistance * this._priorityReleaseScale + stats.size + this._priorityTarget.stats.size;
                if (Vec3.squaredDistance(this._position, this._enemyPosition) > releaseDistance * releaseDistance) this._priorityTarget = null;
            }
        }
        if (this._priorityTarget === null) {
            /** 初次接管时选择范围内最近的精英或首领 */
            let nearestPrioritySq = Infinity;
            for (const enemy of this._nearby) {
                if (enemy.stats.isDead || !enemy.node.activeInHierarchy) continue;
                /** 固定注册的单位控制器决定怪物类型 */
                const controller = enemy.controller as UnitController;
                if (controller.unitType !== 'elites' && controller.unitType !== 'boss') continue;
                registry.getUnitWorldPositionByNode(enemy.node, this._enemyPosition);
                /** 接管范围与当前候选的实际距离平方 */
                const acquireDistance = safeDistance * this._priorityAcquireScale + stats.size + enemy.stats.size;
                const distanceSq = Vec3.squaredDistance(this._position, this._enemyPosition);
                if (distanceSq <= acquireDistance * acquireDistance && distanceSq < nearestPrioritySq) {
                    nearestPrioritySq = distanceSq;
                    this._priorityTarget = enemy;
                }
            }
        }
        if (previousPriority !== this._priorityTarget) {
            this._target = this._priorityTarget;
            this._searchRemaining = 0;
            this._navigation.reset();
        }
        if (this._priorityTarget !== null) this._target = this._priorityTarget;
        /** 当前批次中最近的未完成掉落位置 */
        let lootPosition: Vec3 = null;
        if (this._targetLoot !== null) {
            /** 同一批次优先靠近最近的剩余掉落 */
            let nearestLootSq = Infinity;
            for (const entry of this._targetLoot.entries) {
                if (entry.isCollected) continue;
                app.combatData.dropRegistrySystem.tryPickupTargetLoot(entry, this._position, stats.pickupRadius);
                if (entry.isCollected) continue;
                /** 当前掉落的距离平方 */
                const distanceSq = Vec3.squaredDistance(this._position, entry.position);
                if (distanceSq < nearestLootSq) {
                    nearestLootSq = distanceSq;
                    lootPosition = entry.position;
                }
            }
            if (lootPosition === null) {
                this._targetLoot = null;
                this._searchRemaining = 0;
                this._navigation.reset();
            }
        }
        if (lootPosition !== this._lootPosition) this._navigation.reset();
        this._lootPosition = lootPosition;
        // 死亡和对象池复用属于明确的跨帧生命周期变化，旧出生身份不能继续追踪。
        if (this._target !== null && (registry.getUnit(this._target.unitId) !== this._target || this._target.stats.isDead)) {
            this._target = null;
            this._navigation.reset();
            this._searchRemaining = 0;
        }
        if (this._priorityTarget === null && this._targetLoot === null && this._searchRemaining <= 0) {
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

        /** 每轮读取有效支线目标，转化完成后立即切换下一位士兵 */
        const sideQuest = app.combatData.commonBattleHUD.getAutoPlaySideQuestTarget(this._position, this._sideQuestPosition);
        if ((sideQuest === null ? null : sideQuest.node) !== this._sideQuestTargetNode) this._navigation.reset();
        this._sideQuestTargetNode = sideQuest === null ? null : sideQuest.node;
        /** 有非精英支线时先完成交互，避免被沿途经验反复引走 */
        const experience = sideQuest === null && this._priorityTarget === null && this._targetLoot === null
            ? app.combatData.dropRegistrySystem.findNearestExperience(this._position, this._experienceSearchRadius) : null;
        if (experience !== this._experienceTarget) this._navigation.reset();
        this._experienceTarget = experience;
        /** 非精英支线优先前往，危险仍统一交给避让评分处理 */
        const targetPosition = sideQuest !== null ? this._sideQuestPosition : this._priorityTarget !== null ? this._targetPosition
            : lootPosition !== null ? lootPosition : experience === null ? this._targetPosition : experience.worldPosition;
        /** 当前是否有需要靠近的目标 */
        const hasTarget = sideQuest !== null || lootPosition !== null || experience !== null || this._target !== null;
        /** 圈内自由避让，靠近边缘时增加柔性代价，真实危险仍可驱动出圈 */
        const captureRadius = sideQuest === null ? 0 : Math.max(0, sideQuest.radius - stats.size);

        this._zones.begin(this._position.x, this._position.y, stats.speed * 0.5 + stats.size + 8);
        for (const source of this.sources) source.collectAutoPlayDangers(this._zones);
        for (const enemy of this._nearby) {
            if (enemy.stats.isDead) continue;
            registry.getUnitWorldPositionByNode(enemy.node, this._enemyPosition);
            enemy.move.writeCurrentVelocity(this._enemyVelocity);
            this._escape.addEnemy(this._enemyPosition, enemy.stats.size, this._enemyVelocity);
            this._zones.unitCircle(this._enemyPosition.x, this._enemyPosition.y, enemy.stats.size);
            /** 多只精英或首领同时接近时，也避开非当前目标的近身区域 */
            const controller = enemy.controller as UnitController;
            if (controller.unitType === 'elites' || controller.unitType === 'boss') {
                this._zones.avoidanceCircle(this._enemyPosition.x, this._enemyPosition.y, enemy.stats.size + safeDistance);
            }
        }
        /** 以碰撞边缘计算间隔，避免大型首领与角色重叠 */
        const keepDistance = sideQuest !== null || this._priorityTarget === null && (lootPosition !== null || experience !== null)
            ? 0 : safeDistance + stats.size + (this._target === null ? 0 : this._target.stats.size);
        /** 当前目标距离 */
        const currentDistance = Vec3.distance(this._position, targetPosition);
        if (hasTarget && currentDistance > Math.max(captureRadius, keepDistance) + 8) {
            this._navigation.update(decisionDelta, this._position, targetPosition, stats.size, app.combatData.playerCollisionSystem);
        } else this._navigation.reset();
        /** 绕行期间以路点为追击方向，安全评分仍使用真实危险区 */
        const goal = this._navigation.active ? this._navigation.waypoint : targetPosition;
        /** 路点不需要保留敌人间隔 */
        const goalDistance = this._navigation.active ? 0 : keepDistance;
        /** 候选速度的最终选择 */
        let bestX = 0;
        let bestY = 0;
        /** 上轮方向本轮的实际评分，用于抑制收益很小的大角度改向 */
        let previousDirectionScore = -Infinity;
        /** 原地停留评分，保持距离时不会不断左右摆动 */
        let bestScore = this._zones.score(this._position.x, this._position.y, 0, 0, stats.size)
            - this.getGoalPenalty(this._position, goal, goalDistance, captureRadius, hasTarget);
        /** 使用现有碰撞解算预测三百毫秒移动，不穿越薄障碍 */
        const duration = 0.3;
        /** 短路点只预测到可达距离，避免越点惩罚导致尚未到达就停步 */
        const goalDuration = this._navigation.active
            ? Math.min(duration, Vec3.distance(this._position, goal) / Math.max(1, stats.speed)) : duration;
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
            // 路点距离评分缩短预测，碰撞与危险评分仍保留完整预测范围。
            this._candidate.set(this._position.x + velocityX * goalDuration,
                this._position.y + velocityY * goalDuration, this._position.z);
            /** 与目标距离的误差，安全评分优先于追击 */
            const distanceError = this.getGoalPenalty(this._candidate, goal, goalDistance, captureRadius, hasTarget);
            /** 连续方向略加权，减少临界状态抖动；堵墙方向扣分 */
            const score = this._zones.score(this._position.x, this._position.y, velocityX, velocityY, stats.size)
                - distanceError + (direction.x * this._direction.x + direction.y * this._direction.y) * 2
                - (stats.speed - Math.hypot(velocityX, velocityY)) * 0.2 - 1;
            if (direction.x * this._direction.x + direction.y * this._direction.y > 0.999) previousDirectionScore = score;
            if (score > bestScore) {
                bestScore = score;
                bestX = direction.x;
                bestY = direction.y;
            }
        }
        // 只有移动方向之间的小收益切换才保持原方向，正常到达目标仍允许停下。
        if ((bestX !== 0 || bestY !== 0) && previousDirectionScore !== -Infinity
            && bestX * this._direction.x + bestY * this._direction.y < 0.5 && bestScore - previousDirectionScore <= 8) {
            bestX = this._direction.x;
            bestY = this._direction.y;
        }
        if (this._escape.shouldEscape(bestX, bestY)) {
            this._escape.choose(this._directions, app.combatData.playerCollisionSystem, this._zones);
            bestX = this._escape.direction.x;
            bestY = this._escape.direction.y;
        }
        this._direction.set(bestX, bestY, 0);
        this._escape.recordDirection(this._direction);
        return this._direction;
    }

    /** 占领范围内不强迫回圆心，危险惩罚超过出圈代价时允许撤离 */
    private getGoalPenalty(position: Vec3, goal: Vec3, goalDistance: number, captureRadius: number, hasTarget: boolean) {
        if (!hasTarget) return 0;
        if (captureRadius > 0 && !this._navigation.active) {
            return Math.max(0, Vec3.distance(position, this._sideQuestPosition) - captureRadius) * 3;
        }
        return Math.max(0, Math.abs(Vec3.distance(position, goal) - goalDistance) - 8);
    }
}
