import { _decorator, Animation, Camera, EventTouch, Node, RichText, Tween, UITransform, Vec3, tween } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattlePauseReason } from '../../systems/battlePauseSystem';
import { SummonEffect } from '../summonEffect';
import { DropItemInitData, getDropItemPoolKey } from '../../common/dropItem';

/** 教程展示组件注册 */
const { ccclass } = _decorator;

/** 教程步骤，战斗内只允许按顺序推进 */
enum NoviceStep { Joystick, Moving, Summoning, AttackTip, Killing, Dropping, Backpack, OpeningBackpack, Skill, Aiming, Combat, WaitingExperience, AbsorbingExperience, Finished }

@ccclass('NoviceTutorial')
export class NoviceTutorial extends BaseWindow {
    /** 当前教程步骤 */
    private _step = NoviceStep.Joystick;
    /** 首次有效拖动后的运行秒数，负数表示尚未拖动 */
    private _moveElapsed = -1;
    /** 本轮教程持有的敌人集合 */
    private readonly _enemies = new Set<Node>();
    /** 自动攻击阶段的全屏确认触摸层 */
    private _tap: Node;
    /** 教程遮罩尺寸组件 */
    private _maskTransform: UITransform;
    /** 教程富文本组件 */
    private _text: RichText;
    /** 提示面板入场动画，完成后才开始显示文字 */
    private _tipsAnimation: Animation;
    /** 当前提示逐字显示的完整富文本片段，预先补齐标签 */
    private _textFrames: string[] = [];
    /** 下一次显示的文字片段索引 */
    private _textFrameIndex = 0;
    /** 每个文字显示的间隔秒数 */
    private readonly _typewriterInterval = 0.04;
    /** 世界坐标投影到界面的相机 */
    private _camera: Camera;
    /** 当前教程所在的战斗界面 */
    private _hud: Node;
    /** 遮罩与箭头位置的复用缓存 */
    private readonly _focusPosition = new Vec3();
    /** 敌人死亡时锁定的掉落位置 */
    private readonly _dropPosition = new Vec3();
    /** 群怪提示对准本批怪物的实际世界坐标中心 */
    private readonly _enemyGroupCenter = new Vec3();
    /** 已开始生成、但尚未完成落地动画的教程经验数量 */
    private _pendingExperienceDrops = 0;
    /** 首次释放教学技能后，最多等待二十秒进入胜利结算 */
    private readonly _victoryTimeoutSeconds = 20;
    /** 教程敌群数量，首次施法后恢复正常狼群行动 */
    private readonly _wolfGroupCount = 12;
    /** 必杀技按钮，由技能面板按技能编号提供 */
    private _skillButton: Node;
    /** 背包展示期间生成敌群的任务，关闭过快时等待完成 */
    private _groupTask: Promise<void>;
    /** 敌群生成失败只记录一次，同时保留失败以阻止继续推进 */
    private _groupError: unknown = null;

    constructor() {
        super();
        this.views['mask'] = null;
        this.views['blackBig'] = null;
        this.views['joystickNovice'] = null;
        this.views['tips'] = null;
        this.views['arrow'] = null;
    }

    public initUI() {
        super.initUI();
        this.addListener();
    }

    private addListener() {
        this._hud = this.node.parent.parent;
        this._maskTransform = this.views['mask'].getComponent(UITransform);
        this._text = this.views['tips'].getChildByName('txt').getComponent(RichText);
        this._tipsAnimation = this.views['tips'].getComponent(Animation);
        this._tipsAnimation.on(Animation.EventType.FINISHED, this.onTipsAnimationFinished, this);
        // 根节点销毁事件先于子节点销毁，依赖子组件的清理必须在此完成。
        this.node.on(Node.EventType.NODE_DESTROYED, this.onNodeDestroying, this);
        // 提示没有富文本链接，不占用真实摇杆的触摸。
        this._text.handleTouchEvent = false;
        this._camera = app.combatData.heroData.node.getChildByName('mainCamera').getComponent(Camera);
        this._tap = new Node('noviceTap');
        this._tap.layer = this.node.layer;
        this.node.addChild(this._tap);
        this._tap.addComponent(UITransform).setContentSize(4000, 4000);
        this._tap.on(Node.EventType.TOUCH_END, this.onAttackTipConfirmed, this);
        this._tap.active = false;
        this._hud.on(Node.EventType.TOUCH_START, this.filterHudTouch, this, true);
        this._hud.on(Node.EventType.TOUCH_MOVE, this.filterHudTouch, this, true);
        this._hud.on(Node.EventType.TOUCH_END, this.filterHudTouch, this, true);
        this._hud.on(Node.EventType.TOUCH_CANCEL, this.filterHudTouch, this, true);
        app.notification.on(AppEventType.ENEMY_DEAD_EVENT, this.onEnemyDead, this);
        this.views['mask'].active = false;
        this.node.getChildByName('touch').active = false;
        this.views['arrow'].active = false;
        this.views['blackBig'].active = true;
        this.showText('拖动摇杆控制角色移动');
        this.views['joystickNovice'].getComponent(Animation).play();
        if (!app.userModel.hasReportedTutorialStart) {
            app.sdkMgr.trackTutorialStart();
            app.userModel.markTutorialStartReported();
        }
    }

    /** 只有移动教学和自由战斗阶段允许摇杆输入 */
    public get allowsMovement() {
        return this._step === NoviceStep.Joystick || this._step === NoviceStep.Moving
            || this._step === NoviceStep.Killing || this._step === NoviceStep.Combat
            || this._step === NoviceStep.WaitingExperience || this._step === NoviceStep.AbsorbingExperience;
    }

    /** 首次触摸只隐藏摇杆演示，不提前开始三秒计时 */
    public onJoystickTouch() {
        if (this._step !== NoviceStep.Joystick) return;
        this.views['blackBig'].active = false;
        this.views['joystickNovice'].getComponent(Animation).stop();
        this.views['joystickNovice'].active = false;
        this.hideTips();
        this._step = NoviceStep.Moving;
    }

    /** 首次有效拖动后开始计时，松手不重置 */
    public onJoystickDragged() {
        if (this._step === NoviceStep.Moving && this._moveElapsed < 0) this._moveElapsed = 0;
    }

    protected update(dt: number) {
        if (this._step !== NoviceStep.Moving || this._moveElapsed < 0 || !app.commonModel.gameStatus) return;
        this._moveElapsed += dt;
        if (this._moveElapsed >= 3) {
            this._step = NoviceStep.Summoning;
            this.summonFirstEnemy().catch(error => console.error('[NoviceTutorial] 教程怪物生成失败', error));
        }
    }

    /** 召唤前冻结战斗，召唤特效与引导动画继续播放 */
    private async summonFirstEnemy() {
        app.combatData.battlePauseSystem.pause(BattlePauseReason.NOVICE);
        /** 相对角色上方的可行走教学位置 */
        const position = app.combatData.enemySpawnSystems.findNovicePosition(200, 0);
        await SummonEffect.play(position, async () => {
            /** 单只教学怪物，出生期间战斗已冻结 */
            const enemy = await app.combatData.enemySpawnSystems.spawnNoviceEnemy(position);
            if (!this.isValid) return;
            this._enemies.add(enemy);
            this._step = NoviceStep.AttackTip;
            this._camera.convertToUINode(position, this.node, this._focusPosition);
            this.focus(this._focusPosition, 150, 150, false);
            this._maskTransform.setContentSize(2000, 2000);
            tween(this._maskTransform).to(0.6, { width: 150, height: 150 }, { easing: 'cubicOut' }).start();
            this.showText('魔物处于攻击范围内武器会自动进行攻击');
            this._tap.active = true;
        });
    }

    private onAttackTipConfirmed() {
        if (this._step !== NoviceStep.AttackTip) return;
        this._tap.active = false;
        this.hideTips();
        this._step = NoviceStep.Killing;
        app.combatData.battleSkillSystem.refreshNoviceCooldowns();
        app.combatData.battlePauseSystem.resume(BattlePauseReason.NOVICE);
    }

    /** 只统计本教程生成的目标，不使用全场敌人数判断完成 */
    private onEnemyDead(enemy: Node) {
        if (!this._enemies.delete(enemy)) return;
        if (this._step === NoviceStep.Killing) {
            this._step = NoviceStep.Dropping;
            enemy.getWorldPosition(this._dropPosition);
            this.spawnTutorialDrop().catch(error => console.error('[NoviceTutorial] 教程掉落生成失败', error));
        } else if (this._step === NoviceStep.Combat) {
            this._pendingExperienceDrops++;
            this.spawnTutorialExperience(enemy.worldPosition.clone()).catch(error => {
                console.error('[NoviceTutorial] 教程经验掉落生成失败', error);
            });
            if (this._enemies.size === 0) {
                this._step = NoviceStep.WaitingExperience;
                this.hideTips();
            }
        }
    }

    /** 敌群每只固定掉落一份经验，沿用对象池及完整落地动画 */
    private async spawnTutorialExperience(position: Vec3) {
        /** 正式经验物品配置 */
        const item = app.itemRuntimeData.getItemRuntime(502);
        /** 本只敌人的经验掉落，不提前结束出生动画 */
        const data: DropItemInitData = {
            source: 'monster', itemId: 502, count: 1,
            spawnWorldPosition: position, targetWorldPosition: position.clone().add(new Vec3(30, 0, 0)),
            spawnDelaySec: 0, experienceMultiplier: 1, autoRecycleDelaySec: 0, isBossDrop: false,
            onSpawnFinished: this.onExperienceDropLanded.bind(this),
        };
        await app.objectPoolManager.spawnAndInit(getDropItemPoolKey(item), data, app.combatData.worldRoot.entityRoot);
    }

    /** 全部敌群经验自然落地后，再磁吸并等待真实拾取动画完成 */
    private onExperienceDropLanded() {
        if (!this.isValid) return;
        this._pendingExperienceDrops--;
        if (this._step === NoviceStep.WaitingExperience && this._pendingExperienceDrops === 0) {
            this._step = NoviceStep.AbsorbingExperience;
            app.combatData.dropRegistrySystem.pickupAllDropsByHero(() => {
                if (!this.isValid) return;
                this.finishTutorial();
            });
        }
    }

    private async spawnTutorialDrop() {
        /** 沿用物品配置和对象池生成金刚符箓 */
        const item = app.itemRuntimeData.getItemRuntime(20011);
        /** 掉落到死亡点旁，落地后由注册系统无视距离拾取 */
        const data: DropItemInitData = {
            source: 'monster', itemId: 20011, count: 1,
            spawnWorldPosition: this._dropPosition.clone(), targetWorldPosition: this._dropPosition.clone().add(new Vec3(30, 0, 0)),
            spawnDelaySec: 0, experienceMultiplier: 1, autoRecycleDelaySec: 0, isBossDrop: false,
        };
        await app.objectPoolManager.spawnAndInit(getDropItemPoolKey(item), data, app.combatData.worldRoot.entityRoot);
    }

    /** 拾取飞行动画完成后再暂停，背包数据已经暂存 */
    public onTutorialItemPicked() {
        if (this._step !== NoviceStep.Dropping) return;
        this._step = NoviceStep.Backpack;
        app.combatData.battlePauseSystem.pause(BattlePauseReason.NOVICE);
        this.focusUi(this._hud.getChildByName('backpack'), 110, 110);
        this.showText('拾取物品会暂时存放在背包中，<color=#FF8C00>游戏胜利后带出</color>');
    }

    /** 打开背包后保持教程暂停，在窗口上方正常操作背包 */
    public onBackpackOpened() {
        if (this._step !== NoviceStep.Backpack) return;
        this._step = NoviceStep.OpeningBackpack;
        this.hideTips();
        this._groupTask = this.spawnEnemyGroup().catch(error => {
            this._groupError = error;
            console.error('[NoviceTutorial] 教程敌群生成失败', error);
        });
    }

    private async spawnEnemyGroup() {
        for (let index = 0; index < this._wolfGroupCount; index++) {
            /** 一批敌群在角色上方展开，关闭背包前生成完毕 */
            const position = app.combatData.enemySpawnSystems.findNovicePosition(260, index);
            /** 狼群保留正常AI与移速，教学暂停释放后自动开始追击 */
            const enemy = await app.combatData.enemySpawnSystems.spawnNoviceEnemy(position, true);
            if (!this.isValid) return;
            this._enemies.add(enemy);
        }
    }

    /** 关闭背包与下一步引导共用教程暂停，不出现战斗恢复间隙 */
    public async onBackpackClosed(skillButton: Node) {
        if (this._step !== NoviceStep.OpeningBackpack) return;
        await this._groupTask;
        if (!this.isValid) return;
        if (this._groupError !== null) return;
        this._skillButton = skillButton;
        this._step = NoviceStep.Skill;
        app.combatData.battleSkillSystem.refreshNoviceCooldowns();
        app.combatData.commonBattleHUD.refreshNoviceSkillCooldown();
        this._enemyGroupCenter.set(0, 0, 0);
        for (const enemy of this._enemies) this._enemyGroupCenter.add(enemy.worldPosition);
        this._enemyGroupCenter.multiplyScalar(1 / this._enemies.size);
        this._camera.convertToUINode(this._enemyGroupCenter, this.node, this._focusPosition);
        this.focus(this._focusPosition, 200, 200, true);
        // 遮罩瞄准群怪，箭头单独指向技能102（惊涛骇浪）的按钮。
        this.node.getComponent(UITransform).convertToNodeSpaceAR(skillButton.worldPosition, this._focusPosition);
        this.views['arrow'].setPosition(this._focusPosition);
        this.showText('出现怪物群了，点击使用必杀技');
    }

    /** 教程暂停期间只允许指定必杀技进入瞄准 */
    public allowsSkill(skillId: number) {
        return skillId === 102 && (this._step === NoviceStep.Skill || this._step === NoviceStep.Aiming || this._step === NoviceStep.Combat);
    }

    public onSkillAimStarted() {
        if (this._step !== NoviceStep.Skill) return;
        this._step = NoviceStep.Aiming;
        this.views['mask'].active = false;
        this.views['arrow'].getComponent(Animation).stop();
        this.views['arrow'].active = false;
        this.showText('拖动瞄准敌人，并松开释放');
        // 技能瞄准已经持有暂停，释放教程来源不会恢复战斗。
        app.combatData.battlePauseSystem.resume(BattlePauseReason.NOVICE);
    }

    public onSkillReleased() {
        if (this._step !== NoviceStep.Aiming) return;
        this._step = NoviceStep.Combat;
        app.combatData.commonBattleHUD.startNoviceWolfQuest();
        this.hideTips();
        this.scheduleOnce(this.finishTutorial, this._victoryTimeoutSeconds);
    }

    /** 正常吸收完成与超时共用唯一结算入口，晚到的回调不能重复发奖 */
    private finishTutorial() {
        if (this._step === NoviceStep.Finished) return;
        this._step = NoviceStep.Finished;
        this.unschedule(this.finishTutorial);
        this.hideTips();
        // 超时时玩家可能再次按住技能瞄准，先释放该暂停再进入标准胜利流程。
        app.combatData.commonBattleHUD.cancelSkillAimSessionByExternalPause();
        app.combatData.commonBattleHUD.completeNoviceMainQuest();
        app.notification.emit(AppEventType.GAME_VICTORY_EVENT);
    }

    /** 教程仅放行当前步骤需要的战斗按钮 */
    private filterHudTouch(event: EventTouch) {
        /** 本次触摸命中的节点 */
        const target = event.target as Node;
        // 全屏 HUD 的监听也会参与命中；空白处须将整段触摸传给下层真实摇杆。
        if (this.allowsMovement && target === this._hud) {
            event.preventSwallow = true;
            return;
        }
        if (this._step === NoviceStep.Aiming || this._step === NoviceStep.Combat) {
            /** 按钮直拖和点击后全屏拖动共用放行范围，保证同一触点的抬起事件到达原按钮 */
            const skillRoot = this._hud.getChildByName('skill');
            /** 技能二次瞄准的全屏触摸节点 */
            const aimTouch = this._hud.getChildByName('touch');
            if (target === skillRoot || target.isChildOf(skillRoot) || target === aimTouch || target.isChildOf(aimTouch)) return;
        }
        /** 当前步骤唯一允许的按钮或确认层 */
        const allowed = this._step === NoviceStep.Backpack ? this._hud.getChildByName('backpack')
            : this._step === NoviceStep.Skill ? this._skillButton
            : this._step === NoviceStep.AttackTip ? this._tap : null;
        if (allowed !== null && (target === allowed || target.isChildOf(allowed))) return;
        event.propagationStopped = true;
    }

    private showText(text: string) {
        this.stopTipsPresentation();
        this._textFrames = this.buildTextFrames(`<b><color=#000000>${text}</color></b>`);
        this.views['tips'].active = true;
        this._tipsAnimation.play();
    }

    /** 每个片段都保留加粗和颜色标签，避免标签本身被逐字显示 */
    private buildTextFrames(text: string) {
        /** 当前提示的全部可见文字片段 */
        const frames: string[] = [];
        /** 当前已读取的原始富文本 */
        let prefix = '';
        /** 当前尚未闭合的标签，从外层到内层记录 */
        const closingTags: string[] = [];
        // 按完整标签或单个可见字符遍历，避免拆开中文和表情字符。
        for (const token of text.match(/<[^>]+>|[^<]/gu)) {
            prefix += token;
            if (token.startsWith('</')) closingTags.pop();
            else if (token.startsWith('<')) closingTags.push(`</${token.match(/^<(\w+)/)[1]}>`);
            else frames.push(prefix + closingTags.slice().reverse().join(''));
        }
        return frames;
    }

    /** 动画完成后按需启动文字计时，战斗暂停不影响界面调度 */
    private onTipsAnimationFinished() {
        this._text.node.active = true;
        this.schedule(this.typeNextCharacter, this._typewriterInterval);
    }

    private typeNextCharacter() {
        this._text.string = this._textFrames[this._textFrameIndex++];
        if (this._textFrameIndex === this._textFrames.length) this.unschedule(this.typeNextCharacter);
    }

    /** 提示被替换、隐藏或销毁时取消旧动画和文字播放 */
    private stopTipsPresentation() {
        this.unschedule(this.typeNextCharacter);
        this._tipsAnimation.stop();
        this._textFrames.length = 0;
        this._textFrameIndex = 0;
        this._text.string = '';
        this._text.node.active = false;
    }

    private focusUi(target: Node, width: number, height: number) {
        this.node.getComponent(UITransform).convertToNodeSpaceAR(target.worldPosition, this._focusPosition);
        this.focus(this._focusPosition, width, height, true);
    }

    private focus(position: Vec3, width: number, height: number, showArrow: boolean) {
        Tween.stopAllByTarget(this._maskTransform);
        this.views['mask'].setPosition(position);
        this._maskTransform.setContentSize(width, height);
        this.views['mask'].active = true;
        this.views['blackBig'].active = false;
        this.views['arrow'].setPosition(position);
        this.views['arrow'].active = showArrow;
        if (showArrow) this.views['arrow'].getComponent(Animation).play();
        else this.views['arrow'].getComponent(Animation).stop();
    }

    private hideTips() {
        this.stopTipsPresentation();
        this.views['mask'].active = false;
        this.views['blackBig'].active = false;
        this.views['tips'].active = false;
        this.views['arrow'].getComponent(Animation).stop();
        this.views['arrow'].active = false;
    }

    /** 子节点仍有效时释放动画、文字调度及外部触摸监听 */
    private onNodeDestroying() {
        this.unschedule(this.finishTutorial);
        this.stopTipsPresentation();
        this._tipsAnimation.off(Animation.EventType.FINISHED, this.onTipsAnimationFinished, this);
        this._hud.off(Node.EventType.TOUCH_START, this.filterHudTouch, this, true);
        this._hud.off(Node.EventType.TOUCH_MOVE, this.filterHudTouch, this, true);
        this._hud.off(Node.EventType.TOUCH_END, this.filterHudTouch, this, true);
        this._hud.off(Node.EventType.TOUCH_CANCEL, this.filterHudTouch, this, true);
        Tween.stopAllByTarget(this._maskTransform);
    }

}
