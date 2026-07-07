import { _decorator, Component, Node, tween, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass, property } = _decorator;

@ccclass('CameraJitterAni')
export class CameraJitterAni extends BaseWindow {
    shakeDuration: number = 0.5;

    shakeStrength: number = 30;

    private originalPosition: Vec3 = new Vec3();
    constructor(){
        super();

    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    public addListener(){
        this.originalPosition = this.node.position.clone();
    }

    public shake() {
        const shakeTimes = Math.floor(this.shakeDuration / 0.05);
        let sequence = tween(this.node);
        for (let i = 0; i < shakeTimes; i++) {
            const offsetX = (Math.random() - 0.5) * this.shakeStrength;
            const offsetY = (Math.random() - 0.5) * this.shakeStrength;
            sequence = sequence
                .to(0.025, { position: this.originalPosition.clone().add(new Vec3(offsetX, offsetY, 0)) })
                .to(0.025, { position: this.originalPosition });
        }
        sequence.start();
    }
}


