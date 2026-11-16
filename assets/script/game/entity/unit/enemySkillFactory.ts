import { js, Node } from 'cc';
import app from '../../../app';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import '../../battle/systems/battleSkillSystem/bossSkill/deathCharge';
import '../../battle/systems/battleSkillSystem/bossSkill/donutBlast';
import '../../battle/systems/battleSkillSystem/bossSkill/groundFire';
import '../../battle/systems/battleSkillSystem/bossSkill/halfSlash';
import '../../battle/systems/battleSkillSystem/bossSkill/shockwave';
import '../../battle/systems/battleSkillSystem/bossSkill/waveBarrage';
import '../../battle/systems/battleSkillSystem/bossSkill/radialBarrage';
import '../../battle/systems/battleSkillSystem/bossSkill/scatterBarrage';
import { getEnemySkillConfig } from './enemySkillConfig';
import '../../battle/systems/battleSkillSystem/bossSkill/selfDestruct';
import '../../battle/systems/battleSkillSystem/bossSkill/summonUnits';
import '../../battle/systems/battleSkillSystem/bossSkill/bell';
import '../../battle/systems/battleSkillSystem/bossSkill/damageResistance';
import '../../battle/systems/battleSkillSystem/bossSkill/deathTransference';
import type { DeathTransference } from '../../battle/systems/battleSkillSystem/bossSkill/deathTransference';

/** 支持统一配置初始化及可选资源准备的敌方技能 */
type ConfigurableEnemySkill = BaseEnemySkill & {
    initializeEnemySkillConfig(skillId: number): void;
    prepareEnemySkillResources?: () => Promise<void>;
};

/** 敌方技能拆分表配置 */
interface EnemySkillTableRow {
    /** 技能业务编号 */
    skillId: number;
    /** 配置行等级 */
    level: number;
    /** 技能名称 */
    name: string;
    /** 默认反应时长 */
    reaction?: unknown;
    /** 技能伤害 */
    damage?: unknown;
    /** 技能冷却 */
    cooldown?: unknown;
    [key: string]: unknown;
}

/** 敌方技能缓存定义 */
interface EnemySkillDefinition {
    /** 敌方技能编号 */
    skillId: number;
    /** 技能激活方式 */
    activationType: 'ACTIVE' | 'PASSIVE';
    /** 技能脚本表外固定初始化使用的标准编号 */
    initializationSkillId: number;
    /** 技能拆分表名 */
    tableName: string;
    /** 技能拆分表数据 */
    skillRow: EnemySkillTableRow;
    /** 敌方技能脚本构造器 */
    componentCtor: new () => ConfigurableEnemySkill;
}

/** 拆分表字段对应的技能组件配置字段 */
const ENEMY_SKILL_CONFIG_FIELD_MAP: Record<string, string> = {
    triggerDistance: 'configTriggerDistance',
    guaranteedDistance: 'configGuaranteedDistance',
    triggerProbability: 'configTriggerProbability',
    maxTriggerProbability: 'configMaxTriggerProbability',
    chargeCount: 'configChargeCount',
    followupReactionScale: 'configFollowupReactionScale',
    extraBarrageId: 'configExtraBarrageId',
    extraBarrageLevel: 'configExtraBarrageLevel',
    extraBarrageCountScale: 'configExtraBarrageCountScale',
    splitCount: 'configSplitCount',
    splitMode: 'configSplitMode',
    splitDistance: 'configSplitDistance',
    splitTime: 'configSplitTime',
    splitAngle: 'configSplitAngle',
    childSpeedMultiplier: 'configChildSpeedMultiplier',
    childRange: 'configChildRange',
    reaction: 'configReactionDuration',
    damage: 'configDamage',
    cooldown: 'configCooldownSeconds',
    searchRange: 'configSearchRange',
    triggeredAnimationDuration: 'triggeredAnimationDuration',
    chargeDistance: 'configChargeDistance',
    chargeWidth: 'configChargeWidth',
    chargeDuration: 'configChargeDuration',
    innerRadius: 'configInnerRadius',
    outerRadius: 'configOuterRadius',
    durationSeconds: 'configDurationSeconds',
    spawnIntervalSeconds: 'configSpawnIntervalSeconds',
    radius: 'configRadius',
    barrageCount: 'configBarrageCount',
    barrageAngle: 'configBarrageAngle',
    barrageLength: 'configBarrageLength',
    barrageWidth: 'configBarrageWidth',
    edgeRadius: 'configEdgeRadius',
    projectileCount: 'configProjectileCount',
    projectileSpeed: 'configProjectileSpeed',
    projectileAngle: 'configProjectileAngle',
    projectileRange: 'configProjectileRange',
    bulletId: 'configBulletId',
    rounds: 'configRounds',
    roundInterval: 'configRoundInterval',
    damageMultiplier: 'configDamageMultiplier',
    summonUnitIds: 'configSummonUnitIds',
    summonCounts: 'configSummonCounts',
    spawnRadius: 'configSpawnRadius',
    anchorTarget: 'configAnchorTarget',
    randomSummonMin: 'configRandomSummonMin',
    randomSummonMax: 'configRandomSummonMax',
    slowPercent: 'configSlowPercent',
    slowDuration: 'configSlowDuration',
    damageType: 'configDamageType',
    reductionPercent: 'configReductionPercent',
};

/** 敌方技能类型对应的脚本与标准初始化编号 */
const ENEMY_SKILL_SCRIPT_REGISTRATION_MAP: Map<string, { scriptName: string; initializationSkillId: number }> = new Map([
    ['deathCharge', { scriptName: 'DeathCharge', initializationSkillId: 101 }],
    ['scatterBarrage', { scriptName: 'ScatterBarrage', initializationSkillId: 109 }],
    ['radialBarrage', { scriptName: 'RadialBarrage', initializationSkillId: 108 }],
    ['shockwave', { scriptName: 'Shockwave', initializationSkillId: 103 }],
    ['donutBlast', { scriptName: 'DonutBlast', initializationSkillId: 104 }],
    ['waveBarrage', { scriptName: 'WaveBarrage', initializationSkillId: 105 }],
    ['groundFire', { scriptName: 'GroundFire', initializationSkillId: 106 }],
    ['halfSlash', { scriptName: 'HalfSlash', initializationSkillId: 107 }],
    ['selfDestruct', { scriptName: 'SelfDestruct', initializationSkillId: 301 }],
    ['summoner', { scriptName: 'SummonUnits', initializationSkillId: 302 }],
    ['bell', { scriptName: 'Bell', initializationSkillId: 303 }],
    ['damageResistance', { scriptName: 'DamageResistance', initializationSkillId: 304 }],
    ['deathTransference', { scriptName: 'DeathTransference', initializationSkillId: 110 }],
]);

/** 统一普通怪、精英和首领的技能脚本注册、参数应用与创建入口。 */
class EnemySkillFactory {
    /** 无尽死亡传送冷却保留六成，普通模式沿用配置原值。 */
    private readonly _endlessDeathTransferenceCooldownMultiplier = 0.6;
    /** 无尽死亡传送达到百分百选择概率的距离。 */
    private readonly _endlessDeathTransferenceGuaranteedDistance = 800;
    /** 按编号与等级缓存技能定义 */
    private _enemySkillDefinitionMap = new Map<string, EnemySkillDefinition>();

    /** 同步创建并应用配置，被动技能不进入异步资源准备流程。 */
    public createEnemySkillRuntimeComponent(node: Node, definition: EnemySkillDefinition) {
        /** 本次持有的技能编号 */
        const safeSkillId = definition.skillId;
        /** 已注册的技能构造器 */
        const componentCtor = definition.componentCtor;

        /** 对象池节点上已存在的同类技能 */
        const sameTypeComponentList = node.getComponents(componentCtor);
        /** 按编号复用的技能实例 */
        let runtimeComponent: ConfigurableEnemySkill | null = null;
        for (let i = 0; i < sameTypeComponentList.length; i++) {
            /** 当前待匹配实例 */
            const currentComponent = sameTypeComponentList[i];
            if ((currentComponent.configSkillId | 0) === safeSkillId) {
                runtimeComponent = currentComponent;
                break;
            }
        }
        if (runtimeComponent === null) {
            runtimeComponent = node.addComponent(componentCtor);
        }

        runtimeComponent.initializeEnemySkillConfig(definition.initializationSkillId);
        runtimeComponent.configSkillId = safeSkillId;
        runtimeComponent.configLevel = definition.skillRow.level;
        runtimeComponent.configExtraBarrageId = 0;
        runtimeComponent.configExtraBarrageLevel = 1;
        runtimeComponent.configExtraBarrageCountScale = 1;
        this.applyEnemySkillTableConfig(
            runtimeComponent,
            definition.skillRow,
            definition.tableName,
            String(safeSkillId),
        );
        if (safeSkillId === 110 && app.combatData.isEndlessMode) {
            /** 仅覆盖本次无尽技能实例，配置表及普通模式保持原值。 */
            const teleport = runtimeComponent as DeathTransference;
            teleport.configCooldownSeconds *= this._endlessDeathTransferenceCooldownMultiplier;
            teleport.configGuaranteedDistance = this._endlessDeathTransferenceGuaranteedDistance;
        }
        return runtimeComponent;
    }

    /** 根据缓存定义创建敌方技能组件 */
    public async buildEnemySkillRuntimeComponent(node: Node, definition: EnemySkillDefinition, isCurrent: () => boolean) {
        /** 本次配置对应的技能组件 */
        const runtimeComponent = this.createEnemySkillRuntimeComponent(node, definition);
        if (typeof runtimeComponent.prepareEnemySkillResources === 'function') {
            await runtimeComponent.prepareEnemySkillResources();
        }
        if (!isCurrent()) return null;
        runtimeComponent.initUI();
        return runtimeComponent;
    }

    /** 获取并缓存敌方技能完整定义 */
    public getEnemySkillDefinition(skillId: number, ownerName: string, skillLevel: number = 1) {
        if (!Number.isSafeInteger(skillLevel) || skillLevel <= 0) {
            throw new Error(`[${ownerName}] 敌方技能等级非法: skillId=${skillId}, level=${skillLevel}`);
        }
        /** 技能和等级共同组成缓存键 */
        const cacheKey = `${skillId}_${skillLevel}`;
        /** 已解析的脚本与参数定义 */
        const cachedDefinition = this._enemySkillDefinitionMap.get(cacheKey);
        if (cachedDefinition !== undefined) {
            return cachedDefinition;
        }
        /** 所有怪物统一通过技能索引读取并缓存参数分表。 */
        const config = getEnemySkillConfig(skillId, skillLevel);
        /** 错误定位使用的业务编号 */
        const rowKey = String(skillId);
        /** 配表指定的技能行为类型 */
        const skillType = config.index.skillType;
        /** 参数所在分表名称 */
        const tableName = config.index.table;
        /** 对应编号及等级的唯一参数行 */
        const skillRow = config.row as EnemySkillTableRow;

        /** 行为对应的脚本注册信息 */
        const scriptRegistration = ENEMY_SKILL_SCRIPT_REGISTRATION_MAP.get(skillType);
        if (scriptRegistration === undefined) {
            throw new Error(`[${ownerName}] 敌方技能类型没有对应脚本: skillId=${skillId}, skillType=${skillType}`);
        }
        /** Cocos脚本注册名称 */
        const scriptName = scriptRegistration.scriptName;
        /** 已加载并注册的技能构造器 */
        const componentCtor = js.getClassByName(scriptName) as (new () => ConfigurableEnemySkill) | null | undefined;
        if (componentCtor === null || componentCtor === undefined) {
            throw new Error(`[${ownerName}] 敌方技能脚本未注册到 Cocos: skillId=${skillId}, scriptName=${scriptName}`);
        }
        this.readRequiredStringField(skillRow.name, tableName, rowKey, 'name');
        if (config.index.activationType === 'ACTIVE') this.parseNonNegativeNumber(skillRow.reaction, tableName, rowKey, 'reaction');
        /** 工厂内部共享的脚本与参数缓存，AI只保存实际技能组件 */
        const definition: EnemySkillDefinition = {
            skillId: skillId,
            activationType: config.index.activationType,
            initializationSkillId: scriptRegistration.initializationSkillId,
            tableName: tableName,
            skillRow: skillRow,
            componentCtor: componentCtor,
        };
        this._enemySkillDefinitionMap.set(cacheKey, definition);
        return definition;
    }

    /** 将拆分表的数值、数组及伤害类型应用到技能组件 */
    private applyEnemySkillTableConfig(
        runtimeComponent: ConfigurableEnemySkill,
        skillRow: EnemySkillTableRow,
        tableName: string,
        rowKey: string,
    ) {
        /** 通过已注册字段写入组件 */
        const componentConfig = runtimeComponent as unknown as Record<string, unknown>;
        /** 当前参数行字段列表 */
        const fieldNameList = Object.keys(skillRow);
        for (let i = 0; i < fieldNameList.length; i++) {
            /** 正在应用的分表字段 */
            const fieldName = fieldNameList[i];
            if (fieldName === 'name' || fieldName === 'skillId' || fieldName === 'level') {
                continue;
            }
            /** 对应组件配置字段 */
            const componentFieldName = ENEMY_SKILL_CONFIG_FIELD_MAP[fieldName];
            if (componentFieldName === undefined) {
                throw new Error(`[${this.constructor.name}] 敌方技能拆分表存在未注册字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
            }
            if (!(componentFieldName in runtimeComponent)) {
                throw new Error(`[${this.constructor.name}] 敌方技能组件缺少配置字段: table=${tableName}, row=${rowKey}, field=${fieldName}, componentField=${componentFieldName}`);
            }
            /** 分表原始配置值 */
            const rawValue = skillRow[fieldName];
            if (fieldName === 'summonUnitIds' || fieldName === 'summonCounts') {
                if (!Array.isArray(rawValue) || rawValue.some(value => !Number.isSafeInteger(value) || value <= 0)) {
                    throw new Error('[EnemySkillFactory] 召唤数组必须为正整数: table=' + tableName + ', field=' + fieldName);
                }
                componentConfig[componentFieldName] = rawValue.slice();
                continue;
            }
            if (fieldName === 'splitMode') {
                if (rawValue !== 'distance' && rawValue !== 'time') throw new Error('[EnemySkillFactory] 分裂模式非法');
                componentConfig[componentFieldName] = rawValue;
                continue;
            }
            if (fieldName === 'damageType') {
                if (rawValue !== 'MELEE' && rawValue !== 'RANGED') {
                    throw new Error('[EnemySkillFactory] 伤害类型非法: table=' + tableName + ', value=' + rawValue);
                }
                componentConfig[componentFieldName] = rawValue;
                continue;
            }
            if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) {
                throw new Error(`[${this.constructor.name}] 敌方技能拆分表数值非法: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
            }
            componentConfig[componentFieldName] = rawValue;
        }
    }

    /** 解析非负数 */
    protected parseNonNegativeNumber(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        /** 待校验的秒数或范围 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[${this.constructor.name}] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (numberValue < 0) {
            throw new Error(`[${this.constructor.name}] 配置字段不能小于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取必填字符串字段 */
    protected readRequiredStringField(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        /** 去除两端空白的必填文本 */
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[${this.constructor.name}] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }
}

/** 全部敌方单位共享的技能工厂 */
export const enemySkillFactory = new EnemySkillFactory();
