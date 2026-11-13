import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { Color, Sprite } from 'cc';
import { AppEventType } from '../../../appEventType';
import { BossBrain } from './bossBrain';
import { EliteBrain } from './eliteBrain';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType, BattleWavePopulation } from '../../battle/systems/unitRegistrySystem';
import { EnemyBrain } from './enemyBrain';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { enemySkillFactory } from './enemySkillFactory';
import { getBrideSkillProgress } from '../../battle/systems/spawn/monsterEcology';
import { NeutralBrain } from './neutralBrain';
import { SummonBrain } from './summonBrain';
import { UnitAnimation } from './unitAnimation';
import { UnitAttackBase } from './unitAttackBase';
import { UnitBrainBase } from './unitBrainBase';
import { UnitMeleeAttack } from './unitMeleeAttack';
import { UnitMove } from './unitMove';
import { UnitRangedAttack } from './unitRangedAttack';
import { UnitStatus } from './unitStatus';
import { UnitStats } from './unitStats';
import { EffectPlayAnim } from '../../common/effectPlayAnim';
import { EnemyRampageEffect } from '../../battle/ui/enemyRampageEffect';
import type { EnemySpawnScaling } from '../../battle/systems/spawn/enemyStageBalance';

const { ccclass } = _decorator;

/** 单位初始化数据 */
export interface UnitInitData {
    /** 本次出生对应的单波计数器，不进入普通单位存档。 */
    wavePopulation?: BattleWavePopulation;
    /** 出生时确定的各技能等级 */
    bossSkillLevels?: Record<string, number>;
    /** 全局技能间隔的基础最小秒数 */
    bossSkillIntervalMin?: number;
    /** 全局技能间隔的基础最大秒数 */
    bossSkillIntervalMax?: number;
    /** 全局技能间隔的最小下限 */
    bossSkillIntervalMinimum?: number;
    /** 按Boss等级索引的非递增倍率，末档延用 */
    bossSkillIntervalMultipliers?: number[];
    /** 减速基础抗性百分比，未配置为零 */
    slowResistancePct?: number;
    /** 眩晕基础抗性百分比，未配置为零 */
    stunResistancePct?: number;
    /** 冻结基础抗性百分比，未配置为零 */
    freezeResistancePct?: number;
    /** 是否为月升后额外生成的狼，出生移速固定读取玩家当前移速的倍率 */
    isMoonriseWolf?: boolean;
    /** 出生时锁定的半场倍率，用于保存与恢复，属性已在生成入口应用。 */
    spawnScaling?: Readonly<EnemySpawnScaling>;
    /** 配表普通波来源，召唤及特殊事件不设置；实际初始化时据此选择倍率。 */
    normalWaveKind?: 'normal' | 'cluster';
    /** 地图显式配置的首领阶段等级，不记录账号遭遇次数。 */
    bossLevel?: number;
    /** 第一关首领使用新增的入门技能等级，随出生数据保留。 */
    isFirstMapBoss?: boolean;
    /** 单位对象池键 */
    key: string;
    /** 单位名称 */
    name: string;
    /** 单位类型 */
    unitType: string;
    /** 基础倍率 */
    baseMultiplier?: number;
    /** 友军骷髅兵出生时继承的每秒自然回血量 */
    naturalHpRegen?: number;
    /** 配表默认阵营 */
    campId?: number;
    /** 运行时覆盖阵营 */
    runtimeCampId?: number;
    /** 是否启用玩家兜底目标 */
    useHeroFallback?: boolean;
    /** 运行时覆盖单位大脑类型 */
    brainTypeOverride?: string;
    /** 是否允许复活时被秒杀 */
    canBeExecuted?: boolean;
    /** 经验掉落倍率 */
    experienceDropMultiplier: number;
    /** GM 靶场锁血 */
    gmLockHp?: boolean;
    /** 是否不参与主关卡胜利判定 */
    excludeFromVictoryCondition?: boolean;
    /** GM 追加 Boss 不触发波次死亡结算和自动施法停止 */
    skipBossDeathSettlement?: boolean;
    /** 本次生成绑定的局内精英任务实例编号 */
    battleQuestInstanceId?: number;
    /** 中立任务士兵不参与索敌或受击 */
    untargetable?: boolean;
    /** Boss 是否出生即追击，关闭时等待玩家攻击后激活 */
    hatred?: boolean;
    /** 存档恢复使用的怪物配置编号 */
    battleEnemyId?: number;
    /** 波次生成来源，支线与独立生成目标没有此字段 */
    battleSpawnWave?: number;
    /** 来源波次内的怪物配置下标 */
    battleSpawnEntryIndex?: number;
    /** 第一关最后一只配表精英，死亡后进入关卡胜利拾取流程 */
    isStageVictoryElite?: boolean;
    /** 其他单位配置字段 */
    [key: string]: unknown;
}

/** 单位大脑映射 */
const UNIT_BRAIN_MAP: Record<string, new () => UnitBrainBase> = {
    boss: BossBrain,
    elites: EliteBrain,
    enemy: EnemyBrain,
    neutral: NeutralBrain,
    summon: SummonBrain,
};

/** 单位默认阵营映射 */
const UNIT_DEFAULT_CAMP_MAP: Record<string, number> = {
    hero: 1,
    boss: 2,
    enemy: 2,
    elites: 2,
    neutral: 3,
};

/**
 * UnitController - 通用单位控制器
 *
 * 用途
 * - 协调单位的移动、动画、AI 决策；
 * - 维护待机、追击、攻击、死亡等基础状态；
 * - 作为通用战斗单位入口，统一挂接数值、移动、攻击与大脑组件。
 */
@ccclass('UnitController')
export class UnitController extends BaseWindow {
    /** 自爆怪出生时按玩家当前移速的九成追速，沿用常规基础移速上限。 */
    private readonly _selfDestructPlayerSpeedMultiplier = 0.9;
    /** 关卡全局难度倍率每增加一时增加的抗性百分点 */
    private static readonly DEBUFF_RESISTANCE_PER_DIFFICULTY = 10;
    /** 本次出生的控制抗性缓存，命中时直接读取 */
    private _debuffResistance = { slow: 0, stun: 0, freeze: 0 };
    /** 临时完全免疫控制的技能来源，独立撤销且不覆盖基础抗性 */
    private _debuffImmunitySources = new Set<object>();
    /** 单位死亡灰烬特效对象池键 */
    private readonly _deathGrayEffectPoolKey: string = 'ashes';

    /** 单位死亡灰烬特效世界坐标缓存 */
    private _deathGrayEffectWorldPosition: Vec3 = new Vec3();

    /** 单位身体锚点缓存 */
    private _bodyAnchorNode: Node = null;

    /** 单位大脑组件缓存 */
    private _unitBrainComponentMap: Map<string, UnitBrainBase> = new Map();

    /** 近战攻击组件缓存 */
    private _meleeAttackComponent: UnitMeleeAttack = null;

    /** 远程攻击组件缓存 */
    private _rangedAttackComponent: UnitRangedAttack = null;

    /** 当前出生是否已应用狂暴，避免重复乘算 */
    private _isRampaging = false;
    /** 当前出生的狂暴特效，未加载或已回收时为空 */
    private _rampageEffect: EnemyRampageEffect = null;

    /** 单位配置数据 */
    public unitData: UnitInitData = null;

    /** 动画脚本 */
    public unitAnimation: UnitAnimation = null;

    /** 移动脚本 */
    public unitMove: UnitMove = null;

    /** AI 决策脚本 */
    public unitBrain: UnitBrainBase = null;

    /** 数值脚本 */
    public unitStats: UnitStats = null;

    /** 攻击脚本 */
    public unitAttack: UnitAttackBase = null;

    /** 当前状态 */
    private _status: UnitStatus = null;

    /** 行为锁 */
    private _isBusy: boolean = false;

    /** 敌方技能行为锁计数 */
    private _enemySkillBehaviorLockCount: number = 0;

    /** 敌方技能首次加锁前的忙碌状态 */
    private _enemySkillBehaviorPreviousBusyState: boolean = false;

    /** 当前是否正在执行普通攻击 */
    private _isNormalAttacking: boolean = false;

    /** 重生次数 */
    public respawnCount: number = 0;

    /** 是否发现目标 */
    public targetLoock: boolean = false;

    /** 单位唯一编号 */
    private _unitId: number = 0;

    /** 数值基数 */
    public baseMultiplier: number = 1;

    /** 当前阵营编号 */
    private _campId: number = 0;

    /** 当前注册桶类型 */
    private _registeredUnitType: BattleUnitType = BattleUnitType.ENEMY;

    /** 当前单位表现是否因离屏裁剪而暂停 */
    private _isVisualCulled: boolean = false;

    constructor() {
        super();
        this.views['enemyAnim'] = null;
        this.views['body'] = null;
    }

    public initUI(data?: UnitInitData) {
        super.initUI();
        this.addListener(data);
    }

    /** 初始化各项脚本 */
    public addListener(data?: UnitInitData) {
        this.unitData = this.buildSpawnData(data);
        data = this.unitData;
        this.baseMultiplier = this.readBaseMultiplier(data);
        this._campId = this.readCampId(data);
        this.initializeDebuffResistance();
        this._registeredUnitType = this.resolveRegisteredUnitType();
        this.cacheBodyAnchorNode();

        this.respawnCount += 1;
        this._isRampaging = false;
        this.node.active = true;
        this.setVisualCulled(false);
        this.targetLoock = false;
        this._isBusy = false;
        this._isNormalAttacking = false;
        this._status = null;

        if (this.unitStats === null) {
            this.unitStats = this.getComponent(UnitStats) || this.node.addComponent(UnitStats);
        }
        this.unitStats.unitController = this;

        if (this.unitAnimation === null) {
            this.unitAnimation = this.views['enemyAnim'].getComponent(UnitAnimation) || this.views['enemyAnim'].addComponent(UnitAnimation);
        }
        this.unitAnimation.unitStats = this.unitStats;
        this.unitAnimation.unitController = this;

        this.unitBrain = this._resolveUnitBrainComponent();
        this.unitBrain.unitController = this;
        this.unitBrain.unitStats = this.unitStats;
        this.unitAnimation.unitBrain = this.unitBrain;

        if (this.unitMove === null) {
            this.unitMove = this.getComponent(UnitMove) || this.node.addComponent(UnitMove);
        }
        this.unitMove.unitStats = this.unitStats;

        this.unitAttack = this._resolveUnitAttackComponent();
        this.unitAttack.setupAttackContext(this, this.unitStats, this.unitBrain);
        this.unitAttack.initUI();
        
        this.unitStats.initUI();
        this.unitBrain.initUI();
        // 中立大脑在转化时会停用，再次从池中生成时恢复待机。
        if (this.unitBrain instanceof NeutralBrain) this.unitBrain.enabled = true;
        this.initializePassiveSkills();
        this.resetEnemySkillBehaviorLock();
        this.unitMove.initUI();
        this.unitAnimation.initUI();
        this.registerUnit();

        // 任务和套装共用901对象池，每次生成重置阵营光色。
        if (this.unitData.key === 'enemy_melee_901') {
            this.node.getChildByName('enemy').getChildByName('light').getComponent(Sprite).color =
                this._campId === 1 ? new Color(53, 182, 255, 156) : Color.WHITE;
        }

        this.setStatus(UnitStatus.IDLE);
        if (this._campId === 2) {
            if (app.combatData.isEnemyRampage) this.enterRampage();
            if (this.unitData.isMoonriseWolf) {
                this.showRampageEffect().catch(error => {
                    console.error('[UnitController] 月升狼群强化特效加载失败', error);
                });
            }
            if (app.combatData.isEnemyRetreating) this.fleeFromHero();
        }
    }

    /** 读取未叠加狂暴的基础系数，供存档和召唤物继承 */
    public get originalBaseMultiplier() {
        return this._isRampaging ? this.baseMultiplier / 10 : this.baseMultiplier;
    }

    /** 第二关起敌方生命、攻击、护甲提高百分之八，不写入出生倍率存档以免续关重复叠加 */
    public get stageAttributeMultiplier() {
        return this.campId === 2 && app.combatData.mapId > 1 ? 1.08 : 1;
    }

    /** 仅现有及后续生成的首领、精英进入狂暴 */
    public enterRampage() {
        if (this.unitType !== 'boss' && this.unitType !== 'elites') return;
        if (this._isRampaging || this.unitStats.isDead) return;
        this._isRampaging = true;
        this.baseMultiplier *= 10;
        this.unitStats.applyRampageMultiplier();
        this.showRampageEffect().catch(error => {
            console.error('[UnitController] 狂暴特效加载失败', error);
        });
    }

    /** 异步创建特效时隔离单位死亡、对象池复用及战斗切换 */
    private async showRampageEffect() {
        /** 本次单位出生版本 */
        const version = this.respawnCount;
        /** 本次特效所属对象池 */
        const pool = app.objectPoolManager;
        /** 本次特效所属战斗 */
        const registry = app.combatData.unitRegistrySystem;
        /** 动态跟随身体挂点的狂暴特效节点 */
        const effectNode = await pool.spawnAndInit('rampage', { target: this.views['body'] }, app.combatData.worldRoot.uiRoot);
        /** 特效跟随脚本 */
        const effect = pool.getCachedScript<EnemyRampageEffect>(effectNode);
        if (!this.node.isValid || version !== this.respawnCount || this.unitStats.isDead
            || !this.node.activeInHierarchy || registry !== app.combatData.unitRegistrySystem) {
            effect.recycleSelf();
            return;
        }
        this._rampageEffect = effect;
    }

    /** 死亡或回收时立即释放强化表现 */
    public recycleRampageEffect() {
        if (this._rampageEffect !== null) {
            this._rampageEffect.recycleSelf();
            this._rampageEffect = null;
        }
    }

    /** 胜利时终止攻击与技能，交由统一移动系统持续远离玩家 */
    public fleeFromHero() {
        this._isNormalAttacking = false;
        this.cancelEnemySkills();
        this.unitBrain.onRecycle();
        this._isBusy = false;
        this.unitMove.setLocalFlowNavigationEnabled(false);
        this.unitMove.moveTo(this.node.worldPosition);
        this.unitAnimation.playRunAnimation();
    }

    /** 实际出生时从未强化的配置构建独立属性，不修改配置缓存或存档倍率。 */
    private buildSpawnData(data: UnitInitData) {
        if (data.battleEnemyId !== undefined) {
            /** 对象池排队结束后才锁定倍率，恢复目标保留存档中的出生倍率。 */
            const scaling = data.spawnScaling === undefined
                ? app.combatData.enemySpawnSystems.getSpawnScaling(data.unitType, data.normalWaveKind, data.battleEnemyId) : data.spawnScaling;
            data = { ...data, spawnScaling: scaling,
                health: Number(data.health) * scaling.health, attack: Number(data.attack) * scaling.attack,
                armor: Number(data.armor) * scaling.armor, speed: Number(data.speed) * scaling.speed,
                experienceDropMultiplier: data.experienceDropMultiplier * scaling.experience };
        }
        if (data.unitType === 'boss' && data.battleEnemyId === 301) {
            /** 首领强度由当前地图配置决定，重试、读档和GM生成采用同一档位。 */
            const progress = getBrideSkillProgress(data.bossLevel);
            data = { ...data, useSkill: progress.skills, barrageLevel: progress.barrageLevel };
        }
        /** 节点字段沿用源表的普通数值数组，例如bossSkill101Levels，不增加嵌套JSON解析。 */
        const upgradeFields = data.unitType === 'boss' ? Object.keys(data).filter(key => /^bossSkill[1-9]\d*Levels$/.test(key)) : [];
        if (upgradeFields.length > 0) {
            if (!Number.isSafeInteger(data.bossLevel) || data.bossLevel < 1) {
                throw new Error('[UnitController] 配置技能升级节点时必须提供有效Boss等级');
            }
            /** 当前出生独立技能池，不能修改原表或存档中的数组 */
            const skills = (data.useSkill as number[]).slice();
            /** 按各技能节点确定的等级 */
            const levels: Record<string, number> = {};
            for (const field of upgradeFields) {
                /** 从字段名取得技能编号 */
                const skillId = field.slice(9, -6);
                /** 当前技能从解锁到各等级的难度节点 */
                const nodes = data[field] as number[];
                if (!Array.isArray(nodes) || nodes.length === 0
                    || nodes.some((value, index) => !Number.isSafeInteger(value) || value < 1
                        || (index > 0 && value <= nodes[index - 1]))) {
                    throw new Error('[UnitController] Boss技能升级节点必须为递增正整数: skillId=' + skillId);
                }
                /** 本次难度已达到的等级，零表示未解锁 */
                const level = nodes.filter(value => data.bossLevel >= value).length;
                /** 原技能池中的位置 */
                const index = skills.indexOf(Number(skillId));
                if (level === 0) {
                    if (index >= 0) skills.splice(index, 1);
                } else {
                    if (index < 0) skills.push(Number(skillId));
                    levels[skillId] = level;
                    if (data.battleEnemyId === 301 && (skillId === '101' || skillId === '108')) {
                        // 两项技能新增入门一级，第二关起沿用原效果，原强化节点保持不变。
                        levels[skillId] = data.isFirstMapBoss === true ? 1 : level + 1;
                    }
                }
            }
            data = { ...data, useSkill: skills, bossSkillLevels: levels };
        }
        if ((data.behaviorType === 'wolf' || data.flying === true || data.battleEnemyId === 152) && data.runtimeCampId === 2) {
            /** 出生帧玩家当前移速，避免对象池排队时读取过时数值。 */
            const hero = app.combatData.heroData.stats;
            /** 启动时已校验和缓存的远端游戏规则。 */
            const rules = app.gameRulesConfig;
            /** 普通狼和飞龙保留原倍率，自爆怪使用独立九成倍率，均在出生时锁定。 */
            let speed: number;
            if (data.isMoonriseWolf) {
                speed = hero.speed * rules.moonriseWolfPlayerSpeedMultiplier;
            } else {
                /** 自爆怪独立追速比例，不改变狼与飞龙配置。 */
                const playerSpeedMultiplier = data.battleEnemyId === 152 ? this._selfDestructPlayerSpeedMultiplier : rules.wolfPlayerSpeedMultiplier;
                speed = Math.min(hero.speed * playerSpeedMultiplier,
                    hero.baseSpeed * rules.chasePlayerBaseSpeedLimitMultiplier);
            }
            data = { ...data, speed };
        }
        return data;
    }

    /** 玩家攻击时激活 Boss 仇恨，静止靶场等其他大脑保持原行为 */
    public activateBossHatredByPlayerAttack(casterNode: Node | undefined) {
        if (app.combatData.isEnemyRetreating) return;
        if (this.unitBrain instanceof BossBrain) {
            this.unitBrain.activateHatredByPlayerAttack(casterNode);
        }
    }

    /** 保存当前仇恨状态，普通精英不参与独立存档 */
    public getSaveHatred() {
        return this.unitBrain instanceof BossBrain ? this.unitBrain.hasHatred : true;
    }

    /** 注册单位运行时 */
    private registerUnit() {
        const runtime = app.combatData.unitRegistrySystem.registerUnit(
            this.node,
            this._registeredUnitType,
            this._campId,
            this,
            this.unitStats,
            this.unitMove,
            this.views['body'],
            this.unitData.wavePopulation,
        );
        this._unitId = runtime.unitId;
        this.unitMove.bindUnitRuntime(runtime);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /**
     * 设置并切换单位状态
     * @param status 要切换的状态
     */
    public setStatus(status: UnitStatus) {
        if (this._isBusy) {
            if (status !== UnitStatus.DIE) {
                return;
            }
        }

        if (this._status === status) {
            if (status === UnitStatus.CHASE) {
                this.unitMove.moveToAttackRange(this.unitBrain.attackTargetPosition, this.unitStats.attackRange);
            }
            if (status !== UnitStatus.ATTACK) {
                return;
            }
        }

        this._status = status;

        switch (this._status) {
            case UnitStatus.IDLE:
                this.unitAnimation.playIdleAnimation();
                this.unitMove.stop();
                this.targetLoock = false;
                break;
            case UnitStatus.CHASE:
                this.unitMove.moveToAttackRange(this.unitBrain.attackTargetPosition, this.unitStats.attackRange);
                this.unitAnimation.playRunAnimation();
                this.targetLoock = true;
                break;
            case UnitStatus.ATTACK: {
                this._isBusy = true;
                this._isNormalAttacking = true;
                this.unitMove.stop();

                this.unitMove.faceTarget(this.unitBrain.attackTargetPosition);

                this.unitAnimation.playAttackAnimation(() => {
                    if (!this._isNormalAttacking) {
                        return;
                    }
                    this._isNormalAttacking = false;
                    this._isBusy = false;
                    this.setStatus(UnitStatus.IDLE);
                });
                break;
            }
            case UnitStatus.DIE:
                this._isBusy = true;
                this.unitMove.stop();
                this.targetLoock = false;
                this.unitAnimation.playIdleAnimation();
                this._bodyAnchorNode.getWorldPosition(this._deathGrayEffectWorldPosition);
                /** 单位死亡时的左右朝向缩放 */
                const unitFacingScaleX = this.node.getChildByName('enemy').scale.x;
                /** 灰烬特效水平缩放 */
                const deathGrayEffectScaleX = unitFacingScaleX < 0 ? -1 : 1;
                /** 死亡灰烬特效生成任务 */
                const deathGrayEffectSpawnTask = this.spawnDeathGrayEffect(
                    this._deathGrayEffectWorldPosition.clone(),
                    deathGrayEffectScaleX,
                );
                this.unitAnimation.playDeathOutAnimation(async () => {
                    await deathGrayEffectSpawnTask;
                    this.recycle();
                });
                break;
        }
    }

    /** 移动到指定位置附近，供召唤物跟随玩家时使用。 */
    public moveToPosition(targetWorldPosition: Vec3, stopDistance: number) {
        if (this._isBusy) return;
        if (this._status !== UnitStatus.CHASE) {
            this._status = UnitStatus.CHASE;
            this.unitAnimation.playRunAnimation();
        }
        this.targetLoock = false;
        this.unitMove.moveToAttackRange(targetWorldPosition, stopDistance);
    }

    /** 获取当前是否处于不可打断状态 */
    public isBusy(): boolean {
        return this._isBusy;
    }

    /** 主动技能锁定期间禁止普通怪群分离干扰技能位移 */
    public get isEnemySkillBehaviorLocked() {
        return this._enemySkillBehaviorLockCount > 0;
    }

    /** 叠加敌方技能行为锁 */
    public lockEnemySkillBehavior() {
        if (this._enemySkillBehaviorLockCount === 0) {
            this._enemySkillBehaviorPreviousBusyState = this._isBusy;
        }
        this._enemySkillBehaviorLockCount += 1;
        this._isBusy = true;
    }

    /** 释放一层敌方技能行为锁并返回当前忙碌状态 */
    public unlockEnemySkillBehavior() {
        if (this._enemySkillBehaviorLockCount <= 0) {
            throw new Error(`[UnitController] 敌方技能行为锁计数非法: unit=${this.unitData.name}`);
        }
        this._enemySkillBehaviorLockCount -= 1;
        if (this._enemySkillBehaviorLockCount > 0) {
            return true;
        }
        this._isBusy = this._enemySkillBehaviorPreviousBusyState;
        this._enemySkillBehaviorPreviousBusyState = false;
        return this._isBusy;
    }

    /** 获取当前状态 */
    public getCurrentStatus(): UnitStatus {
        return this._status;
    }

    /** 设置单位表现节点的离屏裁剪状态 */
    public setVisualCulled(isVisualCulled: boolean) {
        if (this._isVisualCulled === isVisualCulled) {
            return;
        }
        this._isVisualCulled = isVisualCulled;
        this.views['enemyAnim'].active = !isVisualCulled;
    }

    /** 当前单位表现是否因离屏而暂停 */
    public get isVisualCulled() {
        return this._isVisualCulled;
    }

    /** 眩晕时取消普通攻击并强制进入待机状态 */
    public forceStunIdleState() {
        if (this._status === UnitStatus.DIE) {
            return;
        }
        if (this._isNormalAttacking) {
            this._isNormalAttacking = false;
            this._isBusy = false;
            this.unitAnimation.cancelAttackAnimation();
        }
        this.unitMove.stop();
        if (this._isBusy) {
            return;
        }
        if (this._status === UnitStatus.IDLE) {
            return;
        }
        this._status = UnitStatus.IDLE;
        this.unitAnimation.playIdleAnimation();
        this.targetLoock = false;
    }

    /** 强制取消 AI 当前行为并进入待机状态 */
    public forceAiIdleState() {
        if (this._status === UnitStatus.DIE) {
            return;
        }
        if (this._isNormalAttacking) {
            this._isNormalAttacking = false;
            this._isBusy = false;
            this.unitAnimation.cancelAttackAnimation();
        }
        this.unitMove.stop();
        if (this._isBusy) {
            return;
        }
        if (this._status === UnitStatus.IDLE) {
            return;
        }
        this._status = UnitStatus.IDLE;
        this.unitAnimation.playIdleAnimation();
        this.targetLoock = false;
    }

    /** 按当前状态刷新动画表现 */
    public refreshCurrentStatusAnimation() {
        switch (this._status) {
            case UnitStatus.IDLE:
                this.unitAnimation.playIdleAnimation();
                return;
            case UnitStatus.CHASE:
                this.unitAnimation.playRunAnimation();
                return;
            case UnitStatus.DIE:
                return;
        }
    }

    /** 获取当前阵营编号 */
    public get campId(): number {
        return this._campId;
    }

    /** 获取当前单位类型 */
    public get unitType(): string {
        return this.readUnitType();
    }

    /** 获取当前注册桶类型 */
    public get registeredUnitType(): BattleUnitType {
        return this._registeredUnitType;
    }

    /** 被动通过同一技能工厂装配，普通怪、精英与首领均可持有。 */
    private initializePassiveSkills() {
        /** 未持有技能的基础单位不需要读取技能定义 */
        const ids = this.unitData.useSkill as number[];
        if (ids === undefined) return;
        for (const id of ids) {
            /** 主动技能仍由对应大脑加载与调度 */
            const definition = enemySkillFactory.getEnemySkillDefinition(id, 'UnitController');
            if (definition.activationType !== 'PASSIVE') continue;
            enemySkillFactory.createEnemySkillRuntimeComponent(this.node, definition).initUI();
        }
    }

    /** 按出生时的关卡难度计算抗性，对象池复用时重新计算 */
    private initializeDebuffResistance() {
        this._debuffImmunitySources.clear();
        /** 仅敌对阵营叠加关卡难度抗性 */
        const difficulty = this._campId === 2
            ? app.dataConfig.getTable<Record<string, { controlDifficultyMultiplier: number }>>('mapData')[String(
                app.combatData.isEndlessMode ? app.combatData.endlessRewardMapId : app.combatData.mapId)].controlDifficultyMultiplier
            : 1;
        if (!Number.isFinite(difficulty) || difficulty <= 0) {
            throw new Error(`[UnitController] 控制抗性难度倍率非法: difficulty=${difficulty}`);
        }
        /** 关卡难度带来的抗性百分点 */
        const difficultyResistance = Math.max(0, difficulty - 1) * UnitController.DEBUFF_RESISTANCE_PER_DIFFICULTY;
        for (const effectKey of ['slow', 'stun', 'freeze'] as const) {
            /** 单位可选配置的对应基础抗性，省略表示零抗性 */
            const configured = this.unitData[`${effectKey}ResistancePct`];
            /** 本次出生使用的基础抗性 */
            const baseResistance = configured === undefined ? 0 : configured;
            if (typeof baseResistance !== 'number' || !Number.isFinite(baseResistance) || baseResistance < 0 || baseResistance > 100) {
                throw new Error(`[UnitController] 控制抗性必须在0到100之间: effectKey=${effectKey}, value=${baseResistance}`);
            }
            this._debuffResistance[effectKey] = Math.min(100, baseResistance + difficultyResistance);
        }
    }

    /** 读取对应控制效果的最终抗性百分比 */
    public getDebuffResistance(effectKey: 'slow' | 'stun' | 'freeze') {
        return this._debuffImmunitySources.size > 0 ? 100 : this._debuffResistance[effectKey];
    }

    /** 按技能来源启用或撤销临时百分之百控制抗性 */
    public setDebuffImmunity(source: object, isEnabled: boolean) {
        if (isEnabled) this._debuffImmunitySources.add(source);
        else this._debuffImmunitySources.delete(source);
    }

    /** 硬控生效时只打断正在施放的主动技能，保留被动效果 */
    public interruptEnemySkills() {
        /** 当前节点持有的敌方技能组件 */
        const skills = this.node.getComponents(BaseEnemySkill);
        for (const skill of skills) {
            if (skill.isCasting) skill.cancelSkill();
        }
    }

    /** 回收时统一取消技能，避免依赖某种怪物大脑。 */
    private cancelEnemySkills() {
        /** 当前节点拥有的全部敌方技能组件 */
        const skills = this.node.getComponents(BaseEnemySkill);
        for (const skill of skills) skill.cancelSkill();
    }

    /** 停用节点时先取消技能，确保退出战斗销毁组件前完成收尾。 */
    protected onDisable() {
        this.cancelEnemySkills();
    }

    /** 单位死亡 */
    public die(isSelfDestruct = false) {
        if (isSelfDestruct) {
            this.recycle();
            return;
        }
        this.setStatus(UnitStatus.DIE);
    }

    /** 执行一次攻击 */
    public executeAttack() {
        if (app.combatData.isEnemyRetreating && this._campId === 2) return;
        if (app.combatData.battleEffectSystem.isUnitHardControlled(this.node)) {
            return;
        }
        this.unitAttack.executeAttack();
    }

    /** 傀儡转化时切换阵营和大脑，重新登记索敌与空间索引 */
    public convertToPlayerSummon() {
        /** 转化前的生命，切换大脑不恢复受损生命 */
        const hp = this.unitStats.currentHp;
        /** 保留出生属性，取消任务回收标记 */
        const data = { ...this.unitData, runtimeCampId: 1, brainTypeOverride: 'summon', untargetable: false };
        delete data.battleQuestInstanceId;
        this.unitMove.stop();
        this.unitBrain.onRecycle();
        this.unitBrain.enabled = false;
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        this.initUI(data);
        this.unitStats.currentHp = hp;
    }

    /** 单位回收 */
    public recycle() {
        // 任务目标回收属于已知生命周期事件，普通怪物没有任务实例标记。
        if (this.unitData.battleQuestInstanceId !== undefined) {
            app.combatData.commonBattleHUD.removeTargetIndicator(this.node);
            app.notification.emit(AppEventType.BATTLE_QUEST_TARGET_RECYCLED, this.unitData.battleQuestInstanceId);
        }
        this.unitMove.stop();
        this.cancelEnemySkills();
        this.unitBrain.onRecycle();
        this.unitStats.recycleHpUi();
        this.recycleRampageEffect();
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        app.objectPoolManager.recycle(this.readPoolKey(), this.node);
        this._unitId = 0;
        this.targetLoock = false;
        this._isBusy = false;
        this._isNormalAttacking = false;
        this.resetEnemySkillBehaviorLock();
        this.setVisualCulled(false);
        this._status = UnitStatus.IDLE;
    }

    /** 在身体锚点位置播放单位死亡灰烬特效 */
    private async spawnDeathGrayEffect(spawnWorldPosition: Vec3, scaleX: number) {
        /** 单位死亡灰烬特效节点 */
        const effectNode = await app.objectPoolManager.spawnAndInit(
            this._deathGrayEffectPoolKey,
            {
                poolKey: this._deathGrayEffectPoolKey,
                autoRecycleOnFinished: true,
            },
            app.combatData.worldRoot.effectRoot,
            spawnWorldPosition,
        );
        effectNode.active = true;
        effectNode.setScale(scaleX, 1, 1);

        /** 单位死亡灰烬特效播放脚本 */
        const effectPlayAnim = app.objectPoolManager.getCachedScript<EffectPlayAnim>(effectNode);
        effectPlayAnim.playAnimation();
    }

    /** 缓存单位身体锚点 */
    private cacheBodyAnchorNode() {
        if (this._bodyAnchorNode === null) {
            /** 单位锚点根节点 */
            const anchorRootNode = this.node.getChildByName('anchors');
            /** 单位身体锚点 */
            const bodyAnchorNode = anchorRootNode.getChildByName('body');
            this._bodyAnchorNode = bodyAnchorNode;
        }
    }

    /** 重置敌方技能行为锁状态 */
    private resetEnemySkillBehaviorLock() {
        this._enemySkillBehaviorLockCount = 0;
        this._enemySkillBehaviorPreviousBusyState = false;
    }

    /** 根据配置获取单位攻击组件 */
    private _resolveUnitAttackComponent() {
        const bulletId = Number(this.unitData.useBulletId);
        if (Number.isFinite(bulletId)) {
            if (bulletId > 0) {
                if (this._rangedAttackComponent === null) {
                    this._rangedAttackComponent = this.getComponent(UnitRangedAttack) || this.node.addComponent(UnitRangedAttack);
                }
                return this._rangedAttackComponent;
            }
        }
        if (this._meleeAttackComponent === null) {
            this._meleeAttackComponent = this.getComponent(UnitMeleeAttack) || this.node.addComponent(UnitMeleeAttack);
        }
        return this._meleeAttackComponent;
    }

    /** 读取单位基础倍率 */
    private readBaseMultiplier(data: UnitInitData) {
        const rawValue = data.baseMultiplier;
        if (rawValue === undefined || rawValue === null) {
            return 1;
        }
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
            throw new Error(`[UnitController] 单位基础倍率非法: unit=${data.name}, baseMultiplier=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取单位对象池键 */
    private readPoolKey() {
        const poolKey = String(this.unitData.key).trim();
        if (poolKey.length <= 0) {
            throw new Error(`[UnitController] 单位对象池键为空: unit=${this.unitData.name}`);
        }
        return poolKey;
    }

    /** 根据配置解析单位大脑组件 */
    private _resolveUnitBrainComponent() {
        const brainType = this.readBrainType();
        const brainCtor = UNIT_BRAIN_MAP[brainType];
        if (!brainCtor) {
            throw new Error(`[UnitController] 未注册的单位大脑类型: brainType=${brainType}, unit=${this.unitData.name}`);
        }
        let unitBrainComponent = this._unitBrainComponentMap.get(brainType);
        if (unitBrainComponent === undefined) {
            // 精英和首领继承普通脑，按实际构造器匹配，避免取得错误的派生策略。
            unitBrainComponent = this.node.getComponents(brainCtor).find(component => component.constructor === brainCtor);
            if (unitBrainComponent === undefined) unitBrainComponent = this.node.addComponent(brainCtor);
            this._unitBrainComponentMap.set(brainType, unitBrainComponent);
        }
        return unitBrainComponent;
    }

    /** 读取单位大脑类型 */
    private readBrainType() {
        const brainTypeOverride = this.unitData.brainTypeOverride;
        if (brainTypeOverride !== undefined && brainTypeOverride !== null) {
            const brainType = String(brainTypeOverride).trim();
            if (brainType.length <= 0) {
                throw new Error(`[UnitController] 单位大脑覆盖类型为空: unit=${this.unitData.name}`);
            }
            return brainType;
        }
        return this.readUnitType();
    }

    /** 读取单位类型 */
    private readUnitType() {
        const unitType = String(this.unitData.unitType).trim();
        if (unitType.length <= 0) {
            throw new Error(`[UnitController] 单位缺少 unitType 配置: unit=${this.unitData.name}`);
        }
        return unitType;
    }

    /** 读取单位阵营编号 */
    private readCampId(data: UnitInitData) {
        const runtimeCampId = data.runtimeCampId;
        if (runtimeCampId !== undefined && runtimeCampId !== null) {
            return this.parseCampId(runtimeCampId);
        }

        const rawCampId = data.campId;
        if (rawCampId !== undefined && rawCampId !== null) {
            return this.parseCampId(rawCampId);
        }

        const unitType = this.readUnitType();
        const defaultCampId = UNIT_DEFAULT_CAMP_MAP[unitType];
        if (defaultCampId === undefined) {
            throw new Error(`[UnitController] 单位类型缺少默认阵营: unitType=${unitType}, unit=${this.unitData.name}`);
        }
        return defaultCampId;
    }

    /** 解析阵营编号 */
    private parseCampId(rawCampId: unknown) {
        const campId = Number(rawCampId);
        if (!Number.isFinite(campId) || campId <= 0) {
            throw new Error(`[UnitController] 单位阵营编号非法: unit=${this.unitData.name}, campId=${rawCampId}`);
        }
        return Math.floor(campId);
    }

    /** 解析单位注册桶类型 */
    private resolveRegisteredUnitType() {
        if (this.readUnitType() === 'hero') {
            return BattleUnitType.HERO;
        }
        switch (this._campId) {
            case 1:
                return BattleUnitType.ALLY;
            case 2:
                return BattleUnitType.ENEMY;
            case 3:
                return BattleUnitType.NEUTRAL;
        }
        throw new Error(`[UnitController] 未支持的单位阵营编号: unit=${this.unitData.name}, campId=${this._campId}`);
    }

}
