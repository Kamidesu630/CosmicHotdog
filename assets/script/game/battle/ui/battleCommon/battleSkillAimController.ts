import { EventTouch, Node, UITransform, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import {
    BattleManualSkillIndicatorShape,
    BattleManualSkillIndicatorSize,
} from '../../systems/battleSkillSystem/skill/baseSkillConfig';
import { BaseManualSkillConfig } from '../../systems/battleSkillSystem/skill/baseManualSkillConfig';
import { ConicalSkillIndicator } from '../indicator/conicalSkillIndicator';
import { CircularSkillIndicator } from '../indicator/circularSkillIndicator';
import { LinearSkillIndicator } from '../indicator/linearSkillIndicator';
import { BattlePauseReason } from '../../systems/battlePauseSystem';

/** 技能瞄准输入来源 */
enum BattleSkillAimInputSource {
    /** 无输入来源 */
    NONE = 0,
    /** 技能按钮输入 */
    SKILL_SLOT = 1,
    /** 全屏二次瞄准输入 */
    SCREEN = 2,
}

/** 技能瞄准控制器 */
export class BattleSkillAimController {
    /** 冷却刷新回调 */
    private _refreshCooldownCallback: () => void;

    /** 技能瞄准触摸节点 */
    private _aimTouchNode: Node;

    /** 技能按钮到技能编号映射 */
    private _slotSkillIdMap: Map<Node, number> = new Map();

    /** 瞄准摇杆底盘节点 */
    private _aimStickRoot: Node;

    /** 瞄准摇杆底盘位移球节点 */
    private _aimStickThumb: Node;

    /** 瞄准摇杆默认本地坐标 */
    private _aimStickDefaultLocalPosition: Vec3 = new Vec3();

    /** 瞄准摇杆触摸半径 */
    private _aimStickRadius: number = 0;

    /** 当前瞄准中的技能编号 */
    private _aimingSkillId: number = 0;

    /** 当前瞄准中的技能按钮 */
    private _aimingSlotNode: Node = null;

    /** 当前跟踪的触摸编号 */
    private _trackingTouchId: number = -1;

    /** 当前是否处于技能瞄准会话 */
    private _isAimSessionActive: boolean = false;

    /** 当前触摸是否已经进入拖拽瞄准 */
    private _isDraggingAim: boolean = false;

    /** 当前追踪输入来源 */
    private _trackingInputSource: BattleSkillAimInputSource = BattleSkillAimInputSource.NONE;

    /** 按下按钮时的触摸坐标 */
    private _pressTouchPosition: Vec3 = new Vec3();

    /** 最近一次技能触摸坐标 */
    private _lastTouchPosition: Vec3 = new Vec3();

    /** 是否已经记录技能触摸坐标 */
    private _hasTouchPosition: boolean = false;

    /** 瞄准方向缓存 */
    private _aimDirection: Vec3 = new Vec3(1, 0, 0);

    /** 英雄世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 当前瞄准指示器节点 */
    private _skillIndicatorNode: Node = null;

    /** 当前瞄准指示器脚本 */
    private _skillIndicatorView: LinearSkillIndicator | CircularSkillIndicator | ConicalSkillIndicator = null;

    /** 当前瞄准指示器对象池键 */
    private _skillIndicatorPoolKey: string = '';

    /** 技能指示器请求序号 */
    private _indicatorRequestId: number = 0;

    /** 屏幕拖动生效阈值 */
    private _dragDistanceThreshold: number = 12;

    /** 控制器是否已经销毁 */
    private _isDestroyed: boolean = false;

    constructor(refreshCooldownCallback: () => void, aimTouchNode: Node) {
        this._refreshCooldownCallback = refreshCooldownCallback;
        this._aimTouchNode = aimTouchNode;
        this._aimStickRoot = this._aimTouchNode.getChildByName('stickBg');
        this._aimStickThumb = this._aimStickRoot.getChildByName('thumbnail');
        this._aimStickDefaultLocalPosition.set(this._aimStickRoot.position);
        this._aimStickRadius = this._aimStickRoot.getComponent(UITransform).width * 0.5;
        this.bindAimTouchNode();
    }

    /** 当前是否正在瞄准 */
    public get isAimSessionActive() {
        return this._isAimSessionActive;
    }

    /** 当前按钮是否属于本次技能瞄准交互 */
    public isCurrentAimSlot(slotNode: Node) {
        if (slotNode === null) {
            return false;
        }
        return this._aimingSlotNode === slotNode;
    }

    /** 绑定一个技能按钮 */
    public bindSkillSlot(slotNode: Node, skillId: number) {
        this._slotSkillIdMap.set(slotNode, skillId);
        this.unbindSkillSlotEvent(slotNode);
        slotNode.on(Node.EventType.TOUCH_START, this.onSlotTouchStart, this);
        slotNode.on(Node.EventType.TOUCH_MOVE, this.onSlotTouchMove, this);
        slotNode.on(Node.EventType.TOUCH_END, this.onSlotTouchEnd, this);
        slotNode.on(Node.EventType.TOUCH_CANCEL, this.onSlotTouchCancel, this);
    }

    /** 解绑全部技能按钮 */
    public clearSlotBinding() {
        const slotNodeIterator = this._slotSkillIdMap.keys();
        for (const slotNode of slotNodeIterator) {
            this.unbindSkillSlotEvent(slotNode);
        }
        this._slotSkillIdMap.clear();
    }

    /** 每帧推进瞄准控制 */
    public update(dt: number) {
        if (!this._isAimSessionActive) {
            return;
        }

        if (this._skillIndicatorView !== null) {
            this.readHeroWorldPosition(this._heroWorldPosition);
            this._skillIndicatorView.refreshIndicator(this._heroWorldPosition, this._aimDirection);
        }
    }

    /** 销毁控制器 */
    public destroy() {
        if (this._isDestroyed) {
            return;
        }
        this._isDestroyed = true;
        this._indicatorRequestId += 1;
        this.resetTouchTrackingState();
        this.clearSlotBinding();
        this.unbindAimTouchNode();
        this.hideIndicator();
        this._aimingSkillId = 0;
        this._aimingSlotNode = null;
        this._isAimSessionActive = false;
        this._isDraggingAim = false;
    }

    /** 被高优先级界面打断当前瞄准 */
    public cancelAimSessionByExternalPause() {
        if (!this._isAimSessionActive) {
            return;
        }
        this.abortAimState();
    }

    /** 解绑单个技能按钮事件 */
    private unbindSkillSlotEvent(slotNode: Node) {
        if (slotNode === null || !slotNode.isValid) {
            return;
        }
        slotNode.off(Node.EventType.TOUCH_START, this.onSlotTouchStart, this);
        slotNode.off(Node.EventType.TOUCH_MOVE, this.onSlotTouchMove, this);
        slotNode.off(Node.EventType.TOUCH_END, this.onSlotTouchEnd, this);
        slotNode.off(Node.EventType.TOUCH_CANCEL, this.onSlotTouchCancel, this);
    }

    /** 技能按钮按下 */
    private onSlotTouchStart(event: EventTouch) {
        if (this._isAimSessionActive) {
            return;
        }

        const slotNode = event.currentTarget as Node;
        const bindSkillId = this._slotSkillIdMap.get(slotNode);
        let skillId = 0;
        if (bindSkillId !== undefined) {
            skillId = bindSkillId;
        }
        if (skillId <= 0) {
            throw new Error('[BattleSkillAimController] 技能按钮缺少 skillId 绑定');
        }

        const heroNode = app.combatData.heroData.node;
        if (!app.combatData.battleSkillSystem.canManualCast(heroNode, skillId)) {
            return;
        }

        app.userModel.tryCompleteTutorialByFirstBattleOperation();

        if (app.combatData.battleSkillSystem.isManualSkillAutoAimEnabled(heroNode, skillId)) {
            app.combatData.battleSkillSystem.castManualSkillWithAutoAim(heroNode, skillId);
            this._refreshCooldownCallback();
            return;
        }

        const manualSkillConfig = app.combatData.battleSkillSystem.getManualSkillConfig(heroNode, skillId);
        if (!manualSkillConfig.needManualAim()) {
            app.combatData.battleSkillSystem.castManualSkill(heroNode, skillId, Vec3.RIGHT);
            this._refreshCooldownCallback();
            return;
        }

        this.cacheTouchPosition(event);
        this._pressTouchPosition.set(this._lastTouchPosition);
        this._trackingTouchId = event.getID();
        this._trackingInputSource = BattleSkillAimInputSource.SKILL_SLOT;
        this.enterAimState(skillId, slotNode);
    }

    /** 技能按钮拖动 */
    private onSlotTouchMove(event: EventTouch) {
        if (this._trackingInputSource !== BattleSkillAimInputSource.SKILL_SLOT) {
            return;
        }
        if (event.getID() !== this._trackingTouchId) {
            return;
        }

        this.cacheTouchPosition(event);
        if (!this._isAimSessionActive) {
            return;
        }

        this.updateAimDirectionFromTrackedTouch();
    }

    /** 技能按钮抬起 */
    private onSlotTouchEnd(event: EventTouch) {
        if (this._trackingInputSource !== BattleSkillAimInputSource.SKILL_SLOT) {
            return;
        }
        if (event.getID() !== this._trackingTouchId) {
            return;
        }

        if (!this._isAimSessionActive) {
            this.clearTouchState();
            return;
        }

        if (this._isDraggingAim) {
            this.finishAimState(true);
            return;
        }
        this.resetTouchTrackingState();
        this.resetAimStickToDefault();
    }

    /** 技能按钮取消 */
    private onSlotTouchCancel(event: EventTouch) {
        if (this._trackingInputSource !== BattleSkillAimInputSource.SKILL_SLOT) {
            return;
        }
        if (event.getID() !== this._trackingTouchId) {
            return;
        }

        if (!this._isAimSessionActive) {
            this.clearTouchState();
            return;
        }

        if (this._isDraggingAim) {
            this.finishAimState(true);
            return;
        }
        this.resetTouchTrackingState();
        this.resetAimStickToDefault();
    }

    /** 全屏二次瞄准按下 */
    private onAimTouchStart(event: EventTouch) {
        if (!this._isAimSessionActive) {
            return;
        }
        if (this._trackingTouchId !== -1) {
            return;
        }
        this.cacheTouchPosition(event);
        this._pressTouchPosition.set(this._lastTouchPosition);
        this._trackingTouchId = event.getID();
        this._trackingInputSource = BattleSkillAimInputSource.SCREEN;
        this.showAimStickAtPressPosition();
    }

    /** 全屏二次瞄准拖动 */
    private onAimTouchMove(event: EventTouch) {
        if (this._trackingInputSource !== BattleSkillAimInputSource.SCREEN) {
            return;
        }
        if (event.getID() !== this._trackingTouchId) {
            return;
        }
        if (!this._isAimSessionActive) {
            return;
        }
        this.cacheTouchPosition(event);
        this.updateAimDirectionFromTrackedTouch();
    }

    /** 全屏二次瞄准松开 */
    private onAimTouchEnd(event: EventTouch) {
        if (this._trackingInputSource !== BattleSkillAimInputSource.SCREEN) {
            return;
        }
        if (event.getID() !== this._trackingTouchId) {
            return;
        }
        if (!this._isAimSessionActive) {
            this.clearTouchState();
            return;
        }
        if (this._isDraggingAim) {
            this.finishAimState(true);
            return;
        }
        this.resetTouchTrackingState();
        this.resetAimStickToDefault();
    }

    /** 全屏二次瞄准取消 */
    private onAimTouchCancel(event: EventTouch) {
        if (this._trackingInputSource !== BattleSkillAimInputSource.SCREEN) {
            return;
        }
        if (event.getID() !== this._trackingTouchId) {
            return;
        }
        if (!this._isAimSessionActive) {
            this.clearTouchState();
            return;
        }
        if (this._isDraggingAim) {
            this.finishAimState(true);
            return;
        }
        this.resetTouchTrackingState();
        this.resetAimStickToDefault();
    }

    /** 进入技能瞄准态 */
    private async enterAimState(skillId: number, slotNode: Node) {
        const heroNode = app.combatData.heroData.node;
        if (!app.combatData.battleSkillSystem.canManualCast(heroNode, skillId)) {
            this.clearTouchState();
            return;
        }

        const manualSkillConfig = app.combatData.battleSkillSystem.getManualSkillConfig(heroNode, skillId);
        const poolKey = this.buildIndicatorPoolKey(manualSkillConfig);
        const requestId = ++this._indicatorRequestId;

        this._isAimSessionActive = true;
        this._isDraggingAim = false;
        this._aimingSkillId = skillId;
        this._aimingSlotNode = slotNode;
        this.showAimTouchNode();
        this.resetAimStickToDefault();
        app.notification.emit(AppEventType.TOGGLE_JOYSTICK_TOUCH_LAYER_EVENT, false);
        app.combatData.battlePauseSystem.pause(BattlePauseReason.SKILL_AIM);

        if (this.tryReadAimDirectionFromTouchDelta(this._aimDirection)) {
            this._isDraggingAim = true;
            this.showAimStickAtPressPosition();
            this.refreshAimStickVisual();
            app.combatData.skillAimDirection = this._aimDirection;
        } else {
            this.readDefaultAimDirection(this._aimDirection);
            app.combatData.skillAimDirection = this._aimDirection;
        }
        this.readHeroWorldPosition(this._heroWorldPosition);

        let indicatorNode: Node = null;
        try {
            indicatorNode = await app.objectPoolManager.spawnAndInit(
                poolKey,
                null,
                app.combatData.worldRoot.mapRoot,
                this._heroWorldPosition,
            );
            if (requestId !== this._indicatorRequestId) {
                app.objectPoolManager.recycle(poolKey, indicatorNode);
                return;
            }
            if (this._isDestroyed) {
                app.objectPoolManager.recycle(poolKey, indicatorNode);
                return;
            }

            indicatorNode.active = false;
            this._skillIndicatorNode = indicatorNode;
            this._skillIndicatorPoolKey = poolKey;
            this._skillIndicatorView = this.readIndicatorView(indicatorNode, manualSkillConfig);
            this.applyIndicatorSize(manualSkillConfig, this._skillIndicatorView);
            this.refreshIndicatorByAimDirection();
            indicatorNode.active = true;
        } catch (error) {
            if (indicatorNode !== null) {
                app.objectPoolManager.recycle(poolKey, indicatorNode);
            }
            this.abortAimState();
            throw error;
        }
    }

    /** 完成技能瞄准态 */
    private finishAimState(shouldCast: boolean) {
        const skillId = this._aimingSkillId;
        const heroNode = app.combatData.heroData.node;
        const aimDirection = new Vec3(this._aimDirection.x, this._aimDirection.y, this._aimDirection.z);

        this._isAimSessionActive = false;
        this._isDraggingAim = false;
        this._indicatorRequestId++;
        this.hideIndicator();
        this.hideAimTouchNode();
        this._aimingSkillId = 0;
        this._aimingSlotNode = null;

        try {
            if (shouldCast) {
                app.combatData.skillAimDirection = aimDirection;
                app.combatData.battleSkillSystem.castManualSkill(heroNode, skillId, aimDirection);
            }
        } finally {
            app.combatData.skillAimDirection = Vec3.ZERO;
            app.notification.emit(AppEventType.TOGGLE_JOYSTICK_TOUCH_LAYER_EVENT, true);
            app.combatData.battlePauseSystem.resume(BattlePauseReason.SKILL_AIM);
            this._refreshCooldownCallback();
            this.clearTouchState();
        }
    }

    /** 中断瞄准态 */
    private abortAimState() {
        this._indicatorRequestId++;
        this._isAimSessionActive = false;
        this._isDraggingAim = false;
        this._aimingSkillId = 0;
        this._aimingSlotNode = null;
        this.hideIndicator();
        this.hideAimTouchNode();
        app.combatData.skillAimDirection = Vec3.ZERO;
        app.notification.emit(AppEventType.TOGGLE_JOYSTICK_TOUCH_LAYER_EVENT, true);
        app.combatData.battlePauseSystem.resume(BattlePauseReason.SKILL_AIM);
        this.clearTouchState();
    }

    /** 清理触摸状态 */
    private clearTouchState() {
        this.resetTouchTrackingState();
        this.resetAimStickVisualState();
    }

    /** 清理触摸追踪状态 */
    private resetTouchTrackingState() {
        this._hasTouchPosition = false;
        this._trackingTouchId = -1;
        this._trackingInputSource = BattleSkillAimInputSource.NONE;
        this._isDraggingAim = false;
        this._pressTouchPosition.set(0, 0, 0);
        this._lastTouchPosition.set(0, 0, 0);
    }

    /** 缓存触摸坐标 */
    private cacheTouchPosition(event: EventTouch) {
        const touchLocation = event.getUILocation();
        this._lastTouchPosition.set(touchLocation.x, touchLocation.y, 0);
        this._hasTouchPosition = true;
    }

    /** 按当前追踪触摸刷新技能瞄准方向 */
    private updateAimDirectionFromTrackedTouch() {
        if (!this.tryReadAimDirectionFromTouchDelta(this._aimDirection)) {
            return;
        }
        if (!this._isDraggingAim) {
            this.showAimStickAtPressPosition();
        }
        this._isDraggingAim = true;
        app.combatData.skillAimDirection = this._aimDirection;
        this.refreshAimStickVisual();
        this.refreshIndicatorByAimDirection();
    }

    /** 根据触摸拖动方向读取瞄准方向 */
    private tryReadAimDirectionFromTouchDelta(out: Vec3) {
        if (!this._hasTouchPosition) {
            return false;
        }

        const deltaX = this._lastTouchPosition.x - this._pressTouchPosition.x;
        const deltaY = this._lastTouchPosition.y - this._pressTouchPosition.y;
        const distanceSqr = deltaX * deltaX + deltaY * deltaY;
        const thresholdSqr = this._dragDistanceThreshold * this._dragDistanceThreshold;
        if (distanceSqr <= thresholdSqr) {
            return false;
        }

        out.set(deltaX, deltaY, 0);
        out.normalize();
        return true;
    }

    /** 读取默认瞄准方向 */
    private readDefaultAimDirection(out: Vec3) {
        const joystickDirection = app.combatData.joystickData.joystickDir;
        if (joystickDirection.lengthSqr() > 0) {
            out.set(joystickDirection);
            out.normalize();
            return;
        }
        out.set(1, 0, 0);
    }

    /** 按当前方向刷新技能指示器 */
    private refreshIndicatorByAimDirection() {
        if (this._skillIndicatorView === null) {
            return;
        }
        this.readHeroWorldPosition(this._heroWorldPosition);
        this._skillIndicatorView.refreshIndicator(this._heroWorldPosition, this._aimDirection);
    }

    /** 读取英雄世界坐标 */
    private readHeroWorldPosition(out: Vec3) {
        const heroRuntime = app.combatData.unitRegistrySystem.getUnitByNode(app.combatData.heroData.node);
        if (heroRuntime === null) {
            throw new Error('[BattleSkillAimController] 英雄未注册到单位系统，无法计算技能瞄准坐标');
        }
        if (heroRuntime.body !== null) {
            heroRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.heroData.node.getWorldPosition(out);
    }

    /** 根据主动技能配置选择指示器对象池键 */
    private buildIndicatorPoolKey(skillConfig: BaseManualSkillConfig) {
        const manualShape = skillConfig.getManualIndicatorShape();
        if (manualShape === BattleManualSkillIndicatorShape.RECT) {
            return 'blueRect_1';
        }
        if (manualShape === BattleManualSkillIndicatorShape.CIRCLE) {
            return 'redCircle_1';
        }
        if (manualShape === BattleManualSkillIndicatorShape.CONICAL) {
            return 'blueConical_1';
        }
        throw new Error(`[BattleSkillAimController] 当前未支持该技能指示器类型: manualShape=${manualShape}`);
    }

    /** 应用指示器尺寸 */
    private applyIndicatorSize(
        skillConfig: BaseManualSkillConfig,
        indicatorView: LinearSkillIndicator | CircularSkillIndicator | ConicalSkillIndicator,
    ) {
        const skillLevel = app.combatData.battleSkillSystem.getSkillLevel(
            app.combatData.heroData.node,
            this._aimingSkillId,
        );
        const manualShape = skillConfig.getManualIndicatorShape();
        const indicatorSize = skillConfig.getManualIndicatorSize(skillLevel);

        if (manualShape === BattleManualSkillIndicatorShape.RECT) {
            this.applyRectIndicatorSize(indicatorSize, indicatorView);
            return;
        }

        if (manualShape === BattleManualSkillIndicatorShape.CIRCLE) {
            this.applyCircleIndicatorSize(indicatorSize, indicatorView);
            return;
        }

        if (manualShape === BattleManualSkillIndicatorShape.CONICAL) {
            this.applyConicalIndicatorSize(indicatorSize, indicatorView);
            return;
        }

        throw new Error(`[BattleSkillAimController] 当前未支持该技能指示器类型: manualShape=${manualShape}`);
    }

    /** 应用矩形指示器尺寸 */
    private applyRectIndicatorSize(
        indicatorSize: BattleManualSkillIndicatorSize,
        indicatorView: LinearSkillIndicator | CircularSkillIndicator | ConicalSkillIndicator,
    ) {
        const indicatorLength = indicatorSize.length;
        const indicatorWidth = indicatorSize.width;
        if (indicatorLength <= 0 || indicatorWidth <= 0) {
            throw new Error(`[BattleSkillAimController] 矩形技能指示器尺寸非法: skillId=${this._aimingSkillId}`);
        }
        indicatorView.setSize(indicatorLength, indicatorWidth);
    }

    /** 应用圆形指示器尺寸 */
    private applyCircleIndicatorSize(
        indicatorSize: BattleManualSkillIndicatorSize,
        indicatorView: LinearSkillIndicator | CircularSkillIndicator | ConicalSkillIndicator,
    ) {
        const indicatorRadius = indicatorSize.radius;
        if (indicatorRadius <= 0) {
            throw new Error(`[BattleSkillAimController] 圆形技能指示器半径非法: skillId=${this._aimingSkillId}`);
        }
        const diameter = indicatorRadius * 2;
        indicatorView.setSize(diameter, diameter);
    }

    /** 应用锥形指示器尺寸 */
    private applyConicalIndicatorSize(
        indicatorSize: BattleManualSkillIndicatorSize,
        indicatorView: LinearSkillIndicator | CircularSkillIndicator | ConicalSkillIndicator,
    ) {
        const indicatorLength = indicatorSize.length;
        const indicatorWidth = indicatorSize.width;
        if (indicatorLength <= 0 || indicatorWidth <= 0) {
            throw new Error(`[BattleSkillAimController] 锥形技能指示器尺寸非法: skillId=${this._aimingSkillId}`);
        }
        indicatorView.setSize(indicatorLength, indicatorWidth);
    }

    /** 读取指示器脚本组件 */
    private readIndicatorView(indicatorNode: Node, skillConfig: BaseManualSkillConfig) {
        const manualShape = skillConfig.getManualIndicatorShape();
        if (manualShape === BattleManualSkillIndicatorShape.RECT) {
            return app.objectPoolManager.getCachedScript<LinearSkillIndicator>(indicatorNode);
        }
        if (manualShape === BattleManualSkillIndicatorShape.CIRCLE) {
            return app.objectPoolManager.getCachedScript<CircularSkillIndicator>(indicatorNode);
        }
        if (manualShape === BattleManualSkillIndicatorShape.CONICAL) {
            return app.objectPoolManager.getCachedScript<ConicalSkillIndicator>(indicatorNode);
        }
        throw new Error(`[BattleSkillAimController] 当前未支持该技能指示器类型: manualShape=${manualShape}`);
    }

    /** 隐藏技能指示器 */
    private hideIndicator() {
        if (this._skillIndicatorNode !== null) {
            if (this._skillIndicatorView !== null) {
                this._skillIndicatorNode.active = false;
                app.objectPoolManager.recycle(this._skillIndicatorPoolKey, this._skillIndicatorNode);
            }
        }
        this._skillIndicatorNode = null;
        this._skillIndicatorView = null;
        this._skillIndicatorPoolKey = '';
    }

    /** 绑定技能瞄准触摸节点 */
    private bindAimTouchNode() {
        this._aimTouchNode.active = false;
        this._aimStickRoot.active = false;
        this._aimTouchNode.on(Node.EventType.TOUCH_START, this.onAimTouchStart, this);
        this._aimTouchNode.on(Node.EventType.TOUCH_MOVE, this.onAimTouchMove, this);
        this._aimTouchNode.on(Node.EventType.TOUCH_END, this.onAimTouchEnd, this);
        this._aimTouchNode.on(Node.EventType.TOUCH_CANCEL, this.onAimTouchCancel, this);
    }

    /** 解绑技能瞄准触摸节点 */
    private unbindAimTouchNode() {
        if (this._aimTouchNode === null || !this._aimTouchNode.isValid) {
            return;
        }
        this._aimTouchNode.off(Node.EventType.TOUCH_START, this.onAimTouchStart, this);
        this._aimTouchNode.off(Node.EventType.TOUCH_MOVE, this.onAimTouchMove, this);
        this._aimTouchNode.off(Node.EventType.TOUCH_END, this.onAimTouchEnd, this);
        this._aimTouchNode.off(Node.EventType.TOUCH_CANCEL, this.onAimTouchCancel, this);
    }

    /** 显示技能瞄准触摸节点 */
    private showAimTouchNode() {
        this._aimTouchNode.active = true;
        this._aimTouchNode.setSiblingIndex(this._aimTouchNode.parent.children.length - 1);
    }

    /** 隐藏技能瞄准触摸节点 */
    private hideAimTouchNode() {
        this._aimTouchNode.active = false;
    }

    /** 重置瞄准摇杆到准备态 */
    private resetAimStickToDefault() {
        this._aimStickRoot.active = true;
        this._aimStickRoot.setPosition(this._aimStickDefaultLocalPosition);
        this._aimStickThumb.setPosition(0, 0, 0);
    }

    /** 清理瞄准摇杆可视状态 */
    private resetAimStickVisualState() {
        this._aimStickRoot.active = false;
        this._aimStickRoot.setPosition(this._aimStickDefaultLocalPosition);
        this._aimStickThumb.setPosition(0, 0, 0);
    }

    /** 将瞄准摇杆中心放到当前按下位置 */
    private showAimStickAtPressPosition() {
        this._aimStickRoot.active = true;
        this._aimStickRoot.setWorldPosition(this._pressTouchPosition);
        this._aimStickThumb.setPosition(0, 0, 0);
    }

    /** 刷新瞄准摇杆位移球位置 */
    private refreshAimStickVisual() {
        const aimWorldPosition = new Vec3(this._lastTouchPosition.x, this._lastTouchPosition.y, 0);
        const aimLocalPosition = this._aimStickRoot.getComponent(UITransform).convertToNodeSpaceAR(aimWorldPosition);
        let offsetX = aimLocalPosition.x;
        let offsetY = aimLocalPosition.y;
        const distanceSqr = offsetX * offsetX + offsetY * offsetY;
        const radiusSqr = this._aimStickRadius * this._aimStickRadius;
        if (distanceSqr > radiusSqr) {
            const scale = this._aimStickRadius / Math.sqrt(distanceSqr);
            offsetX *= scale;
            offsetY *= scale;
        }
        this._aimStickThumb.setPosition(offsetX, offsetY, 0);
    }
}
