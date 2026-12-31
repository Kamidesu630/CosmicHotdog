import { CityBarrageView } from './cityBarrageView';
import { Color, Graphics, isValid, Node, Vec3 } from 'cc';
import app from '../../../app';
import { CITY_TILE_SIZE } from './mapGeneration/cityRoadLayout';
import type { BattleUnitRuntime } from './unitRegistrySystem';

/** 共用支援选点半径，仅约束落点中心。 */
export const CITY_SUPPORT_RADIUS = 300;
/** 初始四枚，间距、半径、伤害倍率和表现时序暂定。 */
export const AIRSTRIKE_SPACING = 192;
/** 单次爆炸半径、飞入耗时、相邻爆点间隔、余焰时长、每枚攻击倍率。 */
export const STRIKE = { blast: true as const, radius: 128, lead: 0.56, interval: 0.22, fade: 0.64, multiplier: 2 };

/** 只有显式标记爆炸的圆形效果可参与强化，不改变选点上限、爆点间距或扫射矩形。 */
export function cityBlastRadius(effect: { blast: true; radius: number }) {
    /** 旧局无成长时保持原半径。 */
    const entries = app.combatData.cityEntries;
    if (!entries) return effect.radius;
    if (effect === BARRAGE) return effect.radius * entries.barrageRadiusScale;
    return effect.radius * (effect === STRIKE ? entries.airstrikeRadiusScale : entries.blastScale);
}

/** 没有成长数据的旧局仍使用四个爆点。 */
export function airstrikeCount() {
    /** 当前局已选成长。 */
    const entries = app.combatData.cityEntries;
    return entries ? entries.airstrikeCount : 4;
}

/** 在施放成功时取一次倍率，已进入冷却的支援不回溯。 */
export function citySupportCooldown(base: number, skill?: 'airstrike' | 'strafe' | 'naval' | 'barrage') {
    /** 仅使用局内支援冷却词条，不影响枪械。 */
    const entries = app.combatData.cityEntries;
    if (!entries) return base;
    if (skill === 'airstrike') return base * entries.airstrikeCooldownScale;
    if (skill === 'strafe') return base * entries.strafeCooldownScale;
    if (skill === 'naval') return base * entries.navalCooldownScale;
    if (skill === 'barrage') return base * entries.barrageCooldownScale;
    return base * entries.cooldownScale;
}
/** 轰炸方向，在释放时锁定。 */
type Axis = 'x' | 'y';

/** 世界坐标下的首关空袭。由技能面板驱动战斗时钟，暂停时不推进。 */
export class CityAirstrike {
    /** 循环复用查询坐标。 */
    private readonly point = new Vec3();
    /** 锁定的目标与方向。 */
    private readonly center = new Vec3();
    private direction: Axis = 'x';
    /** 仅飞行期间持有显示层。 */
    private view: Graphics = null;
    /** 本轮经过秒数和已结算的爆点数。 */
    private elapsed = 0;
    private impacts = 0;
    /** 释放时锁定数量和半径，飞行中升级只影响下一轮。 */
    private count = 4;
    private radius = STRIKE.radius;
    /** 释放时的英雄攻击快照，不借用其他技能的升级和统计。 */
    private readonly damage = [{ effectId: 0, name: '空袭支援', effectKey: 'damage', value: 0, duration: 0 }];

    /** 使用现有空间索引，过滤同阵营、失活及不可命中的单位。 */
    private enemies(x: number, y: number, radius: number) {
        /** 阵营以当前登记的玩家单位为准。 */
        const registry = app.combatData.unitRegistrySystem;
        const hero = registry.getUnitByNode(app.combatData.heroData.node);
        this.point.set(x, y, 0);
        return registry.findTargetsInRangeByWorldPosition(this.point, hero.campId, radius);
    }

    /** 按本轮各圆的并集估计覆盖数量，重叠处只计一个敌人。 */
    private coverage(x: number, y: number, axis: Axis, enemies: BattleUnitRuntime[]) {
        /** 覆盖总数。 */
        let count = 0;
        /** 半径只在一次覆盖查询前读取。 */
        const radiusSquared = cityBlastRadius(STRIKE) ** 2;
        /** 奇数居中，偶数错开半格，最近点限制在首尾之间。 */
        const half = (airstrikeCount() - 1) / 2;
        for (const unit of enemies) {
            /** 与最近爆点的轴向及横向距离。 */
            const pos = unit.node.worldPosition;
            const along = Math.abs(axis === 'x' ? pos.x - x : pos.y - y);
            const across = axis === 'x' ? pos.y - y : pos.x - x;
            const delta = along - AIRSTRIKE_SPACING * (half - Math.max(0, Math.round(half - along / AIRSTRIKE_SPACING)));
            if (delta * delta + across * across <= radiusSquared) count++;
        }
        return count;
    }

    /** 比较到实际路网轴线的距离。交叉口按覆盖数，平局取更近的道路。 */
    public axis(x: number, y: number, nearby?: BattleUnitRuntime[]): Axis {
        /** 最近路口及两个方向到街道中心的距离。 */
        const roads = app.combatData.playerCollisionSystem.cityRoads;
        const junction = roads.junction(x / CITY_TILE_SIZE, y / CITY_TILE_SIZE);
        const dx = Math.abs(x - junction.x);
        const dy = Math.abs(y - junction.y);
        // 分别向两条路的中段投影，复用路网自身的可通行宽度。
        if (roads.isWalkable(x, junction.y + CITY_TILE_SIZE, 0)
            && roads.isWalkable(junction.x + CITY_TILE_SIZE, y, 0)) {
            /** 一次取样比较两个方向。 */
            const targets = nearby ?? this.enemies(x, y, AIRSTRIKE_SPACING * (airstrikeCount() - 1) / 2 + cityBlastRadius(STRIKE));
            const difference = this.coverage(x, y, 'x', targets) - this.coverage(x, y, 'y', targets);
            if (difference !== 0) return difference > 0 ? 'x' : 'y';
        }
        return dx < dy ? 'y' : 'x';
    }

    /** 自动选择覆盖最多的落点，候选采样上限避免高密度时全量两两比较。 */
    public autoTarget(x: number, y: number) {
        /** 爆炸可延伸到选点圆外。 */
        const targets = this.enemies(x, y, CITY_SUPPORT_RADIUS + AIRSTRIKE_SPACING * (airstrikeCount() - 1) / 2 + cityBlastRadius(STRIKE));
        /** 无有效覆盖时保持待命。 */
        let best: { x: number; y: number } = null;
        let score = 0;
        /** 暂取最多 32 个敌人作为候选中心。 */
        const step = Math.max(1, Math.ceil(targets.length / 32));
        for (let i = 0; i < targets.length; i += step) {
            /** 投影到合法圆内，仅中心点受限。 */
            const pos = targets[i].node.worldPosition;
            const dx = pos.x - x;
            const dy = pos.y - y;
            const scale = CITY_SUPPORT_RADIUS / Math.max(CITY_SUPPORT_RADIUS, Math.hypot(dx, dy));
            const cx = x + dx * scale;
            const cy = y + dy * scale;
            const hits = this.coverage(cx, cy, this.axis(cx, cy, targets), targets);
            if (hits > score) {
                score = hits;
                best = { x: cx, y: cy };
            }
        }
        return best;
    }

    /** 飞机与爆炸使用程序绘制占位，挂在战场特效层，跟随镜头滚动。 */
    public cast(x: number, y: number, axis: Axis) {
        this.center.set(x, y, 0);
        this.direction = axis;
        this.radius = cityBlastRadius(STRIKE);
        this.count = airstrikeCount();
        this.elapsed = this.impacts = 0;
        this.damage[0].value = app.combatData.heroData.stats.attack * STRIKE.multiplier;
        /** 局内世界特效层。 */
        const root = app.combatData.worldRoot.effectRoot;
        const node = new Node('CityAirstrike');
        node.layer = root.layer;
        root.addChild(node);
        node.setWorldPosition(this.center);
        node.angle = axis === 'x' ? 0 : 90;
        this.view = node.addComponent(Graphics);
        this.tick(0);
    }

    /** 跨帧时逐个补结算，每个爆点重新查询敌人实时位置。 */
    public tick(dt: number) {
        if (!this.view) return;
        this.elapsed += dt;
        /** 相对首枚引爆的时间。 */
        const time = this.elapsed - STRIKE.lead;
        while (this.impacts < this.count && time >= this.impacts * STRIKE.interval) {
            /** 当前爆点的世界坐标。 */
            const offset = (this.impacts++ - (this.count - 1) / 2) * AIRSTRIKE_SPACING;
            const x = this.center.x + (this.direction === 'x' ? offset : 0);
            const y = this.center.y + (this.direction === 'y' ? offset : 0);
            const context = { sourceType: 'cityAirstrike', sourceId: 0, casterNode: app.combatData.heroData.node };
            for (const target of this.enemies(x, y, this.radius)) {
                app.combatData.battleEffectSystem.applyEffectList(this.damage, context, target.node, target);
            }
        }
        if (time >= STRIKE.interval * (this.count - 1) + STRIKE.fade) {
            this.destroy();
            return;
        }
        this.draw(time);
    }

    /** 各落点的预警环、火球和冲击波与判定共用同一时间线。 */
    private draw(time: number) {
        /** 绘图局部横轴沿选中的道路。 */
        const g = this.view;
        g.clear();
        for (let i = 0; i < this.count; i++) {
            /** 归一化爆炸进度，负值为预警。 */
            const phase = (time - i * STRIKE.interval) / STRIKE.fade;
            const x = (i - (this.count - 1) / 2) * AIRSTRIKE_SPACING;
            if (phase >= 1) continue;
            if (phase < 0) {
                g.lineWidth = 3;
                g.strokeColor = new Color(255, 150, 58, 192);
                g.circle(x, 0, this.radius);
                g.stroke();
                continue;
            }
            /** 火球先扩张再熄灭。 */
            const fade = 1 - phase;
            const radius = this.radius * Math.min(1, 0.38 + phase * 3);
            g.strokeColor = new Color(255, 210, 105, 230 * fade);
            g.lineWidth = 9 * fade;
            g.circle(x, 0, radius);
            g.stroke();
            g.fillColor = new Color(255, 81, 14, 186 * fade);
            g.circle(x, 0, radius * 0.85);
            g.fill();
            g.fillColor = new Color(255, 232, 117, 255 * fade);
            g.circle(x, 0, radius * 0.65 * fade);
            g.fill();
            g.fillColor = new Color(255, 255, 242, 240 * fade);
            g.circle(x, 0, radius * 0.35 * fade);
            g.fill();
        }
        /** 机头稍早于爆点到达。 */
        const nose = (time / STRIKE.interval - (this.count - 1) / 2) * AIRSTRIKE_SPACING + 135;
        drawPlane(g, nose);
    }

    /** 退出时停止余下爆点。 */
    public destroy() {
        if (isValid(this.view, true)) this.view.node.destroy();
        this.view = null;
    }
}

/** 两种空中支援共用临时机身图形。 */
function drawPlane(g: Graphics, nose: number) {
    g.fillColor = new Color(255, 175, 53, 214);
    g.moveTo(nose - 124, -9); g.lineTo(nose - 196, 0); g.lineTo(nose - 124, 9); g.close(); g.fill();
    g.fillColor = new Color(76, 98, 98);
    g.strokeColor = new Color(24, 29, 33);
    g.lineWidth = 4;
    g.moveTo(nose, 0);
    for (const side of [1, -1]) {
        /** 上下对称的机身、主翼和尾翼。 */
        const half = [[24, 11], [51, 13], [92, 83], [107, 83], [86, 12], [116, 9], [136, 31], [146, 31], [136, 0]];
        if (side < 0) half.reverse();
        for (const [x, y] of half) g.lineTo(nose - x, y * side);
    }
    g.close(); g.fill(); g.stroke();
    g.fillColor = new Color(136, 207, 226);
    g.ellipse(nose - 35, 0, 16, 6); g.fill();
}

/** 扫射矩形与分段时序暂定，预览、特效、碰撞共用。 */
export const STRAFE = { length: 480, halfWidth: 64, steps: 6, interval: 0.12, lead: 0.18, multiplier: 1.5 };

/** 当前可用的扫射长度，选点、自动搜索与施放共用。 */
export function strafeLength() {
    /** 旧局保持基础长度。 */
    const entries = app.combatData.cityEntries;
    return STRAFE.length * (entries ? entries.strafeLengthScale : 1);
}

/** 空降兵直线支援，以选点为局部原点，正向为玩家指向选点的方向。 */
export class CityStrafe {
    /** 当前效果与已结算段数。 */
    private view: Graphics = null;
    private elapsed = 0;
    private segments = 0;
    /** 本轮锁定的矩形长度。 */
    private length = STRAFE.length;
    /** 释放时锁定的单位向量。 */
    private dx = 0;
    private dy = 0;
    /** 复用空间查询坐标。 */
    private readonly point = new Vec3();
    /** 每次扫射每个敌人最多受击一次。 */
    private readonly hit = new Set<number>();
    /** 锁定施放时攻击力。 */
    private readonly damage = [{ effectId: 0, name: '机炮扫射', effectKey: 'damage', value: 0, duration: 0 }];

    private targets(x: number, y: number, radius: number) {
        /** 复用战场阵营和空间索引。 */
        const registry = app.combatData.unitRegistrySystem;
        this.point.set(x, y, 0);
        return registry.findTargetsInRangeByWorldPosition(this.point,
            registry.getUnitByNode(app.combatData.heroData.node).campId, radius);
    }

    /** 选择最近的有效方向，将起点放在目标前方路径上，最多距角色 300。 */
    public autoTarget(x: number, y: number) {
        /** 最近目标距离与位置。 */
        let distance = Infinity;
        let target: Vec3 = null;
        /** 仅起点受选点上限约束。 */
        const reach = CITY_SUPPORT_RADIUS + strafeLength();
        for (const unit of this.targets(x, y, reach)) {
            /** 同点无法确定方向。 */
            const pos = unit.node.worldPosition;
            const d = Math.hypot(pos.x - x, pos.y - y);
            if (d > 0 && d < distance && d <= reach) {
                distance = d;
                target = pos;
            }
        }
        if (!target) return null;
        /** 暂定取半程，远端按最大选点半径截取。 */
        const scale = Math.min(0.5, CITY_SUPPORT_RADIUS / distance);
        return { x: x + (target.x - x) * scale, y: y + (target.y - y) * scale };
    }

    public cast(x: number, y: number) {
        /** 按松手当帧角色位置取方向，零向量不扣冷却。 */
        const hero = app.combatData.heroData;
        const pos = hero.node.worldPosition;
        const distance = Math.hypot(x - pos.x, y - pos.y);
        if (!distance || distance > CITY_SUPPORT_RADIUS + 0.001) return false;
        this.dx = (x - pos.x) / distance;
        this.dy = (y - pos.y) / distance;
        this.elapsed = this.segments = 0;
        this.hit.clear();
        /** 仅在成功释放时读取专属倍率，后续升级不改变本轮。 */
        const entries = app.combatData.cityEntries;
        this.length = strafeLength();
        this.damage[0].value = hero.stats.attack * STRAFE.multiplier * (entries ? entries.strafeDamageScale : 1);
        /** 特效与碰撞共用选点和方向。 */
        const root = app.combatData.worldRoot.effectRoot;
        const node = new Node('CityStrafeEffect');
        node.layer = root.layer;
        root.addChild(node);
        node.setWorldPosition(new Vec3(x, y, 0));
        node.angle = Math.atan2(this.dy, this.dx) * 180 / Math.PI;
        this.view = node.addComponent(Graphics);
        this.tick(0);
        return true;
    }

    public tick(dt: number) {
        if (!this.view) return;
        this.elapsed += dt;
        /** 扫射从选点沿正方向推进，跨帧补齐各段。 */
        const current = (this.elapsed - STRAFE.lead) / STRAFE.interval;
        const step = this.length / STRAFE.steps;
        const origin = this.view.node.worldPosition;
        while (this.segments < STRAFE.steps && this.segments <= current) {
            /** 宽相查询后在局部坐标中精确判定矩形。 */
            const start = this.segments++ * step;
            const mid = start + step / 2;
            for (const unit of this.targets(origin.x + mid * this.dx, origin.y + mid * this.dy,
                Math.hypot(step / 2, STRAFE.halfWidth))) {
                /** 沿轴与垂直投影。 */
                const x = unit.node.worldPosition.x - origin.x;
                const y = unit.node.worldPosition.y - origin.y;
                const along = x * this.dx + y * this.dy;
                if (along < start || along > start + step || Math.abs(y * this.dx - x * this.dy) > STRAFE.halfWidth
                    || this.hit.has(unit.unitId)) continue;
                this.hit.add(unit.unitId);
                app.combatData.battleEffectSystem.applyEffectList(this.damage,
                    { sourceType: 'cityStrafe', sourceId: 0, casterNode: app.combatData.heroData.node }, unit.node, unit);
            }
        }
        if (current >= STRAFE.steps + 2) this.destroy();
        else this.draw(current, step);
    }

    private draw(current: number, step: number) {
        /** 占位表现，亮带与每段命中时序一致。 */
        const g = this.view;
        g.clear();
        g.lineWidth = 3;
        g.strokeColor = new Color(255, 214, 106, 175);
        g.rect(0, -STRAFE.halfWidth, this.length, STRAFE.halfWidth * 2);
        g.stroke();
        for (let i = 0; i < this.segments; i++) {
            /** 最近经过的区段渐隐。 */
            const fade = Math.max(0, 1 - (current - i) / 3);
            if (!fade) continue;
            g.fillColor = new Color(255, 129, 42, 155 * fade);
            g.rect(i * step, -STRAFE.halfWidth, step, 2 * STRAFE.halfWidth);
            g.fill();
            for (const side of [-1, 1]) {
                g.fillColor = new Color(255, 238, 146, 255 * fade);
                g.circle((i + 0.5) * step, side * 29, 20 * fade);
                g.fill();
            }
        }
        drawPlane(g, current * step + 116);
    }

    public destroy() {
        if (isValid(this.view, true)) this.view.node.destroy();
        this.view = null;
        this.hit.clear();
    }
}

/** 舰炮持续与冷却按策划，圆半径、每秒一次及攻击倍率暂定。 */
export const NAVAL = {
    blast: true as const, duration: 15, cooldown: 75, radius: 210, multiplier: 0.8,
    /** 用同一进度驱动结算、动画和续局序号，吸收战斗时钟相减的尾差。 */
    progress(elapsed: number, count: number) { return elapsed * count / NAVAL.duration + 1e-9; },
    /** 集中圈按四个方向轮换，逐级靠近固定中心。 */
    offset(radius: number, focus: number) { return radius * (0.5 - 0.08 * focus); },
};

/** 选点期间读取当前等级，释放后只使用快照。 */
export function navalFocus() {
    /** 旧局没有成长记录。 */
    const entries = app.combatData.cityEntries;
    return entries ? entries.navalFocus : 0;
}

/** 单轮范围伤害，冷却按策划；半径、延迟、表现时长和倍率暂定。 */
export const BARRAGE = { blast: true as const, duration: 1.35, delay: 0.45, count: 9, cooldown: 180, radius: 360, multiplier: 3 };

export class CityNaval {
    /** 固定世界落区。 */
    private view: Graphics = null;
    /** 复用查询点。 */
    private readonly point = new Vec3();
    /** 同一轮炮击复用伤害配置，数值取自释放时快照。 */
    private readonly effects = [{ effectId: 0, name: '舰炮支援', effectKey: 'damage', value: 0, duration: 0 }];
    /** 自动选点查询时刻。 */
    private search = 0;

    /** 两个技能实例共用范围选点和计时逻辑，各自持有独立状态。 */
    private readonly key: 'navalSupport' | 'barrageSupport';
    /** 当前支援数值。 */
    private readonly config: typeof NAVAL | typeof BARRAGE;
    /** 当前集中圈在固定区域内的局部坐标，跨帧复用。 */
    private readonly focusPoint = new Vec3();
    /** 只有单轮轰炸绘制群体落点。 */
    private readonly barrageView: CityBarrageView;

    constructor(barrage = false) {
        this.key = barrage ? 'barrageSupport' : 'navalSupport';
        this.config = barrage ? BARRAGE : NAVAL;
        this.barrageView = barrage ? new CityBarrageView() : null;
        if (barrage) this.effects[0].name = '地毯式轰炸';
    }

    /** 旧档没有施放时冷却，沿用基础值。 */
    private get castCooldown() {
        /** 当前技能独立的施放快照。 */
        const state = app.combatData[this.key];
        return state && state.cooldown !== undefined ? state.cooldown : this.config.cooldown;
    }

    private remaining() {
        /** 释放即开始计时。 */
        const data = app.combatData;
        return data[this.key] ? Math.max(0, data[this.key].start + this.castCooldown - data.battleTimeSystem.elapsedSeconds) : 0;
    }

    public ready() {
        return app.commonModel.gameStatus && app.combatData.hasNavalSupport && app.combatData.isBattleFlowActive
            && !app.combatData.isBattleTransitionPlaying && !app.battleSaveSystem.hasPendingResume && !this.remaining();
    }

    public cast(x: number, y: number) {
        if (!this.ready()) return;
        /** 选点在释放瞬间锁定，不跟随角色。 */
        const data = app.combatData;
        /** 美术和效果允许超出选点圆，但中心不能越界。 */
        const origin = data.heroData.node.worldPosition;
        const distance = Math.hypot(x - origin.x, y - origin.y);
        if (!Number.isFinite(distance) || distance > CITY_SUPPORT_RADIUS + 0.001) return;
        data[this.key] = { x, y, start: data.battleTimeSystem.elapsedSeconds, next: 0,
            radius: cityBlastRadius(this.config), cooldown: citySupportCooldown(this.config.cooldown, this.barrageView ? 'barrage' : 'naval'),
            damage: data.heroData.stats.attack * this.config.multiplier };
        if (this.barrageView) {
            /** 数量只折算一次总伤害，单轮每个目标仍只受击一次。 */
            const count = data.cityEntries ? data.cityEntries.barrageCount : BARRAGE.count;
            data.barrageSupport.barrageCount = count;
            data.barrageSupport.damage *= count / BARRAGE.count;
        } else {
            data.navalSupport.focus = navalFocus();
            data.navalSupport.count = data.cityEntries ? data.cityEntries.navalCount : NAVAL.duration;
        }
        // 一次提交对应一组提示，后续落点、持续伤害与续局恢复不重播。
        app.audioMgr.playSupportCast(this.barrageView ? 'barrage' : 'naval');
    }

    /** 首次向右，随后向上、左、下轮换。序号足以恢复当前集中圈。 */
    private placeFocus(index: number, offset: number) {
        /** 每四次循环一次。 */
        const side = index % 4;
        this.focusPoint.set(side === 0 ? offset : side === 2 ? -offset : 0,
            side === 1 ? offset : side === 3 ? -offset : 0, 0);
    }

    public tick(button: import('../ui/battleCommon/activeSkillButton').ActiveSkillButton) {
        /** 局内时钟和当前角色。 */
        const data = app.combatData;
        if (!app.commonModel.gameStatus || !data.hasNavalSupport || !data.isBattleFlowActive
            || data.isBattleTransitionPlaying || app.battleSaveSystem.hasPendingResume) return;
        /** 当前战斗时间、角色和单位索引。 */
        const now = data.battleTimeSystem.elapsedSeconds;
        const hero = data.heroData.node;
        const registry = data.unitRegistrySystem;
        if (data.cityAutoSupport && now >= this.search && this.ready()) {
            this.search = now + 0.25;
            /** 自动选点与手动预览使用同一强化后半径。 */
            const radius = cityBlastRadius(this.config);
            /** 以可选范围内最密集敌群为目标，限制候选数量。 */
            const enemies = registry.findTargetsInRangeByWorldPosition(hero.worldPosition,
                registry.getUnitByNode(hero).campId, CITY_SUPPORT_RADIUS + radius);
            /** 最多均匀抽取 32 个候选中心，按圆内实际覆盖数评分。 */
            let best = 0;
            const step = Math.max(1, Math.ceil(enemies.length / 32));
            for (let i = 0; i < enemies.length; i += step) {
                /** 将候选中心限制到选点圆。 */
                const pos = enemies[i].node.worldPosition;
                const dx = pos.x - hero.worldPosition.x;
                const dy = pos.y - hero.worldPosition.y;
                const scale = CITY_SUPPORT_RADIUS / Math.max(CITY_SUPPORT_RADIUS, Math.hypot(dx,dy));
                const x = hero.worldPosition.x + dx * scale;
                const y = hero.worldPosition.y + dy * scale;
                /** 比较距离平方，避免嵌套循环逐次开方。 */
                let count = 0;
                for (const other of enemies) {
                    /** 待覆盖单位的当前位置。 */
                    const v = other.node.worldPosition;
                    if ((v.x - x) ** 2 + (v.y - y) ** 2 <= radius ** 2) count++;
                }
                if (count > best) { best = count; this.point.set(x,y,0); }
            }
            if (best) this.cast(this.point.x,this.point.y);
        }
        /** 原按钮倒计时。 */
        const cd = this.remaining();
        /** 施放快照同时决定倒计时进度和范围。 */
        const state = data[this.key];
        button.refreshCooldown(cd / this.castCooldown, cd, data.cityAutoSupport, false, false);
        if (!state) return;
        /** 最后一次结算后仍保留剩余表现。 */
        const elapsed = now - state.start;
        /** 轰炸在全圆同时命中一次，动画中的多个光点不叠加伤害。 */
        const limit = this.barrageView ? 1 : state.count ?? NAVAL.duration;
        if (now >= state.start + this.config.duration && state.next >= limit) {
            if (this.view || (this.barrageView && this.barrageView.active)) this.destroy();
            return;
        }
        /** 旧档没有半径时按基础范围恢复。 */
        const radius = state.radius ?? this.config.radius;
        this.point.set(state.x,state.y,0);
        /** 按本轮总次数均分十五秒，轰炸仍按原延时结算。 */
        const progress = this.barrageView ? now - (state.start + BARRAGE.delay) : NAVAL.progress(elapsed, limit);
        /** 集中圈仅增强原圆内的命中，绝不额外调用一次伤害。 */
        const focus = this.barrageView ? 0 : state.focus ?? 0;
        const offset = NAVAL.offset(radius, focus);
        while (state.next < limit && state.next <= progress) {
            if (focus) this.placeFocus(state.next, offset);
            state.next++;
            /** 每次落下重新查询圆内单位。 */
            const targets = registry.findTargetsInRangeByWorldPosition(this.point, registry.getUnitByNode(hero).campId, radius);
            this.effects[0].value = state.damage;
            /** 单次覆盖内的所有命中共用来源。 */
            const context = { sourceType: this.barrageView ? 'cityBarrage' : 'cityNaval', sourceId: 0, casterNode: hero };
            for (const target of targets) {
                if (focus) {
                    /** 只对集中圈内目标提高本次伤害，外圈保持基础效果。 */
                    const pos = target.node.worldPosition;
                    const dx = pos.x - state.x - this.focusPoint.x;
                    const dy = pos.y - state.y - this.focusPoint.y;
                    this.effects[0].value = dx * dx + dy * dy <= radius * radius / 4
                        ? state.damage * (1 + 0.1 * focus) : state.damage;
                }
                data.battleEffectSystem.applyEffectList(this.effects, context, target.node, target);
            }
        }
        if (now >= state.start + this.config.duration) { this.destroy(); return; }
        if (this.barrageView) {
            this.barrageView.draw(state.x, state.y, radius, state.next ? Math.max(elapsed, BARRAGE.delay) : elapsed, BARRAGE.delay, BARRAGE.duration,
                state.barrageCount ?? BARRAGE.count);
            return;
        }
        if (!this.view) {
            /** 战场占位特效。 */
            const root = data.worldRoot.effectRoot;
            const node = new Node('NavalZone');
            node.layer = root.layer;
            root.addChild(node);
            node.setWorldPosition(this.point);
            this.view = node.addComponent(Graphics);
        }
        /** 明示固定覆盖边界、落下的光迹和扩散波。 */
        const g = this.view;
        const phase = progress % 1;
        if (focus) this.placeFocus(state.next - 1, offset);
        else this.focusPoint.set(0, 0, 0);
        /** 轨迹与本次实际加成区域共用坐标。 */
        const point = this.focusPoint;
        g.clear();
        g.lineWidth = 4;
        g.strokeColor = new Color(255,190,70,210);
        g.circle(0,0,radius); g.stroke();
        g.fillColor = new Color(255,116,32,150*(1-phase));
        g.circle(0,0,radius*Math.sqrt(Math.max(phase, 0.01))); g.fill();
        g.strokeColor = new Color(255,236,150,245);
        g.lineWidth = 12;
        if (focus) {
            g.lineWidth = 3;
            g.circle(point.x, point.y, radius / 2); g.stroke();
            g.fillColor = new Color(255, 211, 90, 100 * (1 - phase));
            g.fill();
            g.lineWidth = 12;
        }
        g.moveTo(point.x,point.y+520*(1-phase)); g.lineTo(point.x,point.y+520*(1-phase)+65); g.stroke();
    }

    public destroy() {
        if (this.barrageView) this.barrageView.destroy();
        if (isValid(this.view,true)) this.view.node.destroy();
        this.view = null;
    }
}
