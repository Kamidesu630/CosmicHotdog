import { _decorator, Animation, CCString, Component, instantiate, math, Node, Prefab, Quat, SkeletalAnimation, sp, Vec2, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { CommonStats } from './../commonStats';
import { AIBrain } from './../AIBrain';
import { UnitType } from '../../common/unitType';
import { HeroStats } from '../../hero/heroStats';
import { Building } from '../../common/building';
import { BulletScript } from '../../common/bulletScript';
import { AIBrain_boss } from './../AIBrain_boss';
import { MageBrain } from './mageBrain';
import { MageController } from './mageController';
import { LightningStorm } from '../../skill/lightningStorm';
import { FirestormStorm } from '../../skill/firestormStorm';
import { IcicleStorm } from '../../skill/icicleStorm';
import { TornadoStorm } from '../../skill/tornadoStorm';
import { MageAnimation } from './mageAnimation';

const { ccclass, property } = _decorator;

@ccclass('SkillAnimation')
export class SkillAnimation extends BaseWindow {
    /**法师动画脚本*/
    public AnimationScript: MageAnimation = null;
    /**技能释放动画组件*/
    public SkillAnimation: Animation = null;
    constructor(){
        super();
    }


    /**
    * @description: 初始化，由框架自动调用
    */
    public initUI(arrowCount?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        this.SkillAnimation = this.node.getComponent(Animation);
    }
    /**播放施法动画*/
    public playSkillAnimation() {
        this.SkillAnimation.play();
    }

    //监听技能释放
    public castSkill() {
        this.AnimationScript.releaseSpell();
    }


}


