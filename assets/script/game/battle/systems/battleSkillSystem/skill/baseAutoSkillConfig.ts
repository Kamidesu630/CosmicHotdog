import { _decorator, CCFloat } from 'cc';
import app from '../../../../../app';
import { BaseSkillConfig, BattleSkillCastMode, BattleSkillSourceRuntime } from './baseSkillConfig';

const { ccclass, property } = _decorator;
/** 自动技能动态冷却推进步长 */
const AUTO_SKILL_COOLDOWN_STEP = 1 / 60;

/** 自动技能基类，统一自动触发与可升级约定 */
@ccclass('BaseAutoSkillConfig')
export abstract class BaseAutoSkillConfig extends BaseSkillConfig {
    /** 自动索敌范围 */
    @property({
        type: CCFloat,
        displayName: '索敌范围',
        tooltip: '自动技能优先锁定目标时使用的最大搜索半径；无需索敌的自动技能可保留为0',
    })
    public configSearchRange: number = 0;

    /** 自动技能固定返回自动施法 */
    protected getSkillCastMode() {
        return BattleSkillCastMode.AUTO;
    }

    /** 自动技能默认可升级 */
    protected getSkillIsUpgrade() {
        return true;
    }

    /** 按当前实时冷却缩减动态等待技能冷却 */
    protected async waitForDynamicCooldown(
        skillSource: BattleSkillSourceRuntime,
        cooldownSeconds: number,
        isCooldownActive: () => boolean,
        readCurrentCooldownSeconds: () => number,
    ) {
        if (cooldownSeconds <= 0) {
            skillSource.markAutoCooldownReady();
            return true;
        }

        /** 当前冷却进度 */
        let cooldownProgress = 0;
        skillSource.syncAutoCooldownState(cooldownSeconds, cooldownSeconds);
        while (cooldownProgress < 1) {
            if (!isCooldownActive()) {
                return false;
            }

            const currentCooldownSeconds = readCurrentCooldownSeconds();
            if (currentCooldownSeconds <= 0) {
                skillSource.markAutoCooldownReady();
                return true;
            }
            skillSource.syncAutoCooldownState(
                currentCooldownSeconds,
                currentCooldownSeconds * (1 - cooldownProgress),
            );

            const deltaSeconds = await this.waitForSecondsAndMeasure(AUTO_SKILL_COOLDOWN_STEP);
            if (deltaSeconds < 0) {
                return false;
            }
            cooldownProgress += deltaSeconds / currentCooldownSeconds;
            if (cooldownProgress > 1) {
                cooldownProgress = 1;
            }
        }
        skillSource.markAutoCooldownReady();
        return true;
    }

    /** 等待游戏进入运行状态 */
    protected async waitForGameRunning(isAutoCastActive: () => boolean) {
        while (!app.commonModel.gameStatus) {
            if (!isAutoCastActive()) {
                return false;
            }
            const hasWaitCompleted = await this.waitForSeconds(AUTO_SKILL_COOLDOWN_STEP);
            if (!hasWaitCompleted) {
                return false;
            }
        }
        return true;
    }
}
