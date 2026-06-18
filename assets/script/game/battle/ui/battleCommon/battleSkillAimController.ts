import { EventTouch, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { SkillCastModeRuntime, SkillHitRuntime } from '../../../../cfg/skillRuntimeData';
import { ShowSkillIndicator } from '../showSkillIndicator';

/** 技能瞄准控制器 */
export class BattleSkillAimController {
    /** 冷却刷新回调 */
    private _refreshCooldownCallback: () => void;

    /** 技能按钮到技能编号映射 */
    private _slotSkillIdMap: Map<Node, number> = new Map();

    /** 当前瞄准中的技能编号 */
    private _aimingSkillId: number = 0;

    /** 当前瞄准中的技能按钮 */
    private _aimingSlotNode: Node = null;

    /** 当前跟踪的触摸编号 */
    private _trackingTouchId: number = -1;

    /** 是否已经开始瞄准 */
    private _isAiming: boolean = false;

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
    private _skillIndicatorView: ShowSkillIndicator = null;

    /** 当前瞄准指示器对象池键 */
    private _skillIndicatorPoolKey: string = '';

    /** 技能指示器请求序号 */
    private _indicatorRequestId: number = 0;

    /** 屏幕拖动生效阈值 */
    private _dragDistanceThreshold: number = 12;

    constructor(refreshCooldownCallback: () => void) {
        this._refreshCooldownCallback = refreshCooldownCallback;
    }

    /** 当前是否正在瞄准 */
    public get isAiming() {
        return this._isAiming;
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
        slotNode.off(Node.EventType.TOUCH_START, this.onSlotTouchStart, this);
        slotNode.off(Node.EventType.TOUCH_MOVE, this.onSlotTouchMove, this);
        slotNode.off(Node.EventType.TOUCH_END, this.onSlotTouchEnd, this);
        slotNode.off(Node.EventType.TOUCH_CANCEL, this.onSlotTouchCancel, this);
        slotNode.on(Node.EventType.TOUCH_START, this.onSlotTouchStart, this);
        slotNode.on(Node.EventType.TOUCH_MOVE, this.onSlotTouchMove, this);
        slotNode.on(Node.EventType.TOUCH_END, this.onSlotTouchEnd, this);
        slotNode.on(Node.EventType.TOUCH_CANCEL, this.onSlotTouchCancel, this);
    }

    /** 解绑全部技能按钮 */
    public clearSlotBinding() {
        const slotNodeIterator = this._slotSkillIdMap.keys();
        for (const slotNode of slotNodeIterator) {
            slotNode.off(Node.EventType.TOUCH_START, this.onSlotTouchStart, this);
            slotNode.off(Node.EventType.TOUCH_MOVE, this.onSlotTouchMove, this);
            slotNode.off(Node.EventType.TOUCH_END, this.onSlotTouchEnd, this);
            slotNode.off(Node.EventType.TOUCH_CANCEL, this.onSlotTouchCancel, this);
        }
        this._slotSkillIdMap.clear();
    }

    /** 每帧推进瞄准控制 */
    public update(dt: number) {
        if (!this._isAiming) {
            return;
        }

        if (this._skillIndicatorView !== null) {
            this.readHeroWorldPosition(this._heroWorldPosition);
            this._skillIndicatorView.refreshIndicator(this._heroWorldPosition, this._aimDirection);
        }
    }

    /** 销毁控制器 */
    public destroy() {
        this.clearSlotBinding();
        this.hideIndicator();
        this._aimingSkillId = 0;
        this._aimingSlotNode = null;
        this._trackingTouchId = -1;
        this._hasTouchPosition = false;
    }

    /** 技能按钮按下 */
    private onSlotTouchStart(event: EventTouch) {
        if (this._isAiming) {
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

        this.cacheTouchPosition(event);
        this._pressTouchPosition.set(this._lastTouchPosition);
        this._trackingTouchId = event.getID();
        void this.enterAimState(skillId, slotNode);
    }

    /** 技能按钮拖动 */
    private onSlotTouchMove(event: EventTouch) {
        if (event.getID() !== this._trackingTouchId) {
            return;
        }

        this.cacheTouchPosition(event);
        if (!this._isAiming) {
            return;
        }

        if (!this.tryReadAimDirectionFromTouchDelta(this._aimDirection)) {
            return;
        }

        app.combatData.skillAimDirection = this._aimDirection;
        this.refreshIndicatorByAimDirection();
    }

    /** 技能按钮抬起 */
    private onSlotTouchEnd(event: EventTouch) {
        if (event.getID() !== this._trackingTouchId) {
            return;
        }

        if (!this._isAiming) {
            this.clearTouchState();
            return;
        }

        this.finishAimState(true);
    }

    /** 技能按钮取消 */
    private onSlotTouchCancel(event: EventTouch) {
        if (event.getID() !== this._trackingTouchId) {
            return;
        }

        if (!this._isAiming) {
            this.clearTouchState();
            return;
        }

        this.finishAimState(true);
    }

    /** 进入技能瞄准态 */
    private async enterAimState(skillId: number, slotNode: Node) {
        const heroNode = app.combatData.heroData.node;
        if (!app.combatData.battleSkillSystem.canManualCast(heroNode, skillId)) {
            this.clearTouchState();
            return;
        }

        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        const hitRuntime = skillRuntime.hitRuntime;
        const castModeRuntime = skillRuntime.castModeRuntime;
        const poolKey = this.buildIndicatorPoolKey(hitRuntime, castModeRuntime);
        const requestId = ++this._indicatorRequestId;

        this._isAiming = true;
        this._aimingSkillId = skillId;
        this._aimingSlotNode = slotNode;
        // app.commonModel.gameStatus = false;

        if (this.tryReadAimDirectionFromTouchDelta(this._aimDirection)) {
            app.combatData.skillAimDirection = this._aimDirection;
        } else {
            this.readDefaultAimDirection(this._aimDirection);
            app.combatData.skillAimDirection = this._aimDirection;
        }

        let indicatorNode: Node = null;
        try {
            indicatorNode = await app.objectPoolManager.spawnAndInit(
                poolKey,
                null,
                app.combatData.worldRoot.uiRoot,
            );
            if (requestId !== this._indicatorRequestId) {
                app.objectPoolManager.recycle(poolKey, indicatorNode);
                return;
            }

            this._skillIndicatorNode = indicatorNode;
            this._skillIndicatorView = indicatorNode.getComponent(ShowSkillIndicator);
            if (this._skillIndicatorView === null) {
                throw new Error(`[BattleSkillAimController] 技能指示器缺少脚本组件: poolKey=${poolKey}`);
            }

            this._skillIndicatorPoolKey = poolKey;
            this.applyIndicatorSize(hitRuntime, castModeRuntime, this._skillIndicatorView);
            this.refreshIndicatorByAimDirection();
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

        this._isAiming = false;
        this._indicatorRequestId++;
        this.hideIndicator();
        this._aimingSkillId = 0;
        this._aimingSlotNode = null;

        try {
            if (shouldCast) {
                app.combatData.skillAimDirection = aimDirection;
                app.commonModel.gameStatus = true;
                app.combatData.battleSkillSystem.castManualSkill(heroNode, skillId, aimDirection);
            }
        } finally {
            app.combatData.skillAimDirection = Vec3.ZERO;
            app.commonModel.gameStatus = true;
            this._refreshCooldownCallback();
            this.clearTouchState();
        }
    }

    /** 中断瞄准态 */
    private abortAimState() {
        this._isAiming = false;
        this._aimingSkillId = 0;
        this._aimingSlotNode = null;
        this.hideIndicator();
        app.combatData.skillAimDirection = Vec3.ZERO;
        app.commonModel.gameStatus = true;
        this.clearTouchState();
    }

    /** 清理触摸状态 */
    private clearTouchState() {
        this._hasTouchPosition = false;
        this._trackingTouchId = -1;
        this._pressTouchPosition.set(0, 0, 0);
        this._lastTouchPosition.set(0, 0, 0);
    }

    /** 缓存触摸坐标 */
    private cacheTouchPosition(event: EventTouch) {
        const touchLocation = event.getUILocation();
        this._lastTouchPosition.set(touchLocation.x, touchLocation.y, 0);
        this._hasTouchPosition = true;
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
        if (heroRuntime.damagePos !== null) {
            heroRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.heroData.node.getWorldPosition(out);
    }

    /** 根据命中配置选择指示器对象池键 */
    private buildIndicatorPoolKey(hitRuntime: SkillHitRuntime, castModeRuntime: SkillCastModeRuntime) {
        let manualShape = castModeRuntime.manualShape;
        if (manualShape === '') {
            manualShape = hitRuntime.hitKey;
        }
        if (manualShape === 'rect') {
            return 'skillType_Line';
        }
        if (manualShape === 'circle') {
            return 'skillType_Circle';
        }
        if (manualShape === 'point') {
            return 'skillType_Circle';
        }
        throw new Error(`[BattleSkillAimController] 当前未支持该技能指示器类型: manualShape=${manualShape}, hitKey=${hitRuntime.hitKey}`);
    }

    /** 应用指示器尺寸 */
    private applyIndicatorSize(
        hitRuntime: SkillHitRuntime,
        castModeRuntime: SkillCastModeRuntime,
        indicatorView: ShowSkillIndicator,
    ) {
        /** 当前技能等级 */
        const skillLevel = app.combatData.battleSkillSystem.getSkillLevel(app.combatData.heroData.node, this._aimingSkillId);
        let manualShape = castModeRuntime.manualShape;
        if (manualShape === '') {
            manualShape = hitRuntime.hitKey;
        }

        if (manualShape === 'rect') {
            let indicatorLength = app.skillRuntimeData.resolveSkillLevelNumberValue(castModeRuntime.length, skillLevel, 'castMode.length');
            if (indicatorLength <= 0) {
                indicatorLength = app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.length, skillLevel, 'hit.length');
            }
            let indicatorWidth = app.skillRuntimeData.resolveSkillLevelNumberValue(castModeRuntime.width, skillLevel, 'castMode.width');
            if (indicatorWidth <= 0) {
                indicatorWidth = app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.width, skillLevel, 'hit.width');
            }
            if (indicatorLength <= 0 || indicatorWidth <= 0) {
                throw new Error(`[BattleSkillAimController] 矩形技能指示器尺寸非法: hitId=${hitRuntime.hitId}`);
            }
            indicatorView.setSize(indicatorLength, indicatorWidth);
            return;
        }

        if (manualShape === 'circle') {
            let indicatorRadius = app.skillRuntimeData.resolveSkillLevelNumberValue(castModeRuntime.radius, skillLevel, 'castMode.radius');
            if (indicatorRadius <= 0) {
                indicatorRadius = app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.radius, skillLevel, 'hit.radius');
            }
            if (indicatorRadius <= 0) {
                throw new Error(`[BattleSkillAimController] 圆形技能指示器半径非法: hitId=${hitRuntime.hitId}`);
            }
            const diameter = indicatorRadius * 2;
            indicatorView.setSize(diameter, diameter);
            return;
        }

        if (manualShape === 'point') {
            let indicatorRadius = app.skillRuntimeData.resolveSkillLevelNumberValue(castModeRuntime.radius, skillLevel, 'castMode.radius');
            if (indicatorRadius <= 0) {
                indicatorRadius = 40;
            }
            const diameter = indicatorRadius * 2;
            indicatorView.setSize(diameter, diameter);
            return;
        }

        throw new Error(`[BattleSkillAimController] 当前未支持该技能指示器类型: manualShape=${manualShape}, hitKey=${hitRuntime.hitKey}`);
    }

    /** 隐藏技能指示器 */
    private hideIndicator() {
        if (this._skillIndicatorNode !== null && this._skillIndicatorView !== null) {
            app.objectPoolManager.recycle(this._skillIndicatorPoolKey, this._skillIndicatorNode);
        }
        this._skillIndicatorNode = null;
        this._skillIndicatorView = null;
        this._skillIndicatorPoolKey = '';
    }
}
