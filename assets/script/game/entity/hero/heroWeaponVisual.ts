import { _decorator, Component, isValid, JsonAsset, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../../app';
import { Color, Graphics, Vec3 } from 'cc';

/** 组件与资源属性装饰器 */
const { ccclass, property } = _decorator;

/** 按原生动画轨道的帧号顺序排列 */
const actions = [
    { key: 'Idle', dir: 'idle', start: 0 },
    { key: 'Run', dir: 'run', start: 8 },
    { key: 'Death', dir: 'die', start: 20 },
];

/** 美术画布上的握把位置、角度与显隐 */
interface Grip {
    x: number;
    y: number;
    rotation: number;
    visible: boolean;
}

@ccclass('HeroWeaponVisual')
export class HeroWeaponVisual extends Component {
    /** 角色各动作的逐帧挂点 */
    @property(JsonAsset)
    private anchors: JsonAsset = null;

    /** 角色资源包 */
    @property
    private bundleName = '';

    /** 包内角色目录 */
    @property
    private heroPath = '';

    /** 战斗火把挂点，预览角色无此节点 */
    private torch: Node = null;
    /** 当前身体帧号 */
    private index = 0;
    /** 独立武器层 */
    private weapon: Sprite = null;
    /** 遮挡握把的前景手层 */
    private hand: Sprite = null;
    /** 按身体帧号索引的手部贴图 */
    private frames: SpriteFrame[] = null;
    /** 仅最后一次换装请求可以提交 */
    private version = 0;

    /** 步枪枪口节点，用于弹道起点与短闪共用定位。 */
    private muzzle: Node;
    /** 握把到枪口的贴身检测距离。 */
    private barrelLength = 0;
    /** 当前射击角度，跑步换帧时保持。 */
    private aimAngle: number = null;

    /** rifle_1 原图枪口在 (420,140)，相对握把 (208,160)。 */
    private createMuzzle() {
        this.muzzle = new Node('RifleMuzzle');
        this.muzzle.layer = this.node.layer;
        this.weapon.node.addChild(this.muzzle);
        /** 外焰和高亮焰心在装配时绘制一次。 */
        const flash = this.muzzle.addComponent(Graphics);
        flash.fillColor = new Color(255, 139, 25, 235);
        flash.moveTo(0, 0);
        flash.lineTo(58, 36);
        flash.lineTo(42, 11);
        flash.lineTo(115, 0);
        flash.lineTo(42, -11);
        flash.lineTo(58, -36);
        flash.close();
        flash.fill();
        flash.fillColor = new Color(255, 251, 183);
        flash.moveTo(0, 0);
        flash.lineTo(24, 12);
        flash.lineTo(79, 0);
        flash.lineTo(24, -12);
        flash.close();
        flash.fill();
        this.muzzle.active = false;
    }

    public aimAt(target: Vec3, origin: Vec3) {
        /** 转回身体的局部方向，兼容父节点左右翻转。 */
        const grip = this.weapon.node.worldPosition;
        const dx = (target.x - grip.x) / this.node.worldScale.x;
        const dy = (target.y - grip.y) / this.node.worldScale.y;
        /** 扣除枪管高于握把的偏角。 */
        const distance = Math.hypot(dx, dy);
        this.aimAngle = (Math.atan2(dy, dx) - Math.asin(this.muzzle.position.y / Math.max(this.barrelLength, distance))) * 180 / Math.PI;
        this.weapon.node.angle = this.aimAngle;
        this.muzzle.active = true;
        // 贴身目标在枪口以内时，从握把检测，避免子弹反向飞行。
        if (distance <= this.barrelLength) origin.set(grip);
        else this.muzzle.getWorldPosition(origin);
        this.unschedule(this.hideFlash);
        this.unschedule(this.resetAim);
        this.scheduleOnce(this.hideFlash, 0.065);
        this.scheduleOnce(this.resetAim, 0.35);
    }

    private hideFlash() {
        this.muzzle.active = false;
    }

    private resetAim() {
        this.aimAngle = null;
        this.renderPose();
    }

    protected onLoad() {
        this.torch = this.node.getChildByName('hand');
        this.renderPose();
    }

    /** 由身体动画的对象轨道同步驱动 */
    public get pose() {
        return this.index;
    }

    public set pose(value: number) {
        if (this.index === value) return;
        this.index = value;
        this.renderPose();
    }

    private renderPose() {
        /** 帧号对应的动作 */
        const action = actions[this.index < 8 ? 0 : this.index < 20 ? 1 : 2];
        /** 以画布左上角为原点的握把数据 */
        const grip: Grip = this.anchors.json[action.key].frames[this.index - action.start];
        /** 换算为角色脚底坐标系的横纵位置 */
        const x = grip.x - 256, y = 480 - grip.y;
        if (this.torch) this.torch.setPosition(x, y, 0);
        if (!this.weapon) return;
        this.weapon.node.active = this.hand.node.active = grip.visible && !!this.weapon.spriteFrame;
        if (!this.weapon.node.active) return;
        this.weapon.node.setPosition(x, y, 0);
        this.weapon.node.angle = this.aimAngle === null ? -grip.rotation : this.aimAngle;
        this.hand.spriteFrame = this.frames[this.index];
    }

    /** 空字符串卸下武器，换装加载期间保持旧图 */
    public async equip(id: string): Promise<boolean> {
        if (!isValid(this, true) || !isValid(this.node, true)) return false;
        if (id && !/^(shotgun|rifle|submachine_gun|machine_gun|sniper_rifle)_[1-5]$/.test(id)) {
            throw new Error('无效装备 ' + id);
        }
        /** 本次换装序号 */
        const version = ++this.version;
        if (!id) {
            if (this.weapon) this.weapon.spriteFrame = null;
            this.renderPose();
            return true;
        }

        try {
            /** 武器图与首次装备所需的前景手序列 */
            const [weapon, frames] = await Promise.all([
                app.loadResMgr.loadAsset<SpriteFrame>(`commonHero/weapons/${id}/spriteFrame`, SpriteFrame, 'battleCommon'),
                this.frames || this.loadHands(),
            ]);
            if (version !== this.version || !isValid(this.node, true)) return false;
            if (!this.weapon) {
                this.weapon = this.createLayer('Weapon', 640, 256, 0.325, 0.375);
                this.hand = this.createLayer('Hand', 512, 512, 0.5, 0.0625);
                this.frames = frames;
            }
            this.weapon.spriteFrame = weapon;
            if (id === 'rifle_1' || id === 'shotgun_1' || id === 'submachine_gun_1' || id === 'machine_gun_1') {
                if (!this.muzzle) this.createMuzzle();
                if (id === 'machine_gun_1') this.muzzle.setPosition(228, 13, 0);
                else if (id === 'submachine_gun_1') this.muzzle.setPosition(162, 21, 0);
                else if (id === 'shotgun_1') this.muzzle.setPosition(198, 26, 0);
                else this.muzzle.setPosition(212, 20, 0);
                this.barrelLength = Math.ceil(this.muzzle.position.length());
            }
            this.renderPose();
            return true;
        } catch (error) {
            if (version !== this.version || !isValid(this.node, true)) return false;
            throw error;
        }
    }

    protected onDestroy() {
        ++this.version;
        // 退出时子节点可能已先于角色组件销毁，仅清理仍存活的显示层。
        if (isValid(this.weapon, true)) this.weapon.node.destroy();
        if (isValid(this.hand, true)) this.hand.node.destroy();
    }

    private loadHands() {
        /** 不可见帧保留索引，无需加载空图 */
        const tasks: Promise<SpriteFrame>[] = [];
        for (const action of actions) {
            /** 当前动作的握把序列 */
            const grips: Grip[] = this.anchors.json[action.key].frames;
            grips.forEach((grip, i) => {
                if (!grip.visible) return;
                /** 动作内两位数的图片文件名 */
                const file = String(i).padStart(2, '0');
                tasks[action.start + i] = app.loadResMgr.loadAsset<SpriteFrame>(
                    `${this.heroPath}/texture/hand/${action.dir}/${file}/spriteFrame`, SpriteFrame, this.bundleName,
                );
            });
        }
        return Promise.all(tasks);
    }

    private createLayer(name: string, width: number, height: number, x: number, y: number) {
        /** 跟随身体缩放和翻转的显示层 */
        const node = new Node(name);
        node.layer = this.node.layer;
        this.node.addChild(node);
        /** 保留美术原始画布尺寸及锚点 */
        const ui = node.addComponent(UITransform);
        /** 禁用裁边以免改变挂点 */
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        ui.setContentSize(width, height);
        ui.setAnchorPoint(x, y);
        return sprite;
    }
}

