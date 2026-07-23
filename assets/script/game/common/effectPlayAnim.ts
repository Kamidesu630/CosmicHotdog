import { _decorator, Animation, ParticleSystem2D } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass } = _decorator;

/** 2D 粒子默认回收延迟秒数 */
const DEFAULT_PARTICLE_RECYCLE_DELAY_SECONDS = 1;

/** 特效动画初始化参数 */
interface EffectPlayAnimInitData {
    /** 对象池键 */
    poolKey?: string;
    /** 播放结束后是否自动回收 */
    autoRecycleOnFinished?: boolean;
    /** 延迟回收秒数，传入后优先按时间回收 */
    recycleDelaySeconds?: number;
    /** 需要播放动画的子节点名称，留空表示根节点 */
    animationNodeName?: string;
    /** 需要播放粒子的子节点名称，留空表示根节点 */
    particleNodeName?: string;
    /** 是否忽略游戏暂停并持续播放 */
    ignoreGamePause?: boolean;
    /** 动画事件帧伤害回调 */
    onDamageCallback?: (() => void) | null;
    /** 动画播放完成回调 */
    onFinishedCallback?: (() => void) | null;
    /** 动画事件帧触发回调 */
    onTriggerCallback?: (() => void) | null;
}

@ccclass('EffectPlayAnim')
export class EffectPlayAnim extends BaseWindow {
    /** 缓存动画组件 */
    private _animation: Animation = null;

    /** 缓存 2D 粒子组件 */
    private _particleSystem2D: ParticleSystem2D = null;

    /** 按节点名称缓存动画组件 */
    private _animationComponentMap: Map<string, Animation> = new Map();

    /** 按节点名称缓存 2D 粒子组件 */
    private _particleSystem2DMap: Map<string, ParticleSystem2D> = new Map();

    /** 当前对象池键 */
    private _poolKey: string = '';

    /** 播放结束后是否自动回收 */
    private _autoRecycleOnFinished: boolean = true;

    /** 需要播放动画的节点名称 */
    private _animationNodeName: string = '';

    /** 需要播放粒子的节点名称 */
    private _particleNodeName: string = '';

    /** 延迟回收秒数 */
    private _recycleDelaySeconds: number = -1;

    /** 当前回收令牌 */
    private _recycleToken: number = 0;

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 延迟回收剩余时间 */
    private _recycleDelayRemaining: number = -1;

    /** 是否忽略游戏暂停 */
    private _ignoreGamePause: boolean = false;

    /** 动画事件帧伤害回调 */
    private _onDamageCallback: (() => void) | null = null;

    /** 动画播放完成回调 */
    private _onFinishedCallback: (() => void) | null = null;

    /** 动画事件帧触发回调 */
    private _onTriggerCallback: (() => void) | null = null;

    constructor() {
        super();
    }

    public initUI(data?: EffectPlayAnimInitData) {
        super.initUI(data);
        this.addListener();
        this.applyInitData(data);
    }

    private addListener() {
        this._animation = null;
        this._particleSystem2D = null;
        this._isPaused = !app.commonModel.gameStatus;
        app.notification.off(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.off(AppEventType.GAME_START, this.onGameStart, this);
        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
    }

    /** 应用初始化参数 */
    private applyInitData(data?: EffectPlayAnimInitData) {
        this._poolKey = '';
        this._autoRecycleOnFinished = true;
        this._recycleDelaySeconds = -1;
        this._recycleDelayRemaining = -1;
        this._animationNodeName = '';
        this._particleNodeName = '';
        this._ignoreGamePause = false;
        this._onDamageCallback = null;
        this._onFinishedCallback = null;
        this._onTriggerCallback = null;
        this._recycleToken += 1;
        if (data === undefined) {
            return;
        }
        if (data.poolKey !== undefined) {
            this._poolKey = String(data.poolKey).trim();
        }
        if (data.autoRecycleOnFinished !== undefined) {
            this._autoRecycleOnFinished = data.autoRecycleOnFinished === true;
        }
        if (data.recycleDelaySeconds !== undefined) {
            this._recycleDelaySeconds = Number(data.recycleDelaySeconds);
        }
        if (data.animationNodeName !== undefined) {
            this._animationNodeName = String(data.animationNodeName).trim();
        }
        if (data.particleNodeName !== undefined) {
            this._particleNodeName = String(data.particleNodeName).trim();
        }
        if (data.ignoreGamePause !== undefined) {
            this._ignoreGamePause = data.ignoreGamePause === true;
        }
        if (data.onDamageCallback !== undefined) {
            this._onDamageCallback = data.onDamageCallback;
        }
        if (data.onFinishedCallback !== undefined) {
            this._onFinishedCallback = data.onFinishedCallback;
        }
        if (data.onTriggerCallback !== undefined) {
            this._onTriggerCallback = data.onTriggerCallback;
        }
        this.resolveAnimationComponent();
        this.resolveParticleSystem2D();
        if (this._ignoreGamePause) {
            this._isPaused = false;
        }
    }

    /** 播放动画组件 */
    public playAnimation() {
        if (this._animation === null) {
            throw new Error(`[EffectPlayAnim] 当前节点缺少 Animation 组件: node=${this.node.name}, animationNodeName=${this._animationNodeName}`);
        }
        if (this._animation.defaultClip === null) {
            throw new Error(`[EffectPlayAnim] 当前节点缺少默认动画: node=${this._animation.node.name}`);
        }
        this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        if (this.shouldRecycleByDelay()) {
            this.startRecycleDelay();
        }
        else if (this._autoRecycleOnFinished) {
            this._animation.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        }
        this._animation.play();
        this.syncAnimationPauseState();
    }

    /** 播放 2D 粒子组件 */
    public playParticleSystem2D() {
        if (this._particleSystem2D === null) {
            throw new Error(`[EffectPlayAnim] 当前节点缺少 ParticleSystem2D 组件: node=${this.node.name}, particleNodeName=${this._particleNodeName}`);
        }
        if (this.shouldRecycleByDelay()) {
            this.startRecycleDelay();
        }
        else if (this._autoRecycleOnFinished) {
            this.startDefaultParticleRecycleDelay();
        }
        this._particleSystem2D.stopSystem();
        this._particleSystem2D.resetSystem();
    }

    /** 动画播放结束 */
    private onAnimationFinished() {
        this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        if (this._onFinishedCallback !== null) {
            this._onFinishedCallback();
        }
        this.recycleSelf();
    }

    /** 当前是否按延迟时间回收 */
    private shouldRecycleByDelay() {
        return this._recycleDelaySeconds >= 0;
    }

    /** 启动延迟回收倒计时 */
    private startRecycleDelay() {
        const recycleDelaySeconds = this._recycleDelaySeconds;
        if (recycleDelaySeconds < 0) {
            throw new Error(`[EffectPlayAnim] 延迟回收时间不能小于0: seconds=${recycleDelaySeconds}`);
        }
        this._recycleDelayRemaining = recycleDelaySeconds;
    }

    /** 启动 2D 粒子默认回收倒计时 */
    private startDefaultParticleRecycleDelay() {
        this._recycleDelayRemaining = DEFAULT_PARTICLE_RECYCLE_DELAY_SECONDS;
    }

    /** 回收或销毁当前特效节点 */
    public recycleSelf() {
        if (!this.node.isValid) {
            return;
        }
        this._recycleToken += 1;
        this._recycleDelayRemaining = -1;
        if (this._animation !== null) {
            this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        }

        if (this._poolKey) {
            app.objectPoolManager.recycle(this._poolKey, this.node);
            return;
        }

        this.node.destroy();
    }

    protected update(dt: number) {
        if (!this._ignoreGamePause && this._isPaused) {
            return;
        }
        if (dt <= 0) {
            return;
        }
        if (this._recycleDelayRemaining < 0) {
            return;
        }

        this._recycleDelayRemaining -= dt;
        if (this._recycleDelayRemaining > 0) {
            return;
        }
        this.recycleSelf();
    }

    /** 解析实际播放动画的组件 */
    private resolveAnimationComponent() {
        const cachedAnimation = this._animationComponentMap.get(this._animationNodeName);
        if (cachedAnimation !== undefined) {
            this._animation = cachedAnimation;
            return;
        }
        if (!this._animationNodeName) {
            this._animation = this.node.getComponent(Animation);
        } else {
            const animationNode = this.node.getChildByName(this._animationNodeName);
            if (animationNode === null) {
                throw new Error(`[EffectPlayAnim] 指定动画子节点不存在: node=${this.node.name}, animationNodeName=${this._animationNodeName}`);
            }
            this._animation = animationNode.getComponent(Animation);
        }
        if (this._animation !== null) {
            this._animationComponentMap.set(this._animationNodeName, this._animation);
        }
    }

    /** 解析实际播放粒子的组件 */
    private resolveParticleSystem2D() {
        const cachedParticleSystem2D = this._particleSystem2DMap.get(this._particleNodeName);
        if (cachedParticleSystem2D !== undefined) {
            this._particleSystem2D = cachedParticleSystem2D;
            return;
        }
        if (!this._particleNodeName) {
            this._particleSystem2D = this.node.getComponent(ParticleSystem2D);
        } else {
            const particleNode = this.node.getChildByName(this._particleNodeName);
            if (particleNode === null) {
                throw new Error(`[EffectPlayAnim] 指定粒子子节点不存在: node=${this.node.name}, particleNodeName=${this._particleNodeName}`);
            }
            this._particleSystem2D = particleNode.getComponent(ParticleSystem2D);
        }
        if (this._particleSystem2D !== null) {
            this._particleSystem2DMap.set(this._particleNodeName, this._particleSystem2D);
        }
    }

    /** 游戏暂停 */
    private onGamePause() {
        if (this._ignoreGamePause) {
            return;
        }
        this._isPaused = true;
        this.syncAnimationPauseState();
    }

    /** 游戏恢复 */
    private onGameStart() {
        if (this._ignoreGamePause) {
            return;
        }
        this._isPaused = false;
        this.syncAnimationPauseState();
    }

    /** 同步动画暂停状态 */
    private syncAnimationPauseState() {
        if (this._animation === null) {
            return;
        }
        if (this._isPaused) {
            this._animation.pause();
            return;
        }
        this._animation.resume();
    }

    protected onDestroy() {
        if (this._animation !== null) {
            this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        }
        app.notification.off(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.off(AppEventType.GAME_START, this.onGameStart, this);
        super.onDestroy();
    }

    onTriggerCallback() {
        if (this._onTriggerCallback === null) {
            return;
        }
        this._onTriggerCallback();
    }

    onDamage() {
        if (this._onDamageCallback === null) {
            return;
        }
        this._onDamageCallback();
    }
}
