import { Animation, Color, Graphics, Node, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import type { ActiveEquipmentSet } from '../../../model/equipmentSetRuntime';
import { DropItemInitData, getDropItemPoolKey } from '../../battle/common/dropItem';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import type { UnitInitData, UnitController } from '../unit/unitController';
import type { UnitStats } from '../unit/unitStats';
import type { HeroStats } from './heroStats';
import { SummonEffect } from '../../battle/ui/summonEffect';

/** 可复用的套装特效节点 */
interface SetVisual {
    /** 特效节点 */
    node: Node;
    /** 绘制组件 */
    graphics: Graphics;
    /** 剩余显示时间 */
    remaining: number;
}

/** 持续前进的冲击波，沿途同一敌人仅命中一次 */
interface SetWave {
    /** 当前世界坐标 */
    position: Vec3;
    /** 单位方向 */
    direction: Vec3;
    /** 已移动距离 */
    distance: number;
    /** 施放时锁定伤害 */
    damage: number;
    /** 已命中单位编号 */
    hitIds: Set<number>;
    /** 跟随波头的表现 */
    visual: Node;
}

/** 伏魔印记状态 */
interface SetMark {
    /** 标记单位的数值组件 */
    stats: UnitStats;
    /** 印记跟随的怪物身体节点 */
    body: Node;
    /** 到期战斗时间 */
    expiresAt: number;
    /** 标记表现 */
    visual: Node | null;
}

/** 单个骷髅兵的独立召唤及死亡冷却状态 */
interface SetSummon {
    /** 当前生命周期编号，零表示尚未生成或已经死亡 */
    unitId: number;
    /** 死亡后允许补召的战斗时间，开局立即可用 */
    readyAt: number;
    /** 动画或对象池生成是否仍在等待，防止重复召唤 */
    pending: boolean;
}

/** 纯战斗调度，无独立组件及无效逐帧回调 */
export class EquipmentSetController {
    /** 换装后取消上一套装仍在等待资源的召唤 */
    private _setVersion = 0;
    /** 按效果键缓存的已激活套装 */
    private readonly _sets = new Map<string, ActiveEquipmentSet>();
    /** 下一次允许落雷的战斗时间 */
    private _lightningReadyAt = 0;
    /** 下一次允许施加印记的战斗时间 */
    private _markReadyAt = 0;
    /** 游方道装临时暴伤到期时间 */
    private _critExpiresAt = 0;
    /** 当前临时暴伤增量 */
    private _critBonus = 0;
    /** 固定召唤名额，按生命周期编号独立维护死亡冷却 */
    private readonly _summons: SetSummon[] = [];
    /** 阴司骷髅兵继承角色最大生命的比例，攻击和护甲直接使用角色数值 */
    private readonly _summonHealthRatio = 4;
    /** 有效伏魔印记 */
    private readonly _marks = new Map<number, SetMark>();
    /** 伏魔印记特效对象池键 */
    private readonly _markEffectPoolKey = 'equipmentSetFumo';
    /** 多个印记共享的首次资源注册任务 */
    private _markEffectLoading: Promise<void> = null;
    /** 正在移动的冲击波 */
    private readonly _waves: SetWave[] = [];
    /** 本局复用的表现节点，随战斗根节点销毁 */
    private readonly _visuals: SetVisual[] = [];
    /** 默认雷击伤害半径，不继承词条范围 */
    private readonly _lightningRadius = 80;
    /** 奔雷诀落雷特效对象池键 */
    private readonly _lightningEffectPoolKey = 'equipmentSetLightning';
    /** 奔雷诀落雷特效原始直径，与技能特效缩放基准一致 */
    private readonly _lightningEffectBaseDiameter = 100;
    /** 首次落雷共享的特效注册任务，避免五件套重复加载 */
    private _lightningEffectLoading: Promise<void> = null;
    /** 默认爆炸半径，不继承词条范围 */
    private readonly _explosionRadius = 100;
    /** 四件护盾默认上限占最大生命值的百分比 */
    private readonly _baseShieldCap = 20;
    /** 冲击波固定宽度 */
    private readonly _waveWidth = 160;
    /** 冲击波固定长度 */
    private readonly _waveLength = 400;
    /** 冲击波固定速度 */
    private readonly _waveSpeed = 760;
    /** 玄甲冲击波特效对象池键 */
    private readonly _waveEffectPoolKey = 'equipmentSetShockwave';
    /** 同次多道冲击波共用资源注册任务 */
    private _waveEffectLoading: Promise<void> = null;
    /** 轻度击退距离 */
    private readonly _waveKnockbackDistance = 100;
    /** 轻度击退持续秒数 */
    private readonly _waveKnockbackDuration = 0.5;

    constructor(
        /** 所属英雄属性 */
        private readonly _hero: HeroStats,
        /** 本局装备快照 */
        sets: readonly ActiveEquipmentSet[],
    ) {
        for (const set of this.triggerSets(sets)) {
            /** 同类混品质时，触发效果取实际已激活的最高档，常驻属性仍分别累计 */
            const previous = this._sets.get(set.row.effectKey);
            if (previous === undefined || set.count > previous.count) this._sets.set(set.row.effectKey, set);
        }
        /** 召唤套装 */
        const summon = this._sets.get('underworldSet');
        if (summon !== undefined) {
            /** 五件套增加召唤名额，开局不等待冷却 */
            const count = summon.row.effectValue_1[1] + (summon.count >= 5 ? summon.row.effectValue_3[0] : 0);
            for (let index = 0; index < count; index++) this._summons.push({ unitId: 0, readyAt: this.now, pending: false });
        }
    }

    /** 城市不触发召唤、落雷、印记爆炸和反击波，常驻属性仍按完整装备计算。 */
    private triggerSets(sets: readonly ActiveEquipmentSet[]) {
        if (!app.combatData.useCityRifle) return sets;
        return sets.filter(set => !['underworldSet', 'tianshiSet', 'zhongkuiSet', 'demonGuardSet'].includes(set.row.effectKey));
    }

    /** 战斗时间统一跟随暂停系统 */
    private get now() { return app.combatData.battleTimeSystem.elapsedSeconds; }

    /** 套装组合未变时保留全部状态，变化时撤销旧召唤、标记与临时加成 */
    public replaceSets(sets: readonly ActiveEquipmentSet[]) {
        /** 同类效果取当前实际激活的最高档 */
        const next = new Map<string, ActiveEquipmentSet>();
        for (const set of this.triggerSets(sets)) {
            /** 当前同类候选 */
            const previous = next.get(set.row.effectKey);
            if (previous === undefined || set.count > previous.count) next.set(set.row.effectKey, set);
        }
        if (next.size === this._sets.size && Array.from(next).every(([key, set]) => {
            /** 原套装数量与品质相同则无需重建 */
            const previous = this._sets.get(key);
            return previous !== undefined && previous.count === set.count && previous.row.setKey === set.row.setKey;
        })) return false;
        this._setVersion++;
        if (this._critBonus > 0) this._hero.addCritDamage(-this._critBonus);
        this._critBonus = 0;
        for (const summon of this._summons) {
            /** 召唤物可能已正常死亡并注销，仅回收仍存活的旧套装召唤物 */
            const unit = app.combatData.unitRegistrySystem.getUnit(summon.unitId);
            if (unit !== undefined) (unit.controller as UnitController).recycle();
        }
        this._summons.length = 0;
        for (const mark of this._marks.values()) if (mark.visual !== null) app.objectPoolManager.recycle(this._markEffectPoolKey, mark.visual);
        this._marks.clear();
        for (const wave of this._waves) app.objectPoolManager.recycle(this._waveEffectPoolKey, wave.visual);
        this._waves.length = 0;
        for (const visual of this._visuals) visual.node.destroy();
        this._visuals.length = 0;
        this._sets.clear();
        for (const [key, set] of next) this._sets.set(key, set);
        /** 阴司召唤名额按新套装重新建立，保留其他技能与角色状态 */
        const summon = this._sets.get('underworldSet');
        if (summon !== undefined) {
            /** 新组合提供的召唤数量 */
            const count = summon.row.effectValue_1[1] + (summon.count >= 5 ? summon.row.effectValue_3[0] : 0);
            for (let index = 0; index < count; index++) this._summons.push({ unitId: 0, readyAt: this.now, pending: false });
        }
        return true;
    }

    /** 大型怪物条件仅作用于玩家直接伤害 */
    public getDirectDamageBonusPercent(target: UnitStats) {
        /** 走阴法衣配置 */
        const set = this._sets.get('shamanSet');
        return set !== undefined && set.count >= 4 && this.isLarge(target)
            ? set.row.effectValue_2[0] : 0;
    }

    /** 伤害结算前施加印记，致死攻击也能引爆 */
    public beforeDirectHit(target: UnitStats) {
        /** 钟馗套装配置 */
        const set = this._sets.get('zhongkuiSet');
        if (set !== undefined && this.now >= this._markReadyAt && this.roll(set.count >= 4 ? set.row.effectValue_2[0] : set.row.effectValue_1[0])) {
            /** 目标本次生命周期编号 */
            const runtime = app.combatData.unitRegistrySystem.getUnitByNode(target.node);
            /** 目标本次注册编号 */
            const id = runtime.unitId;
            /** 已有印记，刷新时复用原表现 */
            const previous = this._marks.get(id);
            if (previous === undefined) {
                /** 加载期间先登记印记，致死攻击仍按原规则引爆 */
                const mark: SetMark = { stats: target, body: runtime.body, expiresAt: this.now + set.row.effectValue_1[1], visual: null };
                this._marks.set(id, mark);
                this.spawnMarkEffect(id, mark).catch(error => console.error('[EquipmentSet] 伏魔印记特效生成失败', error));
            } else {
                previous.expiresAt = this.now + set.row.effectValue_1[1];
            }
            this._markReadyAt = this.now + set.row.effectValue_1[2];
        }
    }

    /** 在身体世界坐标播放根节点动画，表现跟随现有印记生命周期 */
    private async spawnMarkEffect(id: number, mark: SetMark) {
        /** 本次印记所属注册表与特效根节点，用于识别异步切局 */
        const registry = app.combatData.unitRegistrySystem;
        const effectRoot = app.combatData.worldRoot.effectRoot;
        if (!app.objectPoolManager.hasConfig(this._markEffectPoolKey)) {
            if (this._markEffectLoading === null) {
                this._markEffectLoading = app.objectPoolManager.registerConfigByPath(
                    this._markEffectPoolKey, 'heroSkill/weapon/suit/prefab/fumo', 0, 20, 'skill',
                );
            }
            try {
                await this._markEffectLoading;
            } finally {
                this._markEffectLoading = null;
            }
        }
        // 加载跨帧后印记可能已被引爆、到期，或原目标已回收。
        if (!effectRoot.isValid || registry !== app.combatData.unitRegistrySystem || this._marks.get(id) !== mark
            || !registry.hasUnit(id) || mark.expiresAt <= this.now || mark.stats.currentHp <= 0) return;
        /** 随印记回收的伏魔表现，不按单轮动画时长自动回池 */
        const node = await app.objectPoolManager.spawnAndInit(this._markEffectPoolKey, undefined, effectRoot, mark.body.worldPosition);
        // 取池跨帧期间再次校验，避免节点复用后把印记挂到新怪物。
        if (!effectRoot.isValid || registry !== app.combatData.unitRegistrySystem) {
            node.destroy();
            return;
        }
        if (this._marks.get(id) !== mark || !registry.hasUnit(id) || mark.expiresAt <= this.now || mark.stats.currentHp <= 0) {
            app.objectPoolManager.recycle(this._markEffectPoolKey, node);
            return;
        }
        node.layer = this._hero.node.layer;
        node.getChildByName('img').layer = node.layer;
        node.setWorldPosition(mark.body.worldPosition);
        node.active = true;
        node.getComponent(Animation).play();
        mark.visual = node;
    }

    /** 实际命中后触发落雷，先占用冷却再造成任何套装伤害 */
    public afterDirectHit(position: Vec3, targetId: number) {
        /** 天师套装配置 */
        const set = this._sets.get('tianshiSet');
        if (set !== undefined && this.now >= this._lightningReadyAt && this.roll(set.count >= 4 ? set.row.effectValue_2[0] : set.row.effectValue_1[0])) {
            this._lightningReadyAt = this.now + set.row.effectValue_1[2];
            /** 施放时锁定攻击伤害，额外落雷共用快照 */
            const damage = this._hero.attack * set.row.effectValue_1[1] / 100;
            this.strike(position, damage);
            /** 首次落雷后仍存活的额外目标，不重复原目标 */
            const candidates = set.count >= 5 ? app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY)
                .filter(unit => unit.unitId !== targetId && unit.campId === 2 && unit.stats.currentHp > 0) : [];
            /** 不足额外目标数量时，仅对现有目标各追加一次 */
            const extraCount = set.count >= 5 ? Math.min(set.row.effectValue_3[0], candidates.length) : 0;
            for (let index = 0; index < extraCount; index++) {
                /** 随机候选下标 */
                const randomIndex = Math.floor(Math.random() * candidates.length);
                /** 随机额外目标 */
                const extra = candidates.splice(randomIndex, 1)[0];
                if (app.combatData.unitRegistrySystem.hasUnit(extra.unitId) && extra.stats.currentHp > 0) {
                    this.strike(extra.node.worldPosition, damage);
                }
            }
        }
    }

    /** 死亡始终清理印记；只有玩家直接击杀触发套装击杀效果 */
    public onEnemyDeath(target: UnitStats, directKill: boolean) {
        if (this._sets.size === 0) return;
        /** 死亡单位编号 */
        const id = app.combatData.unitRegistrySystem.getUnitByNode(target.node).unitId;
        /** 当前印记 */
        const mark = this._marks.get(id);
        this._marks.delete(id);
        if (mark !== undefined && mark.visual !== null) app.objectPoolManager.recycle(this._markEffectPoolKey, mark.visual);
        if (directKill) {
            /** 山野行装配置 */
            const traveler = this._sets.get('travelerSet');
            if (traveler !== undefined && traveler.count >= 5 && this.roll(traveler.row.effectValue_3[0])) {
                this._hero.heal(this._hero.maxHealth * traveler.row.effectValue_3[1] / 100);
            }
            /** 游方道装配置 */
            const taoist = this._sets.get('taoistSet');
            if (taoist !== undefined && taoist.count >= 5 && this.roll(taoist.row.effectValue_3[0])) {
                if (this._critBonus === 0) {
                    this._critBonus = taoist.row.effectValue_3[1];
                    this._hero.addCritDamage(this._critBonus);
                }
                this._critExpiresAt = this.now + taoist.row.effectValue_3[2];
            }
            /** 巡夜更衣配置 */
            const watchman = this._sets.get('watchmanSet');
            if (watchman !== undefined && watchman.count >= 4) {
                this._hero.addEquipmentSetShield(this._hero.maxHealth * watchman.row.effectValue_2[0] / 100,
                    this._hero.maxHealth * (watchman.count >= 5 ? watchman.row.effectValue_3[0] : this._baseShieldCap) / 100);
            }
            /** 走阴法衣配置 */
            const shaman = this._sets.get('shamanSet');
            if (shaman !== undefined && shaman.count >= 5 && this.isLarge(target) && this.roll(shaman.row.effectValue_3[0])) {
                this.dropGold(target.node.worldPosition.clone(), shaman.row.effectValue_3[1]);
            }
            if (mark !== undefined && mark.expiresAt > this.now) {
                /** 钟馗爆炸配置 */
                const set = this._sets.get('zhongkuiSet');
                /** 固定半径仅接受五件套修正 */
                const radius = this._explosionRadius * (set.count >= 5 ? 1 + set.row.effectValue_3[0] / 100 : 1);
                this.showVisual(target.node.worldPosition, radius, 0.3);
                this.damageArea(target.node.worldPosition, radius, this._hero.attack * set.row.effectValue_1[3] / 100);
            }
        }
    }

    /** 在死亡结算注销单位前，按实际死亡时间开始该名额的冷却 */
    public onSummonDeath(target: UnitStats) {
        /** 死亡单位当前生命周期，避免对象池复用混淆 */
        const unitId = app.combatData.unitRegistrySystem.getUnitByNode(target.node).unitId;
        /** 仅处理本套装实际生成的骷髅兵 */
        const summon = this._summons.find(value => value.unitId === unitId);
        if (summon !== undefined) {
            summon.unitId = 0;
            summon.readyAt = this.now + this.summonInterval(this._sets.get('underworldSet'));
        }
    }

    /** 敌方攻击命中玩家时触发，护盾吸收也属于受击 */
    public onAttacked(casterNode: Node) {
        /** 玄甲套装配置 */
        const set = this._sets.get('demonGuardSet');
        if (set === undefined) return;
        /** 攻击者可能随跨帧弹丸死亡，只对仍在注册表中的敌人反击 */
        const source = app.combatData.unitRegistrySystem.getUnitByNode(casterNode);
        if (source === null || source.campId !== 2) return;
        if (!this.roll(set.count >= 4 ? set.row.effectValue_2[0] : set.row.effectValue_1[0])) return;
        /** 玩家出生位置快照 */
        const position = this._hero.node.worldPosition.clone();
        /** 指向攻击者的角度，重合时零角度即向右 */
        const angle = Math.atan2(source.node.worldPosition.y - position.y, source.node.worldPosition.x - position.x);
        /** 五件套追加冲击波数量 */
        const count = 1 + (set.count >= 5 ? set.row.effectValue_3[0] : 0);
        for (let index = 0; index < count; index++) {
            /** 多道冲击波均匀向四周释放 */
            const directionAngle = angle + index * Math.PI * 2 / count;
            this.spawnWave(position.clone(), new Vec3(Math.cos(directionAngle), Math.sin(directionAngle), 0),
                this._hero.attack * set.row.effectValue_1[1] / 100)
                .catch(error => console.error('[EquipmentSet] 玄甲冲击波生成失败', error));
        }
    }

    /** 特效取池完成后同步开始位移和伤害，默认朝向为本地正 X 轴 */
    private async spawnWave(position: Vec3, direction: Vec3, damage: number) {
        /** 本次触发所属的特效根节点 */
        const effectRoot = app.combatData.worldRoot.effectRoot;
        if (!app.objectPoolManager.hasConfig(this._waveEffectPoolKey)) {
            if (this._waveEffectLoading === null) {
                this._waveEffectLoading = app.objectPoolManager.registerConfigByPath(
                    this._waveEffectPoolKey, 'heroSkill/weapon/suit/prefab/shockwave', 0, 12, 'skill',
                );
            }
            try {
                await this._waveEffectLoading;
            } finally {
                this._waveEffectLoading = null;
            }
        }
        // 加载跨帧后本局已结束，取消尚未生成的冲击波。
        if (!effectRoot.isValid) return;
        /** 随冲击波移动并在射程终点回收的表现节点 */
        const node = await app.objectPoolManager.spawnAndInit(this._waveEffectPoolKey, undefined, effectRoot, position);
        // 分帧取池期间可能切局，不把旧表现留在新战斗中。
        if (!effectRoot.isValid) {
            node.destroy();
            return;
        }
        node.layer = this._hero.node.layer;
        node.angle = Math.atan2(direction.y, direction.x) * 180 / Math.PI;
        node.setScale(1, 1, 1);
        /** 图片宽高按实际冲击波宽度统一设置，清除预制体非等比缩放 */
        const image = node.getChildByName('img');
        image.layer = node.layer;
        image.setScale(1, 1, 1);
        image.getComponent(UITransform).setContentSize(this._waveWidth, this._waveWidth);
        node.active = true;
        /** 默认动画在完整行进时间内播放一次 */
        const animation = node.getComponent(Animation);
        animation.play();
        animation.getState(animation.defaultClip.name).speed = animation.defaultClip.duration / (this._waveLength / this._waveSpeed);
        this._waves.push({ position, direction, damage, distance: 0, hitIds: new Set(), visual: node });
    }

    /** 借用英雄已有更新入口，仅维护实际激活的计时状态 */
    public tick(dt: number) {
        if (dt <= 0 || this._sets.size === 0) return;
        if (this._critBonus > 0 && this.now >= this._critExpiresAt) {
            this._hero.addCritDamage(-this._critBonus);
            this._critBonus = 0;
        }
        for (const visual of this._visuals) {
            if (visual.remaining > 0) visual.remaining = Math.max(0, visual.remaining - dt);
            visual.node.active = visual.remaining > 0;
        }
        for (const [id, mark] of this._marks) {
            if (this.now >= mark.expiresAt || !app.combatData.unitRegistrySystem.hasUnit(id)) {
                if (mark.visual !== null) app.objectPoolManager.recycle(this._markEffectPoolKey, mark.visual);
                this._marks.delete(id);
            } else if (mark.visual !== null) {
                mark.visual.setWorldPosition(mark.body.worldPosition);
            }
        }
        this.updateWaves(dt);
        /** 阴司套装配置 */
        const set = this._sets.get('underworldSet');
        if (set !== undefined && this._hero.currentHp > 0) {
            for (let index = 0; index < this._summons.length; index++) {
                /** 每个名额只在死亡冷却完成后生成一次 */
                const summon = this._summons[index];
                if (summon.unitId === 0 && !summon.pending && this.now >= summon.readyAt) {
                    summon.pending = true;
                    this.spawnSkeleton(set, summon, index).catch(error => {
                        summon.pending = false;
                        summon.readyAt = this.now + this.summonInterval(set);
                        console.error('[EquipmentSet] 骷髅兵召唤失败', error);
                    });
                }
            }
        }
    }

    /** 冲击波按每帧经过的矩形扫掠，避免高速穿透漏伤 */
    private updateWaves(dt: number) {
        for (let index = this._waves.length - 1; index >= 0; index--) {
            /** 当前波头 */
            const wave = this._waves[index];
            /** 本次实际移动长度 */
            const step = Math.min(this._waveLength - wave.distance, dt * this._waveSpeed);
            /** 空间哈希返回的沿途目标 */
            const targets = app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition(wave.position, 1, wave.direction, step, this._waveWidth);
            for (const target of targets) {
                if (target.campId === 2 && !wave.hitIds.has(target.unitId)) {
                    wave.hitIds.add(target.unitId);
                    (target.stats as UnitStats).takeDamage(wave.damage, this._hero.node, false, 0, true);
                    // 致死命中不再施加击退，存活目标沿冲击波前进方向轻推。
                    if (target.stats.currentHp > 0 && app.combatData.unitRegistrySystem.hasUnit(target.unitId)) {
                        app.combatData.battleEffectSystem.applyKnockbackEffect(
                            wave.direction, this._waveKnockbackDistance, this._waveKnockbackDuration, target.node,
                        );
                    }
                }
            }
            wave.distance += step;
            wave.position.x += wave.direction.x * step;
            wave.position.y += wave.direction.y * step;
            wave.visual.setWorldPosition(wave.position);
            if (wave.distance >= this._waveLength) {
                app.objectPoolManager.recycle(this._waveEffectPoolKey, wave.visual);
                this._waves.splice(index, 1);
            }
        }
    }

    /** 一次落雷及其范围伤害 */
    private strike(position: Vec3, damage: number) {
        this.playLightningEffect(position.clone()).catch(error => console.error('[EquipmentSet] 天师落雷特效播放失败', error));
        this.damageArea(position, this._lightningRadius, damage);
    }

    /** 复用奔雷诀特效和音效，表现直径始终对应套装伤害范围 */
    private async playLightningEffect(position: Vec3) {
        /** 本次落雷所属的战斗特效根节点 */
        const effectRoot = app.combatData.worldRoot.effectRoot;
        if (!app.objectPoolManager.hasConfig(this._lightningEffectPoolKey)) {
            if (this._lightningEffectLoading === null) {
                this._lightningEffectLoading = app.objectPoolManager.registerConfigByPath(
                    this._lightningEffectPoolKey, 'heroSkill/weapon/chainLightning/prefab/frame_3', 0, 8, 'skill',
                );
            }
            try {
                await this._lightningEffectLoading;
            } finally {
                this._lightningEffectLoading = null;
            }
        }
        // 资源加载跨帧后已退出本局时，取消本次表现。
        if (!effectRoot.isValid) return;
        /** 按实际伤害直径换算，与奔雷诀使用相同缩放方式 */
        const scale = this._lightningRadius * 2 / this._lightningEffectBaseDiameter;
        /** 自动播放默认动画并在结束后回收的落雷节点 */
        const node = await app.objectPoolManager.spawnEffectAndRecycle(this._lightningEffectPoolKey, effectRoot, position, scale);
        // 分帧取池期间也可能退出本局，不能向新一局播放音效。
        if (!effectRoot.isValid) {
            node.destroy();
            return;
        }
        app.audioMgr.playChainLightningClip();
    }

    /** 明确来源的套装伤害不读取词条、暴击、技能范围或彩词条加成 */
    private damageArea(position: Vec3, radius: number, damage: number) {
        /** 已通过空间哈希筛选的范围目标 */
        const targets = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(position, 1, radius);
        for (const target of targets) {
            if (target.campId === 2) (target.stats as UnitStats).takeDamage(damage, this._hero.node, false, 0, true);
        }
    }

    /** 阴司四件套覆盖间隔 */
    private summonInterval(set: ActiveEquipmentSet) {
        return set.count >= 4 ? set.row.effectValue_2[0] : set.row.effectValue_1[0];
    }

    /** 召唤单位使用友军阵营及召唤物 AI，伤害来源保持召唤物自身 */
    private async spawnSkeleton(set: ActiveEquipmentSet, summon: SetSummon, index: number) {
        /** 换装期间的旧召唤请求不得生成或登记到新套装 */
        const version = this._setVersion;
        /** 当前战斗对象，异步返回时检查是否已换局 */
        const combat = app.combatData;
        /** 本次异步生成所属的注册表与英雄节点，换局后不得写入新注册表 */
        const registry = combat.unitRegistrySystem;
        const heroNode = this._hero.node;
        /** 骷髅兵配置 */
        const row = app.dataConfig.getTable<Record<string, UnitInitData>>('unitData')[String(set.row.effectValue_1[2])];
        /** 骷髅兵出生位置，分散在玩家左右 */
        const position = heroNode.worldPosition.clone();
        position.x += (index % 2 === 0 ? 1 : -1) * 40;
        await SummonEffect.play(position, async () => {
            try {
                // 动画跨帧后已换局或玩家死亡，本次召唤正常取消。
                if (version !== this._setVersion || registry !== app.combatData.unitRegistrySystem || !heroNode.isValid || this._hero.isDead) return;
                /** 在实际生成时锁定角色属性、移动速度和回血量，攻击间隔沿用骷髅兵配置。 */
                const data: UnitInitData = { ...row,
                    attack: this._hero.attack,
                    health: this._hero.maxHealth * this._summonHealthRatio,
                    armor: this._hero.armor,
                    speed: this._hero.speed,
                    naturalHpRegen: this._hero.naturalHpRegen,
                    runtimeCampId: 1, brainTypeOverride: 'summon', useHeroFallback: false,
                    excludeFromVictoryCondition: true, dropPoolId: 0 };
                /** 在动画事件帧从对象池取出的骷髅兵 */
                const node = await app.objectPoolManager.spawnAndInit(row.key, data, combat.worldRoot.entityRoot, position);
                // 对象池生成跨帧，战斗根节点销毁或玩家死亡后取消生成。
                if (version !== this._setVersion || registry !== app.combatData.unitRegistrySystem || !heroNode.isValid || this._hero.isDead) {
                    node.destroy();
                    return;
                }
                summon.unitId = registry.getUnitByNode(node).unitId;
            } catch (error) {
                summon.readyAt = this.now + this.summonInterval(set);
                throw error;
            } finally {
                summon.pending = false;
            }
        });
    }
    /** 精英与首领均归类为大型怪物 */
    private isLarge(target: UnitStats) {
        return target.unitController.unitType === 'elites' || target.unitController.unitType === 'boss';
    }

    /** 百分数概率判定 */
    private roll(chance: number) { return Math.random() * 100 < chance; }

    /** 额外金币仍走现有掉落及拾取链路 */
    private dropGold(position: Vec3, count: number) {
        /** 金币物品配置 */
        const item = app.itemRuntimeData.getItemRuntime(501);
        /** 金币掉落初始化参数 */
        const data: DropItemInitData = { itemId: 501, count, source: 'monster',
            logicalRewardId: app.combatData.dropRegistrySystem.trackLogicalReward({ itemId: 501, count, source: 'monster', experienceMultiplier: 1 }, position),
            spawnWorldPosition: position, targetWorldPosition: position,
            spawnDelaySec: 0, experienceMultiplier: 1, autoRecycleDelaySec: 10, isBossDrop: false };
        app.objectPoolManager.spawnAndInit(getDropItemPoolKey(item), data, app.combatData.worldRoot.entityRoot, position)
            .catch(error => console.error('[EquipmentSet] 套装金币掉落失败', error));
    }

    /** 复用轻量绘制节点，表现尺寸完全独立于词条 */
    private showVisual(position: Vec3, radius: number, duration: number) {
        /** 空闲表现对象 */
        let visual = this._visuals.find(value => value.remaining <= 0);
        if (visual === undefined) {
            /** 本局特效节点 */
            const node = new Node('equipmentSetEffect');
            node.layer = this._hero.node.layer;
            app.combatData.worldRoot.effectRoot.addChild(node);
            visual = { node, graphics: node.addComponent(Graphics), remaining: 0 };
            this._visuals.push(visual);
        }
        visual.remaining = duration;
        visual.node.active = true;
        visual.node.setWorldPosition(position);
        visual.graphics.clear();
        visual.graphics.lineWidth = 3;
        visual.graphics.strokeColor = new Color(255, 220, 100, 220);
        visual.graphics.circle(0, 0, radius);
        visual.graphics.stroke();
        return visual;
    }
}

