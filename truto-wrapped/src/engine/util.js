// Small helpers every piece uses: random numbers, colours, money, and pixel ellipses and lines drawn with fillRect.
export const rnd=Math.random,R=(a,b)=>a+rnd()*(b-a),pick=a=>a[Math.floor(rnd()*a.length)],clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t;
export const hex=c=>{const n=parseInt(c.slice(1),16);return[n>>16,n>>8&255,n&255]},rgb=(r,gg,b)=>'#'+[r,gg,b].map(v=>clamp(Math.round(v),0,255).toString(16).padStart(2,'0')).join('');
export const mix=(a,b,t)=>{const A=hex(a),B=hex(b);return rgb(lerp(A[0],B[0],t),lerp(A[1],B[1],t),lerp(A[2],B[2],t))},dk=(c,t=.25)=>mix(c,'#0d0a14',t),lt=(c,t=.25)=>mix(c,'#ffffff',t);
export const money=v=>'$'+Math.round(v).toLocaleString('en-US');
// a filled ellipse and a line, both snapped to whole pixels
export function ell(c,cx,cy,rx,ry,col){c.fillStyle=col;cx=Math.round(cx);cy=Math.round(cy);for(let y=-ry;y<=ry;y++){const w=Math.round(rx*Math.sqrt(Math.max(0,1-y*y/(ry*ry||1))));c.fillRect(cx-w,cy+y,w*2+1,1)}}
export function line(c,x0,y0,x1,y1,col,w=1){c.fillStyle=col;const n=Math.ceil(Math.max(Math.abs(x1-x0),Math.abs(y1-y0)))||1;for(let i=0;i<=n;i++)c.fillRect(Math.round(lerp(x0,x1,i/n)-w/2),Math.round(lerp(y0,y1,i/n)-w/2),w,w)}
