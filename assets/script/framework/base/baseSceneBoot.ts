import { _decorator, Component, Node, AssetManager, log } from 'cc';
import { DEV } from 'cc/env';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass, property } = _decorator;

@ccclass('BaseSceneBoot')
export abstract class BaseSceneBoot extends Component {

    onStartLoad(bundle:AssetManager.Bundle){
        this.onPreloadAssets(bundle);
    }

    /**预加载资源 */
    onPreloadAssets(bundle:AssetManager.Bundle, toLoadArray?:string[]){
        console.log(this.name,`onPreloadAssets, toLoadArray:${toLoadArray?.length}`);
        let preAssets:string[] = toLoadArray || [];
        bundle.load(
            preAssets,
            (finished: number, total: number, item: AssetManager.RequestItem)=>{
                this.onLoadProgress(finished, total);
            },
            (error,assets:any)=>{
                if(error){
                    //app.logMgr.error(`onPreloadAssets 加载失败:${error}`, this);
                    log(`onPreloadAssets 加载失败:${error}`, this);
                    return;
                }
                if(DEV){
                    //app.logMgr.i("onPreloadAssets assets: " + assets.length , this);
                    log("onPreloadAssets assets: " + assets.length , this);
                }
                this.onLoadComplete(assets);
            }
        );
    }

    onLoadProgress(finished: number, total: number){
        app.notification.emit(AppEventType.MSG_UPDATE_LOADING_PROGRESS, total, finished);
        // console.log(this.name, `onLoadProgress finished :${finished} , total: ${total}`);
    }

    //加载完成时执行
    abstract onLoadComplete(assets:any):any
}


