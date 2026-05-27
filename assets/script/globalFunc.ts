import { UITransform, Vec2, Vec3, Node, sys, v2, math, Rect, resources, Camera, view, geometry, SkinnedMeshRenderer, Material, Color, tween } from 'cc';
// import Base64 = require("../Shared/base64");
import app from "./app";
import { AppEventType } from "./appEventType";

export class GlobalFunc {
    private base64 = null;

    constructor() {
        // this.base64 = new Base64();
    }

    /**
     * 可以使用await的forEach
     * 用法如下
     * await customForeach(someArray,async (element)=>{
     *     await xxx();
     * });
     */
    public async customForeach<T>(arr: Array<T>, callback: Function) {
        const length = arr.length;
        const Obj = Object(arr);
        let k = 0;
        while (k < length) {
            if (k in Obj) {
                const kValue = Obj[k];
                await callback(kValue, k, Obj);
            }
            k++;
        }
    }

    /**快速排序带对象的数组 */
    // sortCardList(arr:RoundResult[],value:string) {
    //     arr.sort((a :RoundResult, b :RoundResult) => {
    //     if (a[value] !== b[value]) return b[value]-a[value];
    //     return 0 ;
    //     });
    //     return arr;
    // }
    
    /**base转文字 */
    decode(str: string) {
        return this.base64.decode(str);
    }

    /**随机数 */
    randomNum(a: number, b: number): number {
        return Math.floor(Math.random() * (b - a + 1) + a);
    }

    /**将大于最大字符数的字符串变为小数点，适用于名字等文本 */
    strLength(str: string, maxLength: number) {
        let nowLength = 0;
        let nowStr = "";
        for (let i = 0; i < str.length; i++) {
            nowLength++;
            if (nowLength > maxLength) {
                nowStr = nowStr + "...";
                break;
            }
            nowStr = nowStr + str[i];
        }
        return nowStr;
    }

    /**将大于最大数字的值改为K单位或者M单位 */
    public getStringNum(num: number) {
        if (num > 1000) {
            return Math.floor(num / 1000) + "K";
        } else {
            return num + "";
        }
    }

    /**
     * 得到一个节点的世界坐标
     * node的原点在中心
     * @param {*} node 
     */

    localConvertWorldPointAR(node: Node) {
        if (node) {
            const transform = node.getComponent(UITransform);
            return transform?.convertToWorldSpaceAR(new Vec3(0, 0, 0)) || null;
        }
        return null;
    }
    /**
     * 把一个世界坐标的点，转换到某个节点下的坐标
     * 原点在node中心
     * @param {*} node 
     * @param {*} worldPoint 
     */

    worldConvertLocalPointAR(node: Node, worldPoint: Vec3) {
        if (node) {
            const transform = node.getComponent(UITransform);
            return transform?.convertToNodeSpaceAR(worldPoint) || null;
        }
        return null;
    }

    /**
     * 生成json文件
     * JSON.stringify(对象)
     * 文件名
     */

    public creatJosnFile(data: any, fileName: string) {
        const content = JSON.stringify(data);
        this.saveForBrowser(content, fileName);
    }

    /**
     * 存字符串内容到文件。
     * @param textToWrite  - 要保存的文件内容
     * @param fileNameToSaveAs - 要保存的文件名
     */

    public saveForBrowser(textToWrite: string, fileNameToSaveAs: string) {
        if (sys.isBrowser) {
            let textFileAsBlob = new Blob([textToWrite], { type: 'application/json' });
            let downloadLink = document.createElement("a");
            downloadLink.download = fileNameToSaveAs;
            downloadLink.href = window.URL.createObjectURL(textFileAsBlob);
            downloadLink.click();
        }
    }

    /** 下载二进制内容到本地文件。 */
    public saveBlobForBrowser(blob: Blob, fileNameToSaveAs: string) {
        if (sys.isBrowser) {
            let downloadLink = document.createElement("a"); // 下载链接
            downloadLink.download = fileNameToSaveAs;
            downloadLink.href = window.URL.createObjectURL(blob);
            downloadLink.click();
        }
    }

    /**删除指定数组元素 */
    public deleteArrData(arr: any[], data: any) {
        const index = arr.indexOf(data);
        if (index > -1) {
            arr.splice(index, 1);
        }
    }

    /**通过角度获得节点，12点钟为起点 */
    public getPosByAngle(angle: number, radius: number) {
        angle = angle + 90;
        let x = radius * Math.cos(angle * Math.PI / 180);
        let y = radius * Math.sin(angle * Math.PI / 180);
        return v2(x, y);
    }

    /**通过2个坐标获取角度 */
    public getAngleByPos(pos1: Vec2, pos2: Vec2) {
        let dx = pos2.x - pos1.x;
        let dy = pos2.y - pos1.y;
        let angle = Math.atan2(dy, dx) * 180 / Math.PI;
        return angle;
    }

    /**时间戳转日期 */
    public getData(n: number) {
        let now = new Date(n);
        let y = now.getFullYear();
        let m = now.getMonth() + 1;
        let d = now.getDate();
        return y + "-" + (m < 10 ? "0" + m : m) + "-" + (d < 10 ? "0" + d : d) + " " + now.toTimeString().substr(0, 8);
    }

        /**判断2个节点是否发生碰撞 */
    public isCollision(node1: Node, node2: Node) {
        const rect1 = node1.getComponent(UITransform)?.getBoundingBoxToWorld();
        const rect2 = node2.getComponent(UITransform)?.getBoundingBoxToWorld();
        return rect1 && rect2 ? rect1.intersects(rect2) : false;
    }

        /**判断圆形节点是否碰撞 */
    public isCollisionCircle(node1: Node, node2: Node) {
        const pos1 = this.localConvertWorldPointAR(node1);
        const pos2 = this.localConvertWorldPointAR(node2);
        if (pos1 && pos2) {
            let dis = Vec3.distance(pos1, pos2);
            return dis < (node1.getComponent(UITransform)?.width || 0) / 2 + (node2.getComponent(UITransform)?.width || 0) / 2;
        }
        return false;
    }
    //屏幕坐标转化二维数组坐标
    public screenToArray(x: number, y: number, cellWidth: number, cellHeight: number): { row: number; col: number } {
        const row = Math.floor(y / cellHeight);
        const col = Math.floor(x / cellWidth);
        return { row, col };
    }
    //二维数组坐标转化屏幕坐标
    
    public arrayToScreen(row: number, col: number, cellWidth: number, cellHeight: number): { x: number; y: number } {
        const x = col * cellWidth;
        const y = row * cellHeight;
        return { x, y };
    }

    // public showTipsWindow(txt: string) {
    //     app.uiMgr.showWindow(AppEventType.GAME_TIPS_WINDOW);
    //     this.txtTips = txt;
    //     app.notification.emit(AppEventType.GAME_UPDATE_TIPS);
    // }

    /**
     * 将节点移动到摄像机视角中央的某个深度位置
     * @param node 节点
     * @param camera 摄像机
     * @param distanceFromCamera 深度
     */
    moveNodeToScreenCenter(node: Node, camera: Camera, distanceFromCamera = 5) {
        const screenCenter = new Vec2();
        screenCenter.x = view.getVisibleSize().width / 2;
        screenCenter.y = view.getVisibleSize().height / 2;

        // 从屏幕中心生成一条射线（ray）
        const ray = geometry.Ray.create(0, 0, 0, 0, 0, 0);
        camera.screenPointToRay(screenCenter.x, screenCenter.y, ray);

        // 在射线方向上，取摄像机前方 distanceFromCamera 的点作为目标位置
        const targetPos = new Vec3();
        Vec3.scaleAndAdd(targetPos, ray.o, ray.d, distanceFromCamera);

        // 设置节点世界坐标
        node.setWorldPosition(targetPos);
    }


    

    /**
     * 模型渐变变白动画
     * @param node 带有模型组件的节点
     * @param time 持续时间
     */
    public modelWhiteFlash(node:Node,time:number) { 

        // 获取 SkinnedMeshRenderer 组件
        const skinnedMeshRenderer = node.getComponent(SkinnedMeshRenderer);

        // 获取原始材质
        const originalMaterial = skinnedMeshRenderer.getMaterial(0);

        // 创建并复制材质
        const newMaterial = new Material();
        newMaterial.copy(originalMaterial);

        // 开启发光宏
        newMaterial.recompileShaders({ USE_EMISSIVE: true });

        // 初始颜色（无发光）与目标颜色（白光）
        const startColor = new Color(0, 0, 0, 255);
        const endColor = new Color(185, 185, 185, 255);
        const workingColor = new Color(); // 用于插值过渡颜色

        // 设置初始 emissive 值
        newMaterial.setProperty('emissive', startColor);

        // 应用材质
        skinnedMeshRenderer.setMaterial(newMaterial, 0);

        //持续时间
        const duration = time;

        // 通过 Tween 插值控制 emissive 色彩过渡（0.5秒变白）
        let tweenControl = { t: 0 };

        tween(tweenControl)
            .to(duration, { t: 1 }, {
                onUpdate: () => {
                    Color.lerp(workingColor, startColor, endColor, tweenControl.t);
                    newMaterial.setProperty('emissive', workingColor);
                }
            })
            .call(() => {
                // 渐变结束，将材质应用到 boss 模型
                skinnedMeshRenderer.setMaterial(originalMaterial, 0);
            })
            .start();
    }

    /**
     * 模型从白色渐变恢复到正常
     * @param node 带有模型组件的节点
     * @param time 持续时间
     */
    public modelWhiteFadeOut(node: Node, time: number) {

        const skinnedMeshRenderer = node.getComponent(SkinnedMeshRenderer);
        if (!skinnedMeshRenderer) return;

        // 原始材质
        const originalMaterial = skinnedMeshRenderer.getMaterial(0);

        // 复制材质（防止影响共享材质）
        const newMaterial = new Material();
        newMaterial.copy(originalMaterial);

        // 启用发光
        newMaterial.recompileShaders({ USE_EMISSIVE: true });

        // ⭐ 起始是白色，目标是无发光
        const startColor = new Color(185, 185, 185, 255); // 白
        const endColor   = new Color(0, 0, 0, 255);       // 正常
        const workingColor = new Color();

        // 设置初始 emissive（立刻白）
        newMaterial.setProperty('emissive', startColor);

        // 应用材质
        skinnedMeshRenderer.setMaterial(newMaterial, 0);

        const tweenControl = { t: 0 };

        tween(tweenControl)
            .to(time, { t: 1 }, {
                onUpdate: () => {
                    Color.lerp(workingColor, startColor, endColor, tweenControl.t);
                    newMaterial.setProperty('emissive', workingColor);
                }
            })
            .call(() => {
                // 动画结束，恢复原始材质
                skinnedMeshRenderer.setMaterial(originalMaterial, 0);
            })
            .start();
    }


     /**
     * 模型渐变变白动画 多材质
     * @param node 带有模型组件的节点
     * @param time 持续时间
     * @param originalMaterial 模型原始材质
     * @param serial 对应编号
     */
     public modelWhiteFlashSpecial(node:Node,time:number,originalMaterial:Material,serial:number) { 

        // 获取 SkinnedMeshRenderer 组件
        const skinnedMeshRenderer = node.getComponent(SkinnedMeshRenderer);

        // 获取原始材质
        // const originalMaterial = skinnedMeshRenderer.getMaterial(0);

        // 创建并复制材质
        const newMaterial = new Material();
        newMaterial.copy(originalMaterial);

        // 开启发光宏
        newMaterial.recompileShaders({ USE_EMISSIVE: true });

        // 初始颜色（无发光）与目标颜色（白光）
        const startColor = new Color(0, 0, 0, 255);
        const endColor = new Color(255, 255, 255, 255);
        const workingColor = new Color(); // 用于插值过渡颜色

        // 设置初始 emissive 值
        newMaterial.setProperty('emissive', startColor);

        // 应用材质
        skinnedMeshRenderer.setMaterial(newMaterial, serial);

        //持续时间
        const duration = time;

        // 通过 Tween 插值控制 emissive 色彩过渡（0.5秒变白）
        let tweenControl = { t: 0 };

        tween(tweenControl)
            .to(duration, { t: 1 }, {
                onUpdate: () => {
                    Color.lerp(workingColor, startColor, endColor, tweenControl.t);
                    newMaterial.setProperty('emissive', workingColor);
                }
            })
            .call(() => {
                // 渐变结束，将材质应用到 boss 模型
                skinnedMeshRenderer.setMaterial(originalMaterial, serial);
            })
            .start();
    }

     /**
     * 延迟隐藏销毁
     * @param node 节点
     * @param delayTime 延迟时间 单位/秒
     */

    public delayDestroy(node: Node, delayTime: number) { 
        const time = delayTime * 1000;
        /**延迟2秒执行*/
        setTimeout(() => {
            node.active = false;
            node.destroy();
        }, time);
    }


    /**
     * 根据屏幕拖拽起点和当前点，计算对应的世界坐标移动位置（在一定半径内限制）
     * @param camera 主摄像机
     * @param origPos 模型初始世界坐标位置
     * @param screenStart 拖拽开始的屏幕坐标 (Vec3.x, Vec3.y)
     * @param screenCurrent 当前拖拽的屏幕坐标 (Vec3.x, Vec3.y)
     * @param maxRadius 最大允许移动半径，默认1.5
     * @param moveFactor 移动比例因子，默认0.01
     * @returns 返回计算后的目标世界坐标（Vec3）
     */
    mapScreenDragToWorldMovement(
      camera: Camera,
      origPos: Vec3,
      screenStart: Vec3,
      screenCurrent: Vec3,
      maxRadius = 1.5,
      moveFactor = 0.01,
    ): Vec3 {
      if (!camera || !origPos) {
        return new Vec3();
      }
    
      // 计算屏幕拖拽增量
      const dragDelta = new Vec3(
        screenCurrent.x - screenStart.x,
        screenCurrent.y - screenStart.y,
        0
      );
    
      // 获取相机方向向量
      const cameraForward = camera.node.forward.clone().normalize();
      const cameraRight = camera.node.right.clone().normalize();
    
      // 水平平面上的方向向量
      const moveRight = new Vec3(cameraRight.x, 0, cameraRight.z).normalize();
      const moveForward = new Vec3(cameraForward.x, 0, cameraForward.z).normalize();
    
      // 计算目标世界坐标（保持Y轴不变）
      const targetWorldPos = new Vec3(
        origPos.x + moveRight.x * dragDelta.x * moveFactor + moveForward.x * dragDelta.y * moveFactor,
        origPos.y,
        origPos.z + moveRight.z * dragDelta.x * moveFactor + moveForward.z * dragDelta.y * moveFactor
      );
    
      // 限制最大移动半径
      const centerPos = new Vec3(origPos.x, 0, origPos.z);
      const targetPos = new Vec3(targetWorldPos.x, 0, targetWorldPos.z);
      const distance = Vec3.distance(centerPos, targetPos);
    
      if (distance > maxRadius) {
        const direction = new Vec3();
        Vec3.subtract(direction, targetPos, centerPos);
        direction.normalize();
    
        const newTargetPos = new Vec3();
        Vec3.scaleAndAdd(newTargetPos, centerPos, direction, maxRadius);
    
        targetWorldPos.x = newTargetPos.x;
        targetWorldPos.z = newTargetPos.z;
      }
    
      return targetWorldPos;
    }

    /**
     * 缩放缓动动画
     * @param time 动画持续时间
     * @param node 缩放节点
     * @param Vec3 缩放大小(1,1,1)
     */
    scaleFlash(time:number,node:Node,Vec3:Vec3){
        tween(node)
        .to(time, { scale: Vec3 },{ easing: "backInOut" })
        .start();
    }
    
    /**
     * 计算一个3D世界点投影到某个UI节点的本地坐标系中后的坐标
     * @param worldPoint 要计算的3D世界坐标
     * @param uiReferenceNode 作为参考的UI节点（例如准星）
     * @param camera 渲染UI的摄像机
     * @returns 返回在UI节点本地坐标系中的坐标 (Vec3)，如果失败则返回null
     */
    public projectWorldPointToUILocal(worldPoint: Vec3, uiReferenceNode: Node, camera: Camera): Vec3 {
        if (!worldPoint || !uiReferenceNode || !camera) {
            return null;
        }

        // 将3D世界点投影到UI节点的本地坐标系中
        const projectedPosInUI = camera.convertToUINode(worldPoint, uiReferenceNode);
        
        return projectedPosInUI;
    }

    /**
     * 提取字符串前缀
     * @param code 要提取的字符串
     * @returns 返回提取后的前缀字符串
     */
    getCodeCategory(code: string): string {
        return code.split("_")[0]; // 提取前缀
    }

    /**
     * 把屏幕坐标（Vec3.x，Vec3.y）直接转成某个 UI 节点下的本地坐标
     * @param screenPos 屏幕坐标 Vec3，x,y 为像素坐标
     * @param target   目标 UI 节点（必须挂了 UITransform）
     * @returns        转换后的本地坐标 Vec3（z 始终为 0）
     */
    screenToUILocal (
        screenPos: Vec3,
        target: Node
    ): Vec3 {
        const uiTrans = target.getComponent(UITransform);
        if (!uiTrans) {
        console.warn('screenToUILocal: 目标节点没有 UITransform！');
        return new Vec3();
        }
        // 确保 z = 0
        const inPos = new Vec3(screenPos.x, screenPos.y, 0);
        // 直接映射到 target 的本地坐标系下
        return uiTrans.convertToNodeSpaceAR(inPos);
    }

    /**递归查找指定名称的子节点
     * @param root 根节点
     * @param targetName 目标名称
     * @returns 返回找到的节点
     */ 
    findChildByName(root: Node, targetName: string): Node | null {
        if (!root) return null;
        if (root.name === targetName) return root;
        const children = root.children;
        for (let i = 0; i < children.length; i++) {
            const found = this.findChildByName(children[i], targetName);
            if (found) return found;
        }
        return null;
    }

    /** 缩放弹出动画*/
    public scaleAni(node: Node, duration = 0.5): Promise<void> {
        return new Promise((resolve) => {
            if (!node || !node.isValid) {
                resolve();
                return;
            }

            // 1) 目标缩放：优先用 node 的当前缩放；但如果当前已经是 0，就用 1 作为兜底
            const current = node.getScale();
            const targetScale = (current.x === 0 && current.y === 0 && current.z === 0)
                ? new Vec3(1, 1, 1)
                : current.clone();

            // 3) 设置初始状态
            node.setScale(0, 0, 0);
            node.active = true;

            // 4) 播放动画，结束回调 resolve
            tween(node)
                .to(duration, { scale: targetScale }, { easing: 'backOut' })
                .call(() => resolve())
                .start();
        });
    }
    
}
