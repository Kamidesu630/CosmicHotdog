/** 生化特工队 · 局内交互。每场战斗单独创建实例，不依赖引擎或全局存储。 */
export type JoystickMode = 'manual' | 'auto';
export type SkillSide = 'left' | 'right';

export interface BattleSettings {
    sound: boolean;
    music: boolean;
    vibration: boolean;
    joystick: JoystickMode;
    skillSide: SkillSide;
}

export type ExitIntent = 'abandon' | 'saveAndExit';
export type BattleOverlay = 'none' | 'pause' | 'bag' | 'confirmExit' | 'leaving';

export interface BattleView extends BattleSettings {
    overlay: BattleOverlay;
    exitIntent: ExitIntent | null;
    /** 只表示本界面申请的暂停。 */
    paused: boolean;
    autoMove: boolean;
    autoSkill: boolean;
    slotsExpanded: boolean;
}

export interface BattleHooks {
    /** 首次创建和每次状态变化时刷新 UI。 */
    render: (view: Readonly<BattleView>) => void;
    /** 只在进入和离开暂停范围时调用。项目可按来源管理暂停令牌。 */
    setHudPaused: (paused: boolean) => void;
    /** 打开已有背包，关闭或打开失败时调用 closed。 */
    openBag: (closed: () => void) => void;
    /** 仅在明确确认后调用。项目退出失败或取消时调用 cancelled。 */
    abandon: (cancelled: () => void) => void;
    saveAndExit: (cancelled: () => void) => void;
}

export interface BattleOptions {
    /** 默认双向联动。关闭后摇杆模式与自动移动独立。 */
    linkJoystickToAutoMove?: boolean;
    initial?: Partial<BattleSettings & Pick<BattleView, 'autoMove' | 'autoSkill'>>;
}

export class BattleState {
    static readonly SLOT_COUNT = 12;
    private readonly linked: boolean;
    private current: Readonly<BattleView>;
    private serial = 0;
    private disposed = false;

    constructor(private readonly hooks: BattleHooks, options: BattleOptions = {}) {
        const initial = options.initial || {};
        this.linked = options.linkJoystickToAutoMove !== false;
        const joystick = initial.joystick ?? (this.linked && initial.autoMove ? 'auto' : 'manual');
        this.current = Object.freeze({
            overlay: 'none', exitIntent: null, paused: false, slotsExpanded: false,
            sound: initial.sound ?? true, music: initial.music ?? true,
            vibration: initial.vibration ?? true, joystick,
            skillSide: initial.skillSide ?? 'right',
            autoMove: this.linked ? joystick === 'auto' : initial.autoMove ?? false,
            autoSkill: initial.autoSkill ?? false,
        });
        this.hooks.render(this.current);
    }

    get view(): Readonly<BattleView> { return this.current; }

    private at(overlay: BattleOverlay): boolean {
        return !this.disposed && this.current.overlay === overlay;
    }

    private patch(change: Partial<BattleView>): void {
        const previous = this.current;
        const overlay = change.overlay ?? previous.overlay;
        const paused = overlay !== 'none';
        const exitIntent = overlay === 'confirmExit' || overlay === 'leaving'
            ? change.exitIntent ?? previous.exitIntent : null;
        this.current = Object.freeze({ ...previous, ...change, paused, exitIntent });
        if (previous.paused !== paused) this.hooks.setHudPaused(paused);
        if (!this.disposed) this.hooks.render(this.current);
    }

    openPause(): void {
        if (this.at('none')) this.patch({ overlay: 'pause' });
    }

    closePause(): void {
        if (this.at('pause')) this.patch({ overlay: 'none' });
    }

    toggleSetting(key: keyof BattleSettings): void {
        if (!this.at('pause')) return;
        const s = this.current;
        switch (key) {
            case 'sound': this.patch({ sound: !s.sound }); break;
            case 'music': this.patch({ music: !s.music }); break;
            case 'vibration': this.patch({ vibration: !s.vibration }); break;
            case 'joystick': {
                const joystick: JoystickMode = s.joystick === 'manual' ? 'auto' : 'manual';
                this.patch({ joystick, autoMove: this.linked ? joystick === 'auto' : s.autoMove });
                break;
            }
            case 'skillSide': this.patch({ skillSide: s.skillSide === 'left' ? 'right' : 'left' }); break;
        }
    }

    toggleAutoMove(): void {
        if (!this.at('none')) return;
        const autoMove = !this.current.autoMove;
        this.patch({ autoMove, joystick: this.linked ? (autoMove ? 'auto' : 'manual') : this.current.joystick });
    }

    toggleAutoSkill(): void {
        if (this.at('none')) this.patch({ autoSkill: !this.current.autoSkill });
    }

    toggleSlots(): void {
        if (this.at('none')) this.patch({ slotsExpanded: !this.current.slotsExpanded });
    }

    /** 仅允许当前操作的回调解锁。忽略重复回调、上一次操作的迟到回调和销毁后的回调。 */
    private external(kind: 'bag' | 'leaving', back: 'none' | 'pause',
        invoke: (done: () => void) => void): void {
        const token = ++this.serial;
        const done = () => {
            if (this.serial === token && this.at(kind)) this.patch({ overlay: back });
        };
        this.patch({ overlay: kind });
        if (!this.at(kind) || this.serial !== token) return;
        try { invoke(done); }
        catch (error) { done(); throw error; }
    }

    openBag(): void {
        if (this.at('none')) this.external('bag', 'none', done => this.hooks.openBag(done));
    }

    requestExit(intent: ExitIntent): void {
        if (this.at('pause') && (intent === 'abandon' || intent === 'saveAndExit')) {
            this.patch({ overlay: 'confirmExit', exitIntent: intent });
        }
    }

    cancelExit(): void {
        if (this.at('confirmExit')) this.patch({ overlay: 'pause' });
    }

    confirmExit(intent: ExitIntent): void {
        if (!this.at('confirmExit') || this.current.exitIntent !== intent) return;
        if (intent === 'abandon') this.external('leaving', 'pause', cancel => this.hooks.abandon(cancel));
        else if (intent === 'saveAndExit') this.external('leaving', 'pause', cancel => this.hooks.saveAndExit(cancel));
    }

    /** 仅针对三个技能节点。传入右侧基准位置，避免重复镜像累积。 */
    static skillXs(side: SkillSide, right: readonly [number, number, number], centerX = 0): [number, number, number] {
        const x = (value: number) => side === 'right' ? value : 2 * centerX - value;
        return [x(right[0]), x(right[1]), x(right[2])];
    }

    /** 解绑宿主前调用。归还此 HUD 的暂停占用，不主动启动任何战斗。 */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.serial++;
        if (this.current.paused) this.hooks.setHudPaused(false);
    }
}
