import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { DropItem } from '../common/dropItem';

const { ccclass } = _decorator;

/**
 * 掉落运行时缓存
 * 用途
 * - 表示一个已经进入掉落注册系统管理的单个地面掉落物；
 * - 供拾取检测、回收、动画回调等链路复用。
 */
export interface DropRuntime {
    /** 掉落唯一编号 */
    dropId: number;
    /** 物品编号 */
    itemId: number;
    /** 物品数量 */
    count: number;
    /** 掉落节点 */
    node: Node;
    /** 掉落脚本 */
    dropItem: DropItem;
    /** 落地后的世界坐标缓存 */
    worldPosition: Vec3;
    /** 是否正在被拾取 */
    isPicking: boolean;
    /** 已存在时间 */
    elapsedLifetime: number;
}

@ccclass('DropRegistrySystem')
export class DropRegistrySystem extends BaseWindow {
    /** 自增掉落编号 */
    private _nextDropId: number = 1;

    /** 全量掉落表 */
    private _dropMap: Map<number, DropRuntime> = new Map();

    /** 节点 uuid 到掉落编号映射 */
    private _nodeDropIdMap: Map<string, number> = new Map();

    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 超时待回收掉落缓存 */
    private _expiredDropList: DropRuntime[] = [];

    /** 掉落物自动回收时长 */
    private _dropAutoRecycleDelaySec: number = 10;

    public initUI(data?: any): void {
        super.initUI(data);
    }

    update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (this._dropMap.size <= 0) {
            return;
        }

        this.recycleExpiredDrops(dt);
    }

    /**
     * 注册一个可拾取掉落物
     * @param node 掉落物节点，通常是挂了 DropItem 的地面物体
     * @param itemId 物品编号，对应 itemData 表主键
     * @param count 物品数量，表示这一个掉落节点拾取后发放几次该物品
     * @param dropItem 掉落表现脚本，用于绑定 dropId 和回收动画
     * @returns DropRuntime 掉落运行时结构
     * - `dropId`：掉落唯一编号
     * - `itemId`：物品编号
     * - `count`：物品数量
     * - `worldPosition`：当前掉落物落地后的世界坐标缓存
     * - `isPicking`：是否已经进入拾取流程
     */
    public registerDrop(
        node: Node,
        itemId: number,
        count: number,
        dropItem: DropItem,
    ) {
        const nodeUuid = node.uuid;
        const oldDropId = this._nodeDropIdMap.get(nodeUuid);
        if (oldDropId !== undefined) {
            this.unregisterDrop(oldDropId);
        }

        const dropId = this._nextDropId;
        this._nextDropId += 1;

        /** 掉落世界坐标缓存 */
        const worldPosition = node.getWorldPosition(new Vec3());
        /** 掉落运行时缓存 */
        const runtime: DropRuntime = {
            dropId: dropId,
            itemId: itemId,
            count: count,
            node: node,
            dropItem: dropItem,
            worldPosition: worldPosition,
            isPicking: false,
            elapsedLifetime: 0,
        };

        this._dropMap.set(dropId, runtime);
        this._nodeDropIdMap.set(nodeUuid, dropId);
        dropItem.bindDropId(dropId);
        this.tryPickupNearbyByHero();
        return runtime;
    }

    /**
     * 注销一个掉落物
     * @param dropId 掉落唯一编号，对应 DropRuntime.dropId
     */
    public unregisterDrop(dropId: number) {
        const runtime = this._dropMap.get(dropId);
        if (runtime === undefined) {
            return;
        }

        this._dropMap.delete(dropId);
        this._nodeDropIdMap.delete(runtime.node.uuid);
    }

    /**
     * 按节点注销掉落物
     * @param node 掉落物节点
     */
    public unregisterDropByNode(node: Node) {
        const dropId = this._nodeDropIdMap.get(node.uuid);
        if (dropId === undefined) {
            return;
        }

        this.unregisterDrop(dropId);
    }

    /**
     * 获取当前掉落总数
     * @returns number 当前已经注册、可参与拾取检测的掉落物数量
     */
    public get dropCount() {
        return this._dropMap.size;
    }

    /**
     * 玩家移动后主动尝试拾取附近掉落
     * @param heroNode 玩家节点；不传时默认读取 `app.combatData.heroData.node`
     * @param heroWorldPosition 玩家世界坐标缓存；不传时会从单位注册系统实时读取
     */
    public tryPickupNearbyByHero(heroNode?: Node, heroWorldPosition?: Vec3) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        let targetHeroNode = heroNode;
        if (!targetHeroNode) {
            targetHeroNode = app.combatData.heroData.node;
        }
        if (!targetHeroNode) {
            return;
        }

        if (heroWorldPosition) {
            this._heroWorldPosition.set(heroWorldPosition);
        } else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetHeroNode, this._heroWorldPosition);
        }
        /** 玩家当前拾取半径 */
        const pickupRadius = app.combatData.heroData.stats.pickupRadius;

        const runtimeIterator = this._dropMap.values();
        for (const runtime of runtimeIterator) {
            if (runtime.isPicking) {
                continue;
            }

            const distance = Vec3.distance(this._heroWorldPosition, runtime.worldPosition);
            if (distance > pickupRadius) {
                continue;
            }

            this.pickupDrop(runtime, targetHeroNode);
        }
    }

    /** 清空整局掉落缓存 */
    public clearAllDrops() {
        this._dropMap.clear();
        this._nodeDropIdMap.clear();
        this._expiredDropList.length = 0;
    }

    protected onDestroy() {
        this.clearAllDrops();
    }

    /** 执行一次掉落拾取 */
    private pickupDrop(runtime: DropRuntime, heroNode: Node) {
        runtime.isPicking = true;
        this.unregisterDrop(runtime.dropId);
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(heroNode, this._heroWorldPosition);
        runtime.dropItem.playPickupAnimation(heroNode, () => {
            for (let i = 0; i < runtime.count; i++) {
                app.combatData.battleItemSystem.applyItemById(runtime.itemId, heroNode);
            }
            runtime.dropItem.recycleSelf();
        });
    }

    /** 回收超时未拾取的掉落物 */
    private recycleExpiredDrops(dt: number) {
        this._expiredDropList.length = 0;

        const runtimeIterator = this._dropMap.values();
        for (const runtime of runtimeIterator) {
            runtime.elapsedLifetime += dt;
            if (runtime.elapsedLifetime < this._dropAutoRecycleDelaySec) {
                continue;
            }

            this._expiredDropList.push(runtime);
        }

        for (let i = 0; i < this._expiredDropList.length; i++) {
            this._expiredDropList[i].dropItem.recycleSelf();
        }
    }
}
