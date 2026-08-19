import { _decorator } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
const { ccclass, property } = _decorator;

@ccclass('BuildingMarker')
export class BuildingMarker extends BaseWindow {

    /** 建筑ID（对应配置表ID） */
    @property({
        displayName: '建筑ID',
        tooltip: '对应建筑配置表ID，例如：1001=小木屋，1002=商店，1003=医院'
    })
    public buildingId: number = 1001;

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 初始化建筑标记 */
    private addListener() {
    }

}
