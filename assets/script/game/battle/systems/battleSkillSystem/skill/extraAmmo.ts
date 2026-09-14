import { _decorator, Node } from 'cc';
import { BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseHeroPassiveSkillConfig } from './baseHeroPassiveSkillConfig';

const { ccclass } = _decorator;

/** 双生火焰技能编号 */
const EXTRA_AMMO_SKILL_ID = 106;

/** 额外弹药被动技能配置 */
@ccclass('ExtraAmmo')
export class ExtraAmmo extends BaseHeroPassiveSkillConfig {
    /** 武器完成一次施放后的触发概率 */
    public configTriggerProbability: number = 0;

    /** 单次触发累计的额外子弹数量 */
    public configExtraProjectileCount: number = 0;

    /** 按英雄节点索引的额外弹药实例 */
    private static _runtimeMap: Map<string, ExtraAmmo> = new Map<string, ExtraAmmo>();

    /** 等待霰弹穿透领取的额外子弹数量 */
    private _pendingProjectileCount: number = 0;

    constructor() {
        super();
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== EXTRA_AMMO_SKILL_ID) {
            throw new Error(`[ExtraAmmo] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configAffectedAttrIdList = [];
        this.configAffectedEntryIdList = [];
        this.configCooldownByLevel = [];
        this.configDamageByLevel = [];
        this.configEffectiveDamageRangeScaleBase = 1;
        this.configEnableProjectileEffectScale = false;
        this.configEnableProjectileDurationSpeed = false;
        this.configSearchRange = 0;
    }

    /** 注册被动并准备本局累计状态 */
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this._pendingProjectileCount = 0;
        ExtraAmmo._runtimeMap.set(skillSource.casterNode.uuid, this);
        return Promise.resolve();
    }

    /** 注销被动并清空本局累计 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        ExtraAmmo._runtimeMap.delete(skillSource.casterNode.uuid);
        this._pendingProjectileCount = 0;
    }

    /** 领取指定英雄当前累计的额外子弹，并立即清零 */
    public static consumePendingProjectileCount(casterNode: Node) {
        const extraAmmo = ExtraAmmo._runtimeMap.get(casterNode.uuid);
        if (extraAmmo === undefined) {
            return 0;
        }
        const pendingProjectileCount = extraAmmo._pendingProjectileCount;
        extraAmmo._pendingProjectileCount = 0;
        return pendingProjectileCount;
    }

    /** 响应所属英雄武器的单次完整施放 */
    public onHeroWeaponSkillCast(skillSource: BattleSkillSourceRuntime, _weaponSkillSource: BattleSkillSourceRuntime) {
        if (Math.random() >= this.configTriggerProbability) {
            return;
        }
        this._pendingProjectileCount += this.configExtraProjectileCount;
        this.notifyPassiveSkillTriggered(skillSource);
    }
}
