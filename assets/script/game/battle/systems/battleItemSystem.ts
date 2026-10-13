import { _decorator, Node } from 'cc';
import app from '../../../app';
import { ItemRuntime } from '../../../cfg/itemRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EffectApplyContext } from './battleEffectSystem/battleEffectSystem';

const { ccclass } = _decorator;

@ccclass('BattleItemSystem')
export class BattleItemSystem extends BaseWindow {
    constructor() {
        super();
    }

    public initUI(data?: any) {
        super.initUI(data);
    }

    /**
     * 按物品编号执行物品效果
     * @param itemId 物品编号，对应 dropItemData 表主键
     * @param targetNode 生效目标节点，表示这次物品效果作用到谁
     */
    public async applyItemById(
        /** 物品编号 */
        itemId: number,
        /** 生效目标节点 */
        targetNode: Node,
        /** 经验拾取倍率 */
        experienceMultiplier: number = 1,
    ) {
        await app.itemRuntimeData.ensureInitialized();

        /** 目标物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        this.applyItemRuntime(itemRuntime, targetNode, experienceMultiplier);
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
        /** 经验拾取倍率 */
        experienceMultiplier: number = 1,
    ) {
        if (itemRuntime.itemType === 'fragment') {
            app.heroDataSystem.addHeroFragments(itemRuntime.itemId, 1);
            return;
        }
        if (!Number.isFinite(experienceMultiplier) || experienceMultiplier <= 0) {
            throw new Error(`[BattleItemSystem] 经验拾取倍率非法: itemId=${itemRuntime.itemId}, multiplier=${experienceMultiplier}`);
        }
        /** 物品效果执行上下文 */
        const context: EffectApplyContext = {
            sourceType: 'item',
            sourceId: itemRuntime.itemId,
            casterNode: targetNode,
            itemExperienceMultiplier: experienceMultiplier,
            isHealItemPickup: itemRuntime.itemType === 'heal',
        };
        app.combatData.battleEffectSystem.applyEffectList(itemRuntime.effectList, context, targetNode);
    }
}

