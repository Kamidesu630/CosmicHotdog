import { _decorator, Animation, AnimationClip, Camera, Color, Component, UITransform, instantiate, Node, Prefab, Quat, resources, SkeletalAnimation, Vec2, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { MobAnimation } from './../mobAnimation';
import { CommonMove } from './../commonMove';
import { AIBrain } from './../AIBrain';
import { CommonStats } from './../commonStats';
import { AIBrain_boss } from './../AIBrain_boss';
import { MageMove } from './../special/mageMove';
import { MageAnimation } from './../special/mageAnimation';
import { MageBrain } from './../special/mageBrain';
import { HpUpdateUi } from '../../UI/common/hpUpdateUi';

const { ccclass, property } = _decorator;



/**
 * 法师状态枚举
 */
export enum MonsterStatus {
    /** 待机 */
    IDLE = 0,
    /** 攻击 */
    ATTACK = 1,
    /** 死亡 */
    DIE = 2,
}

/**
 * @description: 法师状态机，负责接收MageBrain的指令并协调其他组件（如移动、动画）
 * @author: YourName
 * @date: 2024-07-26 10:00:00
 */
@ccclass('MageController')
export class MageController extends BaseWindow {
    @property({
        type: Node,
        tooltip: "挂载了动画逻辑的节点"
    })
    AnimationNode: Node = null;
    /**动画节点*/
    AnimationScript: MageAnimation = null;

    /**AI移动逻辑的脚本*/
    MoveScript: MageMove = null;

    /**AI决策逻辑的脚本*/
    BrainScript: MageBrain = null;

    /**数值脚本*/
    StatsScript: CommonStats = null;

    /**角色当前状态*/
    private _status: MonsterStatus;

    /**行为锁，为true时表示正在执行一个不可打断的动作（如攻击），AI大脑不应下达新指令*/
    private _isBusy: boolean = false;

    /**重生次数*/
    public respawnCount: number = 0;

    /**倒计时*/
    public countDown: number = 1;
    /**初始化结束*/
    public isInit: boolean = false;

    /**初始追击范围*/
    public chaseRange: number = 10;

    /**临时攻击距离*/
    public tempAttackRange: number = 0;

    /**动画组件*/
    public Animation: Animation = null;

    /**监听注册*/
    notificationBoolean: boolean = false;

    /**技能冷却时间（秒）*/
    public skillCooldownTime: number = 15;

    /**当前冷却剩余时间*/
    public currentCooldown: number = 0;

    /**技能是否可用*/
    public isSkillReady: boolean = true;

    /**技能冷却UI组件*/
    public skillCooldownUI: HpUpdateUi = null;

    /** 移动状态 */
    private isMoving: boolean = false;

    /** 攻击状态 */
    private isExecutingAttack: boolean = false;

    /** 上一帧是否在屏幕内（用于检测可见性进入） */
    private wasVisibleLastFrame: boolean = false;

    /** 本次可见周期内是否已经触发过一次 */
    private hasFiredInCurrentVisibility: boolean = false;

    /** “救命”循环计时器（秒） */
    private helpCycleTimer: number = 0;

    /** “救命”重复间隔（秒）：3秒后播放退出 + 额外等待3秒 = 6秒 */
    private helpRepeatInterval: number = 6;

    constructor() {
        super();
        this.views['thank'] = null;
        this.views['UI_hp_hero'] = null;
    }

    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    /**初始化各项脚本*/
    public addListener() {
        this.respawnCount++;
        this._isBusy = false;
        this.node.active = true;

        // 初始化数值脚本
        if (this.getComponent(CommonStats)) {
            this.StatsScript = this.getComponent(CommonStats);
            this.chaseRange = this.StatsScript.chaseRange;

            // 法师初始化为囚犯状态
            if (this.StatsScript.unitType === 9 || this.StatsScript.unitType === 10 || this.StatsScript.unitType === 11 || this.StatsScript.unitType === 12) {
                this.StatsScript.prisoner = true;
                if (!app.combatData.mageMap.has(this.node.uuid)) {
                    app.combatData.mageMap.set(this.node.uuid, this.node);
                }
            }
            this.StatsScript.initUI();
        }

        // 初始化动画脚本
        if (this.AnimationNode.getComponent(MageAnimation)) {
            this.AnimationScript = this.AnimationNode.getComponent(MageAnimation);
            this.AnimationScript.attackSight = this.StatsScript.attackRange;
            this.AnimationScript.StatsScript = this.StatsScript;
            this.AnimationScript.MageController = this.getComponent(MageController);
            this.AnimationScript.initUI();
        }

        // 初始化AI大脑
        this.BrainScript = this.addComponent(MageBrain);
        this.BrainScript.controller = this.getComponent(MageController);
        this.BrainScript.stats = this.getComponent(CommonStats);
        this.AnimationScript.BrainScript = this.BrainScript;
        this.BrainScript.initUI();

        // 初始化移动脚本
        this.MoveScript = this.addComponent(MageMove);
        this.MoveScript.speed = this.StatsScript.moveSpeed;
        this.MoveScript.StatsScript = this.StatsScript;
        this.MoveScript.MageController = this.getComponent(MageController);
        this.MoveScript.initUI();

        // 移动状态变化回调
        if (this.MoveScript) {
            this.MoveScript.onMoveStateChanged = (isMoving: boolean) => {
                this.isMoving = isMoving;
                this.AnimationScript?.updateMoveState(isMoving);
            };
        }

        // 初始化完成
        this.countDown = 1;
        this.isInit = false;
        this.StatsScript.prisoner = true;

        // 加载动画
        this.loadAnimation();

        // 事件监听
        if (!this.notificationBoolean) {
            app.notification.on(AppEventType.GAME_MONSTER_KILL, this.die, this)
            this.notificationBoolean = true;
        }

        // 技能冷却UI
        if (this.views['UI_hp_hero'] && this.views['UI_hp_hero'].getComponent(HpUpdateUi)) {
            this.skillCooldownUI = this.views['UI_hp_hero'].getComponent(HpUpdateUi);
            this.skillCooldownUI.updateSkillUi(this.currentCooldown, this.skillCooldownTime);
        }
    }

    public async loadAnimation() {
        // 确保有 Animation 组件
        this.Animation = this.node.getComponent(Animation);
        if (!this.Animation) {
            this.Animation = this.node.addComponent(Animation);
        }

        // Promise 包装 resources.load
        const loadClip = (path: string): Promise<AnimationClip> => {
            return new Promise((resolve, reject) => {
                resources.load(path, AnimationClip, (err, clip) => {
                    if (err) return reject(err);
                    resolve(clip as AnimationClip);
                });
            });
        };

        // 将 clip 安全加入组件（去重，不覆盖）
        const pushClipSafe = (clip: AnimationClip | null) => {
            if (!clip) return;
            const oldClips = this.Animation.clips ? Array.from(this.Animation.clips) : [];
            const exists = oldClips.some(c => c && c.name === clip.name);
            if (!exists) {
                oldClips.push(clip);
                this.Animation.clips = oldClips;
            }
            if (!this.Animation.defaultClip) {
                this.Animation.defaultClip = clip;
            }
        };

        // 1) 加载通用动画
        try {
            const commonClip = await loadClip("ani/commonHit");
            pushClipSafe(commonClip);
        } catch (e) {
            console.error("加载 ani/commonHit 失败:", e);
        }
    }

    update(dt: number) {
        // 保护：StatsScript 可能尚未初始化
        const stats = this.StatsScript;
        if (!stats) return;

        // 囚犯与非囚犯状态下均需根据可视性循环弹出“救命”提示
        this.updateHelpLoop(dt);

        if (stats.prisoner) return;
        
        // 技能冷却倒计时
        if (this.currentCooldown > 0) {
            this.currentCooldown -= dt;
            if (this.currentCooldown <= 0) {
                this.currentCooldown = 0;
                this.isSkillReady = true;
            }

            // 更新技能冷却UI进度条
            if (this.skillCooldownUI && this.skillCooldownUI.updateSkillUi) {
                this.skillCooldownUI.updateSkillUi(this.currentCooldown, this.skillCooldownTime);
            }
        }

        // 移除：移动攻击冷却更新（已统一为一次性动画）
        // this.AnimationScript?.updateMoveAttackCooldown(dt);

        if (!this.isInit) {
            this.countDown -= dt;
            if (this.countDown <= 0 && !this.isInit) {
                stats.chaseRange = this.chaseRange;
                this.isInit = true;
            }
        }
    }

    // ========== Brain通知方法 ==========

    /**
     * @description 接收Brain的待机请求
     */
    public onIdleRequest() {
        // 如果正在执行攻击，检查是否是因为目标死亡导致的待机请求
        if (this.isExecutingAttack) {
            // 检查当前是否有有效的攻击目标
            const currentTarget = this.BrainScript?.getTargetNode();
            if (!currentTarget) {
                // 没有目标，说明目标已死亡，强制重置攻击状态
                this.forceResetAttackState();
                
                // 根据实际移动状态更新动画
                this.updateAnimationBasedOnMoveState();
                return;
            }
            // 有目标但正在攻击，不打断攻击动画
            return;
        }

        // 只有在有目标但超出攻击范围时才停止移动（让法师继续跟随）
        const currentTarget = this.BrainScript?.getTargetNode();
        if (currentTarget && currentTarget.isValid && currentTarget.active) {
            // 有目标但可能超出攻击范围，停止移动攻击但继续跟随
            this.MoveScript?.stop();
        }
        // 如果没有目标，不停止移动，让法师继续跟随玩家
        
        // 重置攻击状态
        this.isExecutingAttack = false;
        
        // 强制停止移动攻击动画
        this.AnimationScript?.forceStopMoveAttack();
        // 兜底：若动画系统仍处于锁定，强制解锁
        this.AnimationScript?.forceUnlockAnimation?.();
        
        // 根据实际移动状态更新动画
        this.updateAnimationBasedOnMoveState();
    }

    /**
     * @description 接收Brain的攻击请求
     */
    public onAttackRequest(target: Node) {
        // 如果正在执行攻击，忽略新请求
        if (this.isExecutingAttack) {
            return;
        }

        // 优先使用技能（如果可用）
        if (this.isSkillReady) {
            this.executeSkill();
            return;
        }

        // 执行普通攻击
        this.executeAttack(target);
    }

    /**
     * @description 接收Brain的移动请求
     */
    public onMoveRequest(target: Node) {
        // 如果正在执行攻击，不打断攻击动画
        if (this.isExecutingAttack) {
            return;
        }

        // 重置攻击状态，因为要移动了
        this.isExecutingAttack = false;
        
        // 强制停止移动攻击动画
        this.AnimationScript?.forceStopMoveAttack();
        
        // 通知移动脚本移动到目标
        this.MoveScript?.moveTo(target);
    }

    // ========== 攻击执行系统 ==========

    /**
     * @description 执行攻击
     */
    private executeAttack(target: Node) {
        if (!target?.isValid || !target.active) {
            return;
        }

        this.isExecutingAttack = true;

        // 根据移动状态选择攻击动画
        if (this.isMoving) {
            // 移动攻击
            this.AnimationScript?.startMoveAttack(target, () => {
                this.onAttackComplete();
            });
        } else {
            // 待机攻击
            this.AnimationScript?.playAttackAnimation(() => {
                this.onAttackComplete();
            });
        }
    }

    /**
     * @description 攻击完成回调
     */
    private onAttackComplete() {
        this.isExecutingAttack = false;
        
        // 清理动画状态
        this.AnimationScript?.forceStopMoveAttack();
        this.AnimationScript?.forceUnlockAnimation();

        // 请求AI重新评估
        this.BrainScript?.requestReevaluate();
    }

    /**
     * @description 停止移动攻击（当移动状态改变时调用）
     */
    public stopMoveAttack() {
        if (this.isExecutingAttack && this.isMoving) {
            this.isExecutingAttack = false;
            this.AnimationScript?.forceStopMoveAttack();
        }
    }

    /**
     * @description 执行技能
     */
    private executeSkill() {
        this.isExecutingAttack = true;
        
        this.AnimationScript?.playSkillAnimation(() => {
            this.startCooldown();
            this.isExecutingAttack = false;
        });
    }

    /**
     * @description: 获取法师当前是否正忙于一个不可打断的动作
     * @returns {boolean}
     */
    public isBusy(): boolean {
        return this._isBusy;
    }

    /**
     * @description: 获取法师当前的状态
     * @returns {MonsterStatus} 当前状态枚举
     */
    public getCurrentStatus(): MonsterStatus {
        return this._status;
    }

    /**法师死亡*/
    public die(code: string) {
        if (code === this.node.uuid) {
            this._isBusy = false;
            this.setStatus(MonsterStatus.DIE);
        }
    }

    //法师死亡回收
    recycle() {
        this.node.active = false;
    }

    /**弹出谢谢*/
    public showThankYou() {
        this.views["thank"].getChildByName("3q").active = true;
        this.views["thank"].getChildByName("help").active = false;
        const thankYou = this.views["thank"].getComponent(Animation);
        thankYou.play("thank");

        //延迟3秒
        this.scheduleOnce(() => {
            thankYou.play("thank_exit");
        }, 3);
    }

    /**弹出救命*/
    public showHelp() {
        this.views["thank"].getChildByName("3q").active = false;
        this.views["thank"].getChildByName("help").active = true;
        const thankYou = this.views["thank"].getComponent(Animation);
        thankYou.play("thank");

        //延迟3秒
        this.scheduleOnce(() => {
            thankYou.play("thank_exit");
        }, 3);
    }

    /**
     * 使用技能
     * @returns {boolean} 是否成功使用技能
     */
    public useSkill(): boolean {
        if (!this.isSkillReady) {
            return false;
        }

        // 执行技能逻辑

        // 开始冷却
        this.startCooldown();

        return true;
    }

    /**
     * 开始技能冷却
     */
    private startCooldown(): void {
        this.isSkillReady = false;
        this.currentCooldown = this.skillCooldownTime;
    }

    /**
     * 获取技能冷却剩余时间
     * @returns {number} 剩余冷却时间（秒）
     */
    public getCooldownRemaining(): number {
        return this.currentCooldown;
    }

    /**
     * 获取技能冷却进度（0-1）
     * @returns {number} 冷却进度，0表示冷却完成，1表示刚开始冷却
     */
    public getCooldownProgress(): number {
        if (this.skillCooldownTime <= 0) return 0;
        return this.currentCooldown / this.skillCooldownTime;
    }

    /**
     * 重置技能冷却（立即可用）
     */
    public resetCooldown(): void {
        this.currentCooldown = 0;
        this.isSkillReady = true;
    }

    /**激活血条*/
    public showHpUI() {
        this.views['UI_hp_hero'].active = true;
    }

    /**
     * 重新初始化移动检测（当法师被解救时调用）
     */
    public reinitMoveDetection(): void {
        if (this.MoveScript) {
            this.MoveScript.initMoveDetection();
        }
    }

    /**
     * 设置并切换法师状态（保留原有接口兼容性）
     */
    public setStatus(status: MonsterStatus) {
        if (this.StatsScript.prisoner) {
            return;
        }

        // 攻击动画必须完整播放完毕后才能被打断（除非是死亡）
        if (this._isBusy && status !== MonsterStatus.DIE) {
            return;
        }

        // 避免重复设置相同的状态（但允许重复进入攻击来刷新动作）
        if (this._status === status && status !== MonsterStatus.ATTACK) {
            return;
        }

        this._status = status;

        switch (this._status) {
            case MonsterStatus.IDLE:
                this.MoveScript?.stop();
                break;
            case MonsterStatus.ATTACK:
                // 攻击逻辑现在由Brain通知处理
                break;
            case MonsterStatus.DIE:
                this._isBusy = true; // 死亡是最终状态，加锁 
                this.MoveScript?.stop();

                // 停止移动攻击动画（如果正在进行）
                const isMoveAttackingOnDie = this.AnimationScript && this.AnimationScript.isMoveAttackingState && this.AnimationScript.isMoveAttackingState();
                if (isMoveAttackingOnDie) {
                    this.AnimationScript?.endMoveAttack();
                }

                this.AnimationScript?.playDeathAnimation(() => {
                    this.recycle();
                });
                break;
        }
    }

    /**
     * @description 强制重置攻击状态（当目标死亡时调用）
     */
    private forceResetAttackState(): void {
        
        
        // 重置攻击执行状态
        this.isExecutingAttack = false;
        
        // 强制停止移动攻击动画
        this.AnimationScript?.forceStopMoveAttack();
        
        // 强制解锁动画状态
        this.AnimationScript?.forceUnlockAnimation();
        
        // 停止移动脚本
        this.MoveScript?.stop();
        
        // 重置动画到待机状态
        this.AnimationScript?.playIdleAnimation();
        
        
    }

    /**
     * @description 根据实际移动状态更新动画
     */
    private updateAnimationBasedOnMoveState(): void {
        if (!this.MoveScript || !this.AnimationScript) {
            return;
        }

        // 获取实际的移动状态
        const actualMoveState = this.MoveScript.getActualMoveState();
        
        // 更新动画状态
        this.AnimationScript.updateMoveState(actualMoveState);
        
        
    }

    /**
     * 检测是否需要触发“救命”动画：首次进入屏幕并持续>1秒
     */
    private updateHelpLoop(deltaTime: number): void {
        // 非囚犯状态下不再触发“救命”提示，并重置相关状态
        if (!this.StatsScript || !this.StatsScript.prisoner) {
            this.wasVisibleLastFrame = false;
            this.hasFiredInCurrentVisibility = false;
            this.helpCycleTimer = 0;
            return;
        }

        const isVisible = this.isVisibleOnScreen();

        if (isVisible) {
            // 首次进入可见：立即弹出一次
            if (!this.wasVisibleLastFrame) {
                this.showHelp();
                this.hasFiredInCurrentVisibility = true;
                this.helpCycleTimer = 0;
            } else {
                // 持续可见：间隔一定时间再次弹出
                if (this.hasFiredInCurrentVisibility) {
                    this.helpCycleTimer += deltaTime;
                    if (this.helpCycleTimer >= this.helpRepeatInterval) {
                        this.showHelp();
                        this.helpCycleTimer = 0;
                    }
                }
            }
        } else {
            // 离开可见范围：重置周期，确保下次进入时再次立即弹出
            this.hasFiredInCurrentVisibility = false;
            this.helpCycleTimer = 0;
        }

        this.wasVisibleLastFrame = isVisible;
    }

    /**
     * 判断当前法师是否在主摄像机可视屏幕范围内
     */
    private isVisibleOnScreen(): boolean {
        try {
            const cameraNode: Node = app.commonModel?.cameraManager?.cameraMin;
            if (!cameraNode || !cameraNode.isValid) return false;
            const camera = cameraNode.getComponent(Camera);
            if (!camera) return false;

            const uiRoot: Node = app.commonModel?.uiRoot?.window;
            if (!uiRoot) return false;
            const uiTrans = uiRoot.getComponent(UITransform);
            if (!uiTrans) return false;

            const halfW = uiTrans.width * 0.5;
            const halfH = uiTrans.height * 0.5;

            const worldPos = this.node.getWorldPosition();
            const uiPos = camera.convertToUINode(worldPos, uiRoot);
            if (!uiPos) return false;

            // 在UI可视区域内即认为在屏幕内
            return uiPos.x >= -halfW && uiPos.x <= halfW && uiPos.y >= -halfH && uiPos.y <= halfH;
        } catch (e) {
            return false;
        }
    }
}