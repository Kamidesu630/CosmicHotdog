/** 使用项目锁定的编译器验证正式配置的初始化链路 */
const ts = require('typescript');
/** 配置文件读取入口 */
const fs = require('node:fs');
/** 项目路径解析入口 */
const path = require('node:path');
/** 行为断言入口 */
const assert = require('node:assert/strict');
/** 项目根目录 */
const projectRoot = path.resolve(__dirname, '..');
/** 实际加载过的配置表 */
const loadedTables = [];
/** Cocos 配置加载接口替身，仍读取游戏中的正式 JSON */
const cocos = {
    JsonAsset: class JsonAsset {},
    SpriteFrame: class SpriteFrame {},
    assetManager: {
        loadBundle(bundleName, callback) {
            assert.equal(bundleName, 'gameConfig');
            callback(null, {
                load(tableName, assetType, onLoaded) {
                    assert.equal(assetType, cocos.JsonAsset);
                    loadedTables.push(tableName);
                    onLoaded(null, { json: readConfig(tableName) });
                },
            });
        },
    },
};

/** 读取正式资源配置 */
function readConfig(tableName) {
    return JSON.parse(fs.readFileSync(path.join(projectRoot, 'assets/res/gameConfig', `${tableName}.json`), 'utf8'));
}

/** 编译纯数据模块，用实际源码验证配置读取逻辑 */
function loadModule(relativePath) {
    /** 转译模块容器 */
    const container = { exports: {} };
    /** 模块源码 */
    const source = fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
    /** 可执行代码 */
    const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    new Function('require', 'exports', 'module', compiled)((name) => {
        if (name === 'cc') {
            return cocos;
        }
        throw new Error(`测试模块出现未声明的运行时依赖: ${name}`);
    }, container.exports, container);
    return container.exports;
}

/** 正式配置与运行时初始化验证 */
async function main() {
    /** 游戏配置缓存类 */
    const { DataConfig } = loadModule('assets/script/cfg/dataConfig.ts');
    /** 通用效果整理类 */
    const { EffectRuntimeData } = loadModule('assets/script/cfg/effectRuntimeData.ts');
    /** 掉落物整理类 */
    const { ItemRuntimeData } = loadModule('assets/script/cfg/itemRuntimeData.ts');
    /** 装备数据类 */
    const { EquipmentData } = loadModule('assets/script/model/equipmentData.ts');
    /** 实际游戏配置缓存 */
    const config = new DataConfig();
    await config.ensureLoaded();
    for (const tableName of ['dropItemData', 'consumableData', 'equipmentData', 'dropPoolItemData']) {
        assert.ok(loadedTables.includes(tableName));
        assert.deepEqual(config.getTable(tableName), readConfig(tableName));
        assert.deepEqual(readConfig(tableName), JSON.parse(fs.readFileSync(
            path.join(projectRoot, '配置表_程序/gameConfig', `${tableName}.json`), 'utf8')));
    }
    assert.ok(!loadedTables.includes('itemData'));
    assert.throws(() => config.getTable('itemData'), /配置分组不存在/);
    for (const directory of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
        assert.equal(fs.existsSync(path.join(projectRoot, directory, 'itemData.json')), false);
    }
    /** 实际通用效果配置 */
    const effects = new EffectRuntimeData(config);
    /** 图标资源请求记录 */
    const iconRequests = [];
    /** 图标加载替身，验证真实资源路径及固定分包 */
    const loader = {
        async loadAsset(assetPath, assetType, bundleName) {
            assert.equal(bundleName, 'common');
            assert.equal(assetType, cocos.SpriteFrame);
            assert.ok(fs.existsSync(path.join(projectRoot, 'assets/res/common', assetPath.replace('/spriteFrame', '.png'))));
            iconRequests.push(assetPath);
            return new cocos.SpriteFrame();
        },
    };
    /** 实际掉落运行时 */
    const items = new ItemRuntimeData(config, effects, loader);
    await items.ensureInitialized();
    assert.equal(items.itemRuntimeMap.size, 5);
    assert.equal(iconRequests.length, 5);
    assert.equal(items.getItemRuntime(501).effectList[0].effectKey, 'addGold');
    assert.equal(items.getItemRuntime(502).effectList[0].effectKey, 'addExp');
    assert.equal(items.getItemRuntime(505).effectList[0].effectKey, 'addPhysical');
    /** 特殊治疗掉落物 */
    const heal = items.getItemRuntime(503);
    assert.equal(heal.effectList[0].effectKey, 'addHealPect');
    assert.equal(heal.effectList[0].value, 50);
    assert.equal(heal.dropDuration, -1);
    assert.equal(heal.specialBundle, 'battleCommon');
    assert.equal(heal.specialPath, 'prefab/item/dropHeal');
    assert.ok(fs.existsSync(path.join(projectRoot, 'assets/res/battle', heal.specialBundle, `${heal.specialPath}.prefab`)));
    assert.throws(() => items.getItemRuntime(506), /物品运行时数据不存在/);
    assert.deepEqual(items.getItemIdListByType('exp'), [502, 504]);
    assert.deepEqual(items.getDropPoolRuntime(104).entryList.map((entry) => entry.itemId), [501, 502, 503]);
    assert.equal(items.getDropPoolRuntime(104).totalWeight, 300);
    for (const item of items.itemRuntimeMap.values()) {
        assert.equal(Object.hasOwn(item, 'bundle'), false);
        assert.ok(item.spriteFrame instanceof cocos.SpriteFrame);
    }
    /** 独立装备配置 */
    const equipmentTable = config.getTable('equipmentData');
    /** 使用正式装备表创建的仓库 */
    const equipment = new EquipmentData(() => equipmentTable, () => {});
    equipment.restore({ warehouse: [506], heroes: {} });
    assert.equal(equipment.equipAll(1), true);
    assert.equal(equipment.getSlots(1)[3], 506);
    assert.equal(equipment.getCombat(1), 50);
    assert.equal(typeof equipment.getRow(506).effectKey, 'string');
    assert.deepEqual(equipment.getRow(506).effectValue, [1]);
    for (const field of ['bundle', 'effectId', 'effectDuration']) {
        assert.equal(Object.hasOwn(equipment.getRow(506), field), false);
    }
    /** 非通用效果键必须允许保存，装备效果无需引用效果表 */
    const specialTable = { ...equipmentTable, 506: { ...equipmentTable[506], effectKey: 'equipmentExclusive' } };
    assert.equal(new EquipmentData(() => specialTable, () => {}).getRow(506).effectKey, 'equipmentExclusive');
    /** 非法装备效果类型应明确报错 */
    const invalidTable = { ...equipmentTable, 506: { ...equipmentTable[506], effectKey: 1 } };
    assert.throws(() => new EquipmentData(() => invalidTable, () => {}).getRow(506), /装备配置非法/);
    console.log('配置迁移验证通过：正式表加载、JSON同步、固定分包、拾取效果、特殊掉落、掉落池、装备分表和存档兼容');
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
