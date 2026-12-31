import { _decorator, AudioClip, AudioSource, Component, Node, Vec3, math } from 'cc';
import app from '../../app';
import type { CitySupportKey } from '../../game/citySupportIcons';
import { AppEventType } from '../../appEventType';

/** 背景音乐片段切换类型 */
type BgmTransitionType = 'start' | 'battle' | 'boss' | '';

const { ccclass, property } = _decorator;

@ccclass('AudioMgr')
export class AudioMgr extends Component {
    /** 音效并发窗口记录。 */
    private clipBurstMap: Map<AudioClip, number[]> = new Map();
    /** 最近短时间请求，用于合并重复播放。 */
    private recentRequests: { clip: AudioClip; time: number; pos?: Vec3 }[] = [];
    /** 全局起播时间，用于同帧限流。 */
    private globalStartTimes: number[] = [];

    @property(AudioSource)
    private audioSource: AudioSource = null!;

    @property(AudioSource)
    private audioSource2: AudioSource = null!;

    /** 编辑器绑定的关键警告与结算专用音源。 */
    @property(AudioSource)
    private audioSource3: AudioSource = null!;

    /** 独立换弹音源，避免与警报和结算互相打断。 */
    @property(AudioSource)
    private reloadSource: AudioSource = null!;
    /** 城市步枪短音。 */
    @property(AudioClip)
    private cityRifleClip: AudioClip = null!;
    /** 城市霰弹短音。 */
    @property(AudioClip)
    private cityShotgunClip: AudioClip = null!;
    /** 城市冲锋枪短音。 */
    @property(AudioClip)
    private citySmgClip: AudioClip = null!;
    /** 城市重机枪短音。 */
    @property(AudioClip)
    private cityHmgClip: AudioClip = null!;
    /** 开始换弹。 */
    @property(AudioClip)
    private reloadStartClip: AudioClip = null!;
    /** 换弹就绪。 */
    @property(AudioClip)
    private reloadReadyClip: AudioClip = null!;
    /** 空袭回执。 */
    @property(AudioClip)
    private supportAirClip: AudioClip = null!;
    /** 扫射回执。 */
    @property(AudioClip)
    private supportStrafeClip: AudioClip = null!;
    /** 舰炮回执。 */
    @property(AudioClip)
    private supportNavalClip: AudioClip = null!;
    /** 弹幕回执。 */
    @property(AudioClip)
    private supportBarrageClip: AudioClip = null!;

    /** 弹丸命中和受击共用的下一次反馈时刻。 */
    private nextImpactMs = 0;
    /** 警报保护截止时间，阻止同时入场的首领覆盖提示。 */
    private warningUntilMs = 0;

    /** 背景音乐资源。 */
    @property(AudioClip)
    private bgmClip: AudioClip = null!;
    /**启动页背景音乐*/
    @property(AudioClip)
    private startBgmClip: AudioClip = null!;
    /** 启动页背景音乐开场片段。 */
    @property(AudioClip)
    private startAudioClip: AudioClip = null!;
    /**战斗界面背景音乐*/
    @property(AudioClip)
    private battleBgmClip: AudioClip = null!;
    /** 战斗背景音乐开场片段。 */
    @property(AudioClip)
    private battleIntroClip: AudioClip = null!;
    /** Boss战循环背景音乐。 */
    @property(AudioClip)
    private bossBattleBgmClip: AudioClip = null!;
    /** Boss战入场音乐片段。 */
    @property(AudioClip)
    private bossBattleIntroClip: AudioClip = null!;
    /** 通用点击音效。 */
    @property(AudioClip)
    private clickClip: AudioClip = null!;
    /** 点击按钮2音效。 */
    @property(AudioClip)
    private clickClip2: AudioClip = null!;
    /** 敌人暴击音效。 */
    @property(AudioClip)
    private enemyCriticalHitClip: AudioClip = null!;
    /** 敌人受击音效。 */
    @property(AudioClip)
    private enemyHurtClip: AudioClip = null!;
    /** 主角1普攻命中音效。 */
    @property(AudioClip)
    private hero1AttackHitClip: AudioClip = null!;
    /** 主角1普攻释放音效。 */
    @property(AudioClip)
    private hero1AttackCastClip: AudioClip = null!;
    /** 角色2普攻释放音效。 */
    @property(AudioClip)
    private hero2AttackCastClip: AudioClip = null!;
    /** 主角1技能3音效。 */
    @property(AudioClip)
    private hero1Skill3Clip: AudioClip = null!;
    /** 主角1技能2爆炸音效。 */
    @property(AudioClip)
    private hero1Skill2ExplodeClip: AudioClip = null!;
    /** 主角1技能2释放音效。 */
    @property(AudioClip)
    private hero1Skill2CastClip: AudioClip = null!;
    /** 角色2技能1音效。 */
    @property(AudioClip)
    private hero2Skill1Clip: AudioClip = null!;
    /** 角色2技能2音效。 */
    @property(AudioClip)
    private hero2Skill2Clip: AudioClip = null!;
    /** 转刀命中音效。 */
    @property(AudioClip)
    private orbitSwordHitClip: AudioClip = null!;
    /** 血包回血音效。 */
    @property(AudioClip)
    private healthPackHealClip: AudioClip = null!;
    /** 通用掉落物拾取成功音效。 */
    @property(AudioClip)
    private pickUpClip: AudioClip = null!;
    /** 宝箱开启音效。 */
    @property(AudioClip)
    private treasureBoxClip: AudioClip = null!;
    /** 残血音效。 */
    @property(AudioClip)
    private lowHealthClip: AudioClip = null!;
    /** 倒计时警告音效。 */
    @property(AudioClip)
    private waringClip: AudioClip = null!;
    /** 怪物攻击音效。 */
    @property(AudioClip)
    private enemyAttackClip: AudioClip = null!;
    /** 远程怪物攻击音效。 */
    @property(AudioClip)
    private enemyRangedAttackClip: AudioClip = null!;
    /** 角色受击音效。 */
    @property(AudioClip)
    private heroHurtClip: AudioClip = null!;
    /** 玩家升级音效。 */
    @property(AudioClip)
    private heroLevelUpClip: AudioClip = null!;
    /** 连锁闪电音效。 */
    @property(AudioClip)
    private chainLightningClip: AudioClip = null!;
    /** 地火伤害音效。 */
    @property(AudioClip)
    private lightningClip: AudioClip = null!;
    /** 冰甲爆发音效。 */
    @property(AudioClip)
    private iceArmorCastClip: AudioClip = null!;
    /** 火箭风暴发射音效。 */
    @property(AudioClip)
    private rocketStormCastClip: AudioClip = null!;
    /** 火箭风暴命中音效。 */
    @property(AudioClip)
    private rocketStormHitClip: AudioClip = null!;
    /** 失败结算音效。 */
    @property(AudioClip)
    private defeatClip: AudioClip = null!;
    /** 胜利结算音效。 */
    @property(AudioClip)
    private victoryClip: AudioClip = null!;
    /** 日出胜利音效，入场时预加载 */
    private sunriseVictoryClip: AudioClip = null;
    /** 黑夜降临时怪物狂暴音效 */
    @property(AudioClip)
    private enemyRampageClip: AudioClip = null!;
    /** Boss 游荡传送笑声音效 */
    @property(AudioClip)
    private bossLaughClip: AudioClip = null!;
    /** 轨道炮释放音效。 */
    @property(AudioClip)
    private orbitalCannonCastClip: AudioClip = null!;
    /** 轨道炮爆炸音效。 */
    @property(AudioClip)
    private orbitalCannonExplodeClip: AudioClip = null!;
    /** Boss 波纹齐射触发音效。 */
    @property(AudioClip)
    private bossWaveBarrageCastClip: AudioClip = null!;
    /** Boss 半场刀触发音效。 */
    @property(AudioClip)
    private bossHalfmoonBladeCastClip: AudioClip = null!;
    /** Boss 月环触发音效。 */
    @property(AudioClip)
    private bossMoonRingCastClip: AudioClip = null!;
    /** 回旋镖发射音效。 */
    @property(AudioClip)
    private boomerangCastClip: AudioClip = null!;
    /** 火弓发射音效。 */
    @property(AudioClip)
    private fireBowCastClip: AudioClip = null!;
    /** Boss 死亡冲锋开始音效。 */
    @property(AudioClip)
    private bossDeathChargeCastClip: AudioClip = null!;
    /** Boss 死亡处决触发音效。 */
    @property(AudioClip)
    private bossDeathExecutionClip: AudioClip = null!;
    /** 玩家死亡收尾特效音效。 */
    @property(AudioClip)
    private defeatClip2: AudioClip = null!;
    /** 获得物品音效 */
    @property(AudioClip)
    private getItemClip: AudioClip = null!;
    /** 商城商品售罄音效 */
    @property(AudioClip)
    private soldOutClip: AudioClip = null!;
    /** 天赋升级特效音效 */
    @property(AudioClip)
    private upgradeEffectClip: AudioClip = null!;

    /** 传送符箓蓄力音效 */
    @property(AudioClip)
    private transferClip: AudioClip = null!;


    /** 用户总音量（0~1）。 */
    private userVolume01 = 0.5;
    /** 是否启用背景音乐（受设置控制）。 */
    private _isMusicEnabled = true;
    /** 是否启用音效（受设置控制）。 */
    private _isEffectEnabled = true;
    /** 残血循环音效是否正在播放。 */
    private _isLowHealthClipPlaying = false;
    /** 是否已绑定设置事件。 */
    private _hasBindSettingEvent = false;
    /** 当前期望播放的背景音乐。 */
    private _targetBgmClip: AudioClip | null = null;
    /** 启动页开场音乐结束后的循环背景音乐定时器。 */
    private _startAudioBgmTimer: ReturnType<typeof setTimeout> | null = null;
    /** 启动页开场音乐切换定时器结束时间。 */
    private _startAudioBgmTimerEndTime: number = 0;
    /** 战斗开场音乐结束后的循环背景音乐定时器。 */
    private _battleIntroBgmTimer: ReturnType<typeof setTimeout> | null = null;
    /** 战斗开场音乐切换定时器结束时间。 */
    private _battleIntroBgmTimerEndTime: number = 0;
    /** Boss战入场音乐结束后的循环背景音乐定时器。 */
    private _bossBattleIntroBgmTimer: ReturnType<typeof setTimeout> | null = null;
    /** Boss战入场音乐切换定时器结束时间。 */
    private _bossBattleIntroBgmTimerEndTime: number = 0;
    /** 背景音乐是否因游戏暂停而暂停。 */
    private _isBgAudioPausedByGame: boolean = false;
    /** 暂停期间冻结的背景音乐切换回调。 */
    private _pausedBgmTransitionCallback: (() => void) | null = null;
    /** 暂停期间冻结的背景音乐切换类型。 */
    private _pausedBgmTransitionType: BgmTransitionType = '';
    /** 暂停期间冻结的背景音乐切换剩余时间。 */
    private _pausedBgmTransitionRemainingMs: number = 0;
    /** 战斗开场音乐完整播放次数。 */
    private readonly _battleIntroPlayCount: number = 1;
    /** 当前剩余的战斗开场音乐播放次数。 */
    private _remainingBattleIntroPlayCount: number = 0;
    /** 是否播放战斗开场片段。 */
    private _isBattleIntroLoop: boolean = true;

    onLoad() {
        this.audioSource3.playOnAwake = false;
        this.audioSource3.loop = false;
        this.audioSource3.volume = this.userVolume01 * this.userVolume01;
        if (this.audioSource) {
            this.audioSource.volume = this.userVolume01;
        }
        if (this.audioSource2) {
            this.audioSource2.volume = this.userVolume01;
        }
    }

    /** 初始化设置联动（在 app.init 后调用）。 */
    public initSettingControl() {
        this.bindSettingEvents();
        this.syncSwitchStateFromUserModel();
    }

    /** 播放点击音效。 */
    public playClickClip(node?: Node) {
        if (!this.clickClip) {
            return;
        }
        const soundPos = node ? node.worldPosition : undefined;
        this.playEffectBurst(this.clickClip, soundPos);
    }
    /** 播放点击按钮2音效。 */
    public playClickClip2() {
        this.playEffectBurst(this.clickClip2);
    }
    /** 播放天赋升级特效音效，沿用统一音量与音效开关 */
    public playUpgradeEffectClip() {
        this.playEffect(this.upgradeEffectClip);
    }
    /** 成功击发才进入，直接跟随原射击节奏，不按弹丸数量播放。 */
    public playCityShot(weapon: 'rifle' | 'shotgun' | 'smg' | 'hmg') {
        /** 当前配装的短音。 */
        const clip = weapon === 'rifle' ? this.cityRifleClip : weapon === 'shotgun' ? this.cityShotgunClip
            : weapon === 'smg' ? this.citySmgClip : this.cityHmgClip;
        this.playEffect(clip, 0.85);
    }

    public playReloadStart() {
        this.playCriticalEffect(this.reloadStartClip, this.reloadSource);
    }

    public playReloadReady() {
        this.playCriticalEffect(this.reloadReadyClip, this.reloadSource);
    }

    /** 暂停、死亡和退出都中止短音，不在恢复时重放。 */
    private stopReloadCue() {
        this.reloadSource.stop();
    }

    /** 每次成功提交只回执一次，分组节奏已包含在音效中。 */
    public playSupportCast(kind: CitySupportKey) {
        /** 当前支援类型的回执。 */
        const clip = kind === 'airstrike' ? this.supportAirClip : kind === 'strafe' ? this.supportStrafeClip
            : kind === 'naval' ? this.supportNavalClip : this.supportBarrageClip;
        this.playEffect(clip);
    }

    /** 伤害回调先于弹丸碰撞声。共用窗口只保留一次反馈，不延后补播。 */
    private playImpact(clip: AudioClip) {
        /** 墙钟只限制播放，不影响战斗时钟。 */
        const now = Date.now();
        if (!this._isEffectEnabled || this.userVolume01 <= 0 || now < this.nextImpactMs) return;
        this.nextImpactMs = now + 110;
        this.playEffect(clip, 0.65);
    }

    /** 播放敌人暴击音效。 */
    public playEnemyCriticalHitClip() {
        this.playImpact(this.enemyCriticalHitClip);
    }
    /** 播放敌人受击音效。 */
    public playEnemyHurtClip() {
        this.playImpact(this.enemyHurtClip);
    }
    /** 播放主角1普攻命中音效。 */
    public playHero1AttackHitClip() {
        this.playImpact(this.hero1AttackHitClip);
    }
    /** 播放主角1普攻释放音效。 */
    public playHero1AttackCastClip() {
        this.playEffectBurst(this.hero1AttackCastClip);
    }
    /** 播放角色2普攻释放音效。 */
    public playHero2AttackCastClip() {
        this.playEffectBurst(this.hero2AttackCastClip);
    }
    /** 播放主角1技能3音效。 */
    public playHero1Skill3Clip() {
        this.playEffectBurst(this.hero1Skill3Clip);
    }
    /** 播放主角1技能2爆炸音效。 */
    public playHero1Skill2ExplodeClip() {
        this.playEffectBurst(this.hero1Skill2ExplodeClip);
    }
    /** 播放主角1技能2释放音效。 */
    public playHero1Skill2CastClip() {
        this.playEffectBurst(this.hero1Skill2CastClip);
    }
    /** 播放角色2技能1音效。 */
    public playHero2Skill1Clip() {
        this.playEffectBurst(this.hero2Skill1Clip);
    }
    /** 播放角色2技能2音效。 */
    public playHero2Skill2Clip() {
        this.playEffectBurst(this.hero2Skill2Clip);
    }
    /** 播放转刀命中音效。 */
    public playOrbitSwordHitClip() {
        this.playEffectBurst(this.orbitSwordHitClip);
    }
    /** 播放血包回血音效。 */
    public playHealthPackHealClip() {
        this.playEffectBurst(this.healthPackHealClip);
    }
    /** 播放掉落物拾取成功音效，复用并发控制。 */
    public playPickUpClip() {
        this.playEffectBurst(this.pickUpClip);
    }

    /** 播放宝箱开启音效。 */
    public playTreasureBoxClip() {
        this.playEffectBurst(this.treasureBoxClip);
    }
    /** 播放获得物品音效。 */
    public playGetItemClip() {
        this.playEffect(this.getItemClip);
    }

    /** 播放商城售罄音效，沿用统一音效开关与音量 */
    public playSoldOutClip() {
        this.playEffect(this.soldOutClip);
    }

    /** 播放残血音效。 */
    public playLowHealthClip() {
        if (this._isLowHealthClipPlaying || !this._isEffectEnabled) {
            return;
        }
        this.audioSource2.clip = this.lowHealthClip;
        this.audioSource2.loop = true;
        this.audioSource2.play();
        this._isLowHealthClipPlaying = true;
    }
    /** 停止残血循环音效。 */
    public stopLowHealthClip() {
        if (!this._isLowHealthClipPlaying) {
            return;
        }
        this.audioSource2.stop();
        this.audioSource2.loop = false;
        this.audioSource2.clip = null;
        this._isLowHealthClipPlaying = false;
    }
    /** 播放倒计时警告音效。 */
    public playWaringClip() {
        this.playCriticalEffect(this.waringClip);
        if (this._isEffectEnabled && this.userVolume01 > 0) {
            this.warningUntilMs = Date.now() + this.waringClip.getDuration() * 1000;
        }
    }
    /** 播放怪物攻击音效。 */
    public playEnemyAttackClip() {
        this.playEffectBurst(this.enemyAttackClip);
    }
    /** 播放远程怪物攻击音效。 */
    public playEnemyRangedAttackClip() {
        this.playEffectBurst(this.enemyRangedAttackClip);
    }
    /** 播放角色受击音效。 */
    public playHeroHurtClip() {
        this.playEffectBurst(this.heroHurtClip);
    }
    /** 播放玩家升级音效。 */
    public playHeroLevelUpClip() {
        this.playEffectBurst(this.heroLevelUpClip);
    }
    /** 播放连锁闪电音效。 */
    public playChainLightningClip() {
        this.playEffectBurst(this.chainLightningClip);
    }
    /** 播放地火伤害音效。 */
    public playLightningClip() {
        this.playEffectBurst(this.lightningClip);
    }
    /** 播放冰甲爆发音效。 */
    public playIceArmorCastClip() {
        this.playEffectBurst(this.iceArmorCastClip);
    }
    /** 播放火箭风暴发射音效。 */
    public playRocketStormCastClip() {
        this.playEffectBurst(this.rocketStormCastClip);
    }
    /** 播放火箭风暴命中音效。 */
    public playRocketStormHitClip() {
        this.playEffectBurst(this.rocketStormHitClip);
    }
    /** 播放失败结算音效。 */
    public playDefeatClip() {
        this.playCriticalEffect(this.defeatClip);
    }
    /** 播放胜利结算音效。 */
    public playVictoryClip() {
        this.playCriticalEffect(this.victoryClip);
    }

    /** 传送符箓开始蓄力时播放一次 */
    public playTransferClip() {
        this.playEffect(this.transferClip);
    }

    /** 入场加载日出音效，确保倒计时结束时立即播放 */
    public async preloadSunriseVictoryClip() {
        this.sunriseVictoryClip = await app.loadResMgr.loadAsset<AudioClip>('audio/sfx_victory_2', AudioClip, 'common');
    }

    /** 日出退散开始时播放胜利提示 */
    public playSunriseVictoryClip() {
        this.playCriticalEffect(this.sunriseVictoryClip);
    }

    /** 怪物统一进入狂暴时播放一次音效 */
    public playEnemyRampageClip() {
        this.playCriticalEffect(this.enemyRampageClip);
    }

    /** Boss 游荡传送、死亡传送施法及夜晚入场时播放笑声 */
    public playBossLaughClip() {
        if (Date.now() < this.warningUntilMs) return;
        this.playCriticalEffect(this.bossLaughClip);
    }
    /** 播放轨道炮释放音效。 */
    public playOrbitalCannonCastClip() {
        this.playEffectBurst(this.orbitalCannonCastClip);
    }
    /** 播放轨道炮爆炸音效。 */
    public playOrbitalCannonExplodeClip() {
        this.playEffectBurst(this.orbitalCannonExplodeClip);
    }
    /** 播放 Boss 波纹齐射触发音效。 */
    public playBossWaveBarrageCastClip() {
        this.playEffectBurst(this.bossWaveBarrageCastClip);
    }
    /** 播放 Boss 半场刀触发音效。 */
    public playBossHalfmoonBladeCastClip() {
        this.playEffectBurst(this.bossHalfmoonBladeCastClip);
    }
    /** 播放 Boss 月环触发音效。 */
    public playBossMoonRingCastClip() {
        this.playEffectBurst(this.bossMoonRingCastClip);
    }
    /** 播放回旋镖发射音效。 */
    public playBoomerangCastClip() {
        this.playEffectBurst(this.boomerangCastClip);
    }
    /** 播放火弓发射音效。 */
    public playFireBowCastClip() {
        this.playEffectBurst(this.fireBowCastClip);
    }
    /** 播放 Boss 死亡冲锋开始音效。 */
    public playBossDeathChargeCastClip() {
        this.playEffectBurst(this.bossDeathChargeCastClip);
    }
    /** 播放 Boss 死亡处决触发音效。 */
    public playBossDeathExecutionClip() {
        this.playEffectBurst(this.bossDeathExecutionClip);
    }
    /** 播放玩家死亡收尾特效音效。 */
    public playDefeatClip2() {
        this.playCriticalEffect(this.defeatClip2);
    }
    /** 播放启动页背景音乐开场片段。 */
    public playStartAudio() {
        this.audioSource.clip = this.startAudioClip;
        this.audioSource.loop = false;
        this.audioSource.play();
    }

    /** 播放启动页开场音乐，结束后切换循环背景音乐。 */
    public playStartAudioThenBgm() {
        this.cancelStartAudioBgmTimer();
        this._targetBgmClip = this.startBgmClip;
        if (!this._isMusicEnabled) {
            return;
        }

        this.stopBgAudio();
        this.playStartAudio();
        /** 启动页开场音乐时长，单位毫秒。 */
        const startAudioDurationMs = Math.ceil(this.startAudioClip.getDuration() * 1000);
        this._startAudioBgmTimerEndTime = Date.now() + startAudioDurationMs;
        this._startAudioBgmTimer = setTimeout(() => {
            this._startAudioBgmTimer = null;
            this._startAudioBgmTimerEndTime = 0;
            this.playStartAudio_2();
        }, startAudioDurationMs);
    }

    /** 取消启动页开场音乐后的背景音乐切换。 */
    public cancelStartAudioThenBgm() {
        this.cancelStartAudioBgmTimer();
    }

    /** 播放背景音乐。 */
    public playBgAudio() {
        this.cancelStartAudioBgmTimer();
        this.cancelBattleIntroBgmTimer();
        this.cancelBossBattleIntroBgmTimer();
        this.playTargetBgm(this.bgmClip);
    }
    /** 播放启动页背景音乐*/
    public playStartAudio_2() {
        this.playTargetBgm(this.startBgmClip);
    }

    /** 播放战斗界面背景音乐*/
    public playBattleAudio() {
        this.cancelStartAudioBgmTimer();
        this.cancelBattleIntroBgmTimer();
        this.cancelBossBattleIntroBgmTimer();
        this._targetBgmClip = this.battleBgmClip;
        if (!this._isMusicEnabled) {
            return;
        }

        if (!this._isBattleIntroLoop) {
            this.playTargetBgm(this.battleBgmClip);
            return;
        }
        this.stopBgAudio();
        this._remainingBattleIntroPlayCount = this._battleIntroPlayCount;
        this.playNextBattleIntroAudio();
    }

    /** Boss阶段结束后直接恢复常规战斗循环，取消旧入场和暂停切换，不重播开场。 */
    public playBattleLoopAudio() {
        this.stopBgAudio();
        this.playTargetBgm(this.battleBgmClip);
    }

    /** 播放下一次战斗开场音乐，全部完成后切换循环战斗背景音乐。 */
    private playNextBattleIntroAudio() {
        if (this._remainingBattleIntroPlayCount <= 0) {
            this.playTargetBgm(this.battleBgmClip);
            return;
        }

        this.audioSource.clip = this.battleIntroClip;
        this.audioSource.loop = false;
        this.audioSource.play();
        this._remainingBattleIntroPlayCount -= 1;
        /** 战斗开场音乐时长，单位毫秒。 */
        const battleIntroDurationMs = Math.ceil(this.battleIntroClip.getDuration() * 1000);
        this._battleIntroBgmTimerEndTime = Date.now() + battleIntroDurationMs;
        this._battleIntroBgmTimer = setTimeout(() => {
            this._battleIntroBgmTimer = null;
            this._battleIntroBgmTimerEndTime = 0;
            this.playNextBattleIntroAudio();
        }, battleIntroDurationMs);
    }

    /** 播放Boss战入场音乐，结束后切换循环背景音乐。 */
    public playBossBattleAudio() {
        this.cancelStartAudioBgmTimer();
        this.cancelBattleIntroBgmTimer();
        this.cancelBossBattleIntroBgmTimer();
        this._targetBgmClip = this.bossBattleBgmClip;
        if (!this._isMusicEnabled) {
            return;
        }

        this.stopBgAudio();
        this.audioSource.clip = this.bossBattleIntroClip;
        this.audioSource.loop = false;
        this.audioSource.play();
        /** Boss战入场音乐时长，单位毫秒。 */
        const bossBattleIntroDurationMs = Math.ceil(this.bossBattleIntroClip.getDuration() * 1000);
        this._bossBattleIntroBgmTimerEndTime = Date.now() + bossBattleIntroDurationMs;
        this._bossBattleIntroBgmTimer = setTimeout(() => {
            this._bossBattleIntroBgmTimer = null;
            this._bossBattleIntroBgmTimerEndTime = 0;
            this.playTargetBgm(this.bossBattleBgmClip);
        }, bossBattleIntroDurationMs);
    }


    /** 停止背景音乐。 */
    public stopBgAudio() {
        this.clearPausedBgmTransition();
        this._isBgAudioPausedByGame = false;
        this.cancelStartAudioThenBgm();
        this.cancelBattleIntroBgmTimer();
        this.cancelBossBattleIntroBgmTimer();
        // 尚在加载的播放请求也要取消，避免快速结束Boss战后旧音乐延迟响起。
        this.audioSource.stop();
    }

    /** 暂停当前背景音乐。 */
    public pauseBgAudio() {
        if (!this._isMusicEnabled) {
            return;
        }
        if (!this.audioSource.playing || this._isBgAudioPausedByGame) {
            return;
        }
        this._isBgAudioPausedByGame = true;
        this.pauseBgmTransitionTimer();
        this.audioSource.pause();
    }

    /** 恢复当前背景音乐。 */
    public resumeBgAudio() {
        if (!this._isBgAudioPausedByGame) {
            return;
        }
        if (!this._isMusicEnabled) {
            this.stopBgAudio();
            return;
        }
        this._isBgAudioPausedByGame = false;
        this.audioSource.play();
        this.resumePausedBgmTransition();
    }

    /** 取消尚未执行的启动页背景音乐切换。 */
    private cancelStartAudioBgmTimer() {
        if (this._startAudioBgmTimer !== null) {
            clearTimeout(this._startAudioBgmTimer);
            this._startAudioBgmTimer = null;
        }
        this._startAudioBgmTimerEndTime = 0;
    }

    /** 取消尚未执行的战斗循环背景音乐切换。 */
    private cancelBattleIntroBgmTimer() {
        if (this._battleIntroBgmTimer !== null) {
            clearTimeout(this._battleIntroBgmTimer);
            this._battleIntroBgmTimer = null;
        }
        this._battleIntroBgmTimerEndTime = 0;
        this._remainingBattleIntroPlayCount = 0;
    }

    /** 取消尚未执行的Boss战循环背景音乐切换。 */
    private cancelBossBattleIntroBgmTimer() {
        if (this._bossBattleIntroBgmTimer !== null) {
            clearTimeout(this._bossBattleIntroBgmTimer);
            this._bossBattleIntroBgmTimer = null;
        }
        this._bossBattleIntroBgmTimerEndTime = 0;
    }

    /** 暂停背景音乐切换定时器并保存剩余时间。 */
    private pauseBgmTransitionTimer() {
        if (this._startAudioBgmTimer !== null) {
            this._pausedBgmTransitionRemainingMs = Math.max(0, this._startAudioBgmTimerEndTime - Date.now());
            this._pausedBgmTransitionCallback = this.playStartAudio_2.bind(this);
            this._pausedBgmTransitionType = 'start';
            clearTimeout(this._startAudioBgmTimer);
            this._startAudioBgmTimer = null;
            this._startAudioBgmTimerEndTime = 0;
            return;
        }
        if (this._battleIntroBgmTimer !== null) {
            this._pausedBgmTransitionRemainingMs = Math.max(0, this._battleIntroBgmTimerEndTime - Date.now());
            this._pausedBgmTransitionCallback = this.playNextBattleIntroAudio.bind(this);
            this._pausedBgmTransitionType = 'battle';
            clearTimeout(this._battleIntroBgmTimer);
            this._battleIntroBgmTimer = null;
            this._battleIntroBgmTimerEndTime = 0;
            return;
        }
        if (this._bossBattleIntroBgmTimer !== null) {
            this._pausedBgmTransitionRemainingMs = Math.max(0, this._bossBattleIntroBgmTimerEndTime - Date.now());
            this._pausedBgmTransitionCallback = this.playBossBattleLoopAudio.bind(this);
            this._pausedBgmTransitionType = 'boss';
            clearTimeout(this._bossBattleIntroBgmTimer);
            this._bossBattleIntroBgmTimer = null;
            this._bossBattleIntroBgmTimerEndTime = 0;
        }
    }

    /** 恢复暂停前冻结的背景音乐切换定时器。 */
    private resumePausedBgmTransition() {
        if (this._pausedBgmTransitionCallback === null) {
            return;
        }
        /** 暂停前保存的背景音乐切换回调。 */
        const transitionCallback = this._pausedBgmTransitionCallback;
        /** 暂停前保存的背景音乐切换剩余时间。 */
        const remainingMs = this._pausedBgmTransitionRemainingMs;
        /** 暂停前保存的背景音乐切换类型。 */
        const transitionType = this._pausedBgmTransitionType;
        this.clearPausedBgmTransition();
        const transitionEndTime = Date.now() + remainingMs;
        if (transitionType === 'start') {
            this._startAudioBgmTimerEndTime = transitionEndTime;
            this._startAudioBgmTimer = setTimeout(() => {
                this._startAudioBgmTimer = null;
                this._startAudioBgmTimerEndTime = 0;
                transitionCallback();
            }, remainingMs);
            return;
        }
        if (transitionType === 'battle') {
            this._battleIntroBgmTimerEndTime = transitionEndTime;
            this._battleIntroBgmTimer = setTimeout(() => {
                this._battleIntroBgmTimer = null;
                this._battleIntroBgmTimerEndTime = 0;
                transitionCallback();
            }, remainingMs);
            return;
        }
        this._bossBattleIntroBgmTimerEndTime = transitionEndTime;
        this._bossBattleIntroBgmTimer = setTimeout(() => {
            this._bossBattleIntroBgmTimer = null;
            this._bossBattleIntroBgmTimerEndTime = 0;
            transitionCallback();
        }, remainingMs);
    }

    /** 清理暂停期间冻结的背景音乐切换状态。 */
    private clearPausedBgmTransition() {
        this._pausedBgmTransitionCallback = null;
        this._pausedBgmTransitionType = '';
        this._pausedBgmTransitionRemainingMs = 0;
    }

    /** 切换至 Boss 战循环背景音乐。 */
    private playBossBattleLoopAudio() {
        this.playTargetBgm(this.bossBattleBgmClip);
    }

    /** 恢复当前目标背景音乐（用于广告/切前后台后兜底恢复）。 */
    public resumeTargetBgm() {
        if (!this._isMusicEnabled) {
            return;
        }
        const clip = this._targetBgmClip || this.bgmClip;
        this.applyTargetBgmClip(clip);
    }

    /** 项目层用户总音量调节。 */
    public reduceVolume(n: number) {
        this.userVolume01 = math.clamp(n, 0, 1);
        if (this.audioSource) {
            this.audioSource.volume = this.userVolume01;
        }
        if (this.audioSource2) {
            this.audioSource2.volume = this.userVolume01;
        }
        // 与现有单次音效的音源音量乘播放音量保持一致。
        this.audioSource3.volume = this.userVolume01 * this.userVolume01;
        this.reloadSource.volume = this.audioSource3.volume;
    }

    onDestroy() {
        this.unbindSettingEvents();
    }

    /** 绑定设置变更事件。 */
    private bindSettingEvents() {
        if (this._hasBindSettingEvent || !app.notification) {
            return;
        }
        app.notification.on(AppEventType.MSG_UPDATE_ISMUSIC, this.onMusicSwitchChanged, this);
        app.notification.on(AppEventType.MSG_UPDATE_ISEFFECT, this.onEffectSwitchChanged, this);
        app.notification.on(AppEventType.GAME_PAUSE, this.stopReloadCue, this);
        this._hasBindSettingEvent = true;
    }

    /** 解绑设置变更事件。 */
    private unbindSettingEvents() {
        if (!this._hasBindSettingEvent || !app.notification) {
            return;
        }
        app.notification.off(AppEventType.MSG_UPDATE_ISMUSIC, this.onMusicSwitchChanged, this);
        app.notification.off(AppEventType.MSG_UPDATE_ISEFFECT, this.onEffectSwitchChanged, this);
        app.notification.off(AppEventType.GAME_PAUSE, this.stopReloadCue, this);
        this._hasBindSettingEvent = false;
    }

    /** 从 userModel 同步音乐/音效开关状态。 */
    private syncSwitchStateFromUserModel() {
        const userModel = app.userModel;
        this._isMusicEnabled = userModel ? !!userModel.isMusic : true;
        this._isEffectEnabled = userModel ? !!userModel.isSound : true;
    }

    /** 音乐开关回调。 */
    private onMusicSwitchChanged() {
        this.syncSwitchStateFromUserModel();
        this.applyMusicState();
    }

    /** 音效开关回调。 */
    private onEffectSwitchChanged() {
        this.syncSwitchStateFromUserModel();
        if (!this._isEffectEnabled) {
            this.stopLowHealthClip();
            this.audioSource3.stop();
            this.stopReloadCue();
            this.warningUntilMs = 0;
        }
    }

    /** 应用音乐状态：关闭时立停，开启时恢复。 */
    private applyMusicState() {
        /** 局内设置暂停期间仅记录开关，不改变已暂停的背景音乐。 */
        if (this._isBgAudioPausedByGame) {
            return;
        }
        if (this._isMusicEnabled) {
            if (this._targetBgmClip === this.startBgmClip) {
                this.playStartAudioThenBgm();
                return;
            }
            if (this._targetBgmClip === this.battleBgmClip) {
                this.playBattleAudio();
                return;
            }
            if (this._targetBgmClip === this.bossBattleBgmClip) {
                this.playBossBattleAudio();
                return;
            }
            this.applyTargetBgmClip(this._targetBgmClip || this.bgmClip);
            return;
        }
        this.stopBgAudio();
    }

    /** 设置并尝试播放目标背景音乐。 */
    private playTargetBgm(clip: AudioClip | null) {
        this._targetBgmClip = clip;
        if (!this._isMusicEnabled) {
            return;
        }
        this.applyTargetBgmClip(clip);
    }

    /** 应用目标循环背景音乐。 */
    private applyTargetBgmClip(clip: AudioClip | null) {
        if (!this.audioSource || !clip) {
            return;
        }

        if (this.audioSource.playing) {
            this.audioSource.stop();
        }
        this.audioSource.clip = clip;
        this.audioSource.loop = true;
        this.audioSource.play();
    }

    /** 关键音效使用普通播放器，声道紧张时由引擎优先淘汰单次音效。 */
    private playCriticalEffect(clip: AudioClip, source = this.audioSource3) {
        if (!this._isEffectEnabled || this.userVolume01 <= 0) {
            return;
        }
        if (clip === null) {
            throw new Error('[AudioMgr] 关键音效资源未配置或尚未加载');
        }
        // 与现有单次音效的音源音量乘播放音量保持一致。
        source.volume = this.userVolume01 * this.userVolume01;
        source.clip = clip;
        source.play();
    }

    /** 单次音效播放。 */
    private playEffect(clip: AudioClip, volumeMultiplier: number = 1) {
        if (!clip || !this._isEffectEnabled || !this.audioSource2) {
            return;
        }

        const gate = this.userVolume01;
        if (gate <= 0) {
            return;
        }

        const volume = Math.max(0, volumeMultiplier) * gate;
        this.audioSource2.playOneShot(clip, volume);
    }

    /** 并发限流。 */
    private canPlayWithBurstLimit(clip: AudioClip, windowMs: number, maxCount: number): boolean {
        if (!clip) {
            return false;
        }
        const now = Date.now();
        const list = this.clipBurstMap.get(clip) ?? [];
        while (list.length > 0 && now - list[0] > windowMs) {
            list.shift();
        }
        if (list.length >= maxCount) {
            return false;
        }
        list.push(now);
        this.clipBurstMap.set(clip, list);
        return true;
    }

    /** 播放音效（合并、错峰、动态衰减）。 */
    private playEffectBurst(
        clip: AudioClip,
        soundPos?: Vec3,
        windowMs: number = 50,
        maxCount: number = 6,
        baseVolume: number = 1
    ) {
        if (!clip || !this._isEffectEnabled) {
            return;
        }
        if (!this.canPlayWithBurstLimit(clip, windowMs, maxCount)) {
            return;
        }

        const now = Date.now();
        const mergeWindowMs = 30;
        const mergeDistance = 80;
        for (let i = this.recentRequests.length - 1; i >= 0; i--) {
            const req = this.recentRequests[i];
            if (now - req.time > mergeWindowMs) {
                break;
            }
            if (req.clip !== clip) {
                continue;
            }
            if (!soundPos || !req.pos) {
                return;
            }
            const distance = Vec3.distance(req.pos, soundPos);
            if (distance <= mergeDistance) {
                return;
            }
        }

        this.recentRequests.push({ clip, time: now, pos: soundPos });
        while (this.recentRequests.length > 0 && now - this.recentRequests[0].time > mergeWindowMs) {
            this.recentRequests.shift();
        }

        const list = this.clipBurstMap.get(clip) ?? [];
        const playsInWindow = list.length;
        const attenuationDb =
            playsInWindow <= 0 ? 0 :
            playsInWindow === 1 ? -3 :
            playsInWindow === 2 ? -6 : -9;
        const burstVolumeMul = Math.pow(10, attenuationDb / 20);
        const finalVolumeMul = Math.max(0, baseVolume) * burstVolumeMul;

        let delay = 20 + Math.floor(Math.random() * 61);
        const frameWindowMs = 16;
        const frameCap = 6;
        const now2 = Date.now();
        while (this.globalStartTimes.length > 0 && now2 - this.globalStartTimes[0] > frameWindowMs) {
            this.globalStartTimes.shift();
        }
        if (this.globalStartTimes.length >= frameCap) {
            delay += 30;
        }

        setTimeout(() => {
            const startAt = Date.now();
            while (this.globalStartTimes.length > 0 && startAt - this.globalStartTimes[0] > frameWindowMs) {
                this.globalStartTimes.shift();
            }
            this.globalStartTimes.push(startAt);
            this.playEffect(clip, finalVolumeMul);
        }, delay);
    }
}

