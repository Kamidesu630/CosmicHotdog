/** 抖音原生排行榜标题 */
const DOUYIN_RANK_TITLE = '关卡排行榜';
/** 抖音原生排行榜数值后缀 */
const DOUYIN_RANK_SUFFIX = '关';

/** 抖音原生排行榜管理器 */
export class DouyinRankMgr {
    /** 打开抖音原生关卡总榜 */
    public openTotalRank() {
        tt.getImRankList({
            rankType: 'all',
            rankTitle: DOUYIN_RANK_TITLE,
            dataType: 0,
            relationType: 'default',
            suffix: DOUYIN_RANK_SUFFIX,
        });
    }

    /** 上报玩家最高通关关卡到抖音原生总榜 */
    public reportTotalRank(level: number) {
        tt.setImRankData({
            rankType: 'all',
            rankTitle: DOUYIN_RANK_TITLE,
            dataType: 0,
            value: String(level),
            priority: level,
            extra: '',
            suffix: DOUYIN_RANK_SUFFIX,
        });
    }
}
