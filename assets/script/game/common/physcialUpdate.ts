import type { LobbyPage } from "../window/lobbyPage";
import { _decorator } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { RewardAdType } from '../window/rewardAdPopUpWindow';
const { ccclass } = _decorator;


@ccclass('PhyscialUpdate')
export class PhyscialUpdate extends BaseWindow {

    /** 大厅体力入口和倒计时 */
    private page: LobbyPage;

    /** 体力秒级调度回调 */
    private readonly _physicalTickCallback = this.refreshPhysicalDisplay.bind(this);

    public initUI(data: { page: LobbyPage }) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data: { page: LobbyPage }) {
        this.page = data.page;
        this.page.click(16, () => this.openPhysicalRewardWindow());
        app.notification.on(AppEventType.GAME_UPDATE_PHYSICAL, this.refreshPhysicalDisplay, this);
        app.timeMgr.registerSecondTick(this._physicalTickCallback);
    }

    protected onDestroy() {
        app.timeMgr.unregisterSecondTick(this._physicalTickCallback);
        super.onDestroy();
    }

    /** 打开体力奖励弹窗 */
    private openPhysicalRewardWindow() {
        app.uiMgr.showUniqueWindow(AppEventType.GAME_GET_PHYSICAL_WINDOW, {
            rewardType: RewardAdType.PHYSICAL,
        });
    }

    /** 按当前时间刷新体力数据与展示 */
    private refreshPhysicalDisplay() {
        /** 体力恢复间隔秒数 */
        const physicalRecoverIntervalSec = app.gameRulesConfig.staminaRecoveryInterval;
        /** 当前体力数据 */
        const physicalData = app.userModel.physical;
        /** 最大体力值 */
        const maxPhysical = Math.max(0, physicalData.maxPhysical | 0);
        /** 当前体力值 */
        const currentPhysical = Math.max(0, physicalData.physical | 0);
        /** 当前秒级时间戳 */
        const nowSecond = Math.floor(Date.now() / 1000);
        /** 上次体力恢复时间戳 */
        const lastRecoverTime = Math.floor(physicalData.time | 0);

        if (currentPhysical < maxPhysical && (lastRecoverTime <= 0 || lastRecoverTime > nowSecond)) {
            app.userModel.physical = {
                physical: currentPhysical,
                maxPhysical,
                time: nowSecond,
            };
            return;
        }

        if (currentPhysical < maxPhysical && nowSecond > lastRecoverTime) {
            /** 已经过的恢复秒数 */
            const elapsedSecond = nowSecond - lastRecoverTime;
            /** 可恢复的体力数量 */
            const recoverCount = Math.floor(elapsedSecond / physicalRecoverIntervalSec);
            if (recoverCount > 0) {
                /** 恢复后的体力值 */
                const nextPhysical = Math.min(maxPhysical, currentPhysical + recoverCount);
                /** 恢复后的时间戳 */
                const nextRecoverTime = nextPhysical >= maxPhysical
                    ? nowSecond
                    : lastRecoverTime + recoverCount * physicalRecoverIntervalSec;
                app.userModel.physical = {
                    physical: nextPhysical,
                    maxPhysical,
                    time: nextRecoverTime,
                };
                return;
            }
        }

        this.updatePhysicalText(currentPhysical, maxPhysical);
        this.updatePhysicalTimeText(currentPhysical, maxPhysical, lastRecoverTime, nowSecond, physicalRecoverIntervalSec);
    }

    /** 更新体力数量文本 */
    private updatePhysicalText(currentPhysical: number, maxPhysical: number) {
        this.page.text(15, currentPhysical + '/' + maxPhysical);
    }

    /** 更新体力恢复时间文本 */
    private updatePhysicalTimeText(currentPhysical: number, maxPhysical: number, lastRecoverTime: number, nowSecond: number, physicalRecoverIntervalSec: number) {
        if (currentPhysical >= maxPhysical) {
            this.page.text(17, '已满');
            return;
        }
        /** 本轮恢复已经经过的秒数 */
        const passedSecond = Math.max(0, nowSecond - lastRecoverTime) % physicalRecoverIntervalSec;
        /** 距离下一点体力恢复的秒数 */
        const remainSecond = physicalRecoverIntervalSec - passedSecond;
        this.page.text(17, this.formatPhysicalTime(remainSecond));
    }

    /** 格式化体力恢复倒计时 */
    private formatPhysicalTime(totalSecond: number) {
        /** 倒计时安全秒数 */
        const safeSecond = Math.max(0, totalSecond | 0);
        /** 分钟数 */
        const minute = Math.floor(safeSecond / 60);
        /** 秒数 */
        const second = safeSecond % 60;
        /** 分钟文本 */
        const minuteText = minute < 10 ? `0${minute}` : `${minute}`;
        /** 秒数文本 */
        const secondText = second < 10 ? `0${second}` : `${second}`;
        return `${minuteText}:${secondText}`;
    }
}
