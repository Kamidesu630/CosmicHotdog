import { _decorator, Prefab } from 'cc';
import app from '../../../../../app';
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
/** 狐爷水波涟漪资源路径 */
const FOX_RUSH_WATER_RIPPLE_PREFAB_PATH = 'heroSkill/hero/foxRush/prefab/foxRushWater';
/** 弹丸表现基准直径 */
const FOX_RUSH_PROJECTILE_BASE_PIXEL_DIAMETER = 100;
/** 命中特效表现基准直径 */
const FOX_RUSH_HIT_EFFECT_BASE_PIXEL_DIAMETER = 100;
/** 水波涟漪特效预热数量 */
const WATER_RIPPLE_EFFECT_WARM_COUNT = 12;
/** 水波涟漪特效最大数量 */
const WATER_RIPPLE_EFFECT_MAX_COUNT = 100;

/** 狐爷冲击技能配置 */
@ccclass('FoxRush')
export class FoxRush extends PierceProjectile {
    /** 水波涟漪特效 */
    private _waterRipplePrefab: Prefab | null = null;

    /** 水波涟漪特效对象池是否已注册 */
    private _isWaterRippleEffectPoolRegistered: boolean = false;

    /** 按技能编号初始化表外固定配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== FOX_RUSH_SKILL_ID) {
            throw new Error(`[FoxRush] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = FOX_RUSH_HIT_EFFECT_BASE_PIXEL_DIAMETER;
        this.configProjectileBasePixelDiameter = FOX_RUSH_PROJECTILE_BASE_PIXEL_DIAMETER;
        this.configNeedManualAim = true;
        this.configIndicatorShape = 'rect' as never;
    }

    /** 释放反射贯穿弹 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        await super.cast(skillSource, castResult);
        app.audioMgr.playHero2Skill2Clip();
    }

    /** 技能注册时预加载弹丸与特效对象池 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        /** 并行加载互不依赖的表现资源 */
        const prefabList = await Promise.all([
            app.loadResMgr.loadAsset<Prefab>(FOX_RUSH_PROJECTILE_PREFAB_PATH, Prefab, FOX_RUSH_BUNDLE),
            app.loadResMgr.loadAsset<Prefab>(FOX_RUSH_HIT_EFFECT_PREFAB_PATH, Prefab, FOX_RUSH_BUNDLE),
            app.loadResMgr.loadAsset<Prefab>(FOX_RUSH_WATER_RIPPLE_PREFAB_PATH, Prefab, FOX_RUSH_BUNDLE),
        ]);
        this.configProjectilePrefab = prefabList[0];
        this.configHitEffectPrefab = prefabList[1];
        this._waterRipplePrefab = prefabList[2];
        this.ensureWaterRippleEffectPoolRegistered(skillSource.skillId);
        await super.onSkillSourceRegistered(skillSource);
    }

    /** 狐爷冲击弹丸需要按左右半球翻转视觉 */
    protected shouldFlipProjectileVisualVertically() {
        return true;
    }

    /** 狐爷冲击命中每个目标时播放特效 */
    protected shouldPlayHitEffectOnTarget() {
        return true;
    }

    /** 狐爷在可视区域四边做镜面反射 */
    protected shouldBounceAtVisibleBounds() {
        return true;
    }

    /** 瞄准器仅预览初始发射方向，长度不参与反弹寿命结算 */
    public getManualIndicatorSize(_skillLevel: number) {
        return { length: this.configAutoCastSearchRange, width: this.configHitWidth, radius: 0 };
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

    /** 构建水波涟漪特效对象池键 */
    private buildWaterRippleEffectPoolKey(skillId: number) {
        return `skill_${skillId}_foxRush_waterRipple`;
    }
}
