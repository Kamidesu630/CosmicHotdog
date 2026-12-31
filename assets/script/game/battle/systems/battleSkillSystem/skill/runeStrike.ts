import { _decorator, Color, Graphics, Node, Sprite, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { HeroController } from '../../../../entity/hero/heroController';
import { PrimaryBullet } from '../../../../weapon/bullet/primaryBullet';
import { PiercingBullet } from '../../../../weapon/bullet/piercingBullet';
import { BattleSkillRuntimeConfig, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 符箓技能编号 */
const RUNE_STRIKE_SKILL_ID = 1006;
/** 技能资源分包 */
const RUNE_STRIKE_BUNDLE = 'skill';
/** 符箓弹丸资源路径 */
const RUNE_STRIKE_PROJECTILE_PATH = 'heroSkill/weapon/runeStrike/prefab/runeStrikeBullet';
/** 符箓命中特效资源路径 */
const RUNE_STRIKE_HIT_EFFECT_PATH = 'heroSkill/weapon/runeStrike/prefab/runeStrikeBoom';
/** 弹丸对象池预热数量 */
const RUNE_STRIKE_PROJECTILE_WARM_COUNT = 10;
/** 命中特效对象池预热数量 */
const RUNE_STRIKE_HIT_EFFECT_WARM_COUNT = 10;
/** 城市步枪使用独立弹池，避免复用旧弹的动画和拖尾。 */
const RIFLE_POOL = 'city_rifle_bullet';
/** 点射间隔与无目标时的索敌周期，单位为战斗秒。 */
const RIFLE_INTERVAL = 0.1;
/** 步枪三连点射频率暂按每级基础频率增加百分之十，索敌周期保持不变。 */
function rifleRate() {
    /** 只读当前对局的步枪词条。 */
    const data = app.combatData;
    return data.useCityRifle && data.cityWeapon === 'rifle' && data.cityEntries
        ? 1 + 0.1 * data.cityEntries.level('AR-01') : 1;
}
/** 城市直接弹丸每级增伤比例暂定，只在构建弹丸快照时应用。 */
const CITY_PROJECTILE_GROWTH = 0.1;
/** 霰弹枪单次五弹。间隔、散布、射程与伤害均为试验暂定参数。 */
const SHOTGUN = { pellets: 5, stepDegrees: 8, interval: 0.85, range: 420, falloff: 175, damageScale: 0.42, farScale: 0.4 };
/** 霰弹成长暂定每级频率、弹丸数、扇面宽度变化和单颗增伤。 */
const SG_GROWTH = { rate: 0.1, pellets: 1, width: 0.1, damage: 0.05 };
/** 冲锋枪每次自动循环发射一颗，间隔、射程、散布半角和伤害暂定。 */
/** 冲锋枪成长暂定值，连续窗口为战斗秒，追加弹不另计段数。 */
const SMG_GROWTH = { gap: 0.25, maxSteps: 10, bonus: 0.01, spread: 0.12, near: 175, closeBonus: 0.1, chance: 0.05 };
/** 冲锋枪基础参数。 */
const SMG = { interval: 0.09, range: 450, spreadDegrees: 10, damageScale: 0.16 };

/** 重机枪持续扫射，间隔、射程、散布和伤害暂定。 */
const HMG_GROWTH = { gap: 0.36, maxSteps: 10, rate: 0.01, spread: 0.12 };
/** 首关重机枪基础游戏配置。 */
const HMG = { interval: 0.16, range: 560, spreadDegrees: 7, damageScale: 0.22 };

/** 特殊枪型覆盖参数，突击步枪沿用原有等级表。 */
function cityFireProfile() {
    switch (app.combatData.cityWeapon) {
        case 'hmg': return HMG;
        case 'smg': return SMG;
        case 'shotgun': return SHOTGUN;
        default: return null;
    }
}

/** 符文打击技能脚本执行器 */
@ccclass('RuneStrike')
export class RuneStrike extends BaseWeaponSkillConfig {
    /** 单波弹丸数 */
    public configProjectileCount: number = 0;

    /** 每级波次数量 */
    public configWaveCountByLevel: number[] = [];

    /** 单波内弹丸间隔 */
    public configProjectileInterval: number = 0;

    /** 波次间隔 */
    public configWaveInterval: number = 0;

    /** 弹丸飞行距离 */
    public configProjectileFlyDistance: number = 0;

    /** 弹丸命中半径 */
    public configProjectileHitRadius: number = 0;
    /** 每级额外扩散符箓数 */
    public configScatterCountByLevel: number[] = [];
    /** 扩散符箓夹角 */
    public configScatterAngle = 0;
    /** 当前等级是否启用穿透 */
    public configPiercing = false;

    /** 弹丸对象池预热数量 */
    /** 已注册弹丸对象池键集合 */
    private _registeredBulletKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectKeySet: Set<string> = new Set<string>();

    /** 施法者坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 锁定爆点缓存 */
    private _lockedImpactWorldPosition: Vec3 = new Vec3();

    /** 锁定飞行方向缓存 */
    private _lockedDirection: Vec3 = new Vec3();

    /** 城市局复用初始武器的自动循环，其他局不绑定枪口。 */
    private _rifleController: HeroController = null;
    /** 上一次成功扣弹的时刻，续局不保留。 */
    private chainLast = -Infinity;
    /** 首发为零，只有后续主发累积。 */
    private chainSteps = 0;
    /** 每发重新读取移动中的枪口。 */
    private _muzzleWorld = new Vec3();

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否已经启动自动循环 */
    private _isAutoCasting: boolean = false;

    constructor() {
        super();
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== RUNE_STRIKE_SKILL_ID) {
            throw new Error(`[RuneStrike] 不支持的技能编号: skillId=${skillId}`);
        }
    }

    /** 当前技能是否由脚本自身管理自动释放循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 技能来源注册后启动自动释放循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.chainLast = -Infinity;
        this.chainSteps = 0;
        this._rifleController = app.combatData.useCityRifle ? skillSource.casterNode.getComponent(HeroController) : null;
        /** 异步注册期间如果本来源被移除，不再启动旧循环。 */
        const registrationVersion = this._autoCastLoopVersion;
        await this.ensureSkillBulletPoolRegistered(skillSource.skillId);
        if (registrationVersion !== this._autoCastLoopVersion) return;
        if (!this.isSelfManagedAutoSkill()) {
            return;
        }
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

    /** 技能来源注销前停止自动释放循环 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this.chainLast = -Infinity;
        this.chainSteps = 0;
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 执行符文打击 */
    protected async castWeaponSkill(
        skillSource: BattleSkillSourceRuntime,
    ) {
        if (this._rifleController) {
            await this.castRifleBurst(skillSource);
            return;
        }
        await this.castSingleCycle(skillSource);
    }

    /** 执行自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const hasGameStarted = await this.waitForGameRunning(() => this.isAutoCastLoopActive(skillSource, loopVersion));
            if (!hasGameStarted) {
                return;
            }
            if (this._rifleController) {
                /** 换弹与轮间冷却并行，恢复存档后只等待剩余时间。 */
                /** 同一弹匣的续局和重新注册只消费一次换弹完成提示。 */
                const magazine = app.combatData.heroData.weapon.magazine;
                /** 等待剩余的战斗秒数。 */
                const remaining = magazine.reloadRemaining;
                if (remaining > 0) {
                    if (!await this.waitForSeconds(remaining)) return;
                    continue;
                }
                if (app.commonModel.gameStatus && loopVersion === this._autoCastLoopVersion && magazine.takeReloadReadyCue()) {
                    app.audioMgr.playReloadReady();
                }
            }
            // 没有敌人时不通知武器施放，也不消耗整轮冷却。
            if (this._rifleController && !this.lockRifleTarget(skillSource)) {
                if (!await this.waitForSeconds(RIFLE_INTERVAL)) return;
                continue;
            }
            await this.cast(skillSource);
            if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                return;
            }

            const cooldownSeconds = this.buildCooldownDuration(skillSource);
            if (cooldownSeconds <= 0) {
                continue;
            }
            const hasWaitCompleted = await this.waitForDynamicCooldown(
                skillSource,
                cooldownSeconds,
                () => this.isAutoCastLoopActive(skillSource, loopVersion),
                () => this.buildCooldownDuration(skillSource),
            );
            if (!hasWaitCompleted) {
                return;
            }
        }
    }

    /** 只记录本发的目标位置，避免跨点射间隔追踪已回池的敌人。 */
    private lockRifleTarget(source: BattleSkillSourceRuntime) {
        this.readCasterWorldPosition(source, this._casterWorldPosition);
        /** 正式阵营筛选与近邻索敌结果。 */
        const profile = cityFireProfile();
        /** 范围内最近的有效敌人。 */
        const target = this.findNearestEnemyNode(source, profile ? profile.range : this.configSearchRange);
        if (target === null) return false;
        this.readTargetWorldPosition(target, this._lockedImpactWorldPosition);
        return true;
    }

    /** 同一轮共用伤害快照，每颗弹丸独立判定命中。 */
    private async castRifleBurst(source: BattleSkillSourceRuntime) {
        /** 注销或重新注册后不允许旧轮次继续出弹。 */
        const version = this._autoCastLoopVersion;
        /** 本轮始终使用发起施放时的弹匣。 */
        const magazine = app.combatData.heroData.weapon.magazine;
        /** 当前施法者战斗属性。 */
        const stats = this.getAttributeStats(app.combatData.unitRegistrySystem.getUnitByNode(source.casterNode).stats, source.skillId);
        /** 只有突击步枪使用三连点射。 */
        const profile = cityFireProfile();
        /** 霰弹同次多弹丸，冲锋枪逐发重新索敌。 */
        const shotgun = profile === SHOTGUN;
        /** 城市词条只提高此次直接命中系数，支援与持续效果不读取弹丸倍率。 */
        const entries = app.combatData.cityEntries;
        /** 同一轮近远弹共用发射时的成长比例。 */
        const projectileScale = entries ? 1 + CITY_PROJECTILE_GROWTH * entries.level('projectile-01') : 1;
        /** 霰弹每轮锁定一次，异步出池期间升级不拆分同组弹丸。 */
        const sg = shotgun && entries ? entries : null;
        /** 仅城市连射武器，战斗停表不打断，超时或换弹从零开始。 */
        const smg = profile === SMG && entries ? entries : null;
        /** 重机枪只叠加频率，不共享冲锋枪的伤害或追加。 */
        const mg = profile === HMG && entries ? entries : null;
        /** 连续窗口采用当前枪型的游戏时钟。 */
        const chain = mg ? HMG_GROWTH : smg ? SMG_GROWTH : null;
        /** 每次施放只记录一次请求时间。 */
        const requestedAt = chain ? app.combatData.battleTimeSystem.elapsedSeconds : 0;
        /** 统一比较成功施放的请求时间，避免异步取节点延长连续窗口。 */
        const steps = chain && requestedAt - this.chainLast <= chain.gap
            ? Math.min(chain.maxSteps, this.chainSteps + 1) : 0;
        /** 连续发射才抽一次追加，整组只扣一发。 */
        const chance = smg && steps > 0 ? smg.level('SMG-06') * SMG_GROWTH.chance : 0;
        /** 本轮散布半宽。 */
        const spread = smg ? SMG.spreadDegrees * (1 - SMG_GROWTH.spread * smg.level('SMG-02'))
            : mg ? HMG.spreadDegrees * (1 - HMG_GROWTH.spread * mg.level('MG-04')) : 0;
        /** 只保留本次命中需要的等级。 */
        const mgHit = mg ? { pierce: mg.level('MG-06'), push: mg.level('MG-03') } : null;
        /** 近区只影响直接弹丸。 */
        const closeBonus = smg ? smg.level('SMG-05') * SMG_GROWTH.closeBonus : 0;
        /** 集束和覆盖共用互斥选择，未取得时保持原扇面。 */
        const focus = sg ? sg.level('SG-06') : 0;
        /** 覆盖方向的等级。 */
        const wide = sg ? sg.level('SG-07') : 0;
        /** 弹丸数增加只改变间距，整组仍只扣一发。 */
        const count = shotgun ? SHOTGUN.pellets + (sg ? sg.level('SG-03') * SG_GROWTH.pellets : 0)
            : chance > 0 && Math.random() < chance ? 2 : 1;
        /** 完整扇面由方向等级决定，保持关于中心对称。 */
        const step = shotgun ? SHOTGUN.stepDegrees * (SHOTGUN.pellets - 1) * (1 + (wide - focus) * SG_GROWTH.width)
            / (count - 1) : 0;
        /** 每颗命中单独计数，等级快照只读。 */
        const shotgunHit = sg ? { pierce: sg.level('SG-04'), push: sg.level('SG-05') } : null;
        /** 每颗弹丸的技能系数。 */
        const damage = this.readLevelNumberConfigValue(this.configDamageByLevel, source.skillLevel, 'damageByLevel')
            * (profile ? profile.damageScale : 0.25) * projectileScale * (1 + (focus + wide) * SG_GROWTH.damage)
            * (smg ? 1 + steps * smg.level('SMG-03') * SMG_GROWTH.bonus : 1);
        /** 直接伤害与施放来源。 */
        const effects = [stats.buildSkillDamageEffect(source.skillRuntimeConfig, damage * (1 + closeBonus))];
        /** 每轮独立记录命中等级，点燃基数不包含弹丸系数。 */
        const rifleHit = !profile && entries && app.combatData.cityWeapon === 'rifle' ? {
            pierce: entries.level('AR-03'), extra: entries.level('AR-04'),
            burn: entries.level('AR-05'), push: entries.level('AR-06'), attack: stats.attack,
        } : null;
        /** 同一枪的弹丸共用远距快照。 */
        const farEffects = shotgun ? [stats.buildSkillDamageEffect(source.skillRuntimeConfig, damage * SHOTGUN.farScale)]
            : closeBonus ? [stats.buildSkillDamageEffect(source.skillRuntimeConfig, damage)] : null;
        /** 同一轮的技能来源。 */
        const context: EffectApplyContext = { sourceType: 'skill', sourceId: source.skillId, casterNode: source.casterNode };
        for (let shot = 0; shot < (profile ? 1 : 3); shot++) {
            if (magazine.rounds === 0) break;
            if (shot > 0) {
                if (!await this.waitForSeconds(RIFLE_INTERVAL / rifleRate())) return;
                if (!this.isAutoCastLoopActive(source, version) || !this.lockRifleTarget(source)) return;
            }
            /** 霰弹整组就绪后仅扣一发，暂停或注销整组回收。 */
            const nodes: Node[] = [];
            try {
                for (let i = 0; i < count; i++) {
                    nodes.push(await app.objectPoolManager.spawnAndInit(RIFLE_POOL, null, app.combatData.worldRoot.bulletRoot));
                }
            } catch (error) {
                for (const node of nodes) app.objectPoolManager.recycle(RIFLE_POOL, node);
                throw error;
            }
            if (!this.isAutoCastLoopActive(source, version) || !app.commonModel.gameStatus || !magazine.tryFire()) {
                for (const node of nodes) app.objectPoolManager.recycle(RIFLE_POOL, node);
                return;
            }
            if (chain) {
                this.chainLast = requestedAt;
                this.chainSteps = steps;
            }
            this._rifleController.aimRifleAt(this._lockedImpactWorldPosition, this._muzzleWorld);
            Vec3.subtract(this._lockedDirection, this._lockedImpactWorldPosition, this._muzzleWorld);
            this._lockedDirection.z = 0;
            if (this._lockedDirection.lengthSqr() === 0) this._lockedDirection.set(1, 0, 0);
            /** 从枪口指向选定目标的中心角。 */
            const center = Math.atan2(this._lockedDirection.y, this._lockedDirection.x);
            for (let index = 0; index < nodes.length; index++) {
                /** 每颗弹丸独立做线段命中检测。 */
                const node = nodes[index];
                /** 扇形关于中心弹对称。 */
                const offset = profile && 'spreadDegrees' in profile ? (Math.random() * 2 - 1) * (chain ? spread : profile.spreadDegrees)
                    : (index - (nodes.length - 1) / 2) * step;
                /** 视觉方向与实际碰撞轨迹使用同一角度。 */
                const angle = center + offset * Math.PI / 180;
                if (profile) this._lockedDirection.set(Math.cos(angle), Math.sin(angle), 0);
                node.active = true;
                node.setWorldPosition(this._muzzleWorld);
                node.angle = angle * 180 / Math.PI;
                /** 只在首次出池时绘制曳光，后续复用同一份图形。 */
                if (!node.getComponent(Graphics)) {
                    node.getChildByName('img').getComponent(Sprite).enabled = false;
                    /** 弹头位于命中点，橙色拖尾沿局部负方向延伸。 */
                    const tracer = node.addComponent(Graphics);
                    tracer.fillColor = new Color(255, 121, 20, 180);
                    tracer.roundRect(-27, -2, 27, 4, 2);
                    tracer.fill();
                    tracer.fillColor = new Color(255, 249, 187);
                    tracer.rect(-16, -1, 16, 2);
                    tracer.fill();
                }
                /** 使用普通弹原有的暂停、线段命中、伤害和回收流程。 */
                const bullet = app.objectPoolManager.getCachedScript<PrimaryBullet>(node);
                bullet.poolKey = RIFLE_POOL;
                bullet.hitEffectKey = this.buildHitEffectPoolKey(source.skillId);
                bullet.hitEffectScale = 0.35;
                bullet.flySpeed = 1500;
                bullet.flyDistance = profile ? profile.range : this.configProjectileFlyDistance;
                bullet.farEffects = farEffects;
                bullet.cityMgHit = mgHit && (mgHit.pierce || mgHit.push) ? mgHit : null;
                bullet.cityShotgunHit = shotgunHit && (shotgunHit.pierce || shotgunHit.push) ? shotgunHit : null;
                bullet.cityRifleHit = rifleHit && (rifleHit.pierce || rifleHit.burn || rifleHit.push) ? rifleHit : null;
                bullet.falloffDistance = smg ? SMG_GROWTH.near : SHOTGUN.falloff;
                bullet.hitRadius = 4;
                bullet.damageRange = 0;
                bullet.skillHitRadius = 0;
                bullet.skillEffectList = effects;
                bullet.skillEffectContext = context;
                bullet.casterNode = source.casterNode;
                bullet.playHero1AttackHitSound = true;
                bullet.initBullet(this._lockedDirection, source.campId);
            }
            // 散射和追加弹共用一次扣弹，整组只播放一次。
            app.audioMgr.playCityShot(app.combatData.cityWeapon);
            if (magazine.rounds === 0) app.audioMgr.playReloadStart();
        }
    }

    /** 执行一次完整释放周期 */
    private async castSingleCycle(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const projectileCount = this.buildProjectileCount(
            this.configProjectileCount + attributeStats.readWeaponEquipmentEffect(skillSource.skillId, 'runeCount'),
        );
        const waveCount = this.buildWaveCount(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configWaveCountByLevel, skillSource.skillLevel, 'waveCountByLevel'),
        );
        const effectList = this.buildEffectList(skillSource, attributeStats);
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        const projectileInterval = this.buildProjectileInterval(this.configProjectileInterval);
        const waveInterval = this.buildWaveInterval(this.configWaveInterval);

        /** 当前施法锁定装备扩散概率，扩散弹不递归判定 */
        const equipmentScatterChance = attributeStats.readWeaponEquipmentEffect(skillSource.skillId, 'runeScatter');
        const lockedTargetNode = this.buildLockedTargetData(skillSource, attributeStats);
        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                await this.spawnRuneStrikeBullet(
                    skillSource,
                    attributeStats,
                    effectList,
                    effectContext,
                    lockedTargetNode,
                );
                if (equipmentScatterChance > 0 && Math.random() * 100 < equipmentScatterChance) {
                    await this.castScatter(skillSource, attributeStats, effectList, effectContext, lockedTargetNode, 2);
                }
                /** 包含本枚在内的剩余主弹数量 */
                const remainingProjectileCount = (waveCount - waveIndex) * projectileCount - projectileIndex;
                // 四级仅最后一枚扩散，五级从倒数第二枚开始扩散。
                if (skillSource.skillLevel >= 4 && remainingProjectileCount <= (skillSource.skillLevel >= 5 ? 2 : 1)) {
                    await this.castScatter(skillSource, attributeStats, effectList, effectContext, lockedTargetNode);
                }
                if (projectileIndex >= projectileCount - 1) {
                    continue;
                }
                const hasProjectileWaitCompleted = await this.waitForSeconds(projectileInterval);
                if (!hasProjectileWaitCompleted) {
                    return;
                }
            }

            if (waveIndex >= waveCount - 1) {
                continue;
            }
            const hasWaveWaitCompleted = await this.waitForSeconds(waveInterval);
            if (!hasWaveWaitCompleted) {
                return;
            }
        }
    }

    /** 末尾主弹使用同一批伤害快照，按当前等级数量向两侧扩散 */
    private async castScatter(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[], context: EffectApplyContext, target: Node | null, scatterCount?: number) {
        /** 当前等级额外扩散数量 */
        const count = scatterCount === undefined
            ? this.readLevelNumberConfigValue(this.configScatterCountByLevel, skillSource.skillLevel, 'scatterCountByLevel') : scatterCount;
        for (let index = 0; index < count; index++) {
            /** 扩散方向在锁定方向两侧对称展开 */
            const offset = (index - (count - 1) / 2) * this.configScatterAngle;
            await this.spawnRuneStrikeBullet(skillSource, attributeStats, effectList, context, target, offset);
        }
    }

    /** 构建当前等级最终冷却时长 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'configCooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[RuneStrike] 技能冷却时间不能小于0: skillId=${skillSource.skillId}, cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        /** 旧局不应用城市武器的间隔。 */
        const profile = this._rifleController && cityFireProfile();
        /** 只修改本次构建的配置，避免旧技能的 0.2 秒下限限制两种自动武器连射。 */
        const attributes = this.buildAttributeSkillConfig();
        if (profile === SMG || profile === HMG) attributes.minCooldownSeconds = profile.interval;
        /** 连续频率增益只作用于当前重机枪的自动施放间隔。 */
        const rate = profile === HMG && app.combatData.cityEntries
            ? 1 + this.chainSteps * HMG_GROWTH.rate * app.combatData.cityEntries.level('MG-05')
            : profile === SHOTGUN && app.combatData.cityEntries
            ? 1 + SG_GROWTH.rate * app.combatData.cityEntries.level('SG-01')
            : this._rifleController && !profile ? rifleRate() : 1;
        return attributeStats.buildActiveSkillCooldown(profile ? profile.interval
            : this._rifleController ? baseCooldown * 0.2 : baseCooldown, attributes) / rate;
    }

    /** 构建本次技能固定锁定数据 */
    private buildLockedTargetData(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
    ) {
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        const searchRange = this.buildSearchRange(skillSource, attributeStats, this.configSearchRange);
        const targetNode = this.findNearestEnemyNode(skillSource, searchRange);
        if (targetNode !== null) {
            this.readTargetWorldPosition(targetNode, this._lockedImpactWorldPosition);
            Vec3.subtract(this._lockedDirection, this._lockedImpactWorldPosition, this._casterWorldPosition);
            if (this._lockedDirection.lengthSqr() <= 0) {
                this.buildRandomDirection(this._lockedDirection);
            } else {
                this._lockedDirection.normalize();
            }
            return targetNode;
        }

        this.buildRandomDirection(this._lockedDirection);
        const flyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        this._lockedImpactWorldPosition.set(
            this._casterWorldPosition.x + this._lockedDirection.x * flyDistance,
            this._casterWorldPosition.y + this._lockedDirection.y * flyDistance,
            0,
        );
        return null;
    }

    /** 构建最终索敌范围 */
    private buildSearchRange(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        searchRange: number,
    ) {
        if (searchRange <= 0) {
            return 0;
        }
        return searchRange;
    }

    /** 生成单发符文打击弹丸 */
    private async spawnRuneStrikeBullet(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        lockedTargetNode: Node | null,
        angleOffset = 0,
    ) {
        /** 本发弹丸是否已解锁穿透 */
        const isPiercing = this.configPiercing;
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId, isPiercing);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.active = true;
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        bulletNode.setWorldPosition(this._casterWorldPosition);
        /** 扩散弹独立方向，不改写本轮锁定方向 */
        const angle = angleOffset * Math.PI / 180;
        const direction = new Vec3(this._lockedDirection.x * Math.cos(angle) - this._lockedDirection.y * Math.sin(angle),
            this._lockedDirection.x * Math.sin(angle) + this._lockedDirection.y * Math.cos(angle), 0);
        bulletNode.angle = Math.atan2(direction.y, direction.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode);
        /** 当前最终命中半径 */
        /** 碰撞范围使用本次施法快照 */
        const finalHitRadius = this.buildProjectileHitRadius(this.configProjectileHitRadius) * this.readDamageRangeScale(effectList);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = this.buildProjectileFlySpeed();
        bulletScript.hitRadius = finalHitRadius;
        bulletScript.flyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        bulletScript.damageRange = 0;
        bulletScript.skillHitRadius = 0;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(finalHitRadius);
        bulletScript.hitEffectScale = 1;
        bulletScript.skillEffectList = effectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.setTargetData(lockedTargetNode, this._lockedImpactWorldPosition);
        if (isPiercing) {
            /** 穿透弹只在命中目标时播放特效，终点不播放爆炸表现 */
            const piercingBullet = bulletScript as PiercingBullet;
            piercingBullet.playHitEffectOnTarget = true;
            piercingBullet.playEndHitEffect = false;
        }
        bulletScript.initBullet(direction, skillSource.campId);
        bulletScript.playHero1AttackHitSound = true;
        app.audioMgr.playHero1AttackCastClip();
    }

    /** 构建单波子弹数 */
    private buildProjectileCount(projectileCount: number) {
        const safeProjectileCount = projectileCount | 0;
        if (safeProjectileCount <= 0) {
            throw new Error(`[RuneStrike] 单波子弹数必须大于0: projectileCount=${projectileCount}`);
        }
        return safeProjectileCount;
    }

    /** 构建波次数量 */
    private buildWaveCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        waveCount: number,
    ) {
        const safeWaveCount = waveCount | 0;
        if (safeWaveCount <= 0) {
            throw new Error(`[RuneStrike] 波次数必须大于0: skillId=${skillSource.skillId}, waveCount=${waveCount}`);
        }
        return attributeStats.buildSkillCountValue(this.buildAttributeSkillConfig(), safeWaveCount);
    }

    /** 构建单波内弹丸间隔 */
    private buildProjectileInterval(projectileInterval: number) {
        if (projectileInterval < 0) {
            throw new Error(`[RuneStrike] 单波内弹丸间隔不能小于0: projectileInterval=${projectileInterval}`);
        }
        return projectileInterval;
    }

    /** 构建波次间隔 */
    private buildWaveInterval(waveInterval: number) {
        if (waveInterval < 0) {
            throw new Error(`[RuneStrike] 波次间隔不能小于0: waveInterval=${waveInterval}`);
        }
        return waveInterval;
    }

    /** 构建弹丸飞行速度 */
    private buildProjectileFlySpeed() {
        if (this.configProjectileFlySpeed <= 0) {
            throw new Error(`[RuneStrike] 弹丸飞行速度必须大于0: speed=${this.configProjectileFlySpeed}`);
        }
        return this.configProjectileFlySpeed;
    }

    /** 构建弹丸飞行距离 */
    private buildProjectileFlyDistance(projectileFlyDistance: number) {
        if (projectileFlyDistance <= 0) {
            throw new Error(`[RuneStrike] 弹丸飞行距离必须大于0: projectileFlyDistance=${projectileFlyDistance}`);
        }
        return projectileFlyDistance;
    }

    /** 构建弹丸命中半径 */
    private buildProjectileHitRadius(projectileHitRadius: number) {
        if (projectileHitRadius <= 0) {
            throw new Error(`[RuneStrike] 弹丸命中半径必须大于0: projectileHitRadius=${projectileHitRadius}`);
        }
        return projectileHitRadius;
    }

    /** 构建弹丸对象池预热数量 */
    private buildProjectileWarmCount(projectileWarmCount: number) {
        const safeProjectileWarmCount = projectileWarmCount | 0;
        if (safeProjectileWarmCount <= 0) {
            throw new Error(`[RuneStrike] 弹丸对象池预热数量必须大于0: projectileWarmCount=${projectileWarmCount}`);
        }
        return safeProjectileWarmCount;
    }

    /** 构建命中特效对象池预热数量 */
    private buildHitEffectWarmCount(hitEffectWarmCount: number) {
        const safeHitEffectWarmCount = hitEffectWarmCount | 0;
        if (safeHitEffectWarmCount <= 0) {
            throw new Error(`[RuneStrike] 命中特效对象池预热数量必须大于0: hitEffectWarmCount=${hitEffectWarmCount}`);
        }
        return safeHitEffectWarmCount;
    }

    /** 构建随机方向 */
    private buildRandomDirection(out: Vec3) {
        const randomAngle = Math.random() * Math.PI * 2;
        out.set(Math.cos(randomAngle), Math.sin(randomAngle), 0);
    }

    /** 判断自动释放循环当前是否仍然有效 */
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

    /** 查找索敌范围内最近敌人 */
    private findNearestEnemyNode(skillSource: BattleSkillSourceRuntime, searchRange: number) {
        if (searchRange <= 0) {
            return null;
        }
        return app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            this._casterWorldPosition,
            skillSource.campId,
            searchRange,
        );
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.body !== null) {
            casterRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[RuneStrike] 锁定目标未注册到单位系统: node=${targetNode.name}`);
        }

        if (targetRuntime.body !== null) {
            targetRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, out);
    }

    /** 构建供属性系统使用的最小技能运行配置 */
    private buildAttributeSkillConfig(): BattleSkillRuntimeConfig {
        return {
            ...this.buildBaseAttributeSkillConfig(),
            targetRelation: 'enemy',
        };
    }

    /** 构建当前等级伤害效果列表 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        /** 施法等级对应的攻击力百分比系数 */
        const damagePercent = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        return [attributeStats.buildSkillDamageEffect(skillSource.skillRuntimeConfig, damagePercent)];
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[RuneStrike] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保技能弹丸与命中特效对象池已注册 */
    private async ensureSkillBulletPoolRegistered(skillId: number) {
        for (const isPiercing of this._rifleController ? [false] : [false, true]) {
            /** 普通弹与穿透弹使用独立对象池，避免组件混用 */
            const projectilePoolKey = this._rifleController ? RIFLE_POOL : this.buildProjectilePoolKey(skillId, isPiercing);
            if (this._registeredBulletKeySet.has(projectilePoolKey)) {
                continue;
            }
            await app.objectPoolManager.registerConfigByPath(
                projectilePoolKey,
                this._rifleController ? 'heroSkill/hero/pierceProjectile/prefab/pierceBullet' : RUNE_STRIKE_PROJECTILE_PATH,
                RUNE_STRIKE_PROJECTILE_WARM_COUNT,
                100,
                RUNE_STRIKE_BUNDLE,
                isPiercing ? 'PiercingBullet' : 'PrimaryBullet',
            );
            this._registeredBulletKeySet.add(projectilePoolKey);
        }

        const hitEffectKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectKeySet.has(hitEffectKey)) {
            return;
        }

        await app.objectPoolManager.registerConfigByPath(
            hitEffectKey,
            RUNE_STRIKE_HIT_EFFECT_PATH,
            RUNE_STRIKE_HIT_EFFECT_WARM_COUNT,
            100,
            RUNE_STRIKE_BUNDLE,
        );
        this._registeredHitEffectKeySet.add(hitEffectKey);
    }

    /** 获取符文打击弹丸脚本 */
    private getBulletScript(bulletNode: Node) {
        return app.objectPoolManager.getCachedScript<PrimaryBullet | PiercingBullet>(bulletNode);
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number, isPiercing = false) {
        return isPiercing ? `skill_${skillId}_runeStrike_piercing_bullet` : `skill_${skillId}_runeStrike_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_runeStrike_hit`;
    }
}
