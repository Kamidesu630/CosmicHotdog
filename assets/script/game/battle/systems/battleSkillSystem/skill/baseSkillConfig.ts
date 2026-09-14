import { _decorator, CCFloat, CCInteger, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { BaseWindow } from '../../../../../framework/base/baseWindow';

const { ccclass, property } = _decorator;

/** 技能目标阵营关系 */
export enum BattleSkillTargetRelation {
    SELF = 'self',
    ALLY = 'ally',
    ALLY_EXCEPT_SELF = 'allyExceptSelf',
    ENEMY = 'enemy',
}

/** 技能施法模式 */
export enum BattleSkillCastMode {
    AUTO = 'auto',
    MANUAL = 'manual',
    PASSIVE = 'passive',
}

/** 主动技能瞄准器形状 */
export enum BattleManualSkillIndicatorShape {
    RECT = 'rect',
    CIRCLE = 'circle',
    CONICAL = 'conical',
}

/** 主动技能瞄准器尺寸 */
export interface BattleManualSkillIndicatorSize {
    /** 矩形长度 */
    length: number;
    /** 矩形宽度 */
    width: number;
    /** 圆形半径 */
    radius: number;
}

/** 技能预制体预览配置 */
export interface BattleSkillPrefabConfigPreview {
    /** 技能编号 */
    skillId: number;
    /** 技能名称 */
    skillName: string;
    /** 技能图标路径 */
    iconPath: string;
    /** 技能描述 */
    desc: string;
    /** 是否可升级 */
    isUpgrade: boolean;
    /** 施法模式 */
    castMode: string;
    /** 资源分包名 */
    bundleName: string;
    /** 目标关系 */
    targetRelation?: string;
    /** 额外配置字段 */
    [key: string]: unknown;
}

/** 技能运行时来源配置 */
export interface BattleSkillSourceRuntime {
    /** 来源唯一键 */
    sourceKey: string;
    /** 施法者节点 */
    casterNode: Node;
    /** 阵营编号 */
    campId: number;
    /** 技能编号 */
    skillId: number;
    /** 技能预览配置 */
    skillPreview: BattleSkillPrefabConfigPreview;
    /** 技能脚本实例 */
    skillConfig: BaseSkillConfig;
    /** 技能等级 */
    skillLevel: number;
    /** 同步自动技能冷却显示状态 */
    syncAutoCooldownState(cooldownTotal: number, cooldownRemaining: number): void;
    /** 标记自动技能冷却结束 */
    markAutoCooldownReady(): void;
    /** 当前技能来源是否允许继续自动施法 */
    isAutoCastAllowed(): boolean;
}

/** 技能施法几何结果 */
export interface BattleSkillCastResult {
    /** 施法中心节点 */
    centerNode: Node;
    /** 施法中心世界坐标 */
    centerWorldPosition: Vec3;
    /** 目标节点 */
    targetNode: Node | null;
    /** 目标世界坐标 */
    targetWorldPosition: Vec3;
    /** 施法方向 */
    castDirection: Vec3;
}

/** 单发投射物几何结果 */
export interface BattleSkillScriptProjectileResult {
    /** 出生世界坐标 */
    spawnWorldPosition: Vec3;
    /** 落点世界坐标 */
    landingWorldPosition: Vec3;
    /** 朝向方向 */
    direction: Vec3;
    /** 是否存在落点 */
    hasLandingPoint: boolean;
}

/** 技能脚本内部等待任务 */
interface SkillWaitTask {
    /** 剩余等待时间 */
    remainSeconds: number;
    /** 原始等待时间 */
    totalSeconds: number;
    /** 是否需要回传真实耗时 */
    measureElapsed: boolean;
    /** 测量等待开始时的局内时间 */
    measureStartBattleTime: number;
    /** Promise 结束回调 */
    resolve: ((result: boolean) => void) | ((result: number) => void);
}

/** 技能表公共字段与组件字段映射 */
const SKILL_TABLE_COMMON_FIELD_MAP: Record<string, string> = {
    desc: 'configDesc',
    damage: 'configDamageByLevel',
    cooldown: 'configCooldownByLevel',
    attrId: 'configAffectedAttrIdList',
    entryIdList: 'configAffectedEntryIdList',
};

/** 不写入技能组件的运行时描述字段 */
const SKILL_RUNTIME_METADATA_FIELD_SET: Set<string> = new Set([
    'skillId',
    'skillName',
    'name',
    'iconPath',
    'iconBundle',
    'bundleName',
    'defaultCooldown',
    'isUpgrade',
    'castMode',
    'affectedAttrKeyList',
    'affectedAttrIdList',
    'affectedEntryIdList',
    'damageByLevel',
    'cooldownByLevel',
]);

/** 技能预制体配置基类 */
@ccclass('BaseSkillConfig')
export abstract class BaseSkillConfig extends BaseWindow {
    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '';

    /** 受影响基础属性编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响基础属性ID',
        tooltip: '当前技能会被这些基础属性放大或改变，根据attributeData对应id',
    })
    public configAffectedAttrIdList: number[] = [];

    /** 受影响词条编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响词条ID',
        tooltip: '当前技能会被这些武器词条放大或改变，根据optionData对应id',
    })
    public configAffectedEntryIdList: number[] = [];

    /** 每级冷却时间 */
    @property({
        type: [CCFloat],
        displayName: '冷却时间',
        tooltip: '按技能等级配置的释放冷却秒数',
    })
    public configCooldownByLevel: number[] = [];

    /** 每级基础伤害 */
    @property({
        type: [CCFloat],
        displayName: '伤害数值',
        tooltip: '按技能等级配置的基础伤害',
    })
    public configDamageByLevel: number[] = [];

    /** 有效伤害范围比例基数 */
    @property({
        type: CCFloat,
        displayName: '有效伤害范围比例基数',
        tooltip: '技能范围提升只放大有效伤害范围的百分比部分，1 为标准收益，2 为双倍收益',
    })
    public configEffectiveDamageRangeScaleBase: number = 1;

    /** 是否启用子弹特效比例缩放 */
    @property({
        displayName: '特效比例缩放',
        tooltip: '勾选后，按最终命中直径与爆炸直径自动缩放弹丸根节点和命中特效根节点',
    })
    public configEnableProjectileEffectScale: boolean = false;

    /** 爆炸特效原始像素直径 */
    @property({
        type: CCFloat,
        displayName: '爆炸特效原始像素直径',
        tooltip: '命中特效资源在未缩放时的原始直径像素值',
        visible(this: BaseSkillConfig) {
            return this.configEnableProjectileEffectScale;
        },
    })
    public configExplosionEffectBasePixelDiameter: number = 150;

    /** 弹丸原始像素直径 */
    @property({
        type: CCFloat,
        displayName: '弹丸原始像素直径',
        tooltip: '弹丸资源在未缩放时的原始直径像素值',
        visible(this: BaseSkillConfig) {
            return this.configEnableProjectileEffectScale;
        },
    })
    public configProjectileBasePixelDiameter: number = 75;

    /** 是否按飞行时长计算速度 */
    @property({
        displayName: '子弹飞行速度自定义',
        tooltip: '勾选后不直接使用速度配置，而是按起点到终点距离和飞行时长反推最终飞行速度',
    })
    public configEnableProjectileDurationSpeed: boolean = false;

    /** 子弹飞行时长 */
    @property({
        type: CCFloat,
        displayName: '子弹飞行时长',
        tooltip: '仅在开启子弹飞行速度自定义后生效，表示从起点飞到终点期望耗时',
        visible(this: BaseSkillConfig) {
            return this.configEnableProjectileDurationSpeed;
        },
    })
    public configProjectileFlyDuration: number = 0.5;

    /** 预制体配置快照缓存 */
    private _prefabConfigPreviewCache: BattleSkillPrefabConfigPreview | null = null;

    /** 当前全部等待任务 */
    private _waitTaskList: SkillWaitTask[] = [];

    /** 构建当前预制体配置快照 */
    public abstract buildPrefabConfigPreview(): BattleSkillPrefabConfigPreview;

    /** 读取当前技能固定施法模式 */
    protected abstract getSkillCastMode(): BattleSkillCastMode;

    /** 当前技能是否允许升级 */
    protected abstract getSkillIsUpgrade(): boolean;

    /** 读取当前技能预制体配置快照缓存 */
    public getPrefabConfigPreview() {
        if (this._prefabConfigPreviewCache !== null) {
            return this._prefabConfigPreviewCache;
        }
        this._prefabConfigPreviewCache = this.buildPrefabConfigPreview();
        return this._prefabConfigPreviewCache;
    }

    /** 应用由技能拆分表生成的运行时配置 */
    public applyRuntimeConfigPreview(preview: BattleSkillPrefabConfigPreview) {
        const previewRecord = preview as Record<string, unknown>;
        const componentRecord = this as unknown as Record<string, unknown>;
        const fieldNameList = Object.keys(previewRecord);
        for (let i = 0; i < fieldNameList.length; i++) {
            const fieldName = fieldNameList[i];
            if (SKILL_RUNTIME_METADATA_FIELD_SET.has(fieldName)) {
                continue;
            }
            const mappedFieldName = SKILL_TABLE_COMMON_FIELD_MAP[fieldName];
            const componentFieldName = mappedFieldName === undefined
                ? `config${fieldName.charAt(0).toUpperCase()}${fieldName.slice(1)}`
                : mappedFieldName;
            if (!(componentFieldName in componentRecord)) {
                throw new Error(`[BaseSkillConfig] 技能表字段没有对应组件配置: skillId=${preview.skillId}, field=${fieldName}, componentField=${componentFieldName}`);
            }
            componentRecord[componentFieldName] = this.cloneAndValidateRuntimeField(
                preview.skillId,
                fieldName,
                previewRecord[fieldName],
                componentRecord[componentFieldName],
            );
        }
        this._prefabConfigPreviewCache = null;
    }

    /** 校验并复制技能表字段，防止共享数组被技能运行状态修改 */
    private cloneAndValidateRuntimeField(
        skillId: number,
        fieldName: string,
        rawValue: unknown,
        currentValue: unknown,
    ) {
        if (Array.isArray(currentValue)) {
            if (!Array.isArray(rawValue)) {
                throw new Error(`[BaseSkillConfig] 技能表数组字段非法: skillId=${skillId}, field=${fieldName}`);
            }
            const result: number[] = new Array<number>(rawValue.length);
            for (let i = 0; i < rawValue.length; i++) {
                const itemValue = rawValue[i];
                if (typeof itemValue !== 'number' || !Number.isFinite(itemValue)) {
                    throw new Error(`[BaseSkillConfig] 技能表数组项非法: skillId=${skillId}, field=${fieldName}, index=${i}, value=${itemValue}`);
                }
                result[i] = itemValue;
            }
            return result;
        }
        if (typeof currentValue !== typeof rawValue) {
            throw new Error(`[BaseSkillConfig] 技能表字段类型不匹配: skillId=${skillId}, field=${fieldName}, expected=${typeof currentValue}, actual=${typeof rawValue}`);
        }
        if (typeof rawValue === 'number' && !Number.isFinite(rawValue)) {
            throw new Error(`[BaseSkillConfig] 技能表数值字段非法: skillId=${skillId}, field=${fieldName}, value=${rawValue}`);
        }
        return rawValue;
    }

    /** 当前技能是否允许手动释放 */
    public isManualCastSkill() {
        return this.getSkillCastMode() === BattleSkillCastMode.MANUAL;
    }

    /** 当前技能是否完全由脚本自身管理自动释放循环 */
    public isSelfManagedAutoSkill?(): boolean;

    /** 技能来源注册后的常驻表现入口 */
    public onSkillSourceRegistered?(
        skillSource: BattleSkillSourceRuntime,
    ): Promise<void>;

    /** 技能来源注销前的常驻表现清理入口 */
    public onSkillSourceUnregistered?(
        skillSource: BattleSkillSourceRuntime,
    ): void;

    /** 技能来源所属单位击杀敌人后的回调 */
    public onKillEnemy?(
        skillSource: BattleSkillSourceRuntime,
        killCount: number,
    ): Promise<void> | void;

    /** 同一英雄的武器技能完成一次施放后的回调 */
    public onHeroWeaponSkillCast?(
        skillSource: BattleSkillSourceRuntime,
        weaponSkillSource: BattleSkillSourceRuntime,
        castResult?: BattleSkillCastResult,
    ): Promise<void> | void;

    /** 是否在注册后立刻进入冷却，而不是直接获得一次可释放次数 */
    public shouldStartCooldownOnRegister?(
        skillSource: BattleSkillSourceRuntime,
    ): boolean;

    /** 无目标时是否允许本次投射物技能继续释放 */
    public canCastWithoutTarget?(
        skillSource: BattleSkillSourceRuntime,
    ): boolean;

    /** 技能整体开始前的表现入口 */
    public onCastStart?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ): Promise<void>;

    /** 技能整体结束后的表现入口 */
    public onCastEnd?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ): Promise<void>;

    /** 执行一次技能脚本自定义释放 */
    public cast?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ): Promise<void>;

    /** 构建单发投射物几何结果 */
    public buildProjectileResult?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ): BattleSkillScriptProjectileResult;

    /** 技能系统逐帧推进等待队列 */
    public updateSkillWaitTask(deltaTime: number) {
        if (!Number.isFinite(deltaTime)) {
            throw new Error(`[BaseSkillConfig] 帧增量非法: deltaTime=${deltaTime}`);
        }
        if (deltaTime <= 0) {
            return;
        }
        if (this._waitTaskList.length <= 0) {
            return;
        }

        for (let i = this._waitTaskList.length - 1; i >= 0; i--) {
            const task = this._waitTaskList[i];
            task.remainSeconds -= deltaTime;
            if (task.remainSeconds > 0) {
                continue;
            }

            this._waitTaskList.splice(i, 1);
            if (task.measureElapsed) {
                const elapsedSeconds = app.combatData.battleTimeSystem.elapsedSeconds - task.measureStartBattleTime;
                (task.resolve as (result: number) => void)(elapsedSeconds);
                continue;
            }
            (task.resolve as (result: boolean) => void)(true);
        }
    }

    /** 取消当前技能脚本全部等待任务 */
    public cancelAllSkillWaitTask() {
        if (this._waitTaskList.length <= 0) {
            return;
        }

        const waitTaskList = this._waitTaskList.slice();
        this._waitTaskList.length = 0;
        for (let i = 0; i < waitTaskList.length; i++) {
            const task = waitTaskList[i];
            if (task.measureElapsed) {
                (task.resolve as (result: number) => void)(-1);
                continue;
            }
            (task.resolve as (result: boolean) => void)(false);
        }
    }

    /** 等待一段秒数 */
    protected waitForSeconds(seconds: number) {
        const safeSeconds = Number(seconds);
        if (!Number.isFinite(safeSeconds)) {
            throw new Error(`[BaseSkillConfig] 等待秒数非法: seconds=${seconds}`);
        }
        if (safeSeconds <= 0) {
            return Promise.resolve(true);
        }
        return new Promise<boolean>((resolve) => {
            this._waitTaskList.push({
                remainSeconds: safeSeconds,
                totalSeconds: safeSeconds,
                measureElapsed: false,
                measureStartBattleTime: 0,
                resolve: resolve,
            });
        });
    }

    /** 等待一段秒数并回传真实耗时 */
    protected waitForSecondsAndMeasure(seconds: number) {
        const safeSeconds = Number(seconds);
        if (!Number.isFinite(safeSeconds)) {
            throw new Error(`[BaseSkillConfig] 等待秒数非法: seconds=${seconds}`);
        }
        if (safeSeconds <= 0) {
            return Promise.resolve(0);
        }
        return new Promise<number>((resolve) => {
            this._waitTaskList.push({
                remainSeconds: safeSeconds,
                totalSeconds: safeSeconds,
                measureElapsed: true,
                measureStartBattleTime: app.combatData.battleTimeSystem.elapsedSeconds,
                resolve: resolve,
            });
        });
    }

    /** 构建公共技能预览字段 */
    protected buildBasePrefabConfigPreview() {
        const preview: BattleSkillPrefabConfigPreview = {
            skillId: 0,
            skillName: '',
            iconPath: '',
            desc: this.configDesc,
            isUpgrade: this.getSkillIsUpgrade(),
            castMode: this.getSkillCastMode(),
            bundleName: '',
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
        };
        if (this.configCooldownByLevel.length > 0) {
            preview['cooldownByLevel'] = this.configCooldownByLevel.slice();
        }
        if (this.configDamageByLevel.length > 0) {
            preview['damageByLevel'] = this.configDamageByLevel.slice();
        }
        preview['effectiveDamageRangeScaleBase'] = this.configEffectiveDamageRangeScaleBase;
        preview['enableProjectileEffectScale'] = this.configEnableProjectileEffectScale;
        preview['explosionEffectBasePixelDiameter'] = this.configExplosionEffectBasePixelDiameter;
        preview['projectileBasePixelDiameter'] = this.configProjectileBasePixelDiameter;
        preview['enableProjectileDurationSpeed'] = this.configEnableProjectileDurationSpeed;
        preview['projectileFlyDuration'] = this.configProjectileFlyDuration;
        return preview;
    }

    /** 按等级读取公共数组数值 */
    protected readLevelNumberConfigValue(levelValue: number[], skillLevel: number, fieldName: string) {
        const safeSkillLevel = skillLevel | 0;
        if (safeSkillLevel <= 0) {
            throw new Error(`[BaseSkillConfig] 技能等级超出配置范围: field=${fieldName}, skillLevel=${skillLevel}`);
        }
        if (levelValue.length <= 0) {
            throw new Error(`[BaseSkillConfig] 技能配置数组不能为空: field=${fieldName}, skillLevel=${skillLevel}`);
        }
        /** 等级超过配置数组长度时，复用最后一级数值。 */
        const levelIndex = Math.min(safeSkillLevel - 1, levelValue.length - 1);
        const value = Number(levelValue[levelIndex]);
        if (!Number.isFinite(value)) {
            throw new Error(`[BaseSkillConfig] 技能配置字段不是数字: field=${fieldName}, skillLevel=${skillLevel}, value=${levelValue[levelIndex]}`);
        }
        return value;
    }

    /** 是否启用子弹特效比例缩放 */
    protected shouldUseProjectileEffectScale() {
        return this.configEnableProjectileEffectScale;
    }

    /** 是否启用按飞行时长反推速度 */
    protected shouldUseProjectileDurationSpeed() {
        return this.configEnableProjectileDurationSpeed;
    }

    /** 构建弹丸根节点缩放 */
    protected buildProjectileVisualScale(finalHitRadius: number) {
        if (!this.shouldUseProjectileEffectScale()) {
            return 1;
        }
        if (finalHitRadius <= 0) {
            throw new Error(`[BaseSkillConfig] 弹丸命中半径必须大于0: radius=${finalHitRadius}`);
        }
        const basePixelDiameter = this.configProjectileBasePixelDiameter;
        if (basePixelDiameter <= 0) {
            throw new Error(`[BaseSkillConfig] 弹丸原始像素直径必须大于0: diameter=${basePixelDiameter}`);
        }
        return finalHitRadius * 2 / basePixelDiameter;
    }

    /** 构建命中特效根节点缩放 */
    protected buildExplosionEffectScale(finalExplosionRadius: number) {
        if (!this.shouldUseProjectileEffectScale()) {
            return 1;
        }
        if (finalExplosionRadius <= 0) {
            throw new Error(`[BaseSkillConfig] 爆炸半径必须大于0: radius=${finalExplosionRadius}`);
        }
        const basePixelDiameter = this.configExplosionEffectBasePixelDiameter;
        if (basePixelDiameter <= 0) {
            throw new Error(`[BaseSkillConfig] 爆炸特效原始像素直径必须大于0: diameter=${basePixelDiameter}`);
        }
        return finalExplosionRadius * 2 / basePixelDiameter;
    }

    /** 按起点终点距离和飞行时长反推飞行速度 */
    protected buildProjectileFlySpeedByDuration(
        startWorldPosition: Vec3,
        endWorldPosition: Vec3,
        defaultFlySpeed: number,
    ) {
        if (!this.shouldUseProjectileDurationSpeed()) {
            return defaultFlySpeed;
        }
        if (defaultFlySpeed <= 0) {
            throw new Error(`[BaseSkillConfig] 默认飞行速度必须大于0: speed=${defaultFlySpeed}`);
        }
        const flyDuration = this.configProjectileFlyDuration;
        if (flyDuration <= 0) {
            throw new Error(`[BaseSkillConfig] 子弹飞行时长必须大于0: duration=${flyDuration}`);
        }
        const distance = Vec3.distance(startWorldPosition, endWorldPosition);
        if (distance <= 0) {
            return defaultFlySpeed;
        }
        return distance / flyDuration;
    }

}
