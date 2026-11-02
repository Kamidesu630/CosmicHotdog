/** 测试入口、断言、转译器与正式源码读取 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

/** 隔离引擎绘制，实际运行正式教程状态机和暂停管理器 */
function createTutorial() {
    /** 简化坐标容器 */
    class Vec3 {
        constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
        set(value, y, z) { Object.assign(this, typeof value === 'number' ? { x: value, y, z } : value); return this; }
        clone() { return new Vec3(this.x, this.y, this.z); }
        add(value) { this.x += value.x; this.y += value.y; return this; }
        multiplyScalar(value) { this.x *= value; this.y *= value; this.z *= value; return this; }
    }
    /** 固定界面层级替身 */
    class Node {
        static EventType = { TOUCH_START: 'start', TOUCH_MOVE: 'move', TOUCH_END: 'end', TOUCH_CANCEL: 'cancel', NODE_DESTROYED: 'destroyed' };
        constructor(name) { this.name = name; this.active = true; this.worldPosition = new Vec3(); this.children = new Map(); }
        getChildByName(name) { if (!this.children.has(name)) this.children.set(name, new Node(name)); return this.children.get(name); }
        getComponent() { return this; }
        setPosition(value) { this.position = value.clone(); }
        getWorldPosition(value) { value.set(this.worldPosition); }
        setContentSize(width, height) { Object.assign(this, { width, height }); }
        convertToNodeSpaceAR(value, result) { result.set(value); }
        play() { this.playing = true; }
        stop() { this.playing = false; }
        isChildOf(parent) { return this.parent === parent; }
        off() {}
    }
    /** 界面基类只提供容器 */
    class BaseWindow {
        constructor() { this.views = {}; this.isValid = true; this.scheduled = new Map(); }
        schedule(callback, interval) { this.scheduled.set(callback, interval); }
        scheduleOnce(callback, delay) { this.scheduled.set(callback, delay); }
        unschedule(callback) { this.scheduled.delete(callback); }
        onDestroy() {}
    }
    /** 事件记录和跨帧召唤入口 */
    const emitted = [];
    let summonCallback;
    let enemyIndex = 0;
    let groupGate = Promise.resolve();
    /** 已生成但由测试决定何时自然落地的经验掉落 */
    const experienceDrops = [];
    /** 主线目标随教程阶段变化的记录 */
    const questStages = [];
    /** 全部拾取动画完成后的结算回调 */
    let experiencePicked;
    /** 实际教程依赖的战斗上下文 */
    const app = {
        commonModel: { gameStatus: true },
        combatData: { mapId: 0, heroData: { node: new Node('hero') }, battleSkillSystem: { refreshNoviceCooldowns() {} },
            commonBattleHUD: { refreshNoviceSkillCooldown() {},
                startNoviceWolfQuest() { questStages.push('wolves'); },
                completeNoviceMainQuest() { questStages.push('completed'); },
                cancelSkillAimSessionByExternalPause() { app.combatData.battlePauseSystem.resume('skillAim'); } },
            worldRoot: { entityRoot: {} },
            dropRegistrySystem: { pickupAllDropsByHero: callback => { experiencePicked = callback; } },
            enemySpawnSystems: {
                findNovicePosition: () => new Vec3(0, 200, 0),
                async spawnNoviceEnemy(position, enableAi = false) { await groupGate; const node = new Node('enemy' + enemyIndex++); node.worldPosition.set(position); node.aiEnabled = enableAi; return node; },
            },
        },
        notification: { emit: (...args) => emitted.push(args) },
        itemRuntimeData: { getItemRuntime: itemId => ({ itemId }) },
        objectPoolManager: { async spawnAndInit(key, data) { experienceDrops.push(data); } },
    };
    /** 真实暂停集合，检查不同暂停来源之间的衔接 */
    const Pause = extractClass('assets/script/game/battle/systems/battlePauseSystem.ts', ['pause', 'resume', 'isPaused', 'hasReason', 'hasOnlyReason', '_emitPauseState'], { app, AppEventType: { GAME_START: 'resume', GAME_PAUSE: 'pause' } });
    app.combatData.battlePauseSystem = Object.assign(new Pause(), { _pauseReasonSet: new Set() });
    /** 正式教程模块，只替换引擎及资源入口 */
    const output = { exports: {} };
    const compiled = ts.transpileModule(fs.readFileSync('assets/script/game/battle/ui/battleCommon/noviceTutorial.ts', 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
    }).outputText;
    new Function('require', 'exports', compiled)(name => {
        if (name === 'cc') return { Vec3, Node, Animation: { EventType: { FINISHED: 'finished' } }, Tween: { stopAllByTarget() {} }, _decorator: { ccclass: () => Type => Type },
            tween: target => ({ to() { return this; }, start() { target.width = 150; target.height = 150; } }) };
        if (name.endsWith('/app')) return { default: app };
        if (name.endsWith('/baseWindow')) return { BaseWindow };
        if (name.endsWith('/appEventType')) return { AppEventType: { GAME_VICTORY_EVENT: 'victory' } };
        if (name.endsWith('/battlePauseSystem')) return { BattlePauseReason: { NOVICE: 'novice' } };
        if (name.endsWith('/summonEffect')) return { SummonEffect: { async play(position, callback) { summonCallback = callback; } } };
        if (name.endsWith('/dropItem')) return { getDropItemPoolKey: () => 'dropExp' };
        throw Error('未声明的测试依赖：' + name);
    }, output.exports);
    /** 正式教程实例与绘制组件替身 */
    const tutorial = new output.exports.NoviceTutorial();
    tutorial.node = new Node('tutorial');
    tutorial._hud = new Node('hud');
    tutorial._tap = new Node('tap');
    tutorial._maskTransform = new Node('maskTransform');
    tutorial._text = { node: new Node('txt') };
    tutorial._tipsAnimation = new Node('tipsAnimation');
    tutorial._camera = { convertToUINode: (value, target, result) => result.set(value) };
    for (const key of Object.keys(tutorial.views)) tutorial.views[key] = new Node(key);
    tutorial.spawnTutorialDrop = async () => { emitted.push(['drop', 20011]); };
    return { tutorial, app, emitted, Node, experienceDrops, questStages, finishExperiencePickup: () => experiencePicked(),
        summon: () => summonCallback(), setGroupGate: promise => { groupGate = promise; } };
}

test('首次有效拖动后三秒才召唤，战斗暂停时计时停止，确认后恢复', async () => {
    /** 真实状态机与输入步骤 */
    const state = createTutorial();
    const { tutorial, app } = state;
    tutorial.onJoystickTouch();
    tutorial.update(30);
    assert.equal(app.commonModel.gameStatus, true);
    tutorial.onJoystickDragged();
    tutorial.update(2);
    app.combatData.battlePauseSystem.pause('setting');
    tutorial.update(30);
    app.combatData.battlePauseSystem.resume('setting');
    tutorial.update(1);
    assert.equal(app.commonModel.gameStatus, false);
    assert.equal(tutorial._enemies.size, 0);
    await state.summon();
    assert.equal(tutorial._enemies.size, 1);
    assert.equal([...tutorial._enemies][0].aiEnabled, false);
    assert.equal(tutorial._tap.active, true);
    tutorial.onAttackTipConfirmed();
    assert.equal(app.commonModel.gameStatus, true);
    assert.equal(tutorial.allowsMovement, true);
});

test('摇杆教学的全屏HUD放行按下、拖动、松手和取消，按钮及后续暂停阶段仍拦截', async () => {
    /** 真实教程状态机及模拟命中的事件 */
    const { tutorial, Node } = createTutorial();
    for (const type of ['start', 'move', 'end', 'cancel']) {
        /** 初始教学动画显示期间命中全屏HUD */
        const event = { type, target: tutorial._hud, propagationStopped: false, preventSwallow: false };
        tutorial.filterHudTouch(event);
        assert.equal(event.preventSwallow, true);
        assert.equal(event.propagationStopped, false);
    }
    tutorial.onJoystickTouch();
    /** 隐藏教学动画后的连续拖动也必须交给真实摇杆 */
    const drag = { target: tutorial._hud, propagationStopped: false, preventSwallow: false };
    tutorial.filterHudTouch(drag);
    assert.equal(drag.preventSwallow, true);
    /** 放行空白区域不能放行不属于当前步骤的按钮 */
    const button = { target: new Node('backpack'), propagationStopped: false, preventSwallow: false };
    tutorial.filterHudTouch(button);
    assert.equal(button.preventSwallow, false);
    assert.equal(button.propagationStopped, true);
    tutorial.onJoystickDragged();
    tutorial.update(3);
    /** 三秒后进入召唤暂停，空白区域恢复拦截 */
    const paused = { target: tutorial._hud, propagationStopped: false, preventSwallow: false };
    tutorial.filterHudTouch(paused);
    assert.equal(paused.preventSwallow, false);
    assert.equal(paused.propagationStopped, true);
});

test('背包快速关闭等待敌群，瞄准和教程暂停连续衔接，释放后清场才胜利', async () => {
    /** 正式教程与可控制的敌群生成任务 */
    const state = createTutorial();
    const { tutorial, app, emitted, Node } = state;
    tutorial.onJoystickTouch();
    tutorial.onJoystickDragged();
    tutorial.update(3);
    await state.summon();
    tutorial.onAttackTipConfirmed();
    tutorial.onEnemyDead([...tutorial._enemies][0]);
    assert.equal(emitted.filter(event => event[0] === 'drop').length, 1);
    tutorial.onTutorialItemPicked();
    assert.equal(app.commonModel.gameStatus, false);
    assert.equal(tutorial.views.arrow.active, true);
    assert.equal(tutorial.views.arrow.playing, true);
    assert.deepEqual(tutorial.views.arrow.position, tutorial.views.mask.position);
    /** 敌群取池延迟到背包已经关闭之后 */
    let finishGroup;
    state.setGroupGate(new Promise(resolve => { finishGroup = resolve; }));
    app.combatData.battlePauseSystem.pause('backpack');
    tutorial.onBackpackOpened();
    /** 技能按钮及其固定父容器 */
    const button = new Node('skill102');
    button.worldPosition.set(250, -400, 0);
    button.parent = tutorial._hud.getChildByName('skill');
    const closed = tutorial.onBackpackClosed(button);
    app.combatData.battlePauseSystem.resume('backpack');
    assert.equal(app.commonModel.gameStatus, false);
    assert.equal(tutorial.allowsSkill(102), false);
    finishGroup();
    await closed;
    assert.equal(tutorial._enemies.size, 12);
    assert.equal([...tutorial._enemies].every(enemy => enemy.aiEnabled), true);
    assert.equal(tutorial.views.mask.active, true);
    assert.equal(tutorial._maskTransform.width, 200);
    assert.equal(tutorial._maskTransform.height, 200);
    assert.deepEqual({ ...tutorial.views.mask.position }, { x: 0, y: 200, z: 0 });
    assert.deepEqual(tutorial.views.arrow.position, button.worldPosition);
    assert.equal(tutorial.views.arrow.active, true);
    assert.equal(tutorial.views.arrow.playing, true);
    assert.equal(tutorial.allowsSkill(102), true);
    assert.equal(tutorial.allowsSkill(104), false);
    assert.equal(tutorial.allowsSkill(103), false);
    app.combatData.battlePauseSystem.pause('skillAim');
    tutorial.onSkillAimStarted();
    assert.equal(tutorial.views.mask.active, false);
    assert.equal(tutorial.views.arrow.active, false);
    assert.equal(tutorial.views.arrow.playing, false);
    /** 同一触点从技能按钮按下后，抬起仍然命中原按钮，必须继续放行 */
    const releaseEvent = { target: button, propagationStopped: false };
    tutorial.filterHudTouch(releaseEvent);
    assert.equal(releaseEvent.propagationStopped, false);
    assert.equal(app.commonModel.gameStatus, false);
    assert.equal(app.combatData.battlePauseSystem.hasReason('novice'), false);
    tutorial.onSkillReleased();
    assert.deepEqual(state.questStages, ['wolves']);
    assert.equal(tutorial.scheduled.get(tutorial.finishTutorial), 20);
    /** 后续点击瞄准模式也必须允许全屏拖动层接收事件 */
    const screenEvent = { target: tutorial._hud.getChildByName('touch'), propagationStopped: false };
    tutorial.filterHudTouch(screenEvent);
    assert.equal(screenEvent.propagationStopped, false);
    app.combatData.battlePauseSystem.resume('skillAim');
    assert.equal(app.commonModel.gameStatus, true);
    tutorial.onEnemyDead(new Node('unrelated'));
    assert.equal(tutorial._enemies.size, 12);
    for (const enemy of [...tutorial._enemies]) tutorial.onEnemyDead(enemy);
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 0);
    assert.equal(state.experienceDrops.length, 12);
    for (const data of state.experienceDrops.slice(0, -1)) data.onSpawnFinished();
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 0);
    state.experienceDrops.at(-1).onSpawnFinished();
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 0);
    state.finishExperiencePickup();
    assert.deepEqual(state.questStages, ['wolves', 'completed']);
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 1);
    assert.equal(tutorial.scheduled.has(tutorial.finishTutorial), false);
    tutorial.finishTutorial();
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 1);
    tutorial.onEnemyDead(new Node('duplicate'));
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 1);
});

test('教程结算携带背包并先展示胜利过场，常规关卡体力不再优惠', () => {
    /** 结算真实方法的最小依赖与调用记录 */
    const events = [];
    const app = { combatData: { battlePauseSystem: { pause: reason => events.push(reason) },
        trySettleMapReward: () => true, settleBattleBackpack: () => events.push('backpack') },
        audioMgr: { stopBgAudio() {}, stopLowHealthClip() {}, playVictoryClip() {} },
        battleSaveSystem: { clearSave() {} }, userModel: { completeTutorial: () => events.push('completed'), completeFirstGameEntry() {} },
        sdkMgr: { trackTutorialFinish: () => events.push('tracked') }, uiMgr: { showUniqueWindow: event => events.push(event) } };
    const View = extractClass('assets/script/game/gameView.ts', ['settleNoviceVictory'], {
        app, BattlePauseReason: { VICTORY: 'paused' }, AppEventType: { GAME_VICTORY_TRANSITION_WINDOW: 'transition' },
    });
    const view = Object.assign(new View(), { grantMapReward: luckyCat => { assert.equal(luckyCat, false); events.push('reward'); }, reportCloudSaveAfterSettlement() {} });
    view.settleNoviceVictory();
    assert.deepEqual(events, ['paused', 'completed', 'tracked', 'reward', 'backpack', 'transition']);
    assert.deepEqual(readConfig('mapData')[0].rewardNum, [50]);
    assert.equal(readConfig('mapData')[1].physical, 15);
});

test('技能输入只穿过教程自身暂停，不能穿过背包、瞄准和结算暂停', () => {
    /** 暂停集合与当前教程输入许可 */
    const { app } = createTutorial();
    app.combatData.noviceTutorial = { allowsSkill: id => id === 102 };
    app.combatData.battlePauseSystem.pause('novice');
    /** 正式释放资格判断及固定技能记录 */
    const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/battleSkillSystem.ts', ['canManualCast', 'readManualBaseCooldownSeconds'], {
        app, BattlePauseReason: { NOVICE: 'novice' },
    });
    const skill = Object.assign(new Skill(), {
        buildSourceKey: () => 'hero:102',
        requireSkillRecord: () => ({ skillConfig: { isManualCastSkill: () => true }, isManualAutoCastEnabled: false, manualCooldownRemaining: 0 }),
    });
    assert.equal(skill.canManualCast({}, 102), true);
    assert.equal(skill.canManualCast({}, 104), false);
    assert.equal(skill.canManualCast({}, 103), false);
    assert.equal(skill.readManualBaseCooldownSeconds({ skillId: 102 }, {}), 3);
    for (const reason of ['backpack', 'skillAim', 'victory']) {
        app.combatData.battlePauseSystem.pause(reason);
        assert.equal(skill.canManualCast({}, 102), false);
        app.combatData.battlePauseSystem.resume(reason);
    }
    app.combatData.mapId = 1;
    assert.equal(skill.canManualCast({}, 102), false);
});

test('刷新武器冷却能结束自管理武器的内部等待，不依赖原冷却自然结束', async () => {
    /** 当前自管理武器冷却与局内时钟 */
    const app = { combatData: { mapId: 0, battleSkillSystem: { noviceCooldownVersion: 0 }, battleTimeSystem: { elapsedSeconds: 0 } } };
    /** 正式动态等待方法，仅替换下一帧调度 */
    const Auto = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/baseAutoSkillConfig.ts', ['waitForDynamicCooldown'], { app, AUTO_SKILL_COOLDOWN_STEP: 1 / 60 });
    let nextFrame;
    let ready = false;
    const auto = Object.assign(new Auto(), { waitForSeconds: () => new Promise(resolve => { nextFrame = resolve; }) });
    const waiting = auto.waitForDynamicCooldown({ syncAutoCooldownState() {}, markAutoCooldownReady() { ready = true; } }, 60, () => true, () => 60);
    app.combatData.battleSkillSystem.noviceCooldownVersion++;
    nextFrame(true);
    assert.equal(await waiting, true);
    assert.equal(ready, true);
    assert.equal(app.combatData.battleTimeSystem.elapsedSeconds, 0);
});

test('每次提示先播放面板动画，结束后才逐字显示并保留加粗和橙色富文本', () => {
    /** 正式文字播放逻辑，调度由测试逐次推进 */
    const { tutorial } = createTutorial();
    tutorial.showText('拾取<color=#FF8C00>带出</color>');
    assert.equal(tutorial._tipsAnimation.playing, true);
    assert.equal(tutorial._text.node.active, false);
    assert.equal(tutorial._text.string, '');
    assert.equal(tutorial.scheduled.size, 0);
    tutorial.onTipsAnimationFinished();
    assert.equal(tutorial._text.node.active, true);
    assert.equal(tutorial.scheduled.get(tutorial.typeNextCharacter), 0.04);
    tutorial.typeNextCharacter();
    assert.equal(tutorial._text.string, '<b><color=#000000>拾</color></b>');
    tutorial.typeNextCharacter();
    tutorial.typeNextCharacter();
    assert.equal(tutorial._text.string, '<b><color=#000000>拾取<color=#FF8C00>带</color></color></b>');
    tutorial.typeNextCharacter();
    assert.equal(tutorial._text.string, '<b><color=#000000>拾取<color=#FF8C00>带出</color></color></b>');
    assert.equal(tutorial.scheduled.size, 0);
});

test('提示切换重新播放动画且取消旧文字，提示隐藏后不再继续打字', () => {
    /** 当前提示和已经推进一字的旧文案 */
    const { tutorial } = createTutorial();
    tutorial.showText('旧提示');
    tutorial.onTipsAnimationFinished();
    tutorial.typeNextCharacter();
    tutorial.showText('新😀');
    assert.equal(tutorial.scheduled.size, 0);
    assert.equal(tutorial._text.string, '');
    assert.equal(tutorial._text.node.active, false);
    assert.equal(tutorial._tipsAnimation.playing, true);
    tutorial.onTipsAnimationFinished();
    tutorial.typeNextCharacter();
    tutorial.typeNextCharacter();
    assert.equal(tutorial._text.string, '<b><color=#000000>新😀</color></b>');
    tutorial.showText('隐藏中的提示');
    tutorial.onTipsAnimationFinished();
    tutorial.hideTips();
    assert.equal(tutorial.scheduled.size, 0);
    assert.equal(tutorial._tipsAnimation.playing, false);
    assert.equal(tutorial._text.node.active, false);
    assert.equal(tutorial.views.tips.active, false);
});

test('经验自然落地完成注册后才通知教程，重复注册不会重复完成', () => {
    /** 真实落地注册方法的执行顺序 */
    const events = [];
    const app = { combatData: { dropRegistrySystem: { registerDrop: () => events.push('registered') },
        sorting2DSystem: { markSiblingOrderDirty: () => events.push('sorted') } } };
    const Drop = extractClass('assets/script/game/battle/common/dropItem.ts', ['registerDropAtTargetPosition'], { app });
    const drop = Object.assign(new Drop(), { node: {}, _itemId: 502, _count: 1,
        _onSpawnFinished: () => events.push('landed') });
    drop.registerDropAtTargetPosition();
    assert.deepEqual(events, ['registered', 'sorted', 'landed']);
    drop.registerDropAtTargetPosition();
    assert.equal(events.filter(event => event === 'landed').length, 1);
});

test('经验全场吸收回调等待最后一份真实拾取动画，不能在入账时提前结算', () => {
    /** 当前经验节点与真实完成计数 */
    const drops = [{ source: 'monster', itemId: 502 }, { source: 'monster', itemId: 502 }];
    /** 经验拾取动画完成后请求播放的音效次数 */
    let pickupSoundCount = 0;
    const app = { audioMgr: { playPickUpClip() { pickupSoundCount++; } }, combatData: { mapId: 0, heroData: { node: {} } },
        itemRuntimeData: { getItemRuntime: () => ({ itemType: 'exp' }) } };
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts',
        ['pickupAllDropsByHero', 'tryFinishPickupAllDrops', 'finishDropPickup', 'hasPendingBossPickup', 'isBossMagnetEligible', 'isExpDrop'], { app });
    const registry = Object.assign(new Registry(), {
        _activePickupCount: 0, _logicalRewards: new Map(), _reservedRewards: new Map(), _pendingSpawnDrops: new Set(),
        _dropMap: new Map(drops.map((drop, index) => [index, drop])),
        finishPendingDrops() {}, collectReservedRewards() {}, collectLogicalRewards() {},
        pickupDrop(runtime) { this._activePickupCount++; this._dropMap.delete(drops.indexOf(runtime)); },
    });
    let completed = false;
    registry.pickupAllDropsByHero(() => { completed = true; });
    assert.equal(completed, false);
    assert.equal(pickupSoundCount, 0);
    registry.finishDropPickup(drops[0]);
    assert.equal(pickupSoundCount, 1);
    assert.equal(completed, false);
    registry.finishDropPickup(drops[1]);
    assert.equal(pickupSoundCount, 2);
    assert.equal(completed, true);
});

test('教程吸收经验照常升级但不调度奖励暂停，普通关卡升级仍调度奖励', () => {
    /** 两种关卡共用实际升级方法 */
    const app = { combatData: { mapId: 0 }, notification: { emit() {} }, audioMgr: { playHeroLevelUpClip() {} }, taskSystem: { recordTaskProgressByMax() {} } };
    const Stats = extractClass('assets/script/game/entity/hero/heroStats.ts', ['checkLevelUp'], { app, AppEventType: {}, LEVEL_UP_REWARD_WINDOW_DELAY_SECONDS: 0.3 }, true);
    for (const mapId of [0, 1]) {
        app.combatData.mapId = mapId;
        const scheduled = [];
        const stats = Object.assign(new Stats(), { level: 1, maxLevel: 60, experience: 120, nextLevelExp: 100,
            expGroupList: { 1: { needExp: 140 } }, heroData: { key: 'hero_1' }, scheduleOnce: callback => scheduled.push(callback) });
        stats.checkLevelUp();
        assert.equal(stats.level, 2);
        assert.equal(stats.experience, 20);
        assert.equal(scheduled.length, mapId === 0 ? 0 : 1);
    }
});

test('根节点销毁时先取消文字和动画，子组件销毁后onDestroy不再访问它们', () => {
    /** 正在显示文字的教程及外部监听 */
    const { tutorial } = createTutorial();
    let detached = false;
    tutorial._tipsAnimation.off = () => { detached = true; };
    tutorial.showText('销毁时尚未显示完的提示');
    tutorial.onTipsAnimationFinished();
    tutorial.typeNextCharacter();
    tutorial.scheduleOnce(tutorial.finishTutorial, 20);
    tutorial.onNodeDestroying();
    assert.equal(tutorial.scheduled.size, 0);
    assert.equal(tutorial._tipsAnimation.playing, false);
    assert.equal(detached, true);
    /** 模拟Cocos随后销毁子节点：继续访问这些组件应立即暴露错误 */
    const destroyed = new Proxy({}, { get() { throw new Error('访问已销毁的子组件'); } });
    tutorial._tipsAnimation = destroyed;
    tutorial._text = destroyed;
    tutorial._maskTransform = destroyed;
    assert.doesNotThrow(() => tutorial.onDestroy());
});

test('首次释放技能后启动二十秒保底，仍有狼或正在再次瞄准也能胜利且只触发一次', async () => {
    /** 按实际教程步骤进入技能瞄准，释放前不能启动计时 */
    const state = createTutorial();
    const { tutorial, app, emitted, Node } = state;
    tutorial.onJoystickTouch();
    tutorial.onJoystickDragged();
    tutorial.update(3);
    await state.summon();
    tutorial.onAttackTipConfirmed();
    tutorial.onEnemyDead([...tutorial._enemies][0]);
    tutorial.onTutorialItemPicked();
    tutorial.onBackpackOpened();
    const button = new Node('skill102');
    await tutorial.onBackpackClosed(button);
    app.combatData.battlePauseSystem.pause('skillAim');
    tutorial.onSkillAimStarted();
    assert.equal(tutorial.scheduled.has(tutorial.finishTutorial), false);
    /** 记录计时启动次数，连续释放不能重置截止时间 */
    let started = 0;
    tutorial.scheduleOnce = (callback, delay) => { started++; tutorial.scheduled.set(callback, delay); };
    tutorial.onSkillReleased();
    app.combatData.battlePauseSystem.resume('skillAim');
    assert.equal(tutorial.scheduled.get(tutorial.finishTutorial), 20);
    tutorial.onSkillReleased();
    assert.equal(started, 1);
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 0);
    assert.equal(tutorial._enemies.size, 12);
    // 截止时玩家仍按住第二次瞄准，结算前必须先释放瞄准暂停。
    app.combatData.battlePauseSystem.pause('skillAim');
    tutorial.finishTutorial();
    assert.equal(app.commonModel.gameStatus, true);
    assert.deepEqual(state.questStages, ['wolves', 'completed']);
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 1);
    assert.equal(tutorial.scheduled.has(tutorial.finishTutorial), false);
    tutorial.finishTutorial();
    assert.equal(emitted.filter(event => event[0] === 'victory').length, 1);
});

test('第0关显示教程主线，首次释放后原任务项更新为消灭狼群，常规昼夜目标保持原配置', () => {
    /** 真实任务显示逻辑，保留相同次数下的文案刷新 */
    const Item = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestItem.ts', ['setQuest', 'refreshProgress']);
    for (const mapId of [0, 1, 5]) {
        /** 当前关卡配置与任务面板上下文 */
        const app = { combatData: { mapId, battleMode: 'normal' }, dataConfig: { getTable: readConfig }, notification: { on() {} } };
        const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['addListener', 'startNoviceWolfQuest', 'completeMainQuest', 'isMainQuestCompleted'], {
            app, AppEventType: {}, BattleMode: { NORMAL: 'normal' }, BattleSideQuestSystem: class {},
        });
        /** 当前主线复用的唯一显示项 */
        const item = Object.assign(new Item(), { _text: {}, _displayCount: -1, _displaySecond: -2 });
        const panel = Object.assign(new Panel(), { node: {}, views: { quest_1: {} }, _isMainQuestCompleted: false,
            createItem(row) { item._quest = row; item.refreshProgress(0); return item; } });
        panel.addListener();
        assert.equal(panel.node.active, true);
        if (mapId === 0) {
            assert.match(item._text.string, /完成新手教程/);
            assert.match(item._text.string, /0\/1/);
            panel.startNoviceWolfQuest();
            assert.match(item._text.string, /消灭狼群/);
            assert.match(item._text.string, /0\/1/);
            assert.equal(readConfig('questData')[1004].description, '完成新手教程');
            panel.completeMainQuest();
            assert.equal(panel.isMainQuestCompleted, true);
            assert.match(item._text.string, /1\/1/);
        } else {
            assert.equal(panel._mainQuest.description, readConfig('questData')[mapId === 5 ? 1001 : 1002].description);
        }
    }
});

test('教程挂载只隐藏自动施法和暂停按钮，任务栏与时间面板保持显示', async () => {
    /** 真实教程挂载入口与固定HUD节点 */
    const app = { combatData: {}, loadResMgr: { async loadAsset() { return {}; } } };
    const HUD = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', ['startNoviceTutorial'], {
        app, Prefab: class {}, NoviceTutorial: class {}, instantiate: () => ({ addComponent: () => ({ initUI() {} }) }),
    });
    const hud = Object.assign(new HUD(), { isValid: true, _skillPanel: { async waitUntilReady() {} },
        views: { novice: { addChild() {} }, task: { active: true }, battleTime: { active: true }, autoAttack: { active: true }, stopBtn: { active: true } } });
    await hud.startNoviceTutorial();
    assert.equal(hud.views.task.active, true);
    assert.equal(hud.views.battleTime.active, true);
    assert.equal(hud.views.autoAttack.active, false);
    assert.equal(hud.views.stopBtn.active, false);
});

test('单只教学狼保持静止，敌群读取正常狼移速并启用追击AI', async () => {
    /** 实际怪物生成方法，不执行对象池和引擎实例化 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['spawnNoviceEnemy'], { BASE_ENEMY_SPAWN_SCALING: {} });
    const spawn = Object.assign(new Spawn(), {
        _unitAllData: readConfig('unitData'),
        async ensureEnemyPoolLoaded(enemyId) { assert.equal(enemyId, 101); },
        async spawnEnemyByInitData(enemyId, position, multiplier, data) { return data; },
    });
    const single = await spawn.spawnNoviceEnemy({});
    assert.equal(single.brainTypeOverride, 'neutral');
    assert.equal(single.speed, 0);
    assert.equal(single.useHeroFallback, false);
    const group = await spawn.spawnNoviceEnemy({}, true);
    assert.equal(group.brainTypeOverride, 'enemy');
    assert.equal(group.speed, readConfig('unitData')[101].speed);
    assert.equal(group.speed > 0, true);
    assert.equal(group.useHeroFallback, true);
    assert.equal(group.health, 1);
    assert.equal(group.dropPoolId, 0);
});
