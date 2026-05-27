const sdkModule = require('./sdk/HgSdk.js');
const HgSdk = (sdkModule && (sdkModule.default || sdkModule.SDK)) || sdkModule;

/** 全局注入：当前平台 SDK 构造器。 */
globalThis.__HG_SDK__ = HgSdk;
/** 全局注入：当前平台标识。 */
globalThis.__HG_SDK_PLATFORM__ = 'ks';
/** 全局注入：多平台 SDK 映射（兼容桥接层兜底读取）。 */
if (!globalThis.__HG_SDKS__) {
    globalThis.__HG_SDKS__ = {};
}
globalThis.__HG_SDKS__.ks = HgSdk;
