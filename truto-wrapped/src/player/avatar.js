// The pixel portrait made from a Slack photo (see lib/face.ts) as the head of a walking sprite.
import {sprite,SW,SH} from '@/engine/sprites.js';
import {dk,mix} from '@/engine/util.js';
const FACE=36; // the portrait's size in pixels, as in lib/face.ts
const K=4,HEAD={x:7,y:2,w:18}; // the sprite is drawn K times up; the portrait is 18 sprite pixels wide, so 2 screen pixels per face pixel

const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
export const loadImage=async src=>{const im=new Image();im.src=src;await im.decode();return im};

// the colour of a patch of the portrait, as hex
function tint(c,x,y,w,h){const p=c.getImageData(x,y,w,h).data,s=[0,0,0];for(let i=0;i<p.length;i+=4)for(let k=0;k<3;k++)s[k]+=p[i+k];return '#'+s.map(v=>Math.round(v/(p.length/4)).toString(16).padStart(2,'0')).join('')}

// look: someone from the cast, or null. Hands take the face's colour, and an unknown person's shirt takes the photo's.
export function faceLook(face,look){const cv=canvas(FACE,FACE),c=cv.getContext('2d',{willReadFrequently:true});c.drawImage(face,0,0);
 const skin=tint(c,14,17,8,6);return{top:['tee',tint(c,12,FACE-4,12,4)],...look,hair:['short','#222222'],glasses:0,beard:0,mo:0,skin,skd:dk(skin,.18),face,cut:c.getImageData(0,0,1,1).data[3]===0,key:'me'}}

export function faceSprite(p,pose){const cv=canvas(SW*K,SH*K),c=cv.getContext('2d'),hat=!!p.wear,{x,w}=HEAD,y=hat?4:HEAD.y; // under a hat the head is smaller and lower, so the eyes stay clear
 c.imageSmoothingEnabled=false;
 c.drawImage(sprite(p,pose),0,0,SW*K,SH*K);c.clearRect(8*K,0,16*K,21*K); // the drawn head goes; raised arms at the sides stay
 if(pose.arm!=='both')c.clearRect(7*K,8*K,K,11*K);if(pose.arm!=='both'&&pose.arm!=='up')c.clearRect(24*K,8*K,K,11*K); // and the ears' outline
 const X=x*K,Y=y*K,W=w*K,r=3*K;
 if(p.cut){const W=(hat?18:22)*K,X=(hat?7:5)*K,Y=(hat?4:0)*K,o=canvas(W,W),oc=o.getContext('2d');oc.imageSmoothingEnabled=false;oc.drawImage(p.face,0,0,W,W);oc.globalCompositeOperation='source-in';oc.fillStyle='#1a1320';oc.fillRect(0,0,W,W);
  for(const[dx,dy]of[[-3,0],[3,0],[0,-3]])c.drawImage(o,X+dx,Y+dy);c.drawImage(p.face,X,Y,W,W);return cv}
c.fillStyle='#1a1320';c.beginPath();c.roundRect(X-K,Y-K,W+2*K,W+2*K,r+K);c.fill();
 c.save();c.beginPath();c.roundRect(X,Y,W,W,r);c.clip();c.drawImage(p.face,X,Y,W,W);c.restore();
 c.strokeStyle=mix(p.skin,'#ffffff',.6);c.globalAlpha=.35;c.lineWidth=K/2;c.beginPath();c.roundRect(X+1,Y+1,W-2,W-2,r);c.stroke();c.globalAlpha=1;return cv}
