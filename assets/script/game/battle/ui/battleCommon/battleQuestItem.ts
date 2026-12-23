import { _decorator, Node, RichText, UITransform } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import type { BattleQuestRow } from './battleQuestPanel';
const { ccclass } = _decorator;

/** 单条任务显示参数 */
interface BattleQuestItemData {
    /** 任务配置 */
    quest: BattleQuestRow;
    /** 已完成次数 */
    count: number;
    /** 剩余任务秒数，省略或负一表示不显示倒计时 */
    remainSeconds?: number;
}

/** 局内任务列表项 */
@ccclass('BattleQuestItem')
export class BattleQuestItem extends BaseWindow {
    /** 任务富文本组件 */
    private _text: RichText;
    /** 当前任务配置 */
    private _quest: BattleQuestRow;
    /** 上次显示的任务进度 */
    private _displayCount = -1;
    /** 上次显示的倒计时整秒数 */
    private _displaySecond = -2;

    constructor() {
        super();
        this.views['questText'] = null;
        this.views['questBackground'] = null;
    }

    public initUI(data: BattleQuestItemData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存文本并显示初始进度 */
    private addListener(data: BattleQuestItemData) {
        this._text = this.views['questText'].getComponent(RichText);
        /** 长任务和支线倒计时按实际文字宽度延伸底图 */
        const background = this.views['questBackground'].getComponent(UITransform);
        const text = this._text.node.getComponent(UITransform);
        this._text.node.on(Node.EventType.SIZE_CHANGED, () => {
            background.width = Math.max(280, text.width + 124);
        }, this);
        this._quest = data.quest;
        this.refreshProgress(data.count, data.remainSeconds);
    }

    /** 切换主线目标时重置显示缓存，次数未变化也更新文案 */
    public setQuest(quest: BattleQuestRow) {
        this._quest = quest;
        this._displayCount = -1;
        this.refreshProgress(0);
    }

    /** 仅在任务进度变化时刷新显示 */
    public refreshProgress(count: number, remainSeconds = -1) {
        /** 向上取整后的任务剩余秒数 */
        const remainSecond = remainSeconds === -1 ? -1 : Math.max(0, Math.ceil(remainSeconds));
        if (count === this._displayCount && remainSecond === this._displaySecond) {
            return;
        }
        this._displayCount = count;
        this._displaySecond = remainSecond;
        /** 仅限时任务追加红色倒计时 */
        const countdownText = remainSecond === -1 ? '' : `<color=#FF0000>（${Math.floor(remainSecond / 60)}:${String(remainSecond % 60).padStart(2, '0')}）</color>`;
        this._text.string = this._quest.objectiveType === 'endlessKills'
            ? `<b><color=#FFF9E6>${this._quest.description}</color><color=#FFDA48>（${count}）</color></b>`
            : `<b><color=#FFF9E6>${this._quest.description} </color><color=#FFDA48>${count}/${this._quest.targetCount}</color>${countdownText}</b>`;
    }
}

