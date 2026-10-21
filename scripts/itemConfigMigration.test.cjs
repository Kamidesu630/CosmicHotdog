/** 使用项目锁定的编译器验证正式配置的初始化链路 */
const ts = require('typescript');
/** 配置文件读取入口 */
const fs = require('node:fs');
/** 项目路径解析入口 */
const path = require('node:path');
/** 行为断言入口 */
const assert = require('node:assert/strict');
/** 正式权重评分入口 */
const { calculatePower, loadSource } = require('./combatPowerTestHelpers.cjs');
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
    /** 品质成长配置整理类 */
    const { EquipmentGrowthData } = loadModule('assets/script/cfg/equipmentGrowthData.ts');
    /** 实际游戏配置缓存 */
    const config = new DataConfig();
    await config.ensureLoaded();
    /** 正式权重配置启动初始化与未就绪错误 */
    const { CombatPowerWeightData } = loadSource('assets/script/cfg/combatPowerWeightData.ts');
    /** 使用实际配置加载器的评分服务 */
    const powerData = new CombatPowerWeightData(config);
    assert.throws(() => powerData.calculate({ attack: 20 }), /尚未初始化/);
    await powerData.ensureInitialized();
    assert.equal(powerData.calculate({ attack: 20, maxHp: 100, critRate: 2 }).totalPower, 150);
    for (const tableName of ['dropItemData', 'consumableData', 'equipmentData', 'equipmentGrowthData', 'combatPowerWeightData', 'dropPoolItemData']) {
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
    assert.equal(items.itemRuntimeMap.size, 8);
    assert.equal(iconRequests.length, 7);
    for (const itemId of [20001, 20002]) {
        assert.equal(items.getItemRuntime(itemId).itemType, 'fragment');
        assert.deepEqual(items.getItemRuntime(itemId).effectList, []);
    }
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
    assert.equal(items.getItemRuntime(506).itemType, 'box');
    assert.deepEqual(items.getItemRuntime(506).effectList, []);
    assert.equal(items.getItemRuntime(506).spriteFrame, null);
    assert.throws(() => items.getItemRuntime(507), /物品运行时数据不存在/);
    assert.deepEqual(items.getItemIdListByType('exp'), [502, 504]);
    assert.deepEqual(items.getDropPoolRuntime(104).entryList.map((entry) => entry.itemId), [501, 504, 506]);
    assert.deepEqual(items.getDropPoolRuntime(104).entryList.map((entry) => entry.weight), [100, 100, 100]);
    for (const item of items.itemRuntimeMap.values()) {
        assert.equal(Object.hasOwn(item, 'bundle'), false);
        if (item.itemType !== 'box') assert.ok(item.spriteFrame instanceof cocos.SpriteFrame);
    }
    /** 独立装备配置 */
    const equipmentTable = config.getTable('equipmentData');
    /** 装备品质和初始强化等级校验 */
    const growthData = new EquipmentGrowthData(config);
    await growthData.ensureInitialized();
    assert.deepEqual([1, 2, 3, 4, 5].map((grade) => growthData.getGrowth(grade).maxLevel), [5, 10, 15, 20, 25]);
    assert.equal(Object.keys(equipmentTable).length, 25);
    /** 项目真实属性键集合 */
    const attributeKeys = new Set(Object.values(config.getTable('attributeData')).map((row) => row.statsKey));
    /** 新模板部位数量 */
    const templateCounts = { head: 0, clothing: 0, legs: 0, weapon: 0, accessory: 0 };
    for (const [itemId, row] of Object.entries(equipmentTable)) {
        assert.equal(row.initEnhanceLevel, 1);
        assert.equal(Object.hasOwn(row, 'level'), false);
        assert.equal(Object.hasOwn(row, 'combat'), false);
        assert.equal(typeof row.desc, 'string');
        assert.ok(row.desc.length > 0);
        assert.ok(fs.existsSync(path.join(projectRoot, 'assets/res/common', `${row.itemPath}.png`)));
        if (itemId !== '506') {
            assert.ok(attributeKeys.has(row.effectKey));
            assert.equal(row.effectValue.length, 1);
            templateCounts[row.itemType]++;
        }
    }
    assert.deepEqual(Object.values(templateCounts), [5, 5, 5, 5, 5]);
    /** 按最终攻击属性评分核验品质及强化倍率，不执行玩家强化操作 */
    const combatByConfig = (baseAttack, grade, level) => {
        /** 当前品质成长参数 */
        const growth = growthData.getGrowth(grade);
        return calculatePower({ attack: Math.floor(baseAttack * growth.attributeRate * (1 + (level - 1) * growth.enhanceRate)) }).totalPower;
    };
    /** 文档要求的品质一测试配置 */
    const commonGrowth = growthData.getGrowth(1);
    assert.equal(combatByConfig(10, 1, 1), 50);
    assert.equal(combatByConfig(10, 1, 5), 58);
    assert.equal(combatByConfig(10, 5, 25), 294);
    assert.equal(Math.ceil(commonGrowth.costBase * Math.pow(commonGrowth.costRate, 0)), 100);
    assert.equal(Math.ceil(commonGrowth.costBase * Math.pow(commonGrowth.costRate, 1)), 113);
    console.log('成长配置公式核验：普通1级战力=50；普通5级战力=58；传说25级战力=294；普通1升2成本=100；普通2升3成本=113');
    /** 非法品质成长配置的边界值 */
    const invalidGrowthValues = { maxLevel: -1, attributeRate: 0, enhanceRate: -0.01, costBase: -1, costRate: 0.99 };
    for (const [field, value] of Object.entries(invalidGrowthValues)) {
        /** 当前非法成长配置 */
        const invalidGrowthTable = { ...config.getTable('equipmentGrowthData'), 1: { ...commonGrowth, [field]: value } };
        await assert.rejects(() => new EquipmentGrowthData({
            ensureLoaded: async () => {},
            getTable: (name) => name === 'equipmentGrowthData' ? invalidGrowthTable : equipmentTable,
        }).ensureInitialized(), /品质成长配置非法/);
    }
    /** 缺失品质的成长表 */
    const missingGrowthTable = { ...config.getTable('equipmentGrowthData') };
    delete missingGrowthTable[5];
    await assert.rejects(() => new EquipmentGrowthData({
        ensureLoaded: async () => {},
        getTable: (name) => name === 'equipmentGrowthData' ? missingGrowthTable : equipmentTable,
    }).ensureInitialized(), /品质成长配置缺失/);
    /** 初始强化超过品质上限的装备配置 */
    const invalidEnhanceTable = { ...equipmentTable, 507: { ...equipmentTable[507], initEnhanceLevel: 6 } };
    await assert.rejects(() => new EquipmentGrowthData({
        ensureLoaded: async () => {},
        getTable: (name) => name === 'equipmentData' ? invalidEnhanceTable : config.getTable(name),
    }).ensureInitialized(), /初始品质或强化等级非法/);
    /** 使用正式装备表创建的仓库 */
    const equipment = new EquipmentData(() => equipmentTable, () => {}, grade => growthData.getGrowth(grade), calculatePower);
    for (const itemId of Object.keys(equipmentTable)) {
        equipment.getRow(Number(itemId));
    }
    equipment.restore({ warehouse: [522], heroes: {} });
    assert.equal(equipment.equipAll(1), true);
    assert.equal(equipment.getSlots(1)[3], 522);
    assert.equal(equipment.getCombat(1), 15);
    assert.equal(typeof equipment.getRow(522).effectKey, 'string');
    assert.deepEqual(equipment.getRow(522).effectValue, [3]);
    for (const field of ['bundle', 'effectId', 'effectDuration']) {
        assert.equal(Object.hasOwn(equipment.getRow(522), field), false);
    }
    /** 未支持的属性必须明确报错，不把结构错误改成零加成 */
    const specialTable = { ...equipmentTable, 522: { ...equipmentTable[522], effectKey: 'equipmentExclusive' } };
    assert.throws(() => new EquipmentData(() => specialTable, () => {}, grade => growthData.getGrowth(grade), calculatePower).getRow(522), /装备属性非法/);
    /** 非法装备效果类型应明确报错 */
    const invalidTable = { ...equipmentTable, 522: { ...equipmentTable[522], effectKey: 1 } };
    assert.throws(() => new EquipmentData(() => invalidTable, () => {}, grade => growthData.getGrowth(grade), calculatePower).getRow(522), /装备配置非法/);
    console.log('配置迁移验证通过：正式表加载、JSON同步、固定分包、拾取效果、特殊掉落、掉落池、装备分表和存档兼容');
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
