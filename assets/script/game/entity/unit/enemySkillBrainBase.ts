import { _decorator, js, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import '../../battle/systems/battleSkillSystem/bossSkill/deathCharge';
import '../../battle/systems/battleSkillSystem/bossSkill/donutBlast';
import '../../battle/systems/battleSkillSystem/bossSkill/groundFire';
import '../../battle/systems/battleSkillSystem/bossSkill/halfSlash';
import '../../battle/systems/battleSkillSystem/bossSkill/shockwave';
import '../../battle/systems/battleSkillSystem/bossSkill/waveBarrage';
import '../../battle/systems/battleSkillSystem/bossSkill/radialBarrage';
import { UnitBrainBase } from './unitBrainBase';

const { ccclass } = _decorator;

/** 敌方技能索引表名 */
const ENEMY_SKILL_TABLE_NAME = 'enemySkillData';

/** 支持按技能编号初始化硬编码配置的敌方技能 */
type HardcodedEnemySkillConfig = BaseEnemySkill & {
    initializeEnemySkillConfig(skillId: number): void;
    prepareEnemySkillResources?: () => Promise<void>;
};

/** 敌方技能索引配置 */
export interface EnemySkillIndexRow {
    /** 敌方技能逻辑类型 */
    skillType: string;
    /** 敌方技能拆分表名称 */
    table: string;
}

/** 敌方技能拆分表配置 */
export interface EnemySkillTableRow {
    /** 技能业务编号 */
    skillId: number;
    /** 配置行等级 */
    level: number;
    /** 技能名称 */
    name: string;
    /** 默认反应时长 */
    reaction: unknown;
    /** 技能伤害 */
    damage?: unknown;
    /** 技能冷却 */
    cooldown: unknown;
    [key: string]: unknown;
}

/** 敌方技能缓存定义 */
export interface EnemySkillRuntimeDefinition {
    /** 敌方技能编号 */
    skillId: number;
    /** 敌方技能逻辑类型 */
    skillType: string;
    /** 技能脚本表外固定初始化使用的标准编号 */
    initializationSkillId: number;
    /** 敌方技能名称 */
    name: string;
    /** 默认反应时长 */
    reaction: number;
    /** 技能拆分表名 */
    tableName: string;
    /** 技能拆分表数据 */
    skillRow: EnemySkillTableRow;
    /** 敌方技能脚本构造器 */
    componentCtor: new () => HardcodedEnemySkillConfig;
}

/** 拆分表字段对应的技能组件配置字段 */
const ENEMY_SKILL_CONFIG_FIELD_MAP: Record<string, string> = {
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
    barrageLength: 'configBarrageLength',
    barrageWidth: 'configBarrageWidth',
    edgeRadius: 'configEdgeRadius',
    projectileCount: 'configProjectileCount',
    projectileSpeed: 'configProjectileSpeed',
    rounds: 'configRounds',
    roundInterval: 'configRoundInterval',
};

/** 敌方技能类型对应的脚本与标准初始化编号 */
const ENEMY_SKILL_SCRIPT_REGISTRATION_MAP: Map<string, { scriptName: string; initializationSkillId: number }> = new Map([
    ['deathCharge', { scriptName: 'DeathCharge', initializationSkillId: 101 }],
    ['radialBarrage', { scriptName: 'RadialBarrage', initializationSkillId: 108 }],
    ['shockwave', { scriptName: 'Shockwave', initializationSkillId: 103 }],
    ['donutBlast', { scriptName: 'DonutBlast', initializationSkillId: 104 }],
    ['waveBarrage', { scriptName: 'WaveBarrage', initializationSkillId: 105 }],
    ['groundFire', { scriptName: 'GroundFire', initializationSkillId: 106 }],
    ['halfSlash', { scriptName: 'HalfSlash', initializationSkillId: 107 }],
]);

/** 敌方技能脑通用基类 */
@ccclass('EnemySkillBrainBase')
export abstract class EnemySkillBrainBase extends UnitBrainBase {
    /** 敌方技能定义缓存 */
    private static _enemySkillDefinitionMap: Map<string, EnemySkillRuntimeDefinition> = new Map();

    /** AI 当前目标 */
    protected _attackTarget: Node = null;

    /** 玩家节点缓存 */
    protected _heroNode: Node = null;

    /** 是否启用玩家兜底目标 */
    protected _useHeroFallback: boolean = false;

    /** 目标世界坐标缓存 */
    protected _attackTargetWorldPosition: Vec3 = new Vec3();

    /** 获取当前攻击目标 */
    public get attackTarget(): Node {
        return this._attackTarget;
    }

    /** 获取当前攻击目标坐标 */
    public get attackTargetPosition(): Vec3 {
        return this.getAttackTargetWorldPosition();
    }

    /** 刷新当前攻击目标 */
    protected refreshAttackTarget() {
        const nearestTarget = app.combatData.unitRegistrySystem.findNearestEnemyNode(
            this.node,
            this.unitStats.chaseRange,
        );
        if (nearestTarget !== null) {
            this._attackTarget = nearestTarget;
            return;
        }

        if (this.canUseHeroFallback()) {
            this._attackTarget = this._heroNode;
            return;
        }

        this._attackTarget = null;
    }

    /** 获取当前攻击目标的受击点世界坐标 */
    protected getAttackTargetWorldPosition() {
        if (this._attackTarget === null) {
            return this.node.getWorldPosition(this._attackTargetWorldPosition);
        }
        return this.readTargetWorldPosition(this._attackTarget);
    }

    /** 解析技能释放目标 */
    protected resolveEnemySkillTarget() {
        if (this._attackTarget !== null) {
            return this._attackTarget;
        }
        return this._heroNode;
    }

    /** 取消当前节点上残留的敌方技能组件状态 */
    protected cancelExistingEnemySkillComponents() {
        const enemySkillComponentList = this.node.getComponents(BaseEnemySkill);
        for (let i = 0; i < enemySkillComponentList.length; i++) {
            enemySkillComponentList[i].cancelSkill();
        }
    }

    /** 判断当前目标是否应继续追击 */
    protected shouldChaseCurrentTarget(distanceToTarget: number) {
        if (this._attackTarget === this._heroNode) {
            return this.canUseHeroFallback();
        }
        return distanceToTarget <= this.unitStats.chaseRange;
    }

    /** 判断是否可使用玩家兜底目标 */
    protected canUseHeroFallback() {
        if (!this._useHeroFallback) {
            return false;
        }
        if (!this._heroNode) {
            return false;
        }

        const heroRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this._heroNode);
        if (heroRuntime === null) {
            return false;
        }
        if (heroRuntime.campId === this.unitController.campId) {
            return false;
        }
        return this._heroNode.active;
    }

    /** 读取是否启用玩家兜底目标 */
    protected readUseHeroFallback() {
        return this.unitController.unitData.useHeroFallback === true;
    }

    /** 读取目标世界坐标 */
    protected readTargetWorldPosition(targetNode: Node) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            return targetNode.getWorldPosition(this._attackTargetWorldPosition);
        }
        if (targetNode === this._heroNode) {
            /** 玩家攻击距离判定锚点 */
            return targetRuntime.hitAreaNode.getWorldPosition(this._attackTargetWorldPosition);
        }
        if (targetRuntime.body !== null) {
            return targetRuntime.body.getWorldPosition(this._attackTargetWorldPosition);
        }
        return app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._attackTargetWorldPosition);
    }

    /** 根据缓存定义创建敌方技能组件 */
    protected async buildEnemySkillRuntimeComponent(definition: EnemySkillRuntimeDefinition) {
        const safeSkillId = definition.skillId;
        const componentCtor = definition.componentCtor;

        const sameTypeComponentList = this.node.getComponents(componentCtor);
        let runtimeComponent: HardcodedEnemySkillConfig | null = null;
        for (let i = 0; i < sameTypeComponentList.length; i++) {
            const currentComponent = sameTypeComponentList[i];
            if ((currentComponent.configSkillId | 0) === safeSkillId) {
                runtimeComponent = currentComponent;
                break;
            }
        }
        if (runtimeComponent === null) {
            runtimeComponent = this.node.addComponent(componentCtor);
        }

        runtimeComponent.initializeEnemySkillConfig(definition.initializationSkillId);
        runtimeComponent.configSkillId = safeSkillId;
        this.applyEnemySkillTableConfig(
            runtimeComponent,
            definition.skillRow,
            definition.tableName,
            String(safeSkillId),
        );
        if (typeof runtimeComponent.prepareEnemySkillResources === 'function') {
            await runtimeComponent.prepareEnemySkillResources();
        }
        runtimeComponent.initUI();
        return runtimeComponent;
    }

    /** 获取并缓存敌方技能完整定义 */
    protected getEnemySkillDefinition(skillId: number, ownerName: string, skillLevel: number = 1) {
        if (!Number.isSafeInteger(skillLevel) || skillLevel <= 0) {
            throw new Error(`[${ownerName}] 敌方技能等级非法: skillId=${skillId}, level=${skillLevel}`);
        }
        /** 技能和等级共同组成缓存键 */
        const cacheKey = `${skillId}_${skillLevel}`;
        const cachedDefinition = EnemySkillBrainBase._enemySkillDefinitionMap.get(cacheKey);
        if (cachedDefinition !== undefined) {
            return cachedDefinition;
        }
        const rowKey = String(skillId);
        const enemySkillIndexTable = app.dataConfig.getTable<Record<string, EnemySkillIndexRow>>(ENEMY_SKILL_TABLE_NAME);
        const skillIndexRow = enemySkillIndexTable[rowKey];
        if (skillIndexRow === undefined) {
            throw new Error(`[${ownerName}] 敌方技能配置不存在: skillId=${skillId}`);
        }
        const skillType = this.readRequiredStringField(skillIndexRow.skillType, ENEMY_SKILL_TABLE_NAME, rowKey, 'skillType');
        const tableName = this.readRequiredStringField(skillIndexRow.table, ENEMY_SKILL_TABLE_NAME, rowKey, 'table');
        const enemySkillTable = app.dataConfig.getTable<Record<string, EnemySkillTableRow>>(tableName);
        /** 仅首次创建定义时扫描拆分表，后续复用等级缓存 */
        let skillRow: EnemySkillTableRow = null;
        for (const configRowKey of Object.keys(enemySkillTable)) {
            /** 当前敌方技能配置行 */
            const row = enemySkillTable[configRowKey];
            if (!Number.isSafeInteger(row.skillId) || row.skillId <= 0
                || !Number.isSafeInteger(row.level) || row.level <= 0) {
                throw new Error(`[${ownerName}] 敌方技能编号和等级必须为正整数: table=${tableName}, row=${configRowKey}`);
            }
            if (row.skillId === skillId && row.level === skillLevel) {
                if (skillRow !== null) {
                    throw new Error(`[${ownerName}] 敌方技能等级配置重复: table=${tableName}, skillId=${skillId}, level=${skillLevel}`);
                }
                skillRow = row;
            }
        }
        if (skillRow === null) {
            throw new Error(`[${ownerName}] 敌方技能拆分表缺少配置: table=${tableName}, skillId=${skillId}, level=${skillLevel}`);
        }
        const scriptRegistration = ENEMY_SKILL_SCRIPT_REGISTRATION_MAP.get(skillType);
        if (scriptRegistration === undefined) {
            throw new Error(`[${ownerName}] 敌方技能类型没有对应脚本: skillId=${skillId}, skillType=${skillType}`);
        }
        const scriptName = scriptRegistration.scriptName;
        const componentCtor = js.getClassByName(scriptName) as (new () => HardcodedEnemySkillConfig) | null | undefined;
        if (componentCtor === null || componentCtor === undefined) {
            throw new Error(`[${ownerName}] 敌方技能脚本未注册到 Cocos: skillId=${skillId}, scriptName=${scriptName}`);
        }
        const definition: EnemySkillRuntimeDefinition = {
            skillId: skillId,
            skillType: skillType,
            initializationSkillId: scriptRegistration.initializationSkillId,
            name: this.readRequiredStringField(skillRow.name, tableName, rowKey, 'name'),
            reaction: this.parseNonNegativeNumber(skillRow.reaction, tableName, rowKey, 'reaction'),
            tableName: tableName,
            skillRow: skillRow,
            componentCtor: componentCtor,
        };
        EnemySkillBrainBase._enemySkillDefinitionMap.set(cacheKey, definition);
        return definition;
    }

    /** 将拆分表数值完整应用到技能组件 */
    private applyEnemySkillTableConfig(
        runtimeComponent: HardcodedEnemySkillConfig,
        skillRow: EnemySkillTableRow,
        tableName: string,
        rowKey: string,
    ) {
        const componentConfig = runtimeComponent as unknown as Record<string, unknown>;
        const fieldNameList = Object.keys(skillRow);
        for (let i = 0; i < fieldNameList.length; i++) {
            const fieldName = fieldNameList[i];
            if (fieldName === 'name' || fieldName === 'skillId' || fieldName === 'level') {
                continue;
            }
            const componentFieldName = ENEMY_SKILL_CONFIG_FIELD_MAP[fieldName];
            if (componentFieldName === undefined) {
                throw new Error(`[${this.constructor.name}] 敌方技能拆分表存在未注册字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
            }
            if (!(componentFieldName in runtimeComponent)) {
                throw new Error(`[${this.constructor.name}] 敌方技能组件缺少配置字段: table=${tableName}, row=${rowKey}, field=${fieldName}, componentField=${componentFieldName}`);
            }
            const rawValue = skillRow[fieldName];
            if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) {
                throw new Error(`[${this.constructor.name}] 敌方技能拆分表数值非法: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
            }
            componentConfig[componentFieldName] = rawValue;
        }
    }

    /** 解析正整数 */
    protected parsePositiveInteger(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[${this.constructor.name}] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        const safeValue = Math.floor(numberValue);
        if (safeValue <= 0) {
            throw new Error(`[${this.constructor.name}] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return safeValue;
    }

    /** 解析非负数 */
    protected parseNonNegativeNumber(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[${this.constructor.name}] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (numberValue < 0) {
            throw new Error(`[${this.constructor.name}] 配置字段不能小于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 解析可选正数，空值时使用预制体配置 */
    protected parseOptionalPositiveNumber(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        if (rawValue === undefined || rawValue === null) {
            return null;
        }
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            return null;
        }
        const numberValue = this.parseNonNegativeNumber(rawValue, tableName, rowKey, fieldName);
        if (numberValue <= 0) {
            throw new Error(`[${this.constructor.name}] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 解析可选非负数，空值时使用预制体配置 */
    protected parseOptionalNonNegativeNumber(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        if (rawValue === undefined || rawValue === null) {
            return null;
        }
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            return null;
        }
        return this.parseNonNegativeNumber(rawValue, tableName, rowKey, fieldName);
    }

    /** 读取必填字符串字段 */
    protected readRequiredStringField(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[${this.constructor.name}] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }
}
