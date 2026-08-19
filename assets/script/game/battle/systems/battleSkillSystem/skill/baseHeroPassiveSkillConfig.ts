import { _decorator } from 'cc';
import app from '../../../../../app';
import { AppEventType } from '../../../../../appEventType';
import { BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass, property } = _decorator;

/** 英雄被动技能基类，统一 HUD 展示配置 */
@ccclass('BaseHeroPassiveSkillConfig')
export abstract class BaseHeroPassiveSkillConfig extends BaseAutoSkillConfig {
    /** 是否显示被动技能进度条 */
    @property({
        displayName: '显示进度条',
        tooltip: '勾选后，HUD 被动技能按钮显示该技能的自定义进度',
    })
    public configEnablePassiveSkillProgress: boolean = false;

    /** 获取 HUD 被动技能进度 */
    public getPassiveSkillHudProgress() {
        return 0;
    }

    /** 通知 HUD 刷新被动技能进度 */
    protected notifyPassiveSkillHudProgressChanged(skillSource: BattleSkillSourceRuntime) {
        app.notification.emit(AppEventType.UPDATE_HERO_PASSIVE_SKILL_PROGRESS_EVENT, skillSource.skillId);
    }
}
