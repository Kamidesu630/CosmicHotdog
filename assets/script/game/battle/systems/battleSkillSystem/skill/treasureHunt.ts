import { _decorator } from 'cc';
import app from '../../../../../app';
import { BaseHeroPassiveSkillConfig } from './baseHeroPassiveSkillConfig';
import { BattleSkillRuntimeConfig, BattleSkillSourceRuntime } from './baseSkillConfig';

/** Cocos 技能组件注册器 */
const { ccclass } = _decorator;

/** 寻龙诀被动技能，只提供配置与来源，不自行创建 UI */
@ccclass('TreasureHunt')
export class TreasureHunt extends BaseHeroPassiveSkillConfig {
    /** 首次提示延迟秒数 */
    public configInitialDelay = Number.NaN;
    /** 近距离最高精度范围 */
    public configNearDistance = Number.NaN;
    /** 最大探测距离 */
    public configMaxDistance = Number.NaN;
    /** 每批最近宝箱提示数量 */
    public configMaxTargets = Number.NaN;
    /** 近距离弧线横向缩放 */
    public configMinBgScaleX = Number.NaN;
    /** 远距离弧线横向缩放 */
    public configMaxBgScaleX = Number.NaN;
    /** 最宽弧线的偏差上限角度 */
    public configMaxErrorDeg = Number.NaN;
    /** 宽度缩小时的误差收敛指数 */
    public configErrorScalePower = Number.NaN;
    /** 多来源精度冲突的优先级 */
    public configPriority = Number.NaN;
    /** 当前技能是否已经注册到本局 */
    private _registered = false;

    /** 本技能不使用通用自动攻击循环 */
    public isSelfManagedAutoSkill() { return true; }

    /** 保留项目技能配置初始化入口 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== 108) throw new Error(`[TreasureHunt] 不支持的技能编号: ${skillId}`);
    }

    /** 升级后更新完整定位档，保留冷却状态 */
    public applyRuntimeConfig(config: BattleSkillRuntimeConfig) {
        super.applyRuntimeConfig(config);
        if (this._registered) this.updateLocationSource();
    }

    /** 技能获得后接入本局统一定位系统 */
    public onSkillSourceRegistered(_source: BattleSkillSourceRuntime) {
        this._registered = true;
        this.updateLocationSource();
        return Promise.resolve();
    }

    /** 技能卸载只移除自己的来源 */
    public onSkillSourceUnregistered(_source: BattleSkillSourceRuntime) {
        this._registered = false;
        app.combatData.dropRegistrySystem.treasureLocation.removeSource('skill:108');
    }

    /** 配置字段交给统一定位入口校验，业务数值不暴露到 Inspector */
    private updateLocationSource() {
        app.combatData.dropRegistrySystem.treasureLocation.setSource('skill:108', {
            periodic: true,
            initialDelay: this.configInitialDelay, cooldown: this.configCooldownByLevel[0],
            nearDistance: this.configNearDistance, maxDistance: this.configMaxDistance,
            maxTargets: this.configMaxTargets, minBgScaleX: this.configMinBgScaleX,
            maxBgScaleX: this.configMaxBgScaleX, maxErrorDeg: this.configMaxErrorDeg,
            errorScalePower: this.configErrorScalePower, priority: this.configPriority,
        });
    }
}
