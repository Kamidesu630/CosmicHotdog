import { Color, Material, Node } from 'cc';

/** BlitScreen 材质槽运行时结构 */
interface RuntimeBlitScreenMaterial {
    /** 当前材质资源 */
    material: Material;
    /** 当前材质槽是否启用 */
    enable: boolean;
}

/** BlitScreen 运行时最小接口 */
interface RuntimeBlitScreen {
    /** 后效材质槽列表 */
    materials: RuntimeBlitScreenMaterial[];
    /** 当前生效材质列表 */
    activeMaterials: Material[];
    /** 刷新生效材质列表 */
    updateActiveMaterials(): void;
}

/** 死亡黑白镜头后效 */
export class BattleCameraDeathGrayEffect {
    /** 默认灰度过渡秒数 */
    private _defaultTransitionSeconds: number = 1;

    /** 后处理节点 */
    private _postProcessNode: Node = null;

    /** 后处理 BlitScreen 组件 */
    private _postProcessBlitScreen: RuntimeBlitScreen = null;

    /** 运行时灰度材质实例 */
    private _deathGrayMaterial: Material = null;

    /** 灰度属性缓存色值 */
    private _deathGrayColor: Color = new Color(255, 255, 255, 0);

    /** 当前是否正在播放灰度过渡 */
    private _isTransitionPlaying: boolean = false;

    /** 当前灰度过渡总时长 */
    private _transitionDuration: number = 0;

    /** 当前灰度已推进时长 */
    private _transitionElapsed: number = 0;

    /** 初始化死亡黑白后效 */
    public init(heroNode: Node) {
        this._postProcessNode = heroNode.getChildByName('postProcess');
        if (this._postProcessNode === null) {
            throw new Error('[BattleCameraDeathGrayEffect] 玩家节点缺少 postProcess 子节点');
        }

        /** 当前 BlitScreen 组件 */
        const blitScreen = this._postProcessNode.getComponent('cc.BlitScreen') as unknown as RuntimeBlitScreen | null;
        if (blitScreen === null) {
            throw new Error('[BattleCameraDeathGrayEffect] postProcess 节点缺少 cc.BlitScreen 组件');
        }
        if (blitScreen.materials.length <= 0) {
            throw new Error('[BattleCameraDeathGrayEffect] cc.BlitScreen 缺少后效材质槽');
        }

        this._postProcessBlitScreen = blitScreen;
        this.reset();
    }

    /** 播放一次死亡黑白过渡 */
    public play(durationSeconds?: number) {
        /** 当前过渡时长 */
        const transitionDuration = this.readPositiveNumber(durationSeconds, this._defaultTransitionSeconds);
        this.ensureMaterialReady();
        this._isTransitionPlaying = true;
        this._transitionDuration = transitionDuration;
        this._transitionElapsed = 0;
        this.setGrayAmount(0);
        this.setEffectEnabled(true);
    }

    /** 推进死亡黑白过渡 */
    public update(dt: number) {
        if (!this._isTransitionPlaying) {
            return;
        }
        if (dt <= 0) {
            return;
        }

        this._transitionElapsed += dt;
        /** 当前过渡进度 */
        let progress = this._transitionElapsed / this._transitionDuration;
        if (progress >= 1) {
            progress = 1;
            this._isTransitionPlaying = false;
        }
        this.setGrayAmount(progress);
    }

    /** 重置死亡黑白后效到彩色状态 */
    public reset() {
        if (this._postProcessBlitScreen === null) {
            return;
        }
        this._isTransitionPlaying = false;
        this._transitionDuration = 0;
        this._transitionElapsed = 0;
        if (this._deathGrayMaterial !== null) {
            this.setGrayAmount(0);
        }
        this.setEffectEnabled(false);
    }

    /** 销毁前清理引用 */
    public destroy() {
        this.reset();
        this._postProcessBlitScreen = null;
        this._postProcessNode = null;
        this._deathGrayMaterial = null;
    }

    /** 确保灰度材质实例已准备完成 */
    private ensureMaterialReady() {
        if (this._postProcessBlitScreen === null) {
            throw new Error('[BattleCameraDeathGrayEffect] 当前后处理组件不存在，无法播放死亡灰度后效');
        }
        if (this._deathGrayMaterial !== null) {
            return;
        }

        /** 当前材质槽 */
        const materialSlot = this._postProcessBlitScreen.materials[0];
        /** 预制体上的原始材质 */
        const sourceMaterial = materialSlot.material;
        if (sourceMaterial === null) {
            throw new Error('[BattleCameraDeathGrayEffect] 灰度后效材质不存在');
        }

        /** 运行时克隆材质 */
        const runtimeMaterial = new Material();
        runtimeMaterial.copy(sourceMaterial);
        materialSlot.material = runtimeMaterial;
        this._deathGrayMaterial = runtimeMaterial;
        this._postProcessBlitScreen.updateActiveMaterials();
    }

    /** 设置当前灰度强度 */
    private setGrayAmount(amount: number) {
        if (this._deathGrayMaterial === null) {
            throw new Error('[BattleCameraDeathGrayEffect] 死亡灰度材质尚未初始化');
        }

        /** 当前合法灰度强度 */
        const finalAmount = Math.max(0, Math.min(1, amount));
        this._deathGrayColor.a = Math.round(finalAmount * 255);
        this._deathGrayMaterial.setProperty('color', this._deathGrayColor);
    }

    /** 设置灰度材质槽启用状态 */
    private setEffectEnabled(enabled: boolean) {
        if (this._postProcessBlitScreen === null) {
            throw new Error('[BattleCameraDeathGrayEffect] 当前后处理组件不存在，无法切换灰度后效');
        }
        this._postProcessBlitScreen.materials[0].enable = enabled;
        this._postProcessBlitScreen.updateActiveMaterials();
    }

    /** 读取正数配置，非法时回退默认值 */
    private readPositiveNumber(value: number | undefined, defaultValue: number) {
        if (value === undefined) {
            return defaultValue;
        }
        if (!Number.isFinite(value)) {
            return defaultValue;
        }
        if (value <= 0) {
            return defaultValue;
        }
        return value;
    }
}
