import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次源表和原始备份 */
const directory = path.resolve('outputs/entry-description-20261029');
const files = [path.resolve('配置表_程序/词条系统.xlsx'),
    path.resolve('配置表_程序/技能系统/玩家技能/1005_辟邪剑.xlsx')];
for (const file of files) {
    /** 重新读取导出文件，逐格确认只变更指定单元格 */
    const original = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(directory, path.basename(file) + '.backup')));
    const current = await SpreadsheetFile.importXlsx(await FileBlob.load(file));
    const changes = [];
    for (let index = 0; index < original.worksheets.items.length; index++) {
        const left = original.worksheets.items[index];
        const right = current.worksheets.items[index];
        assert.equal(right.name, left.name);
        const before = left.getUsedRange().values;
        const after = right.getUsedRange().values;
        for (let row = 0; row < Math.max(before.length, after.length); row++) {
            for (let column = 0; column < before[row].length; column++) {
                if (JSON.stringify(before[row][column]) !== JSON.stringify(after[row][column]))
                    changes.push({ sheet: left.name, row: row + 1, column: column + 1, before: before[row][column], after: after[row][column] });
            }
        }
    }
    console.log(JSON.stringify(changes));
    assert.equal(changes.length, file.endsWith('词条系统.xlsx') ? 2 : 1);
}

/** 按项目规范验证编辑器服务初始化及工具清单 */
const endpoint = 'http://127.0.0.1:3000/mcp';
const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1,
    method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'entry-verification', version: '1' } } }) });
assert.equal(response.ok, true);
const readResponse = text => JSON.parse(text.startsWith('event:') || text.startsWith('data:')
    ? text.split('\n').find(line => line.startsWith('data:')).slice(5) : text);
const initialized = readResponse(await response.text());
assert.equal(initialized.result.serverInfo.name, 'cocos-mcp-server');
headers['mcp-session-id'] = response.headers.get('mcp-session-id');
await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
const listed = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) });
const list = readResponse(await listed.text());
assert.ok(list.result.tools.length > 0);
console.log('Cocos-MCP 初始化成功，工具数：', list.result.tools.length);
