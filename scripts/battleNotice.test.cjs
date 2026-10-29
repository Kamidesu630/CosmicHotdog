'use strict';
/** 测试断言工具 */
const assert = require('node:assert/strict');
/** 原生测试执行器 */
const { test } = require('node:test');
/** 加载正式界面方法，避免在测试中重写排队规则 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 创建独立界面及动画、音效记录 */
function setup() {
    /** 实际播放的提示顺序及警告音效次数 */
    const calls = { played: [], sounds: 0 };
    /** 只替换引擎外部音效依赖 */
    const app = { audioMgr: { playWaringClip: () => calls.sounds++ } };
    /** 正式提示队列及动画结束方法 */
    const Notice = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', [
        'showEnemyWaveWarning', 'showEventNotice', 'playNextBattleNotice',
        'onEnemyWaveWarningFinished', 'onEventNoticeFinished',
    ], { app }, true);
    /** 本次测试的界面实例 */
    const notice = Object.assign(new Notice(), {
        _battleNoticeQueue: [], _enemyWaveWarningNode: { active: false },
        _eventNoticeNode: { active: false }, _enemyWaveWarningLabel: { string: '' },
        _eventNoticeLabel: { string: '' },
    });
    notice._enemyWaveWarningAnimation = { stop() {}, play() {
        assert.equal(notice._eventNoticeNode.active, false);
        calls.played.push(notice._enemyWaveWarningLabel.string);
    } };
    notice._eventNoticeAnimation = { stop() {}, play() {
        assert.equal(notice._enemyWaveWarningNode.active, false);
        calls.played.push(notice._eventNoticeLabel.string);
    } };
    return { notice, calls };
}

test('警告播放期间支线提示等待，结束隐藏后无音效弹出', () => {
    /** 独立界面及其播放记录 */
    const { notice, calls } = setup();
    notice.showEnemyWaveWarning(false);
    notice.showEventNotice('支线提示');
    assert.deepEqual(calls.played, ['敌 群 来 袭！']);
    notice.onEnemyWaveWarningFinished();
    assert.deepEqual(calls.played, ['敌 群 来 袭！', '支线提示']);
    assert.equal(calls.sounds, 1);
    notice.onEventNoticeFinished();
    assert.equal(notice._enemyWaveWarningNode.active, false);
    assert.equal(notice._eventNoticeNode.active, false);
    assert.equal(notice._battleNoticeQueue.length, 0);
});

test('支线提示期间警告等待，实际播放时才发声且保留自定义文本', () => {
    /** 独立界面及其播放记录 */
    const { notice, calls } = setup();
    notice.showEventNotice('支线提示');
    notice.showEnemyWaveWarning(true, '你惊动了高危目标');
    assert.equal(calls.sounds, 0);
    assert.deepEqual(calls.played, ['支线提示']);
    notice.onEventNoticeFinished();
    assert.deepEqual(calls.played, ['支线提示', '你惊动了高危目标']);
    assert.equal(calls.sounds, 1);
});

test('连续交错提示按顺序完整播放，同类提示不打断当前动画', () => {
    /** 独立界面及其播放记录 */
    const { notice, calls } = setup();
    notice.showEventNotice('存在破损方尖碑');
    notice.showEventNotice('强 敌 出 现');
    notice.showEnemyWaveWarning(true);
    notice.showEnemyWaveWarning(false);
    notice.showEventNotice('存在破损方尖碑');
    assert.deepEqual(calls.played, ['存在破损方尖碑']);
    notice.onEventNoticeFinished();
    notice.onEventNoticeFinished();
    notice.onEnemyWaveWarningFinished();
    notice.onEnemyWaveWarningFinished();
    notice.onEventNoticeFinished();
    assert.deepEqual(calls.played, ['存在破损方尖碑', '强 敌 出 现', '首 领 来 袭！', '敌 群 来 袭！', '存在破损方尖碑']);
    assert.equal(calls.sounds, 2);
    assert.equal(notice._battleNoticeQueue.length, 0);
    assert.equal(notice._enemyWaveWarningNode.active || notice._eventNoticeNode.active, false);
});
