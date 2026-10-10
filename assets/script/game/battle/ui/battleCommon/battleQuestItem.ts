import { _decorator, RichText } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import type { BattleQuestRow } from './battleQuestPanel';
const { ccclass } = _decorator;

/** 单条任务显示参数 */
interface BattleQuestItemData {
    /** 任务配置 */
    quest: BattleQuestRow;
    /** 已完成次数 */
    count: number;
}

/** 局内任务列表项 */
@ccclass('BattleQuestItem')
export class BattleQuestItem extends BaseWindow {
    /** 任务富文本组件 */
    private _text: RichText;
    /** 当前任务配置 */
    private _quest: BattleQuestRow;

    constructor() {
        super();
        this.views['questText'] = null;
    }

    public initUI(data: BattleQuestItemData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存文本并显示初始进度 */
    private addListener(data: BattleQuestItemData) {
        this._text = this.views['questText'].getComponent(RichText);
        this._quest = data.quest;
        this.refreshProgress(data.count);
    }

    /** 仅在任务进度变化时刷新显示 */
    public refreshProgress(count: number) {
        this._text.string = `<b><color=#FFFFFF>${this._quest.description} </color><color=#FFB800>${count}/${this._quest.targetCount}</color></b>`;
    }
}

