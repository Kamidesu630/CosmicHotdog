import { _decorator } from 'cc';
import app from '../../../../../app';
import { CircularEnemySkill } from './circularEnemySkill';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 钟声技能：范围伤害并通过通用控制系统附加减速及玩家减速特效。 */
@ccclass('Bell')
export class Bell extends CircularEnemySkill {
    /** 相对单位攻击力的伤害倍率 */
    public configDamageMultiplier = 0;
    /** 命中后的减速百分比 */
    public configSlowPercent = 0;
    /** 减速持续秒数 */
    public configSlowDuration = 0;

    protected validateConfig() {
        super.validateConfig();
        if (!Number.isFinite(this.configDamageMultiplier) || this.configDamageMultiplier < 0
            || !Number.isFinite(this.configSlowPercent) || this.configSlowPercent <= 0 || this.configSlowPercent > 100
            || !Number.isFinite(this.configSlowDuration) || this.configSlowDuration <= 0) {
            throw new Error('[Bell] 钟声伤害或减速配置非法: skillId=' + this.configSkillId);
        }
    }

    protected applySkillEffect() {
        // 保存释放位置，异步出池时不再跟随钟怪移动；原始特效直径为100。
        app.objectPoolManager.spawnEffectAndRecycle('bellEffect', app.combatData.worldRoot.effectRoot,
            this.node.worldPosition.clone(), this.configRadius * 2 / 100).catch(error => {
            console.error('[Bell] 播放钟声特效失败', error);
        });
        /** 钟声生效帧内的敌对目标 */
        const targets = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this.node.worldPosition, this.caster.campId, this.configRadius);
        for (const target of targets) {
            /** 前一目标的受击回调可能使后续目标失效 */
            if (app.combatData.unitRegistrySystem.getUnitByNode(target.node) !== target || target.stats.isDead) continue;
            target.stats.takeDamage(this.caster.unitStats.attack * this.configDamageMultiplier, this.node);
            if (app.combatData.unitRegistrySystem.getUnitByNode(target.node) === target && !target.stats.isDead) {
                app.combatData.battleEffectSystem.applyControlEffect('slow', this.configSlowPercent, this.configSlowDuration,
                    { sourceType: 'monsterBell', sourceId: this.configSkillId, casterNode: this.node }, target.node);
            }
        }
    }
}
