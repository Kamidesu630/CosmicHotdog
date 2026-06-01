import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { WeaponBase } from './base/weaponBase';

const { ccclass, property } = _decorator;

@ccclass('PrimaryWeapon')
export class PrimaryWeapon extends WeaponBase {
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