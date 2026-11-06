import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BattleFrameTaskCategory } from '../../battle/systems/battleFrameScheduler';
import { EliteBrain } from './eliteBrain';
import { UnitStatus } from './unitStatus';
import type { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import type { DeathTransference } from '../../battle/systems/battleSkillSystem/bossSkill/deathTransference';

const { ccclass } = _decorator;

/** Boss 复用精英怪的技能冷却、索敌、随机选技与施法间隔逻辑。 */
@ccclass('BossBrain')
export class BossBrain extends EliteBrain {
    /** 传送按玩家距离单独判定，不参与普通技能的等概率池 */
    protected selectReadySkill(distanceSq: number) {
        /** 本次出生持有的传送技能 */
        const teleport = this._skills.find(skill => skill.configSkillId === 110) as DeathTransference | undefined;
        if (teleport !== undefined && teleport.isSkillReady()) {
            /** 只在技能决策时计算一次玩家距离 */
            const heroDistanceSq = Vec3.squaredDistance(this.node.worldPosition, this._heroNode.worldPosition);
            /** 当前配置距离对应的传送概率 */
            const probability = teleport.getSelectionProbability(heroDistanceSq);
            if (probability > 0 && Math.random() < probability) return teleport;
        }
        return super.selectReadySkill(distanceSq, teleport === undefined ? null : teleport);
    }

    /** 仅缩短两次主技能的间隔，独立冷却和前摇继续由技能维护。 */
    protected onSkillFinished(completed: boolean, skill?: BaseEnemySkill) {
        super.onSkillFinished(completed);
        if (completed && skill !== undefined && skill.configSkillId === 110) {
            for (const other of this._skills) {
                if (other !== skill) other.resetSkillCooldown();
            }
            this._skillCastIntervalRemaining = 0;
            return;
        }
        /** 未配置时保留旧版三至六秒随机间隔 */
        const config = this.unitController.unitData;
        if (!completed || config.bossSkillIntervalMultipliers === undefined) return;
        /** 当前难度，超过末档时使用最后一个倍率 */
        const level = this.unitController.unitData.bossLevel;
        if (!Number.isSafeInteger(level) || level < 1 || !Number.isFinite(config.bossSkillIntervalMin) || config.bossSkillIntervalMin < 0
            || !Number.isFinite(config.bossSkillIntervalMax) || config.bossSkillIntervalMax < config.bossSkillIntervalMin
            || !Number.isFinite(config.bossSkillIntervalMinimum) || config.bossSkillIntervalMinimum < 0
            || !Array.isArray(config.bossSkillIntervalMultipliers) || config.bossSkillIntervalMultipliers.length === 0
            || config.bossSkillIntervalMultipliers.some((value, index) => !Number.isFinite(value) || value <= 0
                || (index > 0 && value > config.bossSkillIntervalMultipliers[index - 1]))) {
            throw new Error('[BossBrain] 全局技能间隔配置非法');
        }
        /** 复用原随机抽样，保持基础区间内均匀分布 */
        const random = (this._skillCastIntervalRemaining - 3) / 3;
        this._skillCastIntervalRemaining = Math.max(config.bossSkillIntervalMinimum,
            (config.bossSkillIntervalMin + random * (config.bossSkillIntervalMax - config.bossSkillIntervalMin)) * config.bossSkillIntervalMultipliers[Math.min(level - 1, config.bossSkillIntervalMultipliers.length - 1)]);
    }
    /** 是否已激活仇恨，激活后持续执行 Boss 决策 */
    private _hasHatred: boolean = true;
    /** 当前地图是否允许无仇恨游荡 */
    private _isDaytime = false;
    /** 游荡决策倒计时，避免每帧查询地图通道 */
    private _wanderDecisionRemaining = 0;
    /** 本段游荡剩余时间，防止被阻挡后持续朝同一点移动 */
    private _wanderRemaining = 0;
    /** 触发传送的玩家距离平方 */
    private readonly _teleportDistanceSq = 6000 * 6000;
    /** 游荡时复用的自身世界坐标 */
    private readonly _wanderWorldPosition = new Vec3();
    /** 游荡时复用的目标世界坐标 */
    private readonly _wanderTargetPosition = new Vec3();

    /** Boss 使用独立的 AI 分帧调度分类 */
    protected get frameTaskCategory() {
        return BattleFrameTaskCategory.BOSS_AI;
    }

    /** 初始化仇恨状态与精英怪共用的技能运行时 */
    public addListener() {
        this._hasHatred = this.unitController.unitData.hatred !== false;
        this._isDaytime = app.dataConfig.getTable('mapData')[String(app.combatData.mapId)].daytime === true;
        this._wanderDecisionRemaining = 0;
        this._wanderRemaining = 0;
        super.addListener();
    }

    /** 存档读取当前仇恨状态 */
    public get hasHatred() {
        return this._hasHatred;
    }

    /** 白天主表清场后立即入战，并让死亡传送重新进入可选状态。 */
    public activateAfterMainWavesCleared() {
        // 续局首领可能仍在异步装配技能，待装配完成后由波次调度重试。
        if (!this._skillsReady) return false;
        /** 所有主线首领都持有的死亡传送技能。 */
        const teleport = this._skills.find(skill => skill.configSkillId === 110);
        teleport.resetSkillCooldown();
        this._skillCastIntervalRemaining = 0;
        this.activateHatredByPlayerAttack(this._heroNode);
        return true;
    }

    /** 玩家首次攻击激活仇恨并开始 Boss 决策 */
    public activateHatredByPlayerAttack(casterNode: Node | undefined) {
        if (this._hasHatred || casterNode !== this._heroNode) {
            return;
        }
        this._hasHatred = true;
        this.unitController.setStatus(UnitStatus.IDLE);
        this.registerToCurrentAiScheduler();
        app.combatData.commonBattleHUD.startBossBattleByHatred(this.unitStats);
    }

    /** 战斗过场期间暂停 Boss 决策 */
    public processFrameTask(deltaTime: number) {
        if (app.combatData.isBattleTransitionPlaying) {
            return;
        }
        if (!this._hasHatred) {
            this.processDaytimeWander(deltaTime);
            return;
        }
        super.processFrameTask(deltaTime);
    }

    /** 白天无仇恨时仅游荡，激活仇恨后沿用原有战斗决策 */
    private processDaytimeWander(deltaTime: number) {
        if (!this._isDaytime || !app.commonModel.gameStatus || !this.node.activeInHierarchy
            || this.unitStats.isDead || this.unitController.getCurrentStatus() === UnitStatus.DIE
            || app.combatData.isEnemyRetreating) return;
        if (app.combatData.battleEffectSystem.isUnitHardControlled(this.node)) {
            this.unitController.forceStunIdleState();
            return;
        }
        if (this.unitController.isBusy() || app.combatData.battleEffectSystem.isUnitKnockedBack(this.node)) return;
        this._wanderRemaining -= deltaTime;
        this._wanderDecisionRemaining -= deltaTime;
        if (this._wanderDecisionRemaining > 0) return;
        this._wanderDecisionRemaining = 0.5;
        this.node.getWorldPosition(this._wanderWorldPosition);
        if (Vec3.squaredDistance(this._wanderWorldPosition, this._heroNode.worldPosition) > this._teleportDistanceSq) {
            /** 复用 Boss 生成时以玩家为中心的屏外随机可行走点 */
            const spawnSystem = app.combatData.enemySpawnSystems;
            /** 本次传送落点，采样失败时保留当前位置并在下次决策重试 */
            const teleportPosition = spawnSystem.findOuterCircleWalkableWorldPosition(spawnSystem.getOuterCircleRadius(true));
            if (teleportPosition === null) {
                console.warn('[BossBrain] 白天游荡传送未找到可行走落点');
                return;
            }
            this.unitController.unitMove.teleportToWorldPosition(teleportPosition);
            app.audioMgr.playBossLaughClip();
            this._wanderWorldPosition.set(teleportPosition);
            this._wanderRemaining = 0;
        }
        if (this.unitController.unitMove.isMoving && this._wanderRemaining > 0) return;
        this.unitController.setStatus(UnitStatus.IDLE);
        /** 当前地图碰撞查询系统 */
        const collisionSystem = app.combatData.playerCollisionSystem;
        for (let i = 0; i < 8; i++) {
            /** 本段游荡的随机方向 */
            const angle = Math.random() * Math.PI * 2;
            /** 本段游荡的随机距离 */
            const distance = 300 + Math.random() * 600;
            this._wanderTargetPosition.set(
                this._wanderWorldPosition.x + Math.cos(angle) * distance,
                this._wanderWorldPosition.y + Math.sin(angle) * distance,
                this._wanderWorldPosition.z,
            );
            // 与 Boss 出生点保持零半径选点，移动沿用现有直线规则，避免传送后被障碍包围盒困住。
            if (!collisionSystem.isWorldPositionWalkable(this._wanderTargetPosition, 0)) continue;
            this._wanderRemaining = 4 + Math.random() * 4;
            this.unitController.moveToPosition(this._wanderTargetPosition, 10);
            return;
        }
    }

    /** 白天被动 Boss 同样注册分帧任务，夜间仍等待仇恨激活 */
    protected registerToCurrentAiScheduler() {
        if (this._hasHatred || this._isDaytime) {
            super.registerToCurrentAiScheduler();
        }
    }
}
