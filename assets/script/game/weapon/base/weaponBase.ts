import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';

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

    /**暴击率*/
    critRate: number;
    /**暴击伤害*/
    critDamage: number;

    /**弹丸数量*/
    bulletNum: number;

    /**弹丸数据*/
    bulletData: any = {};

    /**冷却时间*/
    cooldown: number;

    /**当前冷却时间*/
    _time: number = 0;

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    public initUI(data?: any) {
        super.initUI();
        this._registerPauseListener();
    }

    public update(dt: number) {
        if (this._isPaused) {
            return;
        }
        this.updateAttackCooldown(dt);
        this.onWeaponUpdate(dt);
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

    /** 注册暂停事件 */
    private _registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            return;
        }
        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this._onGameStart, this);
        this._isPauseListenerRegistered = true;
    }

    /** 游戏暂停 */
    private _onGamePause() {
        this._isPaused = true;
    }

    /** 游戏恢复 */
    private _onGameStart() {
        this._isPaused = false;
    }

    /**是否可攻击*/
    public get isAttackable(): boolean {
        return this._time <= 0;
    }

    /**攻击进入冷却*/
    public attackCooldown(attackInterval: number = this.attackInterval) {
        this._time = attackInterval;
    }

    /** 武器运行时更新钩子 */
    protected onWeaponUpdate(dt: number) {}
} 
