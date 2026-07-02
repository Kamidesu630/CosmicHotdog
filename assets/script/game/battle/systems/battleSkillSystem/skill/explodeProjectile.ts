import { _decorator, CCFloat, CCInteger, Enum, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { MissileBullet } from '../../../../weapon/bullet/missileBullet';
import {
    BattleManualSkillIndicatorShape,
    BattleManualSkillIndicatorSize,
    BattleSkillCastResult,
    BattleSkillScriptProjectileResult,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseManualSkillConfig } from './baseManualSkillConfig';

const { ccclass, property } = _decorator;

/** 技能释放模式配置 */
enum ExplodeProjectileConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 爆炸投射物技能几何执行器 */
@ccclass('ExplodeProjectile')
export class ExplodeProjectile extends BaseManualSkillConfig {
    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 3;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = 'aoe爆炸攻击';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = 'icon/icon_common_skill_2';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每10秒，朝当前瞄准方向发射1枚爆炸弹，命中后在小范围内爆炸，对敌人造成5000点伤害。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = false;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(ExplodeProjectileConfigCastMode),
        tooltip: '当前原型只保留自动与手动两种释放方式',
    })
    public configCastMode: ExplodeProjectileConfigCastMode = ExplodeProjectileConfigCastMode.MANUAL;

    /** 图标资源分包 */
    @property({
        displayName: '图标分包',
        tooltip: '当前技能图标所在分包',
    })
    public configBundleName: string = 'common';

    /** 爆炸弹预制体 */
    @property({
        type: Prefab,
        displayName: '爆炸弹预制体',
        tooltip: '拖入爆炸投射物实际使用的弹丸预制体',
    })
    public configProjectilePrefab: Prefab | null = null;

    /** 爆炸命中特效预制体 */
    @property({
        type: Prefab,
        displayName: '爆炸命中特效',
        tooltip: '拖入爆炸弹命中后播放的特效预制体',
    })
    public configHitEffectPrefab: Prefab | null = null;

    /** 受影响基础属性编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响基础属性ID',
        tooltip: '当前沿用旧配表含义',
    })
    public configAffectedAttrIdList: number[] = [1001, 1013];

    /** 受影响词条编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响词条ID',
        tooltip: '当前技能会被这些武器词条放大或改变',
    })
    public configAffectedEntryIdList: number[] = [1];

    /** 冷却时间 */
    @property({
        type: CCFloat,
        displayName: '冷却时间',
        tooltip: '技能释放冷却秒数',
    })
    public configCooldown: number = 20;

    /** 基础伤害 */
    @property({
        type: CCFloat,
        displayName: '伤害数值',
        tooltip: '爆炸弹命中时使用的基础伤害',
    })
    public configDamage: number = 5000;

    /** 飞行距离 */
    @property({
        type: CCFloat,
        displayName: '最大飞行距离',
        tooltip: '瞄准方向终点距离，未命中目标时飞到该距离后爆炸',
    })
    public configFlyDistance: number = 1500;

    /** 飞行速度 */
    @property({
        type: CCFloat,
        displayName: '飞行速度',
        tooltip: '爆炸弹飞行速度',
    })
    public configFlySpeed: number = 750;

    /** 爆炸半径 */
    @property({
        type: CCFloat,
        displayName: '爆炸半径',
        tooltip: '命中后圆形伤害范围半径',
    })
    public configExplosionRadius: number = 250;

    /** 沿途命中判定半径 */
    @property({
        type: CCFloat,
        displayName: '沿途命中半径',
        tooltip: '弹丸飞行途中检测敌人的圆形判定半径，命中后立即爆炸',
    })
    public configTouchHitRadius: number = 80;

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillScriptProjectileResult;

    constructor() {
        super();
        this.configIndicatorShape = 'rect' as never;
        this.configIndicatorRectLength = this.configFlyDistance;
        this.configIndicatorRectWidth = this.configTouchHitRadius * 2;
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: false,
        };
    }

    /** 读取主动技能瞄准器形状 */
    public getManualIndicatorShape() {
        return BattleManualSkillIndicatorShape.RECT;
    }

    /** 读取主动技能瞄准器尺寸 */
    public getManualIndicatorSize(skillLevel: number) {
        void skillLevel;
        const indicatorSize: BattleManualSkillIndicatorSize = {
            length: this.configFlyDistance,
            width: this.configTouchHitRadius * 2,
            radius: 0,
        };
        return indicatorSize;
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
            targetKey: 'aimDirection',
            triggerKey: 'activeCast',
            bundleName: this.configBundleName,
            projectilePrefab: this.configProjectilePrefab,
            hitEffectPrefab: this.configHitEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
            cooldown: this.configCooldown,
            damage: this.configDamage,
            flyDistance: this.configFlyDistance,
            flySpeed: this.configFlySpeed,
            explosionRadius: this.configExplosionRadius,
            hitRadius: this.configExplosionRadius,
        };
    }

    /** 把当前枚举释放模式转换成运行时更容易消费的字符串 */
    private buildConfigCastModeName() {
        if (this.configCastMode === ExplodeProjectileConfigCastMode.MANUAL) {
            return 'manual';
        }
        return 'auto';
    }

    /** 构建爆炸投射物单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        void projectileIndex;
        void waveIndex;
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[ExplodeProjectile] 爆炸投射物缺少有效方向: skillId=${skillSource.skillId}`);
        }

        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        this._projectileResult.spawnWorldPosition.set(this._casterWorldPosition);
        this._projectileResult.direction.set(castResult.castDirection);
        this._projectileResult.landingWorldPosition.set(
            this._casterWorldPosition.x + this._projectileResult.direction.x * this.configFlyDistance,
            this._casterWorldPosition.y + this._projectileResult.direction.y * this.configFlyDistance,
            this._casterWorldPosition.z,
        );
        this._projectileResult.hasLandingPoint = false;
        return this._projectileResult;
    }

    /** 注册时预注册对象池 */
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        return Promise.resolve();
    }

    /** 手动触发一次爆炸投射物 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        const projectileResult = this.buildProjectileResult(skillSource, castResult, 0, 0);
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId);
        const hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.setWorldPosition(projectileResult.spawnWorldPosition);
        bulletNode.angle = Math.atan2(projectileResult.direction.y, projectileResult.direction.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode, skillSource.skillId);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = hitEffectKey;
        bulletScript.flySpeed = this.configFlySpeed;
        bulletScript.flyDistance = this.configFlyDistance;
        bulletScript.hitRadius = this.configTouchHitRadius;
        bulletScript.damageRange = this.configExplosionRadius;
        bulletScript.explodeOnTouchTarget = true;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.skillEffectList = this.buildEffectList();
        bulletScript.skillEffectContext = this.buildEffectContext(skillSource);
        bulletScript.setTargetData(null, projectileResult.landingWorldPosition);
        bulletScript.initBullet(projectileResult.direction, skillSource.campId);
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ExplodeProjectile] 爆炸投射物施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 构建伤害效果列表 */
    private buildEffectList() {
        const damageValue = this.configDamage;
        if (damageValue <= 0) {
            throw new Error(`[ExplodeProjectile] 伤害必须大于0: damage=${damageValue}`);
        }
        const effectList: EffectRuntime[] = [{
            effectId: 0,
            name: 'explodeProjectileDamage',
            effectKey: 'damage',
            value: damageValue,
            duration: 0,
        }];
        return effectList;
    }

    /** 构建效果上下文 */
    private buildEffectContext(skillSource: BattleSkillSourceRuntime) {
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        return effectContext;
    }

    /** 确保弹丸对象池已注册 */
    private ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            if (this.configProjectilePrefab === null) {
                throw new Error(`[ExplodeProjectile] 弹丸预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                projectilePoolKey,
                this.configProjectilePrefab,
                4,
                9999,
                'MissileBullet',
            );
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }

        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        if (this.configHitEffectPrefab === null) {
            throw new Error(`[ExplodeProjectile] 命中特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            hitEffectPoolKey,
            this.configHitEffectPrefab,
            4,
            9999,
        );
        this._registeredHitEffectPoolKeySet.add(hitEffectPoolKey);
    }

    /** 读取导弹脚本 */
    private getBulletScript(bulletNode: Node, skillId: number) {
        const bulletScript = bulletNode.getComponent(MissileBullet);
        if (bulletScript === null) {
            throw new Error(`[ExplodeProjectile] 弹丸节点缺少 MissileBullet 组件: skillId=${skillId}, node=${bulletNode.name}`);
        }
        return bulletScript;
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_explodeProjectile_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_explodeProjectile_hit`;
    }
}
