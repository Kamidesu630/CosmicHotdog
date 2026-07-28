import { DataConfig } from './dataConfig';

/**商店升级主表单条配置*/
export interface ShopUpgradeMetaConfig {
    /**商店项编号*/
    configId: number;
    /**属性名称*/
    name: string;
    /**属性键*/
    entryKey: string;
    /**是否默认开放*/
    isDefault: boolean;
    /**效果编号列表，单效果配置可直接填写单个编号*/
    effectId: number | number[];
    /**图标所在bundle*/
    bundle: string;
    /**图标资源路径*/
    icon: string;
    /**描述模板*/
    desc: string;
    /**升级分表名*/
    upgradeTable: string;
}

/**商店升级分表单条配置*/
export interface ShopUpgradeLevelConfig {
    /**升级消耗金币*/
    cost: number;
    /**当前等级最终值*/
    value: number;
}

/**商店升级完整配置*/
export interface ShopUpgradeConfig extends ShopUpgradeMetaConfig {
    /**升级等级配置列表*/
    levelConfigList: ShopUpgradeLevelConfig[];
}

/**构建商店升级完整配置列表*/
export function buildShopUpgradeConfigList(dataConfig: DataConfig) {
    /**商店升级主表*/
    const shopUpgradeTable = dataConfig.getTable<Record<string, Omit<ShopUpgradeMetaConfig, 'configId'>>>('shopUpgradeData');
    /**主表配置键列表*/
    const configKeyList = Object.keys(shopUpgradeTable);
    configKeyList.sort((leftKey, rightKey) => Number(leftKey) - Number(rightKey));

    /**排序后的完整配置列表*/
    const configList: ShopUpgradeConfig[] = [];
    for (let i = 0; i < configKeyList.length; i++) {
        /**当前主表配置键*/
        const configKey = configKeyList[i];
        /**当前主表编号*/
        const configId = Number(configKey);
        if (!Number.isFinite(configId)) {
            throw new Error(`[ShopUpgradeConfig] 商店升级主表编号非法: configKey=${configKey}`);
        }

        /**当前主表配置*/
        const metaConfig = shopUpgradeTable[configKey];
        /**当前配置升级分表*/
        const levelConfigList = buildShopUpgradeLevelConfigList(dataConfig, metaConfig.upgradeTable);
        configList.push({
            configId: configId | 0,
            name: metaConfig.name,
            entryKey: metaConfig.entryKey,
            isDefault: metaConfig.isDefault,
            effectId: metaConfig.effectId,
            bundle: metaConfig.bundle,
            icon: metaConfig.icon,
            desc: metaConfig.desc,
            upgradeTable: metaConfig.upgradeTable,
            levelConfigList: levelConfigList,
        });
    }
    return configList;
}

/**读取单个商店项升级分表*/
function buildShopUpgradeLevelConfigList(dataConfig: DataConfig, tableName: string) {
    /**升级分表*/
    const levelTable = dataConfig.getTable<Record<string, ShopUpgradeLevelConfig>>(tableName);
    /**分表配置键列表*/
    const levelKeyList = Object.keys(levelTable);
    levelKeyList.sort((leftKey, rightKey) => Number(leftKey) - Number(rightKey));

    /**排序后的升级配置列表*/
    const levelConfigList: ShopUpgradeLevelConfig[] = [];
    for (let i = 0; i < levelKeyList.length; i++) {
        /**当前分表配置键*/
        const levelKey = levelKeyList[i];
        /**当前升级配置*/
        const levelConfig = levelTable[levelKey];
        levelConfigList.push(levelConfig);
    }

    if (levelConfigList.length <= 0) {
        throw new Error(`[ShopUpgradeConfig] 升级分表为空: table=${tableName}`);
    }
    return levelConfigList;
}

/**读取指定等级对应的升级配置*/
export function getShopUpgradeLevelConfigByLevel(config: ShopUpgradeConfig, level: number) {
    /**安全等级*/
    const safeLevel = level | 0;
    if (safeLevel <= 0) {
        throw new Error(`[ShopUpgradeConfig] 升级等级非法: entryKey=${config.entryKey}, level=${level}`);
    }
    if (safeLevel > config.levelConfigList.length) {
        throw new Error(`[ShopUpgradeConfig] 升级等级超出配置上限: entryKey=${config.entryKey}, level=${safeLevel}, maxLevel=${config.levelConfigList.length}`);
    }
    return config.levelConfigList[safeLevel - 1];
}

/**读取商店界面当前应展示的升级配置*/
export function getShopUpgradeDisplayLevelConfig(config: ShopUpgradeConfig, currentLevel: number) {
    /**安全当前等级*/
    const safeCurrentLevel = currentLevel | 0;
    if (safeCurrentLevel < 0) {
        throw new Error(`[ShopUpgradeConfig] 当前等级非法: entryKey=${config.entryKey}, level=${currentLevel}`);
    }
    if (safeCurrentLevel >= config.levelConfigList.length) {
        return config.levelConfigList[config.levelConfigList.length - 1];
    }
    return config.levelConfigList[safeCurrentLevel];
}
