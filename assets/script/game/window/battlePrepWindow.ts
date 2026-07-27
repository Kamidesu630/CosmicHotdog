import { _decorator, instantiate, Label, Node } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

interface MapDataRow {
    /** 地图显示名称 */
    name: string;
}

@ccclass('battlePrepWindow')
export class BattlePrepWindow extends BaseWindow {
    /** 按钮防重复点击时间戳 */
    private _buttonClickTimeMap: { [buttonKey: string]: number } = Object.create(null);

    /** 按钮防重复点击间隔毫秒 */
    private readonly _repeatClickIntervalMs: number = 300;

    /** 当前选中的地图编号 */
    private _selectedMapId: number = 1;

    /** 当前选中的难度节点 */
    private _selectedLevelNode: Node = null;

    constructor() {
        super();
        this.views['btnReady'] = null;
        this.views['btnBack'] = null;
        this.views['sceleLevel'] = null;

    }

    public initUI(data?: any): void {
        super.initUI();
        this.initLevelList();
        this.addListener();
    }

    public addListener() {
        this.bindClickEvent(this.views["btnBack"].getChildByName('btn'),this.onClickHome);
        this.bindClickEvent(this.views["btnReady"].getChildByName('btn'),this.startGame);
    }

    /** 初始化难度列表 */
    private initLevelList() {
        /** 难度列表内容节点 */
        const contentNode = this.views['sceleLevel']
            .getChildByName('levelList')
            .getChildByName('view')
            .getChildByName('content');
        /** 难度节点模板 */
        const levelTemplateNode = contentNode.getChildByName('level');
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 地图编号列表 */
        const mapIdList = Object.keys(mapDataTable)
            .map((mapIdKey) => Number(mapIdKey))
            .sort((leftMapId, rightMapId) => leftMapId - rightMapId);

        if (mapIdList.length === 0) {
            throw new Error('[BattlePrepWindow] 地图配置为空，无法初始化难度列表');
        }

        levelTemplateNode.active = false;
        this._selectedMapId = mapIdList.includes(app.combatData.mapId)
            ? app.combatData.mapId
            : mapIdList[0];

        for (let i = 0; i < mapIdList.length; i++) {
            /** 当前地图编号 */
            const mapId = mapIdList[i];
            /** 当前难度节点 */
            const levelNode = instantiate(levelTemplateNode);
            /** 难度文本组件 */
            const levelLabel = levelNode.getChildByName('txt').getComponent(Label);

            levelNode.active = true;
            levelLabel.string = String(mapId);
            contentNode.addChild(levelNode);
            this.bindClickEvent(levelNode, () => {
                this.selectLevel(mapId, levelNode);
            });

            if (mapId === this._selectedMapId) {
                this.selectLevel(mapId, levelNode);
            }
        }
    }

    /** 选择指定难度 */
    private selectLevel(mapId: number, levelNode: Node) {
        if (this._selectedLevelNode !== null) {
            this._selectedLevelNode.getChildByName('scele').active = false;
        }

        this._selectedMapId = mapId;
        this._selectedLevelNode = levelNode;
        levelNode.getChildByName('scele').active = true;
    }

    /**返回界面*/
    public onClickHome() {
        if (!this.consumeOpenActionClick('btnBack')) {
            return;
        }
        this.closeSelf();
    }

    /**启动游戏*/
    public startGame() {
        if (!this.consumeOpenActionClick('btnReady')) {
            return;
        }
        app.combatData.mapId = this._selectedMapId;
        app.notification.emit(AppEventType.GAME_BATTLE_WINDOW);
        this.closeSelf();
    }

    /** 消耗一次打开类按钮点击 */
    private consumeOpenActionClick(buttonKey: string) {
        /** 当前时间戳 */
        const nowTime = Date.now();
        /** 上一次点击时间戳 */
        const lastClickTime = this._buttonClickTimeMap[buttonKey];
        if (typeof lastClickTime === 'number') {
            if (nowTime - lastClickTime < this._repeatClickIntervalMs) {
                return false;
            }
        }
        this._buttonClickTimeMap[buttonKey] = nowTime;
        return true;
    }

}
