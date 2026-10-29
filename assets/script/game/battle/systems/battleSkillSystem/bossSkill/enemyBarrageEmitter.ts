import { Node, Vec3 } from 'cc';
import app from '../../../../../app';
import type { PrimaryBullet } from '../../../../weapon/bullet/primaryBullet';
import type { EnemySkillConfigRow } from '../../../../entity/unit/enemySkillConfig';

/** 复用现有直线弹丸池，主技能和固定等级附加弹幕共用同一发射入口。 */
export async function emitEnemyBarrage(
    casterNode: Node, center: Vec3, campId: number, damage: number,
    row: EnemySkillConfigRow, isCurrent: () => boolean, countScale = 1, angleOffset = 0,
) {
    /** 新散弹以配置中的分裂数量区分母弹和普通弹幕 */
    const splitting = row.splitCount !== undefined;
    /** 子弹表提供母弹和子弹各自的资源、碰撞半径及默认射程 */
    const bulletTable = app.dataConfig.getTable<Record<string, { key: string; hitKey: string; flyDistance: number; hitRadius: number }>>('bulletData');
    /** 普通环形弹幕和分裂子弹统一使用第二号弹丸 */
    const childRow = bulletTable['2'];
    /** 当前轮弹丸数量，局部数量修饰不改写共享配置 */
    const count = Math.max(1, Math.floor(Number(row.projectileCount) * countScale));
    /** 母弹速度 */
    const speed = Number(row.projectileSpeed);
    /** 分裂阈值统一转换为射程，沿用弹丸末段线段命中检查 */
    const distance = splitting ? (row.splitMode === 'time' ? speed * Number(row.splitTime) : Number(row.splitDistance))
        : row.projectileRange === undefined ? childRow.flyDistance : Number(row.projectileRange);
    /** 有限扇形围绕瞄准方向发射，旧环形配置继续使用三百六十度。 */
    const spread = row.projectileAngle === undefined ? 360 : Number(row.projectileAngle);
    if (!Number.isFinite(spread) || spread < 0 || spread > 360) throw new Error('[EnemyBarrage] 弹幕扇形角度非法');
    if (!Number.isSafeInteger(count) || count > 24 || !Number.isFinite(speed) || speed <= 0
        || !Number.isFinite(distance) || distance <= 0) throw new Error('[EnemyBarrage] 弹丸数量、速度或射程非法');
    if (splitting && (row.splitMode !== 'distance' && row.splitMode !== 'time'
        || row.splitCount !== 3 || !Number.isFinite(row.splitAngle) || Number(row.splitAngle) < 0 || Number(row.splitAngle) > 360
        || !Number.isFinite(row.childSpeedMultiplier) || Number(row.childSpeedMultiplier) <= 0
        || !Number.isFinite(row.childRange) || Number(row.childRange) <= 0)) {
        throw new Error('[EnemyBarrage] 散弹分裂参数非法');
    }
    /** 本轮固定中心，避免调用方跨帧复用向量 */
    const origin = center.clone();
    /** 发射单颗弹丸，所有跨帧结果均核对原战斗与出生版本 */
    const emit = async (position: Vec3, angle: number, flySpeed: number, flyDistance: number, parent: boolean) => {
        if (!isCurrent()) return;
        /** 散弹母弹使用第三号弹丸，其余发射使用第二号弹丸 */
        const bulletRow = parent || row.bulletId === 3 ? bulletTable['3'] : childRow;
        /** 对象池提供的实际弹丸节点 */
        const node = await app.objectPoolManager.spawnAndInit(bulletRow.key, null, app.combatData.worldRoot.bulletRoot, position);
        if (!isCurrent()) {
            app.objectPoolManager.recycle(bulletRow.key, node);
            return;
        }
        /** 直线弹丸脚本，初始化时已清除上次分裂回调 */
        const bullet = app.objectPoolManager.getCachedScript<PrimaryBullet>(node);
        bullet.poolKey = bulletRow.key;
        bullet.hitEffectKey = bulletRow.hitKey;
        bullet.attack = damage;
        bullet.critRate = 0;
        bullet.critDamage = 0;
        bullet.flySpeed = flySpeed;
        bullet.flyDistance = flyDistance;
        bullet.hitRadius = bulletRow.hitRadius;
        bullet.skillHitRadius = 0;
        bullet.damageRange = 0;
        bullet.casterNode = casterNode;
        if (parent) {
            bullet.onFlightEnd = (splitPosition, direction) => {
                if (!isCurrent()) return;
                /** 分裂位置快照，不能引用即将回收的母弹向量 */
                const splitCenter = splitPosition.clone();
                /** 母弹实际前进方向 */
                const baseAngle = Math.atan2(direction.y, direction.x);
                /** 子弹扇形总夹角 */
                const spread = Number(row.splitAngle) * Math.PI / 180;
                for (let index = 0; index < 3; index++) {
                    emit(splitCenter, baseAngle + (index - 1) * spread / 2, flySpeed * Number(row.childSpeedMultiplier), Number(row.childRange), false)
                        .catch(error => console.error('[EnemyBarrage] 分裂子弹生成失败', error));
                }
            };
        }
        node.angle = angle * 180 / Math.PI;
        node.active = true;
        bullet.initBullet(new Vec3(Math.cos(angle), Math.sin(angle), 0), campId);
    };
    for (let index = 0; index < count; index++) {
        if (!isCurrent()) return;
        /** 环形均分整圆，扇形则包含左右边界并围绕目标居中。 */
        const angle = spread === 360 ? index * Math.PI * 2 / count
            : count === 1 ? 0 : (index / (count - 1) - 0.5) * spread * Math.PI / 180;
        await emit(origin, angleOffset + angle, speed, distance, splitting);
    }
}
