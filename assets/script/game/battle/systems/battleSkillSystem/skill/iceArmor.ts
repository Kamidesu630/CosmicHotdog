import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import type { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { hasSkillRuntimeAffectedEntryId } from '../../../../../cfg/skillRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { HeroStats } from '../../../../entity/hero/heroStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 普通冰甲技能编号 */
const ICE_ARMOR_SKILL_ID = 1008;

/** 进化冰甲技能编号 */
const ADVANCED_ICE_ARMOR_SKILL_ID = 10008;

/** 永久护盾持续时间标记 */
const PERMANENT_SHIELD_DURATION = -1;

/** 技能资源分包 */
const ICE_ARMOR_BUNDLE = 'skill';

/** 护盾表现资源路径 */
const ICE_ARMOR_SHIELD_EFFECT_PREFAB_PATH = 'heroSkill/weapon/iceArmor/prefab/armor';

/** 护盾爆发表现资源路径 */
const ICE_ARMOR_BURST_EFFECT_PREFAB_PATH = 'heroSkill/weapon/iceArmor/prefab/iceBoom';

/** 护盾状态轮询步长 */
const ICE_ARMOR_SHIELD_STEP = 1 / 60;

/** 护盾特效对象池预热数量 */
const ICE_ARMOR_SHIELD_EFFECT_WARM_COUNT = 1;

/** 爆炸特效对象池预热数量 */
const ICE_ARMOR_BURST_EFFECT_WARM_COUNT = 2;

/** 无动画爆炸特效默认回收时长 */
const ICE_ARMOR_BURST_EFFECT_FALLBACK_DURATION = 0.35;

/** 护盾入场动画名称 */
const ICE_ARMOR_SHIELD_IN_ANIM = 'iceArmorInAnim';

/** 护盾循环动画名称 */
const ICE_ARMOR_SHIELD_LOOP_ANIM = 'iceArmorAnim';

/** 护盾退场动画名称 */
const ICE_ARMOR_SHIELD_OUT_ANIM = 'iceArmorOutAnim';

/** 护甲词条编号 */
const ICE_ARMOR_ARMOR_ENTRY_ID = 102;

/** 生命值词条编号 */
const ICE_ARMOR_MAX_HP_ENTRY_ID = 104;

/** 冰甲技能脚本 */
@ccclass('IceArmor')
export class IceArmor extends BaseWeaponSkillConfig {
    /** 是否启用进化冰甲效果 */
    public configIsAdvancedWeapon: boolean = false;

    /** 进化冰甲冻结持续时间 */
    public configAdvancedFreezeDuration: number = 0;

    /** 护盾持续时间 */
    public configShieldDurationByLevel: number[] = [];

    /** 爆发半径 */
    public configBurstRadiusByLevel: number[] = [];

    /** 护甲词条伤害折算比例 */
    public configArmorEntryDamageScale: number = 0;

    /** 生命值词条伤害折算比例 */
    public configMaxHpEntryDamageScale: number = 0;

    /** 普通替身符每级可储存层数 */
    public configMaxShieldStacksByLevel: number[] = [];
    /** 普通替身符每级是否开启消耗爆发 */
    public configBurstEnabledByLevel: number[] = [];
    /** 消耗替身符时的击退距离 */
    public configBurstKnockbackDistance = 0;
    /** 消耗替身符时的击退时长 */
    public configBurstKnockbackDuration = 0;
    /** 当前储存的普通替身符层数 */
    private _shieldStacks = 0;
    /** 击退目标坐标复用缓存 */
    private _burstTargetPosition = new Vec3();
    /** 击退方向复用缓存 */
    private _burstKnockbackDirection = new Vec3();

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    /** 当前护盾是否激活 */
    private _isShieldActive: boolean = false;

    /** 当前护盾轮次版本号 */
    private _shieldVersion: number = 0;

    /** 当前进化护盾消耗通知回调 */
    private _shieldConsumedResolve: (() => void) | null = null;

    /** 爆发中心坐标缓存 */
    private _burstCenterWorldPosition: Vec3 = new Vec3();

    /** 当前护盾特效节点 */
    private _shieldEffectNode: Node | null = null;

    /** 已注册护盾特效对象池键集合 */
    private _registeredShieldEffectKeySet: Set<string> = new Set<string>();

    /** 已注册爆炸特效对象池键集合 */
    private _registeredBurstEffectKeySet: Set<string> = new Set<string>();

    constructor() {
        super();
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = 700;
        this.configProjectileBasePixelDiameter = 0;
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeSkillConfig(skillId: number) {
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = 700;
        this.configProjectileBasePixelDiameter = 0;
        if (skillId === ICE_ARMOR_SKILL_ID) {
            this.configDesc = '每隔一段时间获得一个可抵御一次伤害的护盾，护盾消耗时造成伤害。';
            this.configCooldownByLevel = [15, 15, 14, 14, 13];
            this.configDamageByLevel = [50, 85, 120, 155, 190];
            this.configIsAdvancedWeapon = false;
            this.configShieldDurationByLevel = [2, 3, 3, 4, 4];
            this.configBurstRadiusByLevel = [300, 320, 340, 360, 380];
            return;
        }
        if (skillId === ADVANCED_ICE_ARMOR_SKILL_ID) {
            this.configDesc = '获得永久冰甲，消耗时对范围内敌人造成伤害并冻结。';
            this.configCooldownByLevel = [13];
            this.configDamageByLevel = [10];
            this.configIsAdvancedWeapon = true;
            this.configAdvancedFreezeDuration = 5;
            this.configShieldDurationByLevel = [PERMANENT_SHIELD_DURATION];
            this.configBurstRadiusByLevel = [380];
            return;
        }
        throw new Error(`[IceArmor] 不支持的技能编号: skillId=${skillId}`);
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 注册后启动自动循环并挂载受伤拦截 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.validateShieldDurationConfig();
        await this.ensureEffectPoolRegistered(skillSource.skillId);
        const heroStats = this.getHeroStats(skillSource);
        heroStats.registerDamageBlocker(
            this.buildDamageBlockerKey(skillSource),
            (damage: number, casterNode: Node | null, isCritical: boolean) => this.tryBlockDamage(skillSource, damage, casterNode, isCritical),
        );
        if (this._isAutoCasting) {
            return;
        }

        this._isAutoCasting = true;
        this._autoCastLoopVersion += 1;
        const loopVersion = this._autoCastLoopVersion;
        try {
            await this.runAutoCastLoop(skillSource, loopVersion);
        } finally {
            if (this._autoCastLoopVersion === loopVersion) {
                this._isAutoCasting = false;
            }
        }
    }

    /** 注销时停止自动循环并移除受伤拦截 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        const heroStats = skillSource.casterNode.getComponent(HeroStats);
        if (heroStats === null) {
            throw new Error(`[IceArmor] 技能注销时英雄数值脚本缺失: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        heroStats.unregisterDamageBlocker(this.buildDamageBlockerKey(skillSource));
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
        this._isShieldActive = false;
        this._shieldStacks = 0;
        this._shieldVersion += 1;
        this.resolveShieldConsumedWait();
        this.releaseShieldEffectNode(skillSource.skillId);
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        /** 当前是否为首次获得技能后的立即触发轮次 */
        let shouldActivateImmediately = true;
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const hasGameStarted = await this.waitForGameRunning(() => this.isAutoCastLoopActive(skillSource, loopVersion));
            if (!hasGameStarted) {
                return;
            }

            if (!shouldActivateImmediately) {
                const cooldownSeconds = this.buildCooldownDuration(skillSource);
                if (cooldownSeconds > 0) {
                    const hasCooldownCompleted = await this.waitForDynamicCooldown(
                        skillSource,
                        cooldownSeconds,
                        () => this.isAutoCastLoopActive(skillSource, loopVersion),
                        () => this.buildCooldownDuration(skillSource),
                    );
                    if (!hasCooldownCompleted) {
                        return;
                    }
                }
            }
            shouldActivateImmediately = false;

            await this.cast(skillSource);
        }
    }

    /** 本轮护盾开启时锁定的爆发效果 */
    private _burstEffectList: EffectRuntime[] = [];
    /** 本轮护盾开启时锁定的爆发范围 */
    private _burstRadius: number = 0;

    /** 执行一次护盾开启、等待与爆发结算 */
    protected async castWeaponSkill(skillSource: BattleSkillSourceRuntime) {
        if (!this.configIsAdvancedWeapon) {
            /** 普通替身符按间隔补充一层，达到上限时等待消耗 */
            const capacity = this.readLevelNumberConfigValue(this.configMaxShieldStacksByLevel, skillSource.skillLevel, 'maxShieldStacksByLevel');
            if (this._shieldStacks >= capacity) return;
            /** 补充时锁定爆发伤害与范围 */
            const stats = this.getAttributeStats(this.getCasterRuntime(skillSource).stats, skillSource.skillId);
            this._burstEffectList = [this.buildBurstDamage(stats, skillSource.skillRuntimeConfig, skillSource.skillLevel)];
            this._burstRadius = stats.buildSkillRangeValue(this.readBurstRadius(skillSource), skillSource.skillRuntimeConfig);
            this._shieldStacks++;
            if (!this._isShieldActive) {
                /** 第一层开启护盾表现，后续叠层不重复创建 */
                const version = this.activateShield();
                await this.showShieldEffect(skillSource, version);
            }
            return;
        }
        const loopVersion = this._autoCastLoopVersion;
        /** 护盾开启即锁定攻击、转伤及几何，受击爆发不重读属性 */
        const attributeStats = this.getAttributeStats(this.getCasterRuntime(skillSource).stats, skillSource.skillId);
        this._burstEffectList = [this.buildBurstDamage(attributeStats, skillSource.skillRuntimeConfig, skillSource.skillLevel)];
        this._burstRadius = attributeStats.buildSkillRangeValue(this.readBurstRadius(skillSource), skillSource.skillRuntimeConfig);
        const shieldDuration = this.buildShieldDuration(skillSource);
        const shieldVersion = this.activateShield();
        const shieldConsumedWaitPromise = this.configIsAdvancedWeapon
            ? this.createShieldConsumedWait()
            : null;
        await this.showShieldEffect(skillSource, shieldVersion);
        if (shieldConsumedWaitPromise !== null) {
            await shieldConsumedWaitPromise;
        } else {
            let elapsedDuration = 0;
            while (elapsedDuration < shieldDuration) {
                if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                    return;
                }
                if (this._shieldVersion !== shieldVersion) {
                    break;
                }
                const deltaSeconds = await this.waitForSecondsAndMeasure(ICE_ARMOR_SHIELD_STEP);
                if (deltaSeconds < 0) {
                    return;
                }
                elapsedDuration += deltaSeconds;
            }
        }

        if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
            return;
        }
        if (this._shieldVersion !== shieldVersion) {
            return;
        }
        this.finishShieldAndBurst(skillSource, shieldVersion);
    }

    /** 激活本轮护盾 */
    private activateShield() {
        this._isShieldActive = true;
        this._shieldVersion += 1;
        return this._shieldVersion;
    }

    /** 尝试拦截本次伤害 */
    private tryBlockDamage(
        skillSource: BattleSkillSourceRuntime,
        damage: number,
        casterNode: Node | null,
        isCritical: boolean,
    ) {
        if (!this._isShieldActive) {
            return false;
        }
        if (!this.configIsAdvancedWeapon) {
            this._shieldStacks--;
            if (this._shieldStacks === 0) {
                this._isShieldActive = false;
                this._shieldVersion++;
                this.releaseShieldEffectNode(skillSource.skillId);
            }
            if (this.readLevelNumberConfigValue(this.configBurstEnabledByLevel, skillSource.skillLevel, 'burstEnabledByLevel') > 0) {
                this.applyBurstDamage(skillSource);
            }
            return true;
        }
        const shieldVersion = this._shieldVersion;
        this.finishShieldAndBurst(skillSource, shieldVersion);
        return true;
    }

    /** 结束当前护盾并结算一次爆发 */
    private finishShieldAndBurst(skillSource: BattleSkillSourceRuntime, shieldVersion: number) {
        if (!this._isShieldActive) {
            return;
        }
        if (this._shieldVersion !== shieldVersion) {
            return;
        }
        this._isShieldActive = false;
        this._shieldVersion += 1;
        this.resolveShieldConsumedWait();
        this.releaseShieldEffectNode(skillSource.skillId);
        this.applyBurstDamage(skillSource);
    }

    /** 结算一次范围伤害 */
    private applyBurstDamage(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        const burstRadius = this._burstRadius;
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        const effectList = this._burstEffectList;
        /** 进化冰甲本次爆发冻结时长 */
        const freezeDuration = this.configIsAdvancedWeapon
            ? this.readAdvancedFreezeDuration()
            : 0;

        this.readCasterWorldPosition(casterRuntime, this._burstCenterWorldPosition);
        this.playBurstEffect(skillSource.skillId, burstRadius);
        app.audioMgr.playIceArmorCastClip();
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this._burstCenterWorldPosition,
            skillSource.campId,
            burstRadius,
        );
        for (let i = 0; i < targetRuntimeList.length; i++) {
            /** 前一目标受击触发的连锁效果可能使当前目标失效 */
            if (!this.isSkillTargetActive(targetRuntimeList[i])) continue;
            if (!this.configIsAdvancedWeapon) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntimeList[i].node, this._burstTargetPosition);
                Vec3.subtract(this._burstKnockbackDirection, this._burstTargetPosition, this._burstCenterWorldPosition);
                if (this._burstKnockbackDirection.lengthSqr() === 0) this._burstKnockbackDirection.set(1, 0, 0);
                app.combatData.battleEffectSystem.applyKnockbackEffect(this._burstKnockbackDirection,
                    this.configBurstKnockbackDistance, this.configBurstKnockbackDuration, targetRuntimeList[i].node);
            }
            app.combatData.battleEffectSystem.applyEffectList(
                effectList,
                effectContext,
                targetRuntimeList[i].node,
                targetRuntimeList[i],
            );
            if (this.configIsAdvancedWeapon && this.isSkillTargetActive(targetRuntimeList[i])) {
                app.combatData.battleEffectSystem.applyControlEffect(
                    'freeze',
                    0,
                    freezeDuration,
                    effectContext,
                    targetRuntimeList[i].node,
                );
            }
        }
    }

    /** 创建进化护盾等待消耗通知 */
    private createShieldConsumedWait() {
        return new Promise<void>((resolve) => {
            this._shieldConsumedResolve = resolve;
        });
    }

    /** 解除当前进化护盾的等待 */
    private resolveShieldConsumedWait() {
        /** 当前护盾消耗通知回调 */
        const shieldConsumedResolve = this._shieldConsumedResolve;
        this._shieldConsumedResolve = null;
        if (shieldConsumedResolve !== null) {
            shieldConsumedResolve();
        }
    }

    /** 读取进化冰甲冻结持续时间 */
    private readAdvancedFreezeDuration() {
        const freezeDuration = this.configAdvancedFreezeDuration;
        if (!Number.isFinite(freezeDuration)) {
            throw new Error(`[IceArmor] 进化冰甲冻结持续时间非法: freezeDuration=${freezeDuration}`);
        }
        if (freezeDuration <= 0) {
            throw new Error(`[IceArmor] 进化冰甲冻结持续时间必须大于0: freezeDuration=${freezeDuration}`);
        }
        return freezeDuration;
    }

    /** 构建最终护盾持续时间 */
    private buildShieldDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        return attributeStats.buildSkillDurationValue(
            skillSource.skillRuntimeConfig,
            this.readShieldDuration(skillSource),
        );
    }

    /** 构建最终冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[IceArmor] 技能冷却时间不能小于0: cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, skillSource.skillRuntimeConfig);
    }

    /** 构建本次爆发伤害 */
    private buildBurstDamage(
        attributeStats: BattleAttributeStats,
        skillRuntimeConfig: BattleSkillSourceRuntime['skillRuntimeConfig'],
        skillLevel: number,
    ) {
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillLevel, 'damageByLevel');
        let specialDamage = 0;
        specialDamage += this.buildScaledFinalAttributeDamageBonus(
            skillRuntimeConfig,
            ICE_ARMOR_ARMOR_ENTRY_ID,
            attributeStats.armor,
            this.readEntryDamageScale(this.configArmorEntryDamageScale, 'armorEntryDamageScale'),
        );
        specialDamage += this.buildScaledFinalAttributeDamageBonus(
            skillRuntimeConfig,
            ICE_ARMOR_MAX_HP_ENTRY_ID,
            attributeStats.maxHealth,
            this.readEntryDamageScale(this.configMaxHpEntryDamageScale, 'maxHpEntryDamageScale'),
        );
        return attributeStats.buildSkillDamageEffect(skillRuntimeConfig, baseDamage, specialDamage);
    }

    /** 构建指定最终属性折算出的额外伤害 */
    private buildScaledFinalAttributeDamageBonus(
        skillRuntimeConfig: BattleSkillSourceRuntime['skillRuntimeConfig'],
        entryId: number,
        attributeValue: number,
        scale: number,
    ) {
        if (!hasSkillRuntimeAffectedEntryId(skillRuntimeConfig, entryId)) {
            return 0;
        }
        return attributeValue * scale;
    }

    /** 读取词条伤害折算比例 */
    private readEntryDamageScale(scale: number, fieldName: string) {
        if (!Number.isFinite(scale)) {
            throw new Error(`[IceArmor] 词条伤害折算比例非法: field=${fieldName}, scale=${scale}`);
        }
        if (scale < 0) {
            throw new Error(`[IceArmor] 词条伤害折算比例不能小于0: field=${fieldName}, scale=${scale}`);
        }
        return scale;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(casterRuntime: BattleUnitRuntime, out: Vec3) {
        if (casterRuntime.body !== null) {
            casterRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 获取英雄数值脚本 */
    private getHeroStats(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        if (!(casterRuntime.stats instanceof HeroStats)) {
            throw new Error(`[IceArmor] 技能施法者不是英雄数值脚本: skillId=${skillSource.skillId}`);
        }
        return casterRuntime.stats as HeroStats;
    }

    /** 获取施法者运行时 */
    private getCasterRuntime(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[IceArmor] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        return casterRuntime;
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[IceArmor] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 构建受伤拦截器键 */
    private buildDamageBlockerKey(skillSource: BattleSkillSourceRuntime) {
        return `iceArmor_${skillSource.sourceKey}`;
    }

    /** 读取当前等级护盾持续时间 */
    private readShieldDuration(skillSource: BattleSkillSourceRuntime) {
        const shieldDuration = this.readLevelNumberConfigValue(
            this.configShieldDurationByLevel,
            skillSource.skillLevel,
            'shieldDurationByLevel',
        );
        if (shieldDuration <= 0) {
            throw new Error(`[IceArmor] 护盾持续时间必须大于0: shieldDuration=${shieldDuration}`);
        }
        return shieldDuration;
    }

    /** 校验普通和永久护盾的持续时间语义 */
    private validateShieldDurationConfig() {
        if (this.configIsAdvancedWeapon) {
            if (this.configShieldDurationByLevel.length !== 1 || this.configShieldDurationByLevel[0] !== PERMANENT_SHIELD_DURATION) {
                throw new Error(`[IceArmor] 进化冰甲持续时间必须配置为永久标记: duration=${this.configShieldDurationByLevel}`);
            }
            return;
        }
        for (let i = 0; i < this.configShieldDurationByLevel.length; i++) {
            if (this.configShieldDurationByLevel[i] <= 0) {
                throw new Error(`[IceArmor] 普通冰甲持续时间必须大于0: index=${i}, duration=${this.configShieldDurationByLevel[i]}`);
            }
        }
    }

    /** 读取当前等级爆发半径 */
    private readBurstRadius(skillSource: BattleSkillSourceRuntime) {
        const burstRadius = this.readLevelNumberConfigValue(
            this.configBurstRadiusByLevel,
            skillSource.skillLevel,
            'burstRadiusByLevel',
        );
        if (burstRadius <= 0) {
            throw new Error(`[IceArmor] 爆发半径必须大于0: burstRadius=${burstRadius}`);
        }
        return burstRadius;
    }

    /** 展示护盾常驻特效 */
    private async showShieldEffect(skillSource: BattleSkillSourceRuntime, shieldVersion: number) {
        const bodyFlipNode = app.combatData.heroData.bodyFlip;
        if (bodyFlipNode === null) {
            throw new Error('[IceArmor] 玩家 bodyFlip 节点未初始化');
        }
        const shieldEffectNode = await app.objectPoolManager.spawnAndInit(
            this.buildShieldEffectPoolKey(skillSource.skillId),
            {
                poolKey: this.buildShieldEffectPoolKey(skillSource.skillId),
            },
            bodyFlipNode,
        );
        if (this._shieldVersion !== shieldVersion || !this._isShieldActive) {
            app.objectPoolManager.recycle(this.buildShieldEffectPoolKey(skillSource.skillId), shieldEffectNode);
            return;
        }
        shieldEffectNode.active = true;
        shieldEffectNode.angle = 0;
        shieldEffectNode.setPosition(0, 0, 0);
        shieldEffectNode.setScale(1, 1, 1);
        this._shieldEffectNode = shieldEffectNode;
        const animation = shieldEffectNode.getComponent(Animation);
        if (animation === null) {
            return;
        }
        await this.playShieldInAndLoopAnimation(shieldEffectNode, animation, shieldVersion);
    }

    /** 播放护盾入场动画并切换到循环动画 */
    private async playShieldInAndLoopAnimation(
        shieldEffectNode: Node,
        animation: Animation,
        shieldVersion: number,
    ) {
        const hasInAnim = animation.getState(ICE_ARMOR_SHIELD_IN_ANIM) !== null;
        if (hasInAnim) {
            const hasInAnimFinished = await this.playShieldAnimationAndWaitFinished(
                shieldEffectNode,
                animation,
                ICE_ARMOR_SHIELD_IN_ANIM,
            );
            if (!hasInAnimFinished) {
                return;
            }
        }
        if (this._shieldVersion !== shieldVersion) {
            return;
        }
        if (!this._isShieldActive) {
            return;
        }
        if (this._shieldEffectNode !== shieldEffectNode) {
            return;
        }
        const hasLoopAnim = animation.getState(ICE_ARMOR_SHIELD_LOOP_ANIM) !== null;
        if (hasLoopAnim) {
            animation.play(ICE_ARMOR_SHIELD_LOOP_ANIM);
            return;
        }
        animation.play();
    }

    /** 播放爆炸特效 */
    private async playBurstEffect(skillId: number, burstRadius: number) {
        const effectScale = this.buildExplosionEffectScale(burstRadius);
        const burstEffectNode = await app.objectPoolManager.spawnAndInit(
            this.buildBurstEffectPoolKey(skillId),
            null,
            app.combatData.worldRoot.effectRoot,
            this._burstCenterWorldPosition,
        );
        burstEffectNode.active = true;
        burstEffectNode.angle = 0;
        burstEffectNode.setScale(effectScale, effectScale, effectScale);
        const recycleDelaySeconds = this.playBurstEffectAnimation(burstEffectNode);
        this.recycleBurstEffectLater(skillId, burstEffectNode, recycleDelaySeconds);
    }

    /** 释放当前护盾特效节点 */
    private releaseShieldEffectNode(skillId: number) {
        if (this._shieldEffectNode === null) {
            return;
        }
        const shieldEffectNode = this._shieldEffectNode;
        this._shieldEffectNode = null;
        if (!shieldEffectNode.isValid) {
            return;
        }
        const animation = shieldEffectNode.getComponent(Animation);
        if (animation === null) {
            app.objectPoolManager.recycle(
                this.buildShieldEffectPoolKey(skillId),
                shieldEffectNode,
            );
            return;
        }
        this.playShieldOutAnimationAndRecycle(skillId, shieldEffectNode, animation);
    }

    /** 播放护盾退场动画并在结束后回收 */
    private async playShieldOutAnimationAndRecycle(
        skillId: number,
        shieldEffectNode: Node,
        animation: Animation,
    ) {
        if (!shieldEffectNode.isValid) {
            return;
        }
        const hasOutAnim = animation.getState(ICE_ARMOR_SHIELD_OUT_ANIM) !== null;
        if (!hasOutAnim) {
            app.objectPoolManager.recycle(
                this.buildShieldEffectPoolKey(skillId),
                shieldEffectNode,
            );
            return;
        }
        const hasOutAnimFinished = await this.playShieldAnimationAndWaitFinished(
            shieldEffectNode,
            animation,
            ICE_ARMOR_SHIELD_OUT_ANIM,
        );
        if (!hasOutAnimFinished) {
            return;
        }
        if (!shieldEffectNode.isValid) {
            return;
        }
        app.objectPoolManager.recycle(
            this.buildShieldEffectPoolKey(skillId),
            shieldEffectNode,
        );
    }

    /** 播放护盾指定动画并等待结束 */
    private playShieldAnimationAndWaitFinished(
        shieldEffectNode: Node,
        animation: Animation,
        animationName: string,
    ) {
        return new Promise<boolean>((resolve) => {
            if (!shieldEffectNode.isValid) {
                resolve(false);
                return;
            }
            const animationState = animation.getState(animationName);
            if (animationState === null) {
                resolve(false);
                return;
            }
            const onAnimationFinished = () => {
                animation.off(Animation.EventType.FINISHED, onAnimationFinished);
                if (!shieldEffectNode.isValid) {
                    resolve(false);
                    return;
                }
                resolve(true);
            };
            animation.off(Animation.EventType.FINISHED, onAnimationFinished);
            animation.on(Animation.EventType.FINISHED, onAnimationFinished);
            animation.play(animationName);
        });
    }

    /** 兼容旧逻辑立即回收当前护盾特效节点 */
    private recycleShieldEffectNode(skillId: number) {
        if (this._shieldEffectNode === null) {
            return;
        }
        if (!this._shieldEffectNode.isValid) {
            this._shieldEffectNode = null;
            return;
        }
        app.objectPoolManager.recycle(
            this.buildShieldEffectPoolKey(skillId),
            this._shieldEffectNode,
        );
        this._shieldEffectNode = null;
    }

    /** 确保护盾与爆炸特效对象池已注册 */
    private async ensureEffectPoolRegistered(skillId: number) {
        const shieldEffectPoolKey = this.buildShieldEffectPoolKey(skillId);
        if (!this._registeredShieldEffectKeySet.has(shieldEffectPoolKey)) {
            await app.objectPoolManager.registerConfigByPath(
                shieldEffectPoolKey,
                ICE_ARMOR_SHIELD_EFFECT_PREFAB_PATH,
                ICE_ARMOR_SHIELD_EFFECT_WARM_COUNT,
                4,
                ICE_ARMOR_BUNDLE,
            );
            this._registeredShieldEffectKeySet.add(shieldEffectPoolKey);
        }

        const burstEffectPoolKey = this.buildBurstEffectPoolKey(skillId);
        if (this._registeredBurstEffectKeySet.has(burstEffectPoolKey)) {
            return;
        }
        await app.objectPoolManager.registerConfigByPath(
            burstEffectPoolKey,
            ICE_ARMOR_BURST_EFFECT_PREFAB_PATH,
            ICE_ARMOR_BURST_EFFECT_WARM_COUNT,
            6,
            ICE_ARMOR_BUNDLE,
        );
        this._registeredBurstEffectKeySet.add(burstEffectPoolKey);
    }

    /** 构建护盾特效对象池键 */
    private buildShieldEffectPoolKey(skillId: number) {
        return `skill_${skillId}_iceArmor_shield`;
    }

    /** 构建爆炸特效对象池键 */
    private buildBurstEffectPoolKey(skillId: number) {
        return `skill_${skillId}_iceArmor_burst`;
    }

    /** 播放爆炸特效动画并返回回收时长 */
    private playBurstEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            return ICE_ARMOR_BURST_EFFECT_FALLBACK_DURATION;
        }
        if (animation.defaultClip === null) {
            return ICE_ARMOR_BURST_EFFECT_FALLBACK_DURATION;
        }
        animation.play();
        const animationState = animation.getState(animation.defaultClip.name);
        if (animationState === null) {
            return ICE_ARMOR_BURST_EFFECT_FALLBACK_DURATION;
        }
        return animationState.duration;
    }

    /** 延迟回收爆炸特效 */
    private async recycleBurstEffectLater(skillId: number, effectNode: Node, delaySeconds: number) {
        const hasWaitCompleted = await this.waitForSeconds(delaySeconds);
        if (!hasWaitCompleted) {
            return;
        }
        if (!effectNode.isValid) {
            return;
        }
        app.objectPoolManager.recycle(this.buildBurstEffectPoolKey(skillId), effectNode);
    }

    /** 判断自动循环是否仍然有效 */
    private isAutoCastLoopActive(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        if (!skillSource.isAutoCastAllowed()) {
            return false;
        }
        if (this._autoCastLoopVersion !== loopVersion) {
            return false;
        }
        if (!this._isAutoCasting) {
            return false;
        }
        if (!skillSource.casterNode.isValid) {
            return false;
        }
        if (!this.node.isValid) {
            return false;
        }
        return true;
    }
}
