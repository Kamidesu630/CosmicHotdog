'use strict';
/** 原创普通感染者。仅依赖 sharp，所有形状在局部关节坐标中绘制。 */
const sharp = require('sharp');
const fs = require('node:fs');
const path = require('node:path');
/** 原始透明帧和动作检查图的输出路径。 */
const dir = path.resolve(__dirname, '../temp/cityZombieFrames');
const preview = path.resolve(__dirname, '../temp/cityZombiePreview.png');
fs.mkdirSync(dir, { recursive: true });
/** 主轮廓、弧度换算与摆动函数。 */
const ink = '#151318', degree = 180 / Math.PI, { sin, cos, atan2, hypot } = Math;
/** 绘制路径、色块、轮廓以及局部坐标组。 */
function p(d, fill = 'none', stroke = ink, width = 1.7) {
    return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
}
function shade(d, color) { return p(d, color, 'none'); }
function oval(x, y, rx, ry, fill, stroke = 'none', width = 1) {
    return `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
}
function g(x, y, angle, content, scale = 1) {
    return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">${content}</g>`;
}
/** 顶部冷光和右侧暖光，暗部保留反射色。 */
function ramp(id, light, mid, dark) {
    return `<linearGradient id="${id}" x1="65%" y1="0" x2="38%" y2="100%"><stop stop-color="${light}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`;
}
/** 各材质的光面、中间色和投影色。 */
const defs = '<defs>' + ramp('rot', '#bad0b9', '#829882', '#40504e') +
    ramp('cloth', '#bb5147', '#873130', '#401e2c') + ramp('jean', '#586071', '#363847', '#25242d') +
    ramp('hide', '#8d6853', '#4e3830', '#302429') +
    '<radialGradient id="glow"><stop stop-color="#fffd82"/><stop offset=".45" stop-color="#ffb700" stop-opacity=".7"/><stop offset="1" stop-color="#ff9000" stop-opacity="0"/></radialGradient></defs>';
/** 眼眶、荧光及角膜亮点。 */
function eye(x, y, scale) {
    return g(x, y, -9,
        oval(0, 1, 7.1, 7.3, '#475345') + oval(0, 0, 6.7, 6.4, '#1b191a', '#2d2823', 1.1) +
        oval(1, 0, 7.6, 7.6, 'url(#glow)') + oval(1, 0, 3.4, 3.5, '#ffdb27') +
        oval(1.6, -0.6, 2.35, 2.45, '#ffffac') + oval(2.1, -1.15, 1.2, 1.2, '#fff'), scale);
}

/** 咬合随扑击开合，牙列和下颌独立运动。 */
function head(open) {
    /** 张口时下颌的垂直位移。 */
    const jaw = open * 6;
    return p('M-21 2Q-27 -4 -22 -14L-20 -13Q-15 -24 -4 -23L0 -21 3 -23Q19 -22 22 -9L21 -6Q25 1 21 6L23 11 20 14 20 18Q17 24 9 22L-3 20 -9 16 -14 14 -18 9Z','url(#rot)', ink, 2.4) +
        shade('M-21 -13Q-21 1 -12 3L-8 0 -4 9 4 15 17 19Q16 24 7 21L-6 18 -16 12Z','#455650') +
        shade('M-18 -12Q-10 -22 0 -19L3 -20Q14 -19 18 -13L8 -16 4 -14 -3 -17 -9 -14Z','#cad3bc') +
        p('M-16 -16L-20 -21 -12 -18 -13 -22 -7 -19 -5 -24 -1 -19 -4 -15 -10 -17Z','#3e4540',ink,1.45) +
        p('M-17 1Q-25 -4 -24 5Q-23 13 -16 11L-13 7','url(#rot)', ink,1.8) +
        p('M-20 7Q-23 0 -17 4L-18 6','#583c38','#2d3433',1) +
        shade('M-13 -10L-8 -13 -7 -9 -4 -8 -9 -6 -10 -2 -14 -4Z','#593634') +
        p('M-13 -7L-10 -9 -9 -7 -6 -10M-10 -6L-10 -4','none','#bf6452',1.15) +
        p('M5 -18L8 -15 6 -12 12 -10M-2 -13L2 -11 0 -9','none','#586557',1.05) +
        oval(-14,-1,1.2,1.4,'#34473c') + oval(-11,2,0.8,0.8,'#34473c') +
        eye(17.2,-1,0.78) + eye(0,1,1.05) +
        p('M-7 -8Q-2 -7 8 -3L6 -1Q0 -5 -7 -6M13 -5L21 -10 22 -8 14 -3','#65715e',ink,1.5) +
        p('M11 2L16 8 10 9 8 7','#66745e','#2b3430',1.2) +
        shade('M10 8L11.5 5 12 8 M13 8L13 6 15 8',ink) +
        p('M-8 8L-5 11 -3 10 0 14 -4 15 -9 12Z','#772d28','#522525',1.05) +
        shade(`M-3 11Q6 6 20 10L19 ${17+jaw} 11 ${20+jaw} 0 ${17+jaw}Z`,'#2d151b') +
        g(0,jaw,0, p('M-2 15L5 17 14 17 20 14 20 19Q16 25 5 22L-1 19Z','url(#rot)',ink,1.65) +
            shade('M0 15Q7 11 15 16L10 18 1 16','#a44542') +
            p('M3 17L3 14 6 15 7 17 9 17 10 14 13 14 14 17 16 16 17 13 19 13 19 17 12 19Z','#dfcf9d', ink,1.05)) +
        p('M0 11Q8 8 21 10L20 14 17 14 16 11 14 15 11 15 10 11 9 14 5 14 5 11 4 15 2 14Z','#f3e4be',ink,1.05) +
        shade('M-4 11L1 13 2 20 0 18 -1 15 -3 15Z','#842f2a') +
        p('M-6 17L-3 21 2 22','none','#a43d32',1.3);
}

/** 两点间拉伸局部骨段，横向厚度固定。 */
function bone(a,b,content) {
    /** 骨段的实际方向。 */
    const dx = b.x-a.x, dy = b.y-a.y;
    return g(a.x,a.y,atan2(dy,dx)*degree,`<g transform="scale(${hypot(dx,dy)/20} 1)">${content}</g>`);
}
/** 两节等长肢体的关节解，腿向前屈、手肘向下垂。 */
function joint(a,b,len,side) {
    /** 两端连线及其法线上的偏移量。 */
    const dx = b.x-a.x, dy = b.y-a.y;
    const k = side*Math.sqrt(Math.max(0,len*len/(dx*dx+dy*dy)-0.25));
    return { x:(a.x+b.x)/2-dy*k, y:(a.y+b.y)/2+dx*k };
}
/** 靴底接地，摆动腿抬靴尖。 */
function leg(hip, foot, roll, far) {
    /** 膝盖弯折位置和远腿暗色。 */
    const knee = joint(hip,foot,18.6,-1);
    const pants = far ? '#2b2932' : 'url(#jean)';
    return bone(hip,knee,p('M-2 -8L14 -7 21 -5Q25 0 21 5L-3 8Z',pants,ink,2.1) +
        shade('M5 3L17 0 13 4 20 4 18 6 2 7Z','#23232a')) +
        bone(knee,foot,p('M0 -5L10 -5 19 -4 19 5 2 6Q-4 2 -2 -3Z',pants,ink,2) +
            p('M-1 -4L4 -5 5 1 0 3Z','#675248',ink,1.15) +
            shade('M8 -6L12 -4 10 0 11 5 7 6 9 2 7 1Z','#98634c')) +
        g(foot.x,foot.y,roll,p('M-5 -7L5 -8 6 -2Q14 -3 14 4L12 6 -5 6 -6 3Z',far?'#3b2b28':'url(#hide)',ink,2) +
            p('M-4 3L13 3M-4 -4L5 -5M1 -2L5 -3','none',ink,1.5) +
            shade('M7 -1Q11 -2 12 1L9 0 6 1Z','#b89977'));
}
/** 破袖中伸出腐败手臂，指节随手腕转向。 */
function arm(shoulder,wrist,angle,far) {
    /** 肘部弯折位置和远臂暗色。 */
    const elbow = joint(shoulder,wrist,21,1);
    const skin = far ? '#59675b':'url(#rot)';
    return bone(shoulder,elbow,p('M-4 -6Q-1 -10 7 -8L17 -7 15 -4 21 -3 18 0 22 3 18 4 18 7 12 5 3 8Q-7 8 -4 -6Z',far?'#532328':'url(#cloth)',ink,2) +
        shade('M-3 -5Q3 -10 11 -6L6 -5 11 -3 3 -4 -2 -1Z',far?'#743531':'#db6d54') +
        p('M2 4L8 2 6 6M12 3L15 1','none','#451b24',1.2)) +
        bone(elbow,wrist,p('M-1 -5Q4 -8 11 -5L20 -4 20 4 7 6Q-6 6 -3 -2Z',skin,ink,1.9) +
            shade('M1 2L9 2 17 -1 18 3 5 5Z','#3a4a43') +
            p('M6 -6L9 -3 8 0 12 -2','none','#8e423b',1.55)) +
        g(wrist.x,wrist.y,angle,p('M-2 -4L5 -7 12 -5 15 -1 14 1 10 -2 8 -1 12 2 12 6 10 7 8 4 5 3 6 7 4 9 2 6 -2 4',skin,ink,1.7) +
            p('M4 -2L8 -1M3 1L5 3','none','#435046',1.25));
}

/** 破旧红衬衣、残缺衣领、塌肩和腰带。 */
function torso() {
    return p('M-14 -3L-11 -25Q-5 -39 9 -34L18 -25 17 -12 14 -8 17 -2 10 -4 5 3 -1 0 -7 4 -8 -2Z','url(#cloth)',ink,2.4) +
        shade('M-10 -25L-2 -15 -8 -16 -1 -10 -12 -7 -11 -14Z','#54202a') +
        shade('M-7 -30Q-2 -35 6 -31L2 -27 -4 -28Z','#d36550') +
        p('M4 -34L12 -28 15 -33 19 -27 15 -21 10 -25 3 -25Z','#732b2a',ink,1.6) +
        p('M11 -24L9 -16 10 -7M-5 -13L1 -10 7 -14M-8 -7L0 -8','none','#481d22',1.4) +
        p('M-5 -17L3 -18 4 -13 -1 -11 -5 -13Z','#76312d','#401c22',1.15) +
        oval(12,-17,1,1,'#c19768') + oval(12,-12,1,1,'#c19768') +
        p('M-12 -4L13 -6 14 -2 -12 1Z','#422f29',ink,1.5) +
        p('M4 -5L11 -6 11 -2 5 -1Z','#c5aa70',ink,1.25);
}

/** 行走采用交替支撑，攻击在 8、9 帧双峰接触后收回。 */
function render(action,frame) {
    /** 动作类型、步态相位、左右摆幅及扑击进度。 */
    const walk=action==='move', attack=action==='attack';
    const t=frame*Math.PI/8, sway=walk ? sin(t) : 0;
    const lunge=attack ? [0,-.08,-.19,-.28,-.31,-.24,.01,.54,1,1,.83,.57,.32,.16,.06,0][frame] : 0;
    /** 骨盆、前倾角度与肩部锚点。 */
    const hip={x:80+lunge*6,y:84+(walk?2.1*cos(2*t):0)+lunge*2};
    const lean=13+16*lunge+2*sway;
    const shoulder={x:hip.x+28*sin(lean/degree),y:hip.y-28*cos(lean/degree)};
    /** 脚跟在支撑时保持同一地面高度，落地时完全展平。 */
    function step(side) {
        /** 前摆时抬脚的高度比例和靴跟位置。 */
        const lift=walk?Math.max(0,-side*sin(t)):0;
        const foot={x:80+side*(walk?15*cos(t):12),y:116-lift*10};
        return leg({x:hip.x+side*4,y:hip.y},foot, lift*(8+14*side*cos(t)),side>0);
    }
    /** 双臂反向摆动，肩膀和手腕随扑击前移。 */
    const reach=walk ? 4*cos(t) : 0;
    const back={x:shoulder.x+8,y:shoulder.y+1};
    const front={x:shoulder.x-7,y:shoulder.y+3};
    const rearHand={x:back.x+29+8*lunge-reach,y:back.y+20-22*lunge+2*sway};
    const hand={x:front.x+25+16*lunge+reach,y:front.y+28-21*lunge-4*sway};
    /** 脸部中心随肩膀前倾下降。 */
    const faceX=shoulder.x+11+9*lunge+1.3*sway;
    const faceY=shoulder.y-21+9*lunge+(walk?1.1*sin(2*t):0);
    /** 独立接地软影，外缘不改变脚底站位。 */
    const shadow='<g opacity=".17">'+oval(85,122,29,5.5,'#0c090d')+'</g><g opacity=".27">'+oval(85,122,24,3.5,'#0c090d')+'</g>';
    /** 依深度合成，攻击时近手臂遮住下颌。 */
    const body=shadow+arm(back,rearHand,25-24*lunge,true)+step(1)+step(-1)+
        g(hip.x,hip.y,lean,torso()) +
        p(`M${shoulder.x-2} ${shoulder.y-4}l4 -12 18 5 -10 13Z`,'#546252',ink,2) +
        g(faceX,faceY,7+7*lunge+2*sway,head(attack?Math.max(0,sin(Math.PI*frame/13)):0.16))+
        arm(front,hand,43-48*lunge-5*sway,false);
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="576" viewBox="0 0 180 144" stroke-linejoin="round" stroke-linecap="round">${defs}${body}</svg>`);
}
/** 四倍抗锯齿渲染并输出接入用原始帧和独立检查图。 */
async function main() {
    /** 每隔一帧采样的检查图图层。 */
    const sheet=[];
    for (const action of ['idle','move','attack']) {
        /** 各动画序列帧数。 */
        const count=action==='idle'?1:16;
        for (let frame=0;frame<count;frame++) {
            /** 缩小后的透明动画单帧。 */
            const input=await sharp(render(action,frame)).resize(180,144).png().toBuffer();
            fs.writeFileSync(path.join(dir,action+'_'+String(frame).padStart(4,'0')+'.png'),input);
            if(action!=='idle' && frame%2===0) sheet.push({input,left:frame/2%4*180,top:(Math.floor(frame/8)+(action==='move'?0:2))*144});
        }
    }
    await sharp({create:{width:720,height:576,channels:4,background:'#393946'}}).composite(sheet).png().toFile(preview);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
