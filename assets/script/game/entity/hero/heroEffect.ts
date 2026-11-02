import { _decorator, Animation, AnimationClip, color, Node, sp } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EffectPlayAnim } from '../../common/effectPlayAnim';

const { ccclass } = _decorator;

/** 升级特效对象池键名 */
const LEVEL_UPGRADE_EFFECT_POOL_KEY = 'levelUpgrade';

/** 回复特效对象池键名 */
const HEAL_LIGHT_EFFECT_POOL_KEY = 'healLight';

/** 无敌特效对象池键名 */
const INVINCIBLE_EFFECT_POOL_KEY = 'invincible';

/** 无敌入场动画名称 */
const INVINCIBLE_IN_ANIM = 'invincibleInAnim';

/** 无敌循环动画名称 */
const INVINCIBLE_LOOP_ANIM = 'invincibleAnim';

/** 无敌退场动画名称 */
const INVINCIBLE_OUT_ANIM = 'invincibleOutAnim';

/** 复活无敌渐隐动画名称 */
const HERO_INVINCIBLE_BLINK_ANIM = 'heroInvincibleBlinkAnim';

/** 传送离场渐隐动画名称 */
const HERO_BLINK_ANIM = 'heroBlinkAnim';

@ccclass('HeroEffect')
export class HeroEffect extends BaseWindow {
    /** 玩家身体翻转层节点 */
    public bodyFlipNode: Node = null;

    /** 当前无敌特效节点 */
    private _invincibleEffectNode: Node = null;

    /** 当前无敌版本号 */
    private _invincibleVersion: number = 0;

    /** 当前无敌剩余秒数 */
    private _invincibleRemainSeconds: number = 0;

    /** 复活无敌渐隐动画组件 */
    private _heroInvincibleBlinkAnimation: Animation = null;

    /** 复活无敌渐隐动画加载任务 */
    private _heroInvincibleBlinkAnimationLoadTask: Promise<void> = null;

    /** 传送离场渐隐动画加载任务，复用玩家根节点的动画组件 */
    private _heroBlinkAnimationLoadTask: Promise<void> = null;

    /** 当前复活无敌剩余秒数 */
    private _reviveInvincibleRemainSeconds: number = 0;

    constructor() {
        super();
        this.views["heroAnim"] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    public addListener() {
        app.notification.on(AppEventType.HERO_LEVEL_UP_EVENT, this.onHeroLevelUp, this);
        app.notification.on(AppEventType.HERO_HEAL_EVENT, this.onHeroHeal, this);
        this.initHeroCommonEffect();
        this.initHeroInvincibleBlinkAnimation();
    }

    /** 初始化复活无敌渐隐动画 */
    private initHeroInvincibleBlinkAnimation() {
        this._heroInvincibleBlinkAnimation = this.node.addComponent(Animation);
        this._heroInvincibleBlinkAnimationLoadTask = this.loadHeroInvincibleBlinkAnimation();
        this._heroBlinkAnimationLoadTask = this.loadHeroBlinkAnimation();
    }

    /** 加载并挂载复活无敌渐隐动画剪辑 */
    private async loadHeroInvincibleBlinkAnimation() {
        const heroInvincibleBlinkClip = await app.loadResMgr.loadAsset<AnimationClip>(
            'commonHero/anim/heroInvincibleBlinkAnim',
            AnimationClip,
            'battleCommon',
        );
        this._heroInvincibleBlinkAnimation.addClip(heroInvincibleBlinkClip, HERO_INVINCIBLE_BLINK_ANIM);
    }

    /** 加载并挂载传送离场渐隐动画剪辑 */
    private async loadHeroBlinkAnimation() {
        /** 玩家根节点使用的传送离场动画剪辑 */
        const heroBlinkClip = await app.loadResMgr.loadAsset<AnimationClip>(
            'commonHero/anim/heroBlinkAnim',
            AnimationClip,
            'battleCommon',
        );
        // 资源加载跨帧时，角色可能已随退出战斗被销毁。
        if (!this.isValid) return;
        this._heroInvincibleBlinkAnimation.addClip(heroBlinkClip, HERO_BLINK_ANIM);
    }

    /** 等待剪辑加载完成后播放传送离场渐隐动画 */
    public async playHeroBlinkAnimation() {
        await this._heroBlinkAnimationLoadTask;
        // 加载跨帧期间可能已经退出当前战斗。
        if (!this.isValid) return;
        this._heroInvincibleBlinkAnimation.play(HERO_BLINK_ANIM);
    }
    /** 初始化玩家通用特效 */
    private initHeroCommonEffect(){
        //预加载通用无敌特效
        app.objectPoolManager.registerConfigByPath(INVINCIBLE_EFFECT_POOL_KEY,'prefab/effect/invincible',1,100,'battleCommon','EffectPlayAnim');
        //预加载通用回复特效
        app.objectPoolManager.registerConfigByPath(HEAL_LIGHT_EFFECT_POOL_KEY,'prefab/effect/healLight',1,100,'battleCommon','EffectPlayAnim');
    }

    /** 玩家升级后播放升级特效 */
    private onHeroLevelUp() {
        this.playBodyFlipOneShotEffect(LEVEL_UPGRADE_EFFECT_POOL_KEY, true);
    }

    /** 玩家拾取生命回复道具后播放回复特效 */
    private onHeroHeal() {
        this.playBodyFlipOneShotEffect(HEAL_LIGHT_EFFECT_POOL_KEY, false);
    }

    /** 播放挂在玩家身体翻转层上的单次特效 */
    private async playBodyFlipOneShotEffect(poolKey: string, ignoreGamePause: boolean) {
        /** 单次特效节点 */
        const effectNode = await app.objectPoolManager.spawnAndInit(
            poolKey,
            {
                poolKey: poolKey,
                autoRecycleOnFinished: true,
                ignoreGamePause: ignoreGamePause,
            },
            this.bodyFlipNode,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setPosition(0, 0, 0);
        effectNode.setScale(1, 1, 1);

        /** 特效播放脚本 */
        const effectPlayAnim = app.objectPoolManager.getCachedScript<EffectPlayAnim>(effectNode);
        effectPlayAnim.playAnimation();
    }

    /** 播放无敌特效 */
    public playInvincibleEffect(durationSeconds: number) {
        if (!Number.isFinite(durationSeconds)) {
            throw new Error(`[HeroEffect] 无敌特效持续时间非法: durationSeconds=${durationSeconds}`);
        }
        if (durationSeconds <= 0) {
            throw new Error(`[HeroEffect] 无敌特效持续时间必须大于0: durationSeconds=${durationSeconds}`);
        }
        if (this._invincibleRemainSeconds > 0) {
            this._invincibleRemainSeconds = Math.max(this._invincibleRemainSeconds, durationSeconds);
            return;
        }
        this._invincibleVersion += 1;
        this._invincibleRemainSeconds = durationSeconds;
        this.runInvincibleEffect(this._invincibleVersion);
    }

    /** 播放复活无敌渐隐动画 */
    public playReviveInvincibleBlink(durationSeconds: number) {
        this._reviveInvincibleRemainSeconds = durationSeconds;
        this.playReviveInvincibleBlinkAnimation();
    }

    protected update(dt: number) {
        if (dt <= 0) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (this._invincibleRemainSeconds > 0) {
            this._invincibleRemainSeconds -= dt;
            if (this._invincibleRemainSeconds <= 0) {
                this._invincibleRemainSeconds = 0;
                this.stopInvincibleEffect(true);
            }
        }
        if (this._reviveInvincibleRemainSeconds > 0) {
            this._reviveInvincibleRemainSeconds -= dt;
            if (this._reviveInvincibleRemainSeconds <= 0) {
                this._reviveInvincibleRemainSeconds = 0;
                this.stopReviveInvincibleBlink();
            }
        }
    }

    /** 等待动画挂载完成后播放复活无敌渐隐 */
    private async playReviveInvincibleBlinkAnimation() {
        await this._heroInvincibleBlinkAnimationLoadTask;
        if (this._reviveInvincibleRemainSeconds <= 0) {
            return;
        }
        this._heroInvincibleBlinkAnimation.play(HERO_INVINCIBLE_BLINK_ANIM);
    }

    /** 停止复活无敌渐隐并恢复玩家身体不透明度 */
    private stopReviveInvincibleBlink() {
        this._heroInvincibleBlinkAnimation.stop();
        const heroSpine = this.views["heroAnim"].getComponent(sp.Skeleton);
        heroSpine.color = color(255,255,255,255);
    }

    /** 运行无敌特效完整流程 */
    private async runInvincibleEffect(invincibleVersion: number) {
        const effectNode = await app.objectPoolManager.spawnAndInit(
            INVINCIBLE_EFFECT_POOL_KEY,
            {
                poolKey: INVINCIBLE_EFFECT_POOL_KEY,
                autoRecycleOnFinished: false,
                ignoreGamePause: false,
            },
            this.bodyFlipNode,
        );
        if (this._invincibleVersion !== invincibleVersion) {
            app.objectPoolManager.recycle(INVINCIBLE_EFFECT_POOL_KEY, effectNode);
            return;
        }
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setPosition(0, 0, 0);
        effectNode.setScale(1, 1, 1);
        this._invincibleEffectNode = effectNode;

        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error('[HeroEffect] 无敌特效缺少 Animation 组件');
        }
        const hasInFinished = await this.playInvincibleAnimationAndWaitFinished(
            effectNode,
            animation,
            INVINCIBLE_IN_ANIM,
        );
        if (!hasInFinished) {
            return;
        }
        if (this._invincibleVersion !== invincibleVersion) {
            return;
        }
        if (this._invincibleRemainSeconds <= 0) {
            return;
        }
        if (this._invincibleEffectNode !== effectNode) {
            return;
        }
        if (animation.getState(INVINCIBLE_LOOP_ANIM) === null) {
            throw new Error('[HeroEffect] 无敌特效缺少 invincibleAnim 动画');
        }
        animation.play(INVINCIBLE_LOOP_ANIM);
    }

    /** 停止无敌特效 */
    private stopInvincibleEffect(needPlayOutAnimation: boolean) {
        if (this._invincibleEffectNode === null) {
            return;
        }
        const effectNode = this._invincibleEffectNode;
        this._invincibleEffectNode = null;
        this._invincibleVersion += 1;
        if (!effectNode.isValid) {
            return;
        }
        if (!needPlayOutAnimation) {
            app.objectPoolManager.recycle(INVINCIBLE_EFFECT_POOL_KEY, effectNode);
            return;
        }
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error('[HeroEffect] 无敌特效缺少 Animation 组件');
        }
        this.playInvincibleOutAnimationAndRecycle(effectNode, animation);
    }

    /** 播放无敌退场动画后回收 */
    private async playInvincibleOutAnimationAndRecycle(effectNode: Node, animation: Animation) {
        const hasOutFinished = await this.playInvincibleAnimationAndWaitFinished(
            effectNode,
            animation,
            INVINCIBLE_OUT_ANIM,
        );
        if (!hasOutFinished) {
            return;
        }
        if (!effectNode.isValid) {
            return;
        }
        app.objectPoolManager.recycle(INVINCIBLE_EFFECT_POOL_KEY, effectNode);
    }

    /** 播放无敌指定动画并等待结束 */
    private playInvincibleAnimationAndWaitFinished(
        effectNode: Node,
        animation: Animation,
        animationName: string,
    ) {
        return new Promise<boolean>((resolve) => {
            if (!effectNode.isValid) {
                resolve(false);
                return;
            }
            const animationState = animation.getState(animationName);
            if (animationState === null) {
                throw new Error(`[HeroEffect] 无敌特效缺少动画: animationName=${animationName}`);
            }
            const onAnimationFinished = () => {
                animation.off(Animation.EventType.FINISHED, onAnimationFinished);
                if (!effectNode.isValid) {
                    resolve(false);
                    return;
                }
                resolve(true);
            };
            animation.off(Animation.EventType.FINISHED, onAnimationFinished);
            animation.on(Animation.EventType.FINISHED, onAnimationFinished);
            animation.play(animationName);
        });
    }
}
