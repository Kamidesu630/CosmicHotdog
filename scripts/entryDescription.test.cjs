'use strict';
/** 测试入口、断言与正式源码读取。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');
/** 当前工程路径与正式配置读取器。 */
const root = path.resolve(__dirname, '..');
const readConfig = name => JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8'));
/** 普通词条原始配置与技能索引。 */
const options = Object.values(readConfig('optionData'));
const skills = readConfig('skillData');

/** 保留实际描述构建代码，仅替换应用配置入口。 */
function createBuilder(overrides = new Map()) {
    /** 当前配置请求，验证描述取得实际目标等级。 */
    const requests = [];
    /** 由正式技能配置建立同名运行时字段。 */
    const app = { combatData: { isEndlessMode: false }, skillRuntimeData: { getSkillRuntimeConfig(skillId, level = 1) {
        requests.push({ skillId, level });
        if (overrides.has(`${skillId}:${level}`)) return overrides.get(`${skillId}:${level}`);
        if (overrides.has(skillId)) return overrides.get(skillId);
        /** 目标技能等级对应的完整配置行。 */
        const row = Object.values(readConfig(skills[skillId].table)).find(row => row.skillId === skillId && row.level === level);
        assert.ok(row, `技能配置不存在: ${skillId}`);
        return { ...row, damageByLevel: row.damage, cooldownByLevel: row.cooldown };
    } } };
    /** 当前正式构建器转译结果。 */
    const source = fs.readFileSync(path.join(root, 'assets/script/game/battle/ui/EntrySelect/entrySelectDescBuilder.ts'), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: {
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
    } }).outputText;
    /** 独立导出及最小明确依赖。 */
    const module = { exports: {} };
    const dependencies = {
        '../../../../app': { default: app },
        '../../../../cfg/skillRuntimeData': { readSkillRuntimeString: (config, field) => config[field] },
    };
    new Function('require', 'module', 'exports', compiled)(name => {
        assert.ok(Object.hasOwn(dependencies, name), `未声明的描述测试依赖: ${name}`);
        return dependencies[name];
    }, module, module.exports);
    return { builder: module.exports.EntrySelectDescBuilder, requests };
}

/** 还原配置整理后的普通武器候选字段。 */
function candidate(row) {
    return { weaponEntryLevelRuntime: { ...row, entryId: row.optionId, isAdvance: false } };
}

/** 去除富文本后校验玩家实际看到的描述。 */
function plain(text) { return text.replace(/<[^>]+>/g, ''); }

test('全部六级属性与五级普通武器描述读取真实配置，无残留占位符', () => {
    /** 独立构建器。 */
    const { builder, requests } = createBuilder();
    assert.equal(options.filter(row => row.optionType !== 'instant').length, 110);
    for (const row of options) {
        /** 实际输出文本。 */
        const output = plain(row.optionType !== 'weapon'
            ? builder.buildStatsDescription({ ...row, entryId: row.optionId, effectValue: row.value })
            : builder.buildWeaponDescription(candidate(row)));
        assert.doesNotMatch(output, /[{}]|NaN|undefined|Infinity|\uFFFD/);
        if (row.optionType !== 'weapon') assert.ok(output.includes(String(row.value)));
        else assert.deepEqual(requests.at(-1), { skillId: row.skillId, level: row.level });
    }
});

test('咒灵力升级说明按各级数量、范围及伤害变化生成，不再宣称射速提升', () => {
    /** 使用当前正式模板，数值来自变更后的技能配置。 */
    const row = options.find(row => row.optionId === 1001 && row.level === 2);
    const config = { waveCountByLevel: [1, 4], projectileCount: 8,
        damageByLevel: [45, 45, 100, 150], cooldownByLevel: [1, 1, 0.8],
        waveInterval: [0.1, 0.05, 0.05, 0.025], explosionRadiusByLevel: [25, 50, 75] };
    const { builder } = createBuilder(new Map([[1001, config]]));
    assert.equal(plain(builder.buildWeaponDescription(candidate(row))),
        '飞弹数量提升300%');
    config.waveCountByLevel[1] = 2;
    assert.equal(plain(builder.buildWeaponDescription(candidate(row))), '飞弹数量提升100%');
    /** 四级只展示伤害，三级范围仍由相邻等级计算。 */
    const damageRow = options.find(row => row.optionId === 1001 && row.level === 4);
    const rangeRow = options.find(row => row.optionId === 1001 && row.level === 3);
    assert.match(plain(builder.buildWeaponDescription(candidate(damageRow))), /提升50%/);
    assert.match(plain(builder.buildWeaponDescription(candidate(rangeRow))), /范围提升50%/);
    assert.doesNotMatch(plain(builder.buildWeaponDescription(candidate(damageRow))), /间隔|射速/);
    config.damageByLevel[3] = 200;
    config.explosionRadiusByLevel[2] = 100;
    config.waveInterval[3] = 0.0125;
    assert.match(plain(builder.buildWeaponDescription(candidate(damageRow))), /提升100%/);
    assert.match(plain(builder.buildWeaponDescription(candidate(rangeRow))), /范围提升100%/);
    assert.doesNotMatch(plain(builder.buildWeaponDescription(candidate(damageRow))), /间隔|射速/);
    /** 五级只增加数量，不宣称范围或射速成长。 */
    const fifthRow = options.find(row => row.optionId === 1001 && row.level === 5);
    const { builder: fifthBuilder } = createBuilder(new Map([
        ['1001:4', { projectileCount: 1, waveCountByLevel: [20], explosionRadiusByLevel: [50] }],
        ['1001:5', { projectileCount: 1, waveCountByLevel: [30], explosionRadiusByLevel: [75] }],
    ]));
    assert.equal(plain(fifthBuilder.buildWeaponDescription(candidate(fifthRow))), '飞弹数量额外提升50%');
    /** 当前正式配置必须保持每次升级只提升已确认的属性。 */
    const rockets = Object.values(readConfig('rocketStorm')).filter(row => row.skillId === 1001);
    assert.equal(rockets.length, 5);
    for (const rocket of rockets) {
        assert.equal(rocket.spawnRadius, 150);
        assert.equal(rocket.waveInterval, 0.05);
        assert.deepEqual(rocket.cooldown, [3]);
        assert.deepEqual(rocket.explosionRadiusByLevel, [rocket.level >= 3 ? 50 : 37.5]);
        assert.deepEqual(rocket.damage, [rocket.level >= 4 ? 45 : 30]);
        assert.deepEqual(rocket.waveCountByLevel, [rocket.level === 1 ? 12 : rocket.level === 5 ? 36 : 24]);
    }
});

test('拆行后升级说明比较前后两行，调整一个等级不会改变相邻等级', () => {
    /** 使用符箓的真实二级说明和拆分后的独立等级行。 */
    const row = options.find(row => row.optionId === 1006 && row.level === 2);
    const rows = Object.values(readConfig('runeStrike')).filter(row => row.skillId === 1006);
    const { builder } = createBuilder();
    assert.equal(plain(builder.buildWeaponDescription(candidate(row))), '额外增加1枚符箓，基础攻击间隔缩短20%');
    /** 只覆盖二级，一级仍由正式源表提供，差值必须来自两行。 */
    const second = { ...rows.find(row => row.level === 2), waveCountByLevel: [9], cooldownByLevel: [1.25] };
    const { builder: changed } = createBuilder(new Map([['1006:2', second]]));
    assert.equal(plain(changed.buildWeaponDescription(candidate(row))), '额外增加6枚符箓，基础攻击间隔缩短50%');
});

test('咒灵力初始发数和辟邪剑升级刀数随技能配置动态变化', () => {
    /** 使用正式模板，修改技能参数验证显示跟随变化 */
    const rocket = options.find(row => row.optionId === 1001 && row.level === 1);
    const sword = options.find(row => row.optionId === 1005 && row.level === 5);
    const { builder } = createBuilder(new Map([
        [1001, { projectileCount: 4, waveCountByLevel: [2] }],
        [1005, { swordCountByLevel: [2, 3, 4, 5, 8] }],
    ]));
    assert.equal(plain(builder.buildWeaponDescription(candidate(rocket))), '连续发射8发咒力飞弹，全部发射完毕后进入冷却');
    assert.equal(plain(builder.buildWeaponDescription(candidate(sword))), '增加3把剑');
});

test('短数组延续末项、比例转百分数与属性新值遵循配置语义', () => {
    /** 单项数组供五级共享，不复制一套显示数值。 */
    const row = { ...options.find(row => row.optionId === 1002 && row.level === 5),
        desc: '最多连锁{jumpCountByLevel}个目标，首击{damageByLevel}%攻击力，衰减{damageDecay:percent}%，冷却{cooldownByLevel}秒' };
    const { builder } = createBuilder(new Map([[1002, { jumpCountByLevel: [12], damageByLevel: [333],
        damageDecay: 0.35, cooldownByLevel: [0.7] }]]));
    assert.equal(plain(builder.buildWeaponDescription(candidate(row))),
        '最多连锁12个目标，首击333%攻击力，衰减35%，冷却0.7秒');
    /** 血参展示自然回血量百分比，不再宣称每秒固定回血。 */
    const regen = options.find(row => row.optionId === 113);
    assert.equal(plain(builder.buildStatsDescription({ ...regen, entryId: 113, effectValue: 7.25 })),
        '自然回血量提升7.25%');
});

test('描述缺字段、空数组、非法数值与格式直接暴露错误', () => {
    /** 当前技能与非法字段输入。 */
    const row = options.find(row => row.optionId === 1001 && row.level === 2);
    for (const invalid of [undefined, [], [NaN], '10', Infinity]) {
        /** 仅破坏模板引用的波数字段。 */
        const { builder } = createBuilder(new Map([[1001, { waveCountByLevel: invalid,
            projectileCount: 3, damageByLevel: [45], cooldownByLevel: [1] }]]));
        assert.throws(() => builder.buildWeaponDescription(candidate(row)), /entryId=1001.*waveCountByLevel/);
    }
    /** 未支持的表达式不能变成静态文本或零。 */
    const { builder } = createBuilder();
    assert.throws(() => builder.buildWeaponDescription(candidate({ ...row, desc: '{damageByLevel:unknown}' })), /格式非法/);
});

test('进化描述继续沿用原技能说明，不参与普通模板解析', () => {
    /** 故意保留占位符，确认进化分支未改变。 */
    const { builder, requests } = createBuilder(new Map([[10008, { desc: '原有进化说明{保留}' }]]));
    assert.equal(plain(builder.buildWeaponDescription({ weaponEntryLevelRuntime: {
        entryId: 10008, skillId: 10008, level: 1, isAdvance: true,
    } })), '原有进化说明{保留}');
    assert.deepEqual(requests, [{ skillId: 10008, level: 1 }]);
});

test('原始 Excel 经现有导表器导出与两份 JSON 一致，进化配置保持一致', () => {
    /** 隔离导表输出，避免覆盖工程配置。 */
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'entry-description-'));
    /** 导表器原本依赖编辑器弹窗，测试显式转为断言。 */
    const previousEditor = global.Editor;
    global.Editor = { Dialog: { info() {}, warn() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
    try {
        /** 项目实际使用的 Excel 导表插件。 */
        const plugin = require('../extensions/excel-to-json-plugin/dist/main.cjs');
        /** 本次修改的全部配置源表。 */
        const skillDirectory = path.join(root, '配置表_程序/技能系统/玩家技能');
        const skillFiles = fs.readdirSync(skillDirectory).filter(name => /^10(?:0[1-9]|1[01])_.*\.xlsx$/.test(name));
        plugin.methods['convert-files']({ files: [path.join(root, '配置表_程序/词条系统.xlsx'), path.join(root, '配置表_程序/效果表.xlsx'),
            ...skillFiles.map(name => path.join(skillDirectory, name))],
            outputPath: directory, generateTypes: false });
        for (const name of ['optionData', 'weaponAdvanceData', 'effectData', 'rocketStorm', 'chainLightning', 'trainCharge',
            'rabbitGun', 'orbitSword', 'runeStrike', 'fireBow', 'iceArmor', 'boomerang', 'orbitalCannon', 'shotgunPierce']) {
            /** 原始表、程序源与游戏资源必须含有相同的配置。 */
            const exported = JSON.parse(fs.readFileSync(path.join(directory, name + '.json'), 'utf8'));
            const source = JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', name + '.json'), 'utf8'));
            assert.deepEqual(exported, source);
            assert.deepEqual(exported, readConfig(name));
        }
    } finally {
        global.Editor = previousEditor;
        fs.rmSync(directory, { recursive: true });
    }
});
