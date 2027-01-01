import { _decorator, BlockInputEvents, Color, EventTouch, Graphics, Label, Node, UITransform, view } from 'cc';
import { DEV } from 'cc/env';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { GameOverReason } from '../../../../model/combatData';
import { BattlePauseReason } from '../../systems/battlePauseSystem';
import { CITY_ENTRY_NAMES, CITY_ENTRY_RULES } from './cityEntryPool';
import type { CityEntrySession } from './cityEntrySession';
import { CITY_CARD_TEXT } from './cityCardText';

/** 设置请求从异步打开到关闭期间均拦截选择。 */
interface CityWindowData {
    /** 读取本局设置窗口状态。 */
    settingBusy: () => boolean;
    /** 仅由战斗初始化接入可信激励视频结果，未接入时正式包禁领。 */
    authorizeTakeAll?: () => Promise<boolean>;
}

/** 创建居中的交互区域，沿用 HUD 图层。 */
function region(parent: Node, name: string, x: number, y: number, width: number, height: number) {
    /** 当前区域。 */
    const node = new Node(name);
    node.layer = parent.layer;
    parent.addChild(node);
    node.setPosition(x, y);
    node.addComponent(UITransform).setContentSize(width, height);
    return node;
}

/** 单行文字限制在卡片内。 */
function caption(parent: Node, value: string, x: number, y: number, width: number, size: number, color: string) {
    /** 单行文本。 */
    const label = region(parent, '文字', x, y, width, size + 14).addComponent(Label);
    label.overflow = Label.Overflow.SHRINK;
    label.enableWrapText = false;
    label.fontSize = size;
    label.lineHeight = size + 4;
    label.isBold = true;
    label.color = new Color(color);
    label.string = value;
    return label;
}

/** HUD 风格切角底板。 */
function plate(node: Node, edge: string) {
    /** 底板尺寸。 */
    const { width, height } = node.getComponent(UITransform).contentSize;
    /** 底板边缘坐标。 */
    const x = width / 2, y = height / 2;
    /** 切角边框。 */
    const g = node.addComponent(Graphics);
    g.lineWidth = 3;
    g.strokeColor = new Color(edge);
    g.fillColor = new Color('#122238');
    g.moveTo(-x, y - 16);
    g.lineTo(-x + 16, y);
    g.lineTo(x, y);
    g.lineTo(x, -y + 16);
    g.lineTo(x - 16, -y);
    g.lineTo(-x, -y);
    g.close();
    g.fill();
    g.stroke();
    return g;
}

/** 仅首关城市局挂载。没有待选时停止逐帧检查。 */
@_decorator.ccclass('CityEntryWindow')
export class CityEntryWindow extends BaseWindow {
    /** 本次战斗的候选池。 */
    private session: CityEntrySession;
    /** 设置窗口异步状态。 */
    private settingBusy: () => boolean;
    /** 本局固定的授权来源。 */
    private authorizeTakeAll: CityWindowData['authorizeTakeAll'];
    /** 本局初始化时独占的整手提交入口。 */
    private commitTakeAll: (revision: number) => string[];
    /** 等待视频结果的面板，换牌或暂停立即作废。 */
    private authorizing: Node = null;
    /** 只在有牌时创建，整轮共用遮罩。 */
    private panel: Node = null;
    /** 当前轮次的触点。 */
    private finger = -1;
    /** 连升切牌后短暂拦截双击。 */
    private unlockAt = 0;
    /** 需要刷新牌面或待选数。 */
    private dirty = true;

    public initUI(data: CityWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data: CityWindowData) {
        this.session = app.combatData.cityEntries;
        this.settingBusy = data.settingBusy;
        this.authorizeTakeAll = data.authorizeTakeAll;
        this.commitTakeAll = this.session.bindTakeAll();
        app.notification.on(AppEventType.HERO_LEVEL_UP_EVENT, this.queue, this);
        this.queue();
    }

    /** 续局和升级都只读取已发出的手牌。 */
    private queue() {
        this.dirty = true;
        this.enabled = this.session.hasPending;
    }

    private ready() {
        /** 当前对局。 */
        const data = app.combatData;
        return data.cityEntries === this.session && data.isBattleFlowActive && !data.isBattleTransitionPlaying
            && !app.battleSaveSystem.hasPendingResume && data.gameOverReason === GameOverReason.NONE
            && data.heroData.stats.currentHp > 0;
    }

    protected lateUpdate() {
        if (!this.ready()) {
            this.hideHand();
            return;
        }
        /** 暂停管理器在当前战斗内独立持有各来源。 */
        const pause = app.combatData.battlePauseSystem;
        // 升级事件和首帧绘制之间，运行中的单选入口可能已经清空队列。
        if (this.dirty && !this.session.hasPending) {
            this.hideHand();
            this.enabled = false;
            pause.resume(BattlePauseReason.CITY_ENTRY);
            return;
        }
        if (app.commonModel.gameStatus) pause.pause(BattlePauseReason.CITY_ENTRY);
        if (this.settingBusy()) {
            this.authorizing = null;
            // 异步加载设置时保留全屏拦截，防止触点穿透至下层战斗按钮。
            this.finger = -1;
            if (this.panel) this.panel.getChildByName('Cards').active = false;
            this.dirty = true;
            return;
        }
        if (!pause.hasOnlyReason(BattlePauseReason.CITY_ENTRY)) {
            this.hideHand();
            return;
        }
        if (this.dirty) this.showHand();
    }

    protected onDisable() {
        this.authorizing = null;
        this.finger = -1;
        this.dirty = true;
    }

    private hideHand() {
        this.authorizing = null;
        this.finger = -1;
        if (this.panel) {
            this.panel.active = false;
            this.panel.destroy();
            this.panel = null;
        }
        this.dirty = true;
    }

    /** 每张牌捕获其发出时的轮次。仅同一触点在原区域内抬起才生效。 */
    private bindTap(node: Node, action: () => void) {
        node.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
            if (this.finger < 0 && Date.now() >= this.unlockAt && !this.settingBusy()) {
                this.finger = event.getID();
                node.setScale(0.98, 0.98, 1);
            }
        });
        node.on(Node.EventType.TOUCH_CANCEL, (event: EventTouch) => {
            if (this.finger === event.getID()) {
                node.setScale(1, 1, 1);
                this.finger = -1;
            }
        });
        node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
            if (this.finger !== event.getID()) return;
            node.setScale(1, 1, 1);
            this.finger = -1;
            if (node.activeInHierarchy && this.ready() && !this.settingBusy()
                && app.combatData.battlePauseSystem.hasOnlyReason(BattlePauseReason.CITY_ENTRY)) action();
        });
    }

    private pick(id: string, revision: number) {
        if (this.settingBusy() || !app.combatData.heroData.stats.selectCityEntry(id, revision, this.session)) return;
        this.finishHand(true);
    }

    /** 按钮捕获展示时的版本，视频返回时再核验一次。 */
    private canAct(revision: number) {
        return this.enabledInHierarchy && !this.dirty && !!this.panel && this.panel.activeInHierarchy
            && Date.now() >= this.unlockAt && !this.settingBusy() && this.ready()
            && app.combatData.heroData.stats.canSelectCityEntry(revision, this.session);
    }

    /** 换牌不播放获得强化的音效，也不释放选牌暂停。 */
    public reroll(revision: number) {
        if (!this.canAct(revision) || !this.session.reroll(revision)) return false;
        this.finishHand(false);
        return true;
    }

    /** 请求只接受手牌版本，正式包必须由已绑定的激励视频接口确认成功。 */
    public async requestTakeAll(revision: number): Promise<boolean> {
        if (this.authorizing || !this.canAct(revision)) return false;
        /** 授权前锁定受益英雄与对局。 */
        const stats = app.combatData.heroData.stats;
        /** 同版本的续局也不能复用旧局回调。 */
        const session = this.session;
        if (DEV !== true) {
            if (!this.authorizeTakeAll) return false;
            /** 同一张面板只允许一个在途请求，旧请求不能解锁新请求。 */
            const panel = this.authorizing = this.panel;
            try {
                if (await this.authorizeTakeAll() !== true || this.authorizing !== panel) return false;
            } catch (error) {
                console.warn('城市词条全领授权失败', error);
                return false;
            } finally {
                if (this.authorizing === panel) this.authorizing = null;
            }
            if (this.session !== session || !this.canAct(revision) || stats !== app.combatData.heroData.stats) return false;
        }
        /** 先一次性提交整手，再刷新生命和弹容量等即时效果。 */
        const ids = this.commitTakeAll(revision);
        if (!ids.length) return false;
        for (const id of ids) stats.refreshCityEntry(id);
        this.finishHand(true);
        return true;
    }

    /** 各种成功操作统一换牌，仅队列清空时恢复战斗。 */
    private finishHand(acquired: boolean) {
        if (acquired) app.audioMgr.playUpgradeEffectClip();
        this.hideHand();
        this.unlockAt = Date.now() + 320;
        this.queue();
        if (this.enabled) this.showHand();
        else app.combatData.battlePauseSystem.resume(BattlePauseReason.CITY_ENTRY);
    }

    private showHand() {
        this.hideHand();
        this.dirty = false;
        /** 当前窗口使用设计坐标，短屏按比例收窄。 */
        const { width, height } = view.getVisibleSize();
        /** 透明遮罩阻止穿透到摇杆和 HUD。 */
        const panel = this.panel = region(this.node, 'CityHand', 0, 0, width, height);
        panel.addComponent(BlockInputEvents);
        /** 背景压暗但保留战场轮廓。 */
        const shade = panel.addComponent(Graphics);
        shade.fillColor = new Color(3, 10, 20, 217);
        shade.rect(-width / 2, -height / 2, width, height);
        shade.fill();
        /** 本轮可见内容。 */
        const body = region(panel, 'Cards', 0, 0, 690, 880);
        /** 保留边缘触控余量。 */
        const scale = Math.min(1, width / 720, height / 1040);
        body.setScale(scale, scale, 1);
        /** 只展示存档或本局实际发出的牌。 */
        const { choices, pending } = this.session.snapshot();
        /** 同一轮刷新后也要拒绝旧点击。 */
        const revision = this.session.revision;
        /** 短牌居中。 */
        const top = (choices.length - 1) * 102;
        caption(body, '战术强化', 0, top + 206, 420, 52, '#ffd051');
        caption(body, '点击一项强化    /    待选 ' + pending, 0, top + 137, 560, 26, '#d7e4f4');
        choices.forEach((id, index) => {
            /** 分类和本次选择增量。 */
            const [group, number] = id.split('-');
            /** 按编号引用对应说明。 */
            const text = CITY_CARD_TEXT[group as keyof typeof CITY_CARD_TEXT];
            /** 当前已取得等级。 */
            const level = this.session.level(id);
            /** 通用、武器及支援使用不同识别色。 */
            const accent = group === 'common' ? '#72e6c1' : text[0].startsWith('支援') ? '#88caff' : '#ffcf58';
            /** 整张牌都可点击。 */
            const card = region(body, id, 0, top - index * 204, 656, 182);
            /** 左侧色条。 */
            const g = plate(card, '#7692b1');
            g.fillColor = new Color(accent);
            g.rect(-328, -64, 7, 128);
            g.fill();
            caption(card, text[0], -182, 54, 218, 24, accent).horizontalAlign = Label.HorizontalAlign.LEFT;
            caption(card, CITY_ENTRY_NAMES.get(id), -100, 6, 382, 36, '#ffffff').horizontalAlign = Label.HorizontalAlign.LEFT;
            caption(card, text[Number(number)], 0, -50, 582, 26, '#dce6f3').horizontalAlign = Label.HorizontalAlign.LEFT;
            caption(card, level + ' 级  →  ' + (level + 1) + ' 级', 195, 11, 223, 29, '#ffd051');
            if (level + 1 === CITY_ENTRY_RULES.levelCap) caption(card, '升至满级', 195, 53, 200, 22, accent);
            this.bindTap(card, () => this.pick(id, revision));
        });
        if (!app.directPlayMgr.isActive) {
            /** 使用原局内设置和保存退出流程。 */
            const settings = region(body, 'Settings', 0, -top - 165, 218, 72);
            plate(settings, '#7692b1');
            caption(settings, '暂停设置', 0, 0, 200, 26, '#e4efff');
            this.bindTap(settings, () => app.combatData.commonBattleHUD.pauseGameSetting());
        }
    }
}
