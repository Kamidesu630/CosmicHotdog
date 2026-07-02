import { _decorator, CCFloat, CCInteger, Enum, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import {
    BattleSkillCastResult,
    BattleSkillScriptProjectileResult,
    BattleSkillSourceRuntime,
} from '../battleSkillTypes';
import { BaseSkillConfig } from './baseSkillConfig';

const { ccclass, property } = _decorator;

const FULL_CIRCLE_RADIAN = Math.PI * 2;

/** 技能释放模式配置 */
enum TrainChargeConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 列车冲刺脚本投射物几何执行器 */
@ccclass('TrainCharge')
export class TrainCharge extends BaseSkillConfig {
    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 7;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = '都市最终列车';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = 'icon/icon_common_weapon_2';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每{triggerValue}秒，对最近敌人，召来一辆列车从目标周围冲锋穿过，对路径上的敌人造成伤害。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = true;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(TrainChargeConfigCastMode),
        tooltip: '当前原型只保留自动与手动两种释放方式',
    })
    public configCastMode: TrainChargeConfigCastMode = TrainChargeConfigCastMode.AUTO;

    /** 图标资源分包 */
    @property({
        displayName: '图标分包',
        tooltip: '当前技能图标所在分包',
    })
    public configBundleName: string = 'common';

    /** 列车表现预制体 */
    @property({
        type: Prefab,
        displayName: '列车表现预制体',
        tooltip: '拖入列车冲刺实际使用的表现预制体',
    })
    public configTrainEffectPrefab: Prefab | null = null;

    /** 受影响基础属性编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响基础属性ID',
        tooltip: '1 代表吃全部基础属性；当前沿用旧配表含义',
    })
    public configAffectedAttrIdList: number[] = [1];

    /** 受影响词条编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响词条ID',
        tooltip: '当前技能会被这些武器词条放大或改变',
    })
    public configAffectedEntryIdList: number[] = [1, 8, 3];

    /** 每级冷却时间 */
    @property({
        type: [CCFloat],
        displayName: '冷却时间',
        tooltip: '按技能等级配置的主动释放冷却秒数',
    })
    public configCooldownByLevel: number[] = [9, 8, 7, 6, 5];

    /** 每级基础伤害 */
    @property({
        type: [CCFloat],
        displayName: '伤害数值',
        tooltip: '列车命中时使用的基础伤害',
    })
    public configDamageByLevel: number[] = [150, 325, 500, 675, 850];

    /** 自动索敌范围 */
    @property({
        type: CCFloat,
        displayName: '索敌范围',
        tooltip: '优先锁定最近敌人的最大搜索半径',
    })
    public configSearchRange: number = 500;

    /** 碰撞长度 */
    @property({
        type: CCFloat,
        displayName: '碰撞长度',
        tooltip: '列车冲锋矩形判定长度',
    })
    public configHitLength: number = 700;

    /** 碰撞宽度 */
    @property({
        type: CCFloat,
        displayName: '碰撞宽度',
        tooltip: '列车冲锋矩形判定宽度',
    })
    public configHitWidth: number = 200;

    /** 圆周采样半径 */
    @property({
        type: CCFloat,
        displayName: '出生半径',
        tooltip: '围绕目标随机采样列车出现位置的半径',
    })
    public configSpawnRadius: number = 300;

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 回退目标点坐标缓存 */
    private _fallbackTargetWorldPosition: Vec3 = new Vec3();

    /** 圆周起点坐标缓存 */
    private _spawnWorldPosition: Vec3 = new Vec3();

    /** 冲锋方向缓存 */
    private _direction: Vec3 = new Vec3();

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillScriptProjectileResult;

    constructor() {
        super();
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: true,
        };
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            skillId: this.configSkillId,
            skillName: this.configSkillName,
            iconPath: this.configIconPath,
            desc: this.configDesc,
            isUpgrade: this.configIsUpgrade,
            castMode: this.buildConfigCastModeName(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            bundleName: this.configBundleName,
            trainEffectPrefab: this.configTrainEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
            cooldownByLevel: this.configCooldownByLevel.slice(),
            damageByLevel: this.configDamageByLevel.slice(),
            searchRange: this.configSearchRange,
            hitLength: this.configHitLength,
            hitWidth: this.configHitWidth,
            spawnRadius: this.configSpawnRadius,
        };
    }

    /** 把当前枚举释放模式转换成运行时更容易消费的字符串 */
    private buildConfigCastModeName() {
        if (this.configCastMode === TrainChargeConfigCastMode.MANUAL) {
            return 'manual';
        }
        return 'auto';
    }

    /** 构建列车冲刺单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const targetNode = castResult.targetNode;
        const spawnRadius = this.configSpawnRadius;
        if (spawnRadius <= 0) {
            throw new Error(`[TrainCharge] 列车冲刺圆周采样半径必须大于0: skillId=${skillSource.skillId}, spawnRadius=${spawnRadius}`);
        }

        if (targetNode !== null) {
            const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
            if (targetRuntime === null) {
                throw new Error(`[TrainCharge] 列车冲刺目标未注册到单位系统: skillId=${skillSource.skillId}, node=${targetNode.name}`);
            }
            if (targetRuntime.damagePos !== null) {
                targetRuntime.damagePos.getWorldPosition(this._targetWorldPosition);
            } else {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._targetWorldPosition);
            }
        } else {
            this.buildFallbackTargetWorldPosition(skillSource, spawnRadius, this._targetWorldPosition);
        }

        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.37 + waveIndex * 0.61;
        this._spawnWorldPosition.set(
            this._targetWorldPosition.x + Math.cos(randomAngle) * spawnRadius,
            this._targetWorldPosition.y + Math.sin(randomAngle) * spawnRadius,
            0,
        );

        Vec3.subtract(this._direction, this._targetWorldPosition, this._spawnWorldPosition);
        if (this._direction.lengthSqr() <= 0) {
            throw new Error(`[TrainCharge] 列车冲刺方向计算失败，出生点与目标点重合: skillId=${skillSource.skillId}`);
        }
        this._direction.normalize();

        this._projectileResult.spawnWorldPosition.set(this._spawnWorldPosition);
        this._projectileResult.landingWorldPosition.set(this._targetWorldPosition);
        this._projectileResult.direction.set(this._direction);
        this._projectileResult.hasLandingPoint = true;
        return this._projectileResult;
    }

    /** 构建无敌人时的回退目标点 */
    private buildFallbackTargetWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        spawnRadius: number,
        out: Vec3,
    ) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[TrainCharge] 列车冲刺施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(this._fallbackTargetWorldPosition);
        } else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, this._fallbackTargetWorldPosition);
        }

        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
        out.set(
            this._fallbackTargetWorldPosition.x + Math.cos(randomAngle) * spawnRadius,
            this._fallbackTargetWorldPosition.y + Math.sin(randomAngle) * spawnRadius,
            0,
        );
    }
}
