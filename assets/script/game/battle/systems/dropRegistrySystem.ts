import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { DropItem } from '../common/dropItem';

const { ccclass } = _decorator;

/** 掉落运行时缓存 */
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
    /** 拾取半径 */
    pickupRadius: number;
    /** 落地后的世界坐标缓存 */
    worldPosition: Vec3;
    /** 是否正在被拾取 */
    isPicking: boolean;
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

    public initUI(data?: any): void {
        super.initUI(data);
    }

    /** 注册一个可拾取掉落物 */
    public registerDrop(
        node: Node,
        itemId: number,
        count: number,
        pickupRadius: number,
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
            pickupRadius: pickupRadius,
            worldPosition: worldPosition,
            isPicking: false,
        };

        this._dropMap.set(dropId, runtime);
        this._nodeDropIdMap.set(nodeUuid, dropId);
        dropItem.bindDropId(dropId);
        this.tryPickupNearbyByHero();
        return runtime;
    }

    /** 注销一个掉落物 */
    public unregisterDrop(dropId: number) {
        const runtime = this._dropMap.get(dropId);
        if (runtime === undefined) {
            return;
        }

        this._dropMap.delete(dropId);
        this._nodeDropIdMap.delete(runtime.node.uuid);
    }

    /** 按节点注销掉落物 */
    public unregisterDropByNode(node: Node) {
        const dropId = this._nodeDropIdMap.get(node.uuid);
        if (dropId === undefined) {
            return;
        }

        this.unregisterDrop(dropId);
    }

    /** 获取当前掉落总数 */
    public get dropCount() {
        return this._dropMap.size;
    }

    /** 玩家移动后主动尝试拾取附近掉落 */
    public tryPickupNearbyByHero(heroNode?: Node, heroWorldPosition?: Vec3) {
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

        const runtimeIterator = this._dropMap.values();
        for (const runtime of runtimeIterator) {
            if (runtime.isPicking) {
                continue;
            }

            const distance = Vec3.distance(this._heroWorldPosition, runtime.worldPosition);
            if (distance > runtime.pickupRadius) {
                continue;
            }

            this.pickupDrop(runtime, targetHeroNode);
        }
    }

    /** 清空整局掉落缓存 */
    public clearAllDrops() {
        this._dropMap.clear();
        this._nodeDropIdMap.clear();
    }

    protected onDestroy() {
        this.clearAllDrops();
    }

    /** 执行一次掉落拾取 */
    private pickupDrop(runtime: DropRuntime, heroNode: Node) {
        runtime.isPicking = true;
        this.unregisterDrop(runtime.dropId);

        for (let i = 0; i < runtime.count; i++) {
            app.combatData.battleEffectSystem.applyItemById(runtime.itemId, heroNode);
        }

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(heroNode, this._heroWorldPosition);
        runtime.dropItem.playPickupAnimation(this._heroWorldPosition, () => {
            runtime.dropItem.recycleSelf();
        });
    }
}
