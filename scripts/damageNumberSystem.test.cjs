'use strict';
/** 回归测试断言 */
const assert = require('node:assert/strict');
/** 自动化测试入口 */
const { test } = require('node:test');
/** 源码读取 */
const fs = require('node:fs');
/** 路径解析 */
const path = require('node:path');
/** 项目锁定的编译器 */
const ts = require('typescript');

/** 加载真实飘字系统，以延迟对象池模拟跨帧创建 */
function createSystem() {
    /** 尚未完成的对象池创建任务 */
    const pendingSpawns = [];
    /** 已创建的飘字节点 */
    const nodes = [];
    /** 测试应用入口 */
    const app = {
        combatData: { worldRoot: { uiRoot: {} } },
        objectPoolManager: {
            spawnAndInit(poolKey, initData, parent, position) {
                return new Promise(resolve => pendingSpawns.push(() => {
                    /** 创建完成的飘字节点及显示状态 */
                    const node = {
                        poolKey, initData, position, recycled: false,
                        setWorldPosition(value) { this.position = value; },
                    };
                    node.script = {
                        setRecycleHandler(handler) { this.handler = handler; },
                        refresh(data) { node.initData = data; },
                        recycleImmediately() {
                            node.recycled = true;
                            this.handler(node);
                        },
                    };
                    nodes.push(node);
                    resolve(node);
                }));
            },
            getCachedScript(node) { return node.script; },
        },
    };
    /** 正式脚本转译结果 */
    const compiled = ts.transpileModule(fs.readFileSync(path.resolve(__dirname,
        '../assets/script/game/battle/systems/damageNumberSystem.ts'), 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            experimentalDecorators: true,
        },
    }).outputText;
    /** 当前测试模块 */
    const container = { exports: {} };
    new Function('require', 'exports', 'module', compiled)(name => {
        switch (name) {
            case 'cc': return { _decorator: { ccclass: () => target => target } };
            case '../../../app': return { default: app };
            case '../../../appEventType': return { AppEventType: {} };
            case '../../../framework/base/baseWindow': return { BaseWindow: class {} };
            case './battleFrameScheduler': return { BattleFrameTaskCategory: {} };
            default: throw new Error(`飘字测试出现未声明依赖: ${name}`);
        }
    }, container.exports, container);
    return { system: new container.exports.DamageNumberSystem(), pendingSpawns, nodes };
}

/** 普通与暴击分别验证各自独立的容量限制 */
for (const poolKey of ['critNormal', 'critRed']) {
    test(`${poolKey} 全部名额正在创建时保留请求，完成后复用且不突破上限`, async () => {
        /** 当前测试系统与对象池 */
        const { system, pendingSpawns, nodes } = createSystem();
        /** 当前请求序号 */
        for (let i = 0; i < 40; i++) {
            system.enqueue({ text: String(i), poolKey }, { x: i });
        }
        /** 当前模拟帧序号 */
        for (let i = 0; i < 5; i++) system.processFrameTask();
        assert.equal(pendingSpawns.length, 30);
        assert.equal(system._pendingRequestList.length - system._pendingRequestCursor, 10);
        /** 当前待完成的创建任务 */
        for (const complete of pendingSpawns) complete();
        await new Promise(resolve => setImmediate(resolve));
        system.processFrameTask();
        assert.equal(pendingSpawns.length, 30);
        assert.equal(system._pendingRequestList.length, 0);
        assert.equal(system._getActiveDamageNumberList(poolKey).length, 30);
        assert.deepEqual(nodes.slice(0, 10).map(node => node.initData.text),
            Array.from({ length: 10 }, (_, index) => String(index + 30)));
        assert.deepEqual(nodes.slice(0, 10).map(node => node.position.x),
            Array.from({ length: 10 }, (_, index) => index + 30));
        // 回收后允许重新创建，仍使用同一套容量统计。
        nodes[0].script.recycleImmediately();
        system.enqueue({ text: '40', poolKey }, { x: 40 });
        system.processFrameTask();
        assert.equal(pendingSpawns.length, 31);
        pendingSpawns[30]();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(system._getActiveDamageNumberList(poolKey).length, 30);
    });
}

test('暂停前的异步创建完成后回收，暂停后的请求可继续创建', async () => {
    /** 当前测试系统与对象池 */
    const { system, pendingSpawns, nodes } = createSystem();
    /** 当前请求序号 */
    for (let i = 0; i < 40; i++) {
        system.enqueue({ text: String(i), poolKey: 'critNormal' }, { x: i });
    }
    /** 当前模拟帧序号 */
    for (let i = 0; i < 4; i++) system.processFrameTask();
    system._onGamePause();
    system.enqueue({ text: '恢复后', poolKey: 'critNormal' }, { x: 100 });
    system.processFrameTask();
    assert.equal(pendingSpawns.length, 30);
    /** 当前待完成的创建任务 */
    for (const complete of pendingSpawns) complete();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(nodes.every(node => node.recycled), true);
    assert.equal(system._pendingNormalSpawnCount, 0);
    system.processFrameTask();
    assert.equal(pendingSpawns.length, 31);
    pendingSpawns[30]();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(system._activeNormalDamageNumberList.length, 1);
    assert.equal(nodes[30].initData.text, '恢复后');
});
