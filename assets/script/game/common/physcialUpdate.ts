import { _decorator, Animation, ParticleSystem2D } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass } = _decorator;


@ccclass('PhyscialUpdate')
export class PhyscialUpdate extends BaseWindow {

    constructor() {
        super();
        this.views['txt'] = null;
        this.views['time'] = null;
        this.views['btn'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    private addListener() {
    }

}
