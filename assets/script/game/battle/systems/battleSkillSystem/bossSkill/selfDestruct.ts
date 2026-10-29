import { _decorator, Color, Sprite, UITransform, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectPlayAnim } from '../../../../common/effectPlayAnim';
import { CircularEnemySkill } from './circularEnemySkill';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 自爆技能：成功引爆后走自爆死亡，读条被击杀时仍走普通死亡。 */
@ccclass('SelfDestruct')
export class SelfDestruct extends CircularEnemySkill {
    /** 以单位攻击力计算的伤害倍率 */
    public configDamageMultiplier = 0;

    /** 当前施法的美术精灵，未施法时为空 */
    private _castSprite: Sprite = null;
    /** 施法前的颜色，结束时恢复，避免影响死亡表现与对象池复用 */
    private readonly _originalColor = new Color();
    /** 颜色缓动缓存，逐帧复用 */
    private readonly _flashColor = new Color();
    /** 施法开始时每秒完成的颜色往返次数 */
    private readonly _startFlashFrequency = 1.5;
    /** 接近自爆时每秒完成的颜色往返次数 */
    private readonly _endFlashFrequency = 6;

    public initializeEnemySkillConfig(skillId: number) {
        super.initializeEnemySkillConfig(skillId);
        // 自爆成功的表现由独立爆炸特效承担，不播放攻击或普通死亡动画。
        this.enableTriggeredAnimationName = false;
    }

    /** 保留序列帧施法动画，同时从白色开始颜色缓动 */
    protected playCastStageAnimation() {
        super.playCastStageAnimation();
        this._castSprite = this.caster.views['enemyAnim'].getComponent(Sprite);
        this._originalColor.set(this._castSprite.color);
        this._flashColor.set(255, 255, 255, this._originalColor.a);
        this._castSprite.color = this._flashColor;
    }

    /** 复用技能读条推进颜色，暂停时保持当前颜色与闪烁进度 */
    protected update(deltaTime: number) {
        if (this.shouldPauseSkillUpdate()) return;
        super.update(deltaTime);
        if (!this.isCasting) return;
        /** 本次施法已推进的秒数 */
        const elapsed = this._castDuration - this._castRemaining;
        /** 对线性增长的频率积分，确保加速时颜色连续且不跳相位 */
        const cycles = this._startFlashFrequency * elapsed
            + (this._endFlashFrequency - this._startFlashFrequency) * elapsed * elapsed / (2 * this._castDuration);
        /** 正弦缓动的金色混合比例，完成白色到金色再回白色的往返 */
        const goldRatio = (1 - Math.cos(cycles * Math.PI * 2)) * 0.5;
        this._flashColor.set(255, Math.round(255 - 20 * goldRatio), Math.round(255 * (1 - goldRatio)), this._originalColor.a);
        this._castSprite.color = this._flashColor;
    }

    /** 自爆、施法中断与回收共用收尾，不残留颜色状态 */
    protected finishSkill(completed: boolean) {
        if (this._castSprite !== null) {
            this._castSprite.color = this._originalColor;
            this._castSprite = null;
        }
        super.finishSkill(completed);
    }

    protected validateConfig() {
        super.validateConfig();
        if (!Number.isFinite(this.configDamageMultiplier) || this.configDamageMultiplier < 0) {
            throw new Error('[SelfDestruct] 自爆伤害倍率非法: skillId=' + this.configSkillId);
        }
    }

    protected applySkillEffect() {
        /** 仅在自爆生效帧查询范围目标 */
        const targets = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this.node.worldPosition, this.caster.campId, this.configRadius);
        for (const target of targets) {
            /** 前一目标的受击回调可能使后续目标失效 */
            if (app.combatData.unitRegistrySystem.getUnitByNode(target.node) !== target || target.stats.isDead) continue;
            target.stats.takeDamage(this.caster.unitStats.attack * this.configDamageMultiplier, this.node);
        }
        this.playSelfDestructEffect(this.node.worldPosition.clone(), this.configRadius)
            .catch(error => console.error('[SelfDestruct] 自爆特效播放失败', error));
        this.finishSkill(true);
        this.caster.unitStats.dieBySelfDestruct();
    }

    /** 爆炸特效独立于已回收的怪物，动画结束后由通用特效脚本自行回池。 */
    private async playSelfDestructEffect(position: Vec3, radius: number) {
        /** 特效所属战斗，跨帧切换后不再显示旧战斗的爆炸。 */
        const registry = app.combatData.unitRegistrySystem;
        /** 特效挂在世界层，不能成为即将回收的怪物的子节点。 */
        const effectNode = await app.objectPoolManager.spawnAndInit(
            'selfDestruct',
            { poolKey: 'selfDestruct', autoRecycleOnFinished: true },
            app.combatData.worldRoot.effectRoot,
            position,
        );
        if (registry !== app.combatData.unitRegistrySystem) {
            app.objectPoolManager.recycle('selfDestruct', effectNode);
            return;
        }
        /** 原始特效宽度与爆炸直径对应，半径随本次爆炸捕获，避免异步复用串值 */
        const effectScale = radius * 2 / effectNode.getChildByName('img').getComponent(UITransform).width;
        effectNode.setScale(effectScale, effectScale, 1);
        effectNode.active = true;
        /** 复用通用动画播放及暂停、自动回收流程。 */
        const effectPlayAnim = app.objectPoolManager.getCachedScript<EffectPlayAnim>(effectNode);
        effectPlayAnim.playAnimation();
    }

}
