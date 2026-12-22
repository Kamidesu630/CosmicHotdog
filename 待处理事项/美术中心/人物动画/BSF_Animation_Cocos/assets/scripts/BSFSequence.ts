import { _decorator, Component, JsonAsset, Node, resources, Sprite, SpriteFrame, UITransform } from 'cc';

const { ccclass, property } = _decorator;
const ROOT = 'BSF_Animation';
const ACTIONS = ['Idle', 'Run', 'Death'] as const;
export type BSFAction = typeof ACTIONS[number];
interface Anchor { x: number; y: number; rotation: number; visible: boolean; }
interface Track { fps: number; loop: boolean; frames: Anchor[]; }
type Tracks = Record<BSFAction, Track>;

@ccclass('BSFSequence')
export class BSFSequence extends Component {
    @property({ tooltip: 'Airborne 或 Marine，在加载前设置' })
    hero = 'Airborne';

    @property({ tooltip: 'Weapons 下的文件名，不含扩展名，留空为空手' })
    initialWeapon = 'rifle_1';

    @property({ tooltip: '向左时整体镜像角色和装备' })
    faceLeft = false;

    private pivot!: Node;
    private body!: Sprite;
    private gun!: Sprite;
    private hand!: Sprite;
    private tracks: Tracks | null = null;
    private action: BSFAction = 'Idle';
    private index = 0;
    private clock = 0;
    private ended = false;
    private disposed = false;
    private actorPath = '';
    private changeId = 0;
    private cache = new Map<string, SpriteFrame>();
    private pending = new Map<string, Promise<SpriteFrame>>();

    get ready(): boolean { return this.tracks !== null; }
    get currentAction(): BSFAction { return this.action; }
    get currentFrame(): number { return this.index; }

    protected onLoad(): void {
        this.pivot = new Node('BSFVisual');
        this.pivot.layer = this.node.layer;
        this.node.addChild(this.pivot);
        this.pivot.addComponent(UITransform);
        this.body = this.layerSprite('Body', 512, 512, 0.5, 0.0625);
        this.gun = this.layerSprite('Weapon', 640, 256, 0.325, 0.375);
        this.hand = this.layerSprite('Hand', 512, 512, 0.5, 0.0625);
        this.gun.node.active = false;
        this.hand.node.active = false;
        this.setFacingLeft(this.faceLeft);
        this.actorPath = ROOT + '/' + this.hero;
        this.initialize().catch(err => {
            if (!this.disposed) {
                console.error('[BSFSequence]', err);
                this.node.emit('bsf-error', err);
            }
        });
    }

    private layerSprite(name: string, w: number, h: number, x: number, y: number): Sprite {
        const node = new Node(name);
        node.layer = this.pivot.layer;
        this.pivot.addChild(node);
        const ui = node.addComponent(UITransform);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        ui.setContentSize(w, h);
        ui.setAnchorPoint(x, y);
        return sprite;
    }

    private frame(path: string): Promise<SpriteFrame> {
        const cached = this.cache.get(path);
        if (cached) return Promise.resolve(cached);
        const pending = this.pending.get(path);
        if (pending) return pending;
        const req = new Promise<SpriteFrame>((resolve, reject) => {
            resources.load(path + '/spriteFrame', SpriteFrame, (error, frame) => {
                if (this.disposed) return reject(new Error('BSFSequence destroyed'));
                if (error || !frame) return reject(error || new Error(path));
                frame.addRef();
                this.cache.set(path, frame);
                resolve(frame);
            });
        });
        this.pending.set(path, req);
        const clear = () => { this.pending.delete(path); };
        req.then(clear, clear);
        return req;
    }

    private path(action: BSFAction, part: string, i: number): string {
        return this.actorPath + '/' + action + '/' + part + '/' + (i < 10 ? '0' : '') + i;
    }

    private async initialize(): Promise<void> {
        if (this.hero !== 'Airborne' && this.hero !== 'Marine') throw new Error('未知角色 ' + this.hero);
        const tracks = await new Promise<Tracks>((resolve, reject) => {
            resources.load(this.actorPath + '/WeaponAnchors', JsonAsset, (error, file) => {
                if (error || !file) reject(error || new Error('WeaponAnchors'));
                else resolve(file.json as Tracks);
            });
        });
        if (this.disposed) return;
        const keys: string[] = [];
        for (const action of ACTIONS) {
            const tr = tracks[action];
            if (!tr || !Number.isFinite(tr.fps) || tr.fps <= 0 || typeof tr.loop !== 'boolean'
                || !Array.isArray(tr.frames) || !tr.frames.length) throw new Error('无效动作 ' + action);
            tr.frames.forEach((a, i) => {
                if (!a || ![a.x, a.y, a.rotation].every(Number.isFinite) || typeof a.visible !== 'boolean') {
                    throw new Error('无效挂点 ' + action + '/' + i);
                }
                keys.push(this.path(action, 'Body', i), this.path(action, 'Hand', i));
            });
        }
        const initial = this.changeId ? Promise.resolve(false) : this.equip(this.initialWeapon);
        await Promise.all([initial, ...keys.map(key => this.frame(key))]);
        if (this.disposed) return;
        this.tracks = tracks;
        this.renderFrame();
        this.node.emit('bsf-ready');
    }

    /** 异步切换时保留旧图，最后一次请求生效。空字符串卸下装备。 */
    async equip(id: string): Promise<boolean> {
        if (this.disposed) return false;
        if (id && !/^(shotgun|rifle|submachine_gun|machine_gun|sniper_rifle)_[1-5]$/.test(id)) {
            throw new Error('无效装备 ' + id);
        }
        if (!this.gun) { this.initialWeapon = id; return true; }
        const version = ++this.changeId;
        let asset: SpriteFrame | null = null;
        try {
            if (id) asset = await this.frame(ROOT + '/Weapons/' + id);
        } catch (err) {
            if (this.disposed || version !== this.changeId) return false;
            throw err;
        }
        if (this.disposed || version !== this.changeId) return false;
        this.gun.spriteFrame = asset;
        this.renderFrame();
        return true;
    }

    setFacingLeft(left: boolean): void {
        this.faceLeft = left;
        if (this.pivot) this.pivot.setScale(left ? -1 : 1, 1, 1);
    }

    /** 重复请求同一动作不会影响播放。复播死亡时传入 true。 */
    play(action: BSFAction, restart = false): void {
        if (!restart && this.action === action) return;
        this.action = action;
        this.index = 0;
        this.clock = 0;
        this.ended = false;
        this.renderFrame();
    }

    protected update(dt: number): void {
        if (!this.tracks || this.ended || dt <= 0) return;
        const tr = this.tracks[this.action];
        const count = tr.frames.length;
        this.clock += dt * tr.fps;
        const elapsed = Math.floor(this.clock + 1e-8);
        if (elapsed === 0) return;
        this.clock -= elapsed;
        const next = this.index + elapsed;
        const loop = tr.loop && this.action !== 'Death';
        this.ended = !loop && next >= count;
        this.index = loop ? next % count : Math.min(next, count - 1);
        this.renderFrame();
        if (this.ended) this.node.emit('bsf-finished', this.action);
    }

    private renderFrame(): void {
        if (!this.tracks || this.disposed) return;
        const a = this.tracks[this.action].frames[this.index];
        this.body.spriteFrame = this.cache.get(this.path(this.action, 'Body', this.index))!;
        this.hand.spriteFrame = this.cache.get(this.path(this.action, 'Hand', this.index))!;
        this.gun.node.setPosition(a.x - 256, 480 - a.y, 0);
        this.gun.node.angle = -a.rotation;
        this.gun.node.active = this.hand.node.active = a.visible && !!this.gun.spriteFrame;
    }

    protected onDestroy(): void {
        this.disposed = true;
        this.tracks = null;
        if (this.pivot && this.pivot.isValid) this.pivot.destroy();
        this.cache.forEach(asset => asset.decRef());
        this.cache.clear();
        this.pending.clear();
    }
}
