import type { Vec3 } from 'cc';
import app from '../../../app';
import type { UnitController } from '../../entity/unit/unitController';
import type { BattleUnitRuntime } from './unitRegistrySystem';

/** 游戏词条暂定值。点燃只保留同来源一层，刷新时不延后下一次跳伤。 */
export const CITY_RIFLE_STATUS = { interval: 1, duration: 3, burnPerLevel: 0.08, pushPerLevel: 8, pushDuration: 0.12 } as const;

/** 只在游戏弹丸直接命中后调用，不从直接伤害、暴击或穿透衰减值推算点燃。 */
export function applyCityRifleStatus(target: BattleUnitRuntime, direction: Vec3,
    burnLevel: number, pushLevel: number, attack: number, weapon: 'rifle' | 'shotgun' | 'hmg' = 'rifle') {
    /** 直伤可能已经击杀、回收或替换同一节点上的目标。 */
    const data = app.combatData;
    if (!data.useCityRifle || data.cityWeapon !== weapon || target.unitType !== 'enemy'
        || data.unitRegistrySystem.getUnit(target.unitId) !== target || target.stats.isDead) return;
    /** 目标是否可受击与原受伤入口保持一致。 */
    const unit = (target.controller as UnitController).unitData;
    if (unit.untargetable === true) return;
    if (weapon === 'rifle' && burnLevel > 0) {
        data.battleEffectSystem.applyDamageOverTime({
            effectId: 0, name: '步枪点燃', effectKey: 'damage', duration: 0,
            value: attack * CITY_RIFLE_STATUS.burnPerLevel * burnLevel,
        }, CITY_RIFLE_STATUS.interval, CITY_RIFLE_STATUS.duration,
        { sourceType: 'cityRifleBurn', sourceId: 5, casterNode: data.heroData.node }, target.node);
    }
    if (pushLevel > 0 && unit.unitType === 'enemy' && unit.key === 'city_zombie_110' && !unit.isStageVictoryElite) {
        data.battleEffectSystem.applyKnockbackEffect(direction, CITY_RIFLE_STATUS.pushPerLevel * pushLevel,
            CITY_RIFLE_STATUS.pushDuration, target.node);
    }
}
