import { _decorator, Animation, AnimationClip, Color, sp, Sprite } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import type { UnitController } from './unitController';
import type { UnitStats } from './unitStats';
import { UnitBrainBase } from './unitBrainBase';


const { ccclass } = _decorator;

/**
 * UnitAnimation - 通用单位动画控制
 *
 * 用途
 * - 统一封装待机/跑动/攻击/死亡等动画调用；
 * - 提供一次性回调（非循环动画完成后触发）；。
 */
@ccclass('UnitAnimation')
export class UnitAnimation extends BaseWindow {
    /**spine组件实例*/
    private _spineComponent: sp.Skeleton = null;

    /**序列帧动画组件实例*/
    private _clipAnimation: Animation = null;

    /**序列帧单位精灵组件实例*/
    private _spriteComponent: Sprite = null;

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
    /** 仅普通攻击动画允许剪辑事件触发普攻，技能复用动作时关闭 */
    private _isNormalAttackAnimation = false;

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
    private ANIM_MOVE: string = 'move';

    /**攻击动画*/
    private ANIM_ATTACK: string = 'attack';
    
    /**死亡动画*/
    private ANIM_DEATH: string = 'dead';

    /**数值脚本*/
    unitStats: UnitStats = null;

    /**决策脚本（用于获取当前攻击目标）*/
    unitBrain: UnitBrainBase = null;

    /**控制器脚本（用于分发实际攻击）*/
    unitController: UnitController = null;

    /**死亡淡出动画组件*/
    private _deathAnimation: Animation = null;

    /**死亡淡出动画资源加载任务*/
    private _deathAnimationLoadTask: Promise<void> = null;
    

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
            if (this._clipAnimation === null) {
                this._clipAnimation = this.node.getComponent(Animation);
            }
            this._clipAnimation.off(Animation.EventType.FINISHED, this.onClipAnimationFinished, this);
            if (this._spriteComponent === null) {
                this._spriteComponent = this.node.getComponent(Sprite);
            }
            this._spriteComponent.color = new Color(255, 255, 255, 255);
        } else {
            if (this._spineComponent === null) {
                this._spineComponent = this.node.getComponent(sp.Skeleton);
            }
            this._spineComponent.setCompleteListener(null);
            this._spineComponent.color = new Color(255, 255, 255, 255);
        }
        this.ensureDeathOutAnimation();
        this.unscheduleAllCallbacks();
        this._isAttackPending = false;
        this._attackElapsedSec = 0;
        this._isPaused = !app.commonModel.gameStatus;
        this._isNormalAttackAnimation = false;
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
        /** Spine 待命时停用脚本逐帧回调，序列帧动画保留动画事件组件 */
        this.enabled = this._useClipAnimation;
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
        this.enabled = false;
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

    /** 播放死亡淡出动画 */
    public async playDeathOutAnimation(onFinished: () => void) {
        if (this._deathAnimationLoadTask !== null) {
            await this._deathAnimationLoadTask;
        }
        if (this._deathAnimation.defaultClip === null) {
            throw new Error(`[UnitAnimation] 死亡淡出动画缺少默认剪辑: unit=${this.unitController.unitData.name}`);
        }
        this._deathAnimation.once(Animation.EventType.FINISHED, onFinished);
        this._deathAnimation.play();
    }
    

    /**
     * @description 播放攻击动画（通常不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playAttackAnimation(onFinished?: () => void) {
        this.playOnceAnimation(this.ANIM_ATTACK, onFinished);
        this._isNormalAttackAnimation = true;
        if (this._useClipAnimation) {
            this._isAttackPending = false;
            this._attackElapsedSec = 0;
            return;
        }
        this._isAttackPending = true;
        this._attackElapsedSec = 0;
        this.enabled = true;
    }

    /** 取消普通攻击动画及其待触发的命中判定 */
    public cancelAttackAnimation() {
        this._isNormalAttackAnimation = false;
        this._isAttackPending = false;
        this._attackElapsedSec = 0;
        this.enabled = this._useClipAnimation;
        this.clearFinishedCallback();
    }

    /**
     * 按动画名播放循环动画
     * - 用于 Boss 等特殊单位由外部显式驱动动画
     */
    public playCustomLoopAnimation(animationName: string) {
        this.playLoopAnimation(this.readAnimationName(animationName));
    }

    /**
     * 按动画名播放一次性动画
     * - 用于 Boss 等特殊单位由外部显式驱动动画
     */
    public playCustomOnceAnimation(animationName: string, onFinished?: () => void) {
        this.playOnceAnimation(this.readAnimationName(animationName), onFinished);
    }

    /** 判断当前单位是否包含指定动画 */
    public hasAnimation(animationName: string) {
        const safeAnimationName = this.readAnimationName(animationName);
        if (this._useClipAnimation) {
            return this._clipAnimation.getState(safeAnimationName) !== null;
        }
        return this._spineComponent.findAnimation(safeAnimationName) !== null;
    }

    /**攻击命中帧回调*/
    public onAttack(){
        if (!this._isNormalAttackAnimation || this._isPaused) return;
        this.unitController.executeAttack();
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
        this.cancelAttackAnimation();
        if (this._useClipAnimation) {
            this.playClipAnimation(animationName);
            return;
        }
        this._spineComponent.setAnimation(0, animationName, true);
        this._syncAnimationTimeScale();
    }

    /**播放一次性动画*/
    private playOnceAnimation(animationName: string, onFinished?: () => void) {
        this.cancelAttackAnimation();
        this._finishedAnimationName = animationName;
        this._finishedCallback = onFinished || null;
        if (this._useClipAnimation) {
            this._clipAnimation.on(Animation.EventType.FINISHED, this.onClipAnimationFinished, this);
            this.playClipAnimation(animationName);
            return;
        }
        this._spineComponent.setAnimation(0, animationName, false);
        this._spineComponent.setCompleteListener(this.onSpineAnimationFinished.bind(this));
        this._syncAnimationTimeScale();
    }

    /**播放动画组件剪辑*/
    private playClipAnimation(animationName: string) {
        const animationState = this._clipAnimation.getState(animationName);
        if (animationState === null) {
            throw new Error(`[UnitAnimation] 单位缺少动画剪辑: unit=${this.unitController.unitData.name}, clip=${animationName}`);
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
        return this.unitController.unitData.animation === true;
    }

    /** 确保死亡淡出动画组件已初始化 */
    private ensureDeathOutAnimation() {
        if (this._deathAnimation !== null) {
            return;
        }
        if (this._useClipAnimation) {
            this._deathAnimation = this.node.parent.addComponent(Animation);
            this._deathAnimationLoadTask = this.loadClipDeathOutAnimation();
            return;
        }
        this._deathAnimation = this.node.getComponent(Animation);
        if (this._deathAnimation === null) {
            this._deathAnimation = this.node.addComponent(Animation);
            this._deathAnimationLoadTask = this.loadDeathOutAnimation();
        }
    }

    /** 为动态创建的死亡动画组件挂载通用淡出动画 */
    private async loadDeathOutAnimation() {
        const deathOutAnimation = await app.loadResMgr.loadAsset<AnimationClip>(
            'commonEnemy/anim/enemyOutAnimation',
            AnimationClip,
            'battleCommon',
        );
        this._deathAnimation.defaultClip = deathOutAnimation;
    }

    /** 为序列帧单位动态创建的死亡动画组件挂载淡出动画 */
    private async loadClipDeathOutAnimation() {
        const deathOutAnimation = await app.loadResMgr.loadAsset<AnimationClip>(
            'commonEnemy/anim/enemyOutAnimation_2',
            AnimationClip,
            'battleCommon',
        );
        this._deathAnimation.defaultClip = deathOutAnimation;
    }

    /** 读取并校验动画名 */
    private readAnimationName(animationName: string) {
        const safeAnimationName = String(animationName).trim();
        if (safeAnimationName.length <= 0) {
            throw new Error(`[UnitAnimation] 动画名不能为空: unit=${this.unitController.unitData.name}`);
        }
        return safeAnimationName;
    }

}
