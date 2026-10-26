import { _decorator } from 'cc';
import app from '../../../../../app';
import { CircularEnemySkill } from './circularEnemySkill';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 召唤技能：目标和数量来自独立技能表，召唤允许突破刷怪上限。 */
@ccclass('SummonUnits')
export class SummonUnits extends CircularEnemySkill {
    /** 召唤单位编号 */
    public configSummonUnitIds: number[] = [];
    /** 与单位编号逐项对应的召唤数量 */
    public configSummonCounts: number[] = [];
    /** 出生位置的散布半径 */
    public configSpawnRadius = 0;

    protected validateConfig() {
        super.validateConfig();
        /** 验证召唤目标存在且为普通敌方单位 */
        const units = app.dataConfig.getTable<Record<string, { unitType: string }>>('unitData');
        if (this.configSummonUnitIds.length === 0 || this.configSummonUnitIds.length !== this.configSummonCounts.length
            || !Number.isFinite(this.configSpawnRadius) || this.configSpawnRadius < 0
            || this.configSummonUnitIds.some(id => !Number.isSafeInteger(id) || id <= 0 || units[id] === undefined || units[id].unitType !== 'enemy')
            || this.configSummonCounts.some(count => !Number.isSafeInteger(count) || count <= 0)) {
            throw new Error('[SummonUnits] 召唤目标、数量或出生半径非法: skillId=' + this.configSkillId);
        }
    }

    protected applySkillEffect() {
        app.combatData.enemySpawnSystems.spawnSummonedUnits(this.caster, this.configSummonUnitIds,
            this.configSummonCounts, this.configSpawnRadius)
            .catch(error => console.error('[SummonUnits] 召唤技能生成单位失败: skillId=' + this.configSkillId, error));
    }
}
