'use strict';
/** 同步所需的文件、路径、断言和资源唯一编号工具。 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
/** 本轮关卡源表和运行目录。 */
const root = path.resolve(__dirname, '../..');
const source = path.join(root, '配置表_程序/gameConfig');
const destination = path.join(root, 'assets/res/gameConfig');
const script = path.join(root, 'assets/script/cfg/dataConfig.ts');
const names = ['mapData', 'monsterEcologyData', ...Array.from({ length: 190 }, (_, index) => `spawnWaveData${index + 11}`)];
/** 文件摘要用于检查非关卡配置以及已有资源编号未被覆盖。 */
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const statePath = path.join(__dirname, 'runtime-sync-current.json');
if (process.argv.includes('--backup')) {
    /** 保存同步前实际运行配置，保留用户在上一轮之后的调整。 */
    const backup = path.join(__dirname, `runtime-before-sync-${Date.now()}`);
    fs.mkdirSync(backup);
    fs.cpSync(destination, path.join(backup, 'gameConfig'), { recursive: true });
    fs.copyFileSync(script, path.join(backup, 'dataConfig.ts'));
    const hashes = Object.fromEntries(fs.readdirSync(destination).filter(name => fs.statSync(path.join(destination, name)).isFile()).map(name => [name, digest(path.join(destination, name))]));
    /** 先解析所有待同步配置，避免开始覆盖后才发现源文件错误。 */
    for (const name of names) JSON.parse(fs.readFileSync(path.join(source, `${name}.json`), 'utf8'));
    fs.writeFileSync(statePath, JSON.stringify({ backup, hashes, names }, null, 2) + '\n', 'utf8');
    console.log(`已备份当前运行配置及加载脚本：${backup}`);
} else if (process.argv.includes('--apply')) {
    /** 已保存的备份清单与允许覆盖的关卡配置。 */
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const allowed = new Set(names.map(name => `${name}.json`));
    /** 新资源沿用现有JSON导入格式，UUID必须逐文件独立生成。 */
    const template = JSON.parse(fs.readFileSync(path.join(destination, 'spawnWaveData10.json.meta'), 'utf8'));
    const createdMetas = [];
    for (const name of names) {
        const filename = `${name}.json`;
        fs.copyFileSync(path.join(source, filename), path.join(destination, filename));
        const meta = path.join(destination, filename + '.meta');
        if (!fs.existsSync(meta)) {
            fs.writeFileSync(meta, JSON.stringify({ ...template, uuid: crypto.randomUUID() }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
            createdMetas.push(filename + '.meta');
        }
        assert.equal(digest(path.join(source, filename)), digest(path.join(destination, filename)));
    }
    /** 非本轮关卡配置及原有meta保持同步前内容。 */
    for (const [filename, hash] of Object.entries(state.hashes)) if (!allowed.has(filename)) assert.equal(digest(path.join(destination, filename)), hash, `无关配置被修改：${filename}`);
    const uuids = fs.readdirSync(destination).filter(name => name.endsWith('.json.meta')).map(name => JSON.parse(fs.readFileSync(path.join(destination, name), 'utf8')).uuid);
    assert.equal(new Set(uuids).size, uuids.length, 'JSON资源UUID重复');
    fs.writeFileSync(path.join(__dirname, 'runtime-sync-result.json'), JSON.stringify({ backup: state.backup, synced: names.length, names, createdMetas, unrelatedUnchanged: true }, null, 2) + '\n', 'utf8');
    console.log(`已同步${names.length}份关卡JSON，新增${createdMetas.length}份资源meta；其余配置及原有UUID保持不变。`);
} else throw new Error('请明确指定--backup或--apply');
