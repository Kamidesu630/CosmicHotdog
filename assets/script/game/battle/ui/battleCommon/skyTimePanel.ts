import { _decorator, Label, Node } from 'cc';
import app from '../../../../app';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 天幕时间面板初始化数据 */
export interface SkyTimePanelInitData {
    /** 当前关卡完整倒计时秒数 */
    totalBattleSecond: number;
    /** 当前地图是否为白天 */
    daytime: boolean;
}

/** 天幕虚拟时间面板 */
@ccclass('SkyTimePanel')
export class SkyTimePanel extends BaseWindow {
    /** 一天包含的分钟数 */
    private readonly _dayMinuteCount: number = 24 * 60;

    /** 虚拟时间起始分钟 */
    private _startVirtualMinute: number = 0;

    /** 虚拟时间结束分钟 */
    private _endVirtualMinute: number = 0;

    /** 虚拟时间刷新间隔分钟 */
    private readonly _virtualMinuteStep: number = 5;

    /** 当前关卡完整倒计时秒数 */
    private _totalBattleSecond: number = 0;

    /** 当前显示的虚拟时间刻度 */
    private _displayVirtualStep: number = -1;

    /** 虚拟时间文本组件 */
    private _timeText: Label = null;

    /** 天幕旋转节点 */
    private _skyNode: Node = null;

    constructor() {
        super();
        this.views['sky'] = null;
        this.views['txt'] = null;
    }

    public initUI(data: SkyTimePanelInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化天幕虚拟时间 */
    private addListener(data: SkyTimePanelInitData) {
        if (!Number.isFinite(data.totalBattleSecond) || data.totalBattleSecond <= 0) {
            throw new Error(`[SkyTimePanel] 关卡完整倒计时非法: totalBattleSecond=${data.totalBattleSecond}`);
        }
        if (typeof data.daytime !== 'boolean') {
            throw new Error(`[SkyTimePanel] 地图昼夜配置非法: daytime=${data.daytime}`);
        }
        this._totalBattleSecond = data.totalBattleSecond;
        this._startVirtualMinute = data.daytime ? 10 * 60 : 22 * 60;
        this._endVirtualMinute = data.daytime ? 18 * 60 : 30 * 60;
        this._displayVirtualStep = -1;
        this._timeText = this.views['txt'].getComponent(Label);
        this._skyNode = this.views['sky'];
        this.refreshVirtualTime();
    }

    protected update() {
        this.refreshVirtualTime();
    }

    /** 按真实倒计时刷新虚拟时间与天幕角度 */
    private refreshVirtualTime() {
        /** 已经过的真实战斗秒数 */
        const elapsedBattleSecond = this._totalBattleSecond - app.combatData.battleRemainTime;
        /** 虚拟时间总跨度分钟 */
        const virtualDurationMinute = this._endVirtualMinute - this._startVirtualMinute;
        /** 当前战斗进度 */
        const battleProgress = Math.min(1, Math.max(0, elapsedBattleSecond / this._totalBattleSecond));
        /** 当前连续虚拟时间分钟 */
        const continuousVirtualMinute = this._startVirtualMinute + battleProgress * virtualDurationMinute;
        this.refreshSkyRotation(continuousVirtualMinute);

        /** 虚拟时间刻度总数 */
        const totalVirtualStep = virtualDurationMinute / this._virtualMinuteStep;
        /** 当前虚拟时间刻度 */
        const currentVirtualStep = Math.floor(battleProgress * totalVirtualStep);
        if (currentVirtualStep === this._displayVirtualStep) {
            return;
        }

        this._displayVirtualStep = currentVirtualStep;
        const currentVirtualMinute = this._startVirtualMinute + currentVirtualStep * this._virtualMinuteStep;
        this.refreshTimeText(currentVirtualMinute);
    }

    /** 刷新虚拟时间文本 */
    private refreshTimeText(virtualMinute: number) {
        const displayMinute = virtualMinute % this._dayMinuteCount;
        const hour = Math.floor(displayMinute / 60);
        const minute = displayMinute % 60;
        this._timeText.string = `${this.formatTimeNumber(hour)}:${this.formatTimeNumber(minute)}`;
    }

    /** 刷新天幕旋转角度，零点对应零度 */
    private refreshSkyRotation(virtualMinute: number) {
        const rotationAngle = virtualMinute / this._dayMinuteCount * 360;
        this._skyNode.setRotationFromEuler(0, 0, rotationAngle);
    }

    /** 格式化双位时间数字 */
    private formatTimeNumber(value: number) {
        if (value >= 10) {
            return `${value}`;
        }
        return `0${value}`;
    }
}
