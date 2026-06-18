import { BattleSkillSourceRuntime } from './battleSkillTypes';

/** 技能触发解析器 */
export class SkillTriggerResolver {
    /**
     * 按帧推进触发状态
     * @param skillSource 技能来源运行时
     * @param deltaTime 帧间隔秒数
     */
    public updateTriggerState(skillSource: BattleSkillSourceRuntime, deltaTime: number, triggerValue: number) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        if (triggerRuntime.triggerKey === 'activeCast') {
            this.updateActiveCastTrigger(skillSource, deltaTime, triggerValue);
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
    public notifyEnemyKilled(skillSource: BattleSkillSourceRuntime, addCount: number, triggerValue: number) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        if (triggerRuntime.triggerKey !== 'killEnemyCount') {
            return;
        }

        skillSource.triggerState.killEnemyCount += addCount;
        this.tryBuildKillEnemyReadyCount(skillSource, triggerValue);
    }

    /** 消耗一次可释放次数 */
    public consumeReadyCast(skillSource: BattleSkillSourceRuntime, activeCooldownDuration: number) {
        if (skillSource.triggerState.readyCastCount <= 0) {
            throw new Error(`[SkillTriggerResolver] 技能可释放次数不足: skillId=${skillSource.skillRuntime.skillId}`);
        }
        skillSource.triggerState.readyCastCount -= 1;
        if (skillSource.skillRuntime.triggerRuntime.triggerKey !== 'activeCast') {
            return;
        }

        skillSource.triggerState.elapsedTime = 0;
        if (skillSource.triggerState.readyCastCount > 0) {
            skillSource.triggerState.activeCooldownDuration = 0;
            return;
        }

        skillSource.triggerState.activeCooldownDuration = activeCooldownDuration;
        if (activeCooldownDuration <= 0) {
            skillSource.triggerState.readyCastCount += 1;
        }
    }

    /** 获取手动技能当前冷却遮罩进度，0 表示冷却完成 */
    public getManualCooldownProgress(skillSource: BattleSkillSourceRuntime, triggerValue: number) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        if (triggerRuntime.triggerKey !== 'activeCast') {
            throw new Error(`[SkillTriggerResolver] 当前手动技能触发类型不支持冷却进度查询: triggerKey=${triggerRuntime.triggerKey}, skillId=${skillSource.skillRuntime.skillId}`);
        }
        if (skillSource.triggerState.readyCastCount > 0) {
            return 0;
        }

        const cooldownSec = this.readCurrentActiveCooldown(skillSource, triggerValue);
        if (cooldownSec <= 0) {
            return 0;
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

    /** 获取手动技能当前剩余冷却秒数，0 表示冷却完成 */
    public getManualCooldownRemaining(skillSource: BattleSkillSourceRuntime, triggerValue: number) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        if (triggerRuntime.triggerKey !== 'activeCast') {
            throw new Error(`[SkillTriggerResolver] 当前手动技能触发类型不支持剩余冷却查询: triggerKey=${triggerRuntime.triggerKey}, skillId=${skillSource.skillRuntime.skillId}`);
        }
        if (skillSource.triggerState.readyCastCount > 0) {
            return 0;
        }

        const cooldownSec = this.readCurrentActiveCooldown(skillSource, triggerValue);
        if (cooldownSec <= 0) {
            return 0;
        }

        const remainingTime = cooldownSec - skillSource.triggerState.elapsedTime;
        if (remainingTime <= 0) {
            return 0;
        }
        return remainingTime;
    }

    /** 同步主动技能当前冷却时长，并按进度比例重算已流逝时间 */
    public syncActiveCooldownDuration(skillSource: BattleSkillSourceRuntime, nextCooldownDuration: number, triggerValue: number) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        if (triggerRuntime.triggerKey !== 'activeCast') {
            return;
        }
        if (skillSource.triggerState.readyCastCount > 0) {
            skillSource.triggerState.activeCooldownDuration = 0;
            skillSource.triggerState.elapsedTime = 0;
            return;
        }

        const previousCooldownDuration = this.readCurrentActiveCooldown(skillSource, triggerValue);
        skillSource.triggerState.activeCooldownDuration = nextCooldownDuration;
        if (nextCooldownDuration <= 0) {
            skillSource.triggerState.readyCastCount += 1;
            skillSource.triggerState.elapsedTime = 0;
            skillSource.triggerState.activeCooldownDuration = 0;
            return;
        }
        if (previousCooldownDuration <= 0) {
            skillSource.triggerState.elapsedTime = 0;
            return;
        }

        skillSource.triggerState.elapsedTime = skillSource.triggerState.elapsedTime * nextCooldownDuration / previousCooldownDuration;
    }

    /** 推进主动冷却触发 */
    private updateActiveCastTrigger(skillSource: BattleSkillSourceRuntime, deltaTime: number, triggerValue: number) {
        if (skillSource.triggerState.readyCastCount > 0) {
            skillSource.triggerState.elapsedTime = 0;
            skillSource.triggerState.activeCooldownDuration = 0;
            return;
        }

        skillSource.triggerState.elapsedTime += deltaTime;
        const cooldownSec = this.readCurrentActiveCooldown(skillSource, triggerValue);
        if (cooldownSec <= 0) {
            throw new Error(`[SkillTriggerResolver] 主动触发冷却必须大于0: skillId=${skillSource.skillRuntime.skillId}, value=${cooldownSec}`);
        }

        while (skillSource.triggerState.elapsedTime >= cooldownSec) {
            skillSource.triggerState.elapsedTime -= cooldownSec;
            skillSource.triggerState.readyCastCount += 1;
            skillSource.triggerState.activeCooldownDuration = 0;
        }
    }

    /** 按击杀条件累积可释放次数 */
    private tryBuildKillEnemyReadyCount(
        skillSource: BattleSkillSourceRuntime,
        triggerValue: number,
    ) {
        const needKillCount = triggerValue;
        if (needKillCount <= 0) {
            throw new Error(`[SkillTriggerResolver] 击杀触发数量必须大于0: skillId=${skillSource.skillRuntime.skillId}, value=${needKillCount}`);
        }

        while (skillSource.triggerState.killEnemyCount >= needKillCount) {
            skillSource.triggerState.killEnemyCount -= needKillCount;
            skillSource.triggerState.readyCastCount += 1;
        }
    }

    /** 读取当前主动技能冷却时长 */
    private readCurrentActiveCooldown(skillSource: BattleSkillSourceRuntime, triggerValue: number) {
        if (skillSource.triggerState.activeCooldownDuration > 0) {
            return skillSource.triggerState.activeCooldownDuration;
        }
        return triggerValue;
    }
}
