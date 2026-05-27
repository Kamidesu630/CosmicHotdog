import { sys, JsonAsset, resources, Label, Node } from 'cc';
import app from '../../../app';

/**
 * 多语言管理器（全局单例）
 * 
 * 用法概览：
 * 1) 启动期初始化（建议在 AppBoot 或 app.ts 的初始化流程里调用）：
 *    await LocalizationMgr.instance.initLanguage('en') // 可不传参数，默认 'en' 兜底
 *    - 自动检测设备/浏览器语言；若不匹配受支持列表，则回退到 defaultLang
 *    - 每次启动都会重新检测语言（未使用本地存储持久化）
 *    - 自动扫描 resources/i18n 下的语言文件名作为受支持语言列表
 * 
 * 2) 文本词典资源：
 *    - 放置于：resources/i18n/<lang>.json（老结构，统一使用此结构）
 *    - 读取：LocalizationMgr.instance.t('KEY', { name: 'Tom' }) // 支持 {name} 占位符替换
 * 
 * 3) 组件联动：
 *    - 与 `Localizer` 组件配合使用，`Localizer` 会在注册时和语言变更时自动刷新文案或图片
 *    - 也可使用 onLanguageChangedImmediate(listener) 粘性订阅立即获取一次并持续监听
 *    - 简化：可编程 API：setLabelText(labelOrNode, key, fallback, params?)
 * 
 * 4) 手动切换（设置页/调试）：
 *    await LocalizationMgr.instance.setLanguage('zh-CN')
 * 
 * 资源回退策略：
 * - 文本词典：当前语言加载失败时尝试回退到英文（i18n/en.json）
 * - 图片资源：由 `Localizer` 侧按 [严格码 -> 基础码 -> 英文] 构建候选路径依次尝试
 * - 若 resources/i18n 不存在或为空：自动禁用多语言，不加载也不输出警告
 */
export class LocalizationMgr {
	private static _instance: LocalizationMgr | null = null;
	// 可自定义：本地存储键名（如需隔离多个项目，可调整命名以避免冲突）
	private static readonly STORAGE_KEY = 'Localization.Language';
	// 可自定义：语言变更事件名（若有全局事件命名规范，可统一到项目规范）
	public static readonly EVENT_LANGUAGE_CHANGED = 'LocalizationMgr:LanguageChanged';

	/**
	 * 统一管理：已注册的本地化组件（以 uuid 作为键，值为在指定语言下应用的方法）。
	 * 使用函数引用可避免直接依赖组件类型，降低循环依赖风险。
	 */
	private _localizers: Map<string, (lang: string) => void> = new Map();

	private _language: string = 'en';
	private _dict: { [key: string]: string } = Object.create(null);
    // 自动发现：启动时扫描 resources/i18n 的语言文件名；为空时禁用多语言
    private _supportedLanguages: string[] = [];
    private _i18nEnabled: boolean = false;

	/** 获取（并在需要时创建）全局单例（纯类实现，不挂载到场景节点）。 */
	public static get instance(): LocalizationMgr {
		if (LocalizationMgr._instance) return LocalizationMgr._instance;
		LocalizationMgr._instance = new LocalizationMgr();
		return LocalizationMgr._instance;
	}

	public get language(): string {
		return this._language;
	}

	public get supportedLanguages(): string[] {
		return this._supportedLanguages.slice();
	}

	/**
	 * 初始化语言（在加载流程早期调用）
	 * - 优先设备/浏览器语言检测
	 * - 不匹配则回退到 defaultLang
	 * - 不使用本地存储缓存，每次都重新检测
	 */
	public async initLanguage(defaultLang: string = 'en'): Promise<void> {
		// 自动发现：扫描 resources/i18n 下所有 JsonAsset 的文件名作为受支持语言
		try {
			const discovered = await this.discoverSupportedLanguagesFromResources();
			if (Array.isArray(discovered) && discovered.length > 0) {
				// 直接使用发现到的文件名，避免大小写/连字符变换导致找不到资源
				this._supportedLanguages = discovered;
                this._i18nEnabled = true;
			}
		} catch {}

        // 未发现任何语言文件：认为无多语言需求，静默退出
        if (!this._i18nEnabled || this._supportedLanguages.length === 0) {
            this._i18nEnabled = false;
            return;
        }

		// 每次都重新检测设备语言，不使用本地存储
		const detected = this.detectDeviceLanguage();
		const detectedMatched = detected ? this.matchSupported(detected, this._supportedLanguages) : null;
		const finalLang = detectedMatched || defaultLang;

		// console.log('[LocalizationMgr] 语言初始化详情（实时检测模式）:', {
		// 	supportedLanguages: this._supportedLanguages,
		// 	detected: detected,
		// 	detectedMatched: detectedMatched,
		// 	finalLang: finalLang,
		// 	defaultLang: defaultLang,
		// 	note: '已禁用本地存储缓存，每次启动都重新检测设备语言'
		// });

        await this.setLanguage(finalLang);
	}

    /**
     * 自动扫描 resources/i18n 下的 Json 文件，提取文件名作为支持语言列表（老结构）。
     * 仅收集名字，不加载到词典；保持小开销。
     */
    private async discoverSupportedLanguagesFromResources(): Promise<string[]> {
		return new Promise<string[]>((resolve) => {
			try {
                resources.loadDir('i18n', JsonAsset, (err, assets) => {
					if (err || !assets) { resolve([]); return; }
                    // 老结构：i18n/<lang>.json，取资源名作为语言代码
                    const names = assets
                        .map(a => (a && typeof a.name === 'string') ? a.name : '')
                        .filter(n => n && n.trim().length > 0);
					const seen = new Set<string>();
					const result: string[] = [];
					for (const n of names) { if (!seen.has(n)) { seen.add(n); result.push(n); } }
					resolve(result);
				});
			} catch {
				resolve([]);
			}
		});
	}

    public async setLanguage(lang: string): Promise<void> {
        if (!this._i18nEnabled) return;
		const matched = this.matchSupported(lang, this._supportedLanguages) || this._supportedLanguages[0] || 'en';

		//  console.log(`[LocalizationMgr] setLanguage 调用:`, {
		// 	requestedLang: lang,
		// 	matchedLang: matched,
		// 	currentLang: this._language,
		// 	supportedLangs: this._supportedLanguages,
		// 	hasDictionary: Object.keys(this._dict).length > 0
		// });

		if (this._language === matched && Object.keys(this._dict).length > 0) {
			// console.log(`[LocalizationMgr] 语言未变更，跳过加载: ${matched}`);
			return;
		}

		this._language = matched;
		// sys.localStorage.setItem(LocalizationMgr.STORAGE_KEY, matched); // 已禁用本地存储

		// console.log(`[LocalizationMgr] 开始加载语言资源: ${matched}`);
		await this.loadDictionaryFor(matched);

		// console.log(`[LocalizationMgr] 语言切换完成: ${matched}, 词条数量: ${Object.keys(this._dict).length}`);

		// 先广播事件（兼容旧逻辑）
		app.notification.emit(LocalizationMgr.EVENT_LANGUAGE_CHANGED, matched);
		// 再统一调度已注册的 Localizer 执行应用（晚到组件会在注册时被立即应用）
        this.applyLanguageToAll(matched);
	}

    /**
     * 编程绑定一个 Label 到指定 i18n key，并保持随语言切换自动更新。
     * 参数说明：
     * @param target	Label 或包含 Label 的 Node：要显示文本的目标。
     * 				- 传 Label：直接使用该组件
     * 				- 传 Node：内部会在该节点上查找 Label 组件
     * @param key		文本词条键：从 i18n JSON 中读取（例如 'start_tips_1'）
     * @param fallback	可选兜底文本：当未启用多语言或字典缺失此 key 时使用
     * @param params	可选占位符映射：用于替换文案中的 {name} 等变量，如 { name: 'Tom' }
     * 行为说明：
     * - 立即按当前语言应用一次
     * - 在语言切换时自动更新（内部用 node.uuid 注册，重复绑定会覆盖同节点旧绑定）
     */
    public setLabelText(target: Label | Node, key: string, fallback?: string, params?: Record<string, string | number>): void {
        const label: Label | null = (target as any)?.string !== undefined ? (target as Label) : (target as Node)?.getComponent(Label);
        const node: Node | null = (label ? label.node : (target as Node)) || null;
        if (!label || !node) return;

        const applyNow = () => {
            if (this._i18nEnabled && key && this.has(key)) {
                label.string = this.t(key, params || undefined);
            } else if (typeof fallback === 'string' && fallback.length > 0) {
                label.string = fallback;
            }
        };

        // 注册以便后续语言切换时更新（覆盖同 uuid 的旧绑定）
        this._localizers.set(node.uuid, () => applyNow());

        // 立即应用一次
        applyNow();
    }

	public has(key: string): boolean {
		return Object.prototype.hasOwnProperty.call(this._dict, key);
	}

	/** 基础取词并支持 {name} 变量替换 */
	public t(key: string, params?: Record<string, string | number>): string {
		let text = this._dict[key] ?? key;
		if (!params) return text;
		for (const k of Object.keys(params)) {
			const v = String(params[k]);
			text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), v);
		}
		return text;
	}

	private async loadDictionaryFor(lang: string): Promise<void> {
		this._dict = Object.create(null);
        // 老结构：i18n/<lang>
        const candidateJsonPaths = [
            `i18n/${lang}`
        ];

		// console.log(`[LocalizationMgr] 开始加载语言资源: ${resourcePath}`);

        let loaded = false;
        for (const p of candidateJsonPaths) {
            try {
                const asset = await app.loadResMgr.loadResources<JsonAsset>(p, JsonAsset);
                const data: unknown = asset?.json;
                if (data && typeof data === 'object') {
                    this._dict = data as { [key: string]: string };
                    loaded = true;
                    break;
                }
            } catch {}
        }

        if (!loaded && lang !== 'en') {
            // 英文回退（老结构）
            try {
                const asset2 = await app.loadResMgr.loadResources<JsonAsset>('i18n/en', JsonAsset);
                const data2: unknown = asset2?.json;
                if (data2 && typeof data2 === 'object') {
                    this._dict = data2 as { [key: string]: string };
                    loaded = true;
                }
            } catch {}
        }
	}

	private detectDeviceLanguage(): string {
		const detectionResults = {
			navigator: this.getNavigatorLanguage(),
			sysLanguage: this.getSysLanguage(),
			langCode: this.getLangCode(),
			final: ''
		};

		// 1) 优先浏览器环境检测（更可靠且标准化）
		if (detectionResults.navigator) {
			detectionResults.final = this.normalizeLangCode(detectionResults.navigator);
			// console.log('[LocalizationMgr] 语言检测结果:', detectionResults);
			return detectionResults.final;
		}

		// 2) Cocos sys.Language 枚举（明确且可信）
		if (detectionResults.sysLanguage) {
			detectionResults.final = detectionResults.sysLanguage;
			// console.log('[LocalizationMgr] 语言检测结果:', detectionResults);
			return detectionResults.final;
		}

		// 3) 最后尝试 languageCode（容错处理）
		if (detectionResults.langCode) {
			detectionResults.final = this.normalizeLangCode(detectionResults.langCode);
			// console.log('[LocalizationMgr] 语言检测结果:', detectionResults);
			return detectionResults.final;
		}

		// 4) 兜底英文
		detectionResults.final = 'en';
		// console.log('[LocalizationMgr] 语言检测结果（使用兜底）:', detectionResults);
		return 'en';
	}

	private normalizeLangCode(lang: string): string {
		const l = lang.trim().toLowerCase().replace(/_/g, '-');

		if (l.startsWith('zh')) {
			// 更精确的繁体中文判断：检查多种繁体标识符
			const traditionalIndicators = ['tw', 'hk', 'mo', 'hant', 'traditional', 'macau', 'hongkong'];
			const isTraditional = traditionalIndicators.some(indicator => l.includes(indicator));
			return isTraditional ? 'zh-TW' : 'zh-CN';
		}

		// 处理其他语言的连字符格式统一
		if (l.includes('-')) {
			const parts = l.split('-');
			return parts[0]; // 返回基础语言代码
		}

		// 限制长度，避免异常格式
		return l.length <= 3 ? l : l.slice(0, 2);
	}

	private matchSupported(target: string, supported: string[]): string | null {
		const norm = this.normalizeLangCode(target);
		// 精确匹配（归一化后）
		for (const s of supported) {
			if (this.normalizeLangCode(s) === norm) return s;
		}
		// 基础匹配（比如 en-US -> en）
		const base = norm.split('-')[0];
		for (const s of supported) {
			if (this.normalizeLangCode(s).split('-')[0] === base) return s;
		}
		return null;
	}

	// ===== 语言检测辅助方法 =====

	/**
	 * 获取浏览器语言设置（最可靠的检测源）
	 */
	private getNavigatorLanguage(): string | null {
		try {
			const nav: any = (globalThis as any)?.navigator;
			if (!nav) {
				// console.log('[LocalizationMgr] Navigator 不存在（非浏览器环境）');
				return null;
			}

			// 输出所有原始数据进行调试
			// console.log('[LocalizationMgr] Navigator 原始数据:', {
			// 	languages: nav.languages,
			// 	language: nav.language,
			// 	userLanguage: nav.userLanguage, // IE 专用
			// 	browserLanguage: nav.browserLanguage, // IE 专用
			// 	systemLanguage: nav.systemLanguage // IE 专用
			// });

			// 优先使用 languages 数组（用户首选语言列表）
			if (Array.isArray(nav.languages) && nav.languages.length > 0) {
				// console.log('[LocalizationMgr] 使用 navigator.languages[0]:', nav.languages[0]);
				const firstLang = nav.languages[0];
				if (typeof firstLang === 'string' && firstLang.trim().length > 0) {
					return firstLang.trim();
				}
			}

			// 备用：单个 language 属性
			if (typeof nav.language === 'string' && nav.language.trim().length > 0) {
				// console.log('[LocalizationMgr] 使用 navigator.language:', nav.language);
				return nav.language.trim();
			}

			// IE 浏览器兼容性检查
			if (typeof nav.userLanguage === 'string' && nav.userLanguage.trim().length > 0) {
				// console.log('[LocalizationMgr] 使用 navigator.userLanguage:', nav.userLanguage);
				return nav.userLanguage.trim();
			}

		} catch (e) {
			console.warn('[LocalizationMgr] Navigator language detection failed:', e);
		}
		return null;
	}

	/**
	 * 获取 Cocos Creator 系统语言枚举（明确映射）
	 */
	private getSysLanguage(): string | null {
		try {
			const L: any = (sys as any).Language;
			if (!L) return null;

			switch ((sys as any).language) {
				case L.JAPANESE: return 'ja';
				case L.KOREAN: return 'ko';
				case L.ARABIC: return 'ar';
				case L.CHINESE: return 'zh-CN';
				case L.CHINESE_TRADITIONAL: return 'zh-TW';
				case L.ENGLISH: return 'en';
				default: return null;
			}
		} catch (e) {
			console.warn('[LocalizationMgr] Sys language detection failed:', e);
		}
		return null;
	}

	/**
	 * 获取系统语言代码（容错处理，格式可能不标准）
	 */
	private getLangCode(): string | null {
		try {
			const code: unknown = (sys as any).languageCode;
			if (typeof code === 'string' && code.trim().length > 0) {
				return code.trim();
			}
		} catch (e) {
			console.warn('[LocalizationMgr] Language code detection failed:', e);
		}
		return null;
	}

	// ===== 统一管理：注册/反注册/立即应用/批量应用 =====

	/**
	 * 注册一个本地化应用回调，并立刻用当前语言执行一次（避免“晚到组件”丢广播）。
	 * @param uuid 组件节点 uuid
	 * @param apply 在指定语言下执行资源替换的方法（需自行处理异常）
	 */
    public registerLocalizer(uuid: string, apply: (lang: string) => void): void {
		if (!uuid || typeof apply !== 'function') return;
		this._localizers.set(uuid, apply);
        if (this._i18nEnabled) {
            try { apply(this._language); } catch { }
        }
	}

	/** 反注册，释放引用。*/
	public unregisterLocalizer(uuid: string): void {
		if (!uuid) return;
		this._localizers.delete(uuid);
	}

	/** 为所有已注册的本地化组件应用指定语言。*/
    private applyLanguageToAll(lang: string): void {
        if (!this._i18nEnabled) return;
		if (!this._localizers.size) return;
		// 直接遍历调用：语言切换频次极低，资源层有缓存；保持实现简单与低管理开销
		for (const [, fn] of this._localizers) {
			try { fn(lang); } catch { }
		}
	}

	/** 提供“粘性订阅”：立即回调一次当前语言，并继续监听事件。*/
    public onLanguageChangedImmediate(listener: (lang: string) => void, target?: any): () => void {
		if (typeof listener === 'function') {
            if (this._i18nEnabled) {
                try { listener(this._language); } catch { }
                app.notification.on(LocalizationMgr.EVENT_LANGUAGE_CHANGED, listener, target);
            }
			return () => app.notification.off(LocalizationMgr.EVENT_LANGUAGE_CHANGED, listener, target);
		}
		return () => { };
	}

	// ===== 调试与测试方法 =====

	/**
	 * 调试方法：手动设置语言（用于测试）
	 * 注意：由于已禁用本地存储，设置的语言在页面刷新后会丢失
	 */
    public async debugSetLanguage(lang: string, clearStorage: boolean = false): Promise<void> {
        if (!this._i18nEnabled) return;
		if (clearStorage) {
			// sys.localStorage.removeItem(LocalizationMgr.STORAGE_KEY); // 已禁用本地存储
			// console.log('[LocalizationMgr] 本地存储已禁用，无需清除');
		}

		// console.log(`[LocalizationMgr] 手动设置语言为: ${lang} (注意：刷新后会重新检测设备语言)`);
		await this.setLanguage(lang);
	}

	/**
	 * 调试方法：获取当前所有语言检测信息
	 */
    public getLanguageDebugInfo(): any {
		const debugInfo = {
			currentLanguage: this._language,
			supportedLanguages: this._supportedLanguages,
            enabled: this._i18nEnabled,
			storageKey: LocalizationMgr.STORAGE_KEY,
			savedInStorage: '已禁用本地存储',
			detection: {
				navigator: this.getNavigatorLanguage(),
				sysLanguage: this.getSysLanguage(),
				langCode: this.getLangCode()
			},
			dictionaryKeys: Object.keys(this._dict).length,
            note: this._i18nEnabled ? '自动扫描 i18n 启用多语言' : '未发现 i18n 资源，已禁用多语言'
		};

		// console.log('[LocalizationMgr] 语言调试信息:', debugInfo);
		return debugInfo;
	}

	/**
	 * 调试方法：强制重新检测语言
	 * 注意：由于已禁用本地存储，此方法现在等同于重新初始化
	 */
	public async forceRedetectLanguage(): Promise<string> {
		// console.log('[LocalizationMgr] === 开始强制重新检测语言 ===');

		// 本地存储已禁用，无需清除
		// console.log('[LocalizationMgr] 本地存储已禁用，直接重新检测');

		// 强制重新检测
		const detected = this.detectDeviceLanguage();
		// console.log('[LocalizationMgr] 重新检测结果:', detected);

		// 尝试匹配
		const matched = this.matchSupported(detected, this._supportedLanguages);
		// console.log('[LocalizationMgr] 匹配结果:', matched);

		const finalLang = matched || this._supportedLanguages[0] || 'en';
		// console.log('[LocalizationMgr] 最终语言:', finalLang);

		// 强制设置（不检查当前语言）
		this._language = '';  // 重置当前语言，强制更新
		await this.setLanguage(finalLang);

		// console.log('[LocalizationMgr] === 强制检测完成 ===');
		return finalLang;
	}

	/**
	 * 调试方法：获取浏览器的实时语言信息（不经过任何处理）
	 */
	public getRawBrowserLanguageInfo(): any {
		const nav: any = (globalThis as any)?.navigator;
		const raw = {
			navigator: !!nav,
			languages: nav?.languages,
			language: nav?.language,
			userLanguage: nav?.userLanguage,
			browserLanguage: nav?.browserLanguage,
			systemLanguage: nav?.systemLanguage,
			// 手动检查 navigator.languages 的第一个元素
			firstLanguage: nav?.languages?.[0],
			// 检查所有可能的语言数组
			allLanguages: nav?.languages ? [...nav.languages] : null
		};

		// console.log('[LocalizationMgr] 浏览器原始语言信息:', raw);

		// 如果是 Cocos 环境，也输出 sys 信息
		try {
			const sysInfo = {
				language: (sys as any).language,
				languageCode: (sys as any).languageCode,
				platform: sys.platform,
				os: sys.os,
				isBrowser: sys.isBrowser,
				isNative: sys.isNative
			};
			// console.log('[LocalizationMgr] Cocos sys 信息:', sysInfo);
		} catch (e) {
			// console.log('[LocalizationMgr] Cocos sys 不可用:', e);
		}

		return raw;
	}
}
