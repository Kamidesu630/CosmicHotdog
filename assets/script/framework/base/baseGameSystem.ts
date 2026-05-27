import { _decorator } from 'cc';
import { BaseWindow } from './baseWindow';

const { ccclass, property } = _decorator;

@ccclass('BaseGameSystem')
export class BaseGameSystem extends BaseWindow {
    @property({ tooltip: '是否随 GameSystemManager 自动启动' })
    public autoStart: boolean = true;

    @property({ tooltip: '启动顺序：数值小的先启动' })
    public startOrder: number = 0;

    /**
     * 可由子类覆盖的启动钩子，供系统在被管理器激活后执行额外逻辑。
     */
    public onSystemStart(): void {
        // no-op by default
    }
}


