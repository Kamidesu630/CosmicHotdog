from pathlib import Path
p=Path('assets/script/model/equipmentData.ts')
s=p.read_text(encoding='utf-8-sig')
s=s.replace('...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] })', '...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] }),\n                ...(item.weaponFeatures === undefined ? {} : { weaponFeatures: item.weaponFeatures.map(feature => ({ ...feature })) })')
s=s.replace('public validateBaseValues(item: Pick<EquipmentInstance, \'itemId\' | \'baseValues\'>)', 'public validateBaseValues(item: Pick<EquipmentInstance, \'itemId\' | \'baseValues\' | \'weaponFeatures\'>)')
s=s.replace("        if (item.baseValues !== undefined && (!Array.isArray(item.baseValues)", "        if (item.weaponFeatures !== undefined) {\n            /** 当前武器配置用于校验随机池归属 */\n            const row = this.getRow(item.itemId);\n            if (row.itemType !== 'weapon') throw new Error('[EquipmentData] 非武器不能拥有随机特性');\n            validateWeaponFeatures(item.weaponFeatures, row.weaponOptionId, row.grade);\n        }\n        if (item.baseValues !== undefined && (!Array.isArray(item.baseValues)",1)
s=s.replace('private createInstance(itemId: number)', 'private createInstance(itemId: number, features?: readonly WeaponFeature[])')
s=s.replace('return { uid: this._state.nextUid++, itemId, enhanceLevel: row.initEnhanceLevel };', "return { uid: this._state.nextUid++, itemId, enhanceLevel: row.initEnhanceLevel,\n            ...(row.itemType === 'weapon' && row.grade >= 3\n                ? { weaponFeatures: features === undefined ? rollWeaponFeatures(row.weaponOptionId, row.grade, Math.random) : features.map(feature => ({ ...feature })) } : {}) };")
s=s.replace('...this.createInstance(item.itemId)', '...this.createInstance(item.itemId, item.weaponFeatures)')
s=s.replace('        this._needsConfigCleanup = false;\n        if (cleaned)', "        /** 新特性字段只在旧存档首次迁移时补齐，之后始终沿用实例 */\n        let migratedFeatures = false;\n        for (const slots of [this._state.warehouse, ...Object.values(this._state.heroes)]) {\n            for (const item of slots) {\n                if (item === null) continue;\n                /** 当前装备配置 */\n                const row = this.getRow(item.itemId);\n                if (row.itemType === 'weapon' && row.grade >= 3 && item.weaponFeatures === undefined) {\n                    item.weaponFeatures = rollWeaponFeatures(row.weaponOptionId, row.grade, Math.random);\n                    migratedFeatures = true;\n                }\n            }\n        }\n        this._needsConfigCleanup = false;\n        if (cleaned || migratedFeatures)")
# 避免每次查询扫描整个仓库，只在恢复存档后的首次迁移执行
s=s.replace("        /** 新特性字段只在旧存档首次迁移时补齐", "        /** 新特性字段只在旧存档首次迁移时补齐")
s=s.replace("        for (const slots of [this._state.warehouse, ...Object.values(this._state.heroes)]) {\n            for (const item of slots) {\n                if (item === null) continue;", "        if (this._needsConfigCleanup) for (const slots of [this._state.warehouse, ...Object.values(this._state.heroes)]) {\n            for (const item of slots) {\n                if (item === null) continue;")
p.write_text(s,encoding='utf-8')
# 装备展示和跨界面快照保留随机槽
for name in ['assets/script/game/window/equipPopWindow.ts','assets/script/game/window/backpackPopWindow.ts','assets/script/game/battle/ui/battleCommon/equipmentPickupNotice.ts','assets/script/game/battle/ui/battleCommon/battleCommon.ts']:
 p=Path(name);s=p.read_text(encoding='utf-8-sig')
 s=s.replace("'itemId' | 'enhanceLevel' | 'baseValues'", "'itemId' | 'enhanceLevel' | 'baseValues' | 'weaponFeatures'")
 s=s.replace('const descriptions = row.weaponFeatureDesc;', 'const descriptions = this.equipment.getWeaponFeatureDescriptions(item);')
 s=s.replace('...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] })', '...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] }),\n                    ...(item.weaponFeatures === undefined ? {} : { weaponFeatures: item.weaponFeatures.map(feature => ({ ...feature })) })')
 p.write_text(s,encoding='utf-8')
p=Path('assets/script/model/combatData.ts');s=p.read_text(encoding='utf-8-sig')
s="import type { WeaponFeature } from './weaponEquipmentFeatures';\n"+s
s=s.replace('    baseValues?: readonly number[];', '    baseValues?: readonly number[];\n    /** 随装备实例锁定的随机特性 */\n    weaponFeatures?: readonly WeaponFeature[];')
s=s.replace('baseValues: item.baseValues,', 'baseValues: item.baseValues,\n                    weaponFeatures: item.weaponFeatures,')
s=s.replace('baseValues: item.baseValues }', 'baseValues: item.baseValues, weaponFeatures: item.weaponFeatures }')
s=s.replace('...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] })', '...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] }),\n            ...(item.weaponFeatures === undefined ? {} : { weaponFeatures: item.weaponFeatures.map(feature => ({ ...feature })) })')
p.write_text(s,encoding='utf-8')
