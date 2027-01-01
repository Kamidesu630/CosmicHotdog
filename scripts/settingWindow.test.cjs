'use strict';
/** 测试工具与正式脚本方法提取器 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 仅模拟界面管理和存档接口，不读写玩家存档 */
function createSettings() {
    /** 按执行顺序记录战斗状态与存档操作 */
    const events = [];
    /** 记录通用确认弹窗的回调 */
    const uiMgr = {
        async showUniqueWindow(type, data) {
            this.dialog = data;
            return { closeImmediately: () => events.push('移除确认框') };
        },
        showTopWindow(type, message) { events.push(message); },
    };
    /** 战斗暂停、存档及退出通知 */
    const app = {
        uiMgr, sdkMgr: { trackLevelExit() {} }, commonModel: { battleElapsedSecond: 0 },
        combatData: { battlePauseSystem: {
            pause: reason => events.push('暂停' + reason),
            resume: reason => events.push('释放' + reason),
        } },
        battleSaveSystem: {
            saveCurrentBattle: () => events.push('保存'),
            clearSave: () => events.push('清档'),
        },
        notification: { emit: type => events.push(type) },
    };
    /** 取用设置窗口的实际确认回调与退出分支 */
    const Setting = extractClass('assets/script/game/window/settingWindow.ts',
        ['confirmExit', 'closeWindow', 'onClickHome', 'saveAndExit'], {
            app, CitySettlement: { active: true }, TipsPopUpConfirmType: { NORMAL: 0 }, BattleMode: { NORMAL: 1 },
            AppEventType: { GAME_INIT_GAME: '返回大厅', GAME_CONFIRM_FAILURE_EVENT: '无尽结算' },
            BattlePauseReason: { FLOW: '切场景', SETTING: '设置' },
            console: { warn: () => events.push('记录异常') },
        }, true);
    /** 模拟设置窗口生命周期 */
    const setting = Object.assign(new Setting(), {
        isValid: true, isClosing: false, _resumeGameOnClose: true,
        notifyWindowClosed() {}, closeSelf() { this.isClosing = true; },
        reportCloudSaveAfterSettlement() { events.push('上报'); },
    });
    return { setting, uiMgr, app, events };
}

test('取消两种退出均保持暂停，只有关闭设置才解除暂停', async () => {
    /** 当前设置窗口及其弹窗 */
    const { setting, uiMgr, events } = createSettings();
    await setting.confirmExit(false);
    uiMgr.dialog.onCancel();
    await setting.confirmExit(true);
    uiMgr.dialog.onCancel();
    assert.deepEqual(events, []);
    setting.closeWindow();
    assert.deepEqual(events, ['释放设置']);
});

test('确认保存或放弃仅执行对应操作，切场景先接管暂停', async () => {
    for (const save of [true, false]) {
        /** 各自独立的退出请求 */
        const { setting, uiMgr, events } = createSettings();
        await setting.confirmExit(save);
        assert.deepEqual(events, []);
        uiMgr.dialog.onConfirm();
        uiMgr.dialog.onConfirm();
        assert.deepEqual(events, [...(save ? ['保存'] : ['清档', '上报']), '暂停切场景', '释放设置', '返回大厅']);
    }
});

test('确认框加载期间关闭设置，迟到的确认不能清档', async () => {
    /** 异步创建弹窗前开始关闭窗口 */
    const { setting, uiMgr, events } = createSettings();
    /** 加载中的确认框 */
    const pending = setting.confirmExit(false);
    setting.closeWindow();
    await pending;
    uiMgr.dialog.onConfirm();
    assert.deepEqual(events, ['释放设置', '移除确认框']);
});

test('本地存档写入异常时保留设置窗口与暂停状态', async () => {
    /** 模拟磁盘写入失败 */
    const { setting, uiMgr, app, events } = createSettings();
    app.battleSaveSystem.saveCurrentBattle = () => { throw new Error('写入失败'); };
    await setting.confirmExit(true);
    uiMgr.dialog.onConfirm();
    assert.deepEqual(events, ['记录异常', '保存失败，请重试']);
    assert.equal(setting.isClosing, false);
});
