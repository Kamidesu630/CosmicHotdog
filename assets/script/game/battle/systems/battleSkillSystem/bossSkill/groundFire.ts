import { _decorator, Animation, Node, Prefab, Vec3 } from 'cc';
import type { BattleDangerZones } from '../../battleDangerZones';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { UnitController } from '../../../../entity/unit/unitController';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { CircularSkillIndicator } from '../../../ui/indicator/circularSkillIndicator';
import { BaseEnemySkill } from './baseEnemySkill';
import { GroundFireDetachedRunner, GroundFireInstanceRuntime } from './groundFireDetachedRunner';

const { ccclass } = _decorator;

/** 地火技能编号 */
const GROUND_FIRE_SKILL_ID = 106;
/** 地火固定资源分包 */
const GROUND_FIRE_BUNDLE = 'skill';
/** 地火触发特效固定资源路径 */
const GROUND_FIRE_CAST_EFFECT_PREFAB_PATH = 'enemySkill/groundFire/prefab/halfSlashEffect';

/** 敌方圆形指示器对象池键 */
const ENEMY_CIRCLE_INDICATOR_POOL_KEY = 'redCircle_1';
/** 地火触发特效对象池键 */
const GROUND_FIRE_CAST_EFFECT_POOL_KEY = 'groundFireCastEffect';
/** 地火触发特效预热数量 */
const GROUND_FIRE_CAST_EFFECT_WARM_COUNT = 8;
/** 地火触发特效对象池最大容量 */
const GROUND_FIRE_CAST_EFFECT_MAX_COUNT = 100;

/** 地火技能组件 */
@ccclass('GroundFire')
export class GroundFire extends BaseEnemySkill {
    /** 技能日志名 */
    private static readonly SKILL_NAME: string = 'GroundFire';

    /** 技能持续时长 */
    public configDurationSeconds: number = 6;

    /** 地火生成间隔 */
    public configSpawnIntervalSeconds: number = 0.4;

    /** 地火半径 */
    public configRadius: number = 100;

    /** 触发技能特效预制体 */
    private _castEffectPrefab: Prefab = null;

    /** 当前是否处于技能流程中 */
    private _isCasting: boolean = false;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 是否已经结束新地火生成 */
    private _isSpawnStopped: boolean = false;

    /** 是否已经进入触发后动画阶段 */
    private _hasPlayedTriggeredAnimation: boolean = false;

    /** 技能持续剩余时间 */
    private _durationRemaining: number = 0;

    /** 下次生成剩余时间 */
    private _spawnIntervalRemaining: number = 0;

    /** 当前锁定目标节点 */
    private _lockedTargetNode: Node = null;
    /** 本轮锁定目标的注册实例，避免跨帧追踪对象池复用后的新单位 */
    private _lockedTargetRuntime: BattleUnitRuntime | null = null;

    /** 当前目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 地火实例列表 */
    private _groundFireInstanceList: GroundFireInstanceRuntime[] = [];

    /** 伤害效果缓存 */
    private _damageEffectList: EffectRuntime[] = [];

    /** 效果上下文缓存 */
    private _effectContext: EffectApplyContext = null;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    /** 是否已经请求过结束技能 */
    private _isFinishRequested: boolean = false;

    /** 是否已经释放过施法控制权 */
    private _isControlReleased: boolean = false;

    /** 是否正在等待释放施法控制权 */
    private _isControlReleasePending: boolean = false;

    /** 施法控制释放剩余时间 */
    private _controlReleaseRemaining: number = 0;

    /** 地火控制权释放后仍保留每个尚未爆发的危险区 */
    public collectAutoPlayDangers(zones: BattleDangerZones) {
        for (const fire of this._groundFireInstanceList) {
            if (!fire.isDisposed) zones.circle(fire.centerWorldPosition.x, fire.centerWorldPosition.y, this.configRadius, fire.reactionRemaining);
        }
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.ensureCastEffectPoolRegistered();
    }

    /** 当前是否处于技能流程中 */
    public get isCasting() {
        return this._isCasting;
    }

    /** 仅在触发动画结束前阻断施法者的常规行为与后续技能 */
    public get shouldBlockOtherSkillsDuringCasting() {
        return !this._isControlReleased;
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeEnemySkillConfig(skillId: number) {
        if (skillId !== GROUND_FIRE_SKILL_ID) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configSkillId = GROUND_FIRE_SKILL_ID;
        this.configReactionDuration = 3;
        this.configDamage = 250;
        this.configCooldownSeconds = 10;
        this.configSearchRange = 400;
        this.enableCastAnimationName = true;
        this.castAnimationName = 'idle';
        this.enableTriggeredAnimationName = true;
        this.triggeredAnimationName = 'attack';
        this.triggeredAnimationDuration = 0.5;
        this.configDurationSeconds = 6;
        this.configSpawnIntervalSeconds = 0.4;
        this.configRadius = 100;
    }

    /** 提前加载固定表现资源 */
    public async prepareEnemySkillResources() {
        await app.loadResMgr.loadBundle(GROUND_FIRE_BUNDLE);
        this._castEffectPrefab = await app.loadResMgr.loadAsset<Prefab>(
            GROUND_FIRE_CAST_EFFECT_PREFAB_PATH,
            Prefab,
            GROUND_FIRE_BUNDLE,
        );
    }

    /** 按目标节点触发一次地火技能 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (targetNode === null) {
            throw new Error(`[${GroundFire.SKILL_NAME}] triggerByTargetNode 的 targetNode 不能为空`);
        }
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.validateConfig();
        if (!this.canStartSkill(ignoreCooldown)) {
            return Promise.resolve(false);
        }
        /** 连续地火只跟随本次索敌的存活单位 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null || targetRuntime.stats.isDead || targetRuntime.stats.currentHp <= 0) {
            return Promise.resolve(false);
        }
        this._lockedTargetNode = targetNode;
        this._lockedTargetRuntime = targetRuntime;
        this._isCasting = true;
        this._isCompleted = false;
        this._isSpawnStopped = false;
        this._hasPlayedTriggeredAnimation = false;
        this._durationRemaining = this.configDurationSeconds;
        this._spawnIntervalRemaining = this.configSpawnIntervalSeconds;
        this._isFinishRequested = false;
        this._isControlReleased = false;
        this._isControlReleasePending = false;
        this._controlReleaseRemaining = 0;
        this.resetTriggeredFinishState();
        this.buildDamageEffectList();
        this.buildEffectContext();
        this.lockSkillState();
        this.playCastStageAnimation();
        this.trySpawnGroundFireAtLockedTarget(reactionSeconds);
        return new Promise<boolean>((resolve) => {
            this._finishResolver = resolve;
        });
    }

    /** 取消当前技能流程 */
    public cancelSkill() {
        this.invalidateBarrage();
        if (!this._isCasting) {
            return;
        }
        this.finalizeSkill(false);
    }

    /** 施法单位死亡时停止继续生成，保留已生成地火继续运行 */
    public onCasterDeath() {
        this.invalidateBarrage();
        if (!this._isCasting) {
            return;
        }
        this._isSpawnStopped = true;
        this._durationRemaining = 0;
        this._spawnIntervalRemaining = 0;
        this._lockedTargetNode = null;
        this._lockedTargetRuntime = null;
        this.detachGroundFireInstancesOnCasterDeath();
        this.finalizeSkill(false);
    }

    protected update(dt: number) {
        super.update(dt);
        if (!this._isCasting) {
            return;
        }
        if (this.shouldPauseSkillUpdate()) {
            return;
        }
        if (!this.node.active) {
            this.finalizeSkill(false);
            return;
        }
        if (dt <= 0) {
            return;
        }
        if (!this._isCasting) {
            return;
        }

        this.updateControlRelease(dt);
        this.updateSpawnStage(dt);
        this.updateGroundFireInstances(dt);

        if ((this._isSpawnStopped || this._durationRemaining <= 0) && this._groundFireInstanceList.length <= 0) {
            this.requestFinishSkill(true);
        }
    }

    /** 推进生成阶段 */
    private updateSpawnStage(dt: number) {
        if (this._isSpawnStopped) {
            return;
        }
        this._durationRemaining -= dt;
        if (this._durationRemaining <= 0) {
            this._durationRemaining = 0;
            this._isSpawnStopped = true;
            return;
        }
        this._spawnIntervalRemaining -= dt;
        while (this._spawnIntervalRemaining <= 0 && !this._isSpawnStopped) {
            this.trySpawnGroundFireAtLockedTarget();
            if (this._isSpawnStopped) {
                return;
            }
            this._spawnIntervalRemaining += this.configSpawnIntervalSeconds;
        }
    }

    /** 推进全部地火实例 */
    private updateGroundFireInstances(dt: number) {
        for (let i = this._groundFireInstanceList.length - 1; i >= 0; i--) {
            const fireInstance = this._groundFireInstanceList[i];
            fireInstance.reactionRemaining -= dt;
            this.refreshGroundFireIndicatorProgress(fireInstance);
            if (fireInstance.reactionRemaining > 0) {
                continue;
            }
            fireInstance.reactionRemaining = 0;
            this.playCastEffect(fireInstance.centerWorldPosition);
            app.audioMgr.playLightningClip();
            this.executeGroundFireDamage(fireInstance);
            this.emitExtraBarrage(fireInstance.centerWorldPosition);
            this.disposeGroundFireInstance(fireInstance);
            this._groundFireInstanceList.splice(i, 1);
        }
    }

    /** 尝试在锁定目标脚下生成一个地火 */
    private trySpawnGroundFireAtLockedTarget(reactionSeconds?: number) {
        if (!this.canReadLockedTargetWorldPosition(this._targetWorldPosition)) {
            this._isSpawnStopped = true;
            return;
        }
        if (!this._hasPlayedTriggeredAnimation) {
            this._hasPlayedTriggeredAnimation = true;
            this.playTriggeredStageAnimation();
            this.requestReleaseCasterControl();
        }
        const fireReaction = this.readCurrentReactionDuration(reactionSeconds);
        const fireInstance: GroundFireInstanceRuntime = {
            centerWorldPosition: new Vec3(
                this._targetWorldPosition.x,
                this._targetWorldPosition.y,
                this._targetWorldPosition.z,
            ),
            reactionRemaining: fireReaction,
            reactionTotalDuration: fireReaction,
            indicatorNode: null,
            indicatorView: null,
            isDisposed: false,
            isDetachedRunning: false,
        };
        this._groundFireInstanceList.push(fireInstance);
        this.showGroundFireIndicator(fireInstance);
    }

    /** 推进施法控制释放倒计时 */
    private updateControlRelease(dt: number) {
        if (!this._isControlReleasePending) {
            return;
        }
        this._controlReleaseRemaining -= dt;
        if (this._controlReleaseRemaining > 0) {
            return;
        }
        this.releaseCasterControl(true);
    }

    /** 请求释放施法控制权 */
    private requestReleaseCasterControl() {
        if (this._isControlReleased) {
            return;
        }
        if (this._isControlReleasePending) {
            return;
        }
        if (!this.enableTriggeredAnimationName || this.triggeredAnimationDuration <= 0) {
            this.releaseCasterControl(true);
            return;
        }
        this._isControlReleasePending = true;
        this._controlReleaseRemaining = this.triggeredAnimationDuration;
    }

    /** 释放施法控制权并结束 BossBrain 等待 */
    private releaseCasterControl(isCompleted: boolean) {
        if (this._isControlReleased) {
            return;
        }
        this._isControlReleased = true;
        this._isControlReleasePending = false;
        this._controlReleaseRemaining = 0;
        this.unlockSkillState();
        if (this.caster.campId === 2) app.combatData.autoPlay.sources.add(this);
        const finishResolver = this._finishResolver;
        this._finishResolver = null;
        if (finishResolver !== null) {
            finishResolver(isCompleted);
        }
    }

    /** 显示单个地火的红色圆形指示器 */
    private async showGroundFireIndicator(fireInstance: GroundFireInstanceRuntime) {
        const indicatorNode = await app.objectPoolManager.spawnAndInit(
            ENEMY_CIRCLE_INDICATOR_POOL_KEY,
            null,
            app.combatData.worldRoot.mapRoot,
            fireInstance.centerWorldPosition,
        );
        if (fireInstance.isDisposed) {
            app.objectPoolManager.recycle(ENEMY_CIRCLE_INDICATOR_POOL_KEY, indicatorNode);
            return;
        }
        if (!this._isCasting && !fireInstance.isDetachedRunning) {
            app.objectPoolManager.recycle(ENEMY_CIRCLE_INDICATOR_POOL_KEY, indicatorNode);
            return;
        }
        indicatorNode.active = false;
        fireInstance.indicatorNode = indicatorNode;
        fireInstance.indicatorView = app.objectPoolManager.getCachedScript<CircularSkillIndicator>(indicatorNode);
        fireInstance.indicatorView.setRadius(this.configRadius);
        fireInstance.indicatorView.setProgress(0);
        fireInstance.indicatorView.refreshIndicator(fireInstance.centerWorldPosition, Vec3.UP, 0);
        indicatorNode.active = true;
    }

    /** 刷新单个地火实例的进度 */
    private refreshGroundFireIndicatorProgress(fireInstance: GroundFireInstanceRuntime) {
        if (fireInstance.indicatorView === null) {
            return;
        }
        if (fireInstance.reactionTotalDuration <= 0) {
            fireInstance.indicatorView.setProgress(1);
            return;
        }
        const progress = (fireInstance.reactionTotalDuration - fireInstance.reactionRemaining) / fireInstance.reactionTotalDuration;
        fireInstance.indicatorView.setProgress(progress);
    }

    /** 执行单个地火的伤害结算 */
    private executeGroundFireDamage(fireInstance: GroundFireInstanceRuntime) {
        const unitRuntime = this.requireUnitRuntime();
        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            fireInstance.centerWorldPosition,
            unitRuntime.campId,
            this.configRadius,
        );
        for (let i = 0; i < hitRuntimeList.length; i++) {
            app.combatData.battleEffectSystem.applyEffectList(
                this._damageEffectList,
                this._effectContext,
                hitRuntimeList[i].node,
                hitRuntimeList[i],
            );
        }
    }

    /** 回收单个地火实例 */
    private disposeGroundFireInstance(fireInstance: GroundFireInstanceRuntime) {
        fireInstance.isDisposed = true;
        fireInstance.isDetachedRunning = false;
        if (fireInstance.indicatorNode === null) {
            return;
        }
        fireInstance.indicatorNode.active = false;
        app.objectPoolManager.recycle(ENEMY_CIRCLE_INDICATOR_POOL_KEY, fireInstance.indicatorNode);
        fireInstance.indicatorNode = null;
        fireInstance.indicatorView = null;
    }

    /** 请求结束技能流程 */
    private requestFinishSkill(isCompleted: boolean) {
        if (this._isFinishRequested) {
            return;
        }
        this._isFinishRequested = true;
        this.finalizeSkill(isCompleted);
    }

    /** 最终结束技能流程 */
    private finalizeSkill(isCompleted: boolean) {
        app.combatData.autoPlay.sources.delete(this);
        if (!this._isControlReleased) {
            this.unlockSkillState();
        }
        this.consumeCooldownOnCompleted(isCompleted);
        this._isCompleted = isCompleted;
        this._isCasting = false;
        this._isSpawnStopped = true;
        this._hasPlayedTriggeredAnimation = false;
        this._durationRemaining = 0;
        this._spawnIntervalRemaining = 0;
        this._isFinishRequested = false;
        this._isControlReleased = false;
        this._isControlReleasePending = false;
        this._controlReleaseRemaining = 0;
        this._lockedTargetNode = null;
        this._lockedTargetRuntime = null;
        this.resetTriggeredFinishState();
        for (let i = 0; i < this._groundFireInstanceList.length; i++) {
            this.disposeGroundFireInstance(this._groundFireInstanceList[i]);
        }
        this._groundFireInstanceList.length = 0;
        if (this._finishResolver !== null) {
            const finishResolver = this._finishResolver;
            this._finishResolver = null;
            finishResolver(this._isCompleted);
        }
    }

    /** 施法单位死亡时转移已生成地火实例 */
    private detachGroundFireInstancesOnCasterDeath() {
        if (this._groundFireInstanceList.length <= 0) {
            return;
        }
        /** 脱离施法者后的地火运行节点 */
        const detachedRunnerNode = new Node('groundFireDetachedRunner');
        app.combatData.worldRoot.mapRoot.addChild(detachedRunnerNode);
        /** 脱离施法者后的地火运行脚本 */
        const detachedRunner = detachedRunnerNode.addComponent(GroundFireDetachedRunner);
        /** 已生成地火实例列表 */
        const detachedInstanceList: GroundFireInstanceRuntime[] = [];
        for (let i = 0; i < this._groundFireInstanceList.length; i++) {
            const fireInstance = this._groundFireInstanceList[i];
            fireInstance.isDetachedRunning = true;
            detachedInstanceList.push(fireInstance);
        }
        detachedRunner.initDetachedRuntime(
            detachedInstanceList,
            this.configRadius,
            this._damageEffectList,
            this.buildDetachedEffectContext(detachedRunnerNode),
            this.readDetachedCampId(),
            this._castEffectPrefab,
        );
        this._groundFireInstanceList.length = 0;
    }

    /** 构建伤害效果缓存 */
    private buildDamageEffectList() {
        this._damageEffectList.length = 0;
        this._damageEffectList.push(this.buildDamageEffect('bossGroundFireDamage'));
    }

    /** 构建效果上下文缓存 */
    private buildEffectContext() {
        this._effectContext = {
            sourceType: 'bossSkill',
            sourceId: this.configSkillId | 0,
            casterNode: this.node,
        };
    }

    /** 确保地火触发特效对象池已注册 */
    private ensureCastEffectPoolRegistered() {
        app.objectPoolManager.registerConfig(
            GROUND_FIRE_CAST_EFFECT_POOL_KEY,
            this._castEffectPrefab,
            GROUND_FIRE_CAST_EFFECT_WARM_COUNT,
            GROUND_FIRE_CAST_EFFECT_MAX_COUNT,
        );
    }

    /** 在地火爆发位置播放触发特效 */
    private async playCastEffect(worldPosition: Vec3) {
        const effectNode = await app.objectPoolManager.spawnAndInit(
            GROUND_FIRE_CAST_EFFECT_POOL_KEY,
            undefined,
            app.combatData.worldRoot.mapRoot,
            worldPosition,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        /** 特效原始有效范围为100×100，根节点按实际伤害直径等比缩放。 */
        const effectScale = this.configRadius * 2 / 100;
        effectNode.setScale(effectScale, effectScale, 1);
        this.playCastEffectAnimation(effectNode);
    }

    /** 播放地火触发特效根节点默认动画并在结束后回收 */
    private playCastEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 触发特效根节点缺少 Animation 组件: node=${effectNode.name}`);
        }
        if (animation.defaultClip === null) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 触发特效根节点缺少默认动画: node=${effectNode.name}`);
        }
        const onFinished = () => {
            animation.off(Animation.EventType.FINISHED, onFinished, this);
            if (!effectNode.isValid) {
                return;
            }
            app.objectPoolManager.recycle(GROUND_FIRE_CAST_EFFECT_POOL_KEY, effectNode);
        };
        animation.off(Animation.EventType.FINISHED, onFinished, this);
        animation.on(Animation.EventType.FINISHED, onFinished, this);
        animation.play();
    }

    /** 读取当前单个地火的反应时长 */
    private readCurrentReactionDuration(reactionSeconds?: number) {
        return super.readReactionDuration(GroundFire.SKILL_NAME, reactionSeconds);
    }

    /** 校验基础配置 */
    private validateConfig() {
        this.validateBaseConfig(GroundFire.SKILL_NAME);
        if (this.configDurationSeconds <= 0) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 持续时长必须大于0: duration=${this.configDurationSeconds}`);
        }
        if (this.configSpawnIntervalSeconds <= 0) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 生成间隔必须大于0: interval=${this.configSpawnIntervalSeconds}`);
        }
        if (this.configRadius <= 0) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 地火半径必须大于0: radius=${this.configRadius}`);
        }
        if (this._castEffectPrefab === null) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 技能释放特效预制体不能为空`);
        }
    }

    /** 获取当前单位运行时 */
    private requireUnitRuntime() {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (unitRuntime === null) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 当前 Boss 未注册到单位系统: node=${this.node.name}`);
        }
        return unitRuntime as BattleUnitRuntime;
    }

    /** 构建脱离施法者后的效果上下文 */
    private buildDetachedEffectContext(casterNode: Node) {
        return {
            sourceType: 'bossSkill',
            sourceId: this.configSkillId | 0,
            casterNode: casterNode,
        } as EffectApplyContext;
    }

    /** 读取脱离施法者后的阵营编号 */
    private readDetachedCampId() {
        const unitController = this.node.getComponent(UnitController);
        if (unitController === null) {
            throw new Error(`[${GroundFire.SKILL_NAME}] 当前节点缺少 UnitController，无法读取脱离后的阵营编号: node=${this.node.name}`);
        }
        return unitController.campId;
    }

    /** 判断是否还能读取锁定目标坐标 */
    private canReadLockedTargetWorldPosition(out: Vec3) {
        if (!this._lockedTargetNode.isValid) {
            return false;
        }
        if (!this._lockedTargetNode.active) {
            return false;
        }
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this._lockedTargetNode);
        if (targetRuntime === null || targetRuntime !== this._lockedTargetRuntime
            || targetRuntime.stats.isDead || targetRuntime.stats.currentHp <= 0) {
            return false;
        }
        if (targetRuntime.body !== null) {
            targetRuntime.body.getWorldPosition(out);
            return true;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this._lockedTargetNode, out);
        return true;
    }
}
