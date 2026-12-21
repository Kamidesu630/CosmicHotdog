import { deriveSeed, deriveSeedFromNumbers, SeededRandom } from './seededRandom';
import { CHUNK_SIZE } from './worldGenerationRules';

/** 城市资源包及美术、流送共用的瓦片尺寸。 */
export const CITY_MAP_BUNDLE = 'map_3';
export const CITY_TILE_SIZE = CHUNK_SIZE;
/** 路口之间间隔一张直道瓦片，给原尺寸建筑留出街坊。 */
const STREET_SPAN = CITY_TILE_SIZE * 2;
/** 可走道路半宽覆盖车道、马路牙子和人行道，到地基交界停止。 */
const WALKABLE_HALF_WIDTH = CITY_TILE_SIZE * 180 / 1024;
/** 十字路口人行道外缘的斜角沿轴线伸出的长度。 */
const JUNCTION_BEVEL = CITY_TILE_SIZE * 42 / 1024;
/** 建筑排布避开道路贴图最外侧，包括人行道和十字路口圆角。 */
const STREET_HALF_WIDTH = CITY_TILE_SIZE * 204 / 1024;
/** 建筑预制体中 img 节点的原始显示倍率。 */
const ARCHITECTURE_ART_SCALE = 1.4;
/** 建筑预制体贴图原始尺寸，摆放时保留该尺寸和节点倍率。 */
const ARCHITECTURES = [
    { prefab: 'architecture_1', width: 930, height: 947 },
    { prefab: 'architecture_2', width: 1024, height: 1024 },
    { prefab: 'architecture_3', width: 1024, height: 938 },
];
/** 房屋贴街排布时，给最外侧路面留出的地基宽度。 */
const BUILDING_SETBACK = 12;
/** 裁剪要计入跨地块的整张道路和房屋。 */
export const CITY_VISUAL_PADDING = CITY_TILE_SIZE / 2;
/** 路缘裁剪的外向法线，四条斜边从街坊切出十字路口。 */
const BLOCK_NORMALS = [
    { x: -1, y: 0, length: 1 }, { x: 1, y: 0, length: 1 },
    { x: 0, y: -1, length: 1 }, { x: 0, y: 1, length: 1 },
    { x: -1, y: -1, length: Math.SQRT2 }, { x: 1, y: -1, length: Math.SQRT2 },
    { x: -1, y: 1, length: Math.SQRT2 }, { x: 1, y: 1, length: Math.SQRT2 },
];
/** 解决投影后贴边误差，并让角色停在路缘内侧。 */
const ROAD_MARGIN = 0.001;

/** 地图算法使用的平面坐标。 */
interface CityPoint { x: number; y: number }

/** 相对地块中心放置的道路或建筑。 */
export interface CityVisual extends CityPoint {
    prefab: string;
    angle: number;
    width: number;
    height: number;
    mirrorX?: boolean;
}

/** 可查询未加载区块的确定性城市路网。 */
export class CityRoadLayout {
    /** 由种子确定路网占据奇数还是偶数瓦片。 */
    private readonly _columnParity: number;
    private readonly _rowParity: number;
    /** 复用本次碰撞命中的路缘法线。 */
    private readonly _hitNormal: CityPoint = { x: 0, y: 0 };

    constructor(private readonly _seed: number) {
        this._columnParity = deriveSeed(_seed, 'city-column') & 1;
        this._rowParity = deriveSeed(_seed, 'city-row') & 1;
    }

    /** 街道序号转世界轴线。 */
    private axisCenter(index: number, parity: number) {
        return index * STREET_SPAN + parity * CITY_TILE_SIZE;
    }

    /** 当前瓦片是否有南北直道或十字路口。 */
    public hasVerticalRoad(chunkX: number) {
        return (chunkX & 1) === this._columnParity;
    }

    /** 当前瓦片是否有东西直道或十字路口。 */
    public hasHorizontalRoad(chunkY: number) {
        return (chunkY & 1) === this._rowParity;
    }

    /** 包含该坐标的街坊由前后两条平行街道夹住，返回前一条的编号。 */
    private axisBefore(position: number, parity: number) {
        return Math.floor((position - parity * CITY_TILE_SIZE) / STREET_SPAN);
    }

    /** 查询最近的道路轴线，用于追击及读档落点。 */
    private nearestAxis(position: number, parity: number) {
        const index = this.axisBefore(position, parity);
        const before = this.axisCenter(index, parity);
        const after = this.axisCenter(index + 1, parity);
        return position - before <= after - position ? before : after;
    }

    /** 指定流送地块中心最近的十字路口。 */
    public junction(chunkX: number, chunkY: number): CityPoint {
        return {
            x: this.nearestAxis(chunkX * CITY_TILE_SIZE, this._columnParity),
            y: this.nearestAxis(chunkY * CITY_TILE_SIZE, this._rowParity),
        };
    }

    /** 道路、人行道和带斜角的十字路口可走，露出的地基禁止进入。 */
    public isWalkable(x: number, y: number, radius: number) {
        return this.travelFraction(x, y, x, y, radius) === 1;
    }

    /** 返回从起点出发连续位于道路及人行道内的移动比例。 */
    public travelFraction(x: number, y: number, endX: number, endY: number, radius: number) {
        return this.sweepRoadEdge(x, y, endX, endY, radius);
    }

    /** 沿线段裁剪各街坊的路缘，整体扫过长距离也不会跳过禁行区。 */
    private sweepRoadEdge(x: number, y: number, endX: number, endY: number, radius: number, hitNormal?: CityPoint) {
        /** 两点处于同一条车道带内时可以直接通过。 */
        const laneX = this.nearestAxis(x, this._columnParity);
        const laneY = this.nearestAxis(y, this._rowParity);
        const laneHalf = WALKABLE_HALF_WIDTH - radius;
        if (Math.max(Math.abs(x - laneX), Math.abs(endX - laneX)) <= laneHalf
            || Math.max(Math.abs(y - laneY), Math.abs(endY - laneY)) <= laneHalf) return 1;

        /** 线段包围盒、位移和最早接触比例。 */
        const minX = Math.min(x, endX);
        const maxX = Math.max(x, endX);
        const minY = Math.min(y, endY);
        const maxY = Math.max(y, endY);
        const dx = endX - x;
        const dy = endY - y;
        let fraction = 1;
        for (let row = this.axisBefore(minY, this._rowParity); row <= this.axisBefore(maxY, this._rowParity); row++) {
            const bottom = this.axisCenter(row, this._rowParity) + WALKABLE_HALF_WIDTH;
            const top = this.axisCenter(row + 1, this._rowParity) - WALKABLE_HALF_WIDTH;
            if (bottom - radius >= maxY || top + radius <= minY) continue;
            for (let col = this.axisBefore(minX, this._columnParity); col <= this.axisBefore(maxX, this._columnParity); col++) {
                const left = this.axisCenter(col, this._columnParity) + WALKABLE_HALF_WIDTH;
                const right = this.axisCenter(col + 1, this._columnParity) - WALKABLE_HALF_WIDTH;
                if (left - radius >= maxX || right + radius <= minX) continue;

                /** 同时满足所有半平面才进入街坊，斜边按单位半径扩张。 */
                let enter = -Infinity;
                let exit = fraction;
                let enteringNormal = null;
                for (const normal of BLOCK_NORMALS) {
                    const cornerX = normal.x < 0 ? left : right;
                    const cornerY = normal.y < 0 ? bottom : top;
                    const bevel = normal.length === 1 ? 0 : JUNCTION_BEVEL;
                    const allowance = radius * normal.length - bevel;
                    const distance = normal.x * (x - cornerX) + normal.y * (y - cornerY) - allowance;
                    const speed = normal.x * dx + normal.y * dy;
                    if (speed === 0) {
                        if (distance >= -Number.EPSILON) {
                            exit = -Infinity;
                            break;
                        }
                    } else if (speed < 0) {
                        const time = -distance / speed;
                        if (time > enter) {
                            enter = time;
                            enteringNormal = normal;
                        }
                    } else {
                        exit = Math.min(exit, -distance / speed);
                    }
                }
                if (Math.max(0, enter) >= exit) continue;
                fraction = Math.max(0, enter - ROAD_MARGIN / Math.max(1, Math.hypot(dx, dy)));
                if (hitNormal !== undefined && enteringNormal !== null && enter >= -ROAD_MARGIN) {
                    hitNormal.x = enteringNormal.x / enteringNormal.length;
                    hitNormal.y = enteringNormal.y / enteringNormal.length;
                }
                if (fraction === 0) return 0;
            }
        }
        return fraction;
    }

    /** 斜推路缘时沿命中的直边或斜边滑动。 */
    public constrainMovement(x: number, y: number, endX: number, endY: number, radius: number, out: CityPoint) {
        /** 尚未应用的移动量。 */
        let dx = endX - x;
        let dy = endY - y;
        const normal = this._hitNormal;
        for (let step = 0; step < 3; step++) {
            normal.x = 0;
            normal.y = 0;
            const fraction = this.sweepRoadEdge(x, y, x + dx, y + dy, radius, normal);
            x += dx * fraction;
            y += dy * fraction;
            if (fraction === 1) break;
            if (normal.x === 0 && normal.y === 0) {
                this.snapToWalkable(x, y, radius, out);
                return;
            }
            const inward = Math.min(0, dx * normal.x + dy * normal.y);
            dx = (dx - inward * normal.x) * (1 - fraction);
            dy = (dy - inward * normal.y) * (1 - fraction);
        }
        out.x = x;
        out.y = y;
    }

    /** 传送、刷怪或旧存档位于地基上时，投到最近的道路边缘。 */
    public snapToWalkable(x: number, y: number, radius: number, out: CityPoint) {
        out.x = x;
        out.y = y;
        if (this.isWalkable(x, y, radius)) return;
        const laneX = this.nearestAxis(x, this._columnParity);
        const laneY = this.nearestAxis(y, this._rowParity);
        const half = Math.max(0, WALKABLE_HALF_WIDTH - radius - ROAD_MARGIN);
        if (Math.abs(x - laneX) <= Math.abs(y - laneY)) out.x = laneX + Math.sign(x - laneX) * half;
        else out.y = laneY + Math.sign(y - laneY) * half;
    }

    /** 直追受路缘阻挡时，给出沿正交路网可达的下一个拐点。 */
    public nextWaypoint(x: number, y: number, targetX: number, targetY: number, radius: number, out: CityPoint) {
        const laneX = this.nearestAxis(x, this._columnParity);
        const laneY = this.nearestAxis(y, this._rowParity);
        const targetLaneX = this.nearestAxis(targetX, this._columnParity);
        const targetLaneY = this.nearestAxis(targetY, this._rowParity);
        const half = WALKABLE_HALF_WIDTH - radius;
        const startVertical = Math.abs(x - laneX) <= half;
        const startHorizontal = Math.abs(y - laneY) <= half;
        const goalVertical = Math.abs(targetX - targetLaneX) <= half;
        const goalHorizontal = Math.abs(targetY - targetLaneY) <= half;
        const goalOnBevel = !goalVertical && !goalHorizontal;
        if (goalOnBevel && this.travelFraction(x, y, targetLaneX, targetLaneY, radius) === 1) {
            out.x = targetLaneX;
            out.y = targetLaneY;
        } else if (!startVertical && !startHorizontal) {
            // 斜角点先回到同一个十字路口中心。
            out.x = laneX;
            out.y = laneY;
        } else if (startVertical && (goalHorizontal || goalOnBevel)) {
            out.x = laneX;
            out.y = targetLaneY;
        } else if (startHorizontal && (goalVertical || goalOnBevel)) {
            out.x = targetLaneX;
            out.y = laneY;
        } else if (startVertical) {
            out.x = laneX;
            out.y = this.nearestAxis((y + targetY) / 2, this._rowParity);
        } else {
            out.x = this.nearestAxis((x + targetX) / 2, this._columnParity);
            out.y = laneY;
        }
    }

    /** 每个地块接一整张直道或十字瓦片，街坊中央的地块负责生成沿街房屋。 */
    public visuals(chunkX: number, chunkY: number): CityVisual[] {
        /** 瓦片的道路连通方向。 */
        const vertical = this.hasVerticalRoad(chunkX);
        const horizontal = this.hasHorizontalRoad(chunkY);
        if (vertical || horizontal) {
            return [{
                prefab: vertical && horizontal ? 'road_2' : 'road_1',
                x: 0,
                y: 0,
                angle: !vertical && horizontal ? 90 : 0,
                width: CITY_TILE_SIZE,
                height: CITY_TILE_SIZE,
            }];
        }

        /** 四栋原尺寸建筑分别贴近街坊的四个角，给人行道和路口留出净空。 */
        const random = new SeededRandom(deriveSeedFromNumbers(this._seed, chunkX, chunkY));
        const edge = CITY_TILE_SIZE - STREET_HALF_WIDTH - BUILDING_SETBACK;
        const buildings: CityVisual[] = [];
        for (const row of [-1, 1]) {
            for (const col of [-1, 1]) {
                const picture = random.pick(ARCHITECTURES);
                const width = picture.width * ARCHITECTURE_ART_SCALE;
                const height = picture.height * ARCHITECTURE_ART_SCALE;
                buildings.push({
                    prefab: picture.prefab,
                    x: col * (edge - width / 2),
                    y: row * (edge - height / 2),
                    width,
                    height,
                    angle: 0,
                    mirrorX: random.next() < 0.5,
                });
            }
        }
        return buildings;
    }
}
