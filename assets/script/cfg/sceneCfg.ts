import { Constructor } from "cc";

interface SceneCfgCellType  {
    "mainViewPrefabPath": string,
    "bundleName": string,
    "scriptClass": Constructor | string
    "mainViewEvent":string
}

export class SceneCfgCellInfo{
    private _mainViewPrefabPath:string
    private _bundleName:string
    private _scriptClass:Constructor | string
    private _mainViewEvent:string
    constructor(params:SceneCfgCellType){
        this._mainViewPrefabPath = params.mainViewPrefabPath;
        this._bundleName = params.bundleName;
        this._scriptClass = params.scriptClass;
        this._mainViewEvent = params.mainViewEvent;
    }
    get mainViewPrefabPath(){ return this._mainViewPrefabPath}
    get bundleName(){ return this._bundleName}
    get scriptClass(){ return this._scriptClass}
    /**
     * @deprecated
     */    
    get mainViewEvent(){ return this._mainViewEvent; }
    get eventType() {return this._mainViewEvent; }
}

export class sceneCfg{
    //场景配置表案例
    // static readonly loginScene: SceneCfgCellType =  new SceneCfgCellInfo({
    //     "mainViewPrefabPath":"prefab/loginMainView",
    //     "bundleName":"login",
    //     "scriptClass":"AppBoot",
    //     "mainViewEvent":EventType.UI_LOGIN_MAIN_VIEW
    // })
}
