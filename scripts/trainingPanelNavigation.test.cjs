/** 训练页布局与触点使用正式训练数据，测试不写入账号。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');
/** 训练面板与实际目录。 */
const { TrainingPanel, routes } = loadSource('assets/script/game/window/trainingPanel.ts');
const { TrainingCatalog } = loadSource('assets/script/model/trainingModel.ts');

test('训练各路线无旧返回图、热区或首关提示，进度居中并保留四线选择', () => {
    /** 用未购买账号验证新局布局。 */
    const panel = new TrainingPanel({ catalog: new TrainingCatalog(readConfig('talentData')), read: () => ({ gold: 1000 }) });
    for (const height of [1334, 1624, 1667]) {
        for (const route of routes) {
            panel.route = route;
            panel.locate();
            panel.draw(height);
            assert.ok(!panel.layers.some(layer => /back|首关|继续局/.test(layer.id)));
            assert.ok(!panel.hits.some(hit => hit.id === 'back' ||
                (hit.x < 118 && hit.x + hit.w > 22 && hit.y < 209 && hit.y + hit.h > 133)));
            assert.equal(panel.hits.filter(hit => hit.id.startsWith('route')).length, 4);
            assert.ok(panel.layers.some(layer => layer.id === '总训练  0 / 100' && layer.x === 375 && layer.align === 'center'));
        }
    }
    panel.frozen = true;
    panel.draw(1334);
    assert.ok(panel.layers.some(layer => layer.id === '总进度待核对'));
});
