import { Vec3 } from 'cc';
import { BattleCameraEffect } from './battleCameraEffect';

const DOUBLE_PI = Math.PI * 2;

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
export class BattleCameraShakeEffect implements BattleCameraEffect {
    /** 抖动持续时间 */
    private _duration: number = 0;

    /** 横向最大振幅 */
    private _amplitudeX: number = 0;

    /** 纵向最大振幅 */
    private _amplitudeY: number = 0;

    /** 抖动角频率 */
    private _angularFrequency: number = 0;

    /** 是否随时间衰减 */
    private _fadeOut: boolean = true;

    /** 已推进时间 */
    private _elapsed: number = 0;

    /** 横向初始相位 */
    private _phaseX: number = 0;

    /** 纵向初始相位 */
    private _phaseY: number = 0;

    /** 当前效果是否已结束 */
    private _isFinished: boolean = true;

    /** 初始化抖动效果 */
    public init(data: BattleCameraShakeInitData) {
        this._duration = data.duration;
        this._amplitudeX = data.amplitudeX;
        this._amplitudeY = data.amplitudeY;
        this._angularFrequency = data.frequency * DOUBLE_PI;
        this._fadeOut = data.fadeOut;
        this._elapsed = 0;
        this._phaseX = Math.random() * DOUBLE_PI;
        this._phaseY = Math.random() * DOUBLE_PI;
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
        this._angularFrequency = 0;
        this._fadeOut = true;
        this._elapsed = 0;
        this._phaseX = 0;
        this._phaseY = 0;
        this._isFinished = true;
    }

    /** 推进效果时间 */
    public update(dt: number) {
        if (this._isFinished) {
            return;
        }

        this._elapsed += dt;
        if (this._elapsed < this._duration) {
            return;
        }

        this._elapsed = this._duration;
        this._isFinished = true;
    }

    /** 叠加镜头偏移 */
    public accumulateOffset(outOffset: Vec3) {
        if (this._isFinished) {
            return;
        }

        /** 当前强度衰减比例 */
        let strengthScale = 1;
        if (this._fadeOut) {
            strengthScale = 1 - this._elapsed / this._duration;
        }

        /** 当前采样时间 */
        const sampleTime = this._elapsed * this._angularFrequency;
        outOffset.x += Math.sin(sampleTime + this._phaseX) * this._amplitudeX * strengthScale;
        outOffset.y += Math.cos(sampleTime + this._phaseY) * this._amplitudeY * strengthScale;
    }
}
