// The story as an MP4, made in the browser: every card is drawn straight from the numbers onto a canvas, frame by frame, at the
// player's own timing, and encoded with the browser's H.264 encoder (WebCodecs). The music is the player's band, played into an
// OfflineAudioContext and encoded as AAC where the browser can; where it can't, the video is silent. No server is involved.
// Each card here is a simpler copy of the one in play.js: the same layout, numbers and people, with the main motion only.
import {Muxer,ArrayBufferTarget} from 'mp4-muxer';
import {snd} from '@/engine/audio.js';

const W=1080,H=1920,u=W/100,FPS=30,END=2.5;
const cl=x=>x<0?0:x>1?1:x,lerp=(a,b,q)=>a+(b-a)*q;
// CSS cubic-bezier easings, solved by bisection
const bez=(a,b,c,d)=>x=>{if(x<=0)return 0;if(x>=1)return 1;let lo=0,hi=1,t=.5;for(let i=0;i<24;i++){t=(lo+hi)/2;(3*a*t*(1-t)**2+3*c*t*t*(1-t)+t**3)<x?lo=t:hi=t}return 3*b*t*(1-t)**2+3*d*t*t*(1-t)+t**3};
const EZ=bez(.2,.8,.2,1),POP=bez(.34,1.56,.64,1),COUNT=bez(.15,.75,.25,1),IO=bez(.42,0,.58,1),EIN=bez(.42,0,1,1),EOUT=bez(0,0,.58,1),WALK=bez(.25,.9,.3,1),FALL=bez(.3,.1,.6,1),STAMP=bez(.5,0,.75,0),RAIN=bez(.4,0,.8,.6),LIN=x=>x;
// the player's type scale (player.css --t-*): 2xs 2.6, xs 3.4, sm 4, md 5.2, lg 7.6, xl 8.4, 2xl 9.4
const CLS={k:[800,5.2,1.2,0],h:[900,8.4,1.02,-.025],j:[700,5.2,1.3,0],s:[700,3.4,1.3,0],big:[900,25,.95,-.045],hh:[900,10.5,1.02,-.025]};

// X: what play() knows (the numbers, the cast, the card list, its helpers). onProgress(0..1) as frames are made. Returns an MP4 Blob.
export async function makeVideo(X,onProgress=()=>{}){
 const {D,C,SP,HOLD,LOOP}=X,PP=X.P,AR=X.font;
 const size=await pickCodec();if(!size)throw Object.assign(new Error('This browser cannot make videos.'),{code:'codec'});
 const cv=Object.assign(document.createElement('canvas'),{width:size.w,height:size.h}),g=cv.getContext('2d'),k0=size.w/W;
 // pictures for custom Slack emoji, loaded before the first frame
 const PIC=new Map();await Promise.all((D.reactions||[]).filter(r=>r[2]).map(r=>X.loadImage(r[2]).then(im=>PIC.set(r[2],im),()=>{})));

 // ---------- drawing helpers; S is the time into the card being drawn, in seconds ----------
 let S=0,seed=1;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
 const p=(t,d=.6,e=EZ)=>e(cl((S-t*SP)/(d*SP))); // a one-off animation's progress, as play.js's A(): delay and duration at SP
 const lp=(d,t=0)=>Math.max(0,(S-t*SP)/(d*LOOP)); // loops run at LOOP: the number of rounds so far
 const font=(wt,px,ls=0)=>{g.font=`${wt} ${px}px ${AR}`;if('letterSpacing' in g)g.letterSpacing=ls?ls*px+'px':'0px'};
 const fill=c=>{g.fillStyle=c;g.fillRect(0,0,W,H)};
 const T=(o,fn)=>{g.save();if(o.a!=null)g.globalAlpha*=cl(o.a);g.translate(o.x||0,o.y||0);if(o.r)g.rotate(o.r);if(o.s!=null)g.scale(o.s,o.sy??o.s);fn();g.restore()};
 const rr=(x,y,w,h,r)=>{g.beginPath();g.roundRect(x,y,w,h,r)};
 // text laid out once: greedy lines, then narrowed while the line count holds (CSS text-wrap: balance)
 function lines(text,cls,maxW){const [wt,px0,,ls]=CLS[cls],px=px0*u;font(wt,px,ls);const ws=text.split(' '),sp=g.measureText(' ').width,mw=w=>g.measureText(w).width;
  const lay=w=>{const L=[[]];let x=0;for(const t of ws){const tw=mw(t);if(x&&x+sp+tw>w){L.push([]);x=0}L.at(-1).push({t,w:tw});x=x?x+sp+tw:tw}return L.map(l=>{let x=0;l.forEach(o=>{o.x=x;x+=o.w+sp});return{ws:l,w:x-sp}})};
  let L=lay(maxW);if(L.length>1){let lo=maxW*.4,hi=maxW;for(let i=0;i<12;i++){const m=(lo+hi)/2;lay(m).length>L.length?lo=m:hi=m}L=lay(hi)}return L}
 // a column of text, as play.js's box(): 7cqw in from each side, top at a % of the height, gap 1.8cqw
 function box(top,o={}){const x0=(o.left??7)*u,x1=W-(o.right??7)*u,mid=(x0+x1)/2;let y=top/100*H,n=0;const items=[];
  const b={x0,x1,mid,items,draw:()=>items.forEach(f=>f()),
   add(h,f,o2={}){if(n++)y+=1.8*u;if(o2.more)y+=2.4*u;const y0=y;items.push(()=>f(y0));y+=h;return y0},
   // a line of kinetic type: each word rises out of its own mask
   words(text,cls,t,o2={}){const [wt,px0,lh,ls]=CLS[cls],px=px0*u,L=lines(text,cls,x1-x0),LH=lh*px,al=o2.center??o.center,col=o2.col;
    return b.add(L.length*LH,y0=>{let i=0;font(wt,px,ls);g.textBaseline='middle';g.textAlign='left';g.fillStyle=col||FG;if(cls==='s')g.globalAlpha*=.8;
     L.forEach((l,r)=>{const lx=al?mid-l.w/2:x0,ly=y0+r*LH;l.ws.forEach(w=>{const q=p(t+(i++)*.06,.7);if(q<=0)return;g.save();g.beginPath();g.rect(lx+w.x-.1*px,ly,w.w+.2*px,LH*1.1);g.clip();g.fillText(w.t,lx+w.x,ly+LH/2+(1-q)*LH*1.1);g.restore()})});if(cls==='s')g.globalAlpha/=.8},o2)},
   // a number counting up, as play.js's count(): from 0, along its own easing, with a ding at the end
   count(to,t,d,f,o2={}){const px=(o2.size||25)*u,LH=.95*px;ding(t+d);
    return b.add(LH,y0=>{const v=f(to*COUNT(p(t,d,LIN))),al=o2.center??o.center;font(900,px,-.045);g.textBaseline='middle';g.textAlign=al?'center':'left';
     T({x:al?mid:x0,y:y0+LH/2,a:o2.alpha?o2.alpha():1},()=>{g.fillStyle=o2.col||FG;g.fillText(v,0,0)})},o2)}};
  return b}
 let FG='#fff';
 // a sprite from the cast in a pose, as a canvas, kept
 const SPR=new Map(),img=(pr,ps)=>{const q=X.pose(ps),k=pr.key+(pr.wear||'')+JSON.stringify(q);if(!SPR.has(k))SPR.set(k,X.wear(pr.face?X.faceSprite(pr,q):X.sprite(pr,q),pr.wear));return SPR.get(k)};
 // someone standing with their feet at x%,y%, h cqw tall; two poses take turns, as in play.js
 function person(pr,x,y,h,poses,o={}){if(PP)h*=2;const ims=[].concat(poses).map(ps=>img(pr,ps)),fps=o.fps||.6;
  return (tf={})=>{const i=ims.length>1?Math.floor(lp(fps)*2)%2:0;T({x:x/100*W+(tf.dx||0),y:y/100*H+(tf.dy||0)*h*u,a:tf.a,r:tf.r,s:tf.s},()=>{g.imageSmoothingEnabled=false;g.drawImage(ims[i],-h*u/3,-h*u,h*u*2/3,h*u)})}}
 const bob=(t,d,n,amt)=>{const x=(S-t*SP)/(d*SP);return x<0||x>=n?0:-amt*Math.sin(Math.PI*EOUT(x%1))};
 // the team walking in from one side, bobbing as they go
 function walkIn(list,y,h,t,o={}){return list.map((pr,k)=>{const x=o.x0+(k+.5)*(o.w/list.length),d=person(pr,x,y,h,[{ex:o.ex||'happy'},{ex:o.ex||'happy',blink:1}],{fps:1.6+k*.13}),t0=t+k*.12;
  return ()=>{let dy=bob(t0,.28,4,.06),r=0;if(o.dance){const z=lp(.9,o.dance+k*.07);if(S>=(o.dance+k*.07)*SP){const q=z%1*4,sg=Math.floor(q),e=IO(q%1),up=sg%2?1-e:e;dy=-.14*up;r=(sg<2?-4:4)*up*Math.PI/180}}
   d({dx:lerp((o.from??-110)*u,0,WALK(p(t0,1.1,LIN))),dy,r})}})}
 // a pixel picture from a string map, each cell popping in along the diagonal; returns a draw taking a transform
 function shape(map,col,x,y,w,t){const rows=map.trim().split('\n').map(r=>r.trim()),n=rows[0].length,c=w*u/n,X0=x/100*W-w*u/2,Y0=y/100*H,hh=rows.length*c;
  return (tf={})=>T({x:X0+w*u/2,y:Y0+hh/2,r:tf.r,s:tf.s,a:tf.a},()=>rows.forEach((r,yy)=>[...r].forEach((ch,xx)=>{if(ch==='.')return;const q=POP(cl((S-(t+(xx+yy)*.022)*SP)/(.32*SP)));if(q<=0)return;
   g.fillStyle=typeof col==='string'?col:col[ch];const cx=-w*u/2+xx*c+c/2,cy=-hh/2+yy*c+c/2;g.fillRect(cx-c*q/2-.5,cy-c*q/2-.5,c*q+1,c*q+1)})))}
 function confetti(t,cols,n=46){const bits=Array.from({length:n},(_,k)=>({s:(1.2+rnd()*1.8)*u,x:rnd()*W,c:cols[k%cols.length],r:Math.round((rnd()*4-2)*360)*Math.PI/180,t:t+rnd()*1.4,d:2.4+rnd()*1.8}));
  return ()=>bits.forEach(b=>{const q=p(b.t,b.d,FALL);if(q<=0||q>=1)return;T({x:b.x+b.s/2,y:lerp(-.08*H,1.12*H,q)+b.s/2,r:b.r*q},()=>{g.fillStyle=b.c;g.fillRect(-b.s/2,-b.s/2,b.s,b.s)})})}
 // Wrapped's sliding colour bars: in from alternating sides, then a slow drift
 const bands=(cols,t,y0,h)=>()=>cols.forEach((c,k)=>{const sd=k%2?1:-1,q=cl((S-(t+k*.09)*SP)/(7*SP)),x=q<.12?lerp(sd*1.1,sd*.04,EZ(q/.12)):lerp(sd*.04,-sd*.04,(q-.12)/.88);g.fillStyle=c;g.fillRect(-.1*W+x*1.2*W,(y0+k*h)/100*H,1.2*W,h/100*H)});
 // rows of outlined type crossing the card, alternate rows running opposite ways
 function marquee(text,rows,o){const px=(o.size||16)*u,s=(text+' ').repeat(8);font(900,px,-.03);const tw=g.measureText(s).width,hgt=rows*px+(rows-1)*u;
  return ()=>T({x:W/2,y:o.top/100*H+hgt/2,r:(o.angle??-12)*Math.PI/180,a:o.op??.22},()=>{font(900,px,-.03);g.textBaseline='middle';g.textAlign='left';g.strokeStyle=o.col||FG;g.lineWidth=.3*u;
   for(let k=0;k<rows;k++){const f=lp(o.d||26)%1,x=(k%2?lerp(-.5,0,f):lerp(0,-.5,f))*tw;g.strokeText(s,-.8*W+x,-hgt/2+k*(px+u)+px/2)}})}
 // a still backdrop, drawn once
 const still=fn=>{const c=document.createElement('canvas');c.width=W;c.height=H;const g0=c.getContext('2d');fn(g0);return ()=>g.drawImage(c,0,0)};
 const dots=(g0,col,r,step,from,op=1)=>{g0.fillStyle=col;for(let y=step/2;y<H;y+=step){g0.globalAlpha=op*cl((y/H-from)/(1-from));for(let x=step/4;x<W;x+=step){g0.beginPath();g0.arc(x,y,r,0,7);g0.fill()}}g0.globalAlpha=1};
 const out=(t,x,y,lw,col)=>{g.strokeStyle=col;g.lineWidth=lw;g.lineJoin='round';g.strokeText(t,x,y)};
 const stamp=(t,x,y,px,col,bg,rot,q)=>{if(q<=0)return;font(900,px);const tw=g.measureText(t).width,bw=tw+4.8*u+2*u,bh=px+2.4*u+2*u;
  T({x:x+bw/2,y:y+bh/2,r:rot*Math.PI/180,s:lerp(3,1,q),a:q},()=>{if(bg){g.fillStyle=bg;rr(-bw/2,-bh/2,bw,bh,1.6*u);g.fill()}g.strokeStyle=col;g.lineWidth=u;rr(-bw/2+u/2,-bh/2+u/2,bw-u,bh-u,1.6*u);g.stroke();g.fillStyle=col;g.textAlign='center';g.textBaseline='middle';g.fillText(t,0,u*.1)})};
 const emoji=(r,x,y,px,al='left')=>{const im=r[2]&&PIC.get(r[2]);if(im){const z=px/Math.max(im.width,im.height);g.drawImage(im,al==='center'?x-im.width*z/2:x,y-im.height*z/2,im.width*z,im.height*z);return im.width*z}
  const custom=/^:/.test(r[0]),t=custom?X.label(r[0]):r[0];font(custom?800:400,custom?px*.6:px);g.textAlign=al;g.textBaseline='middle';g.fillText(t,x,y);return g.measureText(t).width};

 // ---------- sound: the times of the stings, gathered while the cards are built ----------
 const SFX=[];let CT=0;const sfx=(name,t)=>SFX.push([CT+t*SP,name]),ding=t=>sfx('ding',t);

 // ---------- the person's own cards, as play.js's SCENES: x is the card with its scene, colours (a, b) and person (h) ----------
 const pp=(d,t=0)=>{const z=lp(d,t);return Math.floor(z)%2?1-IO(z%1):IO(z%1)}; // there and back
 const thing=(x,px,py,w)=>{const c=X.token(x,w>50?48:24);return (tf={})=>T({x:px/100*W+(tf.dx||0),y:py/100*H+(tf.dy||0),r:tf.r,s:tf.s},()=>{g.imageSmoothingEnabled=false;g.drawImage(c,-w*u/2,-w*u/2,w*u,w*u)})};
 const rays=(cx,cy)=>rot=>T({x:cx*W,y:cy*H,r:rot},()=>{g.fillStyle='rgb(255 255 255/.16)';for(let a=0;a<360;a+=18){g.beginPath();g.moveTo(0,0);g.arc(0,0,3*H,(a-90)*Math.PI/180,(a+9-90)*Math.PI/180);g.fill()}});
 const mound=(col,top,q)=>{g.fillStyle=col;g.beginPath();g.ellipse(W/2,top*H+80*u+(1-q)*40*u,.8*W,80*u,0,0,7);g.fill()};
 const fitPx=(t,max,w)=>{let px=max*u;font(900,px,-.045);while(px>8*u&&g.measureText(t).width>w){px-=.5*u;font(900,px,-.045)}return px};
 function value(x,b,max,t,col){const px=fitPx(x.value,max,b.x1-b.x0),LH=.95*px,f=X.tally(x.value);sfx('thud',t);if(f)ding(t+1.4);
  b.add(LH,y0=>{const q=p(t,.7);T({y:(1-q)*.4*LH,a:q},()=>{font(900,px,-.045);g.textBaseline='middle';g.textAlign='left';g.fillStyle=col||FG;g.fillText(f?f(COUNT(p(t,1.4,LIN))):x.value,b.x0,y0+LH/2)})})}
 const CHEER=[{arm:'both',ex:'happy',mouth:'open'},{arm:'both',ex:'happy'}];
 const E={
 hill(x){const ry=rays(.5,.62),b=box(11);b.words(x.label,'k',.2);value(x,b,30,.5);if(x.line)b.words(x.line,'j',1.6);
  const small=[[13,70],[87,67],[24,76],[77,77]].map(([l,t])=>thing(x,l,t,9)),d=person(x.h,50,80.6,PP?17:34,CHEER,{fps:.5}),t=thing(x,50,53.5,24);
  return ()=>{ry(lp(60)%1*2*Math.PI);mound(x.a,.8,p(.1,.8));b.draw();small.forEach((s,k)=>s({s:p(2.2+k*.15,.55,POP),dy:-2*u*pp(.9+k*.13)}));d({s:p(.9,.55,POP)});t({s:p(1.4,.55,POP),dy:-2.4*u*pp(.5)})}},
 giant(x){const dt=still(g0=>dots(g0,'rgb(255 255 255/.35)',.7*u,4.8*u,-1e6)),t=thing(x,60,28,80),d=person(x.h,17,55.6,PP?14:28,CHEER,{fps:.5}),b=box(59);b.words(x.label,'k',.4);value(x,b,26,.7);if(x.line)b.words(x.line,'j',1.7);
  return ()=>{dt();const q=p(.2,.9,POP);t({dy:-110*u*(1-q),r:(lerp(-40,-10,q)+lerp(-3,4,pp(1.6)))*Math.PI/180});
   const y=.52*H+(1-p(0,.7))*.48*H;g.fillStyle=x.a;g.beginPath();g.moveTo(0,y+.07*.48*H);g.lineTo(W,y);g.lineTo(W,H);g.lineTo(0,H);g.fill();d({s:p(1.1,.55,POP)});b.draw()}},
 ticker(x){const mq=marquee(x.value,10,{top:4,size:18,op:.22}),col=X.on(x.b),b=box(0);b.words(x.label,'k',.4,{col});value(x,b,26,.6,col);
  const px=fitPx(x.value,26,b.x1-b.x0),h=lines(x.label,'k',86*u).length*6.24*u+1.8*u+.95*px+12*u,lb=box(59);if(x.line)lb.words(x.line,'j',1.6);
  const d=person(x.h,28,93,PP?17:34,[{arm:'out',ex:'happy',mouth:'open'},{arm:'up',side:1,ex:'happy'}],{fps:.35}),t=thing(x,68,86,25);
  return ()=>{mq();T({x:W/2+lerp(-1.15,0,p(.1,.7))*1.2*W,y:.24*H+h/2,r:-5*Math.PI/180},()=>{g.fillStyle='rgb(0 0 0/.25)';g.fillRect(-.6*W,-h/2+1.4*u,1.2*W,h);g.fillStyle=x.b;g.fillRect(-.6*W,-h/2,1.2*W,h);g.translate(-W/2,-h/2+6*u);b.draw()});lb.draw();
   const dx=-120*u*(1-WALK(p(1.2,1.4,LIN)));d({dx,dy:-.07*Math.sin(Math.PI*EOUT(lp(.35)%1))});t({dx,r:lp(1.6)%1*2*Math.PI})}},
 list(x){const [Hs,top]=X.steps(x),cs=X.tread(x),b=box(11);b.words(x.label,'h',.2);let y=top;
  const rows=x.rows.map((r,k)=>{const y0=y*u,h=Hs[k]*u;y+=Hs[k];sfx('boop',.5+k*.18);const px=r.value?fitPx(r.value,Hs[k]*.42,86*u):0;return {r,k,y0,h,px}}),yp=top/1.7778,d=person(x.h,76,yp+.3,PP?14:28,CHEER,{fps:.5}),t=thing(x,46,yp-5.6,17);
  return ()=>{g.save();g.fillStyle='rgb(255 255 255/.14)';const per=14.14*u,off=(lp(6)%1)*per;g.translate(off,0);for(let z=-H-per;z<W+per;z+=per){g.beginPath();g.moveTo(z+H,0);g.lineTo(z+H+per/2,0);g.lineTo(z+per/2,H);g.lineTo(z,H);g.fill()}g.restore();b.draw();
   rows.forEach(({r,k,y0,h,px})=>T({x:(k%2?1.1:-1.1)*(1-p(.4+k*.18,.7))*W},()=>{const c=cs[k];g.fillStyle=c;g.fillRect(0,y0,W,k===rows.length-1?H-y0:h+.2*u);
    const nh=6.24*u,all=nh+(px?u+.95*px:0),t0=y0+(h-all)/2;g.fillStyle=X.on(c);g.textAlign='left';g.textBaseline='middle';font(800,5.2*u);let nm=r.name;while(g.measureText(nm).width>86*u&&nm.length>2)nm=nm.slice(0,-2)+'…';g.fillText(nm,7*u,t0+nh/2);
    if(px){font(900,px,-.045);g.fillText(r.value,7*u,t0+nh+u+.475*px)}}));
   d({s:p(1.2,.55,POP)});const z=S<2.4*SP?0:lp(.9,2.4)%1;t({s:p(1.5,.55,POP),dy:-7*u*(z<.5?IO(z*2):1-IO(z*2-1))})}},
 line(x){const ry=rays(.28,.72),cls=x.line.length>36?'h':'hh',lh=lines(x.label,'k',86*u).length*6.24*u,sh=lines(x.line,cls,74*u).length*CLS[cls][1]*CLS[cls][2]*u+12*u,y1=.55*H,y0=y1-sh;sfx('boop',.5);
  const b=box((y0-2*u-lh)/H*100),sb=box((y0+6*u)/H*100,{left:13,right:13});b.words(x.label,'k',.2);sb.words(x.line,cls,.9,{col:'#111'});
  const d=person(x.h,28,92,PP?24:46,[{ex:'happy',mouth:'open'},{ex:'happy',arm:'out',side:1}],{fps:.45}),t=thing(x,72,78,32);
  return ()=>{ry(0);mound(x.a,.86,1);b.draw();const ox=7*u+.24*86*u,oy=y0+1.1*sh;T({x:ox,y:oy,s:p(.5,.5,POP)},()=>{g.translate(-ox,-oy);g.fillStyle='#fff';rr(7*u,y0,86*u,sh,6*u);g.fill();g.beginPath();g.moveTo(25*u,y1-.2*u);g.lineTo(33*u,y1-.2*u);g.lineTo(25*u,y1+6.8*u);g.fill();sb.draw()});
   const q=p(.1,.7);d({a:q,dy:(1-q)*.4});t({s:p(1.5,.55,POP),dy:-3*u*pp(.8)})}}};

 // ---------- the cards: each build() runs once and returns a draw(); the card's colours come from play.js ----------
 const B={
 open(){const mq=marquee(D.year+' WRAPPED',6,{top:38,size:15,op:.14,angle:-14}),bd=bands([C.lime,C.cobalt,C.tomato,C.pink],.1,9,7.5),b=box(PP?63:62);sfx('whoosh',0);sfx('thud',.9);
  b.words(D.team+',','k',1.3);b.words('this was your year.','h',1.6);
  const w=[...walkIn(X.gang(X.CAST.slice(0,X.HALF)),PP?92:85,PP?15:12,2.4,{x0:2,w:96}),...(PP?[]:walkIn(X.CAST.slice(X.HALF),94,13,3.1,{x0:2,w:96,from:110}))];
  return ()=>{mq();bd();const q=p(.7,.8);font(900,34*u,-.045);g.textAlign='center';g.textBaseline='middle';T({x:W/2,y:.44*H+16*u,s:lerp(2.4,1,q),a:q},()=>{g.fillStyle='#fff';g.fillText(String(D.year),0,0)});b.draw();w.forEach(f=>f())}},
 closed(){seed=11;const bgd=still(g0=>dots(g0,'rgb(17 17 17/.16)',.7*u,4.8*u,.55)),M=D.closed.more?'+':'',L=X.fmt(D.closed.total).length+M.length,px=Math.min(40,150/L)*u;
  const strip=(!D.closed.tickets?'PULL REQUESTS':!D.closed.prs?'TICKETS':'TICKETS · PULL REQUESTS')+' · ';ding(.7+1.9);
  const b=box(14,{right:38});b.words(PP?'This year you closed':'Together you closed','h',.2);b.words(!D.closed.tickets?'pull requests.':!D.closed.prs?'tickets.':'tickets and pull requests.','k',2.2);
  return ()=>{bgd();
   // the strip of outlined words across the bottom, tilted
   const sh=13.8*u,sq=p(2.4,.7);T({x:W/2+lerp(-1.1,0,sq)*1.1*W,y:.88*H-sh/2,r:-3*Math.PI/180},()=>{g.fillStyle='#111';g.fillRect(-.55*W,-sh/2,1.1*W,sh);g.save();g.beginPath();g.rect(-.55*W,-sh/2,1.1*W,sh);g.clip();
    font(900,9.4*u);const s=strip.repeat(6),tw=g.measureText(s).width;g.textAlign='left';g.textBaseline='middle';out(s,-.55*W-(lp(22)%1)*tw/2,0,.3*u,C.lime);g.restore()});
   // the number, standing on its end
   const v=X.fmt(D.closed.total*COUNT(p(.7,1.9,LIN)))+M,q=p(.6,.5);font(900,px,-.045);const tw=g.measureText(v).width;
   T({x:W-4*u-.41*px,y:.12*H+tw+(1-q)*.3*tw,r:-Math.PI/2,a:q},()=>{g.textAlign='left';g.textBaseline='middle';g.fillStyle=FG;g.fillText(v,0,0)});b.draw()}},
 friday(){seed=21;const sky=still(g0=>{const gr=g0.createLinearGradient(0,0,0,H);gr.addColorStop(0,'#070923');gr.addColorStop(.55,C.night);gr.addColorStop(1,'#4a2a86');g0.fillStyle=gr;g0.fillRect(0,0,W,H);dots(g0,'#ffd84a',.55*u,3.2*u,.62,.5)});
  const stars=Array.from({length:22},()=>({x:rnd()*W,y:(.04+rnd()*.36)*H,s:(.6+rnd()*.8)*u,t:rnd()*2,d:.6+rnd()})),moon=shape(X.MOON,'#fff4b8',80,11,16,.2);sfx('boop',1.4);sfx('boop',2.1);
  const b=box(30);b.words('Friday nights','k',1);b.count(D.friday.pct,1.7,1.5,v=>Math.round(v)+'%');b.words('of Friday\'s work closed after 6 pm.','h',2.6);
  
  const crew=X.crew(['Roopi','Nachi','Uday']).map((pr,k)=>[person(pr,22+k*28,93,17,[{ex:'tired'},{ex:'tired',blink:1}],{fps:2.2+k*.3}),person(pr,22+k*28,93,17,[{ex:'happy'},{ex:'happy',blink:1}],{fps:.3}),k]);
  return ()=>{sky();stars.forEach(s=>{const x=lp(s.d,s.t),a=S<s.t*SP?.15:Math.floor(x)%2?1-IO(x%1)*.85:.15+IO(x%1)*.85;g.globalAlpha=a;g.fillStyle='#fff';g.fillRect(s.x,s.y,s.s,s.s);g.globalAlpha=1});
   T({y:lerp(-30*u,0,p(0,1.4))},()=>moon());
   const ck=S<1.4*SP?'5:59 pm':S<2.1*SP?'6:00 pm':'6:01 pm',cq=p(.3,.7),pq=S>=2.1*SP?lerp(1.15,1,POP(cl((S-2.1*SP)/(.3*SP)))):1;font(900,11*u,-.045);const cw=g.measureText(ck).width+6*u,chh=11*u*.95+3.2*u;
   T({x:7*u+cw/2,y:.12*H+chh/2+(1-cq)*.4*chh,a:cq,s:pq},()=>{g.fillStyle='#0c0e33';rr(-cw/2,-chh/2,cw,chh,2*u);g.fill();g.fillStyle='#ffd84a';g.textAlign='center';g.textBaseline='middle';g.fillText(ck,0,u*.3)});
   b.draw();crew.forEach(([tired,happy,k])=>{const go=(4.8+k*.25)*SP;if(S<go){const q=p(.6+k*.15,.7);tired({a:q,dy:(1-q)*.4})}else happy({dx:lerp(0,90*u,EIN(cl((S-go)/(1.6*SP)))),dy:bob(4.8+k*.25,.28,6,.06)})})}},
 peak(){seed=31;const rays=still(g0=>{g0.fillStyle='rgb(255 255 255/.13)';const cx=W/2,cy=1.18*H;for(let a=0;a<360;a+=15){g0.beginPath();g0.moveTo(cx,cy);g0.arc(cx,cy,3*H,(a-90)*Math.PI/180,(a+7.5-90)*Math.PI/180);g0.fill()}});
  const pk=D.peak,v=(d,h)=>d===pk.day&&h===pk.hour?1:pk.grid?Math.min(.9,.04+pk.grid[d][h]*.86):(()=>{let x=h>=9&&h<=18?.35+.35*rnd():.04+.1*rnd();if(d>4)x*=.3;return x})();
  const c=(86*u-23*.4*u)/24,cells=[];for(let d=0;d<7;d++)for(let h=0;h<24;h++)cells.push([d,h,v(d,h)]);sfx('ding',2.8);
  const hr=X.hr(pk.hour),b=box(38);b.words('Your busiest hour','k',2.4);const hp=Math.min(28,140/hr.length)*u;
  b.add(.95*hp,y0=>{const q=p(3.1,.6,POP);font(900,hp,-.045);g.textAlign='left';g.textBaseline='middle';const tw=g.measureText(hr).width;T({x:b.mid,y:y0+.475*hp,s:lerp(.2,1,q),a:p(3.1,.6)},()=>out(hr,b.x0-b.mid,0,.45*u,FG))});
  b.words(X.DAYS[pk.day]+', mostly.','h',3.6);
  return ()=>{rays();font(700,2.6*u);g.textAlign='left';g.textBaseline='middle';g.fillStyle=FG;'MTWTFSS'.split('').forEach((ch,d)=>g.fillText(ch,5*u,.15*H+d*(c+.4*u)+c/2));
   let hot;for(const [d,h,x] of cells){const q=POP(cl((S-(.3+(d+h)*.03)*SP)/(.3*SP)));if(q<=0)continue;const X0=9*u+h*(c+.4*u),Y0=.15*H+d*(c+.4*u);if(x===1){hot=[X0,Y0];continue}
    g.fillStyle=`rgb(17 17 17/${x.toFixed(2)})`;T({x:X0+c/2,y:Y0+c/2,s:q},()=>{rr(-c/2,-c/2,c,c,.4*u);g.fill()})}
   if(hot){const q=POP(cl((S-(.3+(pk.day+pk.hour)*.03)*SP)/(.3*SP))),z=lerp(1,1.9,p(2.8,.5,POP));T({x:hot[0]+c,y:hot[1]+c/2,s:q*z},()=>{if(z>1){g.fillStyle='#111';rr(-c-.5*u/z,-c/2-.5*u/z,c+u/z,c+u/z,.6*u);g.fill()}g.fillStyle=C.lime;rr(-c,-c/2,c,c,.4*u);g.fill()})}
   b.draw()}},
 longestPr(){const grid=still(g0=>{for(const [st,lw,a] of [[30*u,.25*u,.22],[6*u,.15*u,.08]]){g0.fillStyle=`rgb(255 255 255/${a})`;for(let y=0;y<H;y+=st)g0.fillRect(0,y,W,lw);for(let x=0;x<W;x+=st)g0.fillRect(x,0,lw,H)}});
  const L=D.longestPr,m0=new Date(L.opened).getUTCMonth(),m1=new Date(L.merged).getUTCMonth()+12*(new Date(L.merged).getUTCFullYear()-new Date(L.opened).getUTCFullYear()),ms=[];for(let k=m0+1;k<=m1;k++)ms.push(X.MON[k%12]);
  const mo=ms.slice(-7).map((m,k)=>[1+k*.42,'Still open · '+m]);mo.forEach(([t])=>sfx('boop',t));sfx('thud',4.3);const conf=confetti(4.3,[C.lime,'#fff',C.pink],30);
  const b=box(37);b.words('The PR that would not die','k',.6);b.count(L.days,1,3,v=>Math.round(v)+' days',{size:17});const nsp=Math.floor(L.days/14);b.words(nsp>=2?`It outlived ${nsp} sprints.`:'Worth the wait.','j',5.4,{more:1});
  const U=X.crew(['Uday'])[0],ut=U&&person(U,86,93,17,[{ex:'tired'},{ex:'tired',blink:1}]),uh=U&&person(U,86,93,17,[{arm:'both',mouth:'open',ex:'happy'},{arm:'down',mouth:'open',ex:'happy'}],{fps:.4});
  return ()=>{grid();const q=p(.2,.7),cx=14*u,cy=.12*H,cw=72*u,ch=.18*H,f=cl((S-SP)/(3*SP));
   T({y:(1-q)*.4*ch,a:q},()=>{g.fillStyle='rgb(0 0 0/.25)';rr(cx,cy+1.4*u,cw,ch,2.4*u);g.fill();g.fillStyle=`rgb(${lerp(255,233,f)} ${lerp(255,220,f)} ${lerp(255,168,f)})`;rr(cx,cy,cw,ch,2.4*u);g.fill();
    g.fillStyle='#111';g.textAlign='left';g.textBaseline='top';font(900,11*u,-.045);g.fillText('#'+L.number,cx+3.4*u,cy+3.4*u);
    let t='Opened '+X.dt(L.opened);for(const [at,m] of mo)if(S>=at*SP)t=m;if(S>=4.3*SP)t='Merged '+X.dt(L.merged);font(800,5.2*u);g.fillText(t,cx+3.4*u,cy+3.4*u+11*u*.95+2*u)});
   stamp('MERGED',44*u,.235*H,7.6*u,C.lime,C.cobalt,-8,p(4,.35,STAMP));conf();b.draw();if(U){if(S<4.3*SP){const q2=p(.5,.7);ut({a:q2,dy:(1-q2)*.4})}else uh()}}},
 reviewer(){seed=61;const RV=D.reviewer,me=D.team==='Truto'&&RV.name==='Nitan'&&!RV.self,ht=shape(X.HEART,C.tomato,50,13,40,.2),conf=confetti(3.6,[C.tomato,C.cobalt,'#fff',C.pink]);
  const pr=RV.self?X.ME:D.sample&&X.who(RV.name)||X.CREW[6],hero=pr&&person(pr,50,62,RV.self?20:30,[{arm:'up',side:1,ex:'happy',mouth:'open'},{arm:'out',side:1,ex:'happy',mouth:'open'}],{fps:.5});
  const sparks=me?[[20,34],[80,34],[20,50]].map(([x,y],k)=>[shape(X.SPARK,'#d97757',x,y,9,1.4+k*.35),k]):[];
  const b=box(64,{center:1});b.words(RV.self?'You gave':'Most generous reviewer','k',1.3);if(!RV.self)b.words(me?'Nitan\'s Claudes':RV.name,'h',1.7);b.count(RV.count,2,1.6,v=>X.fmt(v)+' '+X.plural(Math.round(v),'review'),{size:12});
  
  return ()=>{T({x:W/2,y:.284*H},()=>{g.rotate(lp(60)%1*2*Math.PI);g.fillStyle='#ffe98a';for(let a=0;a<360;a+=18){g.beginPath();g.moveTo(0,0);g.arc(0,0,3*H,(a-90)*Math.PI/180,(a+9-90)*Math.PI/180);g.fill()}});
   const pu=lp(.6,1),z=S<SP?1:1+.08*Math.sin(Math.PI*IO(pu%1));ht({s:z});sparks.forEach(([s,k])=>s({r:S<(2+k*.2)*SP?0:Math.floor(lp(1.2,2+k*.2)%1*2)*Math.PI/4}));
   if(hero)hero({s:p(.9,.55,POP)});b.draw();conf()}},
 reactions(){seed=71;const [best,...rest]=D.reactions,[top1,c1]=best,rain=best[2]||!/^:/.test(top1)?Array.from({length:26},()=>({x:rnd()*.92*W,t:rnd()*2.2,d:1.8+rnd()})):[];
  const b=box(12,{center:1});b.words(PP?'Your most-received reaction':'Your reaction of the year','k',.3);
  b.add(50.4*u+16*u*.95,y0=>{emoji(best,W/2,y0+25*u,48*u,'center');font(900,16*u,-.045);g.textAlign='center';g.textBaseline='middle';g.fillStyle=FG;g.fillText((D.about?'about ':'')+(D.about?X.short:X.fmt)(c1*COUNT(p(.8,1.8,LIN))),W/2,y0+50.4*u+8*u)});ding(.8+1.8);
  const lb=box(64);rest.slice(0,2).forEach((row,k)=>lb.add(8*u,y0=>{const q=p(3+k*.18,.6);T({x:lerp(86*u*1.1,0,q)},()=>{g.fillStyle=FG;font(900,5.2*u);g.textBaseline='middle';
   emoji(row,lb.x0,y0+4*u,8*u);g.fillStyle=FG;font(900,5.2*u);g.textAlign='right';g.fillText((D.about?X.about:X.fmt)(row[1]),lb.x1,y0+4*u)})}));
  const y=X.crew(['Yuvraj']).map(pr=>person(pr,86,95,PP?11:16,[{arm:'both',ex:'happy',mouth:'open'},{arm:'out',ex:'happy'}],{fps:.5}));
  return ()=>{const z=1+.18*EOUT(lp(2.4)%1);T({x:.3*W,y:.24*H,s:z},()=>{g.strokeStyle='rgb(17 17 17/.1)';g.lineWidth=u;for(let r=5.5*u;r<2.2*H;r+=6*u){g.beginPath();g.arc(0,0,r,0,7);g.stroke()}});
   rain.forEach(r=>{const q=p(r.t,r.d,RAIN);if(q<=0||q>=1)return;T({x:r.x,y:lerp(-.1*H,1.1*H,q),r:lerp(-20,20,q)*Math.PI/180},()=>emoji(best,0,0,7*u))});
   b.draw();lb.draw();y.forEach(d=>d({s:p(3.6,.55,POP)}))}},
 channels(){const lines_=still(g0=>{g0.fillStyle='rgb(17 17 17/.14)';for(let y=8*u;y<H;y+=8*u)g0.fillRect(0,y-.25*u,W,.25*u)}),b=box(12);
  b.words(PP?'Where you talked most':D.channels.length>1?'Your loudest channels':'Your loudest channel','h',.2);
  const L=D.channels.slice(0,3).map(([n,v],k)=>[n,v,[C.tomato,C.cobalt,C.teal][k]]),mx=L[0][1],lb=box(26);
  L.forEach(([nm,v,c],k)=>{const t=1+k*.15;ding(t+1.4);lb.add(6*u+1.6*u+3.2*u+(k<L.length-1?.4*u:0),y0=>{const q=p(.6+k*.15,.7);T({y:(1-q)*.4*6*u,a:q},()=>{g.fillStyle=FG;g.textBaseline='middle';    font(800,5.2*u);const val=(D.about?.includes(nm)?X.about:X.fmt)(v*COUNT(p(t,1.4,LIN)));font(900,5.2*u);const vw=g.measureText(val).width;g.textAlign='right';g.fillText(val,lb.x1,y0+3*u);
    font(800,5.2*u);g.textAlign='left';let name=nm;const room=lb.x1-lb.x0-vw-3*u;while(g.measureText(name).width>room&&name.length>2)name=name.slice(0,-2)+'…';g.fillText(name,lb.x0,y0+3*u);
    g.fillStyle=c;rr(lb.x0,y0+7.6*u,Math.max(.02,v/mx)*(lb.x1-lb.x0)*p(t,1.4),3.2*u,u);g.fill()})})});
  const crew=X.crew(['Raaj','Gautham']).map((pr,k)=>[person(pr,78+k*12,93,14,[{ex:'shock',arm:'both'},{ex:'shock',arm:'out'}],{fps:.35}),k]);
  return ()=>{lines_();const hq=p(.2,1.2);font(900,90*u);g.textAlign='right';g.textBaseline='bottom';T({x:W+6*u,y:.94*H,r:lerp(-20,0,hq)*Math.PI/180,a:.14*hq},()=>out('#',0,0,.45*u,FG));
   b.draw();lb.draw();crew.forEach(([d,k])=>{const q=p(4.4+k*.1,.7);d({a:q,dy:(1-q)*.4})})}},
 // set_extra_cards' own cards: play.js's SCENES
 extra({x}){return E[x.scene](x)},
 meetings(){seed=91;const face=still(g0=>{const cx=.62*W,cy=.64*H,R=55*u;g0.save();g0.beginPath();g0.arc(cx,cy,R,0,7);g0.clip();g0.fillStyle='rgb(255 255 255/.35)';g0.beginPath();g0.arc(cx,cy,.4*Math.SQRT2*R,0,7);g0.fill();
   g0.fillStyle='rgb(17 17 17/.12)';for(let a=0;a<360;a+=30){g0.beginPath();g0.moveTo(cx,cy);g0.arc(cx,cy,R,(a-90)*Math.PI/180,(a+1-90)*Math.PI/180);g0.fill()}g0.restore()});
  const cw=16*u,chh=cw/2.6,ord=Array.from({length:45},(_,k)=>[rnd(),k]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]).slice(0,41),fillAt=new Map(ord.map((c,k)=>[c,k]));
  const b=box(56);b.words('Time in meetings this year','k',1);b.count(D.meetings.hours,1.3,2.4,v=>X.fmt(v)+' h',{size:19});
  b.words(D.meetings.quick?`${X.fmt(D.meetings.quick)} quick ${X.plural(D.meetings.quick,'sync')}. None were quick.`:'Not one quick sync. Respect.','j',4.2,{more:1});
  const Wb=X.crew(['Wahab'])[0],wd=Wb&&person(Wb,84,95,16,[{ex:'tired',blink:1},{ex:'tired',blink:1,mouth:'open'}],{fps:1.6});
  return ()=>{face();T({x:.62*W,y:.64*H,r:lp(9)%1*2*Math.PI},()=>{g.fillStyle='rgb(17 17 17/.35)';rr(-.6*u,-46.2*u,1.2*u,46.2*u,u);g.fill()});
   font(700,3.4*u);g.textAlign='center';g.textBaseline='middle';g.fillStyle=FG;g.globalAlpha=.8;[...'MTWTF'].forEach((c,k)=>g.fillText(c,8*u+k*(cw+u)+cw/2,.09*H+2.4*u));g.globalAlpha=1;
   for(let k=0;k<45;k++){const x=8*u+(k%5)*(cw+u),y=.12*H+Math.floor(k/5)*(chh+u);g.fillStyle='rgb(17 17 17/.08)';rr(x,y,cw,chh,.8*u);g.fill();const i=fillAt.get(k);if(i==null)continue;
    const q=POP(cl((S-(.4+3*Math.sqrt(i/41))*SP)/(.3*SP)));if(q<=0)continue;g.fillStyle=[C.ink,C.cobalt,'#fff'][i%3];T({x:x+cw/2,y:y+chh/2,s:q},()=>{rr(-cw/2,-chh/2,cw,chh,.8*u);g.fill()})}
   b.draw();if(wd){const q=p(4.6,.7);wd({a:q,dy:(1-q)*.4})}
   font(800,5.2*u);g.textAlign='left';for(let k=0;k<3;k++){if(S<(5+k*.4)*SP)continue;const f=lp(1.6,5+k*.4)%1,a=f<.3?f/.3:1-(f-.3)/.7;g.globalAlpha=a;g.fillStyle=FG;g.fillText('z',(86+k*3)/100*W+(f>.3?(f-.3)/.7*4*u:0),(84-k*2.5)/100*H-(f>.3?(f-.3)/.7*10*u:0));g.globalAlpha=1}}},
 genre(){const nm=D.genre.toUpperCase().replace(/^THE /,'').replace(/\b(AM|PM)\b/g,m=>m.toLowerCase()),GW=nm.split(' ').reduce((l,w)=>{const q=l.at(-1);if(q&&(q+' '+w).length<8)l[l.length-1]=q+' '+w;else l.push(w);return l},[]),gl=Math.max(...GW.map(w=>w.length)),gp=Math.min(22,108/gl)*u;
  const b=box(12,{center:1});b.words(PP?'You are…':'Your team is…','h',.2);const the=/^The /.test(D.genre)&&box(23,{center:1});if(the)the.words('The','h',3.1);
  const disc=shape(X.DISC,{k:'#222',g:'#3a3a3a',w:'#fff',l:C.lime},50,26,52,.4),jb=box(59,{center:1});jb.words(X.TYPES[D.genre]||'','j',5.2);sfx('crash',3.2);sfx('thud',3.2);
  const walk=walkIn(X.gang(X.STARS).map(X.dress),94,PP?18:20,3.6,{x0:6,w:88,from:110,dance:5});
  return ()=>{[[-1,0],[1,.4]].forEach(([s2,t])=>{const ox=(50-s2*55)/100*W,oy=-.06*H,sw=S<t*SP?0:lp(3.2,t),f=Math.floor(sw)%2?1-IO(sw%1):IO(sw%1),rot=lerp(-s2*8,s2*8,f)*Math.PI/180,from=180-s2*18;
    T({x:ox,y:0,r:rot},()=>{g.fillStyle='rgb(212 255 58/.28)';g.beginPath();g.moveTo(0,oy);g.arc(0,oy,3*H,(from+6-90)*Math.PI/180,(from+14-90)*Math.PI/180);g.fill()})});
   b.draw();if(the)the.draw();
   if(S<3.5*SP)disc({r:lp(.9,.4)%1*2*Math.PI,s:S<3.2*SP?1:lerp(1,.4,cl((S-3.2*SP)/(.3*SP))),a:S<3.2*SP?1:1-cl((S-3.2*SP)/(.3*SP))});
   font(900,gp,-.045);g.textBaseline='middle';g.textAlign='left';g.fillStyle=C.lime;GW.forEach((w,r)=>{const tw=g.measureText(w).width;let x=W/2-tw/2;[...w].forEach((ch,k)=>{const cw=g.measureText(ch).width,q=p(3.3+(r*5+k)*.06,.5,POP);g.fillText(ch,x,.29*H+r*.95*gp+.475*gp-(1-q)*.6*H);x+=cw})});
   jb.draw();walk.forEach(f=>f());if(S>=3.2*SP){const a=1-cl((S-3.2*SP)/(.6*SP));if(a>0){g.globalAlpha=a;fill('#fff');g.globalAlpha=1}}}},
 // Pranasri's layout: a title, the square, channels as lines and reactions as 2 by 2 tiles, the two numbers, and the address
 summary(){seed=111;const cast=(PP?[X.ME]:X.STARS).map(X.dress),n=cast.length,ppl=cast.map((pr,k)=>[person(pr,50+(k-(n-1)/2)*(PP?0:10.5),42.2,PP?16:13,[{arm:'up',side:1,ex:'happy',mouth:'open'},{arm:'out',side:1,ex:'happy'}],{fps:.5+k*.07}),k]);
  const L=X.topLists(),st=X.stats(),conf=confetti(2.2,[C.lime,C.pink,C.sun,'#fff'],30);sfx('crash',2.2);
  // where each list starts: the first at the left edge, the second flush right (tiles, or lines at most 40 wide)
  const ly=.475*H,ry=ly+3.4*u*1.2+2*u,tiles=L.map(([,rows])=>rows[0]?.[1]!==undefined),lx=L.map(([h,rows],c)=>{if(!c)return 7*u;if(tiles[c])return 93*u-30*u;font(800,4*u);const w=Math.max(...rows.map(([v])=>g.measureText(v).width));font(700,3.4*u);return 93*u-Math.min(40*u,Math.max(w,g.measureText(h).width))});
  const cut=(t,w)=>{while(g.measureText(t).width>w&&t.length>2)t=t.slice(0,-2)+'…';return t};
  return ()=>{const tq=p(.05,.7);g.globalAlpha=tq;g.fillStyle='#fff';g.textAlign='center';g.textBaseline='middle';font(900,7.6*u,-.02);g.fillText(`Your ${D.year} Wrapped`,W/2,.086*H+4.1*u+(1-tq)*3*u);g.globalAlpha=1;
   const sq=p(.15,.7,POP),sx=26*u,sy=.164*H,sw=48*u;T({x:sx+sw/2,y:sy+sw/2,s:lerp(.6,1,sq),r:lerp(-6,0,sq)*Math.PI/180,a:p(.15,.7)},()=>{g.fillStyle='rgb(0 0 0/.25)';g.fillRect(-sw/2,-sw/2+2*u,sw,sw);g.fillStyle=C.lime;g.fillRect(-sw/2,-sw/2,sw,sw);g.fillStyle='#ff8fc8';g.beginPath();g.arc(0,.12*sw,.271*sw,0,7);g.fill()});
   ppl.forEach(([d,k])=>{const q=p(.6+k*.1,.5,POP);d({dy:(1-q)*4*u/((PP?32:13)*u),a:p(.6+k*.1,.5)})});
   L.forEach(([h,rows],c)=>{const x=lx[c];g.textAlign='left';g.textBaseline='top';g.fillStyle='rgb(255 255 255/.8)';font(700,3.4*u);g.fillText(h,x,ly);
    rows.forEach(([v,im],r)=>{const t=1.1+c*.25+r*.08;g.fillStyle='#fff';
     if(tiles[c]){const q=p(t,.55,POP),cx=x+(r%2)*16*u+7*u,cy=ry+Math.floor(r/2)*12.5*u+5.25*u;if(q<=0)return;T({x:cx,y:cy,s:q},()=>{g.fillStyle='rgb(255 255 255/.16)';rr(-7*u,-5.25*u,14*u,10.5*u,2.4*u);g.fill();g.fillStyle='#fff';
       if(/^:/.test(v)&&!im){font(800,2.6*u);g.textAlign='center';g.textBaseline='middle';g.fillText(cut(v,12*u),0,0)}else emoji([v,0,im],0,0,6*u,'center')})}
     else{const q=p(t,.7);g.globalAlpha=q;font(800,4*u);g.textBaseline='middle';g.fillText(cut(v,c?40*u:(tiles[1]?lx[1]-11*u:44*u)),x,ry+r*6.4*u+3.2*u+(1-q)*2.5*u);g.globalAlpha=1}})});
   const y2=.68*H;let spx=7.6*u;st.forEach(([,v],c)=>{font(900,spx,-.04);while(g.measureText(v).width>(c?50:34)*u&&spx>4*u){spx-=u/5;font(900,spx,-.04)}});
   st.forEach(([h,v],c)=>{const x=c?43*u:7*u,q=p(2.2+c*.15,.55,POP);T({x,y:y2,s:q},()=>{g.textAlign='left';g.textBaseline='top';g.fillStyle='rgb(255 255 255/.8)';font(700,3.4*u);g.fillText(h,0,0);font(900,spx,-.04);g.fillStyle=C.lime;g.fillText(v,0,3.4*u*1.2+2*u)})});
   // where the buttons are in the story: the address, so a video can be followed back
   const aq=p(3,.55,POP);T({x:W/2,y:.81*H,s:aq},()=>{font(900,4.4*u);const t='wrapped.builtwithtruto.dev',tw=g.measureText(t).width+9*u;g.fillStyle=C.lime;rr(-tw/2,-5*u,tw,10*u,5*u);g.fill();g.fillStyle='#111';g.textAlign='center';g.textBaseline='middle';g.fillText(t,0,.3*u)});conf()}},
 };
 // the last 2.5 s: where to make one
 const ending=()=>{fill(C.ink);const q=EZ(cl(S/.6));g.globalAlpha=q;g.textAlign='center';g.textBaseline='middle';g.fillStyle='#fff';font(900,7*u,-.025);g.fillText('Make your own Wrapped',W/2,.44*H);
  g.fillStyle=C.lime;font(900,5.2*u);g.fillText('wrapped.builtwithtruto.dev',W/2,.52*H);g.fillStyle='#fff';font(700,3.4*u);const bw=g.measureText('Built with ').width,lw=76*1.9;g.textAlign='left';g.fillText('Built with ',W/2-(bw+lw)/2,.62*H);
  T({x:W/2-(bw+lw)/2+bw,y:.62*H-24*1.9*.55,s:1.9},()=>g.fill(new Path2D(X.WORDMARK)));g.globalAlpha=1};

 // ---------- the timeline: each card for dur × HOLD seconds, as in the player ----------
 const cards=X.CARDS.map(c=>({...c,len:c.dur*HOLD})),starts=[];let at=0;for(const c of cards){starts.push(at);at+=c.len}const total=at+END;
 const built=cards.map((c,k)=>{CT=starts[k];seed=1;const d=B[c.key](c);return d});CT=0;
 // the card k at s seconds in, with the bars and footer the player shows
 function card(k,s){S=s;const c=cards[k];FG=c.fg;fill(c.bg);built[k]();FG=c.fg;
  g.textBaseline='middle';g.fillStyle=FG;g.globalAlpha=.85;font(700,3.4*u);g.textAlign='left';const bw=g.measureText('Built with ').width,lw=76*2.5*u/24,room=W-14*u-lw-bw-5*u;let name=`${D.team} · ${D.year}`;while(g.measureText(name).width>room&&name.length>2)name=name.slice(0,-2)+'…';g.fillText(name,7*u,H-4*u-1.7*u);
  g.fillText('Built with ',W-7*u-lw-bw-u,H-4*u-1.7*u);g.fillStyle=FG;T({x:W-7*u-lw,y:H-4*u-1.7*u-1.4*u,s:2.5*u/24},()=>g.fill(new Path2D(X.WORDMARK)));g.globalAlpha=1;
  const n=cards.length,bw2=(W-6*u-(n-1)*u)/n,bh=Math.max(3,.7*u);cards.forEach((_,i)=>{const x=3*u+i*(bw2+u);g.fillStyle=FG;g.globalAlpha=.3;rr(x,2.4*u,bw2,bh,9);g.fill();g.globalAlpha=1;
   const f=i<k?1:i>k?0:cl(s/c.len);if(f>0){g.save();rr(x,2.4*u,bw2,bh,9);g.clip();g.fillRect(x,2.4*u,bw2*f,bh);g.restore()}})}
 function frame(t){g.setTransform(k0,0,0,k0,0,0);g.globalAlpha=1;let k=starts.findLastIndex(s=>s<=t);if(t>=at){const s0=t-at;if(s0<.34){card(cards.length-1,t-starts.at(-1));wipe(s0,()=>{S=s0;ending()})}else{S=s0;ending()}return}
  const s=t-starts[k];if(k>0&&s<.34){card(k-1,t-starts[k-1]);wipe(s,()=>card(k,s))}else card(k,s)}
 // the player's card change: the new card wipes up from the bottom over the old one (power3.out, .34 s)
 function wipe(s,draw){const q=1-(1-cl(s/.34))**3;g.save();g.beginPath();g.rect(0,H*(1-q),W,H*q+1);g.clip();g.translate(0,(1-q)*.04*H);draw();g.restore()}

 // ---------- sound ----------
  // ---------- sound: rendered on the audio thread while the frames are drawn ----------
 const aac=await canAac(),soundP=aac&&audio(X,total,cards,starts,SFX);

 // ---------- encode ----------
 const target=new ArrayBufferTarget(),mux=new Muxer({target,fastStart:'in-memory',video:{codec:'avc',width:size.w,height:size.h,frameRate:FPS},...(aac?{audio:{codec:'aac',numberOfChannels:2,sampleRate:48000}}:{})});
 let fail=null;const ve=new VideoEncoder({output:(ch,m)=>mux.addVideoChunk(ch,m),error:e=>{fail=e}});ve.configure({codec:size.codec,width:size.w,height:size.h,bitrate:size.w>720?3e6:2e6,framerate:FPS,avc:{format:'avc'}});
let ae=null;try{ // a failure part way still frees the encoders: some browsers have only a few
const frames=Math.round(total*FPS);
 for(let f=0;f<frames;f++){if(fail)throw fail;frame(f/FPS);const vf=new VideoFrame(cv,{timestamp:Math.round(f*1e6/FPS),duration:Math.round(1e6/FPS)});ve.encode(vf,{keyFrame:f%(FPS*2)===0});vf.close();
  while(ve.encodeQueueSize>6)await new Promise(r=>{ve.addEventListener('dequeue',r,{once:true});setTimeout(r,50)});if(f%10===0){onProgress(f/frames);await tick()}}
 await ve.flush();ve.close();
 if(aac){const sound=await soundP;ae=new AudioEncoder({output:(ch,m)=>mux.addAudioChunk(ch,m),error:e=>{fail=e}});ae.configure({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:128000});
  const N=sound.length,L=sound.getChannelData(0),R=sound.getChannelData(1),step=48000;for(let i=0;i<N;i+=step){const n=Math.min(step,N-i),d=new Float32Array(n*2);d.set(L.subarray(i,i+n));d.set(R.subarray(i,i+n),n);
   const ad=new AudioData({format:'f32-planar',sampleRate:48000,numberOfFrames:n,numberOfChannels:2,timestamp:Math.round(i/48000*1e6),data:d});ae.encode(ad);ad.close()}await ae.flush();ae.close()}
 if(fail)throw fail;mux.finalize();onProgress(1);return new Blob([target.buffer],{type:'video/mp4'})}
 finally{for(const e of [ve,ae])if(e&&e.state!=='closed')e.close()}}

// lets the page paint between frames; a message, unlike a timer, isn't slowed down when the tab is in the background
const tick=()=>new Promise(r=>{const m=new MessageChannel();m.port1.onmessage=()=>r();m.port2.postMessage(0)});

// The largest H.264 the browser will encode: 1080 by 1920, else 720 by 1280. null when there is none.
async function pickCodec(){if(!('VideoEncoder' in self))return null;
 for(const [w,h,codecs] of [[1080,1920,['avc1.640028','avc1.4d0028','avc1.42e028']],[720,1280,['avc1.4d001f','avc1.42e01f']]])for(const codec of codecs)
  try{if((await VideoEncoder.isConfigSupported({codec,width:w,height:h,bitrate:5e6,framerate:FPS,avc:{format:'avc'}})).supported)return{w,h,codec}}catch{}return null}

// Where the browser can't encode AAC, the video is silent.
async function canAac(){try{return 'AudioEncoder' in self&&!!(await AudioEncoder.isConfigSupported({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:128000})).supported}catch{return false}}

// The player's music and stings, played into an OfflineAudioContext. The notes are laid on a second at a time, as the render
// reaches them: a note waiting to start still costs its filter every step of the render, so laying all 70 s on at once crawls.
function audio(X,total,cards,starts,SFX){
 const off=new OfflineAudioContext(2,Math.ceil(total*48000),48000),O={ctx:off,on:true};
 // the engine plays into snd: point it at the offline context while notes are laid on (each time synchronously), then put it back
 const into=fn=>{const keep={ctx:snd.ctx,master:snd.master,mus:snd.mus,nz:snd.nz,on:snd.on};try{Object.assign(snd,O);fn()}finally{Object.assign(snd,keep)}};
 O.master=off.createGain();O.master.gain.value=1.5; // louder than the page's .6: phones play videos quietly; the limiter keeps the peaks
 const lim=off.createDynamicsCompressor();lim.threshold.value=-12;lim.ratio.value=8;lim.attack.value=.004;lim.release.value=.2;O.master.connect(lim).connect(off.destination);
 O.mus=off.createGain();O.mus.gain.value=.9;O.mus.connect(O.master);O.nz=off.createBuffer(1,off.sampleRate*3,off.sampleRate);const d=O.nz.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
 // the themes' steps: the drum roll for the work-type card's first 3.2 s (at the player's pace), the band elsewhere; and the stings
 const g=cards.findIndex(c=>c.key==='genre'),parts=g<0?[[0,total-.3,'main']]:[[0,starts[g],'main'],[starts[g],starts[g]+3.2*X.SP,'roll'],[starts[g]+3.2*X.SP,total-.3,'main']],ev=[];
 for(const [from,to,name] of parts){const th=X.TH[name],q=15/th.bpm();for(let i=0,t=from+.1;t<to;t+=q){const k=i++,at=t;ev.push([at,()=>th.play(k,at,q)])}}
 for(const [t,name] of SFX)ev.push([t,()=>X.sfx[name](t-off.currentTime)]);ev.sort((a,b)=>a[0]-b[0]);
 let k=0;const lay=until=>into(()=>{while(k<ev.length&&ev[k][0]<until)ev[k++][1]()});
 lay(1.5);for(let t=1;t<total;t++){const s=t;off.suspend(s).then(()=>{lay(s+1.5);off.resume()})}
 return off.startRendering()}
