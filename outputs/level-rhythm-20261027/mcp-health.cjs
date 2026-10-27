'use strict';
/** 只读验证工程要求的Cocos MCP服务，不修改场景或预览。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** MCP固定服务地址和会话请求头。 */
const url = 'http://127.0.0.1:3000/mcp';
const headers = { 'Content-Type':'application/json',Accept:'application/json, text/event-stream' };
/** 接受JSON与SSE两种标准响应格式。 */
async function request(body) {
    const response = await fetch(url,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
    const content = await response.text();
    assert.ok(response.ok,`MCP服务异常 ${response.status}: ${content}`);
    const session = response.headers.get('mcp-session-id');
    if(session!==null) headers['mcp-session-id']=session;
    if(content.trim()==='') return null;
    return JSON.parse(content.startsWith('event:')||content.startsWith('data:')?content.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trim()).join('\n'):content);
}
(async()=>{
    const initialization = await request({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'source-level-audit',version:'1.0'}}});
    assert.equal(initialization.result.serverInfo.name,'cocos-mcp-server');
    await request({jsonrpc:'2.0',method:'notifications/initialized'});
    const result = await request({jsonrpc:'2.0',id:2,method:'tools/list',params:{}});
    assert.ok(result.result.tools.length>0);
    fs.writeFileSync(path.join(__dirname,'mcp-health.json'),JSON.stringify({server:initialization.result.serverInfo,toolCount:result.result.tools.length,readOnly:true},null,2),'utf8');
    console.log(`Cocos MCP验活成功：${result.result.tools.length}个工具，未执行场景写操作。`);
})().catch(error=>{console.error(error);process.exitCode=1;});
