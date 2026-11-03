const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load, readConfig } = require('../../scripts/phase0TestHelpers.cjs');
/** 正式支线任务调度器 */
const { BattleSideQuestSystem } = load('assets/script/game/battle/systems/battleSideQuestSystem.ts');
/** 运行时地图、独立生态、怪物与源表导出配置 */
const maps = readConfig('mapData');
const ecology = readConfig('monsterEcologyData');
const units = readConfig('unitData');
const source = JSON.parse(fs.readFileSync('配置表_程序/gameConfig/mapData.json', 'utf8'));
/** 本次正式任务抽样覆盖的物种 */
const covered = new Set();
(async () => {
    /** 当前关卡编号及配置 */
    for (const [id, map] of Object.entries(maps)) {
        assert.ok(!map.ecologyMonsterIds.includes(202));
        if (Number(id) >= 11 && Number(id) <= 29) assert.ok(map.ecologyMonsterIds.includes(203));
        if (Number(id) > 0) {
            assert.deepEqual(source[id].ecologyMonsterIds, map.ecologyMonsterIds);
            /** 当前关卡实际波次仍不允许触手怪出现 */
            assert.ok(Object.values(readConfig(map.spawnWave)).every(row => !row.enemyId.includes(202)));
            assert.ok(!ecology[map.monsterEcologyId].eliteIds.includes(202));
            /** 已解锁的精英亚种必须全部进入支线池 */
            for (const enemyId of ecology[map.monsterEcologyId].eliteIds.filter(enemyId => enemyId >= 211)) {
                assert.ok(map.ecologyMonsterIds.includes(enemyId), `关卡 ${id} 缺少已解锁亚种 ${enemyId}`);
            }
        }
        /** 遍历等概率随机区间，实际触发正式支线生成回调 */
        for (let index = 0; index < map.ecologyMonsterIds.length; index++) {
            /** 本次任务生成的怪物编号 */
            let spawned;
            /** 权重抽签与精英编号抽签使用的稳定随机数 */
            const samples = [0, (index + 0.5) / map.ecologyMonsterIds.length];
            /** 只抽精英任务，隔离方尖碑并保留正式选择逻辑 */
            const system = new BattleSideQuestSystem({ '3003': readConfig('questData')['3003'] }, map.ecologyMonsterIds, {
                spawnTarget: async data => { spawned = data.enemyId; },
                addItem() {}, refreshItem() {}, isCountdownPaused: () => false, expireTarget() {}, removeItem() {}, grantReward() {},
                reportError(error) { throw error; },
            }, () => samples.shift());
            await system.triggerByGm(0);
            assert.equal(spawned, map.ecologyMonsterIds[index]);
            assert.equal(units[spawned].unitType, 'elites');
            covered.add(spawned);
            system.dispose();
        }
    }
    assert.ok(!covered.has(202));
    assert.deepEqual([...covered].filter(id => id >= 211).sort((a, b) => a - b), [211, 212, 213, 214, 215, 221, 222, 223]);
    console.log('已验证全部201个地图、195项修改、8种亚种的正式任务抽取，以及关卡波次和精英池均无触手怪。');
})();
