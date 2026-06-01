import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass, property } = _decorator;

@ccclass('WeaponBase')
export class WeaponBase extends BaseWindow {
    /**武器基础数据*/
    weaponData: any = {};

    /**攻击力*/
    attack: number;

    /**攻击距离*/
    attackRange: number;
    
    /**攻击间隔*/
    attackInterval: number;

    /**弹丸数量*/
    bulletNum: number;

    /**弹丸数据*/
    bulletData: any = {};

    /**冷却时间*/
    cooldown: number;

    /**当前冷却时间*/
    _time: number = 0;
    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
    }

    public update(dt: number) {
        this.updateAttackCooldown(dt);
    }

     /**
     * 更新攻击冷却（无论是否在战斗状态都持续冷却）
     */
    private updateAttackCooldown(dt: number) {

        this._time -= dt;
        if (this._time < 0) {
            this._time = 0; // 避免冷却时间变成负数
        }
    }

    /**是否可攻击*/
    public get isAttackable(): boolean {
        return this._time <= 0;
    }

    /**攻击进入冷却*/
    public attackCooldown() {
        this._time = this.attackInterval;
    }
} 