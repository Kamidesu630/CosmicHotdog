import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass, property } = _decorator;

@ccclass('bulletBase')
export class bulletBase extends BaseWindow {
    /**飞行距离*/
    public flyDistance: number = 0;

    /**弹丸伤害*/
    public attack: number;

    /**弹丸飞行速度*/
    public flySpeed: number;

    /**伤害范围*/
    public damageRange: number;

    /**bu*/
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