import { _decorator, Animation, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass, property } = _decorator;

@ccclass('bulletBase')
export class bulletBase extends BaseWindow {
    /**对象池键名*/
    public poolKey: string = '';

    /**飞行距离*/
    public flyDistance: number = 0;

    /**弹丸伤害*/
    public attack: number;

    /**弹丸暴击率*/
    public critRate: number;

    /**弹丸暴击伤害*/
    public critDamage: number;

    /**弹丸飞行速度*/
    public flySpeed: number;

    /**伤害范围*/
    public damageRange: number;

    /**缓存飞行动画组件*/
    public flyAnim: Animation = null;

    /**缓存爆炸动画组件*/
    public boomAnim: Animation = null;

    /**是否初始化*/
    public isInit: boolean = false;

} 
