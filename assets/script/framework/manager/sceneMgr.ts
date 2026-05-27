import { _decorator, Component, Node, assetManager, AssetManager, director } from 'cc';
import { DEBUG } from 'cc/env';
import app from '../../app';
import { BaseMgr } from '../base/baseMgr';

export class SceneMgr extends BaseMgr {

    safeLoadBundle(bundleName:string, onComplete:(bundle:AssetManager.Bundle) => void){
        let bundle = assetManager.getBundle(bundleName);
        if(bundle){
            if(DEBUG){
                app.logMgr.i(`bundle has been loaded => ${bundleName}`, this);
            }            
            onComplete(bundle);
        }else{
            if(DEBUG){
                app.logMgr.i(`bundle has not been loaded, began to load => ${bundleName}`, this);
            }
            assetManager.loadBundle(bundleName, (error, bundle)=>{
                if(error){
                    app.logMgr.error("bundle load error", this);
                    return;
                }
                app.logMgr.i(`bundle load success  =>  ${bundleName}`, this);
                onComplete(bundle);
            })
        }
    }
}