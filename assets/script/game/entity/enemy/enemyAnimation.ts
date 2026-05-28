import { _decorator, Component, Animation, AnimationClip, SkeletalAnimation, Vec3, tween } from 'cc'; // 修改此处：用 AnimationClip 替代 WrapMode
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HeroEventType } from '../hero/heroEvent';
import { MonsterStats } from './enemyStats';
import { MobWeapon } from './enemyWeapon';

const { ccclass, property } = _decorator;

/**
 * EnemyAnimation - 怪物动画控制
 *
 * 用途
 * - 统一封装待机/跑动/攻击/死亡等动画调用；
 * - 提供一次性回调（非循环动画完成后触发）；
 * - 兼容粒子/呼吸缩放等附加表现。
 */
@ccclass('EnemyAnimation')
export class EnemyAnimation extends BaseWindow {
    /**攻击范围*/
    attackSight: number = 0;

    /**Cocos内置的Animation组件实例*/
    private _animationComponent: SkeletalAnimation = null;

    // 定义动画片段的名称常量，方便管理和修改

    //站立动画
    private ANIM_IDLE: string = 'Idle';

    /**站立射击动画*/
    private ANIM_IDLESHOOT: string = 'IdleShoot';

    /**移动动画*/
    private ANIM_RUN: string = 'Run';

    /**移动射击动画*/
    private ANIM_WALKSHOOT: string = 'WalkShoot';

    /**攻击动画*/
    private ANIM_ATTACK: string = 'attack';

    
    /**死亡动画*/
    private ANIM_DEATH: string = 'Idle';

    /**数值脚本*/
    StatsScript: MonsterStats = null;

    /**武器脚本*/
    WeaponScript: MobWeapon = null;

    /**控制器脚本（用于获取当前攻击目标）*/
    ControllerScript: any = null;
    

    /**监听注册*/
    notificationBoolean:boolean = false;

    /**是否初始化*/
    isInit: boolean = false;

    /**播放重试计数*/
    private _playRetryMap: Map<string, number> = new Map();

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
        // 先获取动画组件（含子节点兜底）
        this._animationComponent = this.node.getComponent(SkeletalAnimation);

        this.initScale = new Vec3(this.node.scale.x,this.node.scale.y,this.node.scale.z);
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
        this.playAnimation(this.ANIM_IDLE, true);
        // if(this.tweenAnim){
        //     this.tweenAnim.start();
        // }
    }

    /**
     * @description 播放跑动动画
     */
    public playRunAnimation() {
        this.playAnimation(this.ANIM_RUN, true);
        // if(this.tweenAnim){
        //     this.tweenAnim.stop();
        // }
    }

    /**
     * @description 播放攻击动画（通常不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playAttackAnimation(onFinished?: () => void) {
        this.playAnimation(this.ANIM_ATTACK, false, onFinished);
        // if(this.tweenAnim){
        //     this.tweenAnim.stop();
        // }
    }

    /**
     * @description 播放死亡动画（不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playDeathAnimation(onFinished?: () => void) {
        this.playAnimation(this.ANIM_DEATH, false, onFinished);
        // if(this.tweenAnim){
        //     this.tweenAnim.stop();
        // }
    }
    
    /**
     * @description 播放指定名称的动画片段
     * @param animName 要播放的动画片段名称
     * @param loop 是否循环播放
     * @param onFinished 【可选】非循环动画播放完毕后执行的回调
     */
    private playAnimation(animName: string, loop: boolean, onFinished?: () => void) {
        if (!this._animationComponent) return;

        const state = this._animationComponent.getState(animName);

        // 如果是循环动画，并且已经在播放了，就不要重复执行
        if (state && state.isPlaying && loop) {
            return;
        }

        // 播放动画
        this._animationComponent.play(animName);
        
        // 设置循环模式
        const newState = this._animationComponent.getState(animName);
        if (newState) {
            // 就绪，清理重试计数
            this._playRetryMap.delete(animName);
            newState.wrapMode = loop ? AnimationClip.WrapMode.Loop : AnimationClip.WrapMode.Normal;

            // 如果动画不循环，并且提供了回调函数，则注册一次性的 'FINISHED' 事件监听
            if (!loop && onFinished) {
                this._animationComponent.once(SkeletalAnimation.EventType.FINISHED, onFinished, this);
            }
        } else {
            // 片段尚未就绪，下一帧重试，最多重试5次
            const retries = this._playRetryMap.get(animName) ?? 0;
            if (retries < 5) {
                this._playRetryMap.set(animName, retries + 1);
                this.scheduleOnce(() => {
                    this.playAnimation(animName, loop, onFinished);
                }, 0);
            } else {
                this._playRetryMap.delete(animName);
                console.warn(`动画片段 "${animName}" 不存在于节点 "${this.node.name}" 的Animation组件中！`);
            }
        }
    }

    /**伪呼吸高速缩放*/
    public breathScale() { 
        if(!this.tweenAnim){
            let scale = this.initScale;
            this.tweenAnim = tween(this.node)
                .to(0.3, { scale: new Vec3(scale.x + 0.01, scale.y + 0.01, scale.z + 0.01) })
                .to(0.3, { scale: this.initScale })
                .union() // 合并为一个动画序列
                .repeatForever()
                .start();
        }
    }

    /**近战用攻击判定*/
    public onAttack(){
        // 获取当前攻击目标
        const attackTarget = this.ControllerScript?.BrainScript?.attackTarget;
        const attackTargetType = this.ControllerScript?.BrainScript?.attackTargetType;

        if (!attackTarget) {
            // 没有目标，使用默认的玩家攻击逻辑
            const heroPos = app.combatData.heroData.node.getWorldPosition();
            const monsterPos = this.node.getWorldPosition();
            const sight = this.attackSight;
            const distanceVec = new Vec3();
            Vec3.subtract(distanceVec, heroPos, monsterPos);
            const dist2 = distanceVec.length();

            if (dist2 < sight) {
                app.notification.emit(HeroEventType.HERO_TAKES_DAMAGE,this.StatsScript.monsterDamage);
                app.audioMgr.playHitClip(this.node);
            }
            return;
        }

        if (attackTargetType === 'building') {
            // === 攻击建筑 ===
            const buildingStats = attackTarget.getComponent('BuildingStats');
            if (buildingStats) {
                // 攻击建筑，必定命中（无距离检查）
                (buildingStats as any).takeDamage(this.StatsScript.monsterDamage);
                // 播放建筑受击音效（可选）
                app.audioMgr.playHitClip(this.node);
            }
        } else {
            // === 攻击玩家 ===
            const heroPos = app.combatData.heroData.node.getWorldPosition();
            const monsterPos = this.node.getWorldPosition();
            const sight = this.attackSight;
            const distanceVec = new Vec3();
            Vec3.subtract(distanceVec, heroPos, monsterPos);
            const dist2 = distanceVec.length();

            if (dist2 < sight) {
                app.notification.emit(HeroEventType.HERO_TAKES_DAMAGE,this.StatsScript.monsterDamage);
                app.audioMgr.playHitClip(this.node);
            }
        }
    }

    /**触发射击*/
    public attackFire() {
        if(this.WeaponScript){
            // 获取当前攻击目标
            const attackTarget = this.ControllerScript?.BrainScript?.attackTarget;

            // 获取目标的 damagePos 节点
            let targetDamagePos = null;
            if (attackTarget) {
                targetDamagePos = attackTarget.getChildByName('damagePos') || attackTarget;
            } else {
                // 没有目标，默认攻击玩家
                const heroNode = app.combatData.heroData.node;
                targetDamagePos = heroNode.getChildByName('damagePos') || heroNode;
            }

            // 调用新的射击接口
            this.WeaponScript.shoot(targetDamagePos);
        }
    }

    /**暂停动画*/
    public pauseAnimation() {
        this._animationComponent.pause();
    }

    /**播放动画*/
    public resumeAnimation() {
        this._animationComponent.resume();
    }
}