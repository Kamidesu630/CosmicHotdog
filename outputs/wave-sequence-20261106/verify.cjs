'use strict';
/** 文件、路径、断言与正式关卡解析器。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { stage, table } = require('../../scripts/balanceV2.cjs');
/** 本轮计划、实际结果与工具变更清单。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
const cells = JSON.parse(fs.readFileSync(path.join(out, 'cells.json'), 'utf8'));
const rows = [];
for (const item of plan.stats) {
    /** 当前正式关卡、主群怪和Boss独立支援。 */
    const run = stage(item.id), groups = run.waveList.filter(wave => wave.isClusterWave);
    const boss = run.waveList.find(wave => wave.bossWave), support = boss.bossSupportWave;
    assert.equal(run.advanceByRemaining, true);
    assert.equal(run.plannedDuration, 60 + groups.length * 30);
    assert.equal(groups.length, item.waveCount);
    assert.equal(groups[0].clusterCount, 1);
    for (const wave of [...groups, support]) {
        assert(wave.totalCount <= 140 && wave.totalCount / wave.clusterCount >= 15 && wave.totalCount / wave.clusterCount <= 30);
        assert(wave.clusterCount <= item.maxGroups);
    }
    rows.push({ id: item.id, baseline: run.plannedDuration, clusters: groups.map(wave => ({ wave: wave.wave,
        groups: wave.clusterCount, perGroup: wave.totalCount / wave.clusterCount, total: wave.totalCount })),
        bossWave: boss.wave, bossOpening: item.id % 5 === 0,
        support: { ecology: table(table('mapData')[item.id].spawnWave)[boss.wave].bossSupportEcologyId,
            groups: support.clusterCount, perGroup: support.totalCount / support.clusterCount, total: support.totalCount } });
}
/** 只允许更新地图的模式与规划参考值，保留当前其他数值及两个目录的原始差异。 */
for (const [root, label] of [['配置表_程序/gameConfig', 'source'], ['assets/res/gameConfig', 'runtime']]) {
    const before = JSON.parse(fs.readFileSync(path.join(out, 'backup', label, 'mapData.json'), 'utf8'));
    for (let id = 1; id <= 200; id++) { before[id].waveProgressMode = 'remaining'; before[id].stageDuration = plan.targets.mapData[id].stageDuration; }
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'mapData.json'), 'utf8')), before);
}
/** 修改的项目源码与文档必须保持可读UTF-8。 */
const files = ['assets/script/game/battle/systems/spawn/enemySpawnData.ts', 'assets/script/game/battle/systems/spawn/enemySpawnSystems.ts',
    'assets/script/game/battle/systems/unitRegistrySystem.ts', 'assets/script/game/entity/unit/unitController.ts',
    'assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', 'assets/script/game/battle/ui/battleCommon/timerPanel.ts',
    'assets/script/game/globalSystem/battleSaveSystem.ts', '待处理事项/关卡波次调整需求.md', '配置表_程序/地图关卡表.md', '配置表_程序/地图波次/怪物波次说明.md'];
for (const file of files) assert(!fs.readFileSync(file, 'utf8').includes('\uFFFD'), file);
fs.writeFileSync(path.join(out, '核对结果.json'), JSON.stringify({ stages: 200, sheets: 201, changedCells: cells.cells.length, rows }, null, 2), 'utf8');
/** 面向维护与验收的完整实施说明。 */
const lines = ['# 关卡顺序波次实施记录', '', '日期：2026-11-06。范围：第1—200关；本次采用对话最终确认的v2顺序方案，替代旧30%切换和固定时间Boss方案。', '',
    '## 推进与生命周期', '',
    '- 开局一波散怪持续60秒，数量按关卡由90递增到180，即平均1.5—3只/秒。60秒后取消未生成的散怪名额，已出生单位保留。',
    '- 主群怪和Boss支援均在本波剩余严格低于25%，或本波开始满45秒时推进；等于25%不提前。计数包含未生成名额，既有场上其他波、召唤物及事件怪不参与。',
    '- 单波计数器在出生登记时绑定，注销时扣除一次；死亡、回收和对象池复用不扫描全场、不互相串数。暂停不推进，胜利退散时停止新出怪。',
    '- 非5倍数关唯一Boss为末波（含第1关），清怪快可提前；5倍数关仍开局一只Boss。第一关主线同步改为击杀Boss，不再以末次精英通关。',
    '- Boss行独立填写支援生态、每群数量、群数和推进参数，不依赖最后群怪模板，不额外减半。开局Boss关在60秒后使用独立Boss群怪，首次实际群怪仍只一群；主序列结束后继续独立支援。',
    '- 主表附加精英沿原精英池在中后段出现，附加波不额外计入规划30秒轮次。', '',
    '## 硬约束与基准', '',
    '- 每群15—30只，单次总量最多140；首次一群。群数上限1—10关6群、11—30关7群、31—50关8群，51关起受其他硬约束实际最多9群。',
    '- 8—18轮主群怪，规划基准由实际表中群怪轮数计算：60＋轮数×30秒，范围300—600秒（5—10分钟）。精英附加波和不定长Boss战不额外计入；无强制结束倒计时。',
    '- 增群时回落每群只数，随后提高数量；长关后段穿插回落轮。旧startTime和stageDuration仅保留参考，不驱动新模式绝对时间。', '',
    '| 关卡 | 群怪轮数 | 基准秒 | 首轮 | 常规峰值总数 | Boss支援 | Boss位置 |', '|---:|---:|---:|---|---:|---|---|'];
for (const row of rows.filter(value => [1, 2, 5, 10, 30, 50, 100, 150, 200].includes(value.id))) lines.push(`| ${row.id} | ${row.clusters.length} | ${row.baseline} | ${row.clusters[0].groups}×${row.clusters[0].perGroup} | ${Math.max(...row.clusters.map(wave => wave.total))} | ${row.support.groups}×${row.support.perGroup} | ${row.bossOpening ? '开局' : '最后一波'} |`);
lines.push('', '## 配置与验证', '',
    `21本源Excel、201张表已通过正式导表校验；402份源/运行JSON同步。只合入表格工具实际导出的${cells.cells.length}个目标单元格、新增字段列和必要数据行，其他原生部件保持一致。修改前配置与源表位于backup。`, '',
    '地图只新增waveProgressMode并更新stageDuration参考；独立属性曲线、关卡总倍率、Boss每两关升级、角色移速、现有生态和技能分表均保持。', '',
    '续局独立保存Boss位置、生命和生成进度；sequenceSupport标记Boss支援循环，开局Boss关不会因此重刷整段主表。旧时间模式及旧30%模式均保留兼容测试。', '',
    '测试覆盖单波边界、未生成名额、45秒推进、对象池复用、Boss提前、开局Boss、独立支援、续局、资源失败、胜利结算与生命周期；另同步了旧测试中的固定倍率断言和已变化的表现模拟对象。115项主回归与6项配置回归全部通过，共121项，日志见本目录；类型检查通过。未进行Cocos实战预览。', '',
    '重启预览并新开局测试本次波次重排；旧配置的局内存档未做跨方案迁移。未发布CDN，当前配置加载开关未由本次修改。', '');
fs.writeFileSync(path.join(out, '实施记录.md'), lines.join('\n'), 'utf8');
console.log(`200关顺序、5—10分钟规划、数量硬约束、地图修改范围和UTF-8复检通过；${cells.cells.length}个单元格。`);
