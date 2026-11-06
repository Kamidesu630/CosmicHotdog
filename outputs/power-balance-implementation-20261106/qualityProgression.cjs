'use strict';
/** 文件与路径处理，源工作簿另由表格工具编辑。 */
const fs = require('node:fs');
/** 项目路径定位。 */
const path = require('node:path');
/** 概率与保留字段断言。 */
const assert = require('node:assert/strict');
/** 项目根目录。 */
const root = path.resolve(__dirname, '../..');
/** 读取正式配置。 */
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
/** 品级条件概率锚点，新品级不保底，原最高品级先升至八成。 */
const anchors = [
    [1, [100, 0, 0, 0, 0]], [4, [100, 0, 0, 0, 0]],
    [5, [99.5, 0.5, 0, 0, 0]], [19, [20, 80, 0, 0, 0]],
    [20, [20, 79.5, 0.5, 0, 0]], [39, [5, 15, 80, 0, 0]],
    [40, [5, 15, 79.5, 0.5, 0]], [69, [2, 3, 15, 80, 0]],
    [70, [2, 3, 15, 79.9, 0.1]], [200, [1, 2, 5, 12, 80]],
];
/** 全部关卡逐关品质概率。 */
const weights = [];
for (let stage = 1; stage <= 200; stage++) {
    /** 当前关卡前后的已确认锚点。 */
    const right = anchors.find(row => row[0] >= stage);
    /** 当前阶段起点。 */
    const left = anchors[Math.max(0, anchors.indexOf(right) - 1)];
    /** 当前阶段的线性推进比例。 */
    const progress = left[0] === right[0] ? 0 : (stage - left[0]) / (right[0] - left[0]);
    /** 百分比保留三位小数，零概率始终为零。 */
    const values = right[1].map((value, index) => Number((left[1][index] + (value - left[1][index]) * progress).toFixed(3)));
    values[0] = Number((values[0] + 100 - values.reduce((sum, value) => sum + value, 0)).toFixed(3));
    assert(values.every(value => value >= 0 && value <= 100));
    weights.push(values);
}
/** 供源表同步和复算共用的逐关概率。 */
fs.writeFileSync(path.join(__dirname, 'quality-weights.json'), JSON.stringify(weights, null, 2) + '\n', 'utf8');
/** 各关独立品质需要独立奖励组，金币数量和其他掉落参数从原关卡完整保留。 */
const mapUpdates = {}, dropUpdates = {};
for (const [label, directory] of [['runtime', 'assets/res/gameConfig'], ['source', '配置表_程序/gameConfig']]) {
    /** 本轮之前的逐关奖励快照，重跑也不会反复更换基准。 */
    const backup = path.join(__dirname, `before-smooth-quality-${label}.json`);
    if (!fs.existsSync(backup)) fs.writeFileSync(backup, JSON.stringify({
        maps: read(path.join(root, directory, 'mapData.json')),
        groups: read(path.join(root, directory, 'globalDropData.json')),
    }, null, 2) + '\n', 'utf8');
    /** 这一目录原有的关卡与奖励组。 */
    const original = read(backup);
    /** 保留完整地图结构，仅切换品质对应的奖励组编号。 */
    const maps = structuredClone(original.maps);
    /** 关卡编号同时作为新奖励组编号，避免特殊边界再额外分支。 */
    const groups = {};
    for (let stage = 1; stage <= 200; stage++) {
        groups[stage] = { ...structuredClone(original.groups[original.maps[stage].dropGroupId]), equipmentQualityWeights: weights[stage - 1] };
        maps[stage].dropGroupId = stage;
        mapUpdates[stage] = { dropGroupId: stage };
        dropUpdates[stage] = groups[stage];
    }
    fs.writeFileSync(path.join(root, directory, 'mapData.json'), JSON.stringify(maps, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(root, directory, 'globalDropData.json'), JSON.stringify(groups, null, 2) + '\n', 'utf8');
}
/** 本轮源表修改前的工作簿快照。 */
fs.copyFileSync(path.join(root, '配置表_程序/地图关卡表2.xlsx'), path.join(__dirname, 'map-before-smooth-quality.xlsx'));
/** 供现有工作簿构建器执行精确字段同步。 */
fs.writeFileSync(path.join(__dirname, 'drop-revision.json'), JSON.stringify({ mapUpdates, dropUpdates }, null, 2) + '\n', 'utf8');
/** 完整落地核验补丁。 */
const patch = read(path.join(__dirname, 'configuration-patch.json'));
for (const [id, row] of Object.entries(mapUpdates)) Object.assign(patch.mapUpdates[id], row);
patch.dropUpdates = dropUpdates;
fs.writeFileSync(path.join(__dirname, 'configuration-patch.json'), JSON.stringify(patch, null, 2) + '\n', 'utf8');
console.log('已生成200关平滑概率：蓝20/紫40/橙70入池；绿19/蓝39/紫69达到80%，橙200达到80%。');
