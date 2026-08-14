import { _decorator, AudioClip, AudioSource, Component, Node, Vec3, math } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';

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

    /** 背景音乐资源。 */
    @property(AudioClip)
    private bgmClip: AudioClip = null!;
    /**启动页背景音乐*/
    @property(AudioClip)
    private startBgmClip: AudioClip = null!;
    /**启动页入场音效*/
    @property(AudioClip)
    private startAudioClip: AudioClip = null!;
    /**战斗界面背景音乐*/
    @property(AudioClip)
    private battleBgmClip: AudioClip = null!;
    /** 通用点击音效。 */
    @property(AudioClip)
    private clickClip: AudioClip = null!;
    /**  */


    /** 用户总音量（0~1）。 */
    private userVolume01 = 1;
    /** 是否启用背景音乐（受设置控制）。 */
    private _isMusicEnabled = true;
    /** 是否启用音效（受设置控制）。 */
    private _isEffectEnabled = true;
    /** 是否已绑定设置事件。 */
    private _hasBindSettingEvent = false;
    /** 当前期望播放的背景音乐。 */
    private _targetBgmClip: AudioClip | null = null;

    onLoad() {
        if (this.audioSource) {
            this.audioSource.volume = this.userVolume01;
        }
        if (this.audioSource2) {
            this.audioSource2.volume = this.userVolume01;
        }
    }

    onDestroy() {
        this.unbindSettingEvents();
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
        this.playEffectBurst(this.clickClip, node?.worldPosition);
    }
    /**播放主页入场音效*/
    public playStartAudio() {
        this.playEffectBurst(this.startAudioClip);
    }
    /** 播放背景音乐。 */
    public playBgAudio() {
        this.playTargetBgm(this.bgmClip);
    }
    /** 播放启动页背景音乐*/
    public playStartAudio_2() {
        this.playTargetBgm(this.startBgmClip);
    }

    /** 播放战斗界面背景音乐*/
    public playBattleAudio() {
        this.playTargetBgm(this.battleBgmClip);
    }


    /** 停止背景音乐。 */
    public stopBgAudio() {
        if (this.audioSource?.playing) {
            this.audioSource.stop();
        }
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
    }

    /** 绑定设置变更事件。 */
    private bindSettingEvents() {
        if (this._hasBindSettingEvent || !app.notification) {
            return;
        }
        app.notification.on(AppEventType.MSG_UPDATE_ISMUSIC, this.onMusicSwitchChanged, this);
        app.notification.on(AppEventType.MSG_UPDATE_ISEFFECT, this.onEffectSwitchChanged, this);
        this._hasBindSettingEvent = true;
    }

    /** 解绑设置变更事件。 */
    private unbindSettingEvents() {
        if (!this._hasBindSettingEvent || !app.notification) {
            return;
        }
        app.notification.off(AppEventType.MSG_UPDATE_ISMUSIC, this.onMusicSwitchChanged, this);
        app.notification.off(AppEventType.MSG_UPDATE_ISEFFECT, this.onEffectSwitchChanged, this);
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
    }

    /** 应用音乐状态：关闭时立停，开启时恢复。 */
    private applyMusicState() {
        if (this._isMusicEnabled) {
            const clip = this._targetBgmClip || this.bgmClip;
            this.applyTargetBgmClip(clip);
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

    /** 应用目标背景音乐，切歌时强制重播。 */
    private applyTargetBgmClip(clip: AudioClip | null) {
        if (!this.audioSource || !clip) {
            return;
        }

        const isClipChanged = this.audioSource.clip !== clip;
        if (this.audioSource.playing) {
            this.audioSource.stop();
        }
        this.audioSource.clip = clip;
        this.audioSource.loop = true;
        this.audioSource.play();

        // 微信端偶发 stop/play 时序抖动，切歌后做一次短延迟兜底重试。
        if (isClipChanged) {
            setTimeout(() => {
                if (!this.audioSource) {
                    return;
                }
                if (this.audioSource.clip !== clip || this.audioSource.playing) {
                    return;
                }
                this.audioSource.play();
            }, 120);
        }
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

