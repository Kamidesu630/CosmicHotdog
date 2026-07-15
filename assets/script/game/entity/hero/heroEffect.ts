import { _decorator, Node } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EffectPlayAnim } from '../../common/effectPlayAnim';

const { ccclass } = _decorator;

/** 升级特效对象池键名 */
const LEVEL_UPGRADE_EFFECT_POOL_KEY = 'levelUpgrade';

@ccclass('HeroEffect')
export class HeroEffect extends BaseWindow {
    /** 特效挂点 */
    public effectMountNode: Node = null;

    constructor() {
        super();
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    public addListener() {
        app.notification.on(AppEventType.HERO_LEVEL_UP_EVENT, this.onHeroLevelUp, this);
    }

    /** 玩家升级后播放升级特效 */
    private onHeroLevelUp() {
        this.playLevelUpgradeEffect();
    }

    /** 播放升级特效 */
    private async playLevelUpgradeEffect() {
        /** 升级特效节点 */
        const effectNode = await app.objectPoolManager.spawnAndInit(
            LEVEL_UPGRADE_EFFECT_POOL_KEY,
            {
                poolKey: LEVEL_UPGRADE_EFFECT_POOL_KEY,
                autoRecycleOnFinished: true,
                ignoreGamePause: true,
            },
            this.effectMountNode,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setPosition(0, 0, 0);
        effectNode.setScale(1, 1, 1);

        /** 特效播放脚本 */
        const effectPlayAnim = effectNode.getComponent(EffectPlayAnim);
        effectPlayAnim.playAnimation();
    }
}
