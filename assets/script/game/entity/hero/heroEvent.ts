export enum HeroEventType {
    /**玩家跑步*/
    HERO_RUN = "HERO_RUN",

    /**玩家攻击*/
    HERO_ATTACK = "HERO_ATTACK",

    /**玩家跑步攻击*/
    HERO_RUN_ATTACK = "HERO_RUN_ATTACK",

    /**玩家待机*/
    HERO_STAND = "HERO_STAND",

    /**玩家死亡*/
    HERO_DEATH = "HERO_DEATH",

    /**玩家进入战斗状态*/
    HERO_ENTER_BATTLE = "HERO_ENTER_BATTLE",

    /**玩家退出战斗状态*/
    HERO_EXIT_BATTLE = "HERO_EXIT_BATTLE",

    /**锁定目标更新（携带目标Node）*/
    HERO_TARGET_LOCKED = "HERO_TARGET_LOCKED",

    /**锁定目标清空*/
    HERO_TARGET_CLEARED = "HERO_TARGET_CLEARED",

    /**开始射击*/
    HERO_SHOOT_START = "HERO_SHOOT_START",

    /**玩家装备更新*/
    HERO_EQUIP_UPDATE = "HERO_EQUIP_UPDATE",

    /**恢复生命值*/
    HERO_HEAL = "HERO_HEAL",

    /**切换武器*/
    HERO_WEAPON_CHANGE = "HERO_WEAPON_CHANGE",

    /**血条更新*/
    HERO_HP_UPDATE = "HERO_HP_UPDATE",

    /**命中敌人*/
    HERO_HIT_ENEMY = "HERO_HIT_ENEMY",
    /**被敌人攻击*/
    HERO_TAKES_DAMAGE = "HERO_TAKES_DAMAGE",

}