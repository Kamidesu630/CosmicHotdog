import { _decorator, instantiate, Material, Node, ParticleSystem, Prefab, RigidBody, SkinnedMeshRenderer, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { AIMove } from '../common/AIMove';
import { MobAnimation } from '../common/mobAnimation';
import { AIBrain } from '../common/AIBrain';
import { MonsterPreset, MonsterStats } from '../common/monsterStats';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { GameController } from '../../controllerMain/gameController';
import { MobWeapon } from './mobWeapon';
import { AIWander } from '../common/AIWander';
import { GoldCoin } from '../function/goldCoin';

const { ccclass, property } = _decorator;

/**
 * 状态机（简版 ASCII）
 *
 *              [攻距内 & 冷却就绪 & 直线视野]
 *           +----------------------------------+
 *           |                                  v
 *   IDLE -----> CHASE -----> ATTACK -----> IDLE
 *     ^            |              |            |
 *     |            |(接网/超时)   |(死亡)       |
 *     +---<-- APPROACH_EXIT <----+-------> DIE(终止)
 *
 * 入口：
 * - 生成/重置 -> IDLE（或 beginApproachExit() -> APPROACH_EXIT）
 * 驱动：
 * - AIBrain 根据距离/视野优先级调用 setStatus(ATTACK/CHASE/IDLE)
 * - Controller 在特定关卡逻辑中调用 beginApproachExit()
 */
/**
 * 怪物状态枚举
 */
export enum MonsterStatus {
    /** 待机 */
    IDLE = 0,
    /** 追击 */
    CHASE = 1,
    /** 接近洞口出口 */
    APPROACH_EXIT = 4,
    /** 攻击 */
    ATTACK = 2,
    /** 死亡 */
    DIE = 3,
}

/**
 * MobController - 怪物状态机/装配器
 *
 * 用途
 * - 装配并持有怪物的核心脚本（Stats/Move/Brain/Animation/Weapon/可选Wander）；
 * - 实现状态机：IDLE/CHASE/APPROACH_EXIT/ATTACK/DIE，并在切换时协调动画与移动；
 * - 处理重生/回收/掉落/可见性等与全局系统的交互。
 */
@ccclass('MobController')
export class MobController extends BaseWindow {
    @property({
        type: Node,
        tooltip: "挂载了动画逻辑的节点"
    })
    AnimationNode: Node = null;
    /**动画节点*/
    AnimationScript: MobAnimation = null;

    /**AI移动逻辑的脚本*/
    MoveScript: AIMove = null;

    /**AI武器脚本*/
    WeaponScript: MobWeapon = null;

    /**AI决策逻辑的脚本*/
    BrainScript: AIBrain = null;

    /**数值脚本*/
    StatsScript: MonsterStats = null;

    /**AI游荡脚本*/
    WanderScript: AIWander = null;

    /**GameController 缓存（避免频繁 getComponent）*/
    private _gameController: GameController = null;

    /**是否为精英怪*/
    public isElite: boolean = false;

    /**角色当前状态*/
    private _status: MonsterStatus;

    /**行为锁，为true时表示正在执行一个不可打断的动作（如攻击），AI大脑不应下达新指令*/
    private _isBusy: boolean = false;


    /**重生次数*/
    public respawnCount: number = 0;

    /**发现目标*/
    public targetLoock: boolean = false;

    /**倒计时*/
    public countDown: number = 1;
    /**初始化结束*/
    public isInit: boolean = false;

    /**初始追击范围*/
    public chaseRange: number;

    /**初始化脚本*/
    isInitScript: boolean = true;

    /**是否处于出口靠拢阶段*/
    private _approachExitActive: boolean = false;
    /**出口世界坐标缓存*/
    private _approachExitTarget: Vec3 | null = null;
    /**靠拢阶段超时（秒）*/
    private _approachExitTimeout: number = 5.0;
    /**靠拢阶段剩余时间*/
    private _approachExitRemain: number = 0;

    /**是否启用模型变白相关效果（初始化材质恢复与死亡变白）*/
    @property({
        tooltip: "是否启用模型变白效果（含初始化材质恢复、死亡变白）"
    })
    public enableWhiteEffect: boolean = true;

    /**初始材质*/
    @property({
        type: Material,
        tooltip: "初始材质球",
        visible: function(this: MobController) { return this.enableWhiteEffect; }
    })
    public material: Material = null;
    
    /**启用游荡系统（围绕出生点半径=Chase Range，走停走停）*/
    @property({
        tooltip: "启用游荡系统（围绕出生点半径=Chase Range，走停走停）"
    })
    public enableWanderPatrol: boolean = false;

    /**武器父节点（包含所有武器子节点）*/
    @property({
        type: Node,
        tooltip: "武器父节点，包含所有武器子节点",
        visible: function(this: MobController) { return this.StatsScript?.remoteAttack ?? false; }
    })
    public weaponNode: Node = null;

    /**初始武器ID*/
    @property({
        tooltip: "初始武器ID，对应武器节点名称",
        visible: function(this: MobController) { return this.StatsScript?.remoteAttack ?? false; }
    })
    public weaponId: string = '';

    // —— 追击寻路节流 ——
    /** 最小重算间隔（秒） */
    private _chaseRecalcMinInterval: number = 0.3;
    /** 自上次重算以来累计时间（秒） */
    private _chaseRecalcTimer: number = 0;
    /** 目标位移阈值（米），超过则强制重算 */
    private _chaseRecalcDist: number = 1.0;
    /** 上一次用于寻路的玩家世界坐标 */
    private _lastChaseTarget: Vec3 = new Vec3();


    constructor(){
        super();
        this.views["damagePos"] = null;
        
        this.views["Point001"] = null;
        this.views["Rifle_002_0925"] = null;
    }
    
    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
        /**初始化各项脚本*/
    public addListener(){
        //判断是否第一次初始化怪物脚本，是则初始化脚本，复用单位则走重置路线
        if(this.isInitScript){
            this.initScript();
        }
        else{
            this.resetScript();
        }
    }

    /**重置脚本状态*/
    public resetScript(){ 
        // 模型恢复（仅在开启变白相关效果时执行）
        if(this.enableWhiteEffect && this.material){
            const modelNode = app.globalFunc.findChildByName(this.node, "jiangshinan001");
            if (modelNode) {
                const skinnedMeshRenderer = modelNode.getComponent(SkinnedMeshRenderer);
                if (skinnedMeshRenderer) {
                    skinnedMeshRenderer.setMaterial(this.material, 0);
                }
            }
        }

        //重置数值状态（血条会在受击时按需创建）
        this.StatsScript.resetStats();

        this.respawnCount += 1;
        this.node.active = true;

        this.countDown = 1;
        this.isInit = false;

        // 刷新或挂载游荡脚本
        if(this.enableWanderPatrol){
            if(!this.WanderScript){
                this.WanderScript = this.node.getComponent(AIWander) || this.node.addComponent(AIWander);
                this.WanderScript.controller = this;
                this.WanderScript.move = this.MoveScript;
                this.WanderScript.stats = this.StatsScript;
                this.WanderScript.animation = this.AnimationScript;
                this.WanderScript.initUI();
            }else{
                this.WanderScript.controller = this;
                this.WanderScript.move = this.MoveScript;
                this.WanderScript.stats = this.StatsScript;
                this.WanderScript.animation = this.AnimationScript;
                this.WanderScript.resetAnchor(this.node.getWorldPosition());
            }
            this.WanderScript.enabled = true;
        } else {
            if(this.WanderScript){
                this.WanderScript.enabled = false;
            }
        }
        // 初始化后根据当前英雄视野进行一次可见性设置
        // this._applyInitialVisibilityByFov();
    }

    /**初次初始化*/
    public initScript(){ 
        this.respawnCount += 1;
        this.node.active = true;
        if(this.getComponent(MonsterStats)){
            this.StatsScript = this.getComponent(MonsterStats);
            this.chaseRange = this.StatsScript.chaseRange;

            if(this.StatsScript.enableDamageUi){
                //勾选可视数值显示
            }
            this.StatsScript.initUI();
        }
        if(this.AnimationNode){
            this.AnimationScript = this.AnimationNode.getComponent(MobAnimation);
            this.AnimationScript.attackSight = this.StatsScript.attackRange;
            this.AnimationScript.StatsScript = this.StatsScript;
            this.AnimationScript.ControllerScript = this; // 注入控制器引用

            //远程攻击模式相关初始化
            if(this.StatsScript.remoteAttack){
                //挂载武器脚本（使用新的 MobWeapon 架构）
                if(!this.WeaponScript){
                    this.WeaponScript = this.node.getComponent(MobWeapon) || this.node.addComponent(MobWeapon);
                }
                // 配置武器管理器
                this.WeaponScript.weaponNode = this.weaponNode;
                this.WeaponScript.weaponId = this.weaponId;
                this.WeaponScript.stats = this.StatsScript;
                this.WeaponScript.initUI();
                this.AnimationScript.WeaponScript = this.WeaponScript;
            }


            this.AnimationScript.initUI();
        }
        if(!this.BrainScript){
            this.BrainScript = this.node.addComponent(AIBrain);
            this.BrainScript.controller = this.getComponent(MobController);
            this.BrainScript.stats = this.StatsScript;
            this.BrainScript.initUI();
        }
        if(!this.MoveScript){
            this.MoveScript = this.node.addComponent(AIMove);
            // 注入 MonsterStats，移动速度与体积统一从 MonsterStats 读取
            this.MoveScript.stats = this.StatsScript;
            this.MoveScript.initUI();
        }

        this.countDown = 1;
        this.isInit = false;
        // this.StatsScript.chaseRange = 99;

        app.notification.on(AppEventType.GAME_MONSTER_KILL,this.die,this)

        this.isInitScript = false;

        // 默认生成时将展示网格隐藏，等待视野系统显式激活
        const meshNode = app.globalFunc.findChildByName(this.node, "Point001");
        if (meshNode && meshNode.isValid) meshNode.active = false;

        // 挂载并初始化游荡脚本（若开启）
        if(this.enableWanderPatrol){
            if(!this.WanderScript){
                this.WanderScript = this.node.getComponent(AIWander) || this.node.addComponent(AIWander);
            }
            this.WanderScript.controller = this;
            this.WanderScript.move = this.MoveScript;
            this.WanderScript.stats = this.StatsScript;
            this.WanderScript.animation = this.AnimationScript;
            this.WanderScript.initUI();
            this.WanderScript.enabled = true;
        } else {
            if(this.WanderScript){
                this.WanderScript.enabled = false;
            }
        }
        // 重置后也根据当前英雄视野进行一次可见性设置
        // this._applyInitialVisibilityByFov();
    }
    

    update(dt: number) {
        // 如果正在执行攻击等不可打断的动作，则不进行追击逻辑
        if (this._isBusy ||!this.BrainScript || !this.MoveScript) {
             return;
         }

        // 优先处理出口靠拢阶段（不依赖NavMesh）
        if (this._approachExitActive && this._approachExitTarget) {
            this._updateApproachExit(dt);
            return;
        }

        switch (this._status) {
            case MonsterStatus.CHASE:
                // 追击：限频重算路径 + 平滑转向（追击当前攻击目标）
                this._chaseRecalcTimer += dt;
                const targetNode = this.BrainScript.attackTarget || this.BrainScript.getPlayerNode();
                if (targetNode) {
                    const targetPos = targetNode.worldPosition;
                    const needInitPath = (this as any)._chaseHasPath !== true;
                    const distSinceLast = Vec3.distance(this._lastChaseTarget, targetPos);
                    const timeOk = this._chaseRecalcTimer >= this._chaseRecalcMinInterval;
                    const distOk = distSinceLast >= this._chaseRecalcDist;

                    if (needInitPath || timeOk || distOk) {
                        this.MoveScript.moveTo(targetPos);
                        this._lastChaseTarget.set(targetPos);
                        this._chaseRecalcTimer = 0;
                        (this as any)._chaseHasPath = true;
                    } else {
                        // 在路径间隔内保持朝向目标，提升跟随观感
                        this.MoveScript.faceTargetSmooth(targetPos, dt);
                    }
                }

                if(!this.targetLoock){
                    this.targetLoock = true;
                }

                break;
            // 其他状态如果也需要每帧更新，可以加在这里
            default:
                break;
        }

        if(!this.isInit){
            this.countDown -= dt;
            if(this.countDown <= 0 && !this.isInit){
                this.StatsScript.chaseRange = this.chaseRange;
                this.isInit = true;
            }
        }
    }

    /**
     * 设置并切换怪物状态
     * @param status 要切换的状态
     */
    public setStatus(status: MonsterStatus) {
        // 如果正忙，则不允许切换到新状态（除非是死亡）
        if (this._isBusy && status !== MonsterStatus.DIE) {
            return;
        }

        // 避免重复设置相同的状态（但允许重复进入攻击来刷新动作）
        if (this._status === status && status !== MonsterStatus.ATTACK) {
            return;
        }

        this._status = status;

        switch (this._status) {
            // [IDLE] 停止移动，播放待机动画，允许大脑重新决策
            case MonsterStatus.IDLE:
                this.AnimationScript?.playIdleAnimation();
                this.MoveScript?.stop(); 
                this.targetLoock = false;
                break;
            // [APPROACH_EXIT] 进入靠拢出口阶段：实际移动逻辑在 _updateApproachExit 中
            case MonsterStatus.APPROACH_EXIT:
                this.AnimationScript?.playRunAnimation();
                // 实际移动在 update 的 _updateApproachExit 中执行
                break;
            // [CHASE] 追击：路径重算节流与平滑朝向在 update 中处理
            case MonsterStatus.CHASE:
                this.AnimationScript?.playRunAnimation();

                // 移动逻辑已移至update方法中，实时追踪当前攻击目标
                break;
            // [ATTACK] 攻击：加锁 -> 停止移动 -> 朝向目标 -> 播放攻击动画 -> 动画结束后回到 IDLE
            case MonsterStatus.ATTACK:
                this._isBusy = true; // 进入攻击状态，加锁！
                this.MoveScript?.stop(); // 停止移动

                // 朝向当前攻击目标（建筑或玩家）
                if (this.BrainScript && this.BrainScript.attackTarget) {
                    this.MoveScript?.faceTarget(this.BrainScript.attackTarget.worldPosition);
                }

                // 播放攻击动画，并在播放完毕后执行回调
                this.AnimationScript?.playAttackAnimation(() => {
                    this._isBusy = false; // 攻击完毕，解锁！
                    // 攻击结束后回到待机状态，让AI大脑重新决策
                    this.setStatus(MonsterStatus.IDLE);
                });
                break;
            // [DIE] 死亡：加锁 -> 播放死亡表现 -> 回收（或销毁）
            case MonsterStatus.DIE:
                if(this.StatsScript.preset === MonsterPreset.Elite){
                    // app.audioMgr.playEliteMonsterDeathClip(this.node);
                }else{                
                    app.audioMgr.playMonsterDeathClip(this.node);
                }
                // 模型变白动画（仅在开启变白相关效果时执行）
                // if (this.enableWhiteEffect) {
                //     const whiteNode = app.globalFunc.findChildByName(this.node, "jiangshinan001");
                //     if (whiteNode) {
                //         app.globalFunc.modelWhiteFlash(whiteNode,0.9);
                //     }
                // }
                
                this._isBusy = true; // 死亡是最终状态，加锁
                // this.monsterDieEffect();
                this.dropGoldController();

                this.AnimationScript?.playDeathAnimation(() => {
                    // 死亡动画播完后可以处理节点销毁等逻辑
                    this.recycle();
                });

                this.MoveScript?.stop();
                this.targetLoock = false;
                break;
        }
    }

    /**
     * @description: 获取怪物当前是否正忙于一个不可打断的动作
     * @returns {boolean}
     */
    public isBusy(): boolean {
        return this._isBusy;
    }

    /**
     * @description: 获取怪物当前的状态
     * @returns {MonsterStatus} 当前状态枚举
     */
    public getCurrentStatus(): MonsterStatus {
        return this._status;
    }

    // 巡逻移动方法已移除

    /**
     * 入口：开始洞口出口靠拢阶段（非导航移动），到达或超时后切回正常AI。
     */
    public beginApproachExit(exitWorldPos: Vec3): void {
        if (!exitWorldPos) return;
        this._approachExitTarget = exitWorldPos.clone();
        this._approachExitRemain = this._approachExitTimeout;
        this._approachExitActive = true;
        this.setStatus(MonsterStatus.APPROACH_EXIT);
    }

    /**处理靠拢出口阶段，直线移动 + 吸附接网*/
    private _updateApproachExit(dt: number): void {
        if (!this._approachExitTarget) { this._endApproachExit(); return; }

        // 1) 递减阶段剩余时间
        this._approachExitRemain -= dt;
        // 2) 计算当前到目标的方向与一步位移（不依赖导航）
        const current = this.node.getWorldPosition();
        const target = this._approachExitTarget;

        // 使用与 AIMove 相同的速度来源以保持统一手感
        const moveSpeed = this.StatsScript ? this.StatsScript.moveSpeed : (this.MoveScript ? this.MoveScript.speed : 3);

        const dir = new Vec3(target.x - current.x, 0, target.z - current.z);
        const dist = dir.length();
        if (dist > 0.001) {
            dir.normalize();
            const step = Math.min(dist, moveSpeed * dt);
            const next = new Vec3(current.x + dir.x * step, current.y, current.z + dir.z * step);
            this.node.setWorldPosition(next);
        }

        // 3) 接网判定：以 navmesh 最近点为准（吸附到最近可行走面）
        // @ts-ignore
        const closest = app.combatData?.navMeshMgr?.getClosestPoint(target) || target;
        const dToNav = Vec3.distance(this.node.getWorldPosition(), closest);
        const nearNav = dToNav <= 0.5; // 接网阈值

        if (nearNav || this._approachExitRemain <= 0) {
            // 4) 吸附+退出阶段：
            // 将单位吸附到网格最近点，确保落在可行走面
            // 仅当closest存在时
            if (closest) {
                this.node.setWorldPosition(closest);
            }
            this._endApproachExit();
            // 5) 切回正常AI：进入追击
            this.setStatus(MonsterStatus.CHASE);
        }
    }

    private _endApproachExit(): void {
        this._approachExitActive = false;
        this._approachExitTarget = null;
        this._approachExitRemain = 0;
    }

    /**怪物死亡*/
    public die(code: string,damage: number) {
        if(code === this.node.uuid){
            /**死亡状态*/
            this.setStatus(MonsterStatus.DIE);

            const targetMap = app.combatData.enemyMap;
            const node = targetMap.get(code);
            if (node) {
                targetMap.delete(code);
            }

            // this.dropExpController();
            // app.notification.off(AppEventType.GAME_MONSTER_KILL,this.die,this)
        }
    }

    //怪物死亡回收
    recycle() {
        this._isBusy = false;

        this.node.active = false;
        this.setStatus(MonsterStatus.IDLE);

        // 从 enemyMap 中移除（使用反向索引优化的方法）
        app.combatData.removeEnemy(this.node.uuid);

        // 使用缓存的 GameController（避免频繁 getComponent）
        if (!this._gameController) {
            this._gameController = app.commonModel.controller?.getComponent(GameController);
        }
        const script = this._gameController;

        if(this.StatsScript.dropRewardOnDeath){
            // 掉落奖励的怪物也应该回收，而不是销毁（避免对象池耗尽）
            // this.node.destroy(); // ❌ 不要销毁节点！
        }

        // ✅ 根据怪物类型放回对应的对象池
        const nodeName = this.node.name;

        if (nodeName.includes('elite')) {
            // 精英怪物放回精英池
            script.elitePool?.put(this.node);
        } else if (nodeName.includes('enemy_3')) {
            // zombie_2 放回 zombie2Pool（enemy_3 对应 zombie_2PrefabPath）
            script.zombie2Pool?.put(this.node);
        } else if (nodeName.includes('enemy_1')) {
            // zombie_3 放回 zombie3Pool（enemy_1 对应 zombie_3PrefabPath）
            script.zombie3Pool?.put(this.node);
        } else {
            // zombie_1 或其他普通怪物放回 monsterPool（enemy_2 对应 zombie_1PrefabPath）
            script.monsterPool?.put(this.node);
        }
    }


    /** 出口靠拢阶段：不允许被锁定（供HeroBattle判定） */
    public canBeLocked(): boolean {
        return !this._approachExitActive;
    }

    // 获取随机偏移坐标（用于散落效果）
    private getRandomOffsetPosition(origin: Vec3): Vec3 {
        const offsetRange = 0.5; // 控制散布半径

        const offsetX = (Math.random() - 0.5) * 2 * offsetRange;
        const offsetZ = (Math.random() - 0.5) * 2 * offsetRange;

        return new Vec3(origin.x + offsetX, origin.y, origin.z + offsetZ);
    }

    /**怪物死亡特效*/
    public async monsterDieEffect() {
        this.node.active = false;
		// 记录当前位置与旋转，避免回收后取值异常
		const worldPos = this.node.getChildByName('damagePos').getWorldPosition();
		const worldRot = this.node.getChildByName('damagePos').getWorldRotation();

		// 生成命中特效并播放，结束后回收
		const effect = await app.effectManager.spawn('VFX_Character_siwang');
		app.combatData.sceneNodeSave.addChild(effect);
		effect.setWorldPosition(worldPos);
		effect.setWorldRotation(worldRot);
		effect.active = true;

		const particles = effect.getComponentsInChildren(ParticleSystem);
		if (particles && particles.length > 0) {
			let maxDurationSec = 0.1;
			for (const ps of particles) {
				if (!ps) continue;
				ps.play();
				maxDurationSec = Math.max(maxDurationSec, Math.max(0.1, ps.duration));
			}
			const recycleDelayMs = Math.ceil(maxDurationSec * 1000);
			setTimeout(() => {
				app.effectManager.recycle('VFX_Character_siwang', effect);
                this.recycle();
			}, recycleDelayMs);
		} else {
			// 兜底：无粒子组件时按 1s 延迟回收
			setTimeout(() => {
				app.effectManager.recycle('VFX_Character_siwang', effect);
                this.recycle();
			}, 1000);
		}
    }

    /**怪物死亡掉落金币*/
    public async dropGoldController() {
        // 怪物死亡位置
        const deathPos = this.node.getWorldPosition();

        // 生成金币
        const gold = await app.effectManager.spawn('gold');
        app.combatData.sceneNodeSave.addChild(gold);
        gold.active = true;

        //旋转动画节点
        const rotationParticle = gold.getChildByName('jinBi');

        // 设置金币起始位置（在怪物位置上方，制造向上抛出的效果）
        const startHeight = 1.5; // 起始高度（向上抛出）
        const startPos = new Vec3(deathPos.x, deathPos.y + startHeight, deathPos.z);
        gold.setWorldPosition(startPos);

        // 计算随机落点（半径1.5范围内）
        const dropRadius = 1.5;
        const randomAngle = Math.random() * Math.PI * 2; // 随机角度
        const randomDist = Math.random() * dropRadius; // 随机距离
        const targetPos = new Vec3(
            deathPos.x + Math.cos(randomAngle) * randomDist,
            deathPos.y, // 地面高度
            deathPos.z + Math.sin(randomAngle) * randomDist
        );

        // 初始化金币脚本并执行抛物线掉落（传入旋转节点）
        const script = gold.getComponent(GoldCoin);
        script.initUI();
        script.dropWithParabola(targetPos, rotationParticle);
    }
}


