import { Color, Graphics, isValid, Node } from 'cc';
import app from '../../../app';

/** 环形光迹的方向，在模块加载时计算一次。 */
const RAYS = Array.from({ length: 8 }, (_, i) => {
    /** 错开正交轴，使相邻光迹不会完全重叠。 */
    const angle = (i + 0.5) * Math.PI / 4;
    return { x: Math.cos(angle), y: Math.sin(angle) };
});

/** 地毯式轰炸的卡通表现，圆心、时间、命中和生命周期由支援系统管理。 */
export class CityBarrageView {
    /** 中心保留一个光点，其余沿外环等分，数量变化时才重算。 */
    private ring = RAYS;
    /** 一轮效果共用战场上的一个绘图层。 */
    private view: Graphics = null;

    public get active() {
        return this.view !== null;
    }

    public draw(x: number, y: number, radius: number, elapsed: number, delay: number, duration: number, count: number) {
        if (this.ring.length !== count - 1) {
            this.ring = Array.from({ length: count - 1 }, (_, i) => {
                /** 同一轮预警和闪光使用相同角度。 */
                const angle = (i + 0.5) * 2 * Math.PI / (count - 1);
                return { x: Math.cos(angle), y: Math.sin(angle) };
            });
        }
        if (!this.view) {
            /** 绑定世界特效层，续局时直接以当前进度绘制。 */
            const root = app.combatData.worldRoot.effectRoot;
            const node = new Node('CityBarrage');
            node.layer = root.layer;
            root.addChild(node);
            node.setWorldPosition(x, y, 0);
            this.view = node.addComponent(Graphics);
        }
        /** 同步冲击时刻前后的归一化进度。 */
        const g = this.view;
        const charge = Math.min(1, elapsed / delay);
        const phase = Math.max(0, (elapsed - delay) / (duration - delay));
        g.clear();
        if (phase >= 1) return;
        /** 青色外环始终标记真实覆盖范围，内圈在聚能时收缩。 */
        const fade = 1 - phase;
        g.fillColor = new Color(22, 153, 188, (18 + 35 * charge) * fade);
        g.circle(0, 0, radius);
        g.fill();
        g.lineWidth = 4;
        g.strokeColor = new Color(92, 234, 255, 235 * fade);
        g.circle(0, 0, radius);
        g.stroke();
        if (elapsed < delay) {
            g.lineWidth = 2;
            g.circle(0, 0, radius * (0.96 - 0.74 * charge));
            g.stroke();
            this.trail(g, 0, 0, radius * 1.3, charge);
            for (const ray of this.ring) {
                this.trail(g, radius * 0.68 * ray.x, radius * 0.68 * ray.y, radius, charge);
            }
            return;
        }
        /** 同帧爆开的金色火花与中心冲击波，全程只表现一次命中。 */
        const spread = Math.sqrt(phase);
        g.fillColor = new Color(255, 175, 53, 126 * fade ** 4);
        g.circle(0, 0, radius);
        g.fill();
        for (const ray of this.ring) {
            this.flash(g, radius * 0.68 * ray.x, radius * 0.68 * ray.y, radius * 0.31, spread, fade);
        }
        this.flash(g, 0, 0, radius * 0.51, spread, fade);
        g.lineWidth = 2 + fade * 10;
        g.strokeColor = new Color(255, 246, 186, 245 * fade);
        g.circle(0, 0, radius * (0.15 + 0.85 * spread));
        g.stroke();
    }

    /** 青白色斜向光迹，落点处保留高亮小圆。 */
    private trail(g: Graphics, x: number, y: number, size: number, charge: number) {
        /** 光迹前端高度和位置。 */
        const height = size * 1.55 * (1 - charge);
        const px = x + height * 0.35;
        const py = y + height;
        g.strokeColor = new Color(154, 251, 255, 220);
        g.lineWidth = 3;
        g.circle(x, y, size * (0.14 - charge * 0.09));
        g.stroke();
        g.fillColor = new Color(35, 218, 255, 185);
        g.moveTo(px - 9, py);
        g.lineTo(px + size * 0.21, py + size * 0.6);
        g.lineTo(px + 9, py);
        g.close();
        g.fill();
        g.fillColor = new Color(255, 255, 217);
        g.circle(px, py, size * 0.038);
        g.fill();
    }

    /** 放射状火焰外缘与逐渐缩小的亮芯。 */
    private flash(g: Graphics, x: number, y: number, size: number, spread: number, fade: number) {
        /** 外焰由中心迅速展开，随后淡出。 */
        const r = size * (0.47 + 0.53 * spread);
        g.fillColor = new Color(255, 93, 23, 193 * fade);
        g.circle(x, y, r * 0.84);
        g.fill();
        g.fillColor = new Color(255, 209, 77, 248 * fade);
        g.moveTo(x + r, y);
        for (const ray of RAYS) {
            /** 星芒内凹点与下一外尖点。 */
            g.lineTo(x + r * 0.5 * ray.x, y + r * 0.5 * ray.y);
            g.lineTo(x + r * (0.924 * ray.x - 0.383 * ray.y), y + r * (0.383 * ray.x + 0.924 * ray.y));
        }
        g.close();
        g.fill();
        g.fillColor = new Color(255, 255, 225, 255 * fade);
        g.circle(x, y, size * 0.42 * fade);
        g.fill();
    }

    /** 结束或退出战斗时释放绘图层。 */
    public destroy() {
        if (isValid(this.view, true)) this.view.node.destroy();
        this.view = null;
    }
}
