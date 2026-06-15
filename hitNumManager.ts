import {
    _decorator,
    Component,
    Node,
    Prefab,
    instantiate,
    Label,
    Color,
    Vec3,
    tween,
    Tween,
    UIOpacity,
} from 'cc';

const { ccclass, property } = _decorator;

@ccclass('HitNumManager')
export class HitNumManager extends Component {

    /** 伤害数字预制体，结构：hitNum -> num(Label) */
    @property(Prefab)
    public hitNumPrefab: Prefab = null!;

    /** 飘字挂载父节点 */
    @property(Node)
    public hitNumRoot: Node = null!;

    /** 对象池 */
    private _pool: Node[] = [];

    /** 普通伤害颜色 */
    private readonly NORMAL_COLOR = new Color(255, 255, 255, 255);

    /** 暴击伤害颜色 */
    private readonly CRIT_COLOR = new Color(255, 58, 58, 255);

    /** Miss颜色 */
    private readonly MISS_COLOR = new Color(180, 180, 180, 255);

    /** 起始随机散布X */
    private readonly START_RANDOM_X = 20;

    /** 起始随机散布Y */
    private readonly START_RANDOM_Y = 10;

    /** 左右弹跳最小距离 */
    private readonly JUMP_X_MIN = 30;

    /** 左右弹跳最大距离 */
    private readonly JUMP_X_MAX = 70;

    /** 上跳最小高度 */
    private readonly JUMP_Y_MIN = 60;

    /** 上跳最大高度 */
    private readonly JUMP_Y_MAX = 100;

    /** 下坠结束时距离起点的高度 */
    private readonly FALL_Y_MIN = 20;

    private readonly FALL_Y_MAX = 45;

    /** 上跳时间 */
    private readonly JUMP_DURATION = 0.18;

    /** 下坠时间 */
    private readonly FALL_DURATION = 0.45;

    /** 渐隐延迟 */
    private readonly FADE_DELAY = 0.2;

    /**
     * 显示伤害数字
     * @param num 伤害数字
     * @param isCrit 是否暴击
     * @param isMiss 是否Miss
     * @param localPos 指定本地坐标，不传则随机散布
     */
    public showHitNum(
        num: number,
        isCrit: boolean = false,
        isMiss: boolean = false,
        localPos?: Vec3,
    ) {
        if (!this.hitNumPrefab || !this.hitNumRoot) {
            console.warn('[HitNumManager] hitNumPrefab 或 hitNumRoot 未配置');
            return;
        }

        const hitNum = this._getHitNumNode();

        hitNum.parent = this.hitNumRoot;

        const startPos = localPos ? localPos.clone() : this._getRandomStartPos();
        hitNum.setPosition(startPos);

        this._setHitNumLabel(hitNum, num, isCrit, isMiss);
        this._playHitNumTween(hitNum);
    }

    /** 获取飘字节点 */
    private _getHitNumNode(): Node {
        if (this._pool.length > 0) {
            return this._pool.pop()!;
        }

        return instantiate(this.hitNumPrefab);
    }

    /** 设置飘字文本和颜色 */
    private _setHitNumLabel(
        hitNum: Node,
        num: number,
        isCrit: boolean,
        isMiss: boolean,
    ) {
        const labelNode = hitNum.getChildByName('num');
        if (!labelNode) return;

        const label = labelNode.getComponent(Label);
        if (!label) return;

        if (isMiss) {
            label.string = 'Miss';
            label.fontSize = 60;
            label.lineHeight = 60;
            label.color = this.MISS_COLOR;
            return;
        }

        label.string = num.toLocaleString();
        label.color = isCrit ? this.CRIT_COLOR : this.NORMAL_COLOR;
    }

    /** 获取随机起始位置 */
    private _getRandomStartPos(): Vec3 {
        const randomX = this._randomRange(-this.START_RANDOM_X, this.START_RANDOM_X);
        const randomY = this._randomRange(-this.START_RANDOM_Y, this.START_RANDOM_Y);

        return new Vec3(randomX, randomY, 0);
    }

    /** 播放受击飘字动画：随机左/右上跳 -> 下坠 -> 渐隐 */
    private _playHitNumTween(hitNum: Node) {
        let opacity = hitNum.getComponent(UIOpacity);

        if (!opacity) {
            opacity = hitNum.addComponent(UIOpacity);
        }

        Tween.stopAllByTarget(hitNum);
        Tween.stopAllByTarget(opacity);

        opacity.opacity = 255;

        const startPos = hitNum.getPosition();

        const dirX = Math.random() < 0.5 ? -1 : 1;

        const jumpX = dirX * this._randomRange(this.JUMP_X_MIN, this.JUMP_X_MAX);
        const jumpY = this._randomRange(this.JUMP_Y_MIN, this.JUMP_Y_MAX);
        const fallY = this._randomRange(this.FALL_Y_MIN, this.FALL_Y_MAX);

        const jumpPos = startPos.clone().add(new Vec3(jumpX, jumpY, 0));
        const fallPos = startPos.clone().add(new Vec3(jumpX * 1.25, fallY, 0));

        tween(hitNum)
            .to(this.JUMP_DURATION, { position: jumpPos }, { easing: 'quadOut' })
            .to(this.FALL_DURATION, { position: fallPos }, { easing: 'quadIn' })
            .start();

        tween(opacity)
            .delay(this.FADE_DELAY)
            .to(this.JUMP_DURATION + this.FALL_DURATION - this.FADE_DELAY, { opacity: 0 })
            .call(() => {
                this._recycleHitNum(hitNum);
            })
            .start();
    }

    /** 回收飘字节点 */
    private _recycleHitNum(hitNum: Node) {
        const opacity = hitNum.getComponent(UIOpacity);

        Tween.stopAllByTarget(hitNum);

        if (opacity) {
            Tween.stopAllByTarget(opacity);
            opacity.opacity = 255;
        }

        hitNum.removeFromParent();
        this._pool.push(hitNum);
    }

    /** 随机范围 */
    private _randomRange(min: number, max: number): number {
        return min + Math.random() * (max - min);
    }

    /** 清空对象池 */
    public clearPool() {
        for (const node of this._pool) {
            node.destroy();
        }

        this._pool.length = 0;
    }
}