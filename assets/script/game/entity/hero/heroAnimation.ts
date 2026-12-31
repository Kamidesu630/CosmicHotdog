import { _decorator, Animation, AnimationState, Node, sp } from 'cc';
import { HeroController } from './heroController';
import { HeroStats } from './heroStats';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { GameOverReason } from '../../../model/combatData';
import { EffectPlayAnim } from '../../common/effectPlayAnim';
const { ccclass } = _decorator;

@ccclass('HeroAnimation')
export class HeroAnimation extends BaseWindow {
    /**
     * HeroAnimation - 英雄动画控制
     *
     * 用途
     * - 驱动序列帧或骨骼动画播放（待机/跑动/攻击/跑射）；
     * - 支持暂停/恢复。
     */

    // ==================== 动画名称配置 ====================
    /**待机动画*/
    private ANIM_IDLE: string = 'idle';

    /**跑动动画*/
    private ANIM_RUN: string = 'run';

    /**攻击动画*/
    private ANIM_ATTACK: string = 'attack';

    /**跑步攻击动画*/
    private ANIM_RUN_ATTACK: string = 'attack_run';

    /**死亡动画*/
    private ANIM_DEAD: string = 'die';

    // ==================== 组件与状态 ====================
    /** spine动画组件 */
    private _animationComponent: sp.Skeleton;

    /** 动画剪辑组件 */
    private _clipAnimation: Animation = null;

    /** 是否启用动画剪辑驱动 */
    private _useClipAnimation: boolean = false;

    /** 一次性动画完成后的回调动作名 */
    private _finishedAnimationName: string = '';

    /** 是否已注册动画完成监听 */
    private _hasBindFinishedListener: boolean = false;

    /** 英雄数值脚本 */
    public heroStatsScript: HeroStats = null;

    /** 动画恢复时使用的时间缩放 */
    private _resumeTimeScale: number = 1;

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 当前是否正在播放死亡动画 */
    private _isPlayingDeadAnimation: boolean = false;

    /**特效挂载点*/
    effectPos: Node = null;

    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }
    public addListener(){
        // 远端角色表可能晚于预制体更新，按 heroAnim 实际挂载的组件选择驱动。
        this._clipAnimation = this.node.getComponent(Animation);
        this._useClipAnimation = this._clipAnimation !== null;
        if (this._useClipAnimation) {
            this._clipAnimation.off(Animation.EventType.FINISHED, this.onClipAnimationFinished, this);
            this._animationComponent = null;
        } else {
            this._animationComponent = this.node.getComponent(sp.Skeleton);

            this._animationComponent.setCompleteListener(null);
        }
        this._isPaused = !app.commonModel.gameStatus;
        this._isPlayingDeadAnimation = false;
        this._resumeTimeScale = 1;
        this._finishedAnimationName = '';
        this._hasBindFinishedListener = false;
        app.notification.on(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
        app.notification.on(AppEventType.GAME_START, this.resumeAnimation, this);
        this._syncAnimationTimeScale();
    }

    /** 播放待机动画 */
    public playIdleAnimation() {
        this.playLoopAnimation(this.ANIM_IDLE, 1);
    }

    /** 播放跑动动画 */
    public playRunAnimation() {
        this.playLoopAnimation(this.ANIM_RUN, this._buildMoveAnimationTimeScale());
    }

    /** 播放站立攻击动画 */
    public playAttackAnimation() {
        this.playOnceAnimation(this.ANIM_ATTACK, this._buildAttackAnimationTimeScale());
    }

    /** 播放跑步攻击动画 */
    public playRunShootAnimation(){
        this.playOnceAnimation(this.ANIM_RUN_ATTACK, this._buildAttackAnimationTimeScale());
    }

    /** 播放死亡动画 */
    public playDeadAnimation() {
        this._isPlayingDeadAnimation = true;
        this.playOnceAnimation(this.ANIM_DEAD, 1);
    }

    /**暂停动画*/
    public pauseAnimation() {
        if (this._isPlayingDeadAnimation) {
            return;
        }
        this._isPaused = true;
        if (this._useClipAnimation) {
            this._clipAnimation.pause();
            return;
        }
        if (this._animationComponent.timeScale > 0) {
            this._resumeTimeScale = this._animationComponent.timeScale;
        }
        this._animationComponent.timeScale = 0;
    }

    /**播放动画*/
    public resumeAnimation() {
        this._isPaused = false;
        if (this._useClipAnimation) {
            this._clipAnimation.resume();
            return;
        }
        this._animationComponent.timeScale = this._resumeTimeScale;
    }

    /** 同步跑动动画速度 */
    public syncMoveAnimationSpeed() {
        if (this._useClipAnimation) {
            this._clipAnimation.getState(this.ANIM_RUN).speed = this._buildMoveAnimationTimeScale();
            return;
        }
        const entry = this._animationComponent.getCurrent(1);
        if (!entry) {
            return;
        }

        const animation = entry.animation;
        if (!animation) {
            return;
        }

        if (animation.name !== this.ANIM_RUN) {
            return;
        }

        this._resumeTimeScale = this._buildMoveAnimationTimeScale();
        this._syncAnimationTimeScale();
    }

    /** 同步当前暂停状态到动画播放速度 */
    private _syncAnimationTimeScale() {
        /** 已经选牌暂停时也要让死亡动画完成，保留原暂停标志供复活后的动作使用。 */
        const paused = this._isPaused && !this._isPlayingDeadAnimation;
        if (this._useClipAnimation) {
            if (paused) {
                this._clipAnimation.pause();
                return;
            }
            this._clipAnimation.resume();
            return;
        }
        if (paused) {
            this._animationComponent.timeScale = 0;
            return;
        }
        this._animationComponent.timeScale = this._resumeTimeScale;
    }

    /** 按当前移动速度构建跑动动画倍率 */
    private _buildMoveAnimationTimeScale() {
        const baseSpeed = this.heroStatsScript.baseSpeed;

        return this.heroStatsScript.speed / baseSpeed;
    }

    /** 按基础攻击动画时长构建攻击动画倍率 */
    private _buildAttackAnimationTimeScale() {
        const baseAttackAnim = this.heroStatsScript.baseAttackAnim;

        return 1 / baseAttackAnim;
    }

    /** 播放循环动画 */
    private playLoopAnimation(animationName: string, timeScale: number) {
        this.clearFinishedAnimationName();
        if (this._useClipAnimation) {
            this.playClipAnimation(animationName);
            this._syncAnimationTimeScale();
            return;
        }
        this._resumeTimeScale = timeScale;
        this._animationComponent.setAnimation(1, animationName, true);
        this._syncAnimationTimeScale();
    }

    /** 播放一次性动画 */
    private playOnceAnimation(animationName: string, timeScale: number) {
        this._finishedAnimationName = animationName;
        if (this._useClipAnimation) {
            if (!this._hasBindFinishedListener) {
                this._clipAnimation.on(Animation.EventType.FINISHED, this.onClipAnimationFinished, this);
                this._hasBindFinishedListener = true;
            }
            this.playClipAnimation(animationName);
            this._syncAnimationTimeScale();
            return;
        }
        this._resumeTimeScale = timeScale;
        this._animationComponent.setAnimation(1, animationName, false);
        this._animationComponent.setCompleteListener(this.onSpineAnimationFinished.bind(this));
        this._syncAnimationTimeScale();
    }

    /** 播放动画剪辑 */
    private playClipAnimation(animationName: string) {
        const animationState = this._clipAnimation.getState(animationName);
        if (animationState === null) {
            throw new Error(`[HeroAnimation] heroAnim 节点缺少动画剪辑: clip=${animationName}`);
        }
        this._clipAnimation.play(animationName);
    }

    /** spine 动画完成回调 */
    private onSpineAnimationFinished(entry: sp.spine.TrackEntry) {
        if (entry.trackIndex !== 1) {
            return;
        }

        const animation = entry.animation;
        if (!animation) {
            return;
        }
        if (animation.name !== this._finishedAnimationName) {
            return;
        }
        const finishedAnimationName = this._finishedAnimationName;
        this.clearFinishedAnimationName();
        if (finishedAnimationName === this.ANIM_DEAD) {
            this.onDeadAnimationFinished();
            return;
        }
        this.unlockHeroAttackAnimation();
    }

    /** 动画剪辑完成回调 */
    private onClipAnimationFinished(type: Animation.EventType, state: AnimationState) {
        if (state.name !== this._finishedAnimationName) {
            return;
        }
        const finishedAnimationName = this._finishedAnimationName;
        this.clearFinishedAnimationName();
        if (finishedAnimationName === this.ANIM_DEAD) {
            this.onDeadAnimationFinished();
            return;
        }
        this.unlockHeroAttackAnimation();
    }

    /** 清理一次性动画名 */
    private clearFinishedAnimationName() {
        this._finishedAnimationName = '';
        if (!this._useClipAnimation) {
            this._animationComponent.setCompleteListener(null);
        }
    }

    /** 解除英雄攻击动画锁 */
    private unlockHeroAttackAnimation() {
        const heroController = app.combatData.heroData.node.getComponent(HeroController);
        heroController.unlockAttackAnimation();
    }

    /** 死亡动画播放完毕后触发失败结算事件 */
    private onDeadAnimationFinished() {
        this._isPlayingDeadAnimation = false;
        if (app.combatData.gameOverReason !== GameOverReason.HERO_DEAD) {
            app.notification.emit(AppEventType.GAME_OVER_EVENT);
            return;
        }
        this.playOverDeadEffectAndEmitGameOver();
    }

    /** 播放死亡收尾特效并在结束后触发失败结算事件 */
    private async playOverDeadEffectAndEmitGameOver() {
        /** HUD 特效挂点 */
        const hudEffectParent = app.combatData.commonBattleHUD.getHudEffectParent;
        /** 死亡收尾特效节点 */
        const effectNode = await app.objectPoolManager.spawnAndInit(
            'overDead',
            {
                poolKey: 'overDead',
                autoRecycleOnFinished: true,
                ignoreGamePause: true,
                onTriggerCallback: this.emitGameOverEvent.bind(this),
            },
            hudEffectParent,
        );
        effectNode.active = true;
        effectNode.setPosition(0, 0, 0);
        effectNode.setScale(1, 1, 1);
        app.audioMgr.playDefeatClip2();

        /** 特效播放脚本 */
        const effectPlayAnim = app.objectPoolManager.getCachedScript<EffectPlayAnim>(effectNode);
        effectPlayAnim.playAnimation();
    }

    /** 触发失败结算事件 */
    private emitGameOverEvent() {
        app.notification.emit(AppEventType.GAME_OVER_EVENT);
    }

}
