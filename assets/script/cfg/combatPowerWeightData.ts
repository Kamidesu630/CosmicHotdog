import { DataConfig } from './dataConfig';
import { buildCombatPowerWeights, calculateCombatPower, CombatPowerWeightRow } from '../model/combatPowerCalculator';

/** 战力权重启动校验并缓存，运行时评分不重复解析配置 */
export class CombatPowerWeightData {
    /** 校验完成后的属性权重 */
    private _weights: Readonly<Record<string, CombatPowerWeightRow>>;

    constructor(
        /** 项目统一配置缓存 */
        private readonly _dataConfig: DataConfig,
    ) {}

    /** 配置加载完成后建立评分索引 */
    public async ensureInitialized(): Promise<void> {
        await this._dataConfig.ensureLoaded();
        this._weights = buildCombatPowerWeights(this._dataConfig.getTable('combatPowerWeightData'));
    }

    /** 统一装备和角色的评分入口，未初始化属于结构性错误 */
    public calculate(attributes: Readonly<Record<string, number>>, specialEffectPower = 0) {
        if (this._weights === undefined) throw new Error('[CombatPowerWeightData] 战力权重尚未初始化');
        return calculateCombatPower(attributes, this._weights, specialEffectPower);
    }
}
