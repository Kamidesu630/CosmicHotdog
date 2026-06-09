import { _decorator, Vec3, sp } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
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
    private _animationComponent: sp.Skeleton = null;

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
        // 获取动画组件
        this._animationComponent = this.node.getComponent(sp.Skeleton);
        this.unscheduleAllCallbacks();
        this._animationComponent.setCompleteListener(null);
        this._isAttackPending = false;
        this._attackElapsedSec = 0;
        this._isPaused = !app.commonModel.gameStatus;
        this._resumeTimeScale = 1;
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
        this._animationComponent.setAnimation(1,this.ANIM_IDLE,true);
        this._syncAnimationTimeScale();
    }

    /**
     * @description 播放跑动动画
     */
    public playRunAnimation() {
        this._animationComponent.setAnimation(1,this.ANIM_MOVE,true);
        this._syncAnimationTimeScale();
    }

    /**
     * @description 播放死亡动画（不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playDeathAnimation(onFinished?: () => void) {
        this._animationComponent.setAnimation(1, this.ANIM_DEATH, false);
        this._syncAnimationTimeScale();

        // 监听完成事件
        this._animationComponent.setCompleteListener((trackEntry: any) => {
            if (!trackEntry.animation) {
                return;
            }
            if (trackEntry.animation.name === this.ANIM_DEATH) {
                if (onFinished) {
                    onFinished();
                }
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
        this._syncAnimationTimeScale();
        this._isAttackPending = true;
        this._attackElapsedSec = 0;

        // 监听完成事件
        this._animationComponent.setCompleteListener((trackEntry: any) => {
            if (!trackEntry.animation) {
                return;
            }
            if (trackEntry.animation.name === this.ANIM_ATTACK) {
                if (onFinished) {
                    onFinished();
                }
                this._animationComponent.setCompleteListener(null); // 移除监听
            }
        });
    }

    /**近战用攻击判定*/
    public onAttack(){
        // 获取当前攻击目标
        const attackTarget = this.enemyBrain.attackTarget;
        const attackPos = this.enemyBrain.attackTargetPosition;
        const monsterPos = this.node.getWorldPosition();
        const range = this.enemyStats.attackRange;
        const distanceVec = new Vec3();
        Vec3.subtract(distanceVec, attackPos, monsterPos);
        const dist2 = distanceVec.length();

        if (dist2 < range) {
            const targetStats = app.combatData.unitRegistrySystem.getUnitByNode(attackTarget);
            targetStats.stats.takeDamage(this.enemyStats.attack);
        }
        return;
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

    /**同步当前暂停状态到 spine 播放速度*/
    private _syncAnimationTimeScale() {
        if (this._isPaused) {
            this._animationComponent.timeScale = 0;
            return;
        }
        this._animationComponent.timeScale = this._resumeTimeScale;
    }
}
