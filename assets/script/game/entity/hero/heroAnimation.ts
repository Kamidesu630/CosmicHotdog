import { _decorator, Node, sp } from 'cc';
import { HeroEventType } from './heroEvent';
import { HeroController } from './heroController';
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
     * - 驱动骨骼动画播放（待机/跑动/攻击/翻滚/跑射）；
     * - 监听数值与装备相关事件，播放升级/更换装备特效；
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

    /**特效挂载点*/
    effectPos: Node = null;

    /** 记录当前是否在移动状态 */
    private _isMoving: boolean = false;

    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }
    public addListener(){
        this._animationComponent = this.node.getComponent(sp.Skeleton)!;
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
    }

    /** 播放待机动画 */
    public playIdleAnimation() {
        this._isMoving = false;
        this._animationComponent.setAnimation(1, this.ANIM_IDLE, true);
    }

    /** 播放跑动动画 */
    public playRunAnimation() {
        this._isMoving = true;
        this._animationComponent.setAnimation(1, this.ANIM_RUN, true);
    }

    /** 播放站立攻击动画 */
    public playAttackAnimation() {
        this._isMoving = false;
        this._animationComponent.setAnimation(1, this.ANIM_ATTACK, false);
    }

    /**播放跑步射击动画*/
    public playRunShootAnimation(){
        this._isMoving = true;
        this._animationComponent.setAnimation(1, this.ANIM_RUN_ATTACK, false);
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
        if (animationName !== this.ANIM_ATTACK && animationName !== this.ANIM_RUN_ATTACK) {
            return;
        }

        const heroController = app.combatData.heroData.node.getComponent(HeroController);

        heroController.unlockAttackAnimation();
    }



    /**脚步声播放*/
    public playAudio_1(){
        // app.audioMgr.playRunClip();
    }

    /**暂停动画*/
    public pauseAnimation() {
        // this.anim.paused();
    }

    /**播放动画*/
    public resumeAnimation() {
        // this.anim.resume();
    }

    /** 播放升级特效 */
    public playUpgradeEffect() {
        // setTimeout(async () => {
        //     app.audioMgr.playLevelUpClip();
        //     await app.effectManager.playEffect("VFX_Prop_upgrade", this.effectPos,null);
        // }, 250);
    }

}





