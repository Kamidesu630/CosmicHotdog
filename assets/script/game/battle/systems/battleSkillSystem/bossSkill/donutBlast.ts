import { _decorator, Animation, Node, Prefab, UITransform, Vec3 } from 'cc';
import type { BattleDangerZones } from '../../battleDangerZones';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { RingSkillIndicator } from '../../../ui/indicator/ringSkillIndicator';
import { BaseEnemySkill } from './baseEnemySkill';

const { ccclass } = _decorator;

/** 月环冲击技能编号 */
const DONUT_BLAST_SKILL_ID = 104;
/** 月环冲击固定资源分包 */
const DONUT_BLAST_BUNDLE = 'skill';
/** 月环冲击触发特效固定资源路径 */
const DONUT_BLAST_CAST_EFFECT_PREFAB_PATH = 'enemySkill/donutBlast/prefab/blastEffect';

/** 敌方圆环指示器对象池键 */
const ENEMY_RING_INDICATOR_POOL_KEY = 'redRing_1';
/** 圆环爆破触发特效对象池键 */
const DONUT_BLAST_CAST_EFFECT_POOL_KEY = 'donutBlastCastEffect';
/** 圆环爆破触发特效预热数量 */
const DONUT_BLAST_CAST_EFFECT_WARM_COUNT = 4;
/** 圆环爆破触发特效对象池最大容量 */
const DONUT_BLAST_CAST_EFFECT_MAX_COUNT = 4;

/** 圆环爆破技能组件 */
@ccclass('DonutBlast')
export class DonutBlast extends BaseEnemySkill {
    /** 预警异步版本，回收后旧请求不能写入新施法 */
    private _indicatorVersion = 0;
    /** 技能日志名 */
    private static readonly SKILL_NAME: string = 'DonutBlast';

    /** 内圈半径 */
    public configInnerRadius: number = 200;

    /** 外圈半径 */
    public configOuterRadius: number = 600;

    /** 触发技能特效预制体 */
    private _castEffectPrefab: Prefab = null;

    /** 当前是否处于技能流程中 */
    private _isCasting: boolean = false;

    /** 反应剩余时间 */
    private _reactionRemaining: number = 0;

    /** 反应总时长 */
    private _reactionTotalDuration: number = 0;

    /** 预警指示器节点 */
    private _indicatorNode: Node = null;

    /** 圆环预警指示器脚本 */
    private _ringIndicatorView: RingSkillIndicator = null;

    /** 当前施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 伤害效果缓存 */
    private _damageEffectList: EffectRuntime[] = [];

    /** 效果上下文缓存 */
    private _effectContext: EffectApplyContext = null;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 是否已经触发过技能实际效果 */
    private _hasTriggeredEffect: boolean = false;

    /** 保留圆环内圈安全区，托管可向内或向外脱离 */
    public collectAutoPlayDangers(zones: BattleDangerZones) {
        if (this._isCasting && !this._hasTriggeredEffect) {
            this.readCasterWorldPosition(this._casterWorldPosition);
            zones.circle(this._casterWorldPosition.x, this._casterWorldPosition.y,
                this.configOuterRadius, this._reactionRemaining, this.configInnerRadius);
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

    /** 按技能编号初始化表外固定配置 */
    public initializeEnemySkillConfig(skillId: number) {
        if (skillId !== DONUT_BLAST_SKILL_ID) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configSkillId = DONUT_BLAST_SKILL_ID;
        this.configReactionDuration = 3;
        this.configDamage = 1000;
        this.configCooldownSeconds = 5;
        this.configSearchRange = 300;
        this.enableCastAnimationName = true;
        this.castAnimationName = 'idle';
        this.enableTriggeredAnimationName = true;
        this.triggeredAnimationName = 'attack';
        this.triggeredAnimationDuration = 0.5;
        this.configInnerRadius = 200;
        this.configOuterRadius = 600;
    }

    /** 提前加载固定表现资源 */
    public async prepareEnemySkillResources() {
        await app.loadResMgr.loadBundle(DONUT_BLAST_BUNDLE);
        this._castEffectPrefab = await app.loadResMgr.loadAsset<Prefab>(
            DONUT_BLAST_CAST_EFFECT_PREFAB_PATH,
            Prefab,
            DONUT_BLAST_BUNDLE,
        );
    }

    /** 按目标节点触发一次圆环爆破技能 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (targetNode === null) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] triggerByTargetNode 的 targetNode 不能为空`);
        }
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.validateConfig();
        if (!this.canStartSkill(ignoreCooldown)) {
            return Promise.resolve(false);
        }
        this._reactionRemaining = this.readCurrentReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._isCasting = true;
        this._isCompleted = false;
        this._hasTriggeredEffect = false;
        this.resetTriggeredFinishState();
        this.buildDamageEffectList();
        this.buildEffectContext();
        this.lockSkillState();
        this.playCastStageAnimation();
        this.emitExtraBarrage();
        this.showIndicator();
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
        this.updateTriggeredStateLock(dt);
        if (this.shouldFinalizePendingTriggeredFinish()) {
            this.finalizeSkill(this.consumePendingTriggeredFinishResult());
            return;
        }
        if (!this._isCasting) {
            return;
        }
        if (this._hasTriggeredEffect) {
            return;
        }
        this.updateReaction(dt);
    }

    /** 推进反应阶段 */
    private updateReaction(dt: number) {
        this._reactionRemaining -= dt;
        this.refreshReactionIndicatorPosition();
        this.refreshReactionIndicatorProgress();
        if (this._reactionRemaining > 0) {
            return;
        }
        this._reactionRemaining = 0;
        this._hasTriggeredEffect = true;
        this.playTriggeredStageAnimation();
        this.startTriggeredStateLock();
        this.hideIndicator();
        this.stopUnitMove();
        this.playCastEffect();
        this.executeDonutBlastDamage();
        this.requestFinishSkill(true);
    }

    /** 显示圆环预警框 */
    private async showIndicator() {
        /** 当前预警阶段的版本 */
        const version = ++this._indicatorVersion;
        this.readCasterWorldPosition(this._casterWorldPosition);
        const indicatorNode = await app.objectPoolManager.spawnAndInit(
            ENEMY_RING_INDICATOR_POOL_KEY,
            null,
            app.combatData.worldRoot.mapRoot,
            this._casterWorldPosition,
        );
        if (!this._isCasting || this._hasTriggeredEffect || version !== this._indicatorVersion) {
            app.objectPoolManager.recycle(ENEMY_RING_INDICATOR_POOL_KEY, indicatorNode);
            return;
        }
        indicatorNode.active = false;
        this._indicatorNode = indicatorNode;
        this._ringIndicatorView = app.objectPoolManager.getCachedScript<RingSkillIndicator>(indicatorNode);
        this.readCasterWorldPosition(this._casterWorldPosition);
        this._ringIndicatorView.setRingRadius(this.configInnerRadius, this.configOuterRadius);
        this._ringIndicatorView.setProgress(0);
        this._ringIndicatorView.refreshIndicator(this._casterWorldPosition, Vec3.UP);
        indicatorNode.active = true;
    }

    /** 隐藏圆环预警框 */
    private hideIndicator() {
        this._indicatorVersion += 1;
        if (this._indicatorNode === null) {
            return;
        }
        this._indicatorNode.active = false;
        app.objectPoolManager.recycle(ENEMY_RING_INDICATOR_POOL_KEY, this._indicatorNode);
        this._indicatorNode = null;
        this._ringIndicatorView = null;
    }

    /** 刷新预警指示器的施法者位置，不改变既定朝向 */
    private refreshReactionIndicatorPosition() {
        if (this._ringIndicatorView === null) {
            return;
        }
        this.readCasterWorldPosition(this._casterWorldPosition);
        this._ringIndicatorView.setAnchorWorldPosition(this._casterWorldPosition);
    }

    /** 执行圆环爆破伤害结算 */
    private executeDonutBlastDamage() {
        const unitRuntime = this.requireUnitRuntime();
        this.readCasterWorldPosition(this._casterWorldPosition);
        const candidateRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this._casterWorldPosition,
            unitRuntime.campId,
            this.configOuterRadius,
        );
        for (let i = 0; i < candidateRuntimeList.length; i++) {
            const targetRuntime = candidateRuntimeList[i];
            /** 前一目标受击可能使候选目标死亡或注销 */
            if (app.combatData.unitRegistrySystem.getUnitByNode(targetRuntime.node) !== targetRuntime || targetRuntime.stats.isDead) continue;
            this.readTargetWorldPosition(targetRuntime, this._targetWorldPosition);
            const distance = Vec3.distance(this._casterWorldPosition, this._targetWorldPosition);
            if (distance <= this.configInnerRadius) {
                continue;
            }
            app.combatData.battleEffectSystem.applyEffectList(
                this._damageEffectList,
                this._effectContext,
                targetRuntime.node,
                targetRuntime,
            );
        }
    }

    /** 请求结束技能流程 */
    private requestFinishSkill(isCompleted: boolean) {
        if (this.requestTriggeredStateLockedFinish(isCompleted)) {
            return;
        }
        this.finalizeSkill(isCompleted);
    }

    /** 最终结束技能流程 */
    private finalizeSkill(isCompleted: boolean) {
        this.hideIndicator();
        this.unlockSkillState();
        this.consumeCooldownOnCompleted(isCompleted);
        this._isCompleted = isCompleted;
        this._isCasting = false;
        this._hasTriggeredEffect = false;
        this._reactionRemaining = 0;
        this._reactionTotalDuration = 0;
        this.resetTriggeredFinishState();
        const finishResolver = this._finishResolver;
        this._finishResolver = null;
        if (finishResolver !== null) {
            finishResolver(this._isCompleted);
        }
    }

    /** 刷新反应阶段读条进度 */
    private refreshReactionIndicatorProgress() {
        if (this._ringIndicatorView === null) {
            return;
        }
        if (this._reactionTotalDuration <= 0) {
            this._ringIndicatorView.setProgress(1);
            return;
        }
        const progress = (this._reactionTotalDuration - this._reactionRemaining) / this._reactionTotalDuration;
        this._ringIndicatorView.setProgress(progress);
    }

    /** 构建伤害效果缓存 */
    private buildDamageEffectList() {
        this._damageEffectList.length = 0;
        this._damageEffectList.push(this.buildDamageEffect('bossDonutBlastDamage'));
    }

    /** 构建效果上下文缓存 */
    private buildEffectContext() {
        this._effectContext = {
            sourceType: 'bossSkill',
            sourceId: this.configSkillId | 0,
            casterNode: this.node,
        };
    }

    /** 确保圆环爆破触发特效对象池已注册 */
    private ensureCastEffectPoolRegistered() {
        app.objectPoolManager.registerConfig(
            DONUT_BLAST_CAST_EFFECT_POOL_KEY,
            this._castEffectPrefab,
            DONUT_BLAST_CAST_EFFECT_WARM_COUNT,
            DONUT_BLAST_CAST_EFFECT_MAX_COUNT,
        );
    }

    /** 在中心位置播放圆环爆破触发特效 */
    private async playCastEffect() {
        this.readCasterWorldPosition(this._casterWorldPosition);
        const effectNode = await app.objectPoolManager.spawnAndInit(
            DONUT_BLAST_CAST_EFFECT_POOL_KEY,
            undefined,
            app.combatData.worldRoot.mapRoot,
            this._casterWorldPosition,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setScale(1, 1, 1);
        this.resizeCastEffectImage(effectNode);
        app.audioMgr.playBossMoonRingCastClip();
        this.playCastEffectAnimation(effectNode);
    }

    /** 按外圈直径调整圆环爆破特效图片尺寸 */
    private resizeCastEffectImage(effectNode: Node) {
        /** 圆环爆破特效图片节点 */
        const imageNode = effectNode.getChildByName('img');
        /** 圆环爆破特效图片尺寸组件 */
        const imageTransform = imageNode.getComponent(UITransform);
        /** 圆环爆破外圈直径 */
        const diameter = this.configOuterRadius * 2;
        imageTransform.setContentSize(diameter, diameter);
    }

    /** 播放圆环爆破触发特效根节点默认动画并在结束后回收 */
    private playCastEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] 触发特效根节点缺少 Animation 组件: node=${effectNode.name}`);
        }
        if (animation.defaultClip === null) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] 触发特效根节点缺少默认动画: node=${effectNode.name}`);
        }
        const onFinished = () => {
            animation.off(Animation.EventType.FINISHED, onFinished, this);
            app.objectPoolManager.recycle(DONUT_BLAST_CAST_EFFECT_POOL_KEY, effectNode);
        };
        animation.off(Animation.EventType.FINISHED, onFinished, this);
        animation.on(Animation.EventType.FINISHED, onFinished, this);
        animation.play();
    }

    /** 读取当前反应时长 */
    private readCurrentReactionDuration(reactionSeconds?: number) {
        return super.readReactionDuration(DonutBlast.SKILL_NAME, reactionSeconds);
    }

    /** 校验基础配置 */
    private validateConfig() {
        this.validateBaseConfig(DonutBlast.SKILL_NAME);
        if (this.configInnerRadius < 0) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] 内圈半径不能小于0: innerRadius=${this.configInnerRadius}`);
        }
        if (this.configOuterRadius <= 0) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] 外圈半径必须大于0: outerRadius=${this.configOuterRadius}`);
        }
        if (this.configOuterRadius <= this.configInnerRadius) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] 外圈半径必须大于内圈半径: innerRadius=${this.configInnerRadius}, outerRadius=${this.configOuterRadius}`);
        }
        if (this._castEffectPrefab === null) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] 技能释放特效预制体不能为空`);
        }
    }

    /** 获取当前单位运行时 */
    private requireUnitRuntime() {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (unitRuntime === null) {
            throw new Error(`[${DonutBlast.SKILL_NAME}] 当前 Boss 未注册到单位系统: node=${this.node.name}`);
        }
        return unitRuntime as BattleUnitRuntime;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(out: Vec3) {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this.node, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetRuntime: BattleUnitRuntime, out: Vec3) {
        if (targetRuntime.body !== null) {
            targetRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, out);
    }
}
