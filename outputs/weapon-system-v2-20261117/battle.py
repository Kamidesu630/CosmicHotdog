from pathlib import Path
p=Path('assets/script/game/entity/common/battleAttributeStats.ts');s=p.read_text(encoding='utf-8-sig')
s="import type { WeaponFeatureKey } from '../../../model/weaponEquipmentFeatures';\n"+s
anchor='    /** 计算技能范围最终数值 */'
s=s.replace(anchor,"    /** 非英雄单位没有装备特性，英雄通过只读索引提供定向效果 */\n    public readWeaponEquipmentEffect(_skillId: number, _key: WeaponFeatureKey) {\n        return 0;\n    }\n\n"+anchor)
s=s.replace('Math.max(0, 1 - entryReduction / 100)', "Math.max(0, 1 - (entryReduction + (skillRuntimeConfig === undefined ? 0 : this.readWeaponEquipmentEffect(skillRuntimeConfig.skillId, 'cooldown'))) / 100)")
s=s.replace('critRate: Math.max(0, this.buildSkillCritRate(skillRuntimeConfig)),', "critRate: Math.max(0, this.buildSkillCritRate(skillRuntimeConfig) + this.readWeaponEquipmentEffect(skillRuntimeConfig.skillId, 'critRate')),")
s=s.replace('critDamage: Math.max(0, this.buildSkillCritDamage(skillRuntimeConfig)),', "critDamage: Math.max(0, this.buildSkillCritDamage(skillRuntimeConfig) + this.readWeaponEquipmentEffect(skillRuntimeConfig.skillId, 'critDamage')),")
s=s.replace('return Math.max(0, Math.floor(((baseValue + modifiers.flat) * (1 + modifiers.percent / 100))));', "return Math.max(0, Math.floor((baseValue + modifiers.flat)\n            * (1 + (modifiers.percent + this.readWeaponEquipmentEffect(skillRuntimeConfig.skillId, 'missileCount')) / 100)));" )
p.write_text(s,encoding='utf-8')
p=Path('assets/script/game/entity/hero/heroStats.ts');s=p.read_text(encoding='utf-8-sig')
s="import type { WeaponFeatureKey } from '../../../model/weaponEquipmentFeatures';\n"+s
anchor='    /** 在施法快照中合并装备增伤，命中时不重复计算 */'
s=s.replace(anchor,"    /** 武器专属随机效果索引，换装时由武器服务原地更新 */\n    private _weaponEquipmentEffects: ReadonlyMap<number, Readonly<Partial<Record<WeaponFeatureKey, number>>>> = new Map();\n\n    /** 当前技能没有穿戴武器效果时正常返回零 */\n    public readWeaponEquipmentEffect(skillId: number, key: WeaponFeatureKey) {\n        /** 技能对应的专属效果 */\n        const effects = this._weaponEquipmentEffects.get(skillId);\n        if (effects === undefined) return 0;\n        /** 该种特性未被抽中时没有加成 */\n        const value = effects[key];\n        return value === undefined ? 0 : value;\n    }\n\n"+anchor)
s=s.replace('this._weaponSkillDamageBonuses = this.getHeroWeapon().skillDamageBonuses;', 'this._weaponSkillDamageBonuses = this.getHeroWeapon().skillDamageBonuses;\n        this._weaponEquipmentEffects = this.getHeroWeapon().equipmentEffects;')
p.write_text(s,encoding='utf-8')
