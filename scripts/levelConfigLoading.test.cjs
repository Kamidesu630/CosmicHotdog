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
