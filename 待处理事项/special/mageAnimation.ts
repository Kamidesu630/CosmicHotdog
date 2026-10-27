import { _decorator, Animation, CCString, Component, instantiate, math, Node, Prefab, Quat, SkeletalAnimation, sp, Vec2, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { CommonStats } from './../commonStats';
import { AIBrain } from './../AIBrain';
import { UnitType } from '../../common/unitType';
import { HeroStats } from '../../hero/heroStats';
import { Building } from '../../common/building';
import { BulletScript } from '../../common/bulletScript';
import { AIBrain_boss } from './../AIBrain_boss';
import { MageBrain } from './mageBrain';
import { MageController } from './mageController';
import { LightningStorm } from '../../skill/lightningStorm';
import { FirestormStorm } from '../../skill/firestormStorm';
import { IcicleStorm } from '../../skill/icicleStorm';
import { TornadoStorm } from '../../skill/tornadoStorm';
import { SkillAnimation } from './skillAnimation';

const { ccclass, property } = _decorator;

// 远程单位对应的弹药 prefab 名和对象池名称
const BulletConfig: Record<string, string> = {
    archer: "Arrow",        // 普通弓箭手
    playerHero: "HeroArrowX",// 玩家英雄
    heroArcher: "HeroArrow",// 英雄弓箭手
    fireMage: "Fireball",   // 火焰法师
    iceMage: "IceSpike",    // 寒冰法师
    hunter: "HunterArrow",   // 猎人
    thunderMage:"Purple" //雷电法师
};

enum Unit_Type {
    melee = 0,         // 近战单位
    boss = 1,           // BOSS
    zombie = 2,       // 普通丧尸
    antiMageHero = 3, // 敌法英雄
    farmer = 4,       // 农民
    swordsman = 5, // 普通剑士
    archer = 6,       // 普通弓箭手
    playerHero = 7, // 玩家英雄
    heroArcher = 8, // 英雄弓箭手
    fireMage = 9,   // 火焰法师
    iceMage = 10,     // 寒冰法师
    hunter = 11,        // 猎人
    thunderMage = 12   // 雷电法师
}

@ccclass('MageAnimation')
export class MageAnimation extends BaseWindow {
    /**攻击范围*/
    attackSight: number = 0;

    /**Cocos内置的Animation组件实例*/
    public _animationComponent: sp.Skeleton = null;

    // 定义动画片段的名称常量，方便管理和修改
    @property({
        tooltip: "待机动画名称"
    })
    private readonly ANIM_IDLE = 'idle';
    @property({
        tooltip: "跑步动画名称"
    })
    private readonly ANIM_RUN = 'run';
    @property({
        tooltip: "攻击动画名称"
    })
    private readonly ANIM_ATTACK = 'attack';
    @property({
        tooltip: "死亡动画名称"
    })
    private readonly ANIM_DEATH = 'death';
    @property({
        tooltip: "技能释放动画名称"
    })
    private readonly ANIM_SKILL = 'skill';
    @property({
        tooltip: "移动攻击动画名称"
    })
    private readonly ANIM_MOVE_ATTACK = 'attack_run';
    
    /**初始缩放坐标*/
    initScale: Vec3 = null;
    /**数值脚本*/
    StatsScript: CommonStats = null;
    /**法师脑子脚本*/
    BrainScript: MageBrain = null;
    /**监听注册*/
    notificationBoolean:boolean = false;
    /**法师控制器*/
    MageController: MageController = null;
    /**技能脚本*/
    SkillScript: LightningStorm | FirestormStorm | IcicleStorm | TornadoStorm = null;
    /**技能释放动画脚本*/
    SkillReleaseScript: SkillAnimation = null;
    /**施法坐标*/
    skillTargetPos: Vec3 = new Vec3();

    /**当前动画状态*/
    public currentAnimationState: string = '';
    /**动画是否正在播放中（除了待机和移动）*/
    public isAnimationPlaying: boolean = false;

    /**动画锁看门狗*/
    private lockTimer: number = 0;
    private lockMaxDuration: number = 5.0; // 增加超时时间作为兜底，但主要依赖回调

    /**移动攻击相关*/
    private isMoveAttacking: boolean = false;
    private moveAttackTarget: Node = null;
    // 移除旧的循环触发与回调（保留占位，防止未清理的 unschedule 调用报错）
    private moveAttackCallback = () => {};

    /**移动状态相关*/
    private isMoving: boolean = false;
    private moveStateCallback: (isMoving: boolean) => void = null;

    constructor(){
        super();
    }

    /**
    * @description: 初始化，由框架自动调用
    */
    public initUI(arrowCount?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        this.SkillReleaseScript = this.node.parent.getChildByName("skill").getComponent(SkillAnimation);
        this.SkillReleaseScript.AnimationScript = this.node.getComponent(MageAnimation);
        this.SkillReleaseScript.initUI();

        this._animationComponent = this.node.getComponent(sp.Skeleton);
        this.playIdleAnimation();

        if(!this.notificationBoolean){
            app.notification.on(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
            app.notification.on(AppEventType.GAME_START, this.resumeAnimation, this);
            this.notificationBoolean = true;
        }

        const skillTypes = [LightningStorm, FirestormStorm, IcicleStorm, TornadoStorm];

        for (const skillType of skillTypes) {
            const comp = this.node.getComponent(skillType);
            if (comp) {
                this.SkillScript = comp;
                break;
            }
        }

        // 确保SkillScript存在后再设置属性
        if (this.SkillScript) {
            this.SkillScript.faction = "player";
            this.SkillScript.skillDamage = 25;
        }
    }

    update(dt: number) {
        // 动画锁看门狗，防止因事件丢失导致卡住（作为兜底机制）
        if (this.isAnimationPlaying) {
            this.lockTimer += dt;
            if (this.lockTimer > this.lockMaxDuration) {
                // 超时自动解锁并清理监听（兜底机制）
                console.warn(`法师${this.node.name}: 动画锁定超时(${this.lockMaxDuration}s)，强制解锁`);
                this.forceUnlockAnimation();
            }
        }
    }

    /**
    * @description 播放待机动画
    */
    public playIdleAnimation() {
        this._animationComponent.setAnimation(1,this.ANIM_IDLE,true);
        this.currentAnimationState = this.ANIM_IDLE;
        this.isAnimationPlaying = false; // 待机动画可以随时被打断
    }

    /**
    * @description 播放跑动动画
    */
    public playRunAnimation() {
        // 检查是否可以切换到移动动画
        if (!this.canSwitchAnimation(this.ANIM_RUN)) {
            return;
        }
        
        this._animationComponent.setAnimation(1,this.ANIM_RUN,true);
        this.currentAnimationState = this.ANIM_RUN;
        this.isAnimationPlaying = false; // 移动动画可以随时被打断
    }

    /**
     * @description 播放攻击动画（通常不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playAttackAnimation(onFinished?: () => void) {
        // 检查是否可以切换到攻击动画
        if (!this.canSwitchAnimation(this.ANIM_ATTACK)) {
            return;
        }

        if (!this._animationComponent) {
            this._animationComponent = this.node.getComponent(sp.Skeleton);
        }
        if (!this._animationComponent) return;

        // 设置动画状态 - 攻击动画必须完整播放完毕后才能被打断
        this.currentAnimationState = this.ANIM_ATTACK;
        this.isAnimationPlaying = true; // 锁定动画状态，确保完整播放
        this.lockTimer = 0;
        // 移除硬编码的锁定时间，完全依赖动画回调
        // this.lockMaxDuration = 1.8;

        // 播放攻击动画
        this._animationComponent.setAnimation(1, this.ANIM_ATTACK, false);
        
        // 法师延迟0.25秒发射飞弹
        const currentTarget = this.BrainScript.getTargetNode();
        
        this.scheduleOnce(() => {
            // 检查目标是否仍然有效
            if (currentTarget && currentTarget.isValid && currentTarget.active) {
                // 对目标发射飞弹
                this.onFrameAttackLoose(currentTarget);
                
                // 播放法师攻击音效
                if(this.StatsScript.unitType === 9 || this.StatsScript.unitType === 11){
                    app.audioMgr.playFireballAttackClip(this.node);
                }else if(this.StatsScript.unitType === 10 || this.StatsScript.unitType === 12 ){
                    app.audioMgr.playIceballAttackClip(this.node);
                }
            } else {
            }
        }, 0.25);

        // 监听动画完成事件 - 确保攻击动画完整播放完毕
        this._animationComponent.setCompleteListener((trackEntry: any) => {
            if (trackEntry.animation?.name === this.ANIM_ATTACK) {
                this.isAnimationPlaying = false; // 解锁动画状态
                this.currentAnimationState = '';
                this.lockTimer = 0;
                
                onFinished?.(); // 通知控制器攻击完成
                this._animationComponent.setCompleteListener(null); // 移除监听
                
                // 攻击完成后不直接播放待机动画，让移动检测来决定
            }
        });
    }

    /**
     * @description 播放死亡动画（不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public playDeathAnimation(onFinished?: () => void) {
        if (!this._animationComponent) {
            this._animationComponent = this.node.getComponent(sp.Skeleton);
        }
        if (!this._animationComponent) return;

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
     * @description 播放技能释放动画（不循环）
     * @param onFinished 动画播放完毕后执行的可选回调
     * @param skillType 技能类型，用于区分不同的技能效果
     */
    public playSkillAnimation(onFinished?: () => void, skillType?: string) {
        // 检查是否可以切换到技能动画
        if (!this.canSwitchAnimation(this.ANIM_SKILL)) {
            return;
        }

        if (!this._animationComponent) {
            this._animationComponent = this.node.getComponent(sp.Skeleton);
        }
        if (!this._animationComponent) return;

        // 设置技能动画状态 - 技能动画必须完整播放完毕后才能被打断
        this.currentAnimationState = this.ANIM_SKILL;
        this.isAnimationPlaying = true; // 锁定动画状态，技能动画不能被打断
        this.lockTimer = 0;
        // 移除硬编码的锁定时间，完全依赖动画回调
        // this.lockMaxDuration = 3.0;

        // 停止移动攻击（如果正在进行）
        if (this.isMoveAttacking) {
            this.stopMoveAttackAnimation();
        }

        // 克隆攻击目标位置保存到skillTargetPos
        const targetNode = this.BrainScript.getTargetNode();
        if (targetNode && targetNode.isValid && targetNode.active) {
            this.skillTargetPos = targetNode.getWorldPosition().clone();
        } else {
            // 目标无效，取消技能释放
            this.isAnimationPlaying = false;
            this.currentAnimationState = '';
            this.lockTimer = 0;
            return;
        }

        // 播放技能动画，锁定状态
        this._animationComponent.setAnimation(1, this.ANIM_SKILL, false);

        // 使用技能并开始冷却
        if (this.MageController) {
            this.MageController.useSkill();
        }

        // 调用法术释放函数
        this.SkillReleaseScript.playSkillAnimation();
        app.audioMgr.playCastSkillClip();

        // 监听完成事件 - 确保技能动画完整播放完毕
        this._animationComponent.setCompleteListener((trackEntry: any) => {
            if (trackEntry.animation?.name === this.ANIM_SKILL) {
                this.isAnimationPlaying = false; // 解锁动画状态
                this.currentAnimationState = '';
                this.lockTimer = 0;
                
                onFinished?.(); // 通知控制器技能完成
                this._animationComponent.setCompleteListener(null); // 移除监听
                
                // 技能完成后不直接播放待机动画，让移动检测来决定
            }
        });
    }

    /**
     * @description 开始移动攻击（一次性，与普通攻击一致）
     * @param target 攻击目标
     * @param onFinished 动画播放完毕后执行的可选回调
     */
    public startMoveAttack(target: Node, onFinished?: () => void) {
        if (!target || !target.isValid || !target.active) {
            return;
        }

        // 检查是否可以切换到移动攻击动画
        if (!this.canSwitchAnimation(this.ANIM_MOVE_ATTACK)) {
            return;
        }

        // 停止旧的移动攻击状态（如果有）
        this.stopMoveAttackAnimation();

        this.isMoveAttacking = true;
        this.moveAttackTarget = target;

        // 播放移动攻击动画（不循环，确保一次性播放）
        this._animationComponent.setAnimation(1, this.ANIM_MOVE_ATTACK, false);
        this.currentAnimationState = this.ANIM_MOVE_ATTACK;
        this.isAnimationPlaying = true; // 锁定状态
        this.lockTimer = 0;
        // 移除硬编码的锁定时间，完全依赖动画回调
        // this.lockMaxDuration = 2.2;

        // 延迟 0.25 秒发射飞弹，与普通攻击保持一致
        const currentTarget = this.BrainScript.getTargetNode();
        this.scheduleOnce(() => {
            // 检查目标是否仍然有效
            if (currentTarget && currentTarget.isValid && currentTarget.active) {
                this.onFrameAttackLoose(currentTarget);
                this.playMageAttackSound();
            } else {
            }
        }, 0.25);

        // 监听完成事件 - 确保动画完整播放完毕
        this._animationComponent.setCompleteListener((trackEntry: any) => {
            if (trackEntry.animation?.name === this.ANIM_MOVE_ATTACK) {
                this.isAnimationPlaying = false;
                this.currentAnimationState = '';
                this.lockTimer = 0;
                // 结束移动攻击状态
                this.isMoveAttacking = false;
                this.moveAttackTarget = null;
                
                // 关键修复：移动攻击完成后，主动检查并切换动画状态
                this.checkAndUpdateAnimationAfterMoveAttack();
                
                // 回调
                onFinished?.();
                // 清理监听
                this._animationComponent.setCompleteListener(null);
            }
        });
    }

    /**
     * @description 设置移动攻击完成回调
     */
    public setMoveAttackCompleteCallback(callback: () => void) {
        // 监听移动攻击动画完成事件
        this._animationComponent.setCompleteListener((trackEntry: any) => {
            if (trackEntry.animation?.name === this.ANIM_MOVE_ATTACK) {
                this.isAnimationPlaying = false;
                this.currentAnimationState = '';
                this.stopMoveAttackAnimation();
                callback?.();
                this._animationComponent.setCompleteListener(null);
            }
        });
    }

    /**
     * @description 停止移动攻击动画
     */
    public stopMoveAttackAnimation() {
        this.isMoveAttacking = false;
        this.moveAttackTarget = null;

        // 停止可能存在的定时器（即使当前未使用循环触发，保持兼容）
        this.unschedule(this.moveAttackCallback);

        // 如果当前是移动攻击状态，解锁状态标记
        if (this.currentAnimationState === this.ANIM_MOVE_ATTACK) {
            this.isAnimationPlaying = false;
            this.currentAnimationState = '';
        }
    }

    /**
     * @description 移动攻击帧事件处理
     */
    private onMoveAttackFrame() {
        if (!this.moveAttackTarget || !this.isMoveAttacking) return;

        // 检查AI是否还有目标，如果AI目标为空则停止移动攻击
        const currentAITarget = this.BrainScript.getTargetNode();
        if (!currentAITarget) {
            this.stopMoveAttackAnimation();
            return;
        }

        // 检查当前移动攻击目标是否与AI目标一致，如果不一致则更新目标
        if (this.moveAttackTarget !== currentAITarget) {
            this.moveAttackTarget = currentAITarget;
        }

        // 检查目标是否有效
        if (!this.moveAttackTarget.isValid || !this.moveAttackTarget.active) {
            this.stopMoveAttackAnimation();
            return;
        }

        // 检查目标是否仍在攻击范围内
        const targetPos = this.moveAttackTarget.getWorldPosition();
        const selfPos = this.node.getWorldPosition();
        const distance = Vec3.distance(targetPos, selfPos);

        if (distance <= this.StatsScript.attackRange) {
            // 法师发射飞弹攻击
            this.onFrameAttackLoose(this.moveAttackTarget);
            
            // 播放法师攻击音效
            this.playMageAttackSound();
        }
    }

    // 移除旧的按冷却循环触发的逻辑（updateMoveAttackCooldown 与 moveAttackCooldown 等）
    // 统一由一次性 startMoveAttack 实现，与普通攻击保持一致

    /**
     * @description 播放法师攻击音效
     */
    private playMageAttackSound() {
        if (this.StatsScript.unitType === 9 || this.StatsScript.unitType === 11) {
            // 火焰法师音效
            app.audioMgr.playFireballAttackClip(this.node);
        } else if (this.StatsScript.unitType === 10 || this.StatsScript.unitType === 12) {
            // 寒冰法师音效
            app.audioMgr.playIceballAttackClip(this.node);
        }
    }

    /**
     * @description 结束移动攻击，返回待机状态
     */
    public endMoveAttack() {
        this.stopMoveAttackAnimation();
        // 完全重置控制器状态
        if (this.MageController) {
            this.MageController['_isBusy'] = false;
        }
        
        // 清除所有动画监听器，防止状态混乱
        if (this._animationComponent) {
            this._animationComponent.setCompleteListener(null);
            this._animationComponent.setEventListener(null);
        }
        // 同时解锁动画状态
        this.isAnimationPlaying = false;
        this.currentAnimationState = '';
        this.lockTimer = 0;
    }

    /**
     * @description 检查是否正在移动攻击
     */
    public isMoveAttackingState(): boolean {
        return this.isMoveAttacking;
    }

    /**
     * @description 设置移动状态回调
     */
    public setMoveStateCallback(callback: (isMoving: boolean) => void) {
        this.moveStateCallback = callback;
    }

    /**
     * @description 更新移动状态
     */
    public updateMoveState(isMoving: boolean) {
        if (this.isMoving === isMoving) {
            return; // 状态没有变化
        }

        this.isMoving = isMoving;

        // 如果正在播放攻击、技能等动画，不切换移动动画
        if (this.isAnimationPlaying && this.currentAnimationState !== this.ANIM_IDLE && this.currentAnimationState !== this.ANIM_RUN) {
            return;
        }

        // 如果正在移动攻击，不切换移动动画
        if (this.isMoveAttacking) {
            return;
        }

        // 根据移动状态切换动画
        if (this.isMoving) {
            this.playRunAnimation();
        } else {
            this.playIdleAnimation();
        }

        // 通知回调
        this.moveStateCallback?.(this.isMoving);
    }

    /**
     * @description 检查是否可以切换动画
     * @param newAnimationType 新动画类型
     * @returns 是否可以切换
     */
    private canSwitchAnimation(newAnimationType: string): boolean {
        // 如果有动画正在播放且被锁定（攻击、技能等），只有死亡动画可以打断
        if (this.isAnimationPlaying && newAnimationType !== this.ANIM_DEATH) {
            return false;
        }
        
        // 待机和移动动画可以随时被打断（当没有锁定时）
        if (this.currentAnimationState === this.ANIM_IDLE || this.currentAnimationState === this.ANIM_RUN) {
            return true;
        }
        
        // 其他情况下，如果没有锁定，允许切换
        return !this.isAnimationPlaying;
    }

    /**
     * @description 强制停止移动攻击
     */
    public forceStopMoveAttack() {
        if (this.isMoveAttacking) {
            this.stopMoveAttackAnimation();
        }
    }

    /**
     * 强制解锁动画（在目标消失、状态切换异常时兜底）
     */
    public forceUnlockAnimation() {
        this.isAnimationPlaying = false;
        this.currentAnimationState = '';
        this.lockTimer = 0;
        
        if (this._animationComponent) {
            this._animationComponent.setCompleteListener(null);
            this._animationComponent.setEventListener(null);
        }
        
        
    }
    
    /**法师攻击判定 - 法师通过飞弹造成伤害，此方法保留用于移动攻击*/
    public onAttack(){
        //获取攻击目标节点
        const targetNode = this.BrainScript.getTargetNode();
        if(!targetNode) return;
        
        //获取目标坐标与法师坐标
        const heroPos = targetNode.getWorldPosition();
        const magePos = this.node.getWorldPosition();

        //获取攻击范围
        const sight = this.StatsScript.attackRange;

        const distanceVec = new Vec3();
        Vec3.subtract(distanceVec, heroPos, magePos);
        const dist2 = distanceVec.length();

        // 判断目标是否处于攻击范围
        if (dist2 < sight) {
            const unitType = targetNode.getComponent(UnitType);
            const targetScript = unitType?.script;

            if (targetScript) {
                // 法师对不同目标的伤害处理
                if (targetScript instanceof HeroStats) {
                    // 对英雄造成伤害
                    targetScript.damage(this.StatsScript.attackPower);
                } else if (targetScript instanceof Building) {
                    // 法师对建筑造成2倍伤害
                    targetScript.damage(this.StatsScript.attackPower * 2);
                } else if (targetScript instanceof CommonStats) {
                    // 对普通单位造成伤害，传入攻击者位置
                    targetScript.damage(this.StatsScript.attackPower, magePos);
                }
            }
        }
    }

    // 假设 BulletConfig 已在外部定义为 Record<string,string>
    /** 分帧发射多发 + 朝向目标（2D 版） */
    async onFrameAttackLoose(target: Node) {
        // 增强目标有效性检查，防止目标死亡后的报错
        if (!target || !target.isValid || !target.active) return;

        const arrowCount = this.StatsScript.arrowCount ?? 1;
        const firePos = this.node.getWorldPosition(); // 发射点 Vec3

        // 确定攻击坐标
        const unitType = target.getComponent(UnitType);
        const targetType = unitType?.targetType;
        let targetWorld: Vec3;
        if (targetType === 1 || targetType === 2) {
            const hitPosNode = target.getChildByName?.("hitPos");
            targetWorld = hitPosNode?.getWorldPosition() ?? target.getWorldPosition();
        } else {
            targetWorld = target.getWorldPosition();
        }

        const targetPos = new Vec3(targetWorld.x, targetWorld.y, firePos.z);

        // 计算 2D 方向向量（x,y）
        const dir2 = new Vec2(targetPos.x - firePos.x, targetPos.y - firePos.y);
        if (dir2.length() === 0) dir2.set(1, 0);
        dir2.normalize();

        // 基础朝向角（弧度 -> 角度）
        const baseAngleDeg = math.toDegree(Math.atan2(dir2.y, dir2.x));

        // 计算每颗子弹的偏移角度（单位：度）
        const angles: number[] = [];
        if (arrowCount > 1) {
            const spread = 10; // 每个间隔度数
            const half = (arrowCount - 1) / 2;
            for (let i = 0; i < arrowCount; i++) {
                const baseOffset = -half * spread + i * spread;
                const jitter = (Math.random() - 0.5) * 6; // 随机抖动 ±3°
                angles.push(baseAngleDeg + baseOffset + jitter);
            }
        } else {
            const jitter = (Math.random() - 0.5) * 6;
            angles.push(baseAngleDeg + jitter);
        }

        // 同帧发射所有子弹
        const tasks = angles.map((angleDeg) => this.onFrameAttack(target, angleDeg));
        await Promise.all(tasks);
    }

    /** 单颗子弹发射（2D 版） —— 只传角度调用发射接口，由子弹自己处理旋转 */
    async onFrameAttack(target: Node, angleDeg: number) {
        // 再次检查目标有效性，防止发射过程中的目标失效
        if (!target || !target.isValid || !target.active) {
            return;
        }

        const unitKey = Unit_Type[this.StatsScript.unitType] as string;
        let bullet: Node = await this.getBullet(unitKey);
        if (!bullet) return;

        // 把子弹挂到场景节点
        app.combatData.sceneNodeSave.addChild(bullet);

        // 定位发射点
        const firePos = this.node.getWorldPosition();
        bullet.setWorldPosition(firePos);

        bullet.active = true;

        // 子弹脚本
        const script = bullet.getComponent(BulletScript);
        if (script) {
            script.attackPower = this.StatsScript.attackPower;
            script.faction = this.StatsScript.faction;
            script.source = unitKey;
            script.sourceUUID = this.StatsScript.uuidNode;
            script.initUI?.();

            // **关键 - 只调用发射接口，不再设置旋转**
            script.launchFromAngle(angleDeg);
        }
    }

    /**获取或加载弹药（不变）*/
    async getBullet(unitType: string) {
        const bulletKey = BulletConfig[unitType];
        if (!bulletKey) {
            console.warn(`未配置单位类型 ${unitType} 的弹药`);
            return null;
        }

        let bullet: Node = null;
        const pool = app.commonModel.effectPool[bulletKey];

        if (pool && pool.size() > 0) {
            bullet = pool.get();
        } else {
            const prefab = await app.loadResMgr.loadResources(`prefab/bullet/${bulletKey}`) as Prefab;
            bullet = instantiate(prefab);
        }

        return bullet;
    }

    /**暂停动画*/
    public pauseAnimation() {
        // this._animationComponent.pause();
    }

    /**播放动画*/
    public resumeAnimation() {
        // this._animationComponent.resume();
        // this._animationComponent = this.node.getComponent(sp.Skeleton);
        // this._animationComponent.setAnimation(0,"idle",true);
    }

    /**释放法术*/
    public releaseSpell() {
        // 检查技能目标位置是否有效
        if (this.skillTargetPos && isFinite(this.skillTargetPos.x) && isFinite(this.skillTargetPos.y)) {
            this.SkillScript.releaseSkill(this.skillTargetPos);
        } else {
            
        }
    }

    /**
     * @description 移动攻击完成后检查并更新动画状态
     */
    private checkAndUpdateAnimationAfterMoveAttack(): void {
        // 移动攻击完成后，根据当前移动状态切换动画
        if (this.isMoving) {
            // 如果仍在移动，切换到跑步动画
            this.playRunAnimation();
        } else {
            // 如果停止移动，切换到待机动画
            this.playIdleAnimation();
        }
        
        
    }
}
