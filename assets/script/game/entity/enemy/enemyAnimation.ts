import { _decorator, Component, Animation, AnimationClip, SkeletalAnimation, Vec3, tween, sp } from 'cc'; // 修改此处：用 AnimationClip 替代 WrapMode
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HeroEventType } from '../hero/heroEvent';
import { EnemyStats } from './enemyStats';
import { EnemyController } from './enemyController';
import { EnemyBrain } from './enemyBrain';


const { ccclass, property } = _decorator;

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
    private _animationComponent: sp.Skeleton = null;

    // 定义动画片段的名称常量，方便管理和修改

    /**待机动画*/
    private ANIM_IDLE: string = 'idle';

    /**移动动画*/
    private ANIM_MOVE: string = 'run2';

    /**攻击动画*/
    private ANIM_ATTACK: string = 'attack2';
    
    /**死亡动画*/
    private ANIM_DEATH: string = 'die';

    /**数值脚本*/
    enemyStats: EnemyStats = null;

    /**决策脚本（用于获取当前攻击目标）*/
    enemyBrain: EnemyBrain = null;
    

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
    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        // 获取动画组件
        this._animationComponent = this.node.getComponent(sp.Skeleton);

        this.playIdleAnimation();
        // this.breathScale();
        if(!this.notificationBoolean){
            app.notification.on(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
            app.notification.on(AppEventType.GAME_START, this.resumeAnimation, this);
            this.notificationBoolean = true;
            this.isInit = true;
        }
    }

    /**
     * @description 播放待机动画
     */
    public playIdleAnimation() {
        this._animationComponent.setAnimation(1,this.ANIM_IDLE,true);
    }

    /**
     * @description 播放跑动动画
     */
    public playRunAnimation() {
        this._animationComponent.setAnimation(1,this.ANIM_MOVE,true);
    }

    /**
     * @description 播放死亡动画（不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playDeathAnimation(onFinished?: () => void) {
        this._animationComponent.setAnimation(1, this.ANIM_DEATH, false);

        // 监听完成事件
        this._animationComponent.setCompleteListener((trackEntry: any) => {
            if (trackEntry.animation?.name === this.ANIM_DEATH) {
                onFinished?.();
                this._animationComponent.setCompleteListener(null); // 移除监听
            }
        });
    }
    

    /**
     * @description 播放攻击动画（通常不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playAttackAnimation(onFinished?: () => void) {
        this._animationComponent.setAnimation(1, this.ANIM_ATTACK, false);
        this.scheduleOnce(() => {
            this.onAttack();;
        }, 0.5);

        // 监听完成事件
        this._animationComponent.setCompleteListener((trackEntry: any) => {
            if (trackEntry.animation?.name === this.ANIM_ATTACK) {
                onFinished?.();
                this._animationComponent.setCompleteListener(null); // 移除监听
            }
        });
    }

    /**近战用攻击判定*/
    public onAttack(){
        // 获取当前攻击目标
        const attackTarget = this.enemyBrain.attackTarget;

        if (!attackTarget) {
            // 没有目标，使用默认的玩家攻击逻辑
            const heroPos = app.combatData.heroData.node.getWorldPosition();
            const monsterPos = this.node.getWorldPosition();
            const range = this.enemyStats.attackRange;
            const distanceVec = new Vec3();
            Vec3.subtract(distanceVec, heroPos, monsterPos);
            const dist2 = distanceVec.length();

            if (dist2 < range) {
                app.notification.emit(HeroEventType.HERO_TAKES_DAMAGE,this.enemyStats.attack);
                // app.audioMgr.playHitClip(this.node);
            }
            return;
        }

        // === 攻击玩家 ===
        const heroPos = app.combatData.heroData.node.getWorldPosition();
        const monsterPos = this.node.getWorldPosition();
        const range = this.enemyStats.attackRange;
        const distanceVec = new Vec3();
        Vec3.subtract(distanceVec, heroPos, monsterPos);
        const dist2 = distanceVec.length();

        if (dist2 < range) {
            app.notification.emit(HeroEventType.HERO_TAKES_DAMAGE,this.enemyStats.attack);
            // app.audioMgr.playHitClip(this.node);
        }
    }

    /**暂停动画*/
    public pauseAnimation() {
    }

    /**播放动画*/
    public resumeAnimation() {
    }
}