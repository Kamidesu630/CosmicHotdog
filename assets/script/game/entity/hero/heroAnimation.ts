import { _decorator, Node, sp } from 'cc';
import { HeroEventType } from './heroEvent';
import { HeroController } from './heroController';
import { HeroStats } from './heroStats';
import { HeroWeapon } from './heroWeapon';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
const { ccclass, property } = _decorator;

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

    /** 英雄武器脚本 */
    public heroWeaponScript: HeroWeapon = null;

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
        this._animationComponent.setEventListener((entry, event) => {
            if (typeof event === 'number') {
                return;
            }
            this.onAnimationEvent(event);
        });
        this._animationComponent.setCompleteListener((entry) => {
            this.onAnimationComplete(entry);
        });
        // app.notification.on(HeroEventType.HERO_SWITCH_WEAPON, this.playUpgradeEffect, this);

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

    /**播放跑步射击动画*/
    public playRunShootAnimation(){
        this._animationComponent.setAnimation(1, this.ANIM_RUN_ATTACK, false);
        this._resumeTimeScale = this._buildAttackAnimationTimeScale();
        this._syncAnimationTimeScale();
    }

    /** 监听 Spine 攻击事件，到开火帧后通知战斗层真正发弹 */
    private onAnimationEvent(event: sp.spine.Event) {
        const eventName = event.data.name;
        if (eventName === 'attack_on' || eventName === 'attack_run') {
            app.notification.emit(HeroEventType.HERO_SHOOT_START, eventName);
        }
    }

    /** 攻击动画播放完成后恢复到基础状态，等待下一轮冷却 */
    private onAnimationComplete(entry: sp.spine.TrackEntry) {
        if (entry.trackIndex !== 1) {
            return;
        }

        const animation = entry.animation;
        if (!animation) {
            return;
        }

        const animationName = animation.name;
        if (animationName !== this.ANIM_ATTACK) {
            if (animationName !== this.ANIM_RUN_ATTACK) {
                return;
            }
        }

        const heroController = app.combatData.heroData.node.getComponent(HeroController);

        heroController.unlockAttackAnimation();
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

    /** 按当前攻击间隔构建攻击动画倍率 */
    private _buildAttackAnimationTimeScale() {
        const baseAttackAnim = this.heroStatsScript.baseAttackAnim;
        if (baseAttackAnim <= 0) {
            throw new Error('[HeroAnimation] 基础攻击动画时长必须大于0');
        }

        const currentAttackInterval = this.heroWeaponScript.getCurrentWeaponAttackInterval();
        if (currentAttackInterval <= 0) {
            throw new Error('[HeroAnimation] 当前武器攻击间隔必须大于0');
        }

        if (currentAttackInterval >= baseAttackAnim) {
            return 1;
        }

        return baseAttackAnim / currentAttackInterval;
    }


}





