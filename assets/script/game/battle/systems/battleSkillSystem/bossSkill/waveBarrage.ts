import { _decorator, CCFloat, CCInteger, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { CircularSkillIndicator } from '../../../ui/indicator/circularSkillIndicator';
import { LinearSkillIndicator } from '../../../ui/indicator/linearSkillIndicator';
import { BaseEnemySkill } from './baseEnemySkill';

const { ccclass, property } = _decorator;

/** 敌方矩形指示器对象池键 */
const ENEMY_RECT_INDICATOR_POOL_KEY = 'redRect_1';
/** 敌方圆形指示器对象池键 */
const ENEMY_CIRCLE_INDICATOR_POOL_KEY = 'redCircle_1';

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

    /** 技能伤害值 */
    @property({
        type: CCFloat,
        displayName: '技能伤害',
        tooltip: '技能触发时对矩形范围内目标造成的单次伤害',
    })
    public configDamage: number = 100;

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

    /** 多方向缓存列表 */
    private _barrageDirectionList: Vec3[] = [];

    /** 矩形预警指示器节点列表 */
    private _rectIndicatorNodeList: Node[] = [];

    /** 矩形预警指示器脚本列表 */
    private _linearIndicatorViewList: LinearSkillIndicator[] = [];

    /** 中心圆形预警节点 */
    private _centerIndicatorNode: Node = null;

    /** 中心圆形预警脚本 */
    private _centerIndicatorView: CircularSkillIndicator = null;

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
        Vec3.subtract(this._lockedDirection, this._targetWorldPosition, this._casterWorldPosition);
        if (this._lockedDirection.lengthSqr() <= 0) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 施法者与目标重合，无法计算齐射方向: target=${targetNode.name}`);
        }
        this._lockedDirection.normalize();
        this.buildBarrageDirectionList();
        this._reactionRemaining = this.readCurrentReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._isCasting = true;
        this._isCompleted = false;
        this._hasTriggeredEffect = false;
        this.resetTriggeredFinishState();
        this._hitUnitIdSet.clear();
        this.buildDamageEffectList();
        this.buildEffectContext();
        this.lockSkillState();
        this.consumeCooldown();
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
        this.configDamage = previewComponent.configDamage;
    }

    protected update(dt: number) {
        super.update(dt);
        if (!this._isCasting) {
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
        await this.showCenterIndicator();
        await this.showRectIndicators();
        this.refreshReactionIndicatorProgress();
    }

    /** 显示中心圆形指示器 */
    private async showCenterIndicator() {
        const indicatorNode = await app.objectPoolManager.spawnAndInit(
            ENEMY_CIRCLE_INDICATOR_POOL_KEY,
            null,
            app.combatData.worldRoot.mapRoot,
            this._casterWorldPosition,
        );
        if (!this._isCasting) {
            app.objectPoolManager.recycle(ENEMY_CIRCLE_INDICATOR_POOL_KEY, indicatorNode);
            return;
        }
        this._centerIndicatorNode = indicatorNode;
        this._centerIndicatorView = indicatorNode.getComponent(CircularSkillIndicator);
        if (this._centerIndicatorView === null) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 中心圆形指示器缺少 CircularSkillIndicator 组件`);
        }
        this._centerIndicatorView.setRadius(this.configBarrageWidth * 0.5);
        this._centerIndicatorView.setProgress(1);
        this._centerIndicatorView.refreshIndicator(this._casterWorldPosition, Vec3.UP, 1);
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
            const indicatorView = indicatorNode.getComponent(LinearSkillIndicator);
            if (indicatorView === null) {
                throw new Error(`[${WaveBarrage.SKILL_NAME}] 矩形指示器缺少 LinearSkillIndicator 组件: index=${i}`);
            }
            indicatorView.setSize(this.configBarrageLength, this.configBarrageWidth);
            indicatorView.setProgress(0);
            indicatorView.refreshIndicator(this._casterWorldPosition, this._barrageDirectionList[i], 0);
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

        if (this._centerIndicatorNode !== null) {
            this._centerIndicatorNode.active = false;
            app.objectPoolManager.recycle(ENEMY_CIRCLE_INDICATOR_POOL_KEY, this._centerIndicatorNode);
            this._centerIndicatorNode = null;
            this._centerIndicatorView = null;
        }
    }

    /** 执行波纹齐射伤害结算 */
    private executeBarrageDamage() {
        const unitRuntime = this.requireUnitRuntime();
        this.readCasterWorldPosition(this._casterWorldPosition);
        this._hitUnitIdSet.clear();
        for (let i = 0; i < this._barrageDirectionList.length; i++) {
            const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition(
                this._casterWorldPosition,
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
        if (this.configDamage <= 0) {
            throw new Error(`[${WaveBarrage.SKILL_NAME}] 技能伤害必须大于0: damage=${this.configDamage}`);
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
