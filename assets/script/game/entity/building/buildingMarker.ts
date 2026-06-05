import { _decorator, Component, Node } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('BuildingMarker')
export class BuildingMarker extends Component {

    /** 建筑ID（对应配置表ID） */
    @property({
        displayName: '建筑ID',
        tooltip: '对应建筑配置表ID，例如：1001=小木屋，1002=商店，1003=医院'
    })
    public buildingId: number = 1001;

} 