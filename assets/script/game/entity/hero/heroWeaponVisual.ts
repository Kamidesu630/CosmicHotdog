import { _decorator, Component, isValid, JsonAsset, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../../app';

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
        this.weapon.node.angle = -grip.rotation;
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
            this.renderPose();
            return true;
        } catch (error) {
            if (version !== this.version || !isValid(this.node, true)) return false;
            throw error;
        }
    }

    protected onDestroy() {
        ++this.version;
        if (this.weapon && isValid(this.node, true)) {
            this.weapon.node.destroy();
            this.hand.node.destroy();
        }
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

