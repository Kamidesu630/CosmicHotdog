import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { ColorAffixRuntime } from '../../../cfg/colorAffixRuntimeData';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HeroStats } from './heroStats';
import { DropItemInitData, getDropItemPoolKey } from '../../battle/common/dropItem';

const { ccclass } = _decorator;

/** 彩词条事件与周期效果控制器 */
@ccclass('ColorAffixController')
export class ColorAffixController extends BaseWindow {
    /** 当前彩词条配置 */
    private _colorAffixRuntime: ColorAffixRuntime = null;

    /** 轻灵之靴已结算的移速百分比 */
    private _lightBootAppliedMoveSpeedPercent: number = 0;

    /** 激活彩词条 */
    public activate(colorAffixRuntime: ColorAffixRuntime) {
        if (this._colorAffixRuntime !== null) {
            throw new Error('[ColorAffixController] 本局已激活彩词条');
        }
        this._colorAffixRuntime = colorAffixRuntime;
        if (colorAffixRuntime.effectKey === 'dionysusGene') {
            this.schedule(this.onDionysusGeneTick, 1);
            return;
        }
        if (colorAffixRuntime.effectKey === 'gamblerTide') {
            this.schedule(this.onGamblerTideTick, colorAffixRuntime.paramList[0]);
            return;
        }
        if (colorAffixRuntime.effectKey === 'sizeInterference') {
            this.schedule(this.onSizeInterferenceTick, colorAffixRuntime.paramList[0]);
            return;
        }
        if (colorAffixRuntime.effectKey === 'marathonChampion') {
            app.notification.on(AppEventType.HERO_LEVEL_UP_EVENT, this.onHeroLevelUp, this);
            return;
        }
        if (colorAffixRuntime.effectKey === 'hoarderBug') {
            app.notification.on(AppEventType.HERO_PICKUP_ITEM_EVENT, this.onHeroPickupItem, this);
            return;
        }
        if (colorAffixRuntime.effectKey === 'collector' || colorAffixRuntime.effectKey === 'vegetarianism') {
            app.notification.on(AppEventType.ENEMY_DEAD_EVENT, this.onEnemyDead, this);
            return;
        }
        if (colorAffixRuntime.effectKey === 'lightBoots') {
            this.refreshLightBootMoveSpeed();
            this.schedule(this.refreshLightBootMoveSpeed, 1);
        }
    }

    /** 酒神因子每秒回复 */
    private onDionysusGeneTick() {
        const heroStats = this.getHeroStats();
        heroStats.heal(heroStats.maxHealth * this._colorAffixRuntime.paramList[0] / 100);
    }

    /** 博徒之潮周期随机冷却缩减 */
    private onGamblerTideTick() {
        const value = this.buildRandomInteger(this._colorAffixRuntime.paramList[1], this._colorAffixRuntime.paramList[2]);
        this.applyTimedEffect('addCooldownReducePct', value, this._colorAffixRuntime.paramList[0]);
    }

    /** 体积干扰周期随机技能范围 */
    private onSizeInterferenceTick() {
        const value = this.buildRandomInteger(this._colorAffixRuntime.paramList[1], this._colorAffixRuntime.paramList[2]);
        this.applyTimedEffect('addSkillRangePct', value, this._colorAffixRuntime.paramList[3]);
    }

    /** 长跑冠军升级加速 */
    private onHeroLevelUp() {
        app.combatData.battleEffectSystem.applyEffectList([this.buildEffect('addMoveSpeedPct', this._colorAffixRuntime.paramList[1], 0)], {
            sourceType: 'colorAffix',
            sourceId: this._colorAffixRuntime.affixId,
            casterNode: this.node,
        }, this.node);
    }

    /** 囤积虫处理金币拾取 */
    private onHeroPickupItem(itemId: number, count: number) {
        if (itemId !== 501) {
            return;
        }
        const heroStats = this.getHeroStats();
        heroStats.heal(heroStats.maxHealth * this._colorAffixRuntime.paramList[0] * count / 100);
    }

    /** 按当前冷却缩减刷新轻灵之靴移速 */
    private refreshLightBootMoveSpeed() {
        const heroStats = this.getHeroStats();
        const cooldownStep = this._colorAffixRuntime.paramList[0];
        const moveSpeedStep = this._colorAffixRuntime.paramList[1];
        const targetPercent = Math.floor(heroStats.coolDownReduce / cooldownStep) * moveSpeedStep;
        const deltaPercent = targetPercent - this._lightBootAppliedMoveSpeedPercent;
        if (deltaPercent === 0) {
            return;
        }
        this._lightBootAppliedMoveSpeedPercent = targetPercent;
        app.combatData.battleEffectSystem.applyEffectList([this.buildEffect('addMoveSpeedPct', deltaPercent, 0)], {
            sourceType: 'colorAffix',
            sourceId: this._colorAffixRuntime.affixId,
            casterNode: this.node,
        }, this.node);
    }

    /** 收集者与素食主义处理敌人死亡 */
    private onEnemyDead(enemyNode: Node, casterNode: Node | null) {
        if (this._colorAffixRuntime.effectKey === 'collector') {
            const count = this.buildRandomInteger(this._colorAffixRuntime.paramList[0], this._colorAffixRuntime.paramList[1]);
            this.spawnDropItem(enemyNode, 501, count);
            return;
        }
        if (casterNode === this.node && Math.random() * 100 < this._colorAffixRuntime.paramList[0]) {
            this.spawnDropItem(enemyNode, 503, this._colorAffixRuntime.paramList[1]);
        }
    }

    /** 在敌人死亡位置生成可拾取掉落物 */
    private spawnDropItem(enemyNode: Node, itemId: number, count: number) {
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        const worldPosition = new Vec3();
        enemyNode.getWorldPosition(worldPosition);
        const initData: DropItemInitData = {
            itemId: itemId,
            count: count,
            spawnWorldPosition: worldPosition,
            targetWorldPosition: worldPosition,
            spawnDelaySec: 0,
            experienceMultiplier: 1,
            autoRecycleDelaySec: 10,
        };
        void app.objectPoolManager.spawnAndInit(
            getDropItemPoolKey(itemRuntime),
            initData,
            app.combatData.worldRoot.entityRoot,
            worldPosition,
        );
    }

    /** 应用临时属性效果 */
    private applyTimedEffect(effectKey: string, value: number, duration: number) {
        app.combatData.battleEffectSystem.applyEffectList([this.buildEffect(effectKey, value, duration)], {
            sourceType: 'colorAffix',
            sourceId: this._colorAffixRuntime.affixId,
            casterNode: this.node,
        }, this.node);
    }

    /** 构建效果数据 */
    private buildEffect(effectKey: string, value: number, duration: number): EffectRuntime {
        return { effectId: 0, name: '彩词条效果', effectKey: effectKey, value: value, duration: duration };
    }

    /** 获取英雄属性 */
    private getHeroStats() {
        const heroStats = app.combatData.heroData.stats;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error('[ColorAffixController] 英雄属性不存在');
        }
        return heroStats;
    }

    /** 构建闭区间随机整数 */
    private buildRandomInteger(minValue: number, maxValue: number) {
        return Math.floor(minValue + Math.random() * (maxValue - minValue + 1));
    }

    protected onDestroy() {
        app.notification.off(AppEventType.HERO_LEVEL_UP_EVENT, this.onHeroLevelUp, this);
        app.notification.off(AppEventType.HERO_PICKUP_ITEM_EVENT, this.onHeroPickupItem, this);
        app.notification.off(AppEventType.ENEMY_DEAD_EVENT, this.onEnemyDead, this);
    }
}
