import { Vec3 } from 'cc';
import { BattleCameraOffsetEffect } from './battleCameraOffsetEffect';

/** 镜头抖动初始化参数 */
export interface BattleCameraShakeInitData {
    /** 抖动持续时间 */
    duration: number;
    /** 横向最大振幅 */
    amplitudeX: number;
    /** 纵向最大振幅 */
    amplitudeY: number;
    /** 抖动频率 */
    frequency: number;
    /** 是否随时间衰减 */
    fadeOut: boolean;
}

/** 战斗镜头抖动效果 */
export class BattleCameraShakeEffect implements BattleCameraOffsetEffect {
    /** 单次抖动完整周期的最小秒数，避免频率过高时接近无穷抖动 */
    private static readonly MIN_CYCLE_DURATION: number = 0.05;

    /** 抖动持续时间 */
    private _duration: number = 0;

    /** 横向最大振幅 */
    private _amplitudeX: number = 0;

    /** 纵向最大振幅 */
    private _amplitudeY: number = 0;

    /** 单次抖动完整周期时长 */
    private _cycleDuration: number = BattleCameraShakeEffect.MIN_CYCLE_DURATION;

    /** 是否随时间衰减 */
    private _fadeOut: boolean = true;

    /** 已推进时间 */
    private _elapsed: number = 0;

    /** 当前周期已推进时间 */
    private _cycleElapsed: number = 0;

    /** 当前周期横向目标偏移 */
    private _targetOffsetX: number = 0;

    /** 当前周期纵向目标偏移 */
    private _targetOffsetY: number = 0;

    /** 当前输出横向偏移 */
    private _currentOffsetX: number = 0;

    /** 当前输出纵向偏移 */
    private _currentOffsetY: number = 0;

    /** 当前效果是否已结束 */
    private _isFinished: boolean = true;

    /** 初始化抖动效果 */
    public init(data: BattleCameraShakeInitData) {
        this._duration = data.duration;
        this._amplitudeX = data.amplitudeX;
        this._amplitudeY = data.amplitudeY;
        this._cycleDuration = this.buildCycleDuration(data.frequency);
        this._fadeOut = data.fadeOut;
        this._elapsed = 0;
        this._cycleElapsed = 0;
        this._currentOffsetX = 0;
        this._currentOffsetY = 0;
        this.refreshTargetOffset();
        this._isFinished = false;
    }

    /** 当前效果是否已经结束 */
    public get isFinished() {
        return this._isFinished;
    }

    /** 重置效果状态，回收到对象池前调用 */
    public reset() {
        this._duration = 0;
        this._amplitudeX = 0;
        this._amplitudeY = 0;
        this._cycleDuration = BattleCameraShakeEffect.MIN_CYCLE_DURATION;
        this._fadeOut = true;
        this._elapsed = 0;
        this._cycleElapsed = 0;
        this._targetOffsetX = 0;
        this._targetOffsetY = 0;
        this._currentOffsetX = 0;
        this._currentOffsetY = 0;
        this._isFinished = true;
    }

    /** 推进效果时间 */
    public update(dt: number) {
        if (this._isFinished) {
            return;
        }

        this._elapsed += dt;
        this._cycleElapsed += dt;
        this.updateCurrentOffset();
        if (this._elapsed < this._duration) {
            return;
        }

        this._elapsed = this._duration;
        this._currentOffsetX = 0;
        this._currentOffsetY = 0;
        this._isFinished = true;
    }

    /** 叠加镜头偏移 */
    public accumulateOffset(outOffset: Vec3) {
        if (this._isFinished) {
            return;
        }

        outOffset.x += this._currentOffsetX;
        outOffset.y += this._currentOffsetY;
    }

    /** 构建单次完整周期时长 */
    private buildCycleDuration(frequency: number) {
        if (frequency <= 0) {
            return BattleCameraShakeEffect.MIN_CYCLE_DURATION;
        }
        const cycleDuration = 1 / frequency;
        if (cycleDuration < BattleCameraShakeEffect.MIN_CYCLE_DURATION) {
            return BattleCameraShakeEffect.MIN_CYCLE_DURATION;
        }
        return cycleDuration;
    }

    /** 刷新当前周期目标偏移 */
    private refreshTargetOffset() {
        this._targetOffsetX = (Math.random() - 0.5) * this._amplitudeX;
        this._targetOffsetY = (Math.random() - 0.5) * this._amplitudeY;
    }

    /** 更新当前输出偏移，模拟旧版“冲出去再回正”的节奏 */
    private updateCurrentOffset() {
        while (this._cycleElapsed >= this._cycleDuration) {
            this._cycleElapsed -= this._cycleDuration;
            this.refreshTargetOffset();
        }

        /** 当前强度衰减比例 */
        let strengthScale = 1;
        if (this._fadeOut) {
            strengthScale = 1 - this._elapsed / this._duration;
        }

        /** 当前周期进度 */
        const cycleProgress = this._cycleElapsed / this._cycleDuration;
        /** 当前插值比例 */
        let lerpRatio = 0;
        if (cycleProgress < 0.5) {
            lerpRatio = cycleProgress / 0.5;
        } else {
            lerpRatio = (1 - cycleProgress) / 0.5;
        }

        this._currentOffsetX = this._targetOffsetX * lerpRatio * strengthScale;
        this._currentOffsetY = this._targetOffsetY * lerpRatio * strengthScale;
    }
}
