import { _decorator, Component, Node, native, sys, error, warn, log } from 'cc';
import { BUILD, JSB } from 'cc/env';
import app from '../../app';
import { BaseMgr } from '../base/baseMgr';

enum ELogType{
    DEBUG = 1,
    ERROR = 2,
    WARNING = 3,
    INFO = 4,
    NET = 5
}

export class LogMgr extends BaseMgr {
    constructor(){
        super();
    }

    i(msg:string, target:any){
        this.log(msg, target, ELogType.DEBUG);
    }

    d(msg:string, target:any) {
        this.log(msg, target, ELogType.DEBUG);      
    }

    w(msg:string, target:any) {
        this.log(msg, target, ELogType.WARNING);      
    }

    report(msg:string, target:any){
        this.log(msg, target, ELogType.DEBUG, true);      
    }
    reportErr(msg:string, target:any){
        this.log(msg, target, ELogType.ERROR, true);      
    }
    
    e(msg:string, target:any) {
        this.log(msg, target, ELogType.ERROR);
    }

    info(msg:string, target:any){
        this.log(msg, target, ELogType.INFO);
    }

    //鍙兘浼氬瓨鍦ㄩ敊璇殑鎵撳嵃娑堟伅
    error(msg:string, target:any){
        this.log(msg, target, ELogType.ERROR);
    }

    //缃戠粶鎺ユ敹妯″潡鐨勬墦鍗版秷鎭?
    net(msg:string, target:any){
        this.log(msg, target, ELogType.NET);
    }

    private log(msg:string, target:any, logType:ELogType, isReport = false){
        const date = new Date();
        const time = date.toTimeString().substring(0, 8) + '.' + date.getMilliseconds();
        // const uid = app.userModel.getAccountId();
        const uid = 0;
        let targetName = "unknown";
        let targetId = "";
        if(typeof target == "string"){
            targetName = target;
        }
        else if(target instanceof Component){
            targetName = target.constructor.name;
            if(target){
                targetName = target.name;
            }
            targetId = target._id ? `<id=${target._id}>` : "";
        }else{
            targetName = target.constructor.name;
            if(target.TAG){
                targetName = target.TAG
            }
        }

        let logStrArr:any[] = [];
        if(uid && uid > 0){
            logStrArr = ["accId@", uid, ","]
        }
        if(JSB){
            // logStrArr = logStrArr.concat(["ver:", app.userModel.updateVersion, ","])
        }        
        let logStrTailArr = [targetName, ",",targetId," ", time, ' Log:', msg];
        const logStr = logStrArr.concat(logStrTailArr).join("")

        if(JSB && BUILD && isReport){
            let logCmd = "logD" ;
            switch(logType){
                case ELogType.ERROR:
                    logCmd = "logE";
                break;
                case ELogType.NET:
                    logCmd = "logN";
                break;
            }
        }else{
            switch(logType){
                case ELogType.ERROR:
                    if(sys.isBrowser){
                        console.error(logStr)
                    }else{
                        error(logStr);
                    } 
                break;
                case ELogType.WARNING:
                    if(sys.isBrowser){
                        console.warn(logStr)
                    }else{
                        warn(logStr);
                    }
                break;
                case ELogType.INFO:
                    if(sys.isBrowser){
                        console.info(logStr)
                    }else{
                        log(logStr);
                    }
                break;
                default:
                    if(sys.isBrowser){
                        console.log(logStr)
                    }else{
                        log(logStr);
                    }                    
                break
            }
        }
        return 
    }

    //璀﹀憡鏃ュ織
    warn(msg:string, target:any){
        this.log(msg, target, ELogType.WARNING);
    }
}
