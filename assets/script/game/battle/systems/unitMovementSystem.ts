import { _decorator, Component } from 'cc';
import app from '../../../app';
import type { UnitMove } from '../../entity/unit/unitMove';
import { MONSTER_PERFORMANCE_PROFILE_ENABLED, MonsterPerformanceProfile } from './monsterPerformanceProfile';

const { ccclass } = _decorator;

/** 只遍历正在移动的战斗单位，避免每个单位独立进入引擎逐帧回调 */
@ccclass('UnitMovementSystem')
export class UnitMovementSystem extends Component {
    /** 当前正在移动的单位组件 */
    private readonly _activeMoves: Set<UnitMove> = new Set<UnitMove>();
    /** 本帧移动回调期间新登记的单位 */
    private readonly _pendingMoves: Set<UnitMove> = new Set<UnitMove>();
    /** 当前是否正在遍历移动单位 */
    private _isProcessing: boolean = false;

    /** 登记开始移动的单位 */
    public registerMove(move: UnitMove) {
        if (this._activeMoves.has(move) || this._pendingMoves.has(move)) {
            throw new Error('[UnitMovementSystem] 移动单位重复登记');
        }
        if (this._isProcessing) {
            this._pendingMoves.add(move);
        } else {
            this._activeMoves.add(move);
        }
    }

    /** 注销停止移动的单位 */
    public unregisterMove(move: UnitMove) {
        if (!this._activeMoves.delete(move) && !this._pendingMoves.delete(move)) {
            throw new Error('[UnitMovementSystem] 移动单位注销失败，单位未登记');
        }
    }

    /** 推进本帧所有活跃移动 */
    protected update(deltaTime: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        /** 本帧移动调度开始时间，仅开启采样时读取 */
        const startTime = MONSTER_PERFORMANCE_PROFILE_ENABLED ? performance.now() : 0;
        /** 本帧实际推进的活跃移动单位数量 */
        const movingCount = this._activeMoves.size;
        this._isProcessing = true;
        try {
            /** 本帧开始时已登记的活跃移动单位 */
            for (const move of this._activeMoves) {
                move.processMovement(deltaTime);
            }
        } finally {
            this._isProcessing = false;
            /** 移动回调中新加入的单位留到下一帧执行 */
            for (const move of this._pendingMoves) {
                this._activeMoves.add(move);
            }
            this._pendingMoves.clear();
        }
        if (MONSTER_PERFORMANCE_PROFILE_ENABLED) {
            MonsterPerformanceProfile.recordMovement(performance.now() - startTime, movingCount);
            MonsterPerformanceProfile.advanceFrame(deltaTime, movingCount);
        }
    }

    protected onDestroy() {
        this._activeMoves.clear();
        this._pendingMoves.clear();
    }
}
