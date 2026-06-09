import { SkillTriggerRuntime } from '../../../../cfg/skillRuntimeData';
import { BattleSkillSourceRuntime } from './battleSkillTypes';

/** 技能触发解析器 */
export class SkillTriggerResolver {
    /**
     * 按帧推进触发状态
     * @param skillSource 技能来源运行时
     * @param deltaTime 帧间隔秒数
     */
    public updateTriggerState(skillSource: BattleSkillSourceRuntime, deltaTime: number) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        if (triggerRuntime.triggerKey === 'activeCast') {
            this.updateActiveCastTrigger(skillSource, deltaTime);
            return;
        }

        if (triggerRuntime.triggerKey === 'killEnemyCount') {
            return;
        }

        throw new Error(`[SkillTriggerResolver] 未处理的触发类型: triggerKey=${triggerRuntime.triggerKey}, skillId=${skillSource.skillRuntime.skillId}`);
    }

    /**
     * 通知一次击杀事件
     * @param skillSource 技能来源运行时
     * @param addCount 新增击杀数量
     */
    public notifyEnemyKilled(skillSource: BattleSkillSourceRuntime, addCount: number) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        if (triggerRuntime.triggerKey !== 'killEnemyCount') {
            return;
        }

        skillSource.triggerState.killEnemyCount += addCount;
        this.tryBuildKillEnemyReadyCount(skillSource, triggerRuntime);
    }

    /** 消耗一次可释放次数 */
    public consumeReadyCast(skillSource: BattleSkillSourceRuntime) {
        if (skillSource.triggerState.readyCastCount <= 0) {
            throw new Error(`[SkillTriggerResolver] 技能可释放次数不足: skillId=${skillSource.skillRuntime.skillId}`);
        }
        skillSource.triggerState.readyCastCount -= 1;
    }

    /** 获取手动技能当前冷却遮罩进度，0 表示冷却完成 */
    public getManualCooldownProgress(skillSource: BattleSkillSourceRuntime) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        if (triggerRuntime.triggerKey !== 'activeCast') {
            throw new Error(`[SkillTriggerResolver] 当前手动技能触发类型不支持冷却进度查询: triggerKey=${triggerRuntime.triggerKey}, skillId=${skillSource.skillRuntime.skillId}`);
        }
        if (skillSource.triggerState.readyCastCount > 0) {
            return 0;
        }

        const cooldownSec = triggerRuntime.value;
        if (cooldownSec <= 0) {
            throw new Error(`[SkillTriggerResolver] 主动触发冷却必须大于0: skillId=${skillSource.skillRuntime.skillId}, value=${cooldownSec}`);
        }

        const progress = (cooldownSec - skillSource.triggerState.elapsedTime) / cooldownSec;
        if (progress <= 0) {
            return 0;
        }
        if (progress >= 1) {
            return 1;
        }
        return progress;
    }

    /** 推进主动冷却触发 */
    private updateActiveCastTrigger(skillSource: BattleSkillSourceRuntime, deltaTime: number) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        skillSource.triggerState.elapsedTime += deltaTime;
        const cooldownSec = triggerRuntime.value;
        if (cooldownSec <= 0) {
            throw new Error(`[SkillTriggerResolver] 主动触发冷却必须大于0: skillId=${skillSource.skillRuntime.skillId}, value=${cooldownSec}`);
        }

        while (skillSource.triggerState.elapsedTime >= cooldownSec) {
            skillSource.triggerState.elapsedTime -= cooldownSec;
            skillSource.triggerState.readyCastCount += 1;
        }
    }

    /** 按击杀条件累积可释放次数 */
    private tryBuildKillEnemyReadyCount(
        skillSource: BattleSkillSourceRuntime,
        triggerRuntime: SkillTriggerRuntime,
    ) {
        const needKillCount = triggerRuntime.value;
        if (needKillCount <= 0) {
            throw new Error(`[SkillTriggerResolver] 击杀触发数量必须大于0: skillId=${skillSource.skillRuntime.skillId}, value=${needKillCount}`);
        }

        while (skillSource.triggerState.killEnemyCount >= needKillCount) {
            skillSource.triggerState.killEnemyCount -= needKillCount;
            skillSource.triggerState.readyCastCount += 1;
        }
    }
}
