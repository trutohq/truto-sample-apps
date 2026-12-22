// Truto Wrapped player, ported from the single-page version: play(D, share) runs the whole story inside #stage.
// Every motion is a Web Animation (so pausing is document.getAnimations()); GSAP drives the card transition.
import {sprite} from '@/engine/sprites.js';
import {snd,sndInit,tone,noise,IN,music} from '@/engine/audio.js';
import {icon,keys,toggleFullscreen,onFullscreen} from '@/engine/ui.js';
import {faceLook,faceSprite,loadImage} from './avatar.js';
import {TEAM} from './team.js';
import {CREW,DEFAULT_LOOK,lookSprite} from '@/lib/look.ts';
import {WORDMARK} from '@/lib/logo.ts';
import {TYPES} from '@/lib/types.ts';
import {wear} from './outfits.js';
import { track } from '@/lib/analytics.ts';
let finished=false; // piece_finish once per visit

export const SAMPLE={sample:1,team:'Truto',year:2026,tools:['GitHub','Jira','Slack'],closed:{total:4812,perDay:13,prs:1690,tickets:3122,weekend:211},friday:{pct:31},
 peak:{day:1,hour:5},longestPr:{number:42,days:214,opened:'2026-02-03',merged:'2026-09-05'},reviewer:{name:'Nitan',count:412},
 reactions:[['🙏',2114],['🔥',1380],['👀',902],['✅',811],['😂',640]],channels:[['#truto-alerts',9412],['#random',8950],['#pr-reviews',6104],['#general',4320],['#fitness-challenge',212]],
 genre:'The 5 am Shipper'};

export function play(D,share){
// Truto Wrapped player: Spotify-Wrapped-style cards built from a team's real numbers (GET /api/wrapped/<share>), or the
// labelled sample when there is no ?s= link. Cards whose data is missing are left out. Every motion is a Web Animation, so pausing is
// document.getAnimations() and a card change cancels its layer's animations. Sprites and the band come from the shared engine.

const $=id=>document.getElementById(id),stage=$('stage');

// ---------- the numbers: a real team's, or the sample ----------

const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAYS=['Mondays','Tuesdays','Wednesdays','Thursdays','Fridays','Saturdays','Sundays'];
const hr=h=>h===0?'midnight':h===12?'noon':(h%12)+(h<12?' am':' pm');
const dt=iso=>{const d=new Date(iso);return MON[d.getUTCMonth()]+' '+d.getUTCDate()};
const plural=(n,w)=>n===1?w:w+'s';
document.title=`${D.team} ${D.year} Wrapped by Truto`;
$('ftl').textContent=D.team+' · '+D.year;$('ch').innerHTML='';$('ch').append(D.team,document.createElement('br'),D.year+' Wrapped');
$('cp').textContent=D.sample?'The team\'s year, from code, tickets and Slack. Made-up numbers.':'Your year, from '+D.tools.join(', ')+'.';
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const C={lime:'#d4ff3a',cobalt:'#2c46ff',tomato:'#ff5b39',pink:'#ff8fd0',sun:'#ffd84a',teal:'#00c2a8',lilac:'#b9a7ff',ink:'#121212',night:'#1b1f5e',cream:'#f4efe6',white:'#ffffff'};

// The sample stars Truto's team. In anyone else's Wrapped the same parts are played by characters who are nobody in particular.
// The team's own people, as pixel photos or as drawn looks, whoever made the Wrapped first. With them in it, nobody is made up.
const REAL=(D.faces||[]).map((f,i)=>f.hair?lookSprite(f):{...faceLook(f,CREW[i%CREW.length]),key:'face'+i});
const CAST=D.sample?TEAM:REAL.length?REAL:TEAM.map((p,i)=>({...CREW[i],n:p.n})),HALF=Math.ceil(CAST.length/2),STARS=REAL.length?CAST.slice(0,4):CAST.slice(9,13);
// The cards name their parts after Truto's team; real people take them in turn.
const who=n=>REAL.length?REAL[TEAM.findIndex(p=>p.n===n)%REAL.length]:CAST.find(p=>p.n===n);
// Personal Wrapped: the only sprite is the person themself, as they made it; nobody else walks on.
// Their Slack photo, as pixels, is the head when they chose that.
const LOOK=lookSprite(D.look||DEFAULT_LOOK),ME=D.face?faceLook(D.face,LOOK):LOOK;
const P=!!D.personal,crew=ns=>P?[ME]:[...new Set(ns.map(who))].filter(Boolean),gang=l=>P?crew([]):l;
const IMG=new Map();
const pose=o=>({arm:'down',mouth:'smile',blink:0,side:0,hold:0,singed:0,ex:'',...o});
const src=(p,o)=>{const q=pose(o),k=p.key+JSON.stringify(q);if(!IMG.has(k))IMG.set(k,wear(p.face?faceSprite(p,q):sprite(p,q),p.wear).toDataURL());return IMG.get(k)};

// ---------- helpers: every one of them builds into the current layer ----------
let layer,tickers=[],seed=1;
const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
const EZ='cubic-bezier(.2,.8,.2,1)',POP='cubic-bezier(.34,1.56,.64,1)';
const E=(tag,cls,txt,par=layer)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;par.append(e);return e};
const NONE={cancel(){},set onfinish(f){}};
const SP=.55,HOLD=.64,LOOP=.8; // pace: things arrive at 55% of their written time, cards stay for 64% (so the last line can be read), loops run at 80%
function A(el,kf,o={}){if(reduce&&o.n===Infinity)return NONE;
 return el.animate(kf,{duration:(reduce?1:(o.d??.6)*1000*(o.n===Infinity?LOOP:SP)),delay:reduce?0:(o.t??0)*1000*SP,easing:o.e||EZ,fill:o.f||'both',iterations:o.n??1,direction:o.dir||'normal'})}
// run fn at t seconds into the card; pauses and cancels with everything else
const at=(t,fn)=>{const a=A(E('i','dummy'),[{opacity:1},{opacity:1}],{t:0,d:Math.max(t,.001),e:'linear'});a.onfinish=()=>fn()}; // no event passed on: the stings take a time
const box=(top,par=layer)=>{const d=E('div','txt',null,par);d.style.top=top+'%';return d};
const up=(el,t,d=.7)=>A(el,[{opacity:0,transform:'translateY(40%)'},{opacity:1,transform:'none'}],{t,d});
const pop=(el,t,d=.55)=>A(el,[{transform:'scale(0)'},{transform:'none'}],{t,d,e:POP});
// a line of kinetic type: each word rises out of its own mask
function words(text,cls,t,par=layer,st=.06){const d=E('div',cls,null,par);text.split(' ').forEach((w,k)=>{const o=E('span','w',null,d),i=E('span',null,w,o);d.append(' ');A(i,[{transform:'translateY(110%)'},{transform:'none'}],{t:t+k*st,d:.7})});return d}
// an emoji from a reactions row [symbol, count, picture?]: custom Slack emoji are pictures, or their plain name if we have none
function emo(r,par){if(!r[2])return E('span',/^:/.test(r[0])?'ename':null,label(r[0]),par);const im=E('img','emo',null,par);im.src=r[2];im.alt=label(r[0]);return im}
const label=s=>s.replace(/^:|:$/g,'').replace(/[_-]+/g,' ');
const fmt=n=>Math.round(n).toLocaleString('en-US'),short=n=>Math.round(n).toLocaleString('en-US',{notation:'compact',maximumSignificantDigits:2}),about=n=>'about '+short(n); // about: channels too big to count whole
function count(el,to,t,d=1.6,f=fmt){const a=A(E('i','dummy'),[{opacity:1},{opacity:1}],{t,d,e:'cubic-bezier(.15,.75,.25,1)'});
 tickers.push(()=>{el.textContent=f(to*(a.effect.getComputedTiming().progress??0))});a.onfinish=()=>{el.textContent=f(to);sfx.ding()}}
function person(p,x,y,h,poses,o={}){if(P)h*=2; // alone on the card, so bigger
 const d=E('div','spr',null,o.par||layer);d.style.cssText=`left:${x}%;top:${y}%;height:${h}cqw;width:${h*2/3}cqw;margin:-${h}cqw 0 0 -${h/3}cqw`;
 // two poses take turns, and each hides while the other shows: a raised arm left underneath looks like a third hand
 [].concat(poses).forEach((ps,k,l)=>{const im=E('img',null,null,d),a=k?0:1;im.src=src(p,ps);im.alt='';im.style.opacity=a;
  if(l.length>1)A(im,[{opacity:a},{opacity:a,offset:.5},{opacity:1-a,offset:.5},{opacity:1-a}],{d:o.fps||.6,e:'linear',n:Infinity})});
 if(o.label){const l=E('div','s',p.n,d);l.style.cssText='position:absolute;top:100%;left:50%;translate:-50% 0;white-space:nowrap;font-size:2.8cqw'}return d}
// the team walking in from one side, bobbing as they go
function walkIn(list,y,h,t,o={}){list.forEach((p,k)=>{const x=o.x0+(k+.5)*(o.w/list.length),d=person(p,x,y,h,[{ex:o.ex||'happy'},{ex:o.ex||'happy',blink:1}],{fps:1.6+k*.13,label:o.label});
 A(d,[{translate:`${o.from??-110}cqw 0`},{translate:'0 0'}],{t:t+k*.12,d:1.1,e:'cubic-bezier(.25,.9,.3,1)'});
 A(d,[{transform:'none'},{transform:'translateY(-6%)'},{transform:'none'}],{t:t+k*.12,d:.28,n:4,e:'ease-out'});
 if(o.dance)A(d,[{transform:'none'},{transform:'translateY(-14%) rotate(-4deg)'},{transform:'none'},{transform:'translateY(-14%) rotate(4deg)'},{transform:'none'}],{t:o.dance+k*.07,d:.9,n:Infinity,e:'ease-in-out',f:'forwards'})})}
// a pixel picture from a string map, cells popping in along the diagonal
function shape(map,col,x,y,w,t,par=layer){const rows=map.trim().split('\n').map(r=>r.trim()),n=rows[0].length,g=E('div','shape',null,par);
 g.style.cssText=`left:${x}%;top:${y}%;width:${w}cqw;margin-left:-${w/2}cqw;grid-template-columns:repeat(${n},1fr)`;
 rows.forEach((r,yy)=>[...r].forEach((c,xx)=>{const q=E('i',null,null,g);if(c!=='.'){q.style.background=typeof col==='string'?col:col[c];q.style.boxShadow='0 0 0 .5px '+q.style.background;A(q,[{transform:'scale(0)'},{transform:'none'}],{t:t+(xx+yy)*.022,d:.32,e:POP})}}));return g}
function confetti(t,cols,n=46){for(let k=0;k<n;k++){const q=E('i','conf'),s=1.2+rnd()*1.8;q.style.cssText=`left:${rnd()*100}%;width:${s}cqw;background:${cols[k%cols.length]}`;
 A(q,[{transform:'translateY(-8cqh) rotate(0)'},{transform:`translateY(112cqh) rotate(${Math.round((rnd()*4-2)*360)}deg)`}],{t:t+rnd()*1.4,d:2.4+rnd()*1.8,e:'cubic-bezier(.3,.1,.6,1)'})}}
// Wrapped's sliding colour bars: in from alternating sides, then a slow drift
function bands(cols,t,y0,h){cols.forEach((c,k)=>{const b=E('div','band'),s=k%2?1:-1;b.style.cssText=`top:${y0+k*h}%;height:${h}%;background:${c}`;
 A(b,[{transform:`translateX(${s*110}%)`,easing:EZ},{transform:`translateX(${s*4}%)`,offset:.12},{transform:`translateX(${-s*4}%)`}],{t:t+k*.09,d:7,e:'linear'})})}
const bg=c=>{layer.style.background=c};
// ---------- each card's own art: a pattern or texture behind the numbers, so no two cards share a look ----------
// a full-bleed backdrop (any CSS background), slowly drifting or turning when asked
function art(css,o={}){const d=E('div','art');d.style.cssText=css;layer.prepend(d);if(o.spin)A(d,[{rotate:'0deg'},{rotate:o.spin}],{d:o.d||30,e:'linear',n:Infinity});
 if(o.drift)A(d,[{translate:'0 0'},{translate:o.drift}],{d:o.d||12,e:'linear',n:Infinity});if(o.t!=null)A(d,[{opacity:0},{opacity:1}],{t:o.t,d:.8});return d}
// rows of repeated outlined type crossing the card, alternate rows running opposite ways
function marquee(text,rows,o={}){const w=E('div','mq');w.style.cssText=`top:${o.top??0}%;rotate:${o.angle??-12}deg;opacity:${o.op??.22};--mc:${o.col||'var(--lfg)'}`;layer.prepend(w);
 for(let k=0;k<rows;k++){const l=E('div','out',(text+' ').repeat(8),w);l.style.fontSize=(o.size||16)+'cqw';A(l,[{translate:k%2?'-50% 0':'0 0'},{translate:k%2?'0 0':'-50% 0'}],{d:o.d||26,e:'linear',n:Infinity})}return w}

// ---------- sound: the engine's band, one loop and a drum roll ----------
// T: seconds from now, so the video can place them on its own clock
const sfx={ding:(T=0)=>{tone(1320,.16,{type:'square',v:.04,at:T});tone(1760,.26,{type:'square',v:.035,at:T+.07})},
 whoosh:(T=0)=>noise(.5,{type:'bandpass',f:300,to:4200,v:.1,q:1.1,at:T}),thud:(T=0)=>{tone(110,.35,{type:'sine',to:40,v:.35,at:T});noise(.12,{f:900,v:.15,at:T})},
 boop:(T=0)=>tone(520,.14,{type:'square',v:.05,to:390,at:T}),crash:(T=0)=>noise(.6,{type:'highpass',f:6000,v:.05,a:.01,at:T})}; // the confetti's: a soft sparkle, not a cymbal
const ROOT=[57,53,48,55],TRI=[[0,3,7],[0,4,7],[0,4,7],[0,4,7]];
const TH={main:{bpm:()=>118,play(s,t,q){const st=s%16,b=Math.floor(s/16)%4,r=ROOT[b];
  if(st%4===0)IN.kick(t,.85);if(st===4||st===12)IN.snare(t,.6);if(st%2)IN.hat(t,.6);
  if([0,3,6,8,11,14].includes(st))IN.bass(t,r-24+(st===8?12:0),q*1.7,.12);
  if(st%2===0)IN.pluck(t,r+TRI[b][(st/2)%3]+(st>=8?12:0),.03);if(st===0&&b===0)IN.crash(t,.35)}},
 roll:{bpm:()=>118,play(s,t){IN.snare(t,.25+Math.min(s,40)/40*.75);if(s%4===0)IN.taiko(t,.45)}}};
let want='main';
// An iPhone on silent mutes Web Audio unless the page says it plays media, as a video would (Safari and in-app browsers, iOS 16.4+).
function sndOn(v){if(v&&navigator.audioSession)navigator.audioSession.type='playback';if(v)sndInit();snd.on=!!(v&&snd.ctx);if(snd.ctx){if(snd.on)snd.ctx.resume();snd.master.gain.setTargetAtTime(snd.on&&!paused?snd.vol:0,snd.ctx.currentTime,.05)}
 $('bSound').setAttribute('aria-pressed',String(snd.on));icon('bSound',snd.on?'sound':'mute','Sound','M')}

// ---------- the cards ----------
const MOON=`...#####.\n.#####...\n.####....\n####.....\n####.....\n####.....\n.####....\n.#####...\n...#####.`;
const SPARK=`..#..\n#.#.#\n.###.\n#.#.#\n..#..`;
const HEART=`.##...##.\n####.####\n#########\n#########\n.#######.\n..#####..\n...###...\n....#....`;
const DISC=`...kkkkk...\n..kkkkkkk..\n.kkwggggkk.\nkkgkkkkkgkk\nkkgklllkgkk\nkkgkl.lkgkk\nkkgklllkgkk\nkkgkkkkkgkk\n.kkgggggkk.\n..kkkkkkk..\n...kkkkk...`;
const dress=p=>({...p,key:p.key+D.genre,wear:D.genre});
// Cards of the person's own, added by an assistant (set_extra_cards). Each is a small scene: their people, and the card's emoji as
// a pixel-art object. Number cards take turns at three scenes, so two in a row never look the same.
// The scene's two colours: the ground (the footer sits on it, so the text colour has to read there) and the slab that stands out.
const PAIR={lime:[C.pink,C.cobalt],cobalt:[C.night,C.lime],tomato:[C.sun,C.ink],pink:[C.sun,C.cobalt],sun:[C.tomato,C.cobalt],teal:[C.lime,C.ink],lilac:[C.lime,C.cobalt],ink:[C.cobalt,C.lime]};
const on=c=>[C.cobalt,C.night,C.ink].includes(c)?'#fff':'#111';
// The emoji as pixel art, n pixels square with hard edges; without one, the spark.
function token(x,n=24){const cv=Object.assign(document.createElement('canvas'),{width:n,height:n}),c=cv.getContext('2d',{willReadFrequently:true});
 if(!x.emoji){const u=Math.floor(n/6),o=(n-5*u)>>1;c.fillStyle=x.b;SPARK.split('\n').forEach((r,y)=>[...r].forEach((q,k)=>{if(q!=='.')c.fillRect(o+k*u,o+y*u,u,u)}));return cv}
 const big=Object.assign(document.createElement('canvas'),{width:192,height:192}),g=big.getContext('2d');g.font='150px system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(x.emoji,96,104);
 c.imageSmoothingQuality='high';c.drawImage(big,0,0,n,n);const d=c.getImageData(0,0,n,n);for(let i=3;i<d.data.length;i+=4)d.data[i]=d.data[i]>110?255:0;c.putImageData(d,0,0);return cv}
// "2.4M" counts up from 0.0M. A value that isn't one plain number stays as it was written.
function tally(v){const m=/^(\D*)(\d[\d,]*)(\.\d+)?(\D*)$/.exec(v);if(!m)return null;const n=parseFloat(m[2].replace(/,/g,'')+(m[3]||'')),k=(m[3]||'.').length-1;
 const f=q=>m[1]+(n*q).toLocaleString('en-US',{minimumFractionDigits:k,maximumFractionDigits:k,useGrouping:m[2].includes(',')})+m[4];return f(1)===v?f:null}
function thing(x,px,py,w){// a bigger one has more pixels, so they stay near the people's in size
 const im=E('img','thing');im.src=token(x,w>50?48:24).toDataURL();im.alt='';im.style.cssText=`left:${px}%;top:${py}%;width:${w}cqw;margin:${-w/2}cqw 0 0 ${-w/2}cqw`;return im}
function fitted(txt,b,max){const n=E('div','big',txt,b);n.style.fontSize=max+'cqw';for(let px=max;px>=8&&n.scrollWidth>n.clientWidth;px-=.5)n.style.fontSize=px+'cqw';return n}
function value(x,b,max,t){const n=fitted(x.value,b,max);up(n,t);at(t,sfx.thud);const f=tally(x.value);if(f)count(n,1,t,1.4,f)}
const CHEER=[{arm:'both',ex:'happy',mouth:'open'},{arm:'both',ex:'happy'}],bobs=(el,d,by)=>A(el,[{translate:'0 0'},{translate:`0 ${by}cqw`}],{d,n:Infinity,dir:'alternate',e:'ease-in-out',f:'none'});
const SCENES={
 // on top of a hill, holding it up
 hill(x,h){art('inset:-40%;background:repeating-conic-gradient(from 0deg at 50% 62%,rgb(255 255 255/.16) 0 9deg,transparent 9deg 18deg)',{spin:'360deg',d:60});
  const hl=E('div','art');hl.style.cssText=`left:-30%;right:-30%;top:80%;bottom:auto;height:160cqw;border-radius:50%;background:${x.a}`;A(hl,[{transform:'translateY(40cqw)'},{transform:'none'}],{t:.1,d:.8});
  const b=box(11);words(x.label,'k',.2,b);value(x,b,30,.5);if(x.line)words(x.line,'j',1.6,b);
  [[13,70],[87,67],[24,76],[77,77]].forEach(([l,t],k)=>{const s=thing(x,l,t,9);pop(s,2.2+k*.15);bobs(s,.9+k*.13,-2)});
  pop(person(h,50,80.6,P?17:34,CHEER,{fps:.5}),.9);const t=thing(x,50,53.5,24);pop(t,1.4);bobs(t,.5,-2.4)},
 // the thing itself, enormous
 giant(x,h){art('background:radial-gradient(circle at 1.2cqw 1.2cqw,rgb(255 255 255/.35) .7cqw,transparent .8cqw) 0 0/4.8cqw 4.8cqw');
  const t=thing(x,60,28,80);A(t,[{transform:'translateY(-110cqw) rotate(-40deg)'},{transform:'rotate(-10deg)'}],{t:.2,d:.9,e:POP});A(t,[{rotate:'-3deg'},{rotate:'4deg'}],{d:1.6,n:Infinity,dir:'alternate',e:'ease-in-out',f:'none'});
  const g=E('div','art');g.style.cssText=`top:52%;background:${x.a};clip-path:polygon(0 7%,100% 0,100% 100%,0 100%)`;A(g,[{transform:'translateY(100%)'},{transform:'none'}],{t:0,d:.7});
  pop(person(h,17,55.6,P?14:28,CHEER,{fps:.5}),1.1);
  const b=box(59);words(x.label,'k',.4,b);value(x,b,26,.7);if(x.line)words(x.line,'j',1.7,b)},
 // the number on every wall, and the thing rolling past
 ticker(x,h){marquee(x.value,10,{top:4,size:18,op:.22});
  const s=E('div','slab');s.style.cssText=`top:24%;background:${x.b};color:${on(x.b)}`;A(s,[{transform:'translateX(-115%) rotate(-5deg)'},{transform:'rotate(-5deg)'}],{t:.1,d:.7});const b=E('div','txt',null,s);b.style.cssText='position:static;padding:0 17cqw';
  words(x.label,'k',.4,b);value(x,b,26,.6);if(x.line)words(x.line,'j',1.6,box(59)); // clear of the slab
  const d=person(h,28,93,P?17:34,[{arm:'out',ex:'happy',mouth:'open'},{arm:'up',side:1,ex:'happy'}],{fps:.35}),t=thing(x,68,86,25);
  for(const e of[d,t])A(e,[{translate:'-120cqw 0'},{translate:'0 0'}],{t:1.2,d:1.4,e:'cubic-bezier(.25,.9,.3,1)'});
  A(d,[{transform:'none'},{transform:'translateY(-7%)'},{transform:'none'}],{d:.35,n:Infinity,e:'ease-out',f:'none'});A(t,[{transform:'none'},{transform:'rotate(360deg)'}],{d:1.6,n:Infinity,e:'linear',f:'none'})},
 // the rows as steps, the first the tallest, with someone on top
 list(x,h){art('inset:0 0 0 -15cqw;background:repeating-linear-gradient(-45deg,transparent 0 5cqw,rgb(255 255 255/.14) 5cqw 10cqw)',{drift:'14.14cqw 0',d:6});words(x.label,'h',.2,box(11));
  const [H,top]=steps(x);let y=top;x.rows.forEach((r,k)=>{const c=tread(x)[k],s=E('div','step');s.style.cssText=`top:${y}cqw;height:${H[k]+(k===x.rows.length-1?40:.2)}cqw;background:${c};color:${on(c)}`;y+=H[k];
   A(s,[{transform:`translateX(${k%2?110:-110}%)`},{transform:'none'}],{t:.4+k*.18,d:.7});at(.5+k*.18,sfx.boop);const i=E('div',null,null,s);i.style.height=H[k]+'cqw';E('span','nm',r.name,i);if(r.value)fitted(r.value,i,H[k]*.42)});
  const yp=top/1.7778;pop(person(h,76,yp+.3,P?14:28,CHEER,{fps:.5}),1.2);const t=thing(x,46,yp-5.6,17);pop(t,1.5);A(t,[{translate:'0 0'},{translate:'0 -7cqw'},{translate:'0 0'}],{t:2.4,d:.9,n:Infinity,e:'ease-in-out',f:'none'})},
 // said out loud
 line(x,h){const g=E('div','art');g.style.cssText=`left:-30%;right:-30%;top:86%;bottom:auto;height:160cqw;border-radius:50%;background:${x.a}`;art('background:repeating-conic-gradient(from 0deg at 28% 72%,rgb(255 255 255/.16) 0 9deg,transparent 9deg 18deg)');
  const b=box(0);b.style.top='auto';b.style.bottom='45%';words(x.label,'k',.2,b);const s=E('div','say',null,b);A(s,[{transform:'scale(0)'},{transform:'none'}],{t:.5,d:.5,e:POP});words(x.line,x.line.length>36?'h':'h hh',.9,s);at(.5,sfx.boop);
  up(person(h,28,92,P?24:46,[{ex:'happy',mouth:'open'},{ex:'happy',arm:'out',side:1}],{fps:.45}),.1);const t=thing(x,72,78,32);pop(t,1.5);bobs(t,.8,-3)}};
// The steps' heights in cqw, tallest first, and where they start (they end above the footer).
const steps=x=>{const H=[[62],[46,36],[36,28,24]][x.rows.length-1];return [H,161-H.reduce((a,b)=>a+b)]};
// The last step is always the ground colour: the footer sits on it.
const tread=x=>[[x.a],[x.b,x.a],[x.b,'#fff',x.a]][x.rows.length-1];
function extraCard(x,i,all){const [a,b]=PAIR[x.colour]||PAIR.lime,scene=x.layout==='number'?['hill','giant','ticker'][all.slice(0,i).filter(y=>y.layout==='number').length%3]:x.layout,h=P?ME:STARS[i%STARS.length],y={...x,a,b,scene,h};
 return {x:y,bg:C[x.colour]||C.lime,fg:on(C[x.colour]),dur:8.5,b(){SCENES[scene](y,h)}}}
const CARDS=[
// 0 cold open
{bg:C.ink,fg:'#fff',dur:7,b(){marquee(D.year+' WRAPPED',6,{top:38,size:15,op:.14,angle:-14});bands([C.lime,C.cobalt,C.tomato,C.pink],.1,9,7.5);sfx.whoosh();
 const big=E('div','big',String(D.year));big.style.cssText='position:absolute;left:0;right:0;top:44%;text-align:center;font-size:34cqw;color:#fff';
 A(big,[{transform:'scale(2.4)',opacity:0},{transform:'none',opacity:1}],{t:.7,d:.8});at(.9,sfx.thud);
 const b=box(P?63:62);words(D.team+',','k',1.3,b);words('this was your year.','h',1.6,b);
 walkIn(gang(CAST.slice(0,HALF)),P?92:85,P?15:12,2.4,{x0:2,w:96});if(!P)walkIn(CAST.slice(HALF),94,13,3.1,{x0:2,w:96,from:110})}},
// 1 the big number
{need:'closed',bg:C.lime,fg:'#111',dur:7.5,b(){seed=11;art('background:radial-gradient(circle at 1.2cqw 1.2cqw,rgb(17 17 17/.16) .7cqw,transparent .8cqw) 0 0/4.8cqw 4.8cqw;-webkit-mask:linear-gradient(transparent 55%,#000);mask:linear-gradient(transparent 55%,#000)');
 const strip=E('div','strip');const st=E('div','out',((!D.closed.tickets?'PULL REQUESTS':!D.closed.prs?'TICKETS':'TICKETS · PULL REQUESTS')+' · ').repeat(6),strip);A(strip,[{transform:'translateX(-110%)'},{transform:'none'}],{t:2.4,d:.7});A(st,[{translate:'0 0'},{translate:'-50% 0'}],{d:22,e:'linear',n:Infinity});
 const M=D.closed.more?'+':'',L=fmt(D.closed.total).length+M.length,n=E('div','big vert','0');n.style.fontSize=Math.min(40,150/L)+'cqw';A(n,[{opacity:0,transform:'translateY(30%)'},{opacity:1,transform:'none'}],{t:.6,d:.5});count(n,D.closed.total,.7,1.9,v=>fmt(v)+M);
 const b=box(14);b.style.right='38cqw';words(P?'This year you closed':'Together you closed','h',.2,b);
 words(!D.closed.tickets?'pull requests.':!D.closed.prs?'tickets.':'tickets and pull requests.','k',2.2,b);}},
// 2 Friday night club
{need:'friday',bg:C.night,fg:'#fff',dur:8,b(){seed=21;bg('linear-gradient(#070923,'+C.night+' 55%,#4a2a86)');art('background:radial-gradient(circle,#ffd84a .55cqw,transparent .65cqw) 0 0/3.2cqw 3.2cqw;-webkit-mask:linear-gradient(transparent 62%,#000 100%);mask:linear-gradient(transparent 62%,#000 100%);opacity:.5');
 for(let k=0;k<22;k++){const q=E('i','conf');q.style.cssText=`left:${rnd()*100}%;top:${4+rnd()*36}%;width:${.6+rnd()*.8}cqw;background:#fff`;A(q,[{opacity:.15},{opacity:1}],{t:rnd()*2,d:.6+rnd(),n:Infinity,dir:'alternate',e:'ease-in-out'})}
 const m=shape(MOON,'#fff4b8',80,11,16,.2);A(m,[{translate:'0 -30cqw'},{translate:'0 0'}],{t:0,d:1.4});
 const ck=E('div','big','5:59 pm');ck.style.cssText='position:absolute;left:7cqw;top:12%;font-size:11cqw;color:#ffd84a;padding:1.6cqw 3cqw;background:#0c0e33;border-radius:2cqw';up(ck,.3);
 at(1.4,()=>{ck.textContent='6:00 pm';sfx.boop()});at(2.1,()=>{ck.textContent='6:01 pm';sfx.boop();A(ck,[{transform:'scale(1.15)'},{transform:'none'}],{d:.3,e:POP})});
 const b=box(30);words('Friday nights','k',1,b);const n=E('div','big','0%',b);count(n,D.friday.pct,1.7,1.5,v=>Math.round(v)+'%');
 words('of Friday\'s work closed after 6 pm.','h',2.6,b);
 crew(['Roopi','Nachi','Uday']).forEach((p,k)=>{const d=person(p,22+k*28,93,17,[{ex:'tired'},{ex:'tired',blink:1}],{fps:2.2+k*.3});up(d,.6+k*.15);
  at(4.8+k*.25,()=>{const w=person(p,22+k*28,93,17,[{ex:'happy'},{ex:'happy',blink:1}],{fps:.3});d.remove();A(w,[{translate:'0 0'},{translate:'90cqw 0'}],{d:1.6,e:'ease-in'});A(w,[{transform:'none'},{transform:'translateY(-6%)'},{transform:'none'}],{d:.28,n:6})})})}},
// 3 peak hour
{need:'peak',bg:C.tomato,fg:'#111',dur:8,b(){seed=31;art('background:repeating-conic-gradient(from 0deg at 50% 118%,rgb(255 255 255/.13) 0 7.5deg,transparent 7.5deg 15deg)');const g=E('div','shape');g.style.cssText='left:9cqw;right:5cqw;top:15%;grid-template-columns:repeat(24,1fr);gap:.4cqw';
 const pk=D.peak,v=(d,h)=>d===pk.day&&h===pk.hour?1:pk.grid?Math.min(.9,.04+pk.grid[d][h]*.86):(()=>{let x=h>=9&&h<=18?.35+.35*rnd():.04+.1*rnd();if(d>4)x*=.3;return x})();
 let hot;for(let d=0;d<7;d++)for(let h=0;h<24;h++){const q=E('i',null,null,g),x=v(d,h);q.style.background=x===1?C.lime:`rgb(17 17 17/${x.toFixed(2)})`;q.style.borderRadius='.4cqw';
  A(q,[{transform:'scale(0)'},{transform:'none'}],{t:.3+(d+h)*.03,d:.3,e:POP});if(x===1){hot=q;q.style.transformOrigin='100% 50%'}}
 const dl=E('div','s');dl.style.cssText='position:absolute;left:5cqw;top:15%;display:grid;gap:.4cqw;font:700 var(--t-2xs)/1 var(--font-archivo)';'MTWTFSS'.split('').forEach(c=>{const s=E('span',null,c,dl);s.style.height='3.2cqw'});
 A(hot,[{transform:'none',boxShadow:'0 0 0 0 #111'},{transform:'scale(1.9)',boxShadow:'0 0 0 .5cqw #111'}],{t:2.8,d:.5,e:POP,f:'forwards'});at(2.8,sfx.ding);
 const b=box(38);words('Your busiest hour','k',2.4,b);const n=E('div','big out',hr(pk.hour),b);n.style.fontSize=Math.min(28,140/hr(pk.hour).length)+'cqw';A(n,[{transform:'scale(.2)',opacity:0},{transform:'none',opacity:1}],{t:3.1,d:.6,e:POP});
 words(DAYS[pk.day]+', mostly.','h',3.6,b);}},
// 4 the PR that would not die
{need:'longestPr',bg:C.cobalt,fg:'#fff',dur:8.5,b(){art('background:linear-gradient(rgb(255 255 255/.22) .25cqw,transparent .25cqw) 0 0/100% 30cqw,linear-gradient(90deg,rgb(255 255 255/.22) .25cqw,transparent .25cqw) 0 0/30cqw 100%,linear-gradient(rgb(255 255 255/.08) .15cqw,transparent .15cqw) 0 0/100% 6cqw,linear-gradient(90deg,rgb(255 255 255/.08) .15cqw,transparent .15cqw) 0 0/6cqw 100%');const L=D.longestPr,m0=new Date(L.opened).getUTCMonth(),m1=new Date(L.merged).getUTCMonth()+12*(new Date(L.merged).getUTCFullYear()-new Date(L.opened).getUTCFullYear());const cd=E('div','card');cd.style.cssText='left:14cqw;right:14cqw;top:12%;height:18%;background:#fff;color:#111;padding:3.4cqw';up(cd,.2);
 E('div','big','#'+L.number,cd).style.fontSize='11cqw';const mo=E('div','k','Opened '+dt(L.opened),cd);mo.style.marginTop='2cqw';
 const ms=[];for(let k=m0+1;k<=m1;k++)ms.push(MON[k%12]);ms.slice(-7).forEach((m,k)=>at(1+k*.42,()=>{mo.textContent='Still open · '+m;sfx.boop()}));
 A(cd,[{background:'#ffffff'},{background:'#e9dca8'}],{t:1,d:3,e:'linear'});
 const th=E('i','conf',null,cd);th.style.cssText='left:78%;top:0;width:.4cqw;aspect-ratio:auto;height:0;background:#111';A(th,[{height:'0'},{height:'9cqw'}],{t:2.2,d:1.2});
 const sp=E('i','conf',null,cd);sp.style.cssText='left:76.8%;width:2.8cqw;background:#111;border-radius:.6cqw';A(sp,[{top:'0'},{top:'9cqw'}],{t:2.2,d:1.2});
 const st=E('div','stamp','MERGED');st.style.cssText+='left:44cqw;top:23.5%;color:'+C.lime+';background:'+C.cobalt;
 A(st,[{transform:'scale(3) rotate(-8deg)',opacity:0},{transform:'rotate(-8deg)',opacity:1}],{t:4,d:.35,e:'cubic-bezier(.5,0,.75,0)'});at(4.3,()=>{mo.textContent='Merged '+dt(L.merged);sfx.thud();confetti(0,[C.lime,'#fff',C.pink],30)});
 const b=box(37);words('The PR that would not die','k',.6,b);const n=E('div','big','0',b);n.style.fontSize='17cqw';count(n,L.days,1,3,v=>Math.round(v)+' days');
 const j=E('div','more',null,b);const nsp=Math.floor(L.days/14);words(nsp>=2?`It outlived ${nsp} sprints.`:'Worth the wait.','j',5.4,j);
 const U=crew(['Uday'])[0];if(U){const d=person(U,86,93,17,[{ex:'tired'},{ex:'tired',blink:1}]);up(d,.5);at(4.3,()=>{const h=person(U,86,93,17,[{arm:'both',mouth:'open',ex:'happy'},{arm:'down',mouth:'open',ex:'happy'}],{fps:.4});d.remove()})}}},
// 6 thank-you card
{need:'reviewer',bg:C.sun,fg:'#111',dur:8,b(){seed=61;art('inset:-40%;background:repeating-conic-gradient(from 0deg at 50% 38%,#ffe98a 0 9deg,transparent 9deg 18deg)',{spin:'360deg',d:60,t:0});const RV=D.reviewer,me=D.team==='Truto'&&RV.name==='Nitan'&&!RV.self;const ht=shape(HEART,C.tomato,50,13,40,.2);A(ht,[{transform:'none'},{transform:'scale(1.08)'},{transform:'none'}],{t:1,d:.6,n:Infinity,e:'ease-in-out'});
 const p=RV.self?ME:D.sample&&who(RV.name)||CREW[6];if(p)pop(person(p,50,62,RV.self?20:30,[{arm:'up',side:1,ex:'happy',mouth:'open'},{arm:'out',side:1,ex:'happy',mouth:'open'}],{fps:.5}),.9);
 const b=box(64);b.style.textAlign='center';words(RV.self?'You gave':'Most generous reviewer','k',1.3,b);if(!RV.self)words(me?'Nitan\'s Claudes':RV.name,'h',1.7,b);const n=E('div','big','0',b);count(n,RV.count,2,1.6,v=>fmt(v)+' '+plural(Math.round(v),'review'));n.style.fontSize='12cqw';
 
 if(me)[[20,34],[80,34],[20,50]].forEach(([x,y],k)=>{const c=shape(SPARK,'#d97757',x,y,9,1.4+k*.35);A(c,[{transform:'rotate(0)'},{transform:'rotate(90deg)'}],{t:2+k*.2,d:1.2,n:Infinity,e:'steps(2,end)'})});confetti(3.6,[C.tomato,C.cobalt,'#fff',C.pink])}},
// 7 reaction of the year
{need:'reactions',bg:C.teal,fg:'#111',dur:8.5,b(){seed=71;const rg=art('background:repeating-radial-gradient(circle at 30% 24%,transparent 0 5cqw,rgb(17 17 17/.1) 5cqw 6cqw)');A(rg,[{scale:'1'},{scale:'1.18'}],{d:2.4,e:'ease-out',n:Infinity});rg.style.transformOrigin='30% 24%';const [best,...rest]=D.reactions,[top1,c1]=best;if(best[2]||!/^:/.test(top1))for(let k=0;k<26;k++){const r=E('span','rain');emo(best,r);r.style.left=rnd()*92+'%';A(r,[{transform:'translateY(-10cqh) rotate(-20deg)'},{transform:'translateY(110cqh) rotate(20deg)'}],{t:rnd()*2.2,d:1.8+rnd(),e:'cubic-bezier(.4,0,.8,.6)'})}
 const b=box(12);words(P?'Your most-received reaction':'Your reaction of the year','k',.3,b);b.style.textAlign='center';const e=E('div','big top hero',null,b);emo(best,e).classList.add('heroemo');if(D.about)E('small',null,'about',e);const n=E('span',null,'0',e);count(n,c1,.8,1.8,D.about?short:fmt);
 const lb=box(64);rest.slice(0,2).forEach((row,k)=>{const r=E('div','row',null,lb);emo(row,E('span','nm em',null,r));E('span','v',(D.about?about:fmt)(row[1]),r);A(r,[{transform:'translateX(110%)'},{transform:'none'}],{t:3+k*.18,d:.6})});
 crew(['Yuvraj']).forEach((p,k)=>{const d=person(p,86,95,P?11:16,[{arm:'both',ex:'happy',mouth:'open'},{arm:'out',ex:'happy'}],{fps:.5+k*.1});pop(d,3.6+k*.15)})}},
// 8 loudest channels
{need:'channels',bg:C.cream,fg:'#111',dur:8.5,b(){art('background:linear-gradient(transparent calc(100% - .25cqw),rgb(17 17 17/.14) 0) 0 0/100% 8cqw');const hs=E('div','big out','#');hs.style.cssText='position:absolute;right:-6cqw;bottom:6%;font-size:90cqw;opacity:.14;line-height:.8';A(hs,[{rotate:'-20deg',opacity:0},{rotate:'0deg',opacity:.14}],{t:.2,d:1.2});const b=box(12);words(P?'Where you talked most':D.channels.length>1?'Your loudest channels':'Your loudest channel','h',.2,b);
 const L=D.channels.slice(0,3).map(([n,v],k)=>[n,v,[C.tomato,C.cobalt,C.teal,C.pink,C.sun][k]]),mx=L[0][1],lb=box(26);
 L.forEach(([nm,v,c],k)=>{const r=E('div','row',null,lb);r.style.flexWrap='wrap';r.style.margin='0 0 2.2cqw';r.style.rowGap='1.6cqw';E('span','nm',nm,r);const vv=E('span','v','0',r);
  const bar=E('div','bar',null,r);bar.style.cssText+=`flex:none;width:${Math.max(2,v/mx*100)}%;margin-right:${Math.min(98,100-v/mx*100)}%;background:${c}`;up(r,.6+k*.15);A(bar,[{transform:'scaleX(0)'},{transform:'none'}],{t:1+k*.15,d:1.4});count(vv,v,1+k*.15,1.4,D.about?.includes(nm)?about:fmt)});
 crew(['Raaj','Gautham']).forEach((p,k)=>{const d=person(p,78+k*12,93,14,[{ex:'shock',arm:'both'},{ex:'shock',arm:'out'}],{fps:.35});up(d,4.4+k*.1)})}},
// 9 meetings
{need:'meetings',bg:C.lilac,fg:'#111',dur:8.5,b(){seed=91;art('left:62%;top:64%;width:110cqw;height:110cqw;margin:-55cqw 0 0 -55cqw;border-radius:50%;background:repeating-conic-gradient(rgb(17 17 17/.12) 0 1deg,transparent 1deg 30deg),radial-gradient(circle,rgb(255 255 255/.35) 0 40%,transparent 40.5%)');const hand=art('left:62%;top:64%;width:110cqw;height:110cqw;margin:-55cqw 0 0 -55cqw',{spin:'360deg',d:9});const hn=E('i',null,null,hand);hn.style.cssText='position:absolute;left:calc(50% - .6cqw);top:8%;width:1.2cqw;height:42%;background:#111;opacity:.35;border-radius:1cqw';const g=E('div','shape');g.style.cssText='left:8cqw;right:8cqw;top:12%;grid-template-columns:repeat(5,1fr);gap:1cqw';
 const cells=[];for(let k=0;k<45;k++){const q=E('i',null,null,g);q.style.cssText='aspect-ratio:2.6;border-radius:.8cqw;background:rgb(17 17 17/.08)';cells.push(q)}
 const ord=cells.map((c,k)=>[rnd(),c]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]).slice(0,41);
 ord.forEach((q,k)=>{const f=E('i',null,null,q);f.style.cssText=`display:block;height:100%;aspect-ratio:auto;border-radius:.8cqw;background:${[C.ink,C.cobalt,'#fff'][k%3]}`;A(f,[{transform:'scale(0)'},{transform:'none'}],{t:.4+3*Math.sqrt(k/41),d:.3,e:POP})});
 const DY='MTWTF',hd=E('div','s');hd.style.cssText='position:absolute;left:8cqw;right:8cqw;top:9%;display:grid;grid-template-columns:repeat(5,1fr);text-align:center;font-weight:800';[...DY].forEach(c=>E('span',null,c,hd));
 const b=box(56);words('Time in meetings this year','k',1,b);const n=E('div','big','0',b);count(n,D.meetings.hours,1.3,2.4,v=>fmt(v)+' h');n.style.fontSize='19cqw';
 const j=E('div','more',null,b);words(D.meetings.quick?`${fmt(D.meetings.quick)} quick ${plural(D.meetings.quick,'sync')}. None were quick.`:'Not one quick sync. Respect.','j',4.2,j);
 const W=crew(['Wahab'])[0];if(W)up(person(W,84,95,16,[{ex:'tired',blink:1},{ex:'tired',blink:1,mouth:'open'}],{fps:1.6}),4.6);
 for(let k=0;k<3;k++){const z=E('div','k','z');z.style.cssText=`position:absolute;left:${86+k*3}%;top:${84-k*2.5}%`;A(z,[{transform:'none',opacity:0},{opacity:1,offset:.3},{transform:'translate(4cqw,-10cqw)',opacity:0}],{t:5+k*.4,d:1.6,n:Infinity})}}},
// 10 the work type
{need:'genre',bg:C.ink,fg:'#fff',dur:9.5,b(){want='roll';[[-1,0],[1,.4]].forEach(([s2,t])=>{const sp=art(`background:conic-gradient(from ${180-s2*18}deg at ${50-s2*55}% -6%,transparent 0deg,rgb(212 255 58/.28) 6deg,rgb(212 255 58/.28) 14deg,transparent 20deg)`);A(sp,[{rotate:`${-s2*8}deg`},{rotate:`${s2*8}deg`}],{t,d:3.2,e:'ease-in-out',n:Infinity,dir:'alternate'});sp.style.transformOrigin=`${50-s2*55}% 0`});const nm=D.genre.toUpperCase().replace(/^THE /,'').replace(/\b(AM|PM)\b/g,m=>m.toLowerCase()),GW=nm.split(' ').reduce((l,w)=>{const p=l.at(-1);if(p&&(p+' '+w).length<8)l[l.length-1]=p+' '+w;else l.push(w);return l},[]),gl=Math.max(...GW.map(w=>w.length));const b=box(12);b.style.textAlign='center';words(P?'You are…':'Your team is…','h',.2,b);if(/^The /.test(D.genre))words('The','h',3.1,box(23)).parentNode.style.textAlign='center';
 const dk=shape(DISC,{k:'#222',g:'#3a3a3a',w:'#fff',l:C.lime},50,26,52,.4);A(dk,[{transform:'rotate(0)'},{transform:'rotate(360deg)'}],{t:.4,d:.9,n:Infinity,e:'linear'});
 at(3.2,()=>{want='main';sfx.crash();sfx.thud();const fl=E('i','conf');fl.style.cssText='inset:0;width:auto;aspect-ratio:auto;background:#fff;z-index:3';A(fl,[{opacity:1},{opacity:0}],{d:.6});
  A(dk,[{opacity:1},{opacity:0,transform:'scale(.4)'}],{d:.3})});
 const g=box(29);g.style.textAlign='center';GW.forEach((w,r)=>{const l=E('div','big',null,g);l.style.cssText=`font-size:${Math.min(22,108/gl)}cqw;color:${C.lime}`;[...w].forEach((c,k)=>{const s=E('span',null,c===' '?'\u00a0':c,l);s.style.display='inline-block';A(s,[{transform:'translateY(-60cqh)'},{transform:'none'}],{t:3.3+(r*5+k)*.06,d:.5,e:POP})})});
  const j=box(59);j.style.textAlign='center';words(TYPES[D.genre]||'','j',5.2,j);
 walkIn(gang(STARS).map(dress),94,P?18:20,3.6,{x0:6,w:88,from:110,dance:5})}},
// 11 summary, laid out like Spotify's Wrapped summary card: one big square picture (the cast, where Spotify puts the top artist),
// two numbered top-5 lists side by side, then two headline numbers. Save image draws the same card (summaryPng).
{bg:C.cobalt,fg:'#fff',dur:14,b(){seed=111;want='main';
 const sq=E('div','sq');A(sq,[{transform:'scale(.6) rotate(-6deg)',opacity:0},{transform:'none',opacity:1}],{t:.15,d:.7,e:POP});
 const cast=(P?[ME]:STARS).map(dress),n=cast.length;up(E('h2','sqt',`Your ${D.year} Wrapped`),.05);
 cast.forEach((p,k)=>{const d=person(p,50+(k-(n-1)/2)*(P?0:10.5),42.2,P?16:13,[{arm:'up',side:1,ex:'happy',mouth:'open'},{arm:'out',side:1,ex:'happy'}],{fps:.5+k*.07});
  A(d,[{translate:'0 4cqw',opacity:0},{translate:'0 0',opacity:1}],{t:.6+k*.1,d:.5,e:POP})});
 // Pranasri's layout: the first list as lines, reactions as a 2 by 2 grid of tiles
 const L=topLists(),cols=E('div','sqcols');L.forEach(([h,rows],c)=>{const col=E('div',null,null,cols);E('h3',null,h,col);const tiles=rows[0]?.[1]!==undefined,box_=tiles?E('div','sqtiles',null,col):col;
  rows.forEach(([v,img],r)=>{const li=E(tiles?'span':'div',tiles?null:'sqli',null,box_);const b=tiles?li:E('b',null,null,li);if(tiles)emo([v,0,img],b);else b.textContent=v;(tiles?pop:up)(li,1.1+c*.25+r*.08)})});
 const st=E('div','sqst');stats().forEach(([h,v],c)=>{const d=E('div',null,null,st);E('h3',null,h,d);E('b',null,v,d);pop(d,2.2+c*.15)});
 // both numbers share one size (the one that fits the longer), so they sit on one baseline
 const sb=[...st.querySelectorAll('b')];for(let px=7.6;px>=4&&sb.some(b=>b.scrollWidth>b.clientWidth);px-=.2)sb.forEach(b=>b.style.fontSize=px+'cqw');
 const tr=box(79);
 const ac=E('div','acts',null,tr);[['Save image',saveImage],[video&&phone(video)?'Share video':'Save video',saveVideo],['Share',shareLink]].forEach(([l,f],k)=>{const b=E('button','cta',l,ac);b.style.cssText+=k?'background:none;color:#fff;box-shadow:inset 0 0 0 .6cqw #fff':'background:'+C.lime+';color:#111';b.onclick=e=>{e.stopPropagation();f(b)};pop(b,3+k*.1)});
 // One link only: the footer badge already points to Truto, and a third line made the card crowded.
 const mk=E('a','mine','Make your own Wrapped →',tr);mk.href=utm(location.origin+'/','summary_card');mk.target='_blank';mk.rel='noopener';up(mk,3.2);
 at(2.2,sfx.crash);confetti(2.2,[C.lime,C.pink,C.sun,'#fff'],30)}}];

// The two top-4 lists: [heading, [[text, picture?]...]]. No rank numbers: the lists are already in order. Channels and reactions when Slack is in, else people and tools.
// Four, so the reactions fill a 2 by 2 grid of tiles beside four channel lines. A reaction row's picture is null for a plain emoji, so rows with a second item are reactions.
function topLists(){const ch=D.channels?.length&&[P?'Where you talked':'Top channels',D.channels.slice(0,4).map(c=>[c[0]])],
 re=D.reactions?.length&&[P?'Reactions you got':'Top reactions',D.reactions.slice(0,4).map(r=>[label(r[0]),r[2]??null])],
 pe=!P&&STARS.some(p=>p.name)&&['Top people',STARS.filter(p=>p.name).slice(0,4).map(p=>[p.name])],rp=D.repos?.length&&[P?'Your top repos':'Top repos',D.repos.slice(0,4).map(r=>[r[0]])],to=['Tools',D.tools.slice(0,4).map(t=>[t])];
 return [ch,re,pe,rp,to].filter(Boolean).slice(0,2)}
// The two big numbers under the lists.
const stats=()=>[D.closed?[P?'Closed':'Closed together',fmt(D.closed.total)+(D.closed.more?'+':'')]:D.meetings?['Meeting hours',fmt(D.meetings.hours)]:['Tools',String(D.tools.length)],
 ['Work type',(D.genre||(P?'My year':'Our year')).replace(/^The /,'')]];

// ---------- sharing: every link carries its own UTM so signups can be traced to the card or link ----------
const utm=(u,content)=>{const x=new URL(u);x.search=new URLSearchParams({utm_source:'truto_wrapped',utm_medium:D.personal?'personal':'team',utm_campaign:'truto_wrapped',utm_content:content}).toString();return x.href};
const shareUrl=()=>{const x=new URL(utm(location.origin+location.pathname,'share_link'));if(share)x.searchParams.set('s',share);return x.href};
function flash(b,t){const o=b.textContent;b.textContent=t;setTimeout(()=>b.textContent=o,1600)}
async function shareLink(b){track('piece_share');const url=shareUrl();try{if(navigator.share)try{await navigator.share({title:document.title,text:D.genre?`${P?'I\'m':'We\'re'} ${D.genre}. Which one are you?`:undefined,url});return}catch(e){if(e.name==='AbortError')return} // a refused share sheet falls back to copying
await navigator.clipboard.writeText(url);flash(b,'Link copied')}catch(e){flash(b,'Could not share')}}
// The summary as a 1080x1920 PNG, drawn straight on a canvas (fonts are already loaded by the page).
async function summaryPng(){const AR=getComputedStyle(stage).fontFamily;const W=1080,H=1920,u=W/100,cv=Object.assign(document.createElement('canvas'),{width:W,height:H}),g=cv.getContext('2d');
 const fit=(t,w,px,wt)=>{do g.font=`${wt} ${px}px ${AR}`;while(g.measureText(t).width>w&&(px-=2)>16)};
 const trim=(t,w)=>{while(g.measureText(t).width>w&&t.length>2)t=t.slice(0,-2)+'…';return t};
 g.fillStyle=C.cobalt;g.fillRect(0,0,W,H);g.textBaseline='top';
 // the card's layout (Pranasri's): a title, the square, channels as lines and reactions as 2 by 2 tiles, the two numbers, and the address
 g.fillStyle='#fff';g.textAlign='center';g.font=`900 ${7.6*u}px ${AR}`;g.fillText(`Your ${D.year} Wrapped`,W/2,.086*H);g.textAlign='left';
 const s0=26*u,sw=48*u,sy=.164*H;g.fillStyle='rgb(0 0 0/.25)';g.fillRect(s0,sy+2*u,sw,sw);g.fillStyle=C.lime;g.fillRect(s0,sy,sw,sw);g.fillStyle=C.pink;g.beginPath();g.arc(W/2,sy+sw*.62,sw*.271,0,7);g.fill();
 g.imageSmoothingEnabled=false;const up1=pose({arm:'up',side:1,ex:'happy',mouth:'open'}),cast=(P?[ME]:STARS).map(dress),n=cast.length,ch=(P?32:13)*u,feet=.422*H;
 cast.forEach((p,k)=>{const x=W/2+(k-(n-1)/2)*(P?0:10.5)*u;g.drawImage(wear(p.face?faceSprite(p,up1):sprite(p,up1),D.genre),x-ch/3,feet-ch,ch*2/3,ch)});
 const L=topLists(),pics=await Promise.all(L.flatMap(([,rows])=>rows.map(r=>r[1]?loadImage(r[1]).catch(()=>null):null)));let pi=0;const ly=.475*H,ry=ly+3.4*u*1.2+2*u;
 const tiles=L.map(([,rows])=>rows[0]?.[1]!==undefined),lx=L.map(([h,rows],c)=>{if(!c)return 7*u;if(tiles[c])return 63*u;g.font=`800 ${4*u}px ${AR}`;const w=Math.max(...rows.map(([v])=>g.measureText(v).width));g.font=`700 ${3.4*u}px ${AR}`;return 93*u-Math.min(40*u,Math.max(w,g.measureText(h).width))});
 L.forEach(([h,rows],c)=>{const x=lx[c];g.fillStyle='rgb(255 255 255/.8)';g.font=`700 ${3.4*u}px ${AR}`;g.fillText(h,x,ly);
  rows.forEach(([v],r)=>{const pic=pics[pi++];g.fillStyle='#fff';
   if(tiles[c]){const tx=x+(r%2)*16*u,ty=ry+Math.floor(r/2)*12.5*u;g.fillStyle='rgb(255 255 255/.16)';g.beginPath();g.roundRect(tx,ty,14*u,10.5*u,2.4*u);g.fill();g.fillStyle='#fff';g.textAlign='center';g.textBaseline='middle';
    if(pic){const z=6*u/Math.max(pic.width,pic.height);g.drawImage(pic,tx+7*u-pic.width*z/2,ty+5.25*u-pic.height*z/2,pic.width*z,pic.height*z)}else{g.font=/^\w/.test(v)?`800 ${2.6*u}px ${AR}`:`400 ${6*u}px ${AR}`;g.fillText(trim(v,12*u),tx+7*u,ty+5.25*u)}g.textAlign='left';g.textBaseline='top'}
   else{g.font=`800 ${4*u}px ${AR}`;g.textBaseline='middle';g.fillText(trim(v,c?40*u:tiles[1]?lx[1]-11*u:44*u),x,ry+r*6.4*u+3.2*u);g.textBaseline='top'}})});
 const SV=stats();let spx=7.6*u;SV.forEach(([,v],c)=>{fit(v,(c?50:34)*u,spx,900);spx=Math.min(spx,parseFloat(g.font.split(' ')[1]))});
 SV.forEach(([h,v],c)=>{const x=c?43*u:7*u,y=.68*H;g.fillStyle='rgb(255 255 255/.8)';g.font=`700 ${3.4*u}px ${AR}`;g.fillText(h,x,y);g.fillStyle=C.lime;g.font=`900 ${spx}px ${AR}`;g.fillText(v,x,y+3.4*u*1.2+2*u)});
 g.font=`900 ${4.4*u}px ${AR}`;const ad='wrapped.builtwithtruto.dev',aw=g.measureText(ad).width+9*u;g.fillStyle=C.lime;g.beginPath();g.roundRect(W/2-aw/2,.81*H-5*u,aw,10*u,5*u);g.fill();g.fillStyle='#111';g.textAlign='center';g.textBaseline='middle';g.fillText(ad,W/2,.81*H+.3*u);g.textAlign='left';g.textBaseline='alphabetic';
 g.fillStyle='#fff';g.font=`700 ${3.4*u}px ${AR}`;g.fillText((P?D.team+"'s ":D.team+' ')+D.year+' Wrapped'+(D.sample?' · made-up numbers':''),7*u,H-7*u);
 const z=1.4;g.setTransform(z,0,0,z,W-7*u-76*z,H-7*u-17*z);g.fill(new Path2D(WORDMARK));return new Promise(r=>cv.toBlob(r,'image/png'))}
// The whole story as an MP4, made in the browser by video.js (loaded only when asked for). Kept once made, so a second tap is instant.
let video=null,making=null,vbtn=null;const phone=f=>matchMedia('(pointer:coarse)').matches&&navigator.canShare?.({files:[f]});
const VX=()=>({D,C,P,SP,HOLD,LOOP,TH,sfx,font:getComputedStyle(stage).fontFamily,tally,token,on,steps,tread,CARDS:CARDS.map((c,i)=>({key:c.x?'extra':c.need||(i?'summary':'open'),dur:c.dur,bg:c.bg,fg:c.fg,x:c.x})),
 CAST,HALF,STARS,ME,CREW,who,crew,gang,dress,pose,topLists,stats,fmt,short,about,label,hr,dt,plural,DAYS,MON,MOON,SPARK,HEART,DISC,TYPES,WORDMARK,sprite,wear,faceSprite,loadImage});
async function saveVideo(b){if(b.disabled)return;track('piece_share');const o=b.textContent;vbtn=b;
 try{if(!video){b.disabled=true;b.style.minWidth=b.offsetWidth+'px';b.textContent='Making…';
   // one video at a time: the card's buttons are made again when the card is, so a new button joins the one being made.
   // The button shown fills up as the frames are made; its width stays, so the row never wraps.
   making??=import('./video.js').then(m=>m.makeVideo(VX(),q=>{vbtn.style.background=`linear-gradient(90deg,rgb(255 255 255/.35) ${q*100}%,transparent 0)`}))
    .then(blob=>{video=new File([blob],`${D.team}-${D.year}-wrapped.mp4`.replace(/[^\w.-]+/g,'-'),{type:'video/mp4'})}).finally(()=>{making=null});
   await making;b.disabled=false;b.style.background='none';
   // a phone's share sheet needs a fresh tap, and making the video took longer than the browser waits
   if(phone(video)){b.textContent='Share video';return}}
  if(phone(video)){await navigator.share({files:[video],title:document.title,text:'Make your own: '+utm(location.origin+'/','video_share')});return}
  const a=Object.assign(document.createElement('a'),{href:URL.createObjectURL(video),download:video.name});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);b.textContent='Save video';flash(b,'Saved')}
 catch(e){b.disabled=false;b.style.background='none';b.textContent=o;if(e.name!=='AbortError'){console.error(e);flash(b,e.code==='codec'?'Try Chrome or Safari':'Could not make video')}}}
async function saveImage(b){track('piece_share');try{const blob=await summaryPng(),name=`${D.team}-${D.year}-wrapped.png`.replace(/[^\w.-]+/g,'-'),f=new File([blob],name,{type:'image/png'});
 // Phones get the share sheet; computers save the file, since the Mac share sheet's Copy pastes the picture twice.
 if(matchMedia('(pointer:coarse)').matches&&navigator.canShare?.({files:[f]})){await navigator.share({files:[f],title:document.title,text:'Make your own: '+utm(location.origin+'/','image_share')});return}
 const a=Object.assign(document.createElement('a'),{href:URL.createObjectURL(blob),download:name});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);flash(b,'Saved')}catch(e){if(e.name!=='AbortError')flash(b,'Could not save')}}

// ---------- the player ----------
CARDS.splice(0,CARDS.length,...CARDS.filter(c=>!c.need||D[c.need]));
{const gi=CARDS.findIndex(c=>c.need==='genre');CARDS.splice(gi<0?CARDS.length-1:gi,0,...(D.extra||[]).slice(0,5).map(extraCard))} // just before the work type
const bars=$('bars');CARDS.forEach(()=>E('i',null,null,bars).append(document.createElement('b')));
let cur=-1,paused=false,prog=null,started=false;
function go(i){i=Math.max(0,Math.min(CARDS.length-1,i));const c=CARDS[i],old=layer;cur=i;if(i===CARDS.length-1&&!finished){finished=true;track('piece_finish')}tickers=[];want='main';
 [...bars.children].forEach((e,k)=>{const b=e.firstChild;b.getAnimations().forEach(a=>a.cancel());b.style.transform=k<i?'scaleX(1)':'scaleX(0)'});
 prog=bars.children[i].firstChild.animate([{transform:'scaleX(0)'},{transform:'scaleX(1)'}],{duration:c.dur*1000*HOLD,easing:'linear',fill:'forwards'});
 prog.onfinish=()=>{if(cur===i&&i<CARDS.length-1)go(i+1)};
 layer=document.createElement('div');layer.className='layer';stage.insertBefore(layer,bars);bg(c.bg);layer.style.setProperty('--lfg',c.fg);stage.style.setProperty('--fg',c.fg);
 if(!reduce)layer.animate([{clipPath:'inset(100% 0 0 0)',translate:'0 4%'},{clipPath:'inset(0 0 0 0)',translate:'0 0'}],{duration:340,easing:'cubic-bezier(.215,.61,.355,1)'});
 c.b();
 if(old)setTimeout(()=>{old.getAnimations({subtree:true}).forEach(a=>a.cancel());old.remove()},450);
 // paused and moved to another card: the card still builds (silently, the sound is down), then holds; only its timer waits
 if(paused){prog.pause();settle(layer)}}
function settle(L){if(!paused||layer!==L)return;const fin=L.getAnimations({subtree:true}).filter(a=>a.playState==='running'&&a.effect.getTiming().iterations!==Infinity);
 if(fin.length)Promise.all(fin.map(a=>a.finished.catch(()=>{}))).then(()=>settle(L));else L.getAnimations({subtree:true}).forEach(a=>{if(a.playState==='running')a.pause()})}
function setPaused(v){paused=!!v;icon('bPause',paused?'play':'pause',paused?'Play':'Pause','P');
 for(const a of document.getAnimations()){if(paused&&a.playState==='running')a.pause();else if(!paused&&a.playState==='paused')a.play()}
 if(snd.ctx)snd.master.gain.setTargetAtTime(snd.on&&!paused?snd.vol:0,snd.ctx.currentTime,.05)}
const next=()=>{if(cur<CARDS.length-1)go(cur+1)},prev=()=>go(cur-1);
function start(){if(started)return;started=true;$('cover').remove();sndOn(true);go(0)}
(function frame(){for(const f of tickers)f();if(snd.ctx&&snd.on&&!paused)music(snd.ctx.currentTime,want,TH);requestAnimationFrame(frame)})();

// controls: buttons, keys, tap left or right, hold to pause
icon('bBack','back','Previous card','←');icon('bFwd','fwd','Next card','→');icon('bRestart','restart','Restart','R');icon('bFull','full','Fullscreen','F');setPaused(false);sndOn(false);
$('bBack').onclick=()=>started&&prev();$('bFwd').onclick=()=>started?next():start();$('bPause').onclick=()=>started&&setPaused(!paused);
$('bSound').onclick=()=>sndOn(!snd.on);$('bRestart').onclick=()=>{if(!started)return start();setPaused(false);go(0)};$('bFull').onclick=toggleFullscreen;
onFullscreen(f=>icon('bFull',f?'unfull':'full',f?'Exit fullscreen':'Fullscreen','F'));
$('start').onclick=e=>{e.stopPropagation();start()};
keys({arrowleft:'bBack',arrowright:'bFwd',p:'bPause',m:'bSound',r:'bRestart',f:'bFull'},(k,e)=>{if(k===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();started?setPaused(!paused):start()}});
let downAt=0,held=false,holdT=0;
stage.addEventListener('pointerdown',e=>{if(!started||e.target.closest('button,a'))return;downAt=performance.now();held=false;clearTimeout(holdT);holdT=setTimeout(()=>{if(!paused){held=true;setPaused(true)}},220)});
stage.addEventListener('pointerup',e=>{if(!started||e.target.closest('button,a')||!downAt)return;clearTimeout(holdT);downAt=0;if(held){held=false;setPaused(false);return}
 const r=stage.getBoundingClientRect();(e.clientX-r.left<r.width*.3)?prev():next()});
stage.addEventListener('pointercancel',()=>{clearTimeout(holdT);downAt=0;if(held){held=false;setPaused(false)}});

// test handle
window.wrapped={go,next,prev,start,png:summaryPng,video:(f)=>import('./video.js').then(m=>m.makeVideo(VX(),f)),get i(){return cur},get paused(){return paused},set paused(v){setPaused(v)},cards:CARDS.length,
 set volume(v){snd.vol=v;if(snd.ctx)snd.master.gain.setTargetAtTime(snd.on&&!paused?v:0,snd.ctx.currentTime,.02)},get music(){return want}};

}
