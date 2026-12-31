import { Color, EventTouch, Graphics, isValid, Label, Node, UITransform, Vec2, Vec3, view } from 'cc';
import app from '../../../../app';
import { AIRSTRIKE_SPACING, CITY_SUPPORT_RADIUS, STRAFE, BARRAGE, NAVAL, STRIKE, airstrikeCount, navalFocus, strafeLength, cityBlastRadius } from '../../systems/cityAirstrike';

/** 技能摇杆满推行程，按界面设计单位计。 */
const STICK_RADIUS = 56;
/** 暂定扫射拖动不足 5 个界面单位视作手指抖动，避免误耗冷却。 */
const STRAFE_DEAD_ZONE = 5;

/** 支援按钮独占按下它的触点，移动摇杆继续接收其他触点。 */
export class CitySupportAim {
    /** 当前触点编号，负值表示没有操作。 */
    private touchId = -1;
    /** 按下位置与最新触点，均为界面坐标。 */
    private readonly start = new Vec2();
    private readonly point = new Vec2();
    /** 选点相对英雄的世界偏移。 */
    private readonly offset = new Vec2();
    /** 当前预览的世界中心和道路方向。 */
    private readonly target = new Vec3();
    private direction: 'x' | 'y' = 'x';
    /** 触点是否落入取消区。 */
    private cancelling = false;
    /** 只在首次使用时建立世界指示器，后续复用。 */
    private range: Graphics = null;
    private strip: Graphics;
    /** 缓存最后绘制的范围，仅在第一次选点或半径变化时重绘。 */
    private previewRadius = -1;
    /** 数量变化也需要重绘选点范围。 */
    private previewCount = 0;
    /** 缓存扫射预览长度，升级后才重绘矩形和箭头。 */
    private previewLength = 0;
    /** 集中等级改变时更新舰炮首个高亮圈。 */
    private previewFocus = 0;
    /** 按钮上的摇杆指示点与取消提示，不注册额外触摸区域。 */
    private thumb: Graphics;
    private cancelZone: Graphics;
    private hint: Label;

    constructor(
        /** 已有主动技能槽。 */
        private readonly button: Node,
        /** 当前能否手动施放。 */
        private readonly ready: () => boolean,
        /** 空袭查询道路轴向，扫射传空值使用拖动方向。 */
        private readonly axis: (x: number, y: number) => 'x' | 'y',
        /** 确认选点后才进入施放流程。 */
        private readonly release: (x: number, y: number, axis: 'x' | 'y') => void,
        /** 陆战队按技能配置预览圆形落区。 */
        private readonly circle: typeof NAVAL | typeof BARRAGE = null,
    ) {
        button.on(Node.EventType.TOUCH_START, this.begin, this);
        button.on(Node.EventType.TOUCH_MOVE, this.move, this);
        button.on(Node.EventType.TOUCH_END, this.end, this);
        button.on(Node.EventType.TOUCH_CANCEL, this.end, this);
    }

    public get aiming() {
        return this.touchId !== -1;
    }

    private begin(event: EventTouch) {
        if (this.aiming || !this.ready()) return;
        this.touchId = event.getID();
        event.getUILocation(this.start);
        if (!this.range) this.createIndicators();
        this.range.node.active = this.thumb.node.active = this.cancelZone.node.active = true;
        // 左右手布局镜像，提示朝向屏幕内侧。
        this.cancelZone.node.setPosition(this.start.x > view.getVisibleSize().width / 2 ? -146 : 146, 202, 0);
        this.setCancelling(false);
        this.move(event);
    }

    private move(event: EventTouch) {
        if (event.getID() !== this.touchId) return;
        event.getUILocation(this.point);
        /** 相对真实按下位置的拖动量。 */
        const dx = this.point.x - this.start.x;
        const dy = this.point.y - this.start.y;
        /** 摇杆推至边缘即达到最大选点距离。 */
        const distance = Math.hypot(dx, dy);
        /** 仅扫射需要明确方向，空袭允许原地释放。 */
        const factor = this.axis === null && distance < STRAFE_DEAD_ZONE
            ? 0 : STICK_RADIUS / Math.max(STICK_RADIUS, distance);
        this.thumb.node.setPosition(dx * factor, dy * factor, 0);
        this.offset.set(dx * factor * CITY_SUPPORT_RADIUS / STICK_RADIUS, dy * factor * CITY_SUPPORT_RADIUS / STICK_RADIUS);
        /** 按界面实际缩放后的矩形判定取消。 */
        const box = this.cancelZone.node.getComponent(UITransform).getBoundingBoxToWorld();
        const inside = box.contains(this.point);
        if (inside !== this.cancelling) this.setCancelling(inside);
        this.tick();
    }

    /** 战斗持续推进，选点跟随英雄移动，画面缩放由世界相机处理。 */
    public tick() {
        if (!this.aiming) return;
        if (!this.ready()) {
            this.cancel();
            return;
        }
        /** 角色当前逻辑位置，不取身体动画偏移。 */
        const hero = app.combatData.heroData.node.worldPosition;
        this.range.node.setWorldPosition(hero);
        if (this.cancelling) return;
        this.refreshZone();
        this.target.set(hero.x + this.offset.x, hero.y + this.offset.y, hero.z);

        this.strip.node.setPosition(this.offset.x, this.offset.y, 0);
        if (this.axis === null) {
            this.strip.node.active = this.offset.lengthSqr() > 0;
            this.strip.node.angle = Math.atan2(this.offset.y, this.offset.x) * 180 / Math.PI;
        } else {
            this.direction = this.axis(this.target.x, this.target.y);
            this.strip.node.angle = this.direction === 'x' ? 0 : 90;
        }
    }

    private end(event: EventTouch) {
        if (event.getID() !== this.touchId) return;
        // Cocos 3.8 在按钮外松手会改写 type 为 TOUCH_CANCEL，原始事件码仍能区分系统中断。
        if (event.getEventCode() !== Node.EventType.TOUCH_END) {
            this.cancel();
            return;
        }
        this.move(event);
        /** 仅确认仍有效的手动操作。 */
        const cast = this.aiming && !this.cancelling && (this.axis !== null || this.offset.lengthSqr() > 0);
        this.cancel();
        if (cast) this.release(this.target.x, this.target.y, this.direction);
    }

    public cancel() {
        this.touchId = -1;
        if (isValid(this.range, true)) this.range.node.active = false;
        if (isValid(this.thumb, true)) this.thumb.node.active = false;
        if (isValid(this.cancelZone, true)) this.cancelZone.node.active = false;
    }

    public destroy() {
        this.touchId = -1;
        if (isValid(this.button, true)) this.button.targetOff(this);
        // 世界层与技能槽可能在退出战斗时先行销毁。
        for (const layer of [this.range, this.thumb, this.cancelZone]) {
            if (isValid(layer, true)) layer.node.destroy();
        }
    }

    private setCancelling(active: boolean) {
        this.cancelling = active;
        this.strip.node.active = !active;
        this.hint.string = active ? '松手取消' : '滑至取消';
        /** 提示底板仅在进入或离开取消区时重绘。 */
        const g = this.cancelZone;
        g.clear();
        g.fillColor = active ? new Color(210, 50, 34, 245) : new Color(55, 21, 20, 226);
        g.strokeColor = new Color(255, 135, 103);
        g.lineWidth = 3;
        g.roundRect(-72, -36, 144, 72, 17);
        g.fill();
        g.stroke();
    }

    private createIndicators() {
        /** 只绘制几何图形，不使用遮罩裁切技能实际范围。 */
        const layer = (parent: Node, name: string) => {
            /** 继承所属场景层的相机可见性。 */
            const node = new Node(name);
            node.layer = parent.layer;
            parent.addChild(node);
            return node.addComponent(Graphics);
        };
        /** 选点圆挂在世界特效层，半径按世界单位绘制。 */
        const ring = this.range = layer(app.combatData.worldRoot.effectRoot, 'CitySupportRange');
        ring.node.setWorldScale(1, 1, 1);
        ring.fillColor = new Color(69, 199, 184, 22);
        ring.strokeColor = new Color(125, 242, 222, 215);
        ring.lineWidth = 3;
        ring.circle(0, 0, CITY_SUPPORT_RADIUS);
        ring.fill();
        ring.stroke();
        /** 空袭长条及选点准星。 */
        this.strip = layer(ring.node, 'CitySupportStrip');
        /** 技能摇杆拇指反馈。 */
        const dot = this.thumb = layer(this.button, 'CitySupportThumb');
        dot.fillColor = new Color(255, 219, 135, 185);
        dot.strokeColor = Color.WHITE;
        dot.lineWidth = 3;
        dot.circle(0, 0, 17);
        dot.fill();
        dot.stroke();
        this.cancelZone = layer(this.button, 'CitySupportCancel');
        this.cancelZone.node.getComponent(UITransform).setContentSize(144, 72);
        /** 取消提示随按钮布局定位。 */
        const labelNode = new Node('Hint');
        labelNode.layer = this.button.layer;
        this.cancelZone.node.addChild(labelNode);
        this.hint = labelNode.addComponent(Label);
        this.hint.fontSize = 24;
        this.hint.lineHeight = 30;
        this.hint.isBold = true;
    }

    /** 扫射矩形不受爆炸词条影响，圆形爆区在选点过程中跟随当前等级。 */
    private refreshZone() {
        /** 零值表示非爆炸矩形。 */
        const radius = this.axis === null ? 0 : cityBlastRadius(this.circle ?? STRIKE);
        /** 仅空袭使用多圆长条。 */
        const count = this.axis && !this.circle ? airstrikeCount() : 0;
        /** 扫射从选点延伸，不受爆炸半径影响。 */
        const length = this.axis === null ? strafeLength() : 0;
        /** 仅舰炮显示集中圈。 */
        const focus = this.circle === NAVAL ? navalFocus() : 0;
        if (radius === this.previewRadius && count === this.previewCount && length === this.previewLength
            && focus === this.previewFocus) return;
        this.previewFocus = focus;
        this.previewLength = length;
        this.previewCount = count;
        this.previewRadius = radius;
        /** 仅重绘落区，不缩放选点上限和准星。 */
        const zone = this.strip;
        zone.clear();
        zone.fillColor = new Color(255, 147, 38, 60);
        zone.strokeColor = new Color(255, 203, 94, 170);
        zone.lineWidth = 3;
        if (this.circle) {
            if (this.circle === BARRAGE) {
                zone.fillColor = new Color(75, 146, 255, 55);
                zone.strokeColor = new Color(142, 221, 255, 225);
            }
            zone.circle(0, 0, radius);
            zone.fill();
            zone.stroke();
            if (focus) {
                zone.strokeColor = new Color(255, 236, 150, 245);
                zone.circle(NAVAL.offset(radius, focus), 0, radius / 2);
                zone.stroke();
            }
        } else if (this.axis === null) {
            // 选点为矩形起边中点，箭头沿局部正向。
            zone.rect(0, -STRAFE.halfWidth, length, 2 * STRAFE.halfWidth);
            zone.fill();
            zone.stroke();
            for (let i = 0; i < STRAFE.steps; i++) {
                /** 分段箭头与实际伤害带对齐。 */
                const x = (i + 0.5) * length / STRAFE.steps;
                zone.moveTo(x - 12, -20);
                zone.lineTo(x + 10, 0);
                zone.lineTo(x - 12, 20);
            }
            zone.stroke();
        } else {
            /** 爆点间距不变，预览边缘延伸至首尾爆炸圆外沿。 */
            const halfLength = AIRSTRIKE_SPACING * (count - 1) / 2 + radius;
            zone.rect(-halfLength, -radius, halfLength * 2, radius * 2);
            zone.stroke();
            // 长条内另示各实际伤害圆，重叠处颜色加深。
            for (let i = 0; i < count; i++) {
                zone.circle((i - (count - 1) / 2) * AIRSTRIKE_SPACING, 0, radius);
                zone.fill();
                zone.stroke();
            }
        }
        zone.strokeColor = new Color(255, 241, 188);
        zone.circle(0, 0, 15);
        zone.moveTo(-23, 0);
        zone.lineTo(23, 0);
        zone.moveTo(0, -23);
        zone.lineTo(0, 23);
        zone.stroke();
    }
}
