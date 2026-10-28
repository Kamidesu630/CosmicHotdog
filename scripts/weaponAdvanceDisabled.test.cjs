'use strict';
/** 测试入口、断言与正式源码转译工具 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { load, readConfig, root } = require('./phase0TestHelpers.cjs');
/** 正式武器运行时与功能开关 */
const weaponRuntimeModule = load('assets/script/cfg/weaponEntryRuntimeData.ts');
/** 正式窗口模式与候选类型 */
const types = load('assets/script/game/battle/ui/EntrySelect/entrySelectTypes.ts');

/** 加载正式候选服务，只隔离应用单例 */
async function createWorld(baseLevel) {
    /** 实际配置整理器 */
    const runtime = new weaponRuntimeModule.WeaponEntryRuntimeData({
        ensureLoaded: async () => {}, getTable: readConfig,
    });
    await runtime.ensureInitialized();
    /** 包含进化编号的输入池，验证旧授权也无法重新抽出进化词条 */
    const weapons = runtime.weaponEntryRuntimeList;
    /** 普通武器持有等级 */
    const owned = new Map(weapons.filter(row => !row.isAdvance).map(row => [row.skillId, baseLevel]));
    /** 隔离的英雄与应用输入 */
    const hero = {
        weaponSkillLevelMap: owned, entryLevelMap: new Map(),
        weaponEntryTypeCount: baseLevel > 0 ? owned.size : 0, weaponEntryTypeLimit: 20,
        entryTypeCount: 0, entryTypeLimit: 6,
        getWeaponSkillLevel: id => owned.has(id) ? owned.get(id) : 0,
        getEntryLevel: () => 1,
    };
    const app = {
        weaponEntryRuntimeData: runtime,
        heroDataSystem: { getAvailableWeaponEntryIdList: () => weapons.map(row => row.entryId), getAvailableEntryIdList: () => [] },
        combatData: { colorAffixId: 1 },
    };
    /** 正式源码与明确依赖 */
    const source = fs.readFileSync(path.join(root, 'assets/script/game/battle/ui/EntrySelect/entrySelectCandidateService.ts'), 'utf8');
    const dependencies = { '../../../../app': { default: app }, '../../../../cfg/weaponEntryRuntimeData': weaponRuntimeModule,
        './entrySelectTypes': types };
    const container = { exports: {} };
    new Function('require', 'exports', ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    } }).outputText)(name => {
        assert.ok(Object.hasOwn(dependencies, name), name);
        return dependencies[name];
    }, container.exports);
    return { service: container.exports.EntrySelectCandidateService, hero, runtime };
}

test('普通和混合候选均排除进化词条，普通武器继续可抽', async () => {
    /** 未拥有武器的实际候选环境 */
    const { service, hero } = await createWorld(0);
    assert.equal(weaponRuntimeModule.WEAPON_ADVANCE_ENABLED, false);
    assert.equal(service.hasAnySelectableCandidate(types.entryWindowModel.weapon, hero), true);
    /** 全量抽取，覆盖所有输入编号 */
    const weaponCandidates = service.buildWeaponEntryCandidateList(hero, 100);
    assert.equal(weaponCandidates.length, 10);
    assert.ok(weaponCandidates.every(row => !row.weaponEntryRuntime.isAdvance));
    const mixedCandidates = service.buildMixedEntryCandidateList(hero, 100);
    assert.equal(mixedCandidates.length, 10);
    assert.ok(mixedCandidates.every(row => !row.weaponEntryCandidate.weaponEntryRuntime.isAdvance));
});

test('普通武器满级后不生成进化选项，专用奖励模式按无候选处理', async () => {
    /** 普通武器满级且属性条件全部满足的环境 */
    const { service, hero, runtime } = await createWorld(5);
    assert.ok(runtime.weaponEntryRuntimeList.some(row => row.isAdvance));
    assert.equal(service.hasAnySelectableCandidate(types.entryWindowModel.weapon, hero), false);
    assert.equal(service.hasAnySelectableCandidate(types.entryWindowModel.mixing, hero), false);
    assert.equal(service.hasAnySelectableCandidate(types.entryWindowModel.advanceWeapon, hero), false);
    assert.throws(() => service.buildUnconditionalAdvanceWeaponCandidateList(hero, 3), /当前没有可抽取的进化武器/);
});
