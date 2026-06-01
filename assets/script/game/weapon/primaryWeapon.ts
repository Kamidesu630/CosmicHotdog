import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { WeaponBase } from './base/weaponBase';
import app from '../../app';

const { ccclass, property } = _decorator;

@ccclass('PrimaryWeapon')
export class PrimaryWeapon extends WeaponBase {
    /**目标*/
    public target: Node = null;

    /**是否正在使用*/
    public isUsing: boolean = false;

    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this._initializeWeapon();
    }

    /**初始化武器数值*/
    private _initializeWeapon() {
        const weaponData:any = app.dataConfig.getTable('weaponData');
        this.weaponData = weaponData[String(1)];

        this.attack = this.weaponData.attack;
        this.attackInterval = this.weaponData.attackInterval;
        this.attackRange = this.weaponData.attackRange;
        this.bulletNum = this.weaponData.bulletNum;
        
        const bulletData:any = app.dataConfig.getTable('bulletData');
        this.bulletData = bulletData[String(this.weaponData.bulletId)];
    }

} 