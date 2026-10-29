'use strict';
/** 文件和正式模型入口，校准过程只改内存，源表需经独立导表步骤落地。 */
const fs = require('node:fs');
const { table, stage } = require('./balanceV2.cjs');
const { referenceAccount, BUILDS, stageRows, combat, DIRECTORY } = require('./balanceAudit2.cjs');
const { createActiveSkillModel } = require('./activeSkillBalanceModel.cjs');
/** 二分求可接受的最大倍率，保留割草余量但不让大量单位变成一击即死。 */
function solveScale(test, upper) {
    let low = .0001;
    let high = upper;
    for (let iteration = 0; iteration < 32; iteration++) {
        const middle = (low + high) / 2;
        if (test(middle)) low = middle;
        else high = middle;
    }
    return Math.floor(low * 10000) / 10000;
}
/** 基线先前十关，再扩展后续章节；所有倍率静态写入表，不读取实时玩家战力。 */
async function propose() {
    /** 每次从本轮原始配置反推，避免在已校准数值上重复叠乘。 */
    Object.assign(table('mapData'), JSON.parse(fs.readFileSync(`${DIRECTORY}/backup/mapData.json`, 'utf8')));
    const model = await createActiveSkillModel();
    const edits = [];
    const evidence = [];
    for (let id = 1; id <= 200; id++) {
        const row = table('mapData')[id];
        const previous = JSON.parse(JSON.stringify(row));
        row.phaseCountMultipliers = [.35, .7, .9, 1, 1, 1, 1, 1, 1, 1];
        const account = referenceAccount(id);
        /** 先读取新时间轴上的预算与输出，再反解血甲同倍率产生的二次压力。 */
        const baseline = stageRows(id);
        const fights = BUILDS.map(build => combat(model, account, baseline, build));
        const ordinary = baseline.rows.filter(row => row.type === 'enemy');
        const oldNormal = row.normalWaveMultiplier;
        const target = id <= 10 ? 1.3 : 1.6;
        /** 开场允许短暂积怪与走位发育，从中段起验证成型清怪余量。 */
        const ratio = solveScale(scale => fights.every(fight => fight.phases.slice(4).every(phase => {
            const start = phase.phase * baseline.seconds / 10;
            const end = (phase.phase + 1) * baseline.seconds / 10;
            const work = ordinary.filter(enemy => enemy.at >= start && enemy.at < end)
                .reduce((sum, enemy) => sum + enemy.health * scale * (1 + enemy.armor * scale / 1000), 0);
            return work <= phase.dps * (end - start) / target;
        })), 1);
        /** 第一关符箓两发基准保持原生命，不通过砍新手蜘蛛血量解决开场密度。 */
        row.normalWaveMultiplier = id === 1 ? oldNormal : Math.max(Math.ceil(1 / row.globalMultiplier * 10000) / 10000,
            Math.floor(oldNormal * ratio * 10000) / 10000);
        /** 不把基础杂兵削成一级远程普遍秒杀；不足的清怪预算改为减少数量。 */
        for (let pass = 0; pass < 3; pass++) {
            const densityStage = stageRows(id);
            const densityFights = BUILDS.map(build => combat(model, account, densityStage, build));
            for (let phase = 0; phase < 10; phase++) {
                const minimum = Math.min(...densityFights.map(fight => fight.phases[phase].margin).filter(value => value !== null));
                const required = phase < 4 ? .65 : target;
                if (minimum < required) row.phaseCountMultipliers[phase] *= Math.max(.25, minimum / required);
                row.phaseCountMultipliers[phase] = Math.max(.02, Math.floor(row.phaseCountMultipliers[phase] * 10000) / 10000);
            }
        }
        row.bossWaveMultiplier = 1;
        row.eliteWaveMultiplier = 1;
        const beforeBoss = stageRows(id);
        const finalFights = BUILDS.map(build => combat(model, account, beforeBoss, build));
        const boss = beforeBoss.rows.find(enemy => enemy.type === 'boss');
        if (boss !== undefined) {
            const rawDps = Math.min(...finalFights.map(fight => fight.bossDps * (1 + boss.armor / 1000)));
            const targetSeconds = id === 10 ? 75 : 60;
            row.bossWaveMultiplier = Math.max(.0001, solveScale(scale => boss.health * scale * (1 + boss.armor * scale / 1000) / rawDps <= targetSeconds, 1));
        }
        /** 精英最高血甲目标约十五秒，保留比杂兵更长的考核窗口。 */
        const elites = beforeBoss.rows.filter(enemy => enemy.type === 'elites');
        if (elites.length > 0 && boss !== undefined) {
            const rawDps = Math.min(...finalFights.map(fight => fight.bossDps * (1 + boss.armor / 1000)));
            row.eliteWaveMultiplier = Math.max(.0001, solveScale(scale => elites.every(enemy => enemy.health * scale * (1 + enemy.armor * scale / 1000) / rawDps <= 15), 1));
        }
        /** 正式导表器仅保留两位小数，先按实际可保存的精度复核，避免表内外数值不同。 */
        row.normalWaveMultiplier = Math.ceil(row.normalWaveMultiplier * 100) / 100;
        row.bossWaveMultiplier = Math.max(.01, Math.floor(row.bossWaveMultiplier * 100) / 100);
        row.eliteWaveMultiplier = Math.max(.01, Math.floor(row.eliteWaveMultiplier * 100) / 100);
        row.phaseCountMultipliers = row.phaseCountMultipliers.map(value => Math.max(.02, Math.floor(value * 100) / 100));
        const current = stageRows(id);
        const after = BUILDS.map(build => combat(model, account, current, build));
        const fields = ['normalWaveMultiplier', 'phaseCountMultipliers', 'bossWaveMultiplier', 'eliteWaveMultiplier'];
        edits.push({ id, values: Object.fromEntries(fields.map(field => [field, row[field]])) });
        evidence.push({ id, before: previous, after: edits.at(-1).values,
            seconds: current.seconds, minLateMargin: Math.min(...after.map(fight => fight.lateMargin)),
            minDevelopedMargin: Math.min(...after.flatMap(fight => fight.phases.slice(1).map(phase => phase.margin).filter(value => value !== null))),
            maxBossSeconds: boss === undefined ? null : Math.max(...after.map(fight => fight.bossSeconds)) });
        if (id === 10 || id === 200) console.log(`已校准前${id}关`);
    }
    fs.mkdirSync(DIRECTORY, { recursive: true });
    fs.writeFileSync(`${DIRECTORY}/proposal.json`, JSON.stringify({ edits, evidence }, null, 2) + '\n', 'utf8');
    console.table(evidence.filter(row => [1, 5, 10, 20, 50, 100, 150, 200].includes(row.id)).map(({ before, after, ...row }) => ({ ...row, normal: after.normalWaveMultiplier, boss: after.bossWaveMultiplier })));
    return { edits, evidence };
}
if (require.main === module) propose().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { solveScale, propose };
