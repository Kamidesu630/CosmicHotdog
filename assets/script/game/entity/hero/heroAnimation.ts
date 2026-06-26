import { _decorator, Node, sp } from 'cc';
import { HeroController } from './heroController';
import { HeroStats } from './heroStats';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
const { ccclass } = _decorator;

@ccclass('HeroAnimation')
export class HeroAnimation extends BaseWindow {
    /**
     * HeroAnimation - 英雄动画控制
     *
     * 用途
     * - 驱动骨骼动画播放（待机/跑动/攻击/跑射）；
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

    // ==================== 组件与状态 ====================
    /** spine动画组件 */
    private _animationComponent: sp.Skeleton;

    /** 英雄数值脚本 */
    public heroStatsScript: HeroStats = null;

    /** 动画恢复时使用的时间缩放 */
    private _resumeTimeScale: number = 1;

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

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
        this._animationComponent = this.node.getComponent(sp.Skeleton)!;
        this._isPaused = !app.commonModel.gameStatus;
        this._resumeTimeScale = 1;
        this._animationComponent.setCompleteListener((entry) => {
            this.onAnimationComplete(entry);
        });
        app.notification.on(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
        app.notification.on(AppEventType.GAME_START, this.resumeAnimation, this);
        this._syncAnimationTimeScale();
    }

    /** 播放待机动画 */
    public playIdleAnimation() {
        this._animationComponent.setAnimation(1, this.ANIM_IDLE, true);
        this._resumeTimeScale = 1;
        this._syncAnimationTimeScale();
    }

    /** 播放跑动动画 */
    public playRunAnimation() {
        this._animationComponent.setAnimation(1, this.ANIM_RUN, true);
        this._resumeTimeScale = this._buildMoveAnimationTimeScale();
        this._syncAnimationTimeScale();
    }

    /** 播放站立攻击动画 */
    public playAttackAnimation() {
        this._animationComponent.setAnimation(1, this.ANIM_ATTACK, false);
        this._resumeTimeScale = this._buildAttackAnimationTimeScale();
        this._syncAnimationTimeScale();
    }

    /** 播放跑步攻击动画 */
    public playRunShootAnimation(){
        this._animationComponent.setAnimation(1, this.ANIM_RUN_ATTACK, false);
        this._resumeTimeScale = this._buildAttackAnimationTimeScale();
        this._syncAnimationTimeScale();
    }

    /**暂停动画*/
    public pauseAnimation() {
        this._isPaused = true;
        if (this._animationComponent.timeScale > 0) {
            this._resumeTimeScale = this._animationComponent.timeScale;
        }
        this._animationComponent.timeScale = 0;
    }

    /**播放动画*/
    public resumeAnimation() {
        this._isPaused = false;
        this._animationComponent.timeScale = this._resumeTimeScale;
    }

    /** 同步跑动动画速度 */
    public syncMoveAnimationSpeed() {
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

    /** 攻击动画播放完成后解除攻击锁 */
    private onAnimationComplete(entry: sp.spine.TrackEntry) {
        if (entry.trackIndex !== 1) {
            return;
        }

        const animation = entry.animation;
        if (!animation) {
            return;
        }

        const animationName = animation.name;
        if (animationName !== this.ANIM_ATTACK && animationName !== this.ANIM_RUN_ATTACK) {
            return;
        }

        const heroController = app.combatData.heroData.node.getComponent(HeroController);
        heroController.unlockAttackAnimation();
    }

    /** 同步当前暂停状态到 spine 播放速度 */
    private _syncAnimationTimeScale() {
        if (this._isPaused) {
            this._animationComponent.timeScale = 0;
            return;
        }
        this._animationComponent.timeScale = this._resumeTimeScale;
    }

    /** 按当前移动速度构建跑动动画倍率 */
    private _buildMoveAnimationTimeScale() {
        const baseSpeed = this.heroStatsScript.baseSpeed;
        if (baseSpeed <= 0) {
            throw new Error('[HeroAnimation] 基础移动速度必须大于0');
        }

        return this.heroStatsScript.speed / baseSpeed;
    }

    /** 按基础攻击动画时长构建攻击动画倍率 */
    private _buildAttackAnimationTimeScale() {
        const baseAttackAnim = this.heroStatsScript.baseAttackAnim;
        if (baseAttackAnim <= 0) {
            throw new Error('[HeroAnimation] 基础攻击动画时长必须大于0');
        }

        return 1 / baseAttackAnim;
    }

}

