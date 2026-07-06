import { _decorator, Component, EventTouch, input, Node, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';

const { ccclass, property } = _decorator;

@ccclass('JoystickFollow')
export class JoystickFollow extends BaseWindow {
    /**
     * JoystickFollow - 跟随触点摇杆
     *
     * 用途
     * - 在触点位置动态显示摇杆，输出方向与力度；
     * - 适用于大范围自由触发的摇杆交互。
     */
    
    //摇杆主节点
    joystickMain: Node;
    //触摸屏
    touchScreen: Node;
    
    //摇杆指向方向 归一化移动单位向量
    moveDir:Vec3;

    //摇杆指向方向
    joystickAngle: number;

    /**游戏结束*/
    gameOverBoolean: boolean = false;

    constructor(){
        super();
        this.views["StickBg"] = null;
    }

    /**缓存 UITransform*/
    private _joystickMainUITrans: UITransform = null;

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }
    public addListener(){
        this.touchScreen = this.node.getChildByName("joyStick");
        this.touchScreen.on(Node.EventType.TOUCH_START, this.touchStart, this);
        this.touchScreen.on(Node.EventType.TOUCH_MOVE, this.touchMove, this);
        this.touchScreen.on(Node.EventType.TOUCH_END, this.touchEnd, this);

        // 游戏暂停时，立刻清空一次当前摇杆输入
        app.notification.on(AppEventType.GAME_PAUSE, this.touchEnd, this);
        app.notification.on(AppEventType.TOGGLE_JOYSTICK_TOUCH_LAYER_EVENT, this.toggleTouchLayer, this);

        this.joystickMain = this.views["StickBg"];
        this.joystickMain.active = false;
        this._joystickMainUITrans = this.joystickMain.getComponent(UITransform)!;
    }


    update(deltaTime: number) {
    }

    //触摸点击
    touchStart(event) {
        //显示摇杆
        this.joystickMain.active = true;
        //获取触摸坐标
        let touchPos = event.getUILocation();
        //触摸坐标转化Vec3坐标
        let touchWorldPos = new Vec3(touchPos.x, touchPos.y, 0);

        app.commonModel.touchPos = touchWorldPos;
        
        //设置摇杆世界坐标
        this.joystickMain.setWorldPosition(touchWorldPos);
    }

    touchMove(event: EventTouch) {
        if(this.gameOverBoolean)return;
        
        const joystickBall = this.joystickMain.getChildByName("Thumbnail");
        const joystickGlow = this.joystickMain.getChildByName("joystickGlow");
    
        // 1. 获取触摸在屏幕上的坐标并转换到本地坐标
        const touchPos = event.getUILocation();
        const touchWorldPos = new Vec3(touchPos.x, touchPos.y, 0);
        const uiTrans = this._joystickMainUITrans || this.joystickMain.getComponent(UITransform)!;
        let dir = uiTrans.convertToNodeSpaceAR(touchWorldPos);
    
        // 2. 计算摇杆半径并 clamp 触摸位置
        const radius = uiTrans.width * 0.5;
        let distance = dir.length();
        if (distance > radius) {
            dir.normalize().multiplyScalar(radius);
            distance = radius;
        }
    
        // 3. 单位方向 & 力度归一化（0~1）
        const dirNorm = dir.clone().normalize();
        const strength = distance / radius;
    
        // 4. 计算角度并旋转摇杆球
        const radians = Math.atan2(dir.y, dir.x);
        this.joystickAngle = radians * 180 / Math.PI - 90;
        joystickBall.angle = this.joystickAngle;
    
        // 5. 存储到全局模型
        app.combatData.joystickData = {
            joystickDir: dirNorm,                          // 归一化方向
            joystickRawDir: dirNorm.multiplyScalar(strength), // 含力度的方向
            joystickAngle: this.joystickAngle
        };
    
        // 6. 更新摇杆球位置
        joystickBall.setPosition(dir);
    
        // 7. 控制光圈指示方向（可选）
        if (joystickGlow) {
            joystickGlow.active = true;
            joystickGlow.angle = this.joystickAngle;
        }
    }
    

    //触摸松开
    touchEnd(event) {
        //初始化
        this.joystickMain.active = false;
        let joystickBall = this.joystickMain.getChildByName("Thumbnail");
        let joystickGlow = this.joystickMain.getChildByName("joystickGlow");

        joystickBall.angle = 0;
        joystickBall.setWorldPosition(this.joystickMain.getWorldPosition());
        app.combatData.joystickData.joystickDir = Vec3.ZERO;
        app.combatData.joystickData.joystickRawDir = Vec3.ZERO;

        app.combatData.touchPos = Vec3.ZERO;

        if(joystickGlow){
            joystickGlow.angle = 0;
            joystickGlow.active = false;
        }
    }

    /** 控制摇杆触摸层显隐 */
    private toggleTouchLayer(visible: boolean) {
        this.touchEnd(null);
        this.touchScreen.active = visible;
    }

    protected onDestroy() {
        app.notification.off(AppEventType.GAME_PAUSE, this.touchEnd, this);
        app.notification.off(AppEventType.TOGGLE_JOYSTICK_TOUCH_LAYER_EVENT, this.toggleTouchLayer, this);
        super.onDestroy();
    }

    
    //触摸移动归一化
    touchMoveNormalize(event) {

        let joystickBall = this.joystickMain.getChildByName("Thumbnail");
        let joystickGlow = this.joystickMain.getChildByName("joystickGlow");

        // 获取触摸坐标
        let touchPos = event.getUILocation();
        let touchWorldPos = new Vec3(touchPos.x, touchPos.y, 0);

        // 将世界坐标转为摇杆本地坐标
        let joystickPos = this.joystickMain.getComponent(UITransform).convertToNodeSpaceAR(touchWorldPos);

        // 计算触摸移动坐标与摇杆坐标之间的向量
        let dir = joystickPos.clone();
        let dir2 = dir.clone().normalize();

        // 使用 atan2 计算角度
        let radians = Math.atan2(dir.y, dir.x);
        this.joystickAngle = radians * 180 / Math.PI - 90;
        joystickBall.angle = this.joystickAngle;

        // /**将数据存入模型*/
        // app.commonModel.joystickData = {
        //     joystickDir: dir2,
        //     joystickAngle: this.joystickAngle
        // };

        // 计算摇杆移动的距离
        let distance = dir.length();

        // 限制摇杆移动在一定范围内
        let radius = this.joystickMain.getComponent(UITransform).width / 2;
        if (distance > radius) {
            dir.normalize().multiplyScalar(radius);
        }

        // 设置摇杆球位置
        joystickBall.setPosition(dir);

        // 控制摇杆光圈（显示方向和角度）
        if (joystickGlow) {
            joystickGlow.active = true;
            joystickGlow.angle = this.joystickAngle;
        }

    }
    
}


