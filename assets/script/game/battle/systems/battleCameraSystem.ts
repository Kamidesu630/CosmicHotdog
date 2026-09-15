import { _decorator, Camera, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleCameraDeathGrayEffect } from './battleCameraEffectSystem/battleCameraDeathGrayEffect';
import { BattleCameraOffsetEffect } from './battleCameraEffectSystem/battleCameraOffsetEffect';
import { BattleCameraShakeEffect, BattleCameraShakeInitData } from './battleCameraEffectSystem/battleCameraShakeEffect';

const { ccclass } = _decorator;

/** 镜头抖动事件参数 */
export interface BattleCameraShakeEventData {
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

@ccclass('BattleCameraSystem')
export class BattleCameraSystem extends BaseWindow {
    /** 默认抖动持续时间 */
    private _defaultShakeDuration: number = 0.18;

    /** 默认横向抖动振幅 */
    private _defaultShakeAmplitudeX: number = 18;

    /** 默认纵向抖动振幅 */
    private _defaultShakeAmplitudeY: number = 12;

    /** 默认抖动频率 */
    private _defaultShakeFrequency: number = 28;

    /** 主相机节点 */
    private _cameraNode: Node = null;

    /** 死亡黑白后效 */
    private _deathGrayEffect: BattleCameraDeathGrayEffect = new BattleCameraDeathGrayEffect();

    /** 镜头原始本地坐标 */
    private _baseLocalPosition: Vec3 = new Vec3();

    /** 当前叠加镜头偏移 */
    private _composedOffset: Vec3 = new Vec3();

    /** 活跃镜头效果列表 */
    private _effectList: BattleCameraOffsetEffect[] = [];

    /** 抖动效果对象池 */
    private _shakeEffectPool: BattleCameraShakeEffect[] = [];

    public initUI(data?: unknown) {
        super.initUI(data);
        this.initCameraNode();
        this.addListener();
    }

    /** 添加镜头系统监听 */
    private addListener() {
        app.notification.on(AppEventType.BATTLE_CAMERA_SHAKE_EVENT, this.onBattleCameraShakeEvent, this);
    }

    protected update(dt: number) {
        if (this._cameraNode === null) {
            return;
        }

        this._deathGrayEffect.update(dt);

        if (!app.commonModel.gameStatus) {
            this.applyComposedOffset(0, 0);
            return;
        }

        this._composedOffset.set(0, 0, 0);
        for (let i = this._effectList.length - 1; i >= 0; i--) {
            /** 当前镜头效果 */
            const effect = this._effectList[i];
            effect.update(dt);
            effect.accumulateOffset(this._composedOffset);
            if (!effect.isFinished) {
                continue;
            }
            this.recycleEffect(i, effect);
        }

        this.applyComposedOffset(this._composedOffset.x, this._composedOffset.y);
    }

    /** 播放一次死亡黑白过渡 */
    public playDeathGrayTransition(durationSeconds?: number) {
        this._deathGrayEffect.play(durationSeconds);
    }

    /** 重置死亡黑白后效到彩色状态 */
    public resetDeathGrayTransition() {
        this._deathGrayEffect.reset();
    }

    /** 播放一次镜头抖动 */
    public playShake(data?: Partial<BattleCameraShakeEventData>) {
        /** 抖动初始化参数 */
        const initData: BattleCameraShakeInitData = {
            duration: this.readPositiveNumber(data ? data.duration : undefined, this._defaultShakeDuration),
            amplitudeX: this.readPositiveNumber(data ? data.amplitudeX : undefined, this._defaultShakeAmplitudeX),
            amplitudeY: this.readPositiveNumber(data ? data.amplitudeY : undefined, this._defaultShakeAmplitudeY),
            frequency: this.readPositiveNumber(data ? data.frequency : undefined, this._defaultShakeFrequency),
            fadeOut: this.readBoolean(data ? data.fadeOut : undefined, true),
        };
        /** 当前抖动效果实例 */
        const shakeEffect = this.allocateShakeEffect();
        shakeEffect.init(initData);
        this._effectList.push(shakeEffect);
        this.playDeviceVibration();
    }

    /** 清空全部镜头效果 */
    public clearAllEffects() {
        for (let i = this._effectList.length - 1; i >= 0; i--) {
            this.recycleEffect(i, this._effectList[i]);
        }
        if (this._cameraNode !== null) {
            this.applyComposedOffset(0, 0);
        }
    }

    /** 响应镜头抖动事件 */
    private onBattleCameraShakeEvent(eventData?: BattleCameraShakeEventData) {
        this.playShake(eventData);
    }

    /** 初始化镜头节点缓存 */
    private initCameraNode() {
        /** 当前主相机组件 */
        const camera = this.node.getComponent(Camera);
        if (camera === null) {
            throw new Error('[BattleCameraSystem] 挂载节点缺少 Camera 组件');
        }

        this._cameraNode = this.node;
        this._baseLocalPosition.set(this.node.position);
        /** 玩家节点 */
        const heroNode = this.node.parent;
        if (heroNode === null) {
            throw new Error('[BattleCameraSystem] 主相机缺少父节点，无法初始化镜头后效');
        }
        this._deathGrayEffect.init(heroNode);
    }

    /** 申请一个抖动效果实例 */
    private allocateShakeEffect() {
        const shakeEffect = this._shakeEffectPool.pop();
        if (shakeEffect !== undefined) {
            return shakeEffect;
        }
        return new BattleCameraShakeEffect();
    }

    /** 回收镜头效果 */
    private recycleEffect(effectIndex: number, effect: BattleCameraOffsetEffect) {
        this._effectList.splice(effectIndex, 1);
        effect.reset();
        if (effect instanceof BattleCameraShakeEffect) {
            this._shakeEffectPool.push(effect);
        }
    }

    /** 播放手机重震 */
    private playDeviceVibration() {
        if (!app.userModel.isVibration) {
            return;
        }
        if (typeof tt !== 'undefined') {
            tt.vibrateLong({});
            return;
        }
        if (typeof wx !== 'undefined') {
            wx.vibrateLong({});
        }
    }

    /** 应用镜头叠加偏移 */
    private applyComposedOffset(offsetX: number, offsetY: number) {
        this._cameraNode.setPosition(
            this._baseLocalPosition.x + offsetX,
            this._baseLocalPosition.y + offsetY,
            this._baseLocalPosition.z,
        );
    }

    /** 读取正数配置，非法时回退默认值 */
    private readPositiveNumber(value: number | undefined, defaultValue: number) {
        if (value === undefined) {
            return defaultValue;
        }
        if (!Number.isFinite(value)) {
            return defaultValue;
        }
        if (value <= 0) {
            return defaultValue;
        }
        return value;
    }

    /** 读取布尔配置，非法时回退默认值 */
    private readBoolean(value: boolean | undefined, defaultValue: boolean) {
        if (value === undefined) {
            return defaultValue;
        }
        return value;
    }

}
