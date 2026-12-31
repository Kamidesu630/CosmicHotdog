/** 首关角色页与战场共用的支援图帧名，来自大厅美术资源包。 */
export const CITY_SUPPORT_ICONS = {
    airstrike: 'strike',
    strafe: 'trail',
    naval: 'naval',
    barrage: 'burst',
} as const;

/** 显示键独立于旧技能编号。 */
export type CitySupportKey = keyof typeof CITY_SUPPORT_ICONS;
