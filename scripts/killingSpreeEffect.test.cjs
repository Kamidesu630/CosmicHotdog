/** 自动化测试入口 */
const { test } = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 读取实际英雄预制体，避免测试假定错误层级 */
const fs = require('node:fs');
/** 按测试文件定位项目资源 */
const path = require('node:path');
/** 提取正式技能方法，隔离引擎依赖 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 构建可观察挂点、粒子播放和回收的技能环境 */
function createSkill() {
    /** 粒子播放、停止和对象池回收记录 */
    const events = [];
    /** 按战斗时间完成的等待任务 */
    const waits = [];
    /** 实际英雄预制体序列化数据 */
    const prefab = JSON.parse(fs.readFileSync(path.resolve(__dirname,
        '../assets/res/battle/entity/player/hero_1/prefab/hero.prefab'), 'utf8'));
    /** 从真实预制体还原节点名称与子节点关系 */
    function buildNode(index) {
        /** 当前序列化节点 */
        const data = prefab[index];
        /** 当前节点的固定子节点 */
        const children = data._children.map(child => buildNode(child.__id__));
        return { name: data._name, getChildByName: name => children.find(child => child.name === name) || null };
    }
    /** 内层英雄及注册时缓存的身体挂点 */
    const hero = buildNode(prefab[0].data.__id__);
    /** 英雄身体挂点 */
    const body = hero.getChildByName('anchors').getChildByName('body');
    /** 模拟粒子组件类型 */
    class ParticleSystem2D {}
    /** 实际出池的循环粒子 */
    const particle = {
        resetSystem: () => events.push('播放'),
        stopSystem: () => events.push('停止'),
    };
    /** 每次复用的特效节点 */
    const effectNode = {
        active: false, angle: 1, setPosition() {}, setScale() {},
        getChildByName(name) {
            assert.equal(name, 'particle');
            return { getComponent(type) { assert.equal(type, ParticleSystem2D); return particle; } };
        },
    };
    /** 施法来源为外层 player，其下才是完整英雄预制体 */
    const source = { skillId: 103, casterNode: {
        getChildByName: name => name === 'hero' ? hero : null,
    } };
    /** 技能需要的对象池和增益入口 */
    const app = {
        objectPoolManager: {
            spawnImmediately(key, parent) {
                assert.equal(key, 'killingSpreeCastEffect');
                assert.equal(parent, body);
                return effectNode;
            },
            recycle(key, node) {
                assert.equal(key, 'killingSpreeCastEffect');
                assert.equal(node, effectNode);
                events.push('回收');
            },
        },
        audioMgr: { playHero1Skill3Clip() {} },
        combatData: {
            unitRegistrySystem: { getUnitByNode(node) {
                assert.equal(node, source.casterNode);
                return { body, stats: { buildTimedEffectDuration: duration => duration * 2 } };
            } },
            battleEffectSystem: { applyEffectList: effects => events.push({ duration: effects[0].duration }) },
        },
    };
    /** 正式技能方法 */
    const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/killingSpree.ts', [
        'triggerBuff', 'buildBuffEffectList', 'playCastEffectForDuration', 'resetBuffStateAfterDuration',
        'recycleCastEffectRuntime', 'recycleAllActiveCastEffects', 'onSkillSourceUnregistered', 'onKillEnemy',
    ], { app, ParticleSystem2D, KILLING_SPREE_CAST_EFFECT_POOL_KEY: 'killingSpreeCastEffect' }, true);
    /** 当前测试技能 */
    const skill = new Skill();
    Object.assign(skill, {
        _activeEffectRuntimeList: [], _skillSourceVersion: 1,
        configBuffDuration: 3, configCooldownCountdownSpeedPercent: 50,
        waitForSeconds: duration => new Promise(resolve => waits.push({ duration, resolve })),
        resetPassiveSkillProgress: () => events.push('重置进度'),
    });
    return { skill, source, events, waits };
}

test('杀戮增益触发时在身体挂点播放粒子，实际增益结束后停止并回收', async () => {
    /** 当前测试环境 */
    const state = createSkill();
    assert.equal(state.source.casterNode.getChildByName('anchors'), null);
    assert.equal(state.source.casterNode.getChildByName('hero').getChildByName('anchors').getChildByName('body').name, 'body');
    state.skill.triggerBuff(state.source);
    assert.deepEqual(state.events, [{ duration: 6 }, '播放']);
    assert.deepEqual(state.waits.map(wait => wait.duration), [6, 6]);
    state.waits.forEach(wait => wait.resolve(true));
    await Promise.resolve();
    assert.deepEqual(state.events, [{ duration: 6 }, '播放', '停止', '回收', '重置进度']);
    assert.equal(state.skill._activeEffectRuntimeList.length, 0);
});

test('卸载技能立即回收粒子，取消等待后不重复回收；再次触发重新播放', async () => {
    /** 当前测试环境 */
    const state = createSkill();
    /** 尚未结束的粒子表现 */
    const playing = state.skill.playCastEffectForDuration(state.source, 3);
    state.skill.onSkillSourceUnregistered(state.source);
    state.waits[0].resolve(false);
    await playing;
    assert.deepEqual(state.events, ['播放', '重置进度', '停止', '回收']);
    /** 再次从池中复用同一节点的表现 */
    const replaying = state.skill.playCastEffectForDuration(state.source, 3);
    assert.equal(state.events.at(-1), '播放');
    state.waits[1].resolve(true);
    await replaying;
    assert.deepEqual(state.events.slice(-3), ['播放', '停止', '回收']);
});

test('对象池准备期间卸载技能，资源完成后不再触发旧增益或残留粒子', async () => {
    /** 当前测试环境 */
    const state = createSkill();
    /** 资源准备完成入口 */
    let completeLoading;
    state.skill.ensureCastEffectPoolRegistered = () => new Promise(resolve => { completeLoading = resolve; });
    state.skill.accumulatePassiveSkillProgress = () => true;
    /** 等待资源的击杀触发任务 */
    const triggering = state.skill.onKillEnemy(state.source, 1);
    state.skill.onSkillSourceUnregistered(state.source);
    completeLoading();
    await triggering;
    assert.deepEqual(state.events, ['重置进度']);
    assert.equal(state.waits.length, 0);
});
