import { _decorator, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, Vec3 } from "cc";
import { BaseWindow } from "../../framework/base/baseWindow";
import app from "../../app";
import { AppEventType } from "../../appEventType";

const { ccclass, property } = _decorator;

@ccclass('BuildingDie')
export class BuildingDie extends BaseWindow {
    
    constructor(){
        super();
    }
    public initUI(){
        super.initUI();
        this.addListener();
    }


    public addListener(){
    }



    /** 掉落木头控制*/
    public dropWoodController(num: number) { 
        const dropPos = this.node.worldPosition.clone();

        let count = num

        for (let i = 0; i < count; i++) {
            const pos = this.getRandomOffsetPosition(dropPos);
            this.dropWhiteWood(pos);
        }
    }

    // 掉落木头
    private async dropWhiteWood(pos: Vec3) { 
        let wood: Node;
        if (app.commonModel.effectPool.woodPool.size() > 0) {
            wood = app.commonModel.effectPool.woodPool.get();
        } else {
            await app.loadResMgr.loadResources(`prefab/item/mutou`).then((prefab:Prefab) => {
                // 实例化预制体
                wood = instantiate(prefab);
            });
        }
        app.combatData.sceneNodeSave.parent.getChildByName("root").addChild(wood);
        const dropPos = this.node.worldPosition.clone();
        wood.setWorldPosition(dropPos);
        this.dropWoodAnimation(pos,wood);

        // 遍历 nodeRoot 的所有子节点，将它们的位置归零
        wood.children.forEach(child => {
            child.setPosition(Vec3.ZERO);
        });

        wood.active = true;
        
        // let script = wood.getComponent(Whitewood);
        // script.initUI();
    }

    // 获取随机偏移坐标（用于散落效果）
    private getRandomOffsetPosition(origin: Vec3): Vec3 {
        const offsetRange = 50; // 控制散布半径

        const offsetX = (Math.random() - 0.5) * 2 * offsetRange;
        const offsety = (Math.random() - 0.5) * 2 * offsetRange;

        return new Vec3(origin.x + offsetX, origin.y + offsety, origin.z);
    }

    /**从中心洒落动画*/
    public dropWoodAnimation(pos: Vec3, wood: Node, delaySec: number = 0) {
        // 把目标世界坐标转换成 wood 父节点的本地坐标（tween 使用本地位置）
        const parent = wood.parent;
        const targetLocal = parent ? parent.inverseTransformPoint(new Vec3(), pos) : pos.clone();
    
        // 当前本地位置（dropWhiteWood 已经把 wood 放在中心 worldPos）
        const startLocal = wood.getPosition().clone();
    
        // 配置参数（可按需调节）
        const riseHeight = 60 + Math.random() * 20; // 弹跳顶点在两点中间上方的高度
        const upTime = 0.10;         // 到达顶点时间
        const fallTime = 0.20;       // 从顶点落下到目标（含一点 overshoot）
        const settleTime = 0.18;     // 最终弹回时间
    
        // 计算抛物线顶点（x 使用中点，y 提升）
        const apex = new Vec3(
            (startLocal.x + targetLocal.x) * 0.5,
            Math.max(startLocal.y, targetLocal.y) + riseHeight,
            (startLocal.z + targetLocal.z) * 0.5
        );
    
        // 落点先给一个小的 overshoot，使得弹性更明显
        const overshoot = new Vec3(
            targetLocal.x + (Math.random() - 0.5) * 8,
            targetLocal.y + 6 + Math.random() * 6,
            targetLocal.z
        );
    
        // 随机化一点旋转／缩放，视觉更生动
        const randScale = 0.96 + Math.random() * 0.08;
        const randRotZ = (Math.random() - 0.5) * 30;
    
        // 执行动画序列（可选 delay 用于错开大量掉落）
        tween(wood)
            .delay(delaySec)
            // 跳到顶点（上升）
            .to(upTime, { position: apex, scale: new Vec3(randScale, randScale, randScale) }, { easing: "quadOut" })
            // 从顶点落向 overshoot（快速下落）
            .to(fallTime, { position: overshoot, eulerAngles: new Vec3(0, 0, randRotZ) }, { easing: "quadIn" })
            // 最后回弹到精确目标位置（带弹性）
            .to(settleTime, { position: targetLocal, scale: new Vec3(1, 1, 1), eulerAngles: new Vec3(0, 0, 0) }, { easing: "bounceOut" })
            .call(() => {
                // 确保最终精确
                wood.setPosition(targetLocal);
                wood.setScale(1, 1, 1);
                wood.setRotationFromEuler(0, 0, 0);
    
                // 将生成的木头添加到全局 woodMap 中
                if (!app.combatData.woodMap) {
                    app.combatData.woodMap = new Map();
                }
                app.combatData.woodMap.set(wood.uuid, wood);
                // 物理碰撞相关逻辑已移除
            })
            .start();
    }
    




}


