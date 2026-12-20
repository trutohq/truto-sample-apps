// People as 32 by 48 pixel sprites, drawn from a look: hair [style, colour], top [kind, colour, colour2, colour3], legs, shoes, beard,
// mo (moustache), glasses, ear, neck, chain, bindi, and optionally skin/skd, priest and rb (robe colour). drawChar faces the camera (portraits,
// cut-ins); drawCharIso is three-quarters, for scenes. sprite(p,o) draws, outlines and caches one; o picks the pose: arm (down, up, out,
// both), side, mouth, blink, look, hold, singed, robe, iso, back, flip, ex (happy, worry, shock, angry, sad, tired) and bow (1 to 3).
// Any new option has to go into the cache key in sprite() as well.
import {hex,mix,dk,lt} from './util.js';
// ---------- characters ----------
export const SW=32,SH=48,INK='#1a1320',SKIN='#dfa27a',SKD='#bd7f5a';
// the skin a sprite is being drawn in: a person may carry their own (skin, skd), otherwise the default above
let skin=SKIN,skd=SKD;
export function drawChar(c,p,o){skin=p.skin||SKIN;skd=p.skd||SKD;
 const P=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(x,y,w,h)},dot=(x,y,col)=>P(x,y,1,1,col);
 const[hs,hc]=p.hair,hl=lt(hc,.2),[kind,tc,t2='#f4f1e8',t3='#2b3558']=p.top,td=dk(tc,.22),tl=lt(tc,.28),pants=p.legs||'#2b3147',shoe=p.shoes||'#191a22';
 // in the ritual everyone wears the robe of the order; the high priest's is bone white and gold, the rest take their trim from their own clothes
 const robe=o.robe,RB=p.rb||(p.priest?'#d9d0bd':'#6a2230'),RD=dk(RB,.32),RL=lt(RB,.16),lum=(hex(tc)[0]*3+hex(tc)[1]*6+hex(tc)[2])/10,TR=p.priest||p.rb?'#f2c14e':lum<70?lt(tc,.5):lum>215?dk(tc,.12):tc;
 const LONG={long:36,longWavy:37,longCurly:36,bob:25,wavyMed:25}[hs],kurta=kind==='kurta'||kind==='vest',hem=kurta?40:kind==='crop'?32:35,body=kind==='vest'?t2:tc;
 const shortSl=!robe&&['tee','polo','stripesH','floral','yoke'].includes(kind);
 // the cloth at a pixel: plain, plaid or striped
 const cloth=(x,y)=>robe?RB:kind==='flannel'?((x%4===1||y%4===2)?t2:((x+y)%4===0?t3:tc)):kind==='stripesH'?(((y-23)>>1)&1?t2:tc):kind==='stripesV'?(((x+1)>>1)&1?t2:tc):body;
 // hair that falls behind the shoulders
 if(LONG&&!robe)for(let y=9;y<=LONG;y++){const wide=hs==='longCurly'?2:hs==='longWavy'?1:0,wob=y>20&&(hs==='longWavy'?y>>1&1:hs==='longCurly'?y&1:0),cut=y>=LONG-1?1:0,x0=7-wide-wob+cut,x1=24+wide+wob-cut;P(x0,y,x1-x0+1,1,y%5===0?hl:hc)}
 if(robe){// a robe to the ground, a stole in the wearer's colour, a rope belt and the spark of the order
  P(14,20,4,3,skd);
  for(let y=22;y<=44;y++){const x0=y<23?10:y<34?9:y<39?8:7,w=32-x0*2;P(x0,y,w,1,RB);P(x0+w-2,y,2,1,RD);if(y>34){dot(12,y,RD);dot(20,y,RD);dot(x0+1,y,RL)}}
  P(7,44,18,1,RD);P(10,45,4,1,shoe);P(18,45,4,1,shoe);
  P(15,24,2,20,TR);P(16,24,1,20,dk(TR,.22));P(9,33,14,1,'#c9a45c');P(18,34,1,3,'#c9a45c');
  P(15,26,2,4,'#ffb38a');P(14,27,4,2,'#ffb38a');P(15,27,2,2,'#d97757')}
 else{// legs and shoes
 P(10,36,5,7,pants);P(17,36,5,7,pants);P(14,36,1,7,dk(pants,.3));P(21,36,1,7,dk(pants,.3));P(9,43,6,3,shoe);P(17,43,6,3,shoe);P(9,45,6,1,dk(shoe,.45));P(17,45,6,1,dk(shoe,.45));
 if(kind==='crop')P(10,35,12,1,pants);
 // torso
 for(let y=22;y<hem;y++)for(let x=y===22?10:9;x<(y===22?22:23);x++)dot(x,y,cloth(x,y));
 P(21,24,2,hem-24,dk(body,.18));if(kind==='flannel'||kind==='stripesH'||kind==='stripesV')for(let y=24;y<hem;y++)for(const x of[21,22])dot(x,y,dk(cloth(x,y),.18));
 P(14,20,4,3,skd);P(14,21,4,1,skin);
 if(kind==='crop')P(10,32,12,3,skin),P(21,32,1,3,skd);
 if(kurta)P(15,36,2,4,dk(body,.14));
 if(['tee','stripesH','floral','crop','yoke','sweat'].includes(kind))P(14,22,4,1,skin);
 if(kind==='sweat'){P(13,23,6,1,td);P(11,27,10,4,t2);for(const x of[13,16,18])P(x,28,1,2,tc);P(9,34,14,1,td)}
 if(kind==='polo'){P(12,22,3,2,tl);P(17,22,3,2,tl);P(15,22,2,1,skin);P(15,23,2,4,td);dot(15,25,tl)}
 if(kind==='shirt'||kind==='stripesV'){P(12,22,3,2,tl);P(17,22,3,2,tl);P(15,22,2,1,skin);P(15,23,1,hem-23,td);for(let y=25;y<hem;y+=3)dot(16,y,tl)}
 if(kind==='blazer'){[3,3,2,2,1,1,1].forEach((w,i)=>{P(16-w,22+i,w*2,1,t2);dot(15-w,22+i,tl);dot(16+w,22+i,tl)});P(15,22,2,1,skin);dot(16,31,tl);dot(16,33,tl);P(11,30,3,1,td)}
 if(kind==='flannel'){P(14,22,4,hem-22,'#f1ede4');P(14,22,4,1,skin);P(13,22,1,hem-22,dk(tc,.3));P(18,22,1,hem-22,dk(tc,.3))}
 if(kind==='yoke'){P(12,23,8,6,t2);for(let y=23;y<29;y++)for(let x=12;x<20;x++)if((x+y)%2===0)dot(x,y,mix(t2,tc,.55));P(12,29,8,1,lt(tc,.15))}
 if(kind==='floral')for(const[x,y,k]of[[11,25,0],[18,24,1],[14,28,1],[20,30,0],[12,32,1],[17,33,0],[15,24,0]])dot(x,y,k?'#e0607e':'#5aa76a');
 if(kind==='kurta'){P(13,22,6,1,dk(tc,.12));P(15,23,2,10,dk(tc,.07));for(const[x,y]of[[15,24],[16,26],[15,28],[16,30],[12,24],[19,24]])dot(x,y,t2)}
 if(kind==='vest'){for(let y=22;y<34;y++)for(let x=y===22?10:9;x<(y===22?22:23);x++)if(x!==15&&x!==16)dot(x,y,(x*3+y*2)%5===0?lt(tc,.22):tc);P(15,22,2,1,skin);P(21,24,2,10,dk(tc,.2))}
 }
 // arms: down, raised or thrown out towards the fire
 const arm=(s,mode)=>{const sl=shortSl?4:99;let i=0;
  if(mode==='down'){const x=s<0?6:23;for(let y=23;y<=33;y++,i++)for(let k=0;k<3;k++)dot(x+k,y,i<sl?(k===(s<0?0:2)?dk(cloth(x+k,y),.15):cloth(x+k,y)):k===(s<0?0:2)?skd:skin);P(x,34,3,2,skin)}
  else if(mode==='up'){const x=s<0?5:24;for(let y=23;y>=9;y--,i++)for(let k=0;k<3;k++)dot(x+k,y,i<sl?cloth(x+k,y):skin);P(x,7,3,2,skin);if(o.hold){P(x-2,2,7,5,'#3f9a5c');P(x-2,2,7,1,'#74cf90');P(x+1,2,1,5,'#efe7c8');P(x-2,6,7,1,'#27774a')}}
  else{for(let k=0;k<8;k++,i++){const x=s<0?8-k:23+k;for(let y=23;y<26;y++)dot(x,y,i<sl?cloth(x,y):y===25?skd:skin)}P(s<0?1:29,23,2,3,skin)}};
 for(const s of[-1,1])arm(s,o.arm==='both'?'up':s===o.side&&(o.arm==='up'||o.arm==='out')?o.arm:'down');
 // head
 P(10,8,12,1,skin);P(9,9,14,10,skin);P(10,19,12,1,skin);P(11,20,10,1,skin);P(22,10,1,9,skd);P(14,20,7,1,skd);P(8,14,1,2,skin);P(23,14,1,2,skd);
 dot(11,17,mix(skin,'#e0705f',.45));dot(20,17,mix(skin,'#e0705f',.45));dot(16,16,skd);
 brows(P,o.ex,dk(hc,.1),[11,4],[17,4]);
 // facial hair, then the mouth on top of it
 if(p.beard==='full'){P(9,12,1,3,hc);P(22,12,1,3,hc);P(9,15,2,4,hc);P(21,15,2,4,hc);P(10,18,12,2,hc);P(11,20,10,1,hc);P(12,19,8,1,hl)}
 if(p.beard==='short'){const b=mix(skin,hc,.78);P(9,13,1,2,b);P(22,13,1,2,b);P(9,15,1,4,b);P(22,15,1,4,b);P(10,18,3,2,b);P(19,18,3,2,b);P(11,20,10,1,b);P(13,19,6,1,b)}
 if(p.beard==='stubble'){const b=mix(skin,hc,.3);for(let y=17;y<=20;y++)for(let x=y===20?11:10;x<=(y===20?20:21);x++)if((x+y)&1)dot(x,y,b)}
 mouthOf(P,o,14,1);
 if(p.mo==='handle'){P(13,17,6,1,hc);dot(12,17,hc);dot(19,17,hc);dot(11,16,hc);dot(20,16,hc)}
 if(p.mo==='thin'&&o.mouth!=='open')P(13,17,6,1,hc);
 // eyes and glasses
 if(p.glasses){const fc=p.glasses==='clear'?'#ece5d2':'#2b2733',rd=p.glasses==='round',lens=mix(skin,'#d9ecff',.42);for(const x of[11,17]){P(x+1,13,3,1,fc);P(x+1,16,3,1,fc);P(x,14,1,2,fc);P(x+4,14,1,2,fc);if(!rd){dot(x,13,fc);dot(x+4,13,fc);dot(x,16,fc);dot(x+4,16,fc)}P(x+1,14,3,2,lens);lensEye(P,o,x,o.look||0)}dot(16,14,fc);P(9,14,2,1,fc);P(22,14,1,1,fc)}
 else eyesOf(P,o,[12,18],o.look||0);
 if(p.bindi)dot(16,11,'#c0392b');
 // hair in front
 const Hh=(x,y,w,h)=>P(x,y,w,h,hc),HL=(x,y,w=1,h=1)=>P(x,y,w,h,hl);
 if(robe){// the hood: its edge is the wearer's colour, and a little of their hair shows under it
  P(13,1,6,1,RB);P(11,2,10,1,RB);P(9,3,14,1,RB);P(8,4,16,4,RB);P(7,6,2,16,RB);P(23,6,2,16,RD);P(19,2,2,1,RD);P(20,3,3,1,RD);P(21,4,3,4,RD);P(11,3,5,1,RL);P(9,4,4,1,RL);
  P(9,8,14,1,TR);P(8,9,1,12,TR);P(23,9,1,12,dk(TR,.25));P(9,9,14,1,mix(skin,INK,.5));
  if(hs==='hat'){P(9,10,14,1,'#e8d7ae');P(9,11,14,1,'#5b3a26')}
  else if(LONG){Hh(9,10,5,1);Hh(18,10,5,1);Hh(9,11,2,2);Hh(21,11,2,2)}
  else if(hs==='curly'||hs==='messy'){for(let x=9;x<=22;x++)if(x%3)dot(x,10,hc);for(const x of[10,13,18,21])dot(x,11,hc)}
  else if(hs==='swept'){Hh(9,10,11,1);Hh(9,11,4,1);HL(11,10,4,1)}
  else{Hh(10,10,12,1);HL(13,10,4,1)}
  P(9,21,14,1,RB);dot(15,21,skd);dot(16,21,skd);P(8,22,16,1,RL);P(8,23,16,1,RB);P(22,22,2,2,RD);
  if(LONG){const fl=Math.min(LONG,hs==='bob'||hs==='wavyMed'?25:33);for(let y=20;y<=fl;y++){const w=(hs==='longWavy'||hs==='longCurly')&&(y>>1&1)?1:0;P(9-w,y,2,1,y%5===0?hl:hc);P(21+w,y,2,1,y%5===0?hl:hc)}}
 }else{
 if(hs==='bald'){P(11,5,10,1,skin);P(10,6,12,2,skin);P(9,7,14,2,skin);P(12,6,4,1,lt(skin,.25))}
 else if(hs!=='hat'){Hh(10,6,12,2);Hh(9,7,14,3)}
 if(hs==='short'){Hh(11,5,10,1);Hh(9,10,1,3);Hh(22,10,1,3);HL(12,6,4,1)}
 if(hs==='quiff'){Hh(9,10,1,3);Hh(22,10,1,3);Hh(10,4,12,2);Hh(12,3,10,1);Hh(15,2,6,1);HL(14,4,5,1);HL(17,3,3,1)}
 if(hs==='swept'){Hh(8,6,16,4);Hh(9,4,14,2);Hh(11,3,10,1);Hh(8,10,1,4);Hh(23,10,1,4);Hh(9,10,5,1);Hh(9,11,2,1);HL(11,5,7,1);HL(13,4,4,1)}
 if(hs==='messy'){Hh(9,5,14,1);Hh(10,4,12,1);Hh(9,10,1,3);Hh(22,10,1,3);for(const[x,y]of[[9,4],[12,3],[15,2],[16,3],[19,3],[22,5],[8,7],[23,8],[13,3]])dot(x,y,hc);Hh(10,10,3,1);Hh(15,10,2,1);Hh(19,10,3,1);dot(11,11,hc);dot(20,11,hc);HL(12,5,2,1);HL(17,6,3,1)}
 if(hs==='curly'){Hh(8,5,16,5);Hh(9,4,14,1);for(let x=9;x<=22;x+=2)dot(x,3,hc);for(const[x,y]of[[7,6],[7,8],[24,6],[24,8],[8,10],[23,10],[8,11],[23,11],[10,10],[13,10],[17,10],[20,10]])dot(x,y,hc);for(const[x,y]of[[11,5],[15,4],[19,6],[13,7],[21,5],[9,8]])dot(x,y,hl)}
 if(hs==='pomp'){Hh(10,3,12,3);Hh(11,1,10,2);Hh(13,0,7,1);HL(12,2,6,1);HL(14,1,3,1);P(9,10,1,2,mix(skin,hc,.6));P(22,10,1,2,mix(skin,hc,.6))}
 if(LONG){Hh(10,5,12,1);Hh(8,8,2,12);Hh(22,8,2,12);Hh(10,10,2,1);Hh(20,10,2,1);HL(12,6,5,1);dot(16,9,skin);
  if(hs==='longCurly'){Hh(7,5,18,4);for(let x=8;x<=23;x+=2)dot(x,4,hc);for(let y=8;y<20;y+=2){dot(7,y,hc);dot(24,y,hc)}}
  const fl=Math.min(LONG,hs==='bob'||hs==='wavyMed'?24:34);for(let y=20;y<=fl;y++){const w=hs==='longWavy'||hs==='longCurly'?y>>1&1:0;P(8-w,y,3,1,y%5===0?hl:hc);P(21+w,y,3,1,y%5===0?hl:hc)}}
 if(hs==='hat'){Hh(9,10,1,4);Hh(22,10,1,4);const hat='#e8d7ae';P(11,0,10,1,hat);P(10,1,12,5,hat);P(12,1,4,1,lt(hat,.4));P(20,2,2,4,dk(hat,.15));P(10,6,12,1,'#5b3a26');P(5,7,22,2,hat);P(5,8,22,1,dk(hat,.18))}
 }
 // jewellery
 if(!robe){
 if(p.ear==='hoop'){dot(8,16,'#f2c14e');dot(23,16,'#f2c14e');dot(8,17,'#f2c14e');dot(23,17,'#f2c14e')}
 if(p.ear==='drop'){P(8,16,1,3,'#cfd3da');P(23,16,1,3,'#cfd3da')}
 if(p.ear==='stud'){dot(8,16,'#f2c14e');dot(23,16,'#f2c14e')}
 if(p.neck)P(15,23,2,1,'#f2c14e');
 if(p.chain){dot(14,23,'#cfd3da');dot(17,23,'#cfd3da');P(15,24,2,1,'#cfd3da')}
 }
}
// the same people turned three-quarters, as they stand in the scenes (the front-facing drawing above is kept for portraits, the people in the air, the driver and the name tips). Each is drawn facing right, towards the camera or away from it, and mirrored for the other two directions.
export function drawCharIso(c,p,o){skin=p.skin||SKIN;skd=p.skd||SKD;
 const P=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(x,y,w,h)},dot=(x,y,col)=>P(x,y,1,1,col),B=o.back;
 const[hs,hc]=p.hair,hl=lt(hc,.2),hd=dk(hc,.3),[kind,tc,t2='#f4f1e8',t3='#2b3558']=p.top,td=dk(tc,.22),tl=lt(tc,.28),pants=p.legs||'#2b3147',shoe=p.shoes||'#191a22';
 const robe=o.robe,RB=p.rb||(p.priest?'#d9d0bd':'#6a2230'),RD=dk(RB,.32),RL=lt(RB,.16),RK=dk(RB,.14),lum=(hex(tc)[0]*3+hex(tc)[1]*6+hex(tc)[2])/10,TR=p.priest||p.rb?'#f2c14e':lum<70?lt(tc,.5):lum>215?dk(tc,.12):tc;
 // on their knees before the demon lord, seen from behind: upright with both arms thrown up (1), going down (2), flat on the ground with the arms stretched out towards him (3)
 if(o.bow&&robe&&B){const BELT='#c9a45c',hood=(dx,dy)=>{const Q=(x,y,w,h,col)=>P(x+dx,y+dy,w,h,col);Q(13,1,6,1,RK);Q(11,2,10,1,RK);Q(9,3,14,1,RK);Q(8,4,16,18,RK);Q(21,5,3,17,RB);Q(12,3,6,1,RL);Q(23,8,1,13,TR);Q(14,4,1,17,RD);Q(11,5,8,1,RL);Q(10,7,1,12,RD);Q(9,21,14,1,RD)},
   cape=dy=>{P(8,22+dy,16,2,RK);P(21,22+dy,3,2,RB);P(8,22+dy,16,1,RL);P(12,22+dy,7,2,RB);P(13,24+dy,5,2,RB);P(14,26+dy,3,2,RB);dot(15,28+dy,RB);P(13,22+dy,5,1,RL);for(const[x,y]of[[11,23],[12,25],[13,27],[14,28],[16,28],[17,27],[18,25],[19,23]])dot(x,y+dy,RD)},
   base=()=>{for(let y=31;y<=44;y++){const x0=y<35?9:y<39?7:5,w=32-x0*2;P(x0,y,w,1,RK);P(x0+w-3,y,3,1,RB);if(y>38){dot(11,y,RD);dot(20,y,RD)}}P(7,36,18,1,BELT);P(5,43,22,1,TR);P(5,44,22,1,RD);P(9,45,4,1,shoe);P(19,45,4,1,shoe)};
  if(o.bow===1){base();for(let i=0;i<22;i++){const y=31-i,x=7-Math.round(i*.24);P(x-1,y,3,1,RK);dot(x-1,y,RD);P(30-x,y,3,1,RB)}
   P(1,9,3,1,TR);P(28,9,3,1,TR);P(1,6,3,3,skin);P(28,6,3,3,skin);hood(0,9);cape(9)}
  else if(o.bow===2){hood(3,14);base();P(9,31,14,1,RL);for(let i=0;i<9;i++){const y=32-i,k=Math.round(i*.5);P(5+k,y,3,1,RK);P(24+k,y,3,1,RB)}
   P(9,23,3,1,TR);P(28,23,3,1,TR);P(9,20,3,3,skin);P(28,20,3,3,skin)}
  else{// the hood face down, both hands flat on the ground just past it (the far arm comes out from behind the hood, the near one runs along the ground), and the body folded over the heels
   P(25,30,2,3,RK);P(27,30,1,4,TR);P(28,31,3,2,skin);
   for(let y=27;y<=39;y++){const[a,b]=y===27?[15,20]:y===28?[14,22]:y===29||y===38?[13,23]:y===39?[14,22]:[12,24];P(a,y,b-a+1,1,RK);if(b>=21)P(21,y,b-20,1,RB)}
   P(16,28,4,1,RL);P(17,29,1,9,RD);P(24,31,1,6,TR);
   for(let i=0;i<11;i++){const x=16+i,y=42-Math.round(i*.5);P(x,y-1,1,3,RB);dot(x,y+2,RD)}P(27,35,1,4,TR);P(28,36,3,2,skin);
   for(let y=32;y<=44;y++){const[a,b]=y===32?[5,10]:y===33?[4,12]:y<36?[3,13]:[2,14];P(a,y,b-a+1,1,RK);if(b>=12)P(12,y,b-11,1,RB);if(y>37)dot(6,y,RD)}
   P(6,32,4,1,RL);P(3,35,11,1,BELT);P(2,43,13,1,TR);P(2,44,13,1,RD);P(3,45,4,1,shoe);P(9,45,4,1,shoe)}
  return}
 const LONG={long:36,longWavy:37,longCurly:36,bob:25,wavyMed:25}[hs],kurta=kind==='kurta'||kind==='vest',hem=kurta?40:kind==='crop'?32:35,body=kind==='vest'?t2:tc,sl=!robe&&['tee','polo','stripesH','floral','yoke'].includes(kind)?4:99;
 const raw=(x,y)=>robe?RB:kind==='flannel'?((x%4===1||y%4===2)?t2:((x+y)%4===0?t3:tc)):kind==='stripesH'?(((y-23)>>1)&1?t2:tc):kind==='stripesV'?(((x+1)>>1)&1?t2:tc):body;
 // the two planes you can see: chest and near flank from the front, back and far flank from behind
 const pl=x=>B?(x<20?.14:0):(x<12?.28:0),cloth=(x,y)=>{const k=pl(x),q=raw(x,y);return k?dk(q,k):q};
 const Hh=(x,y,w,h)=>P(x,y,w,h,hc),HL=(x,y,w=1,h=1)=>P(x,y,w,h,hl),wob=y=>y>20&&(hs==='longWavy'?y>>1&1:hs==='longCurly'?y&1:0);
 if(LONG&&!robe&&!B)for(let y=9;y<=LONG;y++){const w=wob(y);P(7-w,y,6+w,1,y%5===0?hl:hc)}
 if(robe){for(let y=22;y<=44;y++){const x0=y<23?10:y<34?9:y<39?8:7,w=32-x0*2;P(x0,y,w,1,B?RK:RB);if(B)P(x0+w-3,y,3,1,RB);else P(x0,y,3,1,RD);if(y>34){dot(13,y,RD);dot(20,y,B?RD:RK)}}
  P(7,44,18,1,RD);P(11,45,4,1,shoe);P(18,45,4,1,shoe);P(9,33,14,1,'#c9a45c');
  if(B)P(7,43,18,1,TR);else{P(17,24,2,20,TR);P(18,24,1,20,dk(TR,.22));P(21,34,1,3,'#c9a45c');P(17,26,2,4,'#ffb38a');P(16,27,4,2,'#ffb38a');P(17,27,2,2,'#d97757')}}
 else{
  if(B){P(10,36,5,7,dk(pants,.12));P(16,36,5,6,dk(pants,.24));P(10,43,5,3,shoe);P(16,42,5,3,shoe);P(10,45,5,1,dk(shoe,.45))}
  else{P(17,36,5,6,dk(pants,.14));P(11,36,5,7,pants);P(11,36,1,7,dk(pants,.3));P(17,42,6,3,shoe);P(11,43,6,3,shoe);P(11,45,6,1,dk(shoe,.45));P(17,44,6,1,dk(shoe,.45))}
  if(kind==='crop')P(10,35,12,1,pants);
  for(let y=22;y<hem;y++)for(let x=y===22?10:9;x<(y===22?22:23);x++)dot(x,y,cloth(x,y));
  P(14,20,4,3,skd);
  if(kind==='crop'){P(10,32,12,3,skin);P(B?20:10,32,2,3,skd)}
  if(kind==='vest')for(let y=22;y<34;y++)for(let x=y===22?10:9;x<(y===22?22:23);x++)if(B||x<16||x>18){const q=(x*3+y*2)%5===0?lt(tc,.22):tc,k=pl(x);dot(x,y,k?dk(q,k):q)}
  if(kurta&&!B)P(16,36,2,4,dk(body,.14));
  if(B){if(['polo','shirt','stripesV','blazer','flannel'].includes(kind))P(11,22,9,1,dk(tl,.1));if(kind==='sweat')P(9,34,14,1,td)}
  else{
   if(['tee','stripesH','floral','crop','yoke','sweat'].includes(kind))P(15,22,4,1,skin);
   if(kind==='sweat'){P(14,23,6,1,td);P(13,27,9,4,t2);for(const x of[15,18,20])P(x,28,1,2,tc);P(9,34,14,1,td)}
   if(kind==='polo'){P(14,22,2,2,tl);P(19,22,2,2,tl);P(16,22,3,1,skin);P(17,23,1,4,td)}
   if(kind==='shirt'||kind==='stripesV'){P(14,22,2,2,tl);P(19,22,2,2,tl);P(16,22,3,1,skin);P(17,23,1,hem-23,td);for(let y=25;y<hem;y+=3)dot(18,y,tl)}
   if(kind==='blazer'){[3,3,2,2,1,1,1].forEach((w,i)=>{P(17-w,22+i,w*2,1,t2);dot(16-w,22+i,tl);dot(17+w,22+i,tl)});P(16,22,2,1,skin);dot(17,31,tl);dot(17,33,tl)}
   if(kind==='flannel'){P(15,22,4,hem-22,'#f1ede4');P(15,22,4,1,skin);P(14,22,1,hem-22,dk(tc,.3));P(19,22,1,hem-22,dk(tc,.3))}
   if(kind==='yoke'){P(13,23,8,6,t2);for(let y=23;y<29;y++)for(let x=13;x<21;x++)if((x+y)%2===0)dot(x,y,mix(t2,tc,.55));P(13,29,8,1,lt(tc,.15))}
   if(kind==='floral')for(const[x,y,k]of[[13,25,0],[19,24,1],[15,28,1],[21,30,0],[13,32,1],[18,33,0],[16,24,0]])dot(x,y,k?'#e0607e':'#5aa76a');
   if(kind==='kurta'){P(14,22,6,1,dk(tc,.12));P(16,23,2,10,dk(tc,.07));for(const[x,y]of[[16,24],[17,26],[16,28],[17,30],[13,24],[20,24]])dot(x,y,t2)}
   if(p.chain){dot(15,23,'#cfd3da');dot(19,23,'#cfd3da');P(16,24,3,1,'#cfd3da')}}}
 // arms: the one on the far side hangs, the one towards the fire hangs, lifts or reaches
 const arm=(x0,w,mode)=>{let i=0;const px=(x,y,e)=>dot(x,y,i<sl?(e?dk(cloth(x,y),.15):cloth(x,y)):e?skd:skin);
  if(mode==='down'){for(let y=23;y<=33;y++,i++)for(let k=0;k<w;k++)px(x0+k,y,k===(x0<16?0:w-1));P(x0,34,w,2,skin)}
  else if(mode==='up'){const x=x0<16?5:24;for(let y=23;y>=9;y--,i++)for(let k=0;k<3;k++)px(x+k,y,0);P(x,7,3,2,skin);if(o.hold&&x0>16){P(x-2,2,7,5,'#3f9a5c');P(x-2,2,7,1,'#74cf90');P(x+1,2,1,5,'#efe7c8');P(x-2,6,7,1,'#27774a')}}
  else{let ye=23;for(let k=0;k<8;k++,i++){const y0=23+(B?-(k>>1):(k/3|0));ye=y0;for(let y=y0;y<y0+3;y++)px(x0+k,y,y===y0+2)}P(x0+8,ye,2,3,skin)}};
 arm(B?7:6,B?2:3,o.arm==='both'?'up':'down');arm(B?22:23,B?3:2,o.arm==='both'||o.arm==='up'?'up':o.arm==='out'?'out':'down');
 // the top of the hair, shared by both views
 const top=d=>{if(hs==='bald'){P(11+d,5,10,1,skin);P(10+d,6,12,2,skin);P(9+d,7,13,2,skin)}else if(hs!=='hat'){Hh(10+d,6,12,2);Hh(9+d,7,13,3)}
  if(hs==='short'){Hh(11+d,5,10,1);HL(13+d,6,4,1)}
  if(hs==='quiff'){Hh(11+d,4,11,2);Hh(13+d,3,10,1);Hh(16+d,2,6,1);HL(15+d,4,5,1);HL(18+d,3,3,1)}
  if(hs==='swept'){Hh(9+d,4,13,2);Hh(11+d,3,10,1);HL(12+d,5,7,1);HL(14+d,4,4,1)}
  if(hs==='messy'){Hh(9+d,5,13,1);Hh(10+d,4,11,1);for(const[x,y]of[[9,4],[12,3],[15,2],[17,3],[20,3],[22,5],[8,7]])dot(x+d,y,hc);HL(12+d,5,2,1);HL(17+d,6,3,1)}
  if(hs==='curly'){Hh(8+d,5,15,5);Hh(9+d,4,13,1);for(let x=9;x<=21;x+=2)dot(x+d,3,hc);for(const[x,y]of[[7,6],[7,8],[23,6],[8,10],[8,12]])dot(x+d,y,hc);for(const[x,y]of[[11,5],[15,4],[19,6],[13,7],[21,5]])dot(x+d,y,hl)}
  if(hs==='pomp'){Hh(11+d,3,11,3);Hh(12+d,1,10,2);Hh(14+d,0,7,1);HL(13+d,2,6,1);HL(15+d,1,3,1)}
  if(LONG){Hh(10+d,5,12,1);HL(12+d,6,5,1);if(hs==='longCurly'){Hh(8+d,5,15,4);for(let x=8;x<=22;x+=2)dot(x+d,4,hc)}}
  if(hs==='hat'){const hat='#e8d7ae';P(11,0,10,1,hat);P(10,1,12,5,hat);P(12,1,4,1,lt(hat,.4));P(20,2,2,4,dk(hat,.15));P(10,6,12,1,'#5b3a26');P(5,7,23,2,hat);P(5,8,23,1,dk(hat,.18))}};
 if(!B){// a face turned a little to the right
  P(12,9,10,10,skin);P(13,19,8,1,skin);P(14,20,6,1,skin);P(10,9,2,10,skd);P(11,19,2,1,skd);dot(11,14,skin);dot(11,15,skin);
  dot(13,17,mix(skin,'#e0705f',.45));dot(21,17,mix(skin,'#e0705f',.45));dot(18,16,skd);brows(P,o.ex,dk(hc,.1),[14,3],[19,2]);
  if(p.beard==='full'){P(12,13,1,4,hc);P(21,13,1,4,hc);P(12,16,2,3,hc);P(20,16,2,3,hc);P(12,18,10,2,hc);P(13,20,8,1,hc);P(14,19,6,1,hl)}
  if(p.beard==='short'){const b=mix(skin,hc,.78);P(12,14,1,5,b);P(21,14,1,5,b);P(12,18,3,2,b);P(19,18,3,2,b);P(13,20,8,1,b);P(15,19,4,1,b)}
  if(p.beard==='stubble'){const b=mix(skin,hc,.3);for(let y=17;y<=20;y++)for(let x=y===20?14:12;x<=(y===20?19:21);x++)if((x+y)&1)dot(x,y,b)}
  mouthOf(P,o,15,0);
  if(p.mo==='handle'){P(14,17,6,1,hc);dot(13,17,hc);dot(20,17,hc);dot(13,16,hc);dot(21,16,hc)}
  if(p.mo==='thin'&&o.mouth!=='open')P(14,17,6,1,hc);
  if(p.glasses){const fc=p.glasses==='clear'?'#ece5d2':'#2b2733',lens=mix(skin,'#d9ecff',.42);for(const x of[13,18]){P(x+1,13,3,1,fc);P(x+1,16,3,1,fc);P(x,14,1,2,fc);P(x+4,14,1,2,fc);P(x+1,14,3,2,lens);lensEye(P,o,x,0)}P(10,14,3,1,fc)}
  else eyesOf(P,o,[14,19],0);
  if(p.bindi)dot(17,11,'#c0392b');
  if(robe){// the hood, darker on the side away from the fire
   P(13,1,6,1,RB);P(11,2,10,1,RB);P(9,3,14,1,RB);P(8,4,16,5,RB);P(8,9,4,13,RD);P(8,5,3,4,RD);P(22,9,2,13,RB);P(13,3,6,1,RL);P(12,4,5,1,RL);
   P(12,8,10,1,TR);P(11,9,1,12,TR);P(22,9,1,12,dk(TR,.25));P(12,9,10,1,mix(skin,INK,.5));
   if(hs==='hat')P(12,10,10,1,'#e8d7ae');else if(LONG){Hh(12,10,4,1);Hh(19,10,3,1)}else if(hs==='curly'||hs==='messy'){for(let x=12;x<=21;x++)if(x%3)dot(x,10,hc)}else Hh(13,10,8,1);
   P(9,21,14,1,RB);P(8,22,16,1,RL);P(8,23,16,1,RB);P(8,21,3,3,RD);
   if(LONG){const fl=Math.min(LONG,hs==='bob'||hs==='wavyMed'?25:33);for(let y=20;y<=fl;y++){P(12,y,2,1,y%5===0?hl:hc);P(21,y,2,1,y%5===0?hl:hc)}}}
  else{top(0);Hh(9,9,3,LONG?12:hs==='hat'?4:5);P(9,10,1,4,hd);
   if(hs==='swept'){Hh(12,10,6,1);Hh(12,11,2,1)}else if(hs==='messy'){Hh(12,10,3,1);Hh(16,10,2,1);Hh(20,10,2,1)}else if(hs==='curly'){for(const x of[12,15,18,21])dot(x,10,hc)}
   else if(LONG){Hh(12,10,2,1);Hh(20,10,2,1);for(let y=10;y<=Math.min(LONG,27);y++)P(21+(wob(y)?1:0),y,2,1,y%5===0?hl:hc)}else if(hs!=='hat')P(21,10,1,2,mix(skin,hc,.6))}}
 else if(robe){// the hood from behind, its point hanging down the back
  P(13,1,6,1,RK);P(11,2,10,1,RK);P(9,3,14,1,RK);P(8,4,16,18,RK);P(21,5,3,17,RB);P(12,3,6,1,RL);P(23,8,1,13,TR);P(14,4,1,17,RD);
  P(9,21,14,1,RD);P(8,22,16,2,RK);P(21,22,3,2,RB);P(8,22,16,1,RL);P(11,5,8,1,RL);P(10,7,1,12,RD);P(12,22,7,2,RB);P(13,24,5,2,RB);P(14,26,3,2,RB);dot(15,28,RB);P(13,22,5,1,RL);
  for(const[x,y]of[[11,23],[12,25],[13,27],[14,28],[16,28],[17,27],[18,25],[19,23]])dot(x,y,RD)}
 else{// the back of the head, with a sliver of cheek
  P(20,10,2,9,skin);dot(19,14,skd);if(p.beard==='full')P(20,15,2,5,hc);else if(p.beard==='short')P(20,16,2,4,mix(skin,hc,.78));if(p.glasses)P(19,14,3,1,p.glasses==='clear'?'#ece5d2':'#2b2733');
  Hh(9,7,11,10);P(11,17,8,3,skd);P(10,16,9,1,hd);HL(11,9,4,1);top(-1);
  if(LONG)for(let y=9;y<=LONG;y++){const w=wob(y);P(8-w,y,13+w*2,1,y%5===0?hl:hc)}}
}
// outline the sprite, light the edge that faces the fire, and soot it if it has been through the fire
export function finish(c,o){const im=c.getImageData(0,0,SW,SH),d=im.data,out=new Uint8ClampedArray(d),a=(x,y)=>x<0||y<0||x>=SW||y>=SH?0:d[(y*SW+x)*4+3];
 if(o.singed)for(let i=0;i<d.length;i+=4)if(d[i+3]){const l=(d[i]+d[i+1]+d[i+2])/3;out[i]=l*.26+24;out[i+1]=l*.22+17;out[i+2]=l*.24+19}
 for(let y=0;y<SH;y++)for(let x=0;x<SW;x++){const i=(y*SW+x)*4;
  if(d[i+3]){if(o.side&&!o.singed&&!a(x+o.side,y)){out[i]=out[i]*.4+255*.6;out[i+1]=out[i+1]*.4+176*.6;out[i+2]=out[i+2]*.4+84*.6}}
  else if(a(x-1,y)||a(x+1,y)||a(x,y-1)||a(x,y+1)){out[i]=26;out[i+1]=19;out[i+2]=32;out[i+3]=255}}
 im.data.set(out);c.putImageData(im,0,0);
 if(o.singed&&!o.iso){c.fillStyle='#ffffff';c.fillRect(12,14,2,2);c.fillRect(18,14,2,2);c.fillStyle=INK;c.fillRect(13,15,1,1);c.fillRect(18,15,1,1);c.fillStyle='#2a2025';for(const[x,y]of[[10,3],[13,2],[16,1],[19,2],[22,3],[11,4],[20,4]])c.fillRect(x,y,1,2)}}
// feelings: the brows, eyes and mouth follow what is going on (happy, worry, shock, angry, sad, tired)
export function brows(P,ex,col,l,r){for(const[x,w,left]of[[...l,1],[...r,0]]){const h=w>>1,ix=left?x+w-h:x,ox=left?x:x+h;
 if(ex==='worry'||ex==='sad'){P(ix,11,h,1,col);P(ox,12,w-h,1,col)}else if(ex==='angry'){P(ox,11,w-h,1,col);P(ix,12,h,1,col);P(left?x+w-1:x,13,1,1,col)}else P(x,ex==='happy'||ex==='shock'?11:12,w,1,col)}}
export function eyesOf(P,o,xs,lk){const ex=o.ex;for(const x0 of xs){const x=x0+lk;
 if(o.blink)P(x0,15,2,1,INK);else if(ex==='happy'){P(x0,14,2,1,INK);P(x0-1,15,1,1,INK);P(x0+2,15,1,1,INK)}else if(ex==='shock'){P(x,13,2,3,INK);P(x,13,1,1,'#ffffff')}
 else if(ex==='tired'){P(x0,14,2,1,skd);P(x0,15,2,1,INK)}else{P(x,14,2,2,INK);if(ex!=='angry'&&ex!=='sad')P(x,14,1,1,'#ffffff')}}}
export function lensEye(P,o,x,lk){const ex=o.ex;if(o.blink)P(x+1,15,3,1,INK);else if(ex==='happy'){P(x+2,14,1,1,INK);P(x+1,15,1,1,INK);P(x+3,15,1,1,INK)}else if(ex==='shock'){P(x+1,14,3,2,'#ffffff');P(x+2,14,1,1,INK)}
 else if(ex==='tired'){P(x+1,14,3,1,skd);P(x+2,15,1,1,INK)}else{P(x+2+lk,14,1,2,INK);if(!lk&&ex!=='angry'&&ex!=='sad')P(x+1,14,1,1,'#ffffff')}}
export function mouthOf(P,o,x,both){const ex=o.ex,M='#8a2f2f',D='#4a1418',Wt='#f4f1e8';
 if(ex==='shock'){P(x+1,17,2,3,D);return}if(o.mouth==='open'){P(x,17,4,3,D);P(x+1,19,2,1,'#d96a6a');P(x,17,4,1,Wt);return}
 if(ex==='happy'){P(x-1,17,6,1,M);P(x,17,4,1,Wt);P(x,18,4,1,M)}else if(ex==='angry'){P(x,17,4,3,D);P(x,18,4,1,Wt)}else if(ex==='worry')P(x,18,4,1,M);
 else if(ex==='sad'){P(x,18,4,1,M);if(both)P(x-1,19,1,1,M);P(x+4,19,1,1,M)}else if(ex==='tired')P(x+1,18,3,1,M);else{P(x,18,4,1,M);if(both)P(x-1,17,1,1,M);P(x+4,17,1,1,M)}}
export const EXOF={'!':'shock','?':'worry',sweat:'worry',anger:'angry',spark:'happy',note:'happy','...':'tired'};
export const cache=new Map();
export function sprite(p,o){const k=(p.key??p.i)+'|'+o.arm+'|'+o.mouth+'|'+(o.blink?1:0)+'|'+o.side+'|'+(o.look||0)+'|'+(o.hold?1:0)+'|'+(o.singed?1:0)+'|'+(o.robe?1:0)+'|'+(o.iso?1+(o.back?1:0)+(o.flip?2:0):0)+'|'+(o.ex||'')+'|'+(o.bow||0);let s=cache.get(k);
 if(!s){s=document.createElement('canvas');s.width=SW;s.height=SH;const c=s.getContext('2d',{willReadFrequently:true});if(o.iso){if(o.flip){c.translate(SW,0);c.scale(-1,1)}drawCharIso(c,p,o);c.setTransform(1,0,0,1,0,0)}else drawChar(c,p,o);finish(c,o);cache.set(k,s)}return s}
