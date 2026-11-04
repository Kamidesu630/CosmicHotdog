/** 只读查询当前引擎服务及场景执行工具参数 */
const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
async function request(body) {
    const response = await fetch('http://127.0.0.1:3000/mcp', { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    const content = await response.text();
    if (!response.ok) throw new Error(`MCP请求失败 ${response.status}: ${content}`);
    const session = response.headers.get('mcp-session-id');
    if (session !== null) headers['mcp-session-id'] = session;
    if (content.trim() === '') return null;
    return JSON.parse(content.startsWith('event:') || content.startsWith('data:') ? content.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n') : content);
}
const initialization = await request({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'boss-death-transference-check', version: '1.0' } } });
if (initialization.result.serverInfo.name !== 'cocos-mcp-server') throw new Error('服务名称不符');
await request({ jsonrpc: '2.0', method: 'notifications/initialized' });
const list = await request({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
console.log(JSON.stringify({ server: initialization.result.serverInfo.name, toolCount: list.result.tools.length }));
if (process.argv[2]) {
    const fs = await import('node:fs/promises');
    const code = await fs.readFile(process.argv[2], 'utf8');
    console.log(JSON.stringify(await request({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: {
        name: 'execute_scene_code', arguments: { code, returnResult: false, timeout: 10000 },
    } })));
}
