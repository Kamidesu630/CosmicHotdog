'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, extractClass } = require('./phase0TestHelpers.cjs');
const { CityEntrySession } = load('assets/script/game/battle/ui/EntrySelect/cityEntrySession.ts');

/** 按真实存档边界复制。 */
function copy(value) { return JSON.parse(JSON.stringify(value)); }

/** 旧版全是单选，迁移后消耗的轮次等于已获得等级数。 */
function migrated(data) {
    return {...data,version:10,rounds:data.total,rerollsUsed:0};
}

/** 第五版已开放武器，尚无支援成长。 */
function weaponPool(weapon) {
    return new CityEntrySession(2,weapon).candidates().filter(id=>!id.startsWith('naval-') && !id.startsWith('barrage-'));
}

test('双角色四枪开放专属，连续升级排队，4000 次逐选存读不叠加', () => {
    /** 统计实际成功选择次数。 */
    let count = 0;
    for (const hero of [1, 2]) for (const weapon of ['rifle','shotgun','smg','hmg']) {
        for (let run = 0; run < 5; run++) {
            /** 每局独立。 */
            let session = new CityEntrySession(hero, weapon);
            assert.deepEqual(session.draw(), []);
            assert.equal(session.candidates().length, (weapon === 'rifle' ? 14 : weapon === 'shotgun' ? 16 : 15) + 6);
            for (let level = 2; level <= 108; level++) {
                session.onLevelUp(level);
                session.onLevelUp(level);
                if (level % 4 !== 0) continue;
                while (session.snapshot().pending) {
                    /** 即使重复读取候选也不换牌。 */
                    const choices = session.draw();
                    assert.deepEqual(session.draw(), choices);
                    assert.ok(choices.every(id => /^(common-0[1-8]|projectile-01)$/.test(id)
                        || (hero === 2 && /^(naval|barrage)-0[1-3]$/.test(id))
                        || (hero === 1 && /^(airstrike|strafe)-0[1-3]$/.test(id))
                        || (weapon === 'rifle' && /^AR-0[1-6]$/.test(id))
                        || (weapon === 'hmg' && /^MG-0[1-6]$/.test(id)) || (weapon === 'smg' && /^SMG-0[1-6]$/.test(id))
                        || (weapon === 'shotgun' && /^SG-0[1-7]$/.test(id))));
                    if (session.level('SG-06')) assert.ok(!choices.includes('SG-07'));
                    if (session.level('SG-07')) assert.ok(!choices.includes('SG-06'));
                    if (!session.level('AR-03')) assert.ok(!choices.includes('AR-04'));
                    assert.equal(session.choose(weapon === 'rifle' ? 'SG-01' : 'AR-01'), false);
                    assert.ok(session.choose(choices[0]));
                    count++;
                    /** 对照恢复前后的全部等级、身份、次数、待选及顺序。 */
                    const saved = copy(session.snapshot());
                    session = CityEntrySession.restore(hero, weapon, level, saved);
                    assert.deepEqual(session.snapshot(), saved);
                }
            }
            assert.equal(session.total, 100);
            assert.deepEqual(session.draw(), []);
            assert.deepEqual(session.candidates(), []);
            assert.equal(session.snapshot().pending, 0);
            /** 双方满百后仍有五级未取得，按本局实际等级验证倍率。 */
            const remaining = session.snapshot().levels.reduce((sum,[,level])=>sum+5-level,0)
                + (21-session.snapshot().levels.length)*5;
            assert.equal(remaining, 5);
            assert.equal(session.blastScale, 1 + 0.1 * session.level('common-07'));
            assert.equal(session.cooldownScale, 1 - 0.05 * session.level('common-08'));
            assert.equal(session.airstrikeCount, 4 + session.level('airstrike-01'));
            assert.equal(session.airstrikeRadiusScale, session.blastScale * (1 + 0.1 * session.level('airstrike-02')));
            assert.equal(session.airstrikeCooldownScale, session.cooldownScale * (1 - 0.05 * session.level('airstrike-03')));
            assert.equal(session.navalFocus, session.level('naval-01'));
            assert.equal(session.navalCount, 15 + 3 * session.level('naval-02'));
            assert.equal(session.navalCooldownScale, session.cooldownScale * (1 - 0.05 * session.level('naval-03')));
            assert.equal(session.barrageCount, 9 + session.level('barrage-01'));
            assert.equal(session.barrageRadiusScale, session.blastScale * (1 + 0.1 * session.level('barrage-02')));
            assert.equal(session.barrageCooldownScale, session.cooldownScale * (1 - 0.05 * session.level('barrage-03')));
            assert.equal(session.strafeDamageScale, 1 + 0.1 * session.level('strafe-01'));
            assert.equal(session.strafeLengthScale, 1 + 0.1 * session.level('strafe-02'));
            assert.equal(session.strafeCooldownScale, session.cooldownScale * (1 - 0.05 * session.level('strafe-03')));
        }
    }
    assert.equal(count, 4000);
});

test('旧九组满级与短牌迁移不补发，复存保持原序，提交后才换新池', () => {
    /** 首版九项稳定编号。 */
    const ids = [...Array.from({length:8},(_,i)=>'common-0'+(i+1)), 'projectile-01'];
    for (let short = 0; short <= 3; short++) {
        /** 角色已达七十级，旧版只曾发放四十五次。 */
        const old = {hero:1, weapon:'rifle', startLevel:1, total:45-short, pending:short,
            levels:ids.map((id,i)=>[id, i<short ? 4 : 5]), choices:ids.slice(0,short).reverse()};
        /** 第一次迁移与二次读档共用相同等级。 */
        let state = CityEntrySession.restore(1,'rifle',70,old);
        state.onLevelUp(70);
        state = CityEntrySession.restore(1,'rifle',70,copy(state.snapshot()));
        assert.deepEqual(state.draw(),old.choices);
        assert.deepEqual(state.snapshot().levels,old.levels);
        assert.equal(state.snapshot().pending,short);
        state.onLevelUp(71);
        assert.equal(state.snapshot().pending,short+1);
        if (short) {
            assert.deepEqual(state.draw(),old.choices);
            assert.ok(state.choose(old.choices[0]));
        }
        assert.equal(state.draw().length,3);
        assert.ok(state.candidates().some(id=>id.startsWith('AR-')));
        assert.ok(state.draw().some(id=>id.startsWith('AR-') || id.startsWith('airstrike-') || id.startsWith('strafe-')));
    }
    /** 首版缺少专属，新版也不能伪造缺失前置的穿透。 */
    const fake = {hero:1,weapon:'rifle',startLevel:1,total:1,pending:0,choices:[],levels:[['AR-04',1]]};
    assert.throws(()=>CityEntrySession.restore(1,'rifle',2,fake));
    assert.throws(()=>CityEntrySession.restore(1,'rifle',2,{...fake,version:2}));
    assert.throws(()=>CityEntrySession.restore(1,'rifle',2,{...fake,version:3}));
});

test('霰弹枪首版和第二版九组档均不补发，短牌和已用等级持续保留', () => {
    /** 首版和第二版均未开放霰弹专属。 */
    const shared = weaponPool('hmg').filter(id=>!id.startsWith('MG-'));
    for (const version of [undefined,2]) for (const hero of [1,2]) for (let left=0; left<=3;left++) {
        /** 构造接近单局上限的旧档。 */
        const data={hero,weapon:'shotgun',version,startLevel:1,total:45-left,pending:left,
            levels:shared.map((id,i)=>[id,i<left?4:5]),choices:shared.slice(0,left).reverse()};
        /** 首次迁移后再保存并读回两次。 */
        let session=CityEntrySession.restore(hero,'shotgun',70,copy(data));
        for(let i=0;i<2;i++)session=CityEntrySession.restore(hero,'shotgun',70,copy(session.snapshot()));
        assert.deepEqual(session.snapshot().levels,data.levels);
        assert.deepEqual(session.draw(),data.choices);
        assert.equal(session.total,data.total);
        session.onLevelUp(71);
        assert.equal(session.snapshot().pending,left+1);
        if(left) {
            assert.deepEqual(session.draw(),data.choices);
            assert.ok(session.choose(data.choices[0]));
        }
        assert.ok(session.candidates().some(id=>id.startsWith('SG-')));
        assert.ok(session.draw().some(id=>id.startsWith('SG-') || (hero===2 ? /^(naval|barrage)-/.test(id) : id.startsWith('airstrike-') || id.startsWith('strafe-'))));
    }
});

test('霰弹两个方向不可同手，恢复时拒绝冲突、越版和伪造对向卡',()=>{
    for (const [id,other] of [['SG-06','SG-07'],['SG-07','SG-06']]){
        /** 旧档中两方向同手也不能带入新局。 */
        const hand={hero:2,weapon:'shotgun',startLevel:1,total:0,levels:[],pending:2,version:3,
            choices:[id,other,'common-01']};
        /** 按生产路径真实选择、存读。 */
        assert.throws(()=>CityEntrySession.restore(2,'shotgun',3,hand));
        const session=CityEntrySession.restore(2,'shotgun',3,{...hand,choices:[id,'common-02','common-01']});
        assert.ok(session.choose(id));
        const saved=copy(session.snapshot());
        assert.ok(!CityEntrySession.restore(2,'shotgun',3,saved).candidates().includes(other));
        assert.throws(()=>CityEntrySession.restore(2,'shotgun',3,{...saved,version:2}));
        assert.throws(()=>CityEntrySession.restore(2,'shotgun',3,{...saved,choices:[other,'common-01','common-02']}));
        assert.throws(()=>CityEntrySession.restore(2,'shotgun',3,{...saved,total:2,pending:0,choices:[],levels:[[id,1],[other,1]]}));
    }
});

test('第九版同手互斥和末两次按原顺序迁移，重读不换牌、不增加机会', t => {
    t.mock.method(Math, 'random', () => assert.fail('续局不可随机发牌'));
    /** 第九版可同时展示霰弹两个方向，保留先出现的一张。 */
    const hand = { version:9, hero:2, weapon:'shotgun', startLevel:1, total:0, pending:2,
        levels:[], choices:['SG-07','SG-06','common-02'] };
    /** 原档与复存档分别读取，比较完整计数、等级和手牌。 */
    function check(data, choices) {
        /** 输入不得被原地修改。 */
        const before = copy(data);
        /** 原档当前等级。 */
        const level = data.startLevel + data.total + data.pending;
        /** 首次迁移结果。 */
        const saved = CityEntrySession.restore(2, data.weapon, level, data).snapshot();
        assert.deepEqual(data, before);
        assert.deepEqual(saved, { ...migrated(before), choices });
        assert.deepEqual(CityEntrySession.restore(2, data.weapon, level, copy(saved)).snapshot(), saved);
        assert.throws(() => CityEntrySession.restore(2, data.weapon, level, migrated(before)));
    }
    check(hand, ['SG-07','common-02','common-01']);
    assert.throws(() => CityEntrySession.restore(2, 'shotgun', 3, { ...hand, legacyHand:15 }));
    assert.throws(() => CityEntrySession.restore(2, 'rifle', 3,
        { ...hand, weapon:'rifle', choices:['common-01','common-02','AR-04'] }));
    /** 满十八组，前三组共八或九级，已取得集束方向。 */
    const ids = new CityEntrySession(2, 'shotgun').candidates().filter(id => id !== 'SG-07');
    for (const total of [98, 99]) {
        /** 第九版剩余额度不足三次时仍展示三项。 */
        const tail = { ...hand, total, pending:100-total, choices:['common-03','common-01','common-02'],
            levels:ids.map((id, i) => [id, i < 2 ? 3 : i === 2 ? total - 96 : 5]) };
        check(tail, tail.choices.slice(0, 100-total));
        for (const end of [[], ['非法'], ['common-03'], ['common-04'], ['airstrike-01'], ['SG-07'], ['AR-04']]) {
            assert.throws(() => CityEntrySession.restore(2, 'shotgun', 101,
                { ...tail, choices:tail.choices.slice(0, 2).concat(end) }));
        }
    }
});

test('异常成长整体拒绝，伪造等级、跨局标识、重复和缺少待选均无效', () => {
    /** 第一轮已选，第二轮保持待选。 */
    const session = new CityEntrySession(2, 'smg');
    session.onLevelUp(3);
    assert.ok(session.choose(session.draw()[0]));
    /** 最小合法对照。 */
    const data = session.snapshot();
    for (const patch of [
        {hero:1}, {weapon:'hmg'}, {startLevel:0}, {startLevel:4}, {total:0}, {pending:-1}, {pending:0},
        {levels:[['common-01',6]]}, {levels:[['common-01',0.5]]}, {levels:[['MG-01',1]]},
        {levels:[...data.levels,...data.levels]}, {levels:null}, {choices:[]},
        {choices:['common-01','common-02','common-02']}, {choices:['common-01','common-02','SG-01']},
    ]) assert.throws(() => CityEntrySession.restore(2,'smg',3,{...data,...patch}));
    assert.throws(() => CityEntrySession.restore(2,'smg',3,null));
    data.choices.length = 0;
    data.levels[0][1] = 5;
    assert.equal(session.draw().length, 3);
    assert.equal(session.level(data.levels[0][0]), 1);
});

test('正式读档入口隔离异常枪型和异常词条，旧城市档从当前等级起算，无城市标记不创建', () => {
    /** 只替换外部依赖。 */
    const app = { combatData: {mapId:1,battleMode:1,useCityRifle:true,cityHeroId:1,cityWeapon:'rifle'} };
    /** 记录显式告警。 */
    const warnings = [];
    /** 真实入口方法。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',
        ['useCityRifle','cityWeapon','createCityEntries','restoreCityMagazine'], {app, CityEntrySession, BattleMode:{NORMAL:1},
            console:{warn:message=>warnings.push(message)}}, true);
    /** 模拟旧城市八级存档。 */
    const save = new Save();
    save._pendingSnapshot = {useCityRifle:true,heroLevel:8,cityWeapon:'invalid',cityEntries:{total:99}};
    app.combatData.cityWeapon = save.cityWeapon;
    assert.equal(app.combatData.cityWeapon, 'rifle');
    assert.equal(save.createCityEntries().total, 0);
    assert.equal(warnings.length, 2);
    /** 非法重机枪标识退回步枪时不得恢复超容量弹匣。 */
    const restored = [];
    app.combatData.heroData = {weapon:{magazine:{restore:value=>restored.push(value)}}};
    save.restoreCityMagazine({cityWeapon:'invalid',magazine:{rounds:90}});
    save.restoreCityMagazine({cityHeroId:7,magazine:{rounds:33}});
    save.restoreCityMagazine({magazine:{rounds:20}});
    save.restoreCityMagazine({cityWeapon:'rifle',cityHeroId:1,magazine:{rounds:12}});
    assert.deepEqual(restored,[{rounds:20},{rounds:12}]);
    assert.equal(warnings.length, 4);
    delete save._pendingSnapshot.cityEntries;
    /** 缺字段不补发之前七次机会。 */
    const old = save.createCityEntries();
    assert.equal(old.snapshot().pending, 0);
    old.onLevelUp(9);
    assert.equal(old.snapshot().pending, 1);
    assert.equal(warnings.length, 4);
    app.combatData.cityHeroId = 0;
    assert.equal(save.createCityEntries(), null);
    app.combatData.cityHeroId = 2;
    delete save._pendingSnapshot.useCityRifle;
    app.combatData.useCityRifle = save.useCityRifle;
    assert.equal(save.createCityEntries(), null);
});

test('正式升级事件前准备选项，暂停、过场、读档、重复提交不能扣除机会', () => {
    /** 真实局内状态。 */
    const session = new CityEntrySession(1, 'rifle');
    /** 升级监听者观察到的待选数。 */
    const events = [];
    /** 战斗依赖。 */
    const app = {commonModel:{gameStatus:true},battleSaveSystem:{hasPendingResume:false},
        combatData:{useCityRifle:true,isBattleFlowActive:true,cityEntries:session,heroData:{},gameOverReason:0},
        notification:{emit(type){if(type===1)events.push(session.snapshot().pending)}},
        audioMgr:{playHeroLevelUpClip(){}},taskSystem:{recordTaskProgressByMax(){}}};
    /** 生产升级和选择方法。 */
    const Stats = extractClass('assets/script/game/entity/hero/heroStats.ts',
        ['checkLevelUp','canSelectCityEntry','selectCityEntry','cityEntryState'], {app,GameOverReason:{NONE:0},
            BattlePauseReason:{CITY_ENTRY:'cityEntry'},AppEventType:{HERO_LEVEL_UP_EVENT:1}}, true);
    /** 触发连续两级。 */
    const stats = app.combatData.heroData.stats = Object.assign(new Stats(), {currentHp:100,heroData:{},level:1,maxLevel:5,
        experience:20,nextLevelExp:10,expGroupList:[{}, {needExp:10},{needExp:10}],refreshCityEntry(){}});
    stats.checkLevelUp();
    stats.checkLevelUp();
    assert.deepEqual(events,[1,2]);
    /** 选项属于当前轮。 */
    const id = stats.cityEntryState.choices[0];
    app.commonModel.gameStatus = false;
    assert.equal(stats.selectCityEntry(id,0),false);
    app.commonModel.gameStatus = true;
    app.combatData.isBattleTransitionPlaying = true;
    assert.equal(stats.selectCityEntry(id,0),false);
    app.combatData.isBattleTransitionPlaying = false;
    app.battleSaveSystem.hasPendingResume = true;
    assert.equal(stats.selectCityEntry(id,0),false);
    app.battleSaveSystem.hasPendingResume = false;
    assert.ok(stats.selectCityEntry(id,0));
    assert.equal(stats.selectCityEntry(stats.cityEntryState.choices[0],0),false);
    assert.equal(stats.cityEntryState.total,1);
    assert.equal(stats.cityEntryState.pending,1);
    /** 当前窗口仅在独占暂停时可以消费本轮。 */
    const next = stats.cityEntryState.choices[0];
    app.commonModel.gameStatus = false;
    app.combatData.battlePauseSystem = {hasOnlyReason:()=>false};
    assert.equal(stats.selectCityEntry(next,1,session),false);
    app.combatData.battlePauseSystem.hasOnlyReason = reason=>reason==='cityEntry';
    assert.equal(stats.selectCityEntry(next,1,new CityEntrySession(1,'rifle')),false);
    app.combatData.gameOverReason=1;
    assert.equal(stats.selectCityEntry(next,1,session),false);
    app.combatData.gameOverReason=0;
    stats.currentHp=0;
    assert.equal(stats.selectCityEntry(next,1,session),false);
    stats.currentHp=1;
    assert.ok(stats.selectCityEntry(next,1,session));
    assert.equal(stats.selectCityEntry(next,1,session),false);
});
test('冲锋枪前三版九组档均不补发，短牌和已用等级持续保留', () => {
    /** 前三版均未开放冲锋枪专属。 */
    const shared = weaponPool('hmg').filter(id=>!id.startsWith('MG-'));
    for (const version of [undefined,2,3]) for (const hero of [1,2]) for (let left=0; left<=3;left++) {
        /** 构造接近单局上限的旧档。 */
        const data={hero,weapon:'smg',version,startLevel:1,total:45-left,pending:left,
            levels:shared.map((id,i)=>[id,i<left?4:5]),choices:shared.slice(0,left).reverse()};
        /** 首次迁移后再保存并读回两次。 */
        let session=CityEntrySession.restore(hero,'smg',70,copy(data));
        for(let i=0;i<2;i++)session=CityEntrySession.restore(hero,'smg',70,copy(session.snapshot()));
        assert.deepEqual(session.snapshot().levels,data.levels);
        assert.deepEqual(session.draw(),data.choices);
        assert.equal(session.total,data.total);
        session.onLevelUp(71);
        assert.equal(session.snapshot().pending,left+1);
        if(left) {
            assert.deepEqual(session.draw(),data.choices);
            assert.ok(session.choose(data.choices[0]));
        }
        assert.ok(session.candidates().some(id=>id.startsWith('SMG-')));
        assert.ok(session.draw().some(id=>id.startsWith('SMG-') || (hero===2 ? /^(naval|barrage)-/.test(id) : id.startsWith('airstrike-') || id.startsWith('strafe-'))));
    }
});
test('重机枪前四版九组档均不补发，短牌和已用等级持续保留', () => {
    /** 前四版均未开放重机枪专属。 */
    const shared = weaponPool('hmg').filter(id=>!id.startsWith('MG-'));
    for (const version of [undefined,2,3,4]) for (const hero of [1,2]) for (let left=0; left<=3;left++) {
        /** 构造接近单局上限的旧档。 */
        const data={hero,weapon:'hmg',version,startLevel:1,total:45-left,pending:left,
            levels:shared.map((id,i)=>[id,i<left?4:5]),choices:shared.slice(0,left).reverse()};
        /** 首次迁移后再保存并读回两次。 */
        let session=CityEntrySession.restore(hero,'hmg',70,copy(data));
        for(let i=0;i<2;i++)session=CityEntrySession.restore(hero,'hmg',70,copy(session.snapshot()));
        assert.deepEqual(session.snapshot().levels,data.levels);
        assert.deepEqual(session.draw(),data.choices);
        assert.equal(session.total,data.total);
        session.onLevelUp(71);
        assert.equal(session.snapshot().pending,left+1);
        if(left) {
            assert.deepEqual(session.draw(),data.choices);
            assert.ok(session.choose(data.choices[0]));
        }
        assert.ok(session.candidates().some(id=>id.startsWith('MG-')));
        assert.ok(session.draw().some(id=>id.startsWith('MG-') || (hero===2 ? /^(naval|barrage)-/.test(id) : id.startsWith('airstrike-') || id.startsWith('strafe-'))));
    }
});

test('十五组档按枪型首次开放至空降兵第五版、陆战队第七版迁移，排队、短牌与跨上限升级不补发', () => {
    /** 四枪各取十五组可共存编号，补入步枪有前置项并排除一种霰弹方向。 */
    for (const [weapon, first] of [['rifle',2],['shotgun',3],['smg',4],['hmg',5]]) {
        /** 取出武器与通用候选。 */
        const ids = weaponPool(weapon).filter(id=>id !== 'SG-07');
        if (weapon === 'rifle') ids.push('AR-04');
        assert.equal(ids.length,15);
        for (const hero of [1,2]) for (let version=first; version<=(hero===1?5:7); version++) for (let left=0; left<=3; left++) {
            /** 超过旧上限，保留零到三张牌。 */
            const data = {hero,weapon,version,startLevel:1,total:75-left,pending:left,
                levels:ids.map((id,i)=>[id,i<left?4:5]),choices:ids.slice(0,left).reverse()};
            /** 迁移与再次进入均不发放额外机会。 */
            let session = CityEntrySession.restore(hero,weapon,100,copy(data));
            assert.equal(session.snapshot().version,10);
            assert.equal(session.snapshot().startLevel,25);
            assert.equal(session.snapshot().legacyHand,left===1 || left===2 ? 15 : undefined);
            assert.deepEqual(session.snapshot().levels,data.levels);
            session.onLevelUp(100);
            assert.equal(session.snapshot().pending,left);
            assert.deepEqual(session.draw(),data.choices);
            session.onLevelUp(101);
            session = CityEntrySession.restore(hero,weapon,101,copy(session.snapshot()));
            assert.equal(session.snapshot().pending,left+1);
            if (left) {
                assert.deepEqual(session.draw(),data.choices);
                assert.ok(session.choose(data.choices[0]));
            }
            assert.equal(session.draw().length,3);
            assert.ok(session.draw().some(id=>hero===2 ? /^(naval|barrage)-/.test(id) : id.startsWith('airstrike-') || id.startsWith('strafe-')));
            assert.equal(session.snapshot().legacyHand,undefined);
        }
    }
});

test('空袭三项自第六版起仅空降兵合法，每次只升一级且角色、支援和旧短牌隔离', () => {
    /** 受控待选与通用倍率。 */
    const data = {version:6,hero:1,weapon:'rifle',startLevel:1,total:4,pending:1,
        levels:[['common-07',2],['common-08',2]],choices:['airstrike-01','airstrike-02','airstrike-03']};
    for (const id of data.choices) {
        /** 选择前后分别校验次数、等级和倍率。 */
        const session = CityEntrySession.restore(1,'rifle',6,copy(data));
        assert.equal(session.choose('strafe-01'),false);
        assert.deepEqual(session.draw(),data.choices);
        assert.ok(session.choose(id));
        assert.equal(session.choose(id),false);
        /** 仅存选择事实。 */
        const saved = copy(session.snapshot());
        assert.equal(saved.total,5);
        assert.equal(saved.pending,0);
        /** 由读回的等级计算效果。 */
        const restored = CityEntrySession.restore(1,'rifle',6,saved);
        assert.equal(restored.level(id),1);
        assert.equal(restored.airstrikeCount,id === 'airstrike-01' ? 5 : 4);
        assert.equal(restored.airstrikeRadiusScale,id === 'airstrike-02' ? 1.2*1.1 : 1.2);
        assert.equal(restored.airstrikeCooldownScale,id === 'airstrike-03' ? 0.9*0.95 : 0.9);
        for (const state of [data,saved]) {
            for (const version of [undefined,2,3,4,5,11]) {
                assert.throws(()=>CityEntrySession.restore(1,'rifle',6,{...state,version}));
            }
            assert.throws(()=>CityEntrySession.restore(2,'rifle',6,{...state,hero:2}));
            assert.throws(()=>CityEntrySession.restore(1,'rifle',6,{...state,legacyHand:15}));
        }
    }
    for (const id of ['strafe-01','naval-02','barrage-03','airstrike-04']) {
        assert.throws(()=>CityEntrySession.restore(1,'rifle',6,{...data,choices:[id,'common-01','common-02']}));
    }
});

test('第五版携带九组短牌和多次排队机会，扩池仍按第五版计数，拒绝伪造短牌', () => {
    /** 九组已用四十四次，武器开放后仍未提交最后一张。 */
    const shared = weaponPool('hmg').filter(id=>!id.startsWith('MG-'));
    /** 第五版累计七十五次，起算等级已按九组迁移抬高。 */
    const data = {hero:1,weapon:'hmg',version:5,legacyHand:true,startLevel:25,total:44,pending:31,
        levels:shared.map((id,i)=>[id,i===0?4:5]),choices:[shared[0]]};
    /** 角色已到一百一十级，原有三十一次待选不变。 */
    const session = CityEntrySession.restore(1,'hmg',110,copy(data));
    assert.deepEqual(session.snapshot(),migrated({...data,startLevel:35}));
    session.onLevelUp(111);
    /** 再次读档仍只有原来的短牌。 */
    const restored = CityEntrySession.restore(1,'hmg',111,copy(session.snapshot()));
    assert.equal(restored.snapshot().pending,32);
    assert.deepEqual(restored.draw(),data.choices);
    assert.ok(restored.choose(shared[0]));
    assert.equal(restored.snapshot().pending,31);
    assert.equal(restored.snapshot().legacyHand,undefined);
    assert.equal(restored.draw().length,3);
    for (const patch of [{legacyHand:15},{legacyHand:undefined},{choices:['MG-01']},{pending:32}]) {
        assert.throws(()=>CityEntrySession.restore(1,'hmg',110,{...data,...patch}));
    }
});

test('第六版空降兵与第八版陆战队四枪按九十次迁移，保留零至三张待选，第二项支援只在下一轮出现', () => {
    for (const hero of [1,2]) for (const weapon of ['rifle','shotgun','smg','hmg']) {
        /** 第一项支援排在前面，用于构造旧短牌。 */
        const first = hero===1 ? 'airstrike-' : 'naval-';
        /** 第二项支援仅在新版出现。 */
        const second = hero===1 ? 'strafe-' : 'barrage-';
        /** 旧池允许同时取得的十八组。 */
        const ids = [first+'01',first+'02',first+'03',...weaponPool(weapon).filter(id=>id !== 'SG-07')];
        if (weapon === 'rifle') ids.push('AR-04');
        assert.equal(ids.length,18);
        for (let left=0; left<=3; left++) {
            /** 角色超过旧上限十五级。 */
            const data = {hero,weapon,version:hero===1?6:8,startLevel:1,total:90-left,pending:left,
                levels:ids.map((id,i)=>[id,i<left?4:5]),choices:ids.slice(0,left).reverse()};
            /** 按旧版保留九十次，不因读档补发。 */
            let session = CityEntrySession.restore(hero,weapon,106,copy(data));
            session.onLevelUp(106);
            assert.equal(session.snapshot().version,10);
            assert.equal(session.snapshot().startLevel,16);
            assert.equal(session.snapshot().legacyHand,left===1 || left===2 ? 18 : undefined);
            assert.equal(session.snapshot().pending,left);
            assert.deepEqual(session.snapshot().levels,data.levels);
            assert.deepEqual(session.draw(),data.choices);
            if (left) {
                assert.throws(()=>CityEntrySession.restore(hero,weapon,106,{...data,legacyHand:18}));
                assert.throws(()=>CityEntrySession.restore(hero,weapon,106,{...data,choices:[second+'01',...data.choices.slice(1)]}));
            }
            session = CityEntrySession.restore(hero,weapon,106,copy(session.snapshot()));
            session.onLevelUp(107);
            session = CityEntrySession.restore(hero,weapon,107,copy(session.snapshot()));
            assert.equal(session.snapshot().pending,left+1);
            if (left) {
                assert.deepEqual(session.draw(),data.choices);
                assert.ok(session.choose(data.choices[0]));
            } else {
                assert.equal(session.blastScale,1.5);
                assert.equal(session.cooldownScale,0.75);
                if (hero===1) {
                    assert.equal(session.airstrikeCount,9);
                    assert.equal(session.airstrikeRadiusScale,2.25);
                    assert.equal(session.airstrikeCooldownScale,0.5625);
                } else {
                    assert.equal(session.navalFocus,5);
                    assert.equal(session.navalCount,30);
                    assert.equal(session.navalCooldownScale,0.5625);
                }
            }
            assert.equal(session.draw().length,3);
            assert.ok(session.draw().some(id=>id.startsWith(second)));
            assert.equal(session.snapshot().legacyHand,undefined);
        }
    }
});

test('第六版仍带九组或十五组短牌，发放上限与验牌范围分开恢复，陆战队旧档保留七十五次', () => {
    /** 第六版陆战队只有十五组。 */
    const ids = weaponPool('hmg');
    for (const legacyHand of [true,15]) {
        /** 分别取通用九组和全部十五组。 */
        const pool = legacyHand === true ? ids.filter(id=>!id.startsWith('MG-')) : ids;
        /** 队列已增长到九十次，旧短牌仍未提交。 */
        const total=pool.length*5-2;
        /** 两种短牌分别保留各自发牌范围。 */
        const data = {hero:1,weapon:'hmg',version:6,legacyHand,startLevel:1,total,pending:90-total,
            levels:pool.map((id,i)=>[id,i<2?4:5]),choices:[pool[1],pool[0]]};
        /** 首次迁移。 */
        const session = CityEntrySession.restore(1,'hmg',111,data);
        assert.deepEqual(session.snapshot(),migrated({...data,startLevel:21}));
        session.onLevelUp(112);
        /** 新增机会后复存。 */
        const restored = CityEntrySession.restore(1,'hmg',112,copy(session.snapshot()));
        assert.deepEqual(restored.draw(),data.choices);
        assert.equal(restored.snapshot().pending,91-total);
        assert.ok(restored.choose(data.choices[0]));
        assert.equal(restored.snapshot().legacyHand,undefined);
        assert.equal(restored.draw().length,3);
        assert.throws(()=>CityEntrySession.restore(1,'hmg',111,{...data,pending:data.pending+1}));
    }
    /** 相同等级陆战队只拥有七十五次。 */
    const marine = {hero:2,weapon:'hmg',version:6,startLevel:1,total:75,pending:0,
        levels:ids.map(id=>[id,5]),choices:[]};
    /** 陆战队不补历史机会，下一次升级才出现新支援。 */
    const session=CityEntrySession.restore(2,'hmg',111,marine);
    assert.deepEqual(session.snapshot(),migrated({...marine,startLevel:36}));
    assert.deepEqual(session.draw(),[]);
    session.onLevelUp(112);
    assert.equal(session.snapshot().pending,1);
    assert.deepEqual(session.candidates().sort(),['barrage-01','barrage-02','barrage-03','naval-01','naval-02','naval-03']);
    assert.equal(session.draw().length,3);
    assert.ok(session.draw().every(id=>session.candidates().includes(id)));
});

test('扫射三项每次只升一级，通用冷却相乘，隔离空袭、旧版本和陆战队', () => {
    /** 已有通用和空袭成长。 */
    const data = {version:7,hero:1,weapon:'rifle',startLevel:1,total:4,pending:1,
        levels:[['common-08',2],['airstrike-03',2]],choices:['strafe-01','strafe-02','strafe-03']};
    for (const id of data.choices) {
        /** 选择与再次读回。 */
        const session = CityEntrySession.restore(1,'rifle',6,copy(data));
        assert.ok(session.choose(id));
        assert.equal(session.choose(id),false);
        /** 选择后的真实存档。 */
        const saved = copy(session.snapshot());
        assert.equal(saved.total,5);
        assert.equal(saved.pending,0);
        /** 读回后检查专属倍率。 */
        const restored = CityEntrySession.restore(1,'rifle',6,saved);
        assert.equal(restored.level(id),1);
        assert.equal(restored.strafeDamageScale,id === 'strafe-01' ? 1.1 : 1);
        assert.equal(restored.strafeLengthScale,id === 'strafe-02' ? 1.1 : 1);
        assert.equal(restored.strafeCooldownScale,id === 'strafe-03' ? 0.9*0.95 : 0.9);
        assert.equal(restored.airstrikeCooldownScale,0.9*0.9);
        for (const state of [data,saved]) {
            for (const version of [undefined,2,3,4,5,6,11]) {
                assert.throws(()=>CityEntrySession.restore(1,'rifle',6,{...state,version}));
            }
            assert.throws(()=>CityEntrySession.restore(1,'rifle',6,{...state,legacyHand:18}));
            /** 去除空袭，使错误只能来自扫射。 */
            const levels=state.levels.map(([key,v])=>[key==='airstrike-03'?'common-02':key,v]);
            assert.throws(()=>CityEntrySession.restore(2,'rifle',6,{...state,levels,hero:2}));
        }
    }
});

test('累计一百次后仍有未满组，拒绝继续选牌、补发、伪造第一百零一次与待选', () => {
    /** 二十组满级，一组未取得。 */
    const ids = new CityEntrySession(1,'hmg').candidates().filter(id=>id!=='strafe-03');
    /** 超过百级、无待选的合法状态。 */
    const data = {version:7,hero:1,weapon:'hmg',startLevel:1,total:100,pending:0,
        levels:ids.map(id=>[id,5]),choices:[]};
    /** 恢复后仍不可突破总上限。 */
    const session = CityEntrySession.restore(1,'hmg',120,data);
    /** 用扫射冷却替换一个武器组，令所有通用和支援组同时满级。 */
    const full = CityEntrySession.restore(1,'hmg',120,{...data,
        levels:data.levels.map(([id,level])=>[id==='MG-01'?'strafe-03':id,level])});
    assert.equal(full.blastScale,1.5);
    assert.equal(full.cooldownScale,0.75);
    assert.equal(full.airstrikeCount,9);
    assert.equal(full.airstrikeRadiusScale,2.25);
    assert.equal(full.airstrikeCooldownScale,0.5625);
    assert.equal(full.strafeDamageScale,1.5);
    assert.equal(full.strafeLengthScale,1.5);
    assert.equal(full.strafeCooldownScale,0.5625);
    assert.equal(session.level('strafe-03'),0);
    assert.equal(session.strafeDamageScale,1.5);
    assert.equal(session.strafeLengthScale,1.5);
    assert.equal(session.strafeCooldownScale,0.75);
    session.onLevelUp(121);
    assert.deepEqual(session.draw(),[]);
    assert.equal(session.choose('strafe-03'),false);
    assert.deepEqual(session.snapshot(),migrated(data));
    assert.throws(()=>CityEntrySession.restore(1,'hmg',121,{...data,pending:1,choices:['strafe-03']}));
    assert.throws(()=>CityEntrySession.restore(1,'hmg',121,{...data,total:101,levels:[...data.levels,['strafe-03',1]]}));
});

test('第七、八版历史短牌按职业分别保留，满队列不补发，复存保持原序并可提交', () => {
    /** 覆盖两版各职业可携带的全部历史短牌标记。 */
    for (const version of [7,8]) for (const [hero,legacyHand] of [[1,true],[1,15],[1,18],[2,true],[2,15]]) {
        if (version===7 && hero===2 && legacyHand===15) continue;
        /** 发牌时开放的编号。 */
        const ids=weaponPool('hmg').filter(id=>legacyHand!==true || !id.startsWith('MG-'));
        if (legacyHand===18) ids.push('airstrike-01','airstrike-02','airstrike-03');
        /** 留最后两组各一级，旧版本机会已累计至职业上限。 */
        const total=ids.length*5-2;
        /** 旧版按职业开放的上限。 */
        const cap=hero===1?100:version===7?75:90;
        /** 按旧版本队列上限保存。 */
        const data={version,hero,weapon:'hmg',legacyHand,startLevel:1,total,pending:cap-total,
            levels:ids.map((id,i)=>[id,i<ids.length-2?5:4]),choices:ids.slice(-2).reverse()};
        /** 空降兵池未扩容，陆战队增长但只计迁移后的新升级。 */
        const session=CityEntrySession.restore(hero,'hmg',121,copy(data));
        assert.deepEqual(session.snapshot(),migrated({...data,startLevel:hero===1?1:121-cap}));
        session.onLevelUp(122);
        /** 复存不改变旧牌可选范围。 */
        const restored=CityEntrySession.restore(hero,'hmg',122,copy(session.snapshot()));
        assert.equal(restored.snapshot().pending,data.pending+(hero===1?0:1));
        assert.deepEqual(restored.draw(),data.choices);
        assert.ok(restored.choose(data.choices[0]));
        assert.equal(restored.snapshot().legacyHand,undefined);
        assert.equal(restored.draw().length,3);
        assert.throws(()=>CityEntrySession.restore(hero,'hmg',121,{...data,legacyHand:undefined}));
        assert.throws(()=>CityEntrySession.restore(hero,'hmg',121,{...data,pending:data.pending+1}));
    }
});

test('舰炮每次只升所选一项，叠加通用冷却，旧版、跨角色和未开放支援禁止入池', () => {
    /** 叠加两级通用冷却和一级爆炸半径。 */
    const data={version:8,hero:2,weapon:'rifle',startLevel:1,total:3,pending:1,
        levels:[['common-08',2],['common-07',1]],choices:['naval-03','naval-01','naval-02']};
    for (const id of data.choices) {
        /** 真实选择与重复提交。 */
        const session=CityEntrySession.restore(2,'rifle',5,copy(data));
        assert.equal(session.choose('barrage-01'),false);
        assert.deepEqual(session.snapshot(),migrated(data));
        assert.ok(session.choose(id));
        assert.equal(session.choose(id),false);
        /** 选后存档和恢复倍率。 */
        const saved=copy(session.snapshot());
        /** 从等级重新计算实际倍率。 */
        const restored=CityEntrySession.restore(2,'rifle',5,saved);
        assert.equal(restored.total,4);
        assert.equal(saved.pending,0);
        assert.equal(restored.level(id),1);
        assert.equal(restored.navalFocus,id==='naval-01'?1:0);
        assert.equal(restored.navalCount,id==='naval-02'?18:15);
        assert.equal(restored.navalCooldownScale,id==='naval-03'?0.9*0.95:0.9);
        assert.equal(restored.cooldownScale,0.9);
        assert.equal(restored.blastScale,1.1);
        assert.equal(restored.airstrikeCooldownScale,0.9);
        assert.equal(restored.strafeCooldownScale,0.9);
        for (const state of [data,saved]) {
            for (const version of [undefined,2,3,4,5,6,7,11]) {
                assert.throws(()=>CityEntrySession.restore(2,'rifle',5,{...state,version}));
            }
            assert.throws(()=>CityEntrySession.restore(1,'rifle',5,{...state,hero:1}));
            assert.throws(()=>CityEntrySession.restore(2,'rifle',5,{...state,legacyHand:15}));
            assert.throws(()=>CityEntrySession.restore(2,'rifle',5,{...state,legacyHand:18}));
        }
    }
    for (const id of ['barrage-01','barrage-02','barrage-03','naval-04','strafe-03','airstrike-01','AR-04']) {
        assert.throws(()=>CityEntrySession.restore(2,'rifle',5,{...data,choices:[id,'common-01','common-02']}));
        assert.throws(()=>CityEntrySession.restore(2,'rifle',5,{...data,levels:[[id,3]]}));
    }
});

test('地毯式轰炸三项仅在第九版陆战队开放，每次只升一级，保留通用叠加和舰炮隔离', () => {
    /** 已持有的通用、舰炮成长及本轮三项。 */
    const data={version:9,hero:2,weapon:'rifle',startLevel:1,total:5,pending:1,
        levels:[['common-08',2],['common-07',1],['naval-03',2]],choices:['barrage-03','barrage-01','barrage-02']};
    for (const id of data.choices) {
        /** 本轮未发出的选项不能提交。 */
        const session=CityEntrySession.restore(2,'rifle',7,copy(data));
        assert.equal(session.choose('naval-01'),false);
        assert.deepEqual(session.snapshot(),migrated(data));
        assert.ok(session.choose(id));
        assert.equal(session.choose(id),false);
        /** 保存和读回后的独立倍率。 */
        const saved=copy(session.snapshot());
        /** 读回的轰炸成长。 */
        const restored=CityEntrySession.restore(2,'rifle',7,saved);
        assert.equal(restored.total,6);
        assert.equal(saved.pending,0);
        assert.equal(restored.level(id),1);
        assert.equal(restored.barrageCount,id==='barrage-01'?10:9);
        assert.equal(restored.barrageRadiusScale,id==='barrage-02'?1.1*1.1:1.1);
        assert.equal(restored.barrageCooldownScale,id==='barrage-03'?0.9*0.95:0.9);
        assert.equal(restored.cooldownScale,0.9);
        assert.equal(restored.blastScale,1.1);
        assert.equal(restored.navalCooldownScale,0.9*0.9);
        for (const state of [data,saved]) {
            for (const version of [undefined,2,3,4,5,6,7,8,11]) {
                assert.throws(()=>CityEntrySession.restore(2,'rifle',7,{...state,version}));
            }
            /** 排除舰炮对跨角色校验的影响。 */
            const levels=state.levels.map(([key,n])=>[key==='naval-03'?'common-01':key,n]);
            assert.throws(()=>CityEntrySession.restore(1,'rifle',7,{...state,levels,hero:1}));
            assert.throws(()=>CityEntrySession.restore(2,'rifle',7,{...state,legacyHand:18}));
        }
    }
});

test('陆战队通用和两项支援同时满级，百次后不补发、不再抽牌', () => {
    /** 保留一个未选武器组，其余二十组全满。 */
    const ids=new CityEntrySession(2,'hmg').candidates().filter(id=>id!=='MG-01');
    /** 超过百级后无待选的合法快照。 */
    const data={version:9,hero:2,weapon:'hmg',startLevel:1,total:100,pending:0,
        levels:ids.map(id=>[id,5]),choices:[]};
    /** 新版恢复后所有倍率只由已存等级计算。 */
    const session=CityEntrySession.restore(2,'hmg',130,data);
    assert.equal(session.navalFocus,5);
    assert.equal(session.navalCount,30);
    assert.equal(session.navalCooldownScale,0.5625);
    assert.equal(session.barrageCount,14);
    assert.equal(session.barrageRadiusScale,2.25);
    assert.equal(session.barrageCooldownScale,0.5625);
    session.onLevelUp(131);
    assert.deepEqual(session.draw(),[]);
    assert.equal(session.choose('MG-01'),false);
    assert.deepEqual(session.snapshot(),migrated(data));
    assert.throws(()=>CityEntrySession.restore(2,'hmg',131,{...data,pending:1,choices:['MG-01']}));
});

test('城市三选一每个正式编号都有分类、名称和增量', () => {
    /** 真实牌库与展示表。 */
    const {CITY_ENTRY_GROUPS,CITY_ENTRY_NAMES}=load('assets/script/game/battle/ui/EntrySelect/cityEntryPool.ts');
    /** 分类和效果。 */
    const {CITY_CARD_TEXT}=load('assets/script/game/battle/ui/EntrySelect/cityCardText.ts');
    assert.deepEqual(Object.keys(CITY_CARD_TEXT),Object.keys(CITY_ENTRY_GROUPS));
    for(const [group,names] of Object.entries(CITY_ENTRY_GROUPS)){
        assert.equal(CITY_CARD_TEXT[group].length,names.length+1);
        assert.match(CITY_CARD_TEXT[group][0],/[一-龥]/);
    }
    for(const [id,name] of CITY_ENTRY_NAMES){
        /** 分类与序号。 */
        const [group,index]=id.split('-');
        assert.match(name,/[一-龥]/);
        assert.match(CITY_CARD_TEXT[group][Number(index)],/[0-9]/);
    }
});

test('选牌窗口只持有自己的暂停，设置、死亡、胜利、切局与过场阻止操作，连续选完只恢复一次',()=>{
    /** 本局队列。 */
    const session=new CityEntrySession(2,'rifle');
    session.onLevelUp(3);
    /** 记录暂停系统对外发布的状态。 */
    const changes=[];
    /** 只统计实际提交成功的选牌确认音。 */
    let confirmations=0;
    /** 正式逻辑所需环境。 */
    const app={audioMgr:{playUpgradeEffectClip(){confirmations++;}},commonModel:{gameStatus:true},battleSaveSystem:{hasPendingResume:false},
        combatData:{useCityRifle:true,isBattleFlowActive:true,cityEntries:session,gameOverReason:0,heroData:{}},
        notification:{emit(type,running){changes.push(running)}}};
    /** 共用依赖。 */
    const deps={app,AppEventType:{},GameOverReason:{NONE:0},BattlePauseReason:{CITY_ENTRY:'cityEntry'}};
    /** 提取实际多来源暂停系统、战斗入口和窗口状态处理。 */
    const Pause=extractClass('assets/script/game/battle/systems/battlePauseSystem.ts',
        ['pause','resume','isPaused','hasOnlyReason','_emitPauseState'],deps);
    /** 英雄提交。 */
    const Stats=extractClass('assets/script/game/entity/hero/heroStats.ts',['canSelectCityEntry','selectCityEntry'],deps,true);
    /** 窗口流程。 */
    const Window=extractClass('assets/script/game/battle/ui/EntrySelect/cityEntryWindow.ts',
        ['ready','queue','lateUpdate','pick','hideHand','finishHand'],deps);
    /** 本局数据。 */
    const data=app.combatData;
    /** 实际暂停集合。 */
    const pause=data.battlePauseSystem=Object.assign(new Pause(),{_pauseReasonSet:new Set()});
    data.heroData.stats=Object.assign(new Stats(),{currentHp:100,refreshCityEntry(){}});
    /** 仅替换引擎绘制。 */
    const win=Object.assign(new Window(),{session,settingBusy:()=>false,showHand(){this.dirty=false}});
    win.queue();
    pause.pause('setting');
    win.lateUpdate();
    assert.ok(pause.hasOnlyReason('setting'));
    pause.resume('setting');
    win.lateUpdate();
    assert.ok(pause.hasOnlyReason('cityEntry'));
    /** 手中第一张。 */
    const first=session.snapshot().choices[0];
    for(const reason of ['setting','gameOver','victory','flow','backpack']){
        pause.pause(reason);
        win.lateUpdate();
        win.pick(first,0);
        assert.equal(session.total,0);
        pause.resume(reason);
        assert.equal(app.commonModel.gameStatus,false);
    }
    data.isBattleTransitionPlaying=true;
    assert.equal(win.ready(),false);
    win.pick(first,0);
    data.isBattleTransitionPlaying=false;
    data.isBattleFlowActive=false;
    assert.equal(win.ready(),false);
    win.pick(first,0);
    assert.equal(session.total,0);
    assert.equal(confirmations,0);
    data.isBattleFlowActive=true;
    win.pick(first,0);
    assert.equal(session.total,1);
    assert.equal(confirmations,1);
    assert.equal(app.commonModel.gameStatus,false);
    win.pick(session.snapshot().choices[0],1);
    assert.equal(session.total,2);
    assert.equal(confirmations,2);
    assert.equal(win.enabled,false);
    assert.deepEqual(changes,[false,true,false,true]);
});

test('城市一次聚合经验逐级发牌、保序存读，末级清零，非城市维持原触发次数',()=>{
    /** 记录每次升级后的手牌。 */
    const hands=[];
    /** 正式会话。 */
    const session=new CityEntrySession(1,'rifle');
    /** 经验、升级与局内事件环境。 */
    const app={combatData:{mapId:1,useCityRifle:true,cityEntries:session},notification:{
        emit(type){if(type===1)hands.push(session.snapshot())}},audioMgr:{playHeroLevelUpClip(){}},
        taskSystem:{recordTaskProgressByMax(){}}};
    /** 正式经验方法。 */
    const Stats=extractClass('assets/script/game/entity/hero/heroStats.ts',['updateExperience','checkLevelUp'],
        {app,AppEventType:{HERO_LEVEL_UP_EVENT:1}},true);
    /** 初始经验曲线。 */
    const make=()=>Object.assign(new Stats(),{heroData:{},level:1,maxLevel:4,experience:0,totalBattleExperience:0,
        nextLevelExp:100,expGroupList:[100,140,180,240].map(needExp=>({needExp})),calculateExperienceGain:n=>n});
    /** 一次拾取二十份。 */
    const hero=make();
    hero.updateExperience(20,20);
    assert.deepEqual([hero.level,hero.experience,hero.nextLevelExp,hero.totalBattleExperience],[3,160,180,400]);
    assert.deepEqual(hands.map(s=>s.pending),[1,2]);
    assert.deepEqual(hands[1].choices,hands[0].choices);
    assert.deepEqual(CityEntrySession.restore(1,'rifle',3,hands[1]).snapshot(),hands[1]);
    hero.updateExperience(20,100);
    assert.deepEqual([hero.level,hero.experience,hero.nextLevelExp,session.snapshot().pending],[4,0,0,3]);
    app.combatData.cityEntries=null;
    app.combatData.useCityRifle=false;
    app.combatData.mapId=0;
    /** 教程没有城市聚合发牌。 */
    const old=make();
    old.updateExperience(20,20);
    assert.equal(old.level,2);
});

test('设置加载失败可重试，迟到的旧请求不能清除新局请求',async()=>{
    /** 设置加载调用记录。 */
    let attempts=0;
    /** 模拟资源加载异常和窗口取消。 */
    const app={uiMgr:{async showWindow(){if(++attempts===1)throw Error('预载失败');return null}}};
    /** 正式设置入口。 */
    const View=extractClass('assets/script/game/gameView.ts',['openSettingWindow'],{app,AppEventType:{}},true);
    /** 本局设置状态。 */
    const view=Object.assign(new View(),{_battleSettingRequestVersion:1,_battleSettingOpeningRequestVersion:-1,
        _battleSettingWindow:null,isBattleSettlementStarting:()=>false,onBattleSettingWindowClosed(){}});
    await assert.rejects(view.openSettingWindow({pauseGame:true}),/预载失败/);
    assert.equal(view._battleSettingOpeningRequestVersion,-1);
    await view.openSettingWindow({pauseGame:true});
    assert.equal(attempts,2);
    /** 异步旧请求返回前，新局已打开设置。 */
    const pending=view.openSettingWindow({pauseGame:true});
    view._battleSettingOpeningRequestVersion=view._battleSettingRequestVersion=2;
    await pending;
    assert.equal(view._battleSettingOpeningRequestVersion,2);
});

test('选牌暂停中死亡动画可走完，复活动作仍服从暂停',()=>{
    /** 实际动画速度同步逻辑。 */
    const Animation=extractClass('assets/script/game/entity/hero/heroAnimation.ts',['_syncAnimationTimeScale'],{},true);
    /** 分别核对序列帧与骨骼动画。 */
    for(const clip of [true,false]){
        /** 当前动画是否在运行。 */
        let playing=false;
        /** 两类动画的引擎接口。 */
        const anim=Object.assign(new Animation(),{_isPaused:true,_isPlayingDeadAnimation:true,_useClipAnimation:clip,
            _resumeTimeScale:1,_animationComponent:{timeScale:0},_clipAnimation:{pause(){playing=false},resume(){playing=true}}});
        anim._syncAnimationTimeScale();
        assert.equal(clip?playing:anim._animationComponent.timeScale>0,true);
        assert.equal(anim._isPaused,true);
        anim._isPlayingDeadAnimation=false;
        anim._syncAnimationTimeScale();
        assert.equal(clip?playing:anim._animationComponent.timeScale>0,false);
    }
});

test('战斗保存和续局入口原样传递全领、刷新、待选，不占旧词条槽位', () => {
    /** 仅模拟选牌之外的战场和存储边界。 */
    const app = {
        userModel: {useHeroId: 1}, sdkMgr: {currentLevelRewardedAdCount: 0},
        dataConfig: {getTable: () => ({502: {effectValue: [1]}})},
        combatData: {
            battleMode: 0, battlePauseSystem: {hasReason: () => false},
            mapId: 1, isBattleFlowActive: true, useCityRifle: true, cityHeroId: 1, cityWeapon: 'smg',
            heroData: {stats: {entryLevelMap: new Map(), currentLevel: 4}, node: {worldPosition: {}},
                weapon: {ownedWeaponList: [], magazine: {snapshot: () => ({rounds: 10})}}},
            enemySpawnSystems: {getSaveWaveProgress: () => ({wave: 1}), getBossSaveData: () => []},
            battleEquipment: {snapshot: () => []}, battleBuffs: [], autoPlay: {}, battleTimeSystem: {},
            dropRegistrySystem: {getLogicalRewardSaveData: () => [], getTreasureBoxSaveData: () => [],
                treasureLocation: {getSaveData: () => []}},
            commonBattleHUD: {getSideQuestSaveData: () => []}, getBattleBackpackSaveData: () => [],
        },
    };
    /** 使用真实战斗存读方法，通过序列化隔离两局引用。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',
        ['saveCurrentBattle', 'canStartCityBattle', 'getSaveText', 'createCityEntries'],
        {app, BattleMode: {NORMAL: 0}, BattlePauseReason: {VICTORY: 'victory'}, CityEntrySession, LocalCacheModule: {BATTLE: 1}}, true);
    /** 内存代替本地用户资料。 */
    const save = Object.assign(new Save(), {_isEnabled: true, _pendingSnapshot: null, getCacheKey: () => 'battle',
        _normalCacheKey: 'battle', _activeText: '',
        _localCacheMgr: {getString: () => '', has: () => false,
            setString(module, key, text) { save._pendingSnapshot = JSON.parse(text); }}});
    /** 当前局连升三级，第一手全领，第二手刷新。 */
    const session = app.combatData.cityEntries = save.createCityEntries();
    /** 模拟窗口已完成开发环境授权。 */
    const commit = session.bindTakeAll();
    session.onLevelUp(4);
    assert.equal(commit(0).length, 3);
    assert.ok(session.reroll(1));
    save.saveCurrentBattle();
    assert.deepEqual(save._pendingSnapshot.entryList, []);
    /** 续局保留顺序和次数，原窗口无法提交新局手牌。 */
    const restored = app.combatData.cityEntries = save.createCityEntries();
    assert.notEqual(restored, session);
    assert.deepEqual(restored.snapshot(), session.snapshot());
    assert.equal(restored.rerollsLeft, 0);
    assert.equal(restored.snapshot().pending, 2);
    assert.equal(restored.bindTakeAll()(2).length, 3);
    assert.equal(restored.snapshot().pending, 1);
    assert.equal(session.total, 3);
    save._pendingSnapshot = null;
    assert.equal(save.createCityEntries().rerollsLeft, 1);
});
