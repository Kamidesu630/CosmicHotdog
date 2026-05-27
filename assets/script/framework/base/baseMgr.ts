import { _decorator, Component, Node } from 'cc';
import app from '../../app';
const { ccclass, property } = _decorator;

@ccclass('BaseMgr')
export class BaseMgr extends Component {
    _compName:string = "";

    onDestroy(){
        app.notification.targetOff(this);
    }

    /**
     * 组件脚本类名（ EventHander经常需要用到
     */
    get compName(){
        if(this._compName.length == 0){
            this._compName = this.name.substring(this.name.indexOf("<") + 1, this.name.length - 1)
        }        
        return this._compName
    }
}


