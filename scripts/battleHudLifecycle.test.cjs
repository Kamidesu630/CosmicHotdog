'use strict';
/** 测试入口与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 正式脚本读取、路径解析和转译工具 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

/** 使用正式构造、事件回调和销毁方法，仅替换引擎与外部服务 */
function createLifecycle() {
    /** 全局模式事件的监听记录 */
    const listeners = [];
    /** 模式事件编号 */
    const AppEventType = { MSG_UPDATE_CAST_MODE: 'cast-mode' };
    /** 测试用事件中心，保持目标对象与回调身份匹配 */
    const notification = {
        on(type, callback, target) { listeners.push({ type, callback, target }); },
        off(type, callback, target) {
            for (let index = listeners.length - 1; index >= 0; index--) {
                if (listeners[index].type === type && listeners[index].callback === callback && listeners[index].target === target) listeners.splice(index, 1);
            }
        },
        targetOff(target) {
            for (let index = listeners.length - 1; index >= 0; index--) {
                if (listeners[index].target === target) listeners.splice(index, 1);
            }
        },
        emit(type) {
            for (const listener of listeners.slice()) if (listener.type === type) listener.callback.call(listener.target);
        },
    };
    /** 局间技能系统已释放，重现截图中的初始化窗口期 */
    const app = { notification, combatData: { heroData: { node: {} }, battleSkillSystem: null }, userModel: { isCastModeAuto: true } };
    /** 基类保留真实项目的目标监听清理语义 */
    class BaseWindow {
        constructor() { this.views = {}; }
        onDestroy() { notification.targetOff(this); }
    }
    /** 引擎相关瞄准输入不参与本次全局事件回归 */
    class BattleSkillAimController { destroy() {} }
    /** 从正式模块执行完整类，避免遗漏构造时注册的监听 */
    function load(relative) {
        /** 模块源码和编译输出 */
        const source = fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');
        const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true } }).outputText;
        /** 模块导出对象 */
        const module = { exports: {} };
        new Function('require', 'exports', 'module', compiled)(name => {
            if (name === 'cc') return { _decorator: { ccclass: () => value => value } };
            if (name.endsWith('/app')) return { default: app };
            if (name.endsWith('/appEventType')) return { AppEventType };
            if (name.endsWith('/baseWindow')) return { BaseWindow };
            if (name === './battleSkillAimController') return { BattleSkillAimController };
            return {};
        }, module.exports, module);
        return module.exports;
    }
    /** 正式战斗界面与技能面板类 */
    const { BattleCommon } = load('assets/script/game/battle/ui/battleCommon/battleCommon.ts');
    const { SkillPanel } = load('assets/script/game/battle/ui/battleCommon/skillPanel.ts');
    return { app, listeners, AppEventType, BattleCommon, SkillPanel };
}

test('离开上一局后注销技能事件，新局自动模式开启时不访问已释放系统', () => {
    /** 上一局已建立技能槽的界面环境 */
    const env = createLifecycle();
    const hud = new env.BattleCommon();
    const panel = new env.SkillPanel({}, {});
    panel._skillSlotRuntimeList.push({ skillButton: { skillId: 102 } });
    hud._skillPanel = panel;
    assert.equal(env.listeners.length, 1);
    hud.onDestroy();
    assert.doesNotThrow(() => env.app.notification.emit(env.AppEventType.MSG_UPDATE_CAST_MODE));
    assert.equal(env.listeners.length, 0);
    assert.equal(panel._skillAimController, null);
});

test('技能面板尚未初始化时销毁界面，后续模式通知不会访问已销毁的按钮', () => {
    /** 尚未创建技能面板的界面 */
    const env = createLifecycle();
    const hud = new env.BattleCommon();
    env.app.notification.on(env.AppEventType.MSG_UPDATE_CAST_MODE, hud.refreshAutoAttackIcon, hud);
    hud.onDestroy();
    assert.equal(env.listeners.length, 0);
    assert.doesNotThrow(() => env.app.notification.emit(env.AppEventType.MSG_UPDATE_CAST_MODE));
});

test('主动和被动技能预制体在界面销毁后返回，不再写入技能栏', async () => {
    /** 自动控制按钮已内置图标，技能栏仍有两份异步资源 */
    const env = createLifecycle();
    const hud = new env.BattleCommon();
    env.app.combatData.heroData.stats = { heroData: { useSkillList: [] } };
    /** 销毁后触碰技能根节点即失败 */
    const panel = new env.SkillPanel({ destroyAllChildren() { assert.fail('销毁后不得重建技能栏'); } }, {});
    hud._skillPanel = panel;
    /** 暂停预制体加载，在销毁后模拟返回 */
    const completions = [];
    env.app.loadResMgr = { loadAsset: () => new Promise(resolve => completions.push(resolve)) };
    const task = panel.initSkillSlot();
    const version = panel._skillSlotIconLoadVersion;
    assert.equal(completions.length, 2);
    assert.equal(panel.isSkillSlotLoadValid(version), true);
    hud.onDestroy();
    assert.equal(panel.isSkillSlotLoadValid(version), false);
    for (const complete of completions) complete({});
    await task;
    assert.equal(env.listeners.length, 0);
});

test('战斗和设置预制体的子节点只挂在唯一父节点下，退出时不会重复销毁', () => {
    /** 战斗界面、动态实例和设置窗口 */
    const files = [
        'battle/battleCommon/prefab/window/battleCommonWindow',
        'battle/battleCommon/prefab/common/btnActiveSkill',
        'battle/battleCommon/prefab/common/btnPassiveSkill',
        'battle/battleCommon/prefab/common/statusIcon',
        'battle/battleCommon/prefab/common/weaponIcon',
        'lobby/ui/settingWindow/prefab/window/settingWindow',
    ];
    for (const file of files) {
        /** Creator 序列化对象及已挂载的节点编号 */
        const objects = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res', file + '.prefab'), 'utf8'));
        const mounted = new Set();
        objects.forEach((node, index) => {
            if (node.__type__ !== 'cc.Node' || !node._children) return;
            for (const child of node._children) {
                /** 嵌套预制体的父子关系由 Creator 展开 */
                const current = objects[child.__id__];
                assert.ok(!mounted.has(child.__id__), file + ' 重复挂载 ' + current._name);
                mounted.add(child.__id__);
                if (current._parent) assert.equal(current._parent.__id__, index, file + ' 父节点不一致 ' + current._name);
            }
        });
    }
});
