import app from '../../../app';

/** 敌方技能索引，激活方式与伤害类型分别配置。 */
export interface EnemySkillIndexRow {
    /** 技能逻辑类型 */
    skillType: string;
    /** 参数分表名称 */
    table: string;
    /** 主动施法或初始化生效的被动 */
    activationType: 'ACTIVE' | 'PASSIVE';
}

/** 所有敌方技能参数行的公共字段。 */
export interface EnemySkillConfigRow {
    /** 技能编号 */
    skillId: number;
    /** 技能等级 */
    level: number;
    /** 技能名称 */
    name: string;
    /** 各技能独有参数 */
    [key: string]: unknown;
}

/** 已解析的配置，所有单位共享，只在初始化时读取。 */
const configCache = new Map<string, { index: EnemySkillIndexRow; row: EnemySkillConfigRow }>();

/** 节点超过实现上限时只取配置中已实现的最高等级。 */
export function clampEnemySkillLevel(skillId: number, level: number) {
    /** 技能索引与等级分表 */
    const index = app.dataConfig.getTable<Record<string, EnemySkillIndexRow>>('enemySkillData')[skillId];
    /** 该技能配置中实现的最高等级 */
    const maximum = Math.max(...Object.values(app.dataConfig.getTable<Record<string, EnemySkillConfigRow>>(index.table))
        .filter(row => row.skillId === skillId).map(row => row.level));
    if (!Number.isSafeInteger(maximum) || maximum < 1) throw new Error('[EnemySkillConfig] 技能没有已实现等级: ' + skillId);
    return Math.min(level, maximum);
}

/** 统一按技能编号和等级读取分表，不挂载组件或增加更新任务。 */
export function getEnemySkillConfig(skillId: number, level = 1) {
    if (!Number.isSafeInteger(skillId) || skillId <= 0 || !Number.isSafeInteger(level) || level <= 0) {
        throw new Error(`[EnemySkillConfig] 技能编号和等级必须为正整数: skillId=${skillId}, level=${level}`);
    }
    /** 编号与等级共同组成缓存键 */
    const key = `${skillId}_${level}`;
    /** 已解析的技能配置 */
    const cached = configCache.get(key);
    if (cached !== undefined) return cached;
    /** 技能索引行 */
    const index = app.dataConfig.getTable<Record<string, EnemySkillIndexRow>>('enemySkillData')[skillId];
    if (index === undefined || typeof index.skillType !== 'string' || index.skillType.length === 0
        || typeof index.table !== 'string' || index.table.length === 0
        || !['ACTIVE', 'PASSIVE'].includes(index.activationType)) {
        throw new Error(`[EnemySkillConfig] 技能索引配置非法: skillId=${skillId}`);
    }
    /** 当前技能参数分表 */
    const table = app.dataConfig.getTable<Record<string, EnemySkillConfigRow>>(index.table);
    /** 当前等级唯一匹配行 */
    let row: EnemySkillConfigRow = null;
    for (const candidate of Object.values(table)) {
        if (!Number.isSafeInteger(candidate.skillId) || candidate.skillId <= 0
            || !Number.isSafeInteger(candidate.level) || candidate.level <= 0) {
            throw new Error(`[EnemySkillConfig] 技能编号和等级必须为正整数: table=${index.table}`);
        }
        if (candidate.skillId === skillId && candidate.level === level) {
            if (row !== null) throw new Error(`[EnemySkillConfig] 技能等级配置重复: table=${index.table}, skillId=${skillId}, level=${level}`);
            row = candidate;
        }
    }
    if (row === null) throw new Error(`[EnemySkillConfig] 缺少技能等级配置: table=${index.table}, skillId=${skillId}, level=${level}`);
    /** 本次解析完成的共享配置 */
    const config = { index, row };
    configCache.set(key, config);
    return config;
}
