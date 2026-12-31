import type { TalentType as Stat } from '../../model/talentData';
import type { TrainingPoint, TrainingRoute as Route } from '../../model/trainingCatalog';
import { TrainingModel, type TrainingQuote, type TrainingSource } from '../../model/trainingModel';

/** 固定展示顺序。 */
export const routes:Route[]=['fire','guard','vital','mobility'];
/** 路线标题与交付切图。 */
export const names={fire:'火力',guard:'防护',vital:'体能',mobility:'机动'};
export const icons={fire:'burst',guard:'shield',vital:'heart',mobility:'speed'};
/** 属性简称、交付图标、说明。 */
export const info:Record<Stat,[string,string,string]>={
    attack:['攻击力','burst','增加基础攻击，实际伤害还受技能倍率影响'],
    armor:['护甲','shield','提高护甲，减少受到的伤害'],
    maxHp:['生命上限','heart','提高最大生命值'],
    healthRegen:['每秒回复','heart','每秒恢复固定生命值，不超过生命上限'],
    moveSpeed:['移速','speed','提高基础移动速度，兵种修正另计'],
    critRate:['暴击率','trail','暴击几率按百分点增加'],
    critDamage:['暴击伤害','strike','暴击伤害倍率按百分点增加'],
    monsterDamageBonus:['对敌增伤','battle','对普通敌人造成的固定额外伤害'],
    bossDamageBonus:['首领增伤','damage','对首领造成的固定额外伤害'],
    monsterDamageReduction:['对敌减伤','shield','减少普通敌人造成的固定伤害'],
    bossDamageReduction:['首领减伤','shield','减少首领造成的固定伤害']
};
/** 小数按百分点显示，动态数值不写入图标。 */
export function value(stat:Stat,n:number) {
    return '+'+Number(n.toFixed(4))+(stat==='critDamage'||stat==='critRate'?'%':'');
}

export type Box={x:number;y:number;w:number;h:number};
export type Layer=Box & {type:'sprite'|'text'|'rect';id:string;color?:string;size?:number;align?:'left'|'center'|'right'};
export type Hit=Box & {id:string};

/** 仅保留本窗口内的浏览和交易状态，所有规则、报价及累计取自正式模型。 */
export class TrainingPanel {
    /** 当前模型与账号共用同一份训练记录。 */
    private model: TrainingModel;
    /** 路线、选中等级、五格窗口起点。 */
    route: Route = 'fire';
    rank = 1;
    offset = 0;
    /** 实际提交、短暂回执和未确认写入分别控制按钮。 */
    busy = false;
    receipt = false;
    frozen = false;
    failed = false;
    message = '';
    /** 只在布局或选择发生变化时重排。 */
    layers: Layer[] = [];
    hits: Hit[] = [];
    height = 1334;
    /** 固定面板色。 */
    gold='#ffdc74'; light='#f6f9ff'; muted='#b4c7db'; green='#87edbb';

    constructor(readonly source: TrainingSource) {
        this.refresh();
        this.locate();
    }

    refresh() {
        /** 不在此处提交或补买。 */
        const snapshot = this.source.read();
        this.model = new TrainingModel(this.source.catalog, snapshot.training, snapshot.gold);
    }
    get snapshot() { return this.model.read(); }
    get done() { return this.snapshot.total; }
    get full() { return this.snapshot.full; }
    get price() { return this.full ? 0 : this.snapshot.price; }
    get count() { return this.snapshot.counts[this.route]; }
    get track() { return this.source.catalog.tracks[this.route]; }
    get point() { return this.track[this.rank - 1]; }
    get quote(): TrainingQuote | null {
        if (this.busy || this.receipt || this.frozen) return null;
        return this.model.quote(this.point.id);
    }
    status(point: TrainingPoint) {
        /** 余额不足仍显示本线下一点。 */
        const result = this.model.inspect(point.id);
        return result.status === 'insufficient' ? 'ready' : result.status;
    }
    locate() {
        this.rank = Math.min(this.count + 1, this.track.length);
        this.offset = Math.max(0, Math.min(this.rank - 3, this.track.length - 5));
    }
    scroll(delta: number) {
        this.offset = Math.max(0, Math.min(this.offset + delta, this.track.length - 5));
        this.rank = Math.min(Math.max(this.rank, this.offset + 1), this.offset + 5);
        this.message = '';
    }
    totals() {
        /** 同一属性只列一次。 */
        const sums = new Map<Stat, number>();
        for (const p of this.track) sums.set(p.stat, this.snapshot.totals[p.stat]);
        return sums;
    }
    get reason() {
        if (this.full) return '全部训练已完成';
        if (this.count === this.track.length) return '本线已满，可切换其他路线';
        /** 前置和累计总数均以模型的检查结果为准。 */
        const check = this.model.inspect(this.point.id);
        if (check.status === 'owned') return '已训练 · 仅供回看';
        /** 下方最多两项锁定提示。 */
        const locks: string[] = [];
        if (check.rankGap) locks.push('需' + names[this.route] + (this.rank - 1) + '级');
        if (check.totalGap) locks.push('总训练需' + this.point.threshold + '次，还差' + check.totalGap + '次');
        return locks.join(' · ');
    }
    /** 响应真实账号的成功、旧报价、余额与失败结果。 */
    async submit(quote: TrainingQuote) {
        /** 抬手时重新核对按下时所见报价。 */
        const now = this.quote;
        if (!quote || !now || quote.nodeId !== now.nodeId || quote.expectedRev !== now.expectedRev
            || quote.quotedPrice !== now.quotedPrice) return;
        /** 保留升级前节点用于回执。 */
        const point = this.point;
        this.busy = true;
        this.message = '';
        try {
            /** 仅账号事务层执行 candidate 和持久化。 */
            const result = await this.source.buy(quote);
            this.model = new TrainingModel(this.source.catalog, result.snapshot.training, result.snapshot.gold);
            this.locate();
            this.receipt = result.status === 'success';
            this.failed = !this.receipt;
            this.message = result.status === 'success'
                ? names[this.route] + ' ' + point.rank + '级 · ' + info[point.stat][0] + ' ' + value(point.stat,point.delta)
                : { failed:'未完成，未扣费', stale:'进度已变化，请重新选择', locked:'未满足训练条件', insufficient:'余额不足' }[result.status];
        } catch (error) {
            this.freeze(error);
        } finally {
            this.busy = false;
        }
    }
    freeze(error: unknown) {
        this.frozen = true;
        this.failed = true;
        this.receipt = false;
        this.message = '请重启核对账号，勿重复购买';
        console.warn('[战术训练] 账号状态未确认', error);
    }

    image(id:string,x:number,y:number,w:number,h=w){this.layers.push({type:'sprite',id,x,y,w,h});}
    rect(color:string,x:number,y:number,w:number,h:number){this.layers.push({type:'rect',id:'',x,y,w,h,color});}
    text(id:string,x:number,y:number,size:number,color=this.light,w=710,align:'left'|'center'|'right'='center'){
        this.layers.push({type:'text',id,x,y,w,h:0,size,color,align});
    }
    hit(id:string,x:number,y:number,w:number,h:number){this.hits.push({id,x,y,w,h});}

    /** 顶栏由 LobbyPage 负责，面板只管理训练区域。 */
    draw(height: number) {
        this.height = height;
        this.layers.length = 0;
        this.hits.length = 0;
        /** 长屏在路线、明细和统计区域分摊多余高度。 */
        const h=this.height,extra=h-1334,r=this.route,p=this.point;
        /** 所选节点状态及本线汇总。 */
        const type=this.status(p),name=names[r],sums=this.totals();
        /** 明细区图标和中文名称。 */
        const icon=info[p.stat][1],stat=info[p.stat][0];
        /** 所选属性已购累计。 */
        const current=sums.get(p.stat)!;
        /** 未来点和已购点均为只读。 */
        const locked=type==='locked',owned=type==='owned';
        this.image('frame',10,170,730,h-338);
        this.image('title',208,136,334,77);
        this.text('战术训练',375,175,40,this.gold);
        this.image('back',40,147,56);
        this.hit('back',22,133,96,76);
        this.text(this.frozen?'总进度待核对':'总训练  '+this.done+' / 100',606,227,23,this.gold,212);
        this.text('首关城市新开局生效 · 继续局保留原值',52,227,22,this.muted,440,'left');
        this.rect('#091424',50,249,650,7);
        this.rect('#ffca4f',50,249,6.5*this.done,7);
        /** 四线始终可查看。 */
        routes.forEach((key,i)=>{
            /** 路线入口横坐标、选中状态及进度上限。 */
            const x=53+i*164,active=r===key,n=this.snapshot.counts[key],limit=this.source.catalog.tracks[key].length;
            this.image(active?'tile_on':'tile',x,270,150,150);
            this.image(icons[key],x+47,281,56);
            if(n<limit&&this.done<this.source.catalog.tracks[key][n].threshold)this.image('lock',x+97,300,36);
            this.text(names[key],x+75,353,29,active?this.gold:this.light);
            this.text(n===limit?'满 '+n+'/'+limit:n+' / '+limit,x+75,389,23,n===limit?this.green:active?this.gold:this.muted);
            this.hit('route'+i,x-4,266,158,156);
        });
        /** 横向路线区域顶边。 */
        const rail=433+extra*.13;
        this.text(name+'路线',57,rail+20,29,this.gold,170,'left');
        this.text(this.track.length>5?'左右滑动查看':'共 3 级',358,rail+20,23,this.muted);
        this.image('btn_dark',520,rail-9,178,58);
        this.text(this.count===this.track.length?'定位末级':'定位下一级',609,rail+20,23,this.light,154);
        this.hit('locate',509,rail-9,195,61);
        /** 三格机动路线在版心居中。 */
        const y=rail+61,left=this.track.length===3?187:54;
        this.rect('#8b9bb2',left+47,y+48,Math.min(this.track.length-1,4)*132,6);
        this.track.slice(this.offset,this.offset+5).forEach((item,i)=>{
            /** 当前可见节点的坐标与显示状态。 */
            const x=left+i*132,focus=p===item,status=this.status(item);
            this.image(focus?'tile_on':'tile',x+5,y,106);
            this.image(info[item.stat][1],x+27,y+19,62);
            if(item.stat==='healthRegen')this.text('+',x+58,y+49,32);
            if(status==='locked'){
                this.rect('#07122391',x+21,y+13,74,79);
                this.image('lock',x+57,y+49,44);
            }
            this.text((status==='owned'?'已购 ':status==='ready'?(this.frozen?'待核 ':this.snapshot.gold>=this.price?'可升 ':'下级 '):'')+item.rank+'级',x+58,y+121,23,
                status==='owned'?this.green:focus?this.gold:this.muted,125);
            this.hit('rank'+item.rank,x,y-7,118,151);
        });
        this.hit('rail',35,y-5,680,155);
        /** 视窗位置刻度。 */
        if(this.track.length>5){
            this.rect('#384759',62,y+145,626,5);
            this.rect('#ffce5c',62+626*this.offset/this.track.length,y+145,626*5/this.track.length,5);
        }
        /** 详情面板起点。 */
        const detail=rail+214+extra*.13;
        this.image('panel',43,detail,664,197+extra*.25);
        this.image(icon,76,detail+38,88);
        if(p.stat==='healthRegen')this.text('+',120,detail+82,44);
        this.text(stat,185,detail+51,32,this.light,265,'left');
        this.text(name+' '+p.rank+'级   '+(owned?'已训练':locked?'未解锁':'下一项'),668,detail+51,25,locked?this.muted:owned?this.green:this.gold,238,'right');
        /** 未到达的节点只展示增量，不虚构累计值或报价。 */
        const change=owned?'本级 '+value(p.stat,p.delta)+'   当前累计 '+value(p.stat,current)
            :locked?'本级提升  '+value(p.stat,p.delta):'训练累计   '+value(p.stat,current)+'  →  '+value(p.stat,current+p.delta);
        this.text(change,185,detail+104+extra*.09,31,this.green,475,'left');
        this.text(this.reason||info[p.stat][2],375,detail+151+extra*.19,25,locked?this.gold:this.muted,600);
        this.hit('stat:'+p.stat,55,detail+14,640,163);
        /** 本线累计区起点。 */
        const summary=detail+222+extra*.44;
        this.rect('#0716269c',48,summary-20,654,125);
        this.text('本线累计',58,summary,26,this.light,169,'left');
        this.text(this.frozen?'重启核对账号，勿重复购买':this.message||'点属性查看说明',688,summary,23,this.message?(this.failed?this.gold:this.green):this.muted,452,'right');
        /** 本线不同属性数。 */
        const cols=sums.size;
        Array.from(sums.entries()).forEach(([key,n],i)=>{
            /** 累计属性均分列宽。 */
            const width=648/cols,x=51+i*width;
            if(i)this.rect('#52667f',x,summary+34,2,63);
            this.text(info[key][0],x+width/2,summary+46,23,this.muted,width-4);
            this.text(value(key,n),x+width/2,summary+80,28,this.green,width-4);
            this.hit('stat:'+key,x,summary+15,width,92);
        });
        /** 唯一购买按钮与底栏保持距离。 */
        const action=h-333;
        /** 当前价格与余额差额。 */
        const missing=this.price-this.snapshot.gold;
        /** 优先展示交易及冻结状态。 */
        const label=this.frozen?'结果未确认 · 已暂停训练':this.busy?'训练中…':this.receipt?'训练成功':this.full?'全部训练已完成':this.count===this.track.length?'本线已满':owned?'已训练':
            locked?'未解锁':missing>0?'还差 '+missing+' 金币':'训练'+name+'   ·   '+this.price+' 金币';
        /** 仅用于本次绘制，不在点击时复用旧报价。 */
        const enabled = this.quote !== null;
        this.image(enabled?'btn_gold':'btn_gray',116,action,518,99);
        this.text(label,375,action+49,36,enabled?'#211807':this.receipt?this.green:this.light,465);
        this.hit('buy',116,action,518,99);
        /** 下一次全局共价，满级不越界。 */
        const after=this.done+1<this.source.catalog.prices.length?this.source.catalog.prices[this.done+1]:0;
        this.text(this.frozen?'当前为提交前记录，请重启后核对':this.full?'100 次训练已完成':locked||owned?'当前可训练项统一价  '+this.price+' 金币  ·  查看不扣费': '四线共用价格   ·   本次 '+this.price+(after?'   /   下次 '+after:'   /   最后一次'),375,action+134,24,this.muted,630);
    }
}
