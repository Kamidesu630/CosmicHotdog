import { _decorator, Animation, Node, Prefab, UITransform, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { PierceProjectile } from './pierceProjectile';

const { ccclass } = _decorator;
/** 狐爷冲击技能编号 */
const FOX_RUSH_SKILL_ID = 107;
/** 技能资源分包 */
const FOX_RUSH_BUNDLE = 'skill';
/** 狐爷弹丸资源路径 */
const FOX_RUSH_PROJECTILE_PREFAB_PATH = 'heroSkill/hero/foxRush/prefab/foxRushBullet';
/** 狐爷命中特效资源路径 */
const FOX_RUSH_HIT_EFFECT_PREFAB_PATH = 'heroSkill/hero/foxRush/prefab/foxRushBoom';
/** 狐爷增益区域资源路径 */
const FOX_RUSH_ZONE_EFFECT_PREFAB_PATH = 'heroSkill/hero/foxRush/prefab/foxRushFire';
/** 狐爷水波涟漪资源路径 */
const FOX_RUSH_WATER_RIPPLE_PREFAB_PATH = 'heroSkill/hero/foxRush/prefab/foxRushWater';
/** 弹丸表现基准直径 */
const FOX_RUSH_PROJECTILE_BASE_PIXEL_DIAMETER = 100;
/** 命中特效表现基准直径 */
const FOX_RUSH_HIT_EFFECT_BASE_PIXEL_DIAMETER = 100;
/** 增益区域特效预热数量 */
const ZONE_EFFECT_WARM_COUNT = 1;
/** 增益区域特效最大数量 */
const ZONE_EFFECT_MAX_COUNT = 2;
/** 水波涟漪特效预热数量 */
const WATER_RIPPLE_EFFECT_WARM_COUNT = 12;
/** 水波涟漪特效最大数量 */
const WATER_RIPPLE_EFFECT_MAX_COUNT = 100;

/** 狐爷冲击技能配置 */
@ccclass('FoxRush')
export class FoxRush extends PierceProjectile {
    /** 冲击区域展开速度 */
    public configZoneExpandSpeed: number = 750;

    /** 增益区域特效预制体 */
    private _zoneEffectPrefab: Prefab | null = null;

    /** 水波涟漪特效 */
    private _waterRipplePrefab: Prefab | null = null;

    /** 当前增益区域特效节点 */
    private _zoneEffectNode: Node | null = null;

    /** 增益区域特效异步创建版本 */
    private _zoneEffectVersion: number = 0;

    /** 增益区域特效对象池是否已注册 */
    private _isZoneEffectPoolRegistered: boolean = false;

    /** 水波涟漪特效对象池是否已注册 */
    private _isWaterRippleEffectPoolRegistered: boolean = false;

    /** 增益区域持续时间 */
    public configZoneDurationSeconds: number = 6;

    /** 主动技能冷却速度增益 */
    public configZoneSkillCooldownPercent: number = 20;

    /** 技能伤害增益 */
    public configZoneSkillDamagePercent: number = 20;

    /** 矩形范围起点世界坐标 */
    private _zoneStartWorldPosition: Vec3 = new Vec3();

    /** 矩形范围朝向 */
    private _zoneDirection: Vec3 = new Vec3();

    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 当前注册的技能来源 */
    private _skillSource: BattleSkillSourceRuntime | null = null;

    /** 当前范围已持续时间 */
    private _zoneElapsedSeconds: number = 0;

    /** 当前增益区域特效已显示长度 */
    private _zoneEffectVisibleLength: number = 0;

    /** 当前范围是否生效 */
    private _isZoneActive: boolean = false;

    /** 玩家是否处于当前范围内 */
    private _isHeroInsideZone: boolean = false;

    constructor() {
        super();
        this.configDesc = '每7秒，朝当前瞄准方向发射1枚贯穿弹，对路径上的敌人造成100点伤害，并生成持续6秒的冲击区域。身处区域时，主动技能冷却速度和技能伤害提升20%。';
        this.configAffectedAttrIdList = [1001];
        this.configAffectedEntryIdList = [107];
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== FOX_RUSH_SKILL_ID) {
            throw new Error(`[FoxRush] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configDesc = '朝瞄准方向释放狐爷，对路径上的敌人造成伤害，并生成增益区域。';
        this.configAffectedAttrIdList = [1001];
        this.configAffectedEntryIdList = [107];
        this.configCooldownByLevel = [8];
        this.configDamageByLevel = [100];
        this.configEffectiveDamageRangeScaleBase = 1;
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = FOX_RUSH_HIT_EFFECT_BASE_PIXEL_DIAMETER;
        this.configProjectileBasePixelDiameter = FOX_RUSH_PROJECTILE_BASE_PIXEL_DIAMETER;
        this.configEnableProjectileDurationSpeed = true;
        this.configProjectileFlyDuration = 2;
        this.configAutoCastSearchRange = 800;
        this.configNeedManualAim = true;
        this.configIndicatorShape = 'rect' as never;
        this.configFlyDistance = 500;
        this.configHitWidth = 100;
        this.configZoneExpandSpeed = 750;
        this.configZoneDurationSeconds = 6;
        this.configZoneSkillCooldownPercent = 20;
        this.configZoneSkillDamagePercent = 20;
    }

    /** 构建当前技能配置快照 */
    public buildPrefabConfigPreview() {
        return {
            ...super.buildPrefabConfigPreview(),
            zoneExpandSpeed: this.configZoneExpandSpeed,
            zoneDurationSeconds: this.configZoneDurationSeconds,
            zoneSkillCooldownPercent: this.configZoneSkillCooldownPercent,
            zoneSkillDamagePercent: this.configZoneSkillDamagePercent,
        };
    }

    /** 释放贯穿弹并刷新本次冲击区域 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        await super.cast(skillSource, castResult);
        app.audioMgr.playHero2Skill2Clip();
        await this.activateZone(skillSource, castResult);
    }

    /** 技能注册时缓存来源并预注册弹丸对象池 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        const prefabList = await Promise.all([
            app.loadResMgr.loadAsset<Prefab>(FOX_RUSH_PROJECTILE_PREFAB_PATH, Prefab, FOX_RUSH_BUNDLE),
            app.loadResMgr.loadAsset<Prefab>(FOX_RUSH_HIT_EFFECT_PREFAB_PATH, Prefab, FOX_RUSH_BUNDLE),
            app.loadResMgr.loadAsset<Prefab>(FOX_RUSH_ZONE_EFFECT_PREFAB_PATH, Prefab, FOX_RUSH_BUNDLE),
            app.loadResMgr.loadAsset<Prefab>(FOX_RUSH_WATER_RIPPLE_PREFAB_PATH, Prefab, FOX_RUSH_BUNDLE),
        ]);
        this.configProjectilePrefab = prefabList[0];
        this.configHitEffectPrefab = prefabList[1];
        this._zoneEffectPrefab = prefabList[2];
        this._waterRipplePrefab = prefabList[3];
        this._skillSource = skillSource;
        this.ensureZoneEffectPoolRegistered(skillSource.skillId);
        this.ensureWaterRippleEffectPoolRegistered(skillSource.skillId);
        await super.onSkillSourceRegistered(skillSource);
    }

    /** 技能卸载时移除范围增益 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this.deactivateZone(skillSource);
        this._skillSource = null;
    }

    /** 狐爷冲击弹丸需要按左右半球翻转视觉 */
    protected shouldFlipProjectileVisualVertically() {
        return true;
    }

    /** 狐爷冲击命中每个目标时播放特效 */
    protected shouldPlayHitEffectOnTarget() {
        return true;
    }

    /** 构建狐爷冲击弹丸帧事件水波特效配置 */
    protected buildProjectileAnimationEventEffectConfig(skillSource: BattleSkillSourceRuntime) {
        this.ensureWaterRippleEffectPoolRegistered(skillSource.skillId);
        return {
            poolKey: this.buildWaterRippleEffectPoolKey(skillSource.skillId),
            anchorNodeName: 'water',
            parentNode: app.combatData.worldRoot.mapRoot,
        };
    }

    /** 逐帧检查存续区域与玩家位置 */
    public updateSkillWaitTask(deltaTime: number) {
        super.updateSkillWaitTask(deltaTime);
        if (!this._isZoneActive) {
            return;
        }
        this._zoneElapsedSeconds += deltaTime;
        const skillSource = this.getRegisteredSkillSource();
        if (this._zoneElapsedSeconds >= this.configZoneDurationSeconds) {
            this.deactivateZone(skillSource);
            return;
        }
        this.refreshZoneEffectLength();
        this.refreshZoneBuffState(skillSource);
    }

    /** 激活新的固定矩形范围 */
    private async activateZone(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.deactivateZone(skillSource);
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(skillSource.casterNode, this._zoneStartWorldPosition);
        this._zoneDirection.set(castResult.castDirection);
        this._zoneElapsedSeconds = 0;
        this._zoneEffectVisibleLength = 0;
        this._isZoneActive = true;
        await this.createZoneEffect(skillSource);
        this.refreshZoneBuffState(skillSource);
    }

    /** 刷新玩家在范围内的增益状态 */
    private refreshZoneBuffState(skillSource: BattleSkillSourceRuntime) {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(skillSource.casterNode, this._heroWorldPosition);
        const isHeroInsideZone = this.isWorldPositionInsideZone(this._heroWorldPosition);
        if (isHeroInsideZone === this._isHeroInsideZone) {
            return;
        }
        this._isHeroInsideZone = isHeroInsideZone;
        if (isHeroInsideZone) {
            this.applyZoneBuff(skillSource);
            return;
        }
        app.combatData.battleEffectSystem.removeTimedEffectsBySource(skillSource.casterNode, this.buildZoneEffectSourceKey(skillSource));
    }

    /** 判断世界坐标是否位于固定矩形范围 */
    private isWorldPositionInsideZone(worldPosition: Vec3) {
        /** 坐标相对范围起点的横向偏移 */
        const offsetX = worldPosition.x - this._zoneStartWorldPosition.x;
        /** 坐标相对范围起点的纵向偏移 */
        const offsetY = worldPosition.y - this._zoneStartWorldPosition.y;
        /** 沿施法方向的投影长度 */
        const forwardDistance = offsetX * this._zoneDirection.x + offsetY * this._zoneDirection.y;
        if (forwardDistance < 0 || forwardDistance > this.configFlyDistance) {
            return false;
        }
        /** 相对施法方向的垂直距离 */
        const lateralDistance = Math.abs(offsetX * -this._zoneDirection.y + offsetY * this._zoneDirection.x);
        return lateralDistance <= this.configHitWidth * 0.5;
    }

    /** 施加区域内生效的临时增益 */
    private applyZoneBuff(skillSource: BattleSkillSourceRuntime) {
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
            timedEffectSourceKey: this.buildZoneEffectSourceKey(skillSource),
        };
        const effectList: EffectRuntime[] = [
            {
                effectId: 0,
                name: 'foxRushSkillCooldown',
                effectKey: 'addSkillCooldownPct',
                value: this.configZoneSkillCooldownPercent,
                duration: this.configZoneDurationSeconds - this._zoneElapsedSeconds,
            },
            {
                effectId: 0,
                name: 'foxRushSkillDamage',
                effectKey: 'addSkillDamagePct',
                value: this.configZoneSkillDamagePercent,
                duration: this.configZoneDurationSeconds - this._zoneElapsedSeconds,
            },
        ];
        app.combatData.battleEffectSystem.applyEffectList(effectList, effectContext, skillSource.casterNode);
    }

    /** 关闭范围并移除仍存在的区域增益 */
    private deactivateZone(skillSource: BattleSkillSourceRuntime) {
        this.releaseZoneEffectNode(skillSource.skillId);
        app.combatData.battleEffectSystem.removeTimedEffectsBySource(skillSource.casterNode, this.buildZoneEffectSourceKey(skillSource));
        this._zoneElapsedSeconds = 0;
        this._zoneEffectVisibleLength = 0;
        this._isZoneActive = false;
        this._isHeroInsideZone = false;
    }

    /** 获取当前注册的技能来源 */
    private getRegisteredSkillSource() {
        const skillSource = this._skillSource;
        if (skillSource === null) {
            throw new Error('[FoxRush] 技能来源未注册');
        }
        return skillSource;
    }

    /** 构建当前区域的持续效果来源键 */
    private buildZoneEffectSourceKey(skillSource: BattleSkillSourceRuntime) {
        return `foxRushZone_${skillSource.casterNode.uuid}_${skillSource.skillId}`;
    }

    /** 确保增益区域特效对象池已注册 */
    private ensureZoneEffectPoolRegistered(skillId: number) {
        if (this._isZoneEffectPoolRegistered) {
            return;
        }
        if (this._zoneEffectPrefab === null) {
            throw new Error(`[FoxRush] 增益区域特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            this.buildZoneEffectPoolKey(skillId),
            this._zoneEffectPrefab,
            ZONE_EFFECT_WARM_COUNT,
            ZONE_EFFECT_MAX_COUNT,
        );
        this._isZoneEffectPoolRegistered = true;
    }

    /** 确保水波涟漪特效对象池已注册并预热 */
    private ensureWaterRippleEffectPoolRegistered(skillId: number) {
        if (this._isWaterRippleEffectPoolRegistered) {
            return;
        }
        if (this._waterRipplePrefab === null) {
            throw new Error(`[FoxRush] 水波涟漪特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            this.buildWaterRippleEffectPoolKey(skillId),
            this._waterRipplePrefab,
            WATER_RIPPLE_EFFECT_WARM_COUNT,
            WATER_RIPPLE_EFFECT_MAX_COUNT,
        );
        this._isWaterRippleEffectPoolRegistered = true;
    }

    /** 创建并初始化固定增益区域特效 */
    private async createZoneEffect(skillSource: BattleSkillSourceRuntime) {
        this.ensureZoneEffectPoolRegistered(skillSource.skillId);
        this._zoneEffectVersion += 1;
        /** 本次异步创建对应的特效版本 */
        const zoneEffectVersion = this._zoneEffectVersion;
        const zoneEffectNode = await app.objectPoolManager.spawnAndInit(
            this.buildZoneEffectPoolKey(skillSource.skillId),
            null,
            app.combatData.worldRoot.mapRoot,
        );
        if (zoneEffectVersion !== this._zoneEffectVersion || !this._isZoneActive) {
            app.objectPoolManager.recycle(this.buildZoneEffectPoolKey(skillSource.skillId), zoneEffectNode);
            return;
        }
        zoneEffectNode.active = true;
        zoneEffectNode.setWorldPosition(this._zoneStartWorldPosition);
        zoneEffectNode.angle = Math.atan2(this._zoneDirection.y, this._zoneDirection.x) * 180 / Math.PI;
        zoneEffectNode.setScale(1, 1, 1);
        this.resizeZoneEffectImage(zoneEffectNode.getChildByName('img_1'));
        this.playZoneEffectAnimation(zoneEffectNode);
        this._zoneEffectNode = zoneEffectNode;
    }

    /** 仅按区域长度拉伸单个区域特效图片 */
    private resizeZoneEffectImage(imageNode: Node) {
        const imageTransform = imageNode.getComponent(UITransform);
        imageTransform.setContentSize(this._zoneEffectVisibleLength, imageTransform.contentSize.height);
    }

    /** 按贯穿弹飞行进度拉伸区域特效长度 */
    private refreshZoneEffectLength() {
        const visibleLength = Math.min(this.configFlyDistance, this._zoneElapsedSeconds * this.configZoneExpandSpeed);
        if (visibleLength === this._zoneEffectVisibleLength) {
            return;
        }
        this._zoneEffectVisibleLength = visibleLength;
        if (this._zoneEffectNode === null) {
            return;
        }
        this.resizeZoneEffectImage(this._zoneEffectNode.getChildByName('img_1'));
    }

    /** 播放区域特效根节点默认动画 */
    private playZoneEffectAnimation(zoneEffectNode: Node) {
        const animation = zoneEffectNode.getComponent(Animation);
        if (animation === null || animation.defaultClip === null) {
            return;
        }
        animation.play();
    }

    /** 回收当前增益区域特效 */
    private releaseZoneEffectNode(skillId: number) {
        this._zoneEffectVersion += 1;
        if (this._zoneEffectNode === null) {
            return;
        }
        /** 待回收的区域特效节点 */
        const zoneEffectNode = this._zoneEffectNode;
        this._zoneEffectNode = null;
        if (!zoneEffectNode.isValid) {
            return;
        }
        app.objectPoolManager.recycle(this.buildZoneEffectPoolKey(skillId), zoneEffectNode);
    }

    /** 构建增益区域特效对象池键 */
    private buildZoneEffectPoolKey(skillId: number) {
        return `skill_${skillId}_foxRush_zone`;
    }

    /** 构建水波涟漪特效对象池键 */
    private buildWaterRippleEffectPoolKey(skillId: number) {
        return `skill_${skillId}_foxRush_waterRipple`;
    }
}
