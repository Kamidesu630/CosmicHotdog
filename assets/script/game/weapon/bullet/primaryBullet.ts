import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { bulletBase } from '../base/bulletBase';

const { ccclass, property } = _decorator;

@ccclass('PrimaryBullet')
export class PrimaryBullet extends bulletBase {
    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
    }

} 