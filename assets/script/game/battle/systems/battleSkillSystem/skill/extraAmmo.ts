import { _decorator, Node } from 'cc';
import app from '../../../../../app';
import { AppEventType } from '../../../../../appEventType';
import { BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass } = _decorator;

/** 额外弹药触发概率 */
const EXTRA_AMMO_TRIGGER_PROBABILITY = 0.3;

/** 额外弹药被动技能配置 */
@ccclass('ExtraAmmo')
export class ExtraAmmo extends BaseAutoSkillConfig {
    /** 按英雄节点索引的额外弹药实例 */
    private static _runtimeMap: Map<string, ExtraAmmo> = new Map<string, ExtraAmmo>();

    /** 等待霰弹穿透领取的额外子弹数量 */
    private _pendingProjectileCount: number = 0;

    constructor() {
        super();
        this.configDesc = '任意武器技能每触发一次，有30%概率为霰弹穿透额外积累1颗子弹。';
    }

    /** 构建技能预览配置 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'self',
            targetKey: 'self',
            triggerKey: 'weaponSkillCast',
            triggerProbability: EXTRA_AMMO_TRIGGER_PROBABILITY,
        };
    }

    /** 注册被动并开始监听英雄武器施放 */
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this._pendingProjectileCount = 0;
        ExtraAmmo._runtimeMap.set(skillSource.casterNode.uuid, this);
        app.notification.on(AppEventType.HERO_WEAPON_SKILL_CAST_EVENT, this.onHeroWeaponSkillCast, this);
        return Promise.resolve();
    }

    /** 注销被动并清空本局累计 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        app.notification.off(AppEventType.HERO_WEAPON_SKILL_CAST_EVENT, this.onHeroWeaponSkillCast, this);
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

    /** 响应英雄武器的单次完整施放 */
    private onHeroWeaponSkillCast(_skillId: number, casterNode: Node) {
        if (ExtraAmmo._runtimeMap.get(casterNode.uuid) !== this) {
            return;
        }
        if (Math.random() >= EXTRA_AMMO_TRIGGER_PROBABILITY) {
            return;
        }
        this._pendingProjectileCount += 1;
    }
}
