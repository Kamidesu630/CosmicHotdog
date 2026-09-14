import { _decorator, Animation, Node, Prefab, UITransform, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { CircularSkillIndicator } from '../../../ui/indicator/circularSkillIndicator';
import { BaseEnemySkill } from './baseEnemySkill';

const { ccclass } = _decorator;

/** 半场斩技能编号 */
const HALF_SLASH_SKILL_ID = 107;
/** 半场斩固定资源分包 */
const HALF_SLASH_BUNDLE = 'skill';
/** 半场斩触发特效固定资源路径 */
const HALF_SLASH_CAST_EFFECT_PREFAB_PATH = 'enemySkill/halfSlash/prefab/groundFireEffect';

/** 敌方矩形指示器对象池键 */
const ENEMY_RECT_INDICATOR_POOL_KEY = 'redRect_2';
/** 半场斩触发特效对象池键 */
const HALF_SLASH_CAST_EFFECT_POOL_KEY = 'halfSlashCastEffect';
/** 半场斩触发特效预热数量 */
const HALF_SLASH_CAST_EFFECT_WARM_COUNT = 1;
/** 半场斩触发特效对象池最大容量 */
const HALF_SLASH_CAST_EFFECT_MAX_COUNT = 4;

/** 半场斩半场类型 */
enum ArenaHalfType {
    POSITIVE_X = 'positive_x',
    NEGATIVE_X = 'negative_x',
    POSITIVE_Y = 'positive_y',
    NEGATIVE_Y = 'negative_y',
}

/** 半场斩技能组件 */
@ccclass('HalfSlash')
export class HalfSlash extends BaseEnemySkill {
    /** 技能日志名 */
    private static readonly SKILL_NAME: string = 'HalfSlash';

    /** 半场斩触发特效预制体 */
    private _castEffectPrefab: Prefab = null;

    /** 结算容差 */
    private _hitEpsilon: number = 0.01;

    /** 当前是否处于技能流程中 */
    private _isCasting: boolean = false;

    /** 是否已经实际结算过技能 */
    private _hasTriggeredEffect: boolean = false;

    /** 反应剩余时长 */
    private _reactionRemaining: number = 0;

    /** 反应总时长 */
    private _reactionTotalDuration: number = 0;

    /** 指示器节点 */
    private _indicatorNode: Node = null;

    /** 指示器脚本 */
    private _rectIndicatorView: CircularSkillIndicator = null;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 伤害效果缓存 */
    private _damageEffectList: EffectRuntime[] = [];

    /** 效果上下文缓存 */
    private _effectContext: EffectApplyContext = null;

    /** 场地中心点缓存 */
    private _arenaCenterWorldPosition: Vec3 = new Vec3();

    /** 场地 X 轴方向缓存 */
    private _arenaAxisX: Vec3 = new Vec3();

    /** 场地 Y 轴方向缓存 */
    private _arenaAxisY: Vec3 = new Vec3();

    /** 指示器朝向缓存 */
    private _indicatorDirection: Vec3 = new Vec3();

    /** 指示器锚点缓存 */
    private _indicatorAnchorWorldPosition: Vec3 = new Vec3();

    /** 受击半场中心坐标缓存 */
    private _hitAreaCenterWorldPosition: Vec3 = new Vec3();

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 目标偏移缓存 */
    private _targetOffsetWorldPosition: Vec3 = new Vec3();

    /** 当前半场宽度 */
    private _arenaWidth: number = 0;

    /** 当前半场高度 */
    private _arenaHeight: number = 0;

    /** 当前指示器长度 */
    private _indicatorLength: number = 0;

    /** 当前指示器宽度 */
    private _indicatorWidth: number = 0;

    /** 当前命中区域最小 X */
    private _hitMinLocalX: number = 0;

    /** 当前命中区域最大 X */
    private _hitMaxLocalX: number = 0;

    /** 当前命中区域最小 Y */
    private _hitMinLocalY: number = 0;

    /** 当前命中区域最大 Y */
    private _hitMaxLocalY: number = 0;

    /** 当前半场类型 */
    private _selectedHalfType: ArenaHalfType = ArenaHalfType.POSITIVE_Y;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.ensureCastEffectPoolRegistered();
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeEnemySkillConfig(skillId: number) {
        if (skillId !== HALF_SLASH_SKILL_ID) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configSkillId = HALF_SLASH_SKILL_ID;
        this.configReactionDuration = 3;
        this.configDamage = 100;
        this.configCooldownSeconds = 10;
        this.configSearchRange = 9999;
        this.enableCastAnimationName = true;
        this.castAnimationName = 'idle';
        this.enableTriggeredAnimationName = true;
        this.triggeredAnimationName = 'move';
        this.triggeredAnimationDuration = 0.5;
        this._hitEpsilon = 0.01;
    }

    /** 提前加载固定表现资源 */
    public async prepareEnemySkillResources() {
        await app.loadResMgr.loadBundle(HALF_SLASH_BUNDLE);
        this._castEffectPrefab = await app.loadResMgr.loadAsset<Prefab>(
            HALF_SLASH_CAST_EFFECT_PREFAB_PATH,
            Prefab,
            HALF_SLASH_BUNDLE,
        );
    }

    /** 按目标节点触发一次半场斩 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (targetNode === null) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] triggerByTargetNode 的 targetNode 不能为空`);
        }
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.validateConfig();
        if (!this.canStartSkill(ignoreCooldown)) {
            return Promise.resolve(false);
        }

        this.resolveArenaRuntime(targetNode);
        this._reactionRemaining = this.readCurrentReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._isCasting = true;
        this.clearCasterHardControlEffects();
        this._hasTriggeredEffect = false;
        this._isCompleted = false;
        this.resetTriggeredFinishState();
        this.buildDamageEffectList();
        this.buildEffectContext();
        this.lockSkillState();
        this.playCastStageAnimation();
        this.showIndicator();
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
        if (!(previewComponent instanceof HalfSlash)) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] 配置同步类型不匹配: preview=${previewComponent.constructor.name}`);
        }
        this.copyBaseConfigFrom(previewComponent);
        this._hitEpsilon = previewComponent._hitEpsilon;
        this._castEffectPrefab = previewComponent._castEffectPrefab;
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
        if (this._hasTriggeredEffect) {
            return;
        }
        this.updateReaction(dt);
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
        this.hideIndicator();
        this.stopUnitMove();
        this.playCastEffect();
        this.executeHalfSlashDamage();
        this.requestFinishSkill(true);
    }

    /** 显示半场矩形预警 */
    private async showIndicator() {
        const indicatorNode = await app.objectPoolManager.spawnAndInit(
            ENEMY_RECT_INDICATOR_POOL_KEY,
            null,
            app.combatData.worldRoot.mapRoot,
            this._indicatorAnchorWorldPosition,
        );
        if (!this._isCasting) {
            app.objectPoolManager.recycle(ENEMY_RECT_INDICATOR_POOL_KEY, indicatorNode);
            return;
        }
        indicatorNode.active = false;
        this._indicatorNode = indicatorNode;
        this._rectIndicatorView = app.objectPoolManager.getCachedScript<CircularSkillIndicator>(indicatorNode);
        this._rectIndicatorView.setSize(this._indicatorLength, this._indicatorWidth);
        this._rectIndicatorView.setProgressFromBottom(true);
        this._rectIndicatorView.setProgress(0);
        this._rectIndicatorView.refreshIndicator(this._indicatorAnchorWorldPosition, this._indicatorDirection);
        indicatorNode.active = true;
    }

    /** 隐藏半场矩形预警 */
    private hideIndicator() {
        if (this._indicatorNode === null) {
            return;
        }
        this._indicatorNode.active = false;
        app.objectPoolManager.recycle(ENEMY_RECT_INDICATOR_POOL_KEY, this._indicatorNode);
        this._indicatorNode = null;
        this._rectIndicatorView = null;
    }

    /** 执行半场斩伤害结算 */
    private executeHalfSlashDamage() {
        const unitRuntime = this.requireUnitRuntime();
        const halfWidth = this._arenaWidth * 0.5;
        const halfHeight = this._arenaHeight * 0.5;
        const searchRadius = Math.sqrt(halfWidth * halfWidth + halfHeight * halfHeight);
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this._arenaCenterWorldPosition,
            unitRuntime.campId,
            searchRadius,
        );
        for (let i = 0; i < targetRuntimeList.length; i++) {
            const targetRuntime = targetRuntimeList[i];
            if (!(targetRuntime.stats instanceof BattleAttributeStats)) {
                continue;
            }

            this.readTargetWorldPositionByRuntime(targetRuntime, this._targetWorldPosition);
            Vec3.subtract(this._targetOffsetWorldPosition, this._targetWorldPosition, this._arenaCenterWorldPosition);
            const localX = Vec3.dot(this._targetOffsetWorldPosition, this._arenaAxisX);
            const localY = Vec3.dot(this._targetOffsetWorldPosition, this._arenaAxisY);
            if (localX < this._hitMinLocalX - this._hitEpsilon) {
                continue;
            }
            if (localX > this._hitMaxLocalX + this._hitEpsilon) {
                continue;
            }
            if (localY < this._hitMinLocalY - this._hitEpsilon) {
                continue;
            }
            if (localY > this._hitMaxLocalY + this._hitEpsilon) {
                continue;
            }

            app.combatData.battleEffectSystem.applyEffectList(
                this._damageEffectList,
                this._effectContext,
                targetRuntime.node,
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
        if (this._rectIndicatorView === null) {
            return;
        }
        if (this._reactionTotalDuration <= 0) {
            this._rectIndicatorView.setProgress(1);
            return;
        }
        const progress = (this._reactionTotalDuration - this._reactionRemaining) / this._reactionTotalDuration;
        this._rectIndicatorView.setProgress(progress);
    }

    /** 构建伤害效果缓存 */
    private buildDamageEffectList() {
        this._damageEffectList.length = 0;
        this._damageEffectList.push(this.buildDamageEffect('bossHalfSlashDamage'));
    }

    /** 构建效果上下文缓存 */
    private buildEffectContext() {
        this._effectContext = {
            sourceType: 'bossSkill',
            sourceId: this.configSkillId | 0,
            casterNode: this.node,
        };
    }

    /** 确保半场斩触发特效对象池已注册 */
    private ensureCastEffectPoolRegistered() {
        app.objectPoolManager.registerConfig(
            HALF_SLASH_CAST_EFFECT_POOL_KEY,
            this._castEffectPrefab,
            HALF_SLASH_CAST_EFFECT_WARM_COUNT,
            HALF_SLASH_CAST_EFFECT_MAX_COUNT,
        );
    }

    /** 在受击半场中心播放特效 */
    private async playCastEffect() {
        const effectNode = await app.objectPoolManager.spawnAndInit(
            HALF_SLASH_CAST_EFFECT_POOL_KEY,
            undefined,
            app.combatData.worldRoot.mapRoot,
            this._hitAreaCenterWorldPosition,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setScale(1, 1, 1);
        this.resizeCastEffectImage(effectNode);
        app.audioMgr.playBossHalfmoonBladeCastClip();
        this.playCastEffectAnimation(effectNode);
    }

    /** 按半场长边调整触发特效图片尺寸 */
    private resizeCastEffectImage(effectNode: Node) {
        /** 特效图片节点 */
        const imageNode = effectNode.getChildByName('img');
        /** 特效图片尺寸组件 */
        const imageTransform = imageNode.getComponent(UITransform);
        /** 受击半场宽度 */
        const hitAreaWidth = this._hitMaxLocalX - this._hitMinLocalX;
        /** 受击半场高度 */
        const hitAreaHeight = this._hitMaxLocalY - this._hitMinLocalY;
        /** 半场斩长边长度 */
        const longSideLength = Math.max(hitAreaWidth, hitAreaHeight);
        imageTransform.setContentSize(longSideLength, longSideLength);
    }

    /** 播放触发特效动画并在结束后回收 */
    private playCastEffectAnimation(effectNode: Node) {
        /** 特效动画组件 */
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] 触发特效根节点缺少 Animation 组件: node=${effectNode.name}`);
        }
        if (animation.defaultClip === null) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] 触发特效根节点缺少默认动画: node=${effectNode.name}`);
        }
        const onFinished = () => {
            animation.off(Animation.EventType.FINISHED, onFinished, this);
            app.objectPoolManager.recycle(HALF_SLASH_CAST_EFFECT_POOL_KEY, effectNode);
        };
        animation.off(Animation.EventType.FINISHED, onFinished, this);
        animation.on(Animation.EventType.FINISHED, onFinished, this);
        animation.play();
    }

    /** 解析并缓存当前场地与半场数据 */
    private resolveArenaRuntime(targetNode: Node) {
        const pointList = app.combatData.bossArenaWorldPointList;
        if (!app.combatData.isBossArenaActive) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] Boss 战区域未启用，无法释放半场斩`);
        }
        if (pointList.length !== 4) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] Boss 战区域顶点数量非法: count=${pointList.length}`);
        }

        const point0 = pointList[0];
        const point1 = pointList[1];
        const point2 = pointList[2];
        const point3 = pointList[3];
        this._arenaCenterWorldPosition.set(
            (point0.x + point1.x + point2.x + point3.x) * 0.25,
            (point0.y + point1.y + point2.y + point3.y) * 0.25,
            point0.z,
        );

        const negativeXMidX = (point0.x + point3.x) * 0.5;
        const negativeXMidY = (point0.y + point3.y) * 0.5;
        const positiveXMidX = (point1.x + point2.x) * 0.5;
        const positiveXMidY = (point1.y + point2.y) * 0.5;
        this._arenaAxisX.set(
            positiveXMidX - negativeXMidX,
            positiveXMidY - negativeXMidY,
            0,
        );
        this._arenaWidth = this._arenaAxisX.length();
        if (this._arenaWidth <= 0) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] Boss 战区域宽度非法: width=${this._arenaWidth}`);
        }
        this._arenaAxisX.normalize();

        const negativeYMidX = (point0.x + point1.x) * 0.5;
        const negativeYMidY = (point0.y + point1.y) * 0.5;
        const positiveYMidX = (point2.x + point3.x) * 0.5;
        const positiveYMidY = (point2.y + point3.y) * 0.5;
        this._arenaAxisY.set(
            positiveYMidX - negativeYMidX,
            positiveYMidY - negativeYMidY,
            0,
        );
        this._arenaHeight = this._arenaAxisY.length();
        if (this._arenaHeight <= 0) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] Boss 战区域高度非法: height=${this._arenaHeight}`);
        }
        this._arenaAxisY.normalize();

        this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
        Vec3.subtract(this._targetOffsetWorldPosition, this._targetWorldPosition, this._arenaCenterWorldPosition);
        const localX = Vec3.dot(this._targetOffsetWorldPosition, this._arenaAxisX);
        const localY = Vec3.dot(this._targetOffsetWorldPosition, this._arenaAxisY);
        this._selectedHalfType = this.resolveRandomAdjacentHalfType(localX, localY);
        this._indicatorAnchorWorldPosition.set(this._arenaCenterWorldPosition);
        this.buildSelectedHalfShape();
    }

    /** 随机选择一个相邻半场 */
    private resolveRandomAdjacentHalfType(localX: number, localY: number) {
        const useHorizontalHalf = Math.random() < 0.5;
        if (localX >= 0) {
            if (localY >= 0) {
                if (useHorizontalHalf) {
                    return ArenaHalfType.POSITIVE_X;
                }
                return ArenaHalfType.POSITIVE_Y;
            }
            if (useHorizontalHalf) {
                return ArenaHalfType.POSITIVE_X;
            }
            return ArenaHalfType.NEGATIVE_Y;
        }

        if (localY >= 0) {
            if (useHorizontalHalf) {
                return ArenaHalfType.NEGATIVE_X;
            }
            return ArenaHalfType.POSITIVE_Y;
        }
        if (useHorizontalHalf) {
            return ArenaHalfType.NEGATIVE_X;
        }
        return ArenaHalfType.NEGATIVE_Y;
    }

    /** 构建当前半场形状参数 */
    private buildSelectedHalfShape() {
        const halfWidth = this._arenaWidth * 0.5;
        const halfHeight = this._arenaHeight * 0.5;
        if (this._selectedHalfType === ArenaHalfType.POSITIVE_Y) {
            this._indicatorDirection.set(this._arenaAxisY);
            this._hitAreaCenterWorldPosition.set(
                this._arenaCenterWorldPosition.x + this._arenaAxisY.x * halfHeight * 0.5,
                this._arenaCenterWorldPosition.y + this._arenaAxisY.y * halfHeight * 0.5,
                this._arenaCenterWorldPosition.z,
            );
            this._indicatorAnchorWorldPosition.set(this._hitAreaCenterWorldPosition);
            this._indicatorLength = halfHeight;
            this._indicatorWidth = this._arenaWidth;
            this._hitMinLocalX = -halfWidth;
            this._hitMaxLocalX = halfWidth;
            this._hitMinLocalY = 0;
            this._hitMaxLocalY = halfHeight;
            return;
        }
        if (this._selectedHalfType === ArenaHalfType.NEGATIVE_Y) {
            this._indicatorDirection.set(
                -this._arenaAxisY.x,
                -this._arenaAxisY.y,
                0,
            );
            this._hitAreaCenterWorldPosition.set(
                this._arenaCenterWorldPosition.x - this._arenaAxisY.x * halfHeight * 0.5,
                this._arenaCenterWorldPosition.y - this._arenaAxisY.y * halfHeight * 0.5,
                this._arenaCenterWorldPosition.z,
            );
            this._indicatorAnchorWorldPosition.set(this._hitAreaCenterWorldPosition);
            this._indicatorLength = halfHeight;
            this._indicatorWidth = this._arenaWidth;
            this._hitMinLocalX = -halfWidth;
            this._hitMaxLocalX = halfWidth;
            this._hitMinLocalY = -halfHeight;
            this._hitMaxLocalY = 0;
            return;
        }
        if (this._selectedHalfType === ArenaHalfType.POSITIVE_X) {
            this._indicatorDirection.set(this._arenaAxisX);
            this._hitAreaCenterWorldPosition.set(
                this._arenaCenterWorldPosition.x + this._arenaAxisX.x * halfWidth * 0.5,
                this._arenaCenterWorldPosition.y + this._arenaAxisX.y * halfWidth * 0.5,
                this._arenaCenterWorldPosition.z,
            );
            this._indicatorAnchorWorldPosition.set(this._hitAreaCenterWorldPosition);
            this._indicatorLength = halfWidth;
            this._indicatorWidth = this._arenaHeight;
            this._hitMinLocalX = 0;
            this._hitMaxLocalX = halfWidth;
            this._hitMinLocalY = -halfHeight;
            this._hitMaxLocalY = halfHeight;
            return;
        }

        this._indicatorDirection.set(
            -this._arenaAxisX.x,
            -this._arenaAxisX.y,
            0,
        );
        this._hitAreaCenterWorldPosition.set(
            this._arenaCenterWorldPosition.x - this._arenaAxisX.x * halfWidth * 0.5,
            this._arenaCenterWorldPosition.y - this._arenaAxisX.y * halfWidth * 0.5,
            this._arenaCenterWorldPosition.z,
        );
        this._indicatorAnchorWorldPosition.set(this._hitAreaCenterWorldPosition);
        this._indicatorLength = halfWidth;
        this._indicatorWidth = this._arenaHeight;
        this._hitMinLocalX = -halfWidth;
        this._hitMaxLocalX = 0;
        this._hitMinLocalY = -halfHeight;
        this._hitMaxLocalY = halfHeight;
    }

    /** 读取当前反应时长 */
    private readCurrentReactionDuration(reactionSeconds?: number) {
        return super.readReactionDuration(HalfSlash.SKILL_NAME, reactionSeconds);
    }

    /** 校验基础配置 */
    private validateConfig() {
        this.validateBaseConfig(HalfSlash.SKILL_NAME);
        if (this._castEffectPrefab === null) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] 半场斩触发特效预制体不能为空`);
        }
    }

    /** 获取当前单位运行时 */
    private requireUnitRuntime() {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (unitRuntime === null) {
            throw new Error(`[${HalfSlash.SKILL_NAME}] 当前 Boss 未注册到单位系统: node=${this.node.name}`);
        }
        return unitRuntime as BattleUnitRuntime;
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            targetNode.getWorldPosition(out);
            return;
        }
        this.readTargetWorldPositionByRuntime(targetRuntime as BattleUnitRuntime, out);
    }

    /** 读取运行时目标世界坐标 */
    private readTargetWorldPositionByRuntime(targetRuntime: BattleUnitRuntime, out: Vec3) {
        if (targetRuntime.body !== null) {
            targetRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, out);
    }
}
