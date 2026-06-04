import { _decorator, Node } from 'cc';
import app from '../../../app';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { ItemRuntime } from '../../../cfg/itemRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

@ccclass('BattleEffectSystem')
export class BattleEffectSystem extends BaseWindow {
    constructor() {
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
    }

    /**
     * 按物品编号执行物品效果
     * @param itemId 物品编号，对应 itemData 表主键
     * @param targetNode 生效目标节点，表示这次物品效果作用到谁
     */
    public async applyItemById(
        /** 物品编号 */
        itemId: number,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        await app.itemRuntimeData.ensureInitialized();

        /** 目标物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        this.applyItemRuntime(itemRuntime, targetNode);
    }

    /**
     * 按物品运行时数据执行物品效果
     * @param itemRuntime 物品运行时结构
     * - `itemId`：物品编号
     * - `effectList`：该物品拾取后要执行的效果列表
     * @param targetNode 生效目标节点，表示这次物品效果作用到谁
     */
    public applyItemRuntime(
        /** 物品运行时数据 */
        itemRuntime: ItemRuntime,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        this.ensureTargetNode(targetNode);
        this.applyEffectList(itemRuntime.effectList, itemRuntime.itemId, targetNode);
    }

    /**
     * 执行效果列表
     * @param effectList 效果运行时列表
     * - 每一项都是单条 EffectRuntime 效果结构
     * @param itemId 物品编号，用于报错定位当前效果来源
     * @param targetNode 生效目标节点，表示这批效果作用到谁
     */
    public applyEffectList(
        /** 效果列表 */
        effectList: EffectRuntime[],
        /** 物品编号 */
        itemId: number,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        for (let i = 0; i < effectList.length; i++) {
            /** 当前效果运行时数据 */
            const effectRuntime = effectList[i];
            this.applySingleEffect(effectRuntime, itemId, targetNode);
        }
    }

    /** 执行单条效果 */
    private applySingleEffect(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
        /** 物品编号 */
        itemId: number,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        if (effectRuntime.duration > 0) {
            throw new Error(`[BattleEffectSystem] 暂未实现持续效果: effectKey=${effectRuntime.effectKey}, duration=${effectRuntime.duration}`);
        }

        if (effectRuntime.effectKey === 'addGold') {
            this.applyAddGold(effectRuntime);
            return;
        }

        if (effectRuntime.effectKey === 'addExp') {
            this.applyAddExp(effectRuntime);
            return;
        }

        throw new Error(`[BattleEffectSystem] 未处理的效果类型: effectKey=${effectRuntime.effectKey}, itemId=${itemId}`);
    }

    /** 执行加金币效果 */
    private applyAddGold(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
    ) {
        const nextGold = app.userModel.gold + effectRuntime.value;
        app.userModel.gold = nextGold;
    }

    /** 执行加经验效果 */
    private applyAddExp(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
    ) {
        /** 当前背包物品数据 */
        const currentItemMap = app.userModel.item;
        /** 当前经验原始值 */
        const rawExp = Number(currentItemMap.exp);
        /** 经验物品当前数量 */
        let currentExp = 0;
        if (Number.isFinite(rawExp)) {
            currentExp = rawExp;
        }
        /** 下一份背包物品数据 */
        const nextItemMap: { [key: string]: number } = {
            ...currentItemMap,
        };
        nextItemMap.exp = currentExp + effectRuntime.value;
        app.userModel.item = nextItemMap;
    }

    /** 检查生效目标节点 */
    private ensureTargetNode(targetNode: Node) {
        if (!targetNode) {
            throw new Error('[BattleEffectSystem] targetNode 为空');
        }
    }

}
