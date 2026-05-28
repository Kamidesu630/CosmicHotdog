import { Camera, Node, NodePool, Vec3 } from "cc";
import app from "../app";
import { AppEventType } from "../appEventType";
import { PathfindingSystems } from "../game/battle/systems/pathfindingSystems";

export class CombatData{
    /**摇杆数据*/
    private _joystickData:{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3} = {
        joystickDir:new Vec3(),
        joystickAngle:0,
        joystickRawDir:new Vec3()
    }

    /**设置方向盘数据*/
    set joystickData(val:{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3}){
        this._joystickData = val;
    }
    /**获取方向盘数据*/
    get joystickData():{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3}{
        return this._joystickData;
    }

    /**触摸坐标*/
    private _touchPos:Vec3 = new Vec3();
    /**设置触摸坐标*/
    set touchPos(val:Vec3) {
        this._touchPos = val;
    }
    /**获取触摸坐标*/
    get touchPos(){
        return this._touchPos;
    }


    /**角色数据 速度 世界坐标 角色生死状态 武器 角色节点 移动状态*/
    private _heroData:{
        speed:number,
        WorldPosition:Vec3,
        status:boolean,
        weapon:any,
        node:Node,
        moveStatus:boolean,
    } = {
        speed:1,
        WorldPosition:new Vec3(),
        status:true,
        weapon:null,
        node:null,
        moveStatus:false
    };


    /**设置角色数据 速度 世界坐标 角色状态 武器 角色节点 武器挂点 移动状态*/
    set heroData(val:{
        speed:number,
        WorldPosition:Vec3,
        status:boolean,
        weapon:any,
        node:Node,
        moveStatus:boolean
    }){
        this._heroData = val;
    }

    /**获取角色数据 速度 世界坐标 角色状态 武器 角色节点 武器挂点 移动状态*/
    get heroData():{
        speed:number,
        WorldPosition:Vec3,
        status:boolean,
        weapon:any,
        node:Node,
        moveStatus:boolean
    }{
        return this._heroData;
    }

    /** 寻路系统 */
    private _mapPathfindingSystems:PathfindingSystems = null;
    /** 设置寻路系统 */
    public set mapPathfindingSystems(val:PathfindingSystems){ 
        this._mapPathfindingSystems = val;
    }
    /** 获取寻路系统 */
    public get mapPathfindingSystems():PathfindingSystems{
        return this._mapPathfindingSystems;
    }


}