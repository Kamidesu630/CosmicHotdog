import { _decorator, Animation, sp } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EnemyController } from './enemyController';
import { EnemyStats } from './enemyStats';
import { EnemyBrain } from './enemyBrain';


const { ccclass } = _decorator;

/**
 * EnemyAnimation - 怪物动画控制
 *
 * 用途
 * - 统一封装待机/跑动/攻击/死亡等动画调用；
 * - 提供一次性回调（非循环动画完成后触发）；。
 */
@ccclass('EnemyAnimation')
export class EnemyAnimation extends BaseWindow {
    /**spine组件实例*/
    private _spineComponent: sp.Skeleton = null;

    /**序列帧动画组件实例*/
    private _clipAnimation: Animation = null;

    /**是否使用动画组件驱动*/
    private _useClipAnimation: boolean = false;

    /**动画恢复时使用的时间缩放*/
    private _resumeTimeScale: number = 1;

    /**当前是否处于暂停状态*/
    private _isPaused: boolean = false;

    /**攻击判定延迟时间*/
    private _attackTriggerDelaySec: number = 0.5;

    /**是否存在待触发的攻击判定*/
    private _isAttackPending: boolean = false;

    /**攻击判定累计计时*/
    private _attackElapsedSec: number = 0;

    /**一次性动画完成后的回调动作名*/
    private _finishedAnimationName: string = '';

    /**一次性动画完成后的回调函数*/
    private _finishedCallback: () => void = null;

    // 定义动画片段的名称常量，方便管理和修改

    /**待机动画*/
    private ANIM_IDLE: string = 'idle';

    /**移动动画*/
    private ANIM_MOVE: string = 'run';

    /**攻击动画*/
    private ANIM_ATTACK: string = 'attack';
    
    /**死亡动画*/
    private ANIM_DEATH: string = 'die';

    /**数值脚本*/
    enemyStats: EnemyStats = null;

    /**决策脚本（用于获取当前攻击目标）*/
    enemyBrain: EnemyBrain = null;

    /**控制器脚本（用于分发实际攻击）*/
    enemyController: EnemyController = null;
    

    /**监听注册*/
    notificationBoolean:boolean = false;

    /**是否初始化*/
    isInit: boolean = false;

    constructor(){
        super();
    }


    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        this._useClipAnimation = this.readUseClipAnimation();
        if (this._useClipAnimation) {
            this._clipAnimation = this.node.getComponent(Animation);
            if (this._clipAnimation === null) {
                throw new Error(`[EnemyAnimation] 怪物缺少 Animation 组件: enemy=${this.enemyController.enemyData.name}`);
            }
            this._clipAnimation.off(Animation.EventType.FINISHED, this.onClipAnimationFinished, this);
            this._spineComponent = null;
        } else {
            this._spineComponent = this.node.getComponent(sp.Skeleton);
            if (this._spineComponent === null) {
                throw new Error(`[EnemyAnimation] 怪物缺少 sp.Skeleton 组件: enemy=${this.enemyController.enemyData.name}`);
            }
            this._spineComponent.setCompleteListener(null);
            this._clipAnimation = null;
        }
        this.unscheduleAllCallbacks();
        this._isAttackPending = false;
        this._attackElapsedSec = 0;
        this._isPaused = !app.commonModel.gameStatus;
        this._resumeTimeScale = 1;
        this._finishedAnimationName = '';
        this._finishedCallback = null;
        // this.breathScale();
        if(!this.notificationBoolean){
            app.notification.on(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
            app.notification.on(AppEventType.GAME_START, this.resumeAnimation, this);
            this.notificationBoolean = true;
            this.isInit = true;
        }
        this._syncAnimationTimeScale();
    }

    protected update(dt: number) {
        if (this._useClipAnimation) {
            return;
        }
        if (!this._isAttackPending || this._isPaused) {
            return;
        }

        this._attackElapsedSec += dt;
        if (this._attackElapsedSec < this._attackTriggerDelaySec) {
            return;
        }

        this._isAttackPending = false;
        this._attackElapsedSec = 0;
        this.onAttack();
    }

    /**
     * @description 播放待机动画
     */
    public playIdleAnimation() {
        this.playLoopAnimation(this.ANIM_IDLE);
    }

    /**
     * @description 播放跑动动画
     */
    public playRunAnimation() {
        this.playLoopAnimation(this.ANIM_MOVE);
    }

    /**
     * @description 播放死亡动画（不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playDeathAnimation(onFinished?: () => void) {
        this.playOnceAnimation(this.ANIM_DEATH, onFinished);
    }
    

    /**
     * @description 播放攻击动画（通常不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playAttackAnimation(onFinished?: () => void) {
        this.playOnceAnimation(this.ANIM_ATTACK, onFinished);
        if (this._useClipAnimation) {
            this._isAttackPending = false;
            this._attackElapsedSec = 0;
            return;
        }
        this._isAttackPending = true;
        this._attackElapsedSec = 0;
    }

    /**攻击命中帧回调*/
    public onAttack(){
        this.enemyController.executeAttack();
    }

    /**动画事件触发攻击判定*/
    public onAttackTrigger() {
        this.onAttack();
    }

    /**暂停动画*/
    public pauseAnimation() {
        this._isPaused = true;
        if (this._useClipAnimation) {
            this._clipAnimation.pause();
            return;
        }
        if (this._spineComponent.timeScale > 0) {
            this._resumeTimeScale = this._spineComponent.timeScale;
        }
        this._spineComponent.timeScale = 0;
    }

    /**播放动画*/
    public resumeAnimation() {
        this._isPaused = false;
        if (this._useClipAnimation) {
            this._clipAnimation.resume();
            return;
        }
        this._spineComponent.timeScale = this._resumeTimeScale;
    }

    /**同步当前暂停状态到 spine 播放速度*/
    private _syncAnimationTimeScale() {
        if (this._useClipAnimation) {
            if (this._isPaused) {
                this._clipAnimation.pause();
                return;
            }
            this._clipAnimation.resume();
            return;
        }
        if (this._isPaused) {
            this._spineComponent.timeScale = 0;
            return;
        }
        this._spineComponent.timeScale = this._resumeTimeScale;
    }

    /**播放循环动画*/
    private playLoopAnimation(animationName: string) {
        this.clearFinishedCallback();
        if (this._useClipAnimation) {
            this.playClipAnimation(animationName);
            return;
        }
        this._spineComponent.setAnimation(1, animationName, true);
        this._syncAnimationTimeScale();
    }

    /**播放一次性动画*/
    private playOnceAnimation(animationName: string, onFinished?: () => void) {
        this.clearFinishedCallback();
        this._finishedAnimationName = animationName;
        this._finishedCallback = onFinished || null;
        if (this._useClipAnimation) {
            this._clipAnimation.on(Animation.EventType.FINISHED, this.onClipAnimationFinished, this);
            this.playClipAnimation(animationName);
            return;
        }
        this._spineComponent.setAnimation(1, animationName, false);
        this._spineComponent.setCompleteListener(this.onSpineAnimationFinished.bind(this));
        this._syncAnimationTimeScale();
    }

    /**播放动画组件剪辑*/
    private playClipAnimation(animationName: string) {
        const animationState = this._clipAnimation.getState(animationName);
        if (animationState === null) {
            throw new Error(`[EnemyAnimation] 怪物缺少动画剪辑: enemy=${this.enemyController.enemyData.name}, clip=${animationName}`);
        }
        this._clipAnimation.play(animationName);
        this._syncAnimationTimeScale();
    }

    /**spine 动画播放完成回调*/
    private onSpineAnimationFinished(trackEntry: sp.spine.TrackEntry) {
        if (trackEntry.animation.name !== this._finishedAnimationName) {
            return;
        }
        const finishedCallback = this._finishedCallback;
        this.clearFinishedCallback();
        if (finishedCallback !== null) {
            finishedCallback();
        }
    }

    /**动画组件播放完成回调*/
    private onClipAnimationFinished() {
        const finishedCallback = this._finishedCallback;
        this.clearFinishedCallback();
        if (finishedCallback !== null) {
            finishedCallback();
        }
    }

    /**清理一次性动画回调*/
    private clearFinishedCallback() {
        this._finishedAnimationName = '';
        this._finishedCallback = null;
        if (this._useClipAnimation) {
            this._clipAnimation.off(Animation.EventType.FINISHED, this.onClipAnimationFinished, this);
            return;
        }
        this._spineComponent.setCompleteListener(null);
    }

    /**读取是否使用动画组件驱动*/
    private readUseClipAnimation() {
        return this.enemyController.enemyData.animation === true;
    }

}
