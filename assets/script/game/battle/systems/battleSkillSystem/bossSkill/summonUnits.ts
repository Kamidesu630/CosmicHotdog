import { _decorator } from 'cc';
import app from '../../../../../app';
import { CircularEnemySkill } from './circularEnemySkill';
import type { BattleDangerZones } from '../../battleDangerZones';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 召唤技能：复用敌人人口限制及固定位置的圆形预警。 */
@ccclass('SummonUnits')
export class SummonUnits extends CircularEnemySkill {
    /** 召唤预警自身不结算伤害，不阻止托管经过 */
    public collectAutoPlayDangers(zones: BattleDangerZones) {
    }

    /** 召唤单位编号 */
    public configSummonUnitIds: number[] = [];
    /** 与单位编号逐项对应的召唤数量 */
    public configSummonCounts: number[] = [];
    /** 出生位置的散布半径 */
    public configSpawnRadius = 0;
    /** 随机召唤最少数量，零表示使用固定召唤配置 */
    public configRandomSummonMin = 0;
    /** 随机召唤最多数量 */
    public configRandomSummonMax = 0;

    protected validateConfig() {
        super.validateConfig();
        if (!Number.isSafeInteger(this.configRandomSummonMin) || !Number.isSafeInteger(this.configRandomSummonMax)
            || this.configRandomSummonMin < 0 || this.configRandomSummonMax < this.configRandomSummonMin
            || this.configRandomSummonMax > 10 || this.configRandomSummonMin === 0 && this.configRandomSummonMax !== 0) {
            throw new Error('[SummonUnits] 随机召唤数量非法');
        }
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
        /** 每次施法独立构建数量，不改写共享技能配置。 */
        let ids = this.configSummonUnitIds;
        let counts = this.configSummonCounts;
        if (this.configRandomSummonMin > 0) {
            if (!Number.isSafeInteger(this.configRandomSummonMin) || !Number.isSafeInteger(this.configRandomSummonMax)
                || this.configRandomSummonMax < this.configRandomSummonMin) throw new Error('[SummonUnits] 随机召唤数量非法');
            /** 本关已经开放的常规怪种，排除零权重预留项。 */
            const map = app.dataConfig.getTable<Record<string, { monsterEcologyId: number }>>('mapData')[app.combatData.mapId];
            const ecology = app.dataConfig.getTable<Record<string, { enemyIds: number[]; weights: number[]; rareIds: number[]; rareWeights: number[]; clusterIds: number[]; clusterWeights: number[] }>>('monsterEcologyData')[map.monsterEcologyId];
            const pool = Array.from(new Set(ecology.enemyIds.filter((id, index) => ecology.weights[index] > 0)
                .concat(ecology.rareIds.filter((id, index) => ecology.rareWeights[index] > 0),
                    ecology.clusterIds.filter((id, index) => ecology.clusterWeights[index] > 0))));
            if (pool.length === 0) throw new Error('[SummonUnits] 随机召唤生态为空');
            /** 单次施法数量及按种类合并的生成请求。 */
            const total = this.configRandomSummonMin + Math.floor(Math.random() * (this.configRandomSummonMax - this.configRandomSummonMin + 1));
            const amounts = new Map<number, number>();
            for (let index = 0; index < total; index++) {
                /** 本个名额随机选择的已开放怪物。 */
                const id = pool[Math.floor(Math.random() * pool.length)];
                amounts.set(id, amounts.has(id) ? amounts.get(id) + 1 : 1);
            }
            ids = Array.from(amounts.keys());
            counts = Array.from(amounts.values());
        }
        app.combatData.enemySpawnSystems.spawnSummonedUnits(this.caster, ids,
            counts, this.configSpawnRadius, this.configAnchorTarget === 1 ? this._center.clone() : undefined)
            .catch(error => console.error('[SummonUnits] 召唤技能生成单位失败: skillId=' + this.configSkillId, error));
    }
}
