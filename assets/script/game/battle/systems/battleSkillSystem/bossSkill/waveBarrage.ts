import { _decorator, Animation, CCFloat, CCInteger, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { LinearSkillIndicator } from '../../../ui/indicator/linearSkillIndicator';
import { BaseEnemySkill } from './baseEnemySkill';

const { ccclass, property } = _decorator;

/** 敌方矩形指示器对象池键 */
const ENEMY_RECT_INDICATOR_POOL_KEY = 'redRect_1';
/** 波纹齐射触发特效对象池键 */
const WAVE_BARRAGE_CAST_EFFECT_POOL_KEY = 'waveBarrageCastEffect';
/** 波纹齐射触发特效预热数量 */
const WAVE_BARRAGE_CAST_EFFECT_WARM_COUNT = 8;
/** 波纹齐射触发特效对象池最大容量 */
const WAVE_BARRAGE_CAST_EFFECT_MAX_COUNT = 8;

/** 波纹齐射技能组件 */
@ccclass('WaveBarrage')
export class WaveBarrage extends BaseEnemySkill {
    /** 技能日志名 */
    private static readonly SKILL_NAME: string = 'WaveBarrage';

    /** 齐射矩形数量 */
    @property({
        type: CCInteger,
        displayName: '矩形数量',
        tooltip: '以目标方向为第一条矩形方向，按 360 度均分的矩形数量',
    })
    public configBarrageCount: number = 4;

    /** 齐射矩形长度 */
    @property({
        type: CCFloat,
        displayName: '矩形长度',
        tooltip: '每条矩形指示器从中心向外延伸的最大长度',
    })
    public configBarrageLength: number = 200;

    /** 齐射矩形宽度 */
    @property({
        type: CCFloat,
        displayName: '矩形宽度',
        tooltip: '每条矩形指示器的固定宽度',
    })
    public configBarrageWidth: number = 60;

    /** 边缘半径 */
    @property({
        type: CCFloat,
        displayName: '边缘半径',
        tooltip: '矩形指示器从该半径对应的圆周开始向外增长',
    })
    public configEdgeRadius: number = 30;

    /** 技能伤害值 */
    @property({
        type: CCFloat,
        displayName: '技能伤害',
        tooltip: '技能触发时对矩形范围内目标造成的单次伤害',
    })
    public configDamage: number = 100;

    /** 触发技能特效预制体 */
    @property({
        type: Prefab,
        displayName: '技能释放特效',
    })
    public configCastEffectPrefab: Prefab | null = null;

    /** 当前是否处于技能流程中 */
    private _isCasting: boolean = false;

    /** 反应剩余时间 */
    private _reactionRemaining: number = 0;

    /** 反应总时长 */
    private _reactionTotalDuration: number = 0;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 是否已经触发过技能实际效果 */
    private _hasTriggeredEffect: boolean = false;

    /** 当前锁定基准方向缓存 */
    private _lockedDirection: Vec3 = new Vec3(1, 0, 0);

    /** 当前施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 当前目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 方向旋转缓存 */
    private _rotatedDirection: Vec3 = new Vec3();

    /** 单条矩形起点缓存 */
    private _indicatorAnchorWorldPosition: Vec3 = new Vec3();

    /** 多方向缓存列表 */
    private _barrageDirectionList: Vec3[] = [];

    /** 矩形预警指示器节点列表 */
    private _rectIndicatorNodeList: Node[] = [];

    /** 矩形预警指示器脚本列表 */
    private _linearIndicatorViewList: LinearSkillIndicator[] = [];

    /** 命中过的单位编号集合 */
    private _hitUnitIdSet: Set<number> = new Set<number>();

    /** 伤害效果缓存 */
    private _damageEffectList: EffectRuntime[] = [];

    /** 效果上下文缓存 */
    private _effectContext: EffectApplyContext = null;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.ensureCastEffectPoolRegistered();
    }

    /** 当前是否处于技能流程中 */
    public get isCasting() {
        return this._isCasting;
    }

    /** 按目标节点触发一次波纹齐射技能 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (targetNode === null) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] triggerByTargetNode 的 targetNode 不能为空`);
        }
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.validateConfig();
        if (!this.canStartSkill(ignoreCooldown)) {
            return Promise.resolve(false);
        }
        this.readCasterWorldPosition(this._casterWorldPosition);
        this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
        this.resolveCastDirectionByTarget(
            WaveBarrage.SKILL_NAME,
            this._casterWorldPosition,
            this._targetWorldPosition,
            this._lockedDirection,
        );
        this.buildBarrageDirectionList();
        this._reactionRemaining = this.readCurrentReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._isCasting = true;
        this.clearCasterHardControlEffects();
        this._isCompleted = false;
        this._hasTriggeredEffect = false;
        this.resetTriggeredFinishState();
        this._hitUnitIdSet.clear();
        this.buildDamageEffectList();
        this.buildEffectContext();
        this.lockSkillState();
        this.playCastStageAnimation();
        void this.showIndicators();
        return new Promise<boolean>((resolve) => {
            this._finishResolver = resolve;
        });
    }

    /** 取消当前技能流程 */
    public cancelSkill() {
        if (!this._isCasting) {
            return;
        }
        this.finalizeSkill(false);
    }

    /** 从预览组件同步配置 */
    public copyConfigFrom(previewComponent: BaseEnemySkill) {
        if (!(previewComponent instanceof WaveBarrage)) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 配置同步类型不匹配: preview=${previewComponent.constructor.name}`);
        }
        this.copyBaseConfigFrom(previewComponent);
        this.configBarrageCount = previewComponent.configBarrageCount;
        this.configBarrageLength = previewComponent.configBarrageLength;
        this.configBarrageWidth = previewComponent.configBarrageWidth;
        this.configEdgeRadius = previewComponent.configEdgeRadius;
        this.configDamage = previewComponent.configDamage;
        this.configCastEffectPrefab = previewComponent.configCastEffectPrefab;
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

    protected onDestroy() {
        if (this._isCasting) {
            this.finalizeSkill(false);
        }
        super.onDestroy();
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
        this.hideIndicators();
        this.stopUnitMove();
        this.executeBarrageDamage();
        this.requestFinishSkill(true);
    }

    /** 显示全部预警框 */
    private async showIndicators() {
        this.readCasterWorldPosition(this._casterWorldPosition);
        await this.showRectIndicators();
        this.refreshReactionIndicatorProgress();
    }

    /** 显示全部矩形指示器 */
    private async showRectIndicators() {
        const barrageCount = this.readBarrageCount();
        for (let i = 0; i < barrageCount; i++) {
            const indicatorNode = await app.objectPoolManager.spawnAndInit(
                ENEMY_RECT_INDICATOR_POOL_KEY,
                null,
                app.combatData.worldRoot.mapRoot,
                this._casterWorldPosition,
            );
            if (!this._isCasting) {
                app.objectPoolManager.recycle(ENEMY_RECT_INDICATOR_POOL_KEY, indicatorNode);
                return;
            }
            indicatorNode.active = false;
            const indicatorView = indicatorNode.getComponent(LinearSkillIndicator);
            if (indicatorView === null) {
                throw new Error(`[${WaveBarrage.SKILL_NAME}] 矩形指示器缺少 LinearSkillIndicator 组件: index=${i}`);
            }
            this.buildIndicatorAnchorWorldPosition(this._barrageDirectionList[i], this._indicatorAnchorWorldPosition);
            indicatorView.setSize(this.configBarrageLength, this.configBarrageWidth);
            indicatorView.setProgress(0);
            indicatorView.refreshIndicator(this._indicatorAnchorWorldPosition, this._barrageDirectionList[i], 0);
            indicatorNode.active = true;
            this._rectIndicatorNodeList.push(indicatorNode);
            this._linearIndicatorViewList.push(indicatorView);
        }
    }

    /** 隐藏全部预警框 */
    private hideIndicators() {
        for (let i = 0; i < this._rectIndicatorNodeList.length; i++) {
            const indicatorNode = this._rectIndicatorNodeList[i];
            indicatorNode.active = false;
            app.objectPoolManager.recycle(ENEMY_RECT_INDICATOR_POOL_KEY, indicatorNode);
        }
        this._rectIndicatorNodeList.length = 0;
        this._linearIndicatorViewList.length = 0;
    }

    /** 刷新全部预警指示器的施法者位置，不改变锁定方向 */
    private refreshReactionIndicatorPosition() {
        if (this._linearIndicatorViewList.length === 0) {
            return;
        }
        this.readCasterWorldPosition(this._casterWorldPosition);
        for (let i = 0; i < this._linearIndicatorViewList.length; i++) {
            this.buildIndicatorAnchorWorldPosition(this._barrageDirectionList[i], this._indicatorAnchorWorldPosition);
            this._linearIndicatorViewList[i].setAnchorWorldPosition(this._indicatorAnchorWorldPosition);
        }
    }

    /** 执行波纹齐射伤害结算 */
    private executeBarrageDamage() {
        const unitRuntime = this.requireUnitRuntime();
        this.readCasterWorldPosition(this._casterWorldPosition);
        this._hitUnitIdSet.clear();
        for (let i = 0; i < this._barrageDirectionList.length; i++) {
            this.buildIndicatorAnchorWorldPosition(this._barrageDirectionList[i], this._indicatorAnchorWorldPosition);
            void this.playCastEffect(this._indicatorAnchorWorldPosition, this._barrageDirectionList[i]);
            const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition(
                this._indicatorAnchorWorldPosition,
                unitRuntime.campId,
                this._barrageDirectionList[i],
                this.configBarrageLength,
                this.configBarrageWidth,
            );
            for (let j = 0; j < hitRuntimeList.length; j++) {
                const targetRuntime = hitRuntimeList[j];
                if (this._hitUnitIdSet.has(targetRuntime.unitId)) {
                    continue;
                }
                this._hitUnitIdSet.add(targetRuntime.unitId);
                app.combatData.battleEffectSystem.applyEffectList(
                    this._damageEffectList,
                    this._effectContext,
                    targetRuntime.node,
                );
            }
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
        this.hideIndicators();
        this.unlockSkillState();
        this.consumeCooldownOnCompleted(isCompleted);
        this._isCompleted = isCompleted;
        this._isCasting = false;
        this._hasTriggeredEffect = false;
        this._reactionRemaining = 0;
        this._reactionTotalDuration = 0;
        this.resetTriggeredFinishState();
        this._hitUnitIdSet.clear();
        const finishResolver = this._finishResolver;
        this._finishResolver = null;
        if (finishResolver !== null) {
            finishResolver(this._isCompleted);
        }
    }

    /** 刷新反应阶段读条进度 */
    private refreshReactionIndicatorProgress() {
        let progress = 1;
        if (this._reactionTotalDuration > 0) {
            progress = (this._reactionTotalDuration - this._reactionRemaining) / this._reactionTotalDuration;
        }
        for (let i = 0; i < this._linearIndicatorViewList.length; i++) {
            this._linearIndicatorViewList[i].setProgress(progress);
        }
    }

    /** 构建全部齐射方向缓存 */
    private buildBarrageDirectionList() {
        const barrageCount = this.readBarrageCount();
        this.ensureDirectionCacheSize(barrageCount);
        const stepRadian = Math.PI * 2 / barrageCount;
        for (let i = 0; i < barrageCount; i++) {
            const currentRadian = stepRadian * i;
            const cosValue = Math.cos(currentRadian);
            const sinValue = Math.sin(currentRadian);
            this._rotatedDirection.set(
                this._lockedDirection.x * cosValue - this._lockedDirection.y * sinValue,
                this._lockedDirection.x * sinValue + this._lockedDirection.y * cosValue,
                0,
            );
            this._barrageDirectionList[i].set(this._rotatedDirection);
            this._barrageDirectionList[i].normalize();
        }
    }

    /** 确保方向缓存数量满足需求 */
    private ensureDirectionCacheSize(targetCount: number) {
        while (this._barrageDirectionList.length < targetCount) {
            this._barrageDirectionList.push(new Vec3());
        }
        while (this._barrageDirectionList.length > targetCount) {
            this._barrageDirectionList.pop();
        }
    }

    /** 构建伤害效果缓存 */
    private buildDamageEffectList() {
        this._damageEffectList.length = 0;
        this._damageEffectList.push({
            effectId: 0,
            name: 'bossWaveBarrageDamage',
            effectKey: 'damage',
            value: this.configDamage,
            duration: 0,
        });
    }

    /** 构建效果上下文缓存 */
    private buildEffectContext() {
        this._effectContext = {
            sourceType: 'bossSkill',
            sourceId: this.configSkillId | 0,
            casterNode: this.node,
        };
    }

    /** 构建单条矩形的圆周起点 */
    private buildIndicatorAnchorWorldPosition(direction: Vec3, out: Vec3) {
        out.set(
            this._casterWorldPosition.x + direction.x * this.configEdgeRadius,
            this._casterWorldPosition.y + direction.y * this.configEdgeRadius,
            this._casterWorldPosition.z,
        );
    }

    /** 确保触发特效对象池已注册 */
    private ensureCastEffectPoolRegistered() {
        const effectPrefab = this.configCastEffectPrefab;
        if (effectPrefab === null) {
            return;
        }
        app.objectPoolManager.registerConfig(
            WAVE_BARRAGE_CAST_EFFECT_POOL_KEY,
            effectPrefab,
            WAVE_BARRAGE_CAST_EFFECT_WARM_COUNT,
            WAVE_BARRAGE_CAST_EFFECT_MAX_COUNT,
        );
    }

    /** 播放单条波纹的触发特效 */
    private async playCastEffect(worldPosition: Vec3, direction: Vec3) {
        const effectNode = await app.objectPoolManager.spawnAndInit(
            WAVE_BARRAGE_CAST_EFFECT_POOL_KEY,
            undefined,
            app.combatData.worldRoot.mapRoot,
            worldPosition,
        );
        effectNode.active = true;
        effectNode.setScale(1, 1, 1);
        effectNode.angle = this.buildCastEffectAngle(direction);
        this.playCastEffectAnimation(effectNode);
    }

    /** 播放特效根节点默认动画并在结束后回收 */
    private playCastEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 触发特效根节点缺少 Animation 组件: node=${effectNode.name}`);
        }
        if (animation.defaultClip === null) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 触发特效根节点缺少默认动画: node=${effectNode.name}`);
        }
        const onFinished = () => {
            animation.off(Animation.EventType.FINISHED, onFinished, this);
            app.objectPoolManager.recycle(WAVE_BARRAGE_CAST_EFFECT_POOL_KEY, effectNode);
        };
        animation.off(Animation.EventType.FINISHED, onFinished, this);
        animation.on(Animation.EventType.FINISHED, onFinished, this);
        animation.play();
    }

    /** 计算特效朝向角度 */
    private buildCastEffectAngle(direction: Vec3) {
        return Math.atan2(direction.y, direction.x) * 180 / Math.PI - 90;
    }

    /** 读取当前反应时长 */
    private readCurrentReactionDuration(reactionSeconds?: number) {
        return super.readReactionDuration(WaveBarrage.SKILL_NAME, reactionSeconds);
    }

    /** 读取齐射数量 */
    private readBarrageCount() {
        const safeCount = Math.floor(this.configBarrageCount);
        if (safeCount <= 0) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 矩形数量必须大于0: count=${this.configBarrageCount}`);
        }
        return safeCount;
    }

    /** 校验基础配置 */
    private validateConfig() {
        this.validateBaseConfig(WaveBarrage.SKILL_NAME);
        this.readBarrageCount();
        if (this.configBarrageLength <= 0) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 矩形长度必须大于0: length=${this.configBarrageLength}`);
        }
        if (this.configBarrageWidth <= 0) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 矩形宽度必须大于0: width=${this.configBarrageWidth}`);
        }
        if (this.configEdgeRadius <= 0) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 边缘半径必须大于0: edgeRadius=${this.configEdgeRadius}`);
        }
        if (this.configDamage <= 0) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 技能伤害必须大于0: damage=${this.configDamage}`);
        }
        if (this.configCastEffectPrefab === null) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 技能释放特效预制体不能为空`);
        }
    }

    /** 获取当前单位运行时 */
    private requireUnitRuntime() {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (unitRuntime === null) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 当前 Boss 未注册到单位系统: node=${this.node.name}`);
        }
        return unitRuntime as BattleUnitRuntime;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(out: Vec3) {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this.node, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            targetNode.getWorldPosition(out);
            return;
        }
        if (targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetNode, out);
    }
}
