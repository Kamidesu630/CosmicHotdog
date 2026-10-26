import { _decorator, Vec3 } from 'cc';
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

    public initializeEnemySkillConfig(skillId: number) {
        super.initializeEnemySkillConfig(skillId);
        // 自爆成功的表现由独立爆炸特效承担，不播放攻击或普通死亡动画。
        this.enableTriggeredAnimationName = false;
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
            target.stats.takeDamage(this.caster.unitStats.attack * this.configDamageMultiplier, this.node);
        }
        this.playSelfDestructEffect(this.node.worldPosition.clone())
            .catch(error => console.error('[SelfDestruct] 自爆特效播放失败', error));
        this.finishSkill(true);
        this.caster.unitStats.dieBySelfDestruct();
    }

    /** 爆炸特效独立于已回收的怪物，动画结束后由通用特效脚本自行回池。 */
    private async playSelfDestructEffect(position: Vec3) {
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
        effectNode.active = true;
        /** 复用通用动画播放及暂停、自动回收流程。 */
        const effectPlayAnim = app.objectPoolManager.getCachedScript<EffectPlayAnim>(effectNode);
        effectPlayAnim.playAnimation();
    }

}
