'use strict';
/** 测试、文件、路径及项目锁定的编译器。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 项目根目录及正式关卡计算加载器。 */
const root = path.resolve(__dirname, '..');
const { stage } = require('./balanceV2.cjs');
/** 读取与正式关卡装载相同的配置 */
const { readConfig } = require('./phase0TestHelpers.cjs');

test('迁移后的怪物资源引用同步源配置，全部单位预制体均存在', () => {
    /** 运行配置与程序导出配置必须使用相同的资源引用 */
    const units = readConfig('unitData');
    const exported = JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig/unitData.json'), 'utf8'));
    for (const [id, row] of Object.entries(units)) {
        assert.equal(exported[id].bundle, row.bundle, `源配置分包不一致：${id}`);
        assert.equal(exported[id].prefab, row.prefab, `源配置路径不一致：${id}`);
        /** 两个正式怪物分包在项目中的实际目录 */
        const bundleDirectory = { tutorial: 'assets/res/battle/tutorial', enemy: 'assets/res/battle/entity/enemy' }[row.bundle];
        assert.ok(bundleDirectory, `未知怪物分包：${row.bundle}`);
        assert.ok(fs.existsSync(path.join(root, bundleDirectory, `${row.prefab}.prefab`)), `单位预制体不存在：${id}/${row.bundle}/${row.prefab}`);
    }
    for (const id of [101, 110, 201, 211, 212, 213, 214, 215]) {
        assert.equal(units[id].bundle, 'tutorial');
        assert.ok(units[id].prefab.startsWith('enemy/'));
    }
});

test('第1关中场和最后一分钟各生成一只鬼卷轴精英，仍为4分钟且没有Boss', () => {
    /** 实际生态转换、波次排序与预热统计结果 */
    const runtime = stage(1);
    const elites = runtime.waveList.filter(wave => wave.enemySpawnList.some(entry => entry.enemyId === 201));
    assert.equal(runtime.plannedDuration, 240);
    assert.deepEqual(elites.map(wave => [wave.startTime, wave.enemySpawnList.map(entry => [entry.enemyId, entry.count])]),
        [[120, [[201, 1]]], [180, [[201, 1]]]]);
    assert.equal(runtime.waveList.some(wave => wave.bossWave), false);
    assert.ok(runtime.warmupSummary.enemyIdList.includes(201));
    for (const id of runtime.warmupSummary.enemyIdList) {
        assert.equal(readConfig('unitData')[id].bundle, 'tutorial');
    }
});

test('第2关起全部夜间关卡都有Boss，第2关2分30秒、第3关3分钟出场', () => {
    /** 全部正式地图的昼夜规则 */
    const maps = readConfig('mapData');
    for (const [id, map] of Object.entries(maps)) {
        if (Number(id) < 2 || map.daytime) continue;
        /** 从源波次解析出的实际Boss与普通波次 */
        const runtime = stage(Number(id));
        const bosses = runtime.waveList.filter(wave => wave.bossWave);
        assert.ok(bosses.length > 0, `夜间关卡缺少Boss：${id}`);
        if (Number(id) === 2 || Number(id) === 3) {
            assert.equal(bosses.length, 1);
            assert.equal(runtime.plannedDuration, Number(id) === 2 ? 300 : 360);
            assert.equal(bosses[0].startTime, Number(id) === 2 ? 150 : 180);
            assert.equal(bosses[0].hatred, true);
            assert.equal(bosses[0].clearPrevEnemy, false);
            assert.deepEqual(bosses[0].enemySpawnList.map(entry => [entry.enemyId, entry.count]), [[301, 1]]);
            assert.ok(runtime.warmupSummary.enemyIdList.includes(301));
        }
    }
});

test('第2关2分钟及最后一分钟各有一只鬼卷轴精英，2分30秒Boss且总时长5分钟', () => {
    /** 正式加载器处理后的第二关波次 */
    const runtime = stage(2);
    const elites = runtime.waveList.filter(wave => wave.enemySpawnList.some(entry => entry.enemyId === 201));
    const bosses = runtime.waveList.filter(wave => wave.bossWave);
    assert.equal(runtime.plannedDuration, 300);
    assert.deepEqual(elites.map(wave => [wave.startTime, wave.enemySpawnList.map(entry => [entry.enemyId, entry.count])]),
        [[120, [[201, 1]]], [240, [[201, 1]]]]);
    assert.equal(bosses.length, 1);
    assert.equal(bosses[0].startTime, 150);
    assert.ok(runtime.warmupSummary.enemyIdList.includes(201));
});

test('第3关首波精英改为2分30秒，末次精英仍在5分30秒', () => {
    /** 第三关实际固定精英波次，数量和时长保留 */
    const runtime = stage(3);
    const elites = runtime.waveList.filter(wave => wave.enemySpawnList.some(entry => entry.enemyId === 201));
    assert.equal(runtime.plannedDuration, 360);
    assert.deepEqual(elites.map(wave => [wave.startTime, wave.totalCount]), [[150, 1], [330, 1]]);
});

test('启动加载教程、入场按需加载200张常规波次，运行关卡与源JSON一致', async () => {
    /** 已请求的本地资源名，用于发现漏登记和重复登记。 */
    const loaded = [];
    /** 隔离Cocos资源读取接口，配置缓存代码和JSON保持正式版本。 */
    const cocos = {
        sys: { platform: 'web', Platform: { BYTEDANCE_MINI_GAME: 'douyin' } },
        JsonAsset: class {},
        assetManager: { loadBundle(name, done) {
            assert.equal(name, 'gameConfig');
            done(null, { load(tableName, type, callback) {
                loaded.push(tableName);
                /** 源表允许UTF-8 BOM，测试装配JsonAsset时只移除文件编码标记。 */
                const content = fs.readFileSync(path.join(root, 'assets/res/gameConfig', `${tableName}.json`), 'utf8').replace(/^\uFEFF/, '');
                callback(null, { json: JSON.parse(content) });
            } });
        } },
    };
    /** 转译正式配置缓存类，只替换外部引擎接口。 */
    /** 在测试中启用正式本地配置分支，避免依赖线上CDN */
    const source = fs.readFileSync(path.join(root, 'assets/script/cfg/dataConfig.ts'), 'utf8')
        .replace('const USE_LOCAL_GAME_CONFIG = false;', 'const USE_LOCAL_GAME_CONFIG = true;');
    const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const container = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(name => {
        if (name === 'cc') return cocos;
        throw new Error(`配置启动测试出现未声明依赖：${name}`);
    }, container, container.exports);
    /** 正式启动缓存，包含并发任务、表校验和缓存建立。 */
    const config = new container.exports.DataConfig();
    await config.ensureLoaded();
    assert.equal(new Set(loaded).size, loaded.length);
    assert.equal(loaded.filter(name => /^spawnWaveData\d+$/.test(name)).length, 1);
    assert.deepEqual(config.getTable('spawnWaveData0'), JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig/spawnWaveData0.json'), 'utf8')));
    for (let id = 1; id <= 200; id++) {
        /** 真实加载后的波次、源JSON及关卡时长。 */
        const name = `spawnWaveData${id}`;
        await config.ensureSpawnWaveLoaded(name);
        assert.deepEqual(config.getTable(name), JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', `${name}.json`), 'utf8')));
        /** 正式加载后的关卡，白天首领必须开局入队并参与资源预热。 */
        const runtime = stage(id);
        assert.ok(runtime.plannedDuration <= 900);
        if (config.getTable('mapData')[id].daytime) {
            /** 本关配置的首领波次。 */
            const bossWaves = runtime.waveList.filter(wave => wave.bossWave);
            assert.ok(bossWaves.length > 0, `白天关卡缺少首领：${id}`);
            for (const wave of bossWaves) {
                assert.equal(wave.startTime, 0, `白天首领未在开局生成：${id}`);
                assert.equal(wave.hatred, false, `白天首领应由玩家攻击后激活：${id}`);
                for (const entry of wave.enemySpawnList) {
                    assert.ok(runtime.warmupSummary.enemyIdList.includes(entry.enemyId));
                }
            }
        }
    }
    assert.equal(loaded.filter(name => /^spawnWaveData\d+$/.test(name)).length, 201);
    assert.equal(new Set(loaded).size, loaded.length);
    assert.equal(stage(180).plannedDuration, 900);
    assert.equal(stage(200).plannedDuration, 900);
});
