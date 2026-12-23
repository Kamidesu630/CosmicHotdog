import { _decorator, Color, instantiate, isValid, Label, Node, tween, UITransform } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BaseWindow } from '../../framework/base/baseWindow';
import { getTalentDescription, TALENT_PRESENTATION, TalentRow, TalentType } from '../../model/talentData';
import { RewardAdType } from './rewardAdPopUpWindow';
import { LobbyPage } from './lobbyPage';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 原项目按全局顺序升级，四个分类只筛选展示，不创建独立技能树 */
const GROUPS: TalentType[][] = [
    ['attack', 'critRate', 'critDamage', 'monsterDamageBonus', 'bossDamageBonus'],
    ['armor', 'monsterDamageReduction', 'bossDamageReduction'],
    ['maxHp', 'healthRegen'],
    ['moveSpeed'],
];

/** 属性对应的交付图标 */
const ICONS: Record<TalentType, string> = {
    attack: 'burst', armor: 'shield', maxHp: 'heart', healthRegen: 'heart', moveSpeed: 'speed',
    critRate: 'trail', critDamage: 'strike', monsterDamageReduction: 'shield',
    bossDamageReduction: 'shield', monsterDamageBonus: 'battle', bossDamageBonus: 'damage',
};

/** 列表行起始图层，原稿最后一行无进度填充图 */
const ROWS = [64, 75, 86, 98, 110];
/** 上方连续等级路线的七个节点 */
const TILES = [21, 25, 29, 33, 37, 41, 45];

@ccclass('talentWindow')
export class TalentWindow extends BaseWindow {
    /** 天赋页图层 */
    private _page: LobbyPage;
    /** 原稿最后一行是零进度，补齐动态填充层 */
    private _lastFill: Node;
    /** 当前选中的顺序等级 */
    private _selected: TalentRow;
    /** 当前属性分类 */
    private _group = 0;
    /** 七个节点显示的起始下标 */
    private _start = 0;
    /** 提交后短暂锁定入口，防止连点连续购买 */
    private _busy = false;
    /** 按属性缓存等级序列 */
    private _tracks = new Map<TalentType, TalentRow[]>();

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    private addListener() {
        this.uiReady = this.setup();
    }

    private async setup() {
        /** 天赋布局 */
        const page = await LobbyPage.mount(this, '04_Talent');
        if (!isValid(this.node, true)) return false;
        this._page = page;
        /** 授权资料 */
        const profile = app.iaaMgr.getAuthorizedUserProfile();
        page.text(6, profile === null ? '游客' : profile.nickname);
        // 暂无重置协议，原重置位置改为定位可升级项，余额显示实际扣费货币。
        page.layers[8].active = false;
        page.layers[9].getComponent(UITransform).width = 170;
        for (const i of [48, 49, 51, 52]) page.layers[i].getComponent(UITransform).width = 214;
        page.layers[11].active = false;
        page.layers[12].setPosition(page.layers[10].position);
        page.text(12, '当前进度');
        page.click(10, () => this.focusNext());
        page.click(7, () => app.uiMgr.showUniqueWindow(AppEventType.GAME_GET_GOLD_WINDOW, { rewardType: RewardAdType.GOLD }));
        page.click(53, () => this.evolve(this._selected));
        for (const group of GROUPS) {
            for (const type of group) this._tracks.set(type, app.userModel.talent.rows.filter(row => row.talentType === type));
        }
        this._lastFill = instantiate(page.layers[69]);
        page.root.addChild(this._lastFill);
        this._lastFill.setPosition(page.layers[69].position.x, page.layers[114].position.y);
        for (const i of [96, 108, 119]) page.layers[i].active = false;
        TILES.forEach((layer, i) => page.click(layer, () => this.select(app.userModel.talent.rows[this._start + i])));
        GROUPS.forEach((group, i) => page.click(55 + i * 2, () => this.select(this.nextOf(group[0]))));
        ROWS.forEach((base, i) => {
            /** 当前行对应的属性 */
            const row = () => this.nextOf(GROUPS[this._group][i]);
            page.layers[base + 2].getComponent(UITransform).width = 136;
            page.click(base, () => this.select(row()));
            page.click(base + 2, () => this.select(row()));
            page.click(base + (i === 4 ? 7 : 8), () => this.evolve(row()));
        });
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.focusNext, this);
        this.updateGold();
        this.focusNext();
        return true;
    }

    private updateGold() {
        this._page.layers[9].setPosition(this._page.layers[7].position);
        this._page.text(9, '勾玉 ' + app.userModel.gold);
    }

    /** 优先显示该属性尚未购买的第一级，满级时定位最后一级 */
    private nextOf(type: TalentType) {
        /** 属性配置序列 */
        const rows = this._tracks.get(type);
        return rows.find(row => row.level > app.userModel.talent.level) ?? rows[rows.length - 1];
    }

    private focusNext() {
        /** 账号天赋进度 */
        const talent = app.userModel.talent;
        this.select(talent.rows[Math.min(talent.level, talent.rows.length - 1)]);
    }

    /** 节点、分类、列表和右侧详情联动 */
    private select(row: TalentRow) {
        /** 天赋页 */
        const page = this._page;
        /** 玩家真实进度 */
        const talent = app.userModel.talent;
        this._selected = row;
        this._group = GROUPS.findIndex(group => group.includes(row.talentType));
        this._start = Math.max(0, Math.min(row.level - 3, talent.rows.length - TILES.length));
        TILES.forEach((layer, i) => {
            /** 顺序天赋点 */
            const point = talent.rows[this._start + i];
            page.sprite(layer, point === row ? 'tile_on' : 'tile');
            page.sprite(layer + 1, point.level > talent.level + 1 && point !== row ? 'lock' : ICONS[point.talentType]);
            if (i < 6) page.text(layer + 3, 'Lv.' + point.level);
        });
        page.text(48, TALENT_PRESENTATION[row.talentType].name);
        page.text(49, 'Lv.' + row.level + '/' + talent.rows.length);
        page.text(51, getTalentDescription(row));
        page.text(52, row.level <= talent.level ? '已生效' : '勾玉 ×' + row.price);
        this.button(53, row);
        GROUPS.forEach((group, i) => {
            /** 当前分类在金色底板上使用深色字 */
            const active = i === this._group;
            page.sprite(55 + i * 2, active ? 'tab_on' : 'tab_off');
            this.setCaption(56 + i * 2, active);
        });
        ROWS.forEach((base, i) => this.renderTrack(base, i));
    }

    /** 列表显示属性累计收益和购买进度 */
    private renderTrack(base: number, i: number) {
        /** 天赋页 */
        const page = this._page;
        /** 当前分类下的属性 */
        const group = GROUPS[this._group];
        /** 最后一行没有填充层，后续图层下标前移一位 */
        const shift = i === 4 ? -1 : 0;
        for (let layer = base; layer <= base + 9 + shift; layer++) page.layers[layer].active = i < group.length;
        if (i < 4) page.layers[[74, 85, 97, 109][i]].active = i + 1 < group.length;
        if (i === 4) this._lastFill.active = false;
        if (i >= group.length) return;
        /** 对应属性 */
        const type = group[i];
        /** 账号进度 */
        const talent = app.userModel.talent;
        /** 该属性所有等级 */
        const track = this._tracks.get(type);
        /** 已获得点数 */
        const count = track.filter(row => row.level <= talent.level).length;
        /** 该属性的下一个等级 */
        const row = this.nextOf(type);
        page.sprite(base, type === this._selected.talentType ? 'tile_on' : 'tile');
        page.sprite(base + 1, ICONS[type]);
        page.text(base + 2, TALENT_PRESENTATION[type].name);
        page.text(base + 3, count + '/' + track.length);
        /** 按实际已购比例从左向右填充 */
        const fill = i === 4 ? this._lastFill : page.layers[base + 5];
        fill.active = count > 0;
        fill.getComponent(UITransform).setAnchorPoint(0, 0.5);
        fill.getComponent(UITransform).width = page.layers[69].getComponent(UITransform).width;
        fill.setPosition(-223.25, fill.position.y);
        fill.setScale(count / track.length, 1, 1);
        page.text(base + 6 + shift, '累计');
        page.text(base + 7 + shift, '+' + Number(talent.totals[type].toFixed(4))
            + (type === 'critRate' || type === 'critDamage' ? '%' : ''));
        this.button(base + 8 + shift, row);
    }

    /** 同步切图与文字颜色，避免禁用状态出现深色底上的黑字 */
    private setCaption(index: number, highlighted: boolean) {
        /** 按钮标题 */
        const caption = this._page.layers[index].getComponent(Label);
        caption.color = highlighted ? new Color(32, 22, 7) : new Color(255, 249, 232);
        caption.enableOutline = !highlighted;
        caption.outlineWidth = highlighted ? 0 : 1.5;
    }

    /** 按线性等级区分已购、可升级和未解锁 */
    private button(index: number, row: TalentRow) {
        /** 下一可购等级 */
        const next = app.userModel.talent.level + 1;
        this._page.sprite(index, row.level === next ? 'btn_gold' : 'btn_gray');
        this.setCaption(index + 1, row.level === next);
        this._page.text(index + 1, row.level === next ? '升级 ×' + row.price
            : row.level < next ? '已升级' : 'Lv.' + row.level + ' 解锁');
    }

    /** 走项目原有扣费及存档接口，禁止越级 */
    private evolve(row: TalentRow) {
        if (this._busy) return;
        if (row !== this._selected && row.level !== app.userModel.talent.level + 1) {
            this.select(row);
            return;
        }
        if (row.level !== app.userModel.talent.level + 1) return;
        if (row !== this._selected) this.select(row);
        /** 本次升级结果 */
        const result = app.userModel.evolveTalent(row.level);
        if (result === 'insufficientGold') {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '勾玉不足');
        } else if (result === 'success') {
            this._busy = true;
            app.audioMgr.playUpgradeEffectClip();
            /** 当前升级图标 */
            const icon = this._page.layers[TILES[row.level - 1 - this._start] + 1];
            tween(icon).to(0.14, { scale: icon.scale.clone().multiplyScalar(1.22) })
                .to(0.16, { scale: icon.scale.clone() }).call(() => { this._busy = false; }).start();
            app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        }
    }
}


