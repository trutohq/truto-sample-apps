// What each work type wears: rectangles [x, y, w, h, colour] on the 32 by 48 sprite, drawn over it with an ink outline.
// A sixth value of 1 leaves the outline off, for thin lines such as a strap.
// The head runs from x 8 to 23; eyes sit at y 12 to 14, so hats stop at y 9.
import {SW,SH,INK} from '../engine/sprites.js';
const W='#f6f2ea',GOLD='#ffc93c',RED='#e23d2e',NAVY='#22305f';
export const OUTFIT={
 'The 5 am Shipper':[[8,7,16,3,'#6b4bd8'],[10,8,5,1,W],[17,8,5,1,W]], // sleep mask, pushed up
 'The Early Bird':[[12,2,8,5,GOLD],[10,4,2,2,GOLD],[20,1,4,4,GOLD],[24,3,2,1,'#f2762e'],[22,2,1,1,INK],[13,4,4,2,'#f2a51e']], // a bird on the head
 'The Night Owl':[[9,6,14,3,W],[10,3,12,3,'#4b6bff'],[14,1,11,2,'#4b6bff'],[23,3,3,5,'#4b6bff'],[23,8,4,3,W]], // nightcap
 'The Last One Out':[[8,7,16,2,'#30323d'],[13,5,6,5,'#8b90a3'],[14,6,4,3,'#fff6a8']], // headlamp
 'The Weekend Warrior':[[8,7,16,3,RED],[24,8,3,2,RED],[25,10,2,4,RED],[8,8,16,1,'#ff6a55']], // bandana
 'The Friday Closer':[[10,6,12,3,'#ff5fb0'],[12,4,8,2,GOLD],[14,2,4,2,'#37c8ff'],[15,0,2,2,W]], // party hat
 'The Shipping Machine':[[8,7,16,2,NAVY],[7,3,18,4,W],[9,1,14,2,W],[14,4,4,3,GOLD],[9,9,14,1,INK]], // captain's cap
 'The Ticket Slayer':[[8,4,16,5,'#9aa3b5'],[10,2,12,2,'#c3cad8'],[15,2,2,7,GOLD],[4,3,3,3,W],[3,0,3,3,W],[25,3,3,3,W],[26,0,3,3,W]], // horned helmet
 'The Eagle Eye':[[8,7,16,2,'#5b3a26'],[9,5,6,5,GOLD],[17,5,6,5,GOLD],[10,6,4,3,'#7fe3ff'],[18,6,4,3,'#7fe3ff']], // goggles, pushed up
 'The Long Hauler':[[9,3,14,4,RED],[12,2,8,5,W],[7,7,18,2,'#b32a1e'],[14,4,4,2,RED]], // trucker cap
 'The Town Crier':[[5,7,22,2,'#7a1f2b'],[7,4,18,3,'#a52b3a'],[11,2,10,2,'#a52b3a'],[7,6,18,1,GOLD]], // tricorn
 'The Emoji Diplomat':[[10,0,12,7,'#23242e'],[10,5,12,2,'#ff5fb0'],[6,7,20,2,'#23242e']], // top hat
 'The Meeting Marathoner':[[8,7,16,3,W],[8,8,16,1,RED],[13,23,1,4,RED],[18,23,1,4,RED],[14,26,4,4,GOLD]], // sweatband and medal
 'The Nine to Fiver':[[12,21,1,1,'#2c46ff',1],[13,22,1,1,'#2c46ff',1],[13,23,1,1,'#2c46ff',1],[14,24,1,1,'#2c46ff',1],[14,25,1,1,'#2c46ff',1],[19,21,1,1,'#2c46ff',1],[18,22,1,1,'#2c46ff',1],[18,23,1,1,'#2c46ff',1],[17,24,1,1,'#2c46ff',1],[17,25,1,1,'#2c46ff',1],[15,26,2,1,'#8b90a3',1],[13,27,6,5,W],[13,27,6,1,'#2c46ff'],[14,29,2,2,'#9aa3b5'],[17,29,1,1,'#9aa3b5'],[17,30,1,1,'#9aa3b5']], // lanyard and ID badge
};
export function wear(base,type){const o=OUTFIT[type];if(!o)return base;
 const k=base.width/SW,cv=Object.assign(document.createElement('canvas'),{width:base.width,height:SH*k}),c=cv.getContext('2d');
 const P=(x,y,w,h,f)=>{c.fillStyle=f;c.fillRect(x*k,y*k,w*k,h*k)};c.drawImage(base,0,0);
 for(const[x,y,w,h,,bare]of o)if(!bare){P(x-1,y,w+2,h,INK);P(x,y-1,w,h+2,INK)}
 for(const r of o)P(...r);return cv}
