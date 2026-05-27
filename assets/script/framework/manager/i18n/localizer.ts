import { _decorator, Component, Label, Node, Sprite, SpriteFrame, CCBoolean, CCString } from 'cc';
import app from '../../../app';
import { LocalizationMgr } from './localizationMgr';
const { ccclass, property } = _decorator;

/**
 * Localizer（挂到具体节点上）
 * 
 * 作用：当全局语言变更或组件启用时，自动把节点的文本/图片切换到对应语言。
 * 
 * 快速使用：
 * - 文本模式：
 *   1) 在需要本地化的 Label 节点上挂载 Localizer
 *   2) 取消勾选 isImage（走文本模式）
 *   3) 可选：设置 textKey（默认用节点名作为字典 key）
 *   4) JSON 放在 resources/i18n/<lang>.json（老结构）
 * 
 * - 图片模式：
 *   1) 在需要本地化的 Sprite 节点上挂载 Localizer
 *   2) 勾选 isImage（默认就是图片模式）
 *   3) 可选：设置 imageName（默认用节点名作为前缀）
 *   4) 图片路径使用老结构：resources/i18n/texture/<前缀>_<语言>/spriteFrame（自动回退：严格码 -> 基础码 -> 英文）
 */
@ccclass('Localizer')
export class Localizer extends Component {
    //复选框自定义图片适配还是文本框适配
    @property(CCBoolean)
    public isImage: boolean = true;

    /**图片组件*/
    sprite: Sprite = null;

    /**文本组件*/
    text: Label = null;

    // 可自定义：图片前缀（默认取节点名）
    @property({ displayName: '图片前缀', tooltip: '图片前缀（默认：节点名）。用于 i18n/<语言>/texture/<前缀>/spriteFrame；兼容旧结构 i18n/texture/<前缀>_<语言>/spriteFrame' })
    imageName: string = "";

    // 可自定义：文本词条 key（默认取节点名）
    @property({ displayName: '文本词条Key', tooltip: '文本字典键（默认：节点名）。需与 i18n JSON 中的 key 对应' })
    textKey: string = "";

    /** 内部：避免并发设置导致的错位 */
    private _applySeq: number = 0;
    private _destroyed: boolean = false;
    
    start() {
        this.language();
        // 统一管理模式：注册并立即应用当前语言；后续语言变更时由管理器回调
        LocalizationMgr.instance.registerLocalizer(this.node.uuid, (lang: string) => {
            if (this.isImage) {
                this.applyLanguageSprite(lang);
            } else {
                this.applyLanguageLabel(lang);
            }
        });
    }

    public language() {
        if (!this.isImage) {
            this.text = this.node.getComponent(Label);
        } else {
            this.sprite = this.node.getComponent(Sprite);
            if (!this.imageName || this.imageName.trim().length === 0) {
                this.imageName = this.node.name;
            }
        }
    }

    onDestroy() {
        this._destroyed = true;
        // 反注册，避免悬挂引用
        try { LocalizationMgr.instance.unregisterLocalizer(this.node.uuid); } catch {}
    }

    /** 应用指定语言的图片资源（含回退链）
     * 可自定义：回退策略顺序（严格码 -> 基础码 -> 英文），如需增加更多兜底，可在 buildCandidateUrls 中扩展
     */
    private async applyLanguageSprite(lang: string): Promise<void> {
        if (!this.isImage) return; // 当前项目全部为图片，保留兼容判断
        if (!this.sprite) {
            this.sprite = this.node.getComponent(Sprite);
            if (!this.sprite) return;
        }
        const seq = ++this._applySeq;

        const prefix = this.imageName && this.imageName.trim().length > 0 ? this.imageName.trim() : this.node.name;
        const urls = this.buildCandidateUrls(prefix, lang);

        let applied = false;
        for (let i = 0; i < urls.length; i++) {
            const url = urls[i];
            const sf: SpriteFrame | null = await app.loadResMgr.tryLoadSpriteFrame(url);
            if (!sf) continue;
            if (this._destroyed || seq !== this._applySeq) return; // 过期任务丢弃
            this.sprite.spriteFrame = sf;
            applied = true;
            break;
        }
        if (!applied) {
            // 最终兜底：不报错以免刷屏，仅在开发期打印一次可选日志
            // console.warn(`[Localizer] sprite not found for prefix=${prefix}, lang=${lang}`);
        }
    }

    /** 应用指定语言的文本内容（基于字典） */
    private applyLanguageLabel(lang: string): void {
        if (this.isImage) return;
        if (!this.text) {
            this.text = this.node.getComponent(Label);
            if (!this.text) return;
        }
        const key = (this.textKey && this.textKey.trim().length > 0) ? this.textKey.trim() : this.node.name;
        try {
            const content = LocalizationMgr.instance.t(key);
            if (this._destroyed) return;
            this.text.string = content;
        } catch {}
    }

    /** 构造资源候选路径（按严格->宽松->英文），老结构 */
    private buildCandidateUrls(prefix: string, lang: string): string[] {
        const list: string[] = [];
        const push = (suffix: string) => list.push(`i18n/texture/${prefix}_${suffix}/spriteFrame`);
        push(lang);
        // 语言基础码回退（如 zh-CN -> zh）
        if (lang.includes('-')) {
            const base = lang.split('-')[0];
            if (base && base !== lang) push(base);
        }
        // 英文兜底
        if (lang !== 'en') push('en');
        return list;
    }
}

