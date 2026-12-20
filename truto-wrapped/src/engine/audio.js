// Web Audio, with no sound files. snd holds the context and the buses: master (through a limiter), mus (the current music theme),
// and two noise buffers, nz (white) and bn (brown). sndInit(beds) builds them on the first click; beds(c) may add looping beds made with bed().
// tone and noise are one-shot effects; mv and mn are their scheduled forms for music, and IN is a small band built from them.
// music(now, name, themes, duck) runs the step sequencer: a theme is {bpm(), play(step, time, sixteenth)}.
export const snd={ctx:null,on:false,touched:false,vol:.6};
export function sndInit(beds){if(snd.ctx)return;const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;const c=snd.ctx=new AC();snd.master=c.createGain();snd.master.gain.value=0;const lim=c.createDynamicsCompressor();lim.threshold.value=-12;lim.ratio.value=8;lim.attack.value=.004;lim.release.value=.2;snd.master.connect(lim).connect(c.destination);snd.mus=c.createGain();snd.mus.gain.value=.9;snd.mus.connect(snd.master);
 const mk=f=>{const b=c.createBuffer(1,c.sampleRate*3,c.sampleRate);f(b.getChannelData(0));return b};
 snd.nz=mk(d=>{for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1});
 // brown noise, for anything that should rumble and not hiss
 snd.bn=mk(d=>{let l=0;for(let i=0;i<d.length;i++){l=(l+.02*(Math.random()*2-1))/1.02;d[i]=l*3.5}});
 // beds that loop all the time, for the piece to fill in
 if(beds)beds(c)}
export function bed(buf,type,f,q){const c=snd.ctx,s=c.createBufferSource(),fl=c.createBiquadFilter(),gn=c.createGain();s.buffer=buf;s.loop=true;fl.type=type;fl.frequency.value=f;fl.Q.value=q;gn.gain.value=0;s.connect(fl).connect(gn).connect(snd.master);s.start();return{g:gn,f:fl}}
export function tone(f,d,o={}){if(!snd.on)return;const c=snd.ctx,t=c.currentTime+(o.at||0),os=c.createOscillator(),gn=c.createGain();os.type=o.type||'square';os.frequency.setValueAtTime(f,t);if(o.to)os.frequency.exponentialRampToValueAtTime(o.to,t+d);
 gn.gain.setValueAtTime(0,t);gn.gain.linearRampToValueAtTime(o.v||.12,t+.008);gn.gain.exponentialRampToValueAtTime(.0008,t+d);os.connect(gn).connect(snd.master);os.start(t);os.stop(t+d+.03)}
export function noise(d,o={}){if(!snd.on)return;const c=snd.ctx,t=c.currentTime+(o.at||0),s=c.createBufferSource(),fl=c.createBiquadFilter(),gn=c.createGain();s.buffer=snd.nz;fl.type=o.type||'lowpass';fl.frequency.setValueAtTime(o.f||800,t);if(o.to)fl.frequency.exponentialRampToValueAtTime(o.to,t+d);fl.Q.value=o.q||.7;
 gn.gain.setValueAtTime(0,t);gn.gain.linearRampToValueAtTime(o.v||.2,t+(o.a||.01));gn.gain.exponentialRampToValueAtTime(.0008,t+d);s.connect(fl).connect(gn).connect(snd.master);s.start(t,Math.random());s.stop(t+d+.05)}
// A small step sequencer. A theme is a tempo and a function that plays one sixteenth-note step; musFrame() picks the theme from what is
// happening on screen and schedules steps a little ahead on the audio clock. Each theme gets its own output, so a change of scene fades
// the old one out whole. One-off stings (a cut-in, a sacrifice, the usage limit) go straight to the master and are never cut off.
export const hz=n=>440*Math.pow(2,(n-69)/12);
export const mus={name:null,i:0,next:0};
// a pitched voice: one or more detuned oscillators through a filter, with a swell and a tail
export function mv(t,n,d,o={}){const c=snd.ctx,g=c.createGain(),fl=c.createBiquadFilter(),v=o.v||.08,a=Math.min(o.a||.012,d*.5);
 fl.type=o.ft||'lowpass';fl.frequency.setValueAtTime(o.f||1600,t);if(o.fto)fl.frequency.exponentialRampToValueAtTime(o.fto,t+d);fl.Q.value=o.q||.8;
 g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+a);g.gain.setValueAtTime(v,t+Math.max(a,d*(o.hold??.5)));g.gain.exponentialRampToValueAtTime(.0008,t+d);
 for(const ce of o.det||[0]){const os=c.createOscillator();os.type=o.type||'sawtooth';os.frequency.setValueAtTime(hz(n),t);if(o.bend)os.frequency.exponentialRampToValueAtTime(hz(n+o.bend),t+d);os.detune.value=ce;os.connect(fl);os.start(t);os.stop(t+d+.05)}
 fl.connect(g).connect(o.out||snd.mus)}
export function mn(t,d,o={}){const c=snd.ctx,s=c.createBufferSource(),fl=c.createBiquadFilter(),g=c.createGain();s.buffer=snd.nz;fl.type=o.ft||'lowpass';fl.frequency.setValueAtTime(o.f||800,t);if(o.fto)fl.frequency.exponentialRampToValueAtTime(o.fto,t+d);fl.Q.value=o.q||.7;
 g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(o.v||.2,t+Math.min(o.a||.004,d*.9));g.gain.exponentialRampToValueAtTime(.0008,t+d);s.connect(fl).connect(g).connect(o.out||snd.mus);s.start(t,Math.random()*2);s.stop(t+d+.05)}
export const IN={
 bass:(t,n,d,v=.13,out)=>mv(t,n,d,{f:620,fto:200,v,det:[0,8],hold:.3,out}),
 brass:(t,n,d,v=.06,out)=>mv(t,n,d,{f:2600,fto:900,a:.03,v,det:[-7,7],hold:.7,out}),
 choir:(t,n,d,v=.04,out)=>mv(t,n,d,{ft:'bandpass',f:880,q:1.6,a:d*.3,v,det:[-11,0,11],hold:.75,out}),
 organ:(t,n,d,v=.03,out)=>{mv(t,n,d,{type:'square',f:1400,a:.02,v,hold:.85,out});mv(t,n+12,d,{type:'square',f:2000,a:.02,v:v*.5,hold:.85,out})},
 bell:(t,n,d=1.4,v=.05,out)=>{mv(t,n,d,{type:'sine',a:.004,v,hold:.04,f:6000,out});mv(t,n+19,d*.4,{type:'sine',a:.004,v:v*.3,hold:.04,f:8000,out})},
 pluck:(t,n,v=.06,out)=>mv(t,n,.2,{type:'square',f:2400,fto:500,a:.004,v,hold:.08,out}),
 kick:(t,v=1,out)=>{mv(t,38,.26,{type:'sine',bend:-20,a:.003,v:.45*v,hold:.1,f:500,out});mn(t,.05,{f:1200,v:.1*v,out})},
 taiko:(t,v=1,out)=>{mv(t,33,.5,{type:'sine',bend:-8,a:.004,v:.5*v,hold:.12,f:400,out});mn(t,.2,{f:300,v:.3*v,out})},
 snare:(t,v=1,out)=>{mn(t,.15,{ft:'bandpass',f:1900,q:.8,v:.2*v,out});mv(t,57,.08,{type:'triangle',bend:-6,a:.003,v:.1*v,hold:.1,out})},
 hat:(t,v=1,out)=>mn(t,.035,{ft:'highpass',f:7000,v:.06*v,out}),
 crash:(t,v=1,out)=>mn(t,1.5,{ft:'highpass',f:3200,v:.14*v,a:.006,out})};
// switch to theme name (null for silence), fading the old one out whole, and schedule the next steps a little ahead on the audio clock
export function music(now,want,TH,duck=.9){if(want!==mus.name){mus.name=want;mus.i=0;mus.next=now+.1;snd.mus.gain.cancelScheduledValues(now);snd.mus.gain.setTargetAtTime(0,now,want?.12:.03);snd.mus=snd.ctx.createGain();snd.mus.gain.value=.9;snd.mus.connect(snd.master)}
 snd.mus.gain.setTargetAtTime(duck,now,.08);
 const th=TH[want];if(!th)return;if(mus.next<now-.25)mus.next=now+.05;
 while(mus.next<now+.16){const q=15/th.bpm();th.play(mus.i++,mus.next,q);mus.next+=q}}
