import { _decorator, CCFloat, Node } from 'cc';
import app from '../../../../../app';
import { AppEventType } from '../../../../../appEventType';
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
        /** 上次推进冷却时的局内时间 */
        let lastCooldownTime = app.combatData.battleTimeSystem.elapsedSeconds;
        skillSource.syncAutoCooldownState(cooldownSeconds, cooldownSeconds);
        while (true) {
            if (!isCooldownActive()) {
                return false;
            }

            const currentCooldownSeconds = readCurrentCooldownSeconds();
            if (currentCooldownSeconds <= 0) {
                skillSource.markAutoCooldownReady();
                return true;
            }
            /** 当前局内时间 */
            const currentTime = app.combatData.battleTimeSystem.elapsedSeconds;
            /** 自上次推进后经过的局内时间 */
            const elapsedSeconds = currentTime - lastCooldownTime;
            lastCooldownTime = currentTime;
            cooldownProgress += elapsedSeconds / currentCooldownSeconds;
            if (cooldownProgress >= 1) {
                skillSource.markAutoCooldownReady();
                return true;
            }
            skillSource.syncAutoCooldownState(
                currentCooldownSeconds,
                currentCooldownSeconds * (1 - cooldownProgress),
            );

            const hasWaitCompleted = await this.waitForSeconds(AUTO_SKILL_COOLDOWN_STEP);
            if (!hasWaitCompleted) {
                return false;
            }
        }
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

    /** 通知英雄武器已锁定本次攻击目标 */
    protected notifyHeroWeaponAttackTarget(skillSource: BattleSkillSourceRuntime, targetNode: Node) {
        app.notification.emit(AppEventType.HERO_WEAPON_ATTACK_TARGET_EVENT, skillSource.skillId, skillSource.casterNode, targetNode);
    }

    /** 通知英雄武器已开始一次完整技能施放 */
    protected notifyHeroWeaponSkillCast(skillSource: BattleSkillSourceRuntime) {
        app.notification.emit(AppEventType.HERO_WEAPON_SKILL_CAST_EVENT, skillSource.skillId, skillSource.casterNode);
    }
}
