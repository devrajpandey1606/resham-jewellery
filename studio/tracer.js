// A small path tracer: follows light through gems, off gold and into cream.
const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes; uniform int uFrame;
uniform vec3 uCamP, uCamT; uniform float uFov, uAp;
uniform vec2 uShift;
uniform vec3 uCream; uniform int uMetal, uStone;
uniform vec4 uSwirl; uniform float uSeed, uLight, uRough;
out vec4 outC;
#define TAU 6.2831853
#define ZERO min(uFrame,0)
uint sd;
float rnd(){ sd=sd*747796405u+2891336453u; uint w=((sd>>((sd>>28u)+4u))^sd)*277803737u; return float(((w>>22u)^w)>>8u)/16777216.; }
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
vec2 U(vec2 a, vec2 b){ return a.x<b.x?a:b; }
float cap(vec3 p, vec3 a, vec3 b, float r){ vec3 q=p-a,d=b-a; return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.))-r; }
float box2(vec2 c, vec2 h, float r){ vec2 q=abs(c)-h; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float tor(vec3 p, float R, float r){ return length(vec2(length(p.xz)-R,p.y))-r; }

// Round brilliant cut, girdle radius 1, face up
float brill(vec3 p){
  vec2 q=abs(p.xz); if(q.y>q.x) q=q.yx;
  vec2 m=vec2(-.38268,.92388); q-=2.*max(dot(q,m),0.)*m;
  float h=dot(q,vec2(.98079,.19509)), s=dot(q,vec2(.92388,.38268)), y=p.y;
  float d=y-.3224;
  d=max(d,q.x*.5664+y*.8241-.5829);
  d=max(d,s*.3746+y*.9272-.4927);
  d=max(d,h*.6561+y*.7547-.6586);
  d=max(d,q.x*.6528-y*.7576-.6680);
  d=max(d,h*.6691-y*.7431-.6712);
  return max(d,length(p.xz)-1.);
}
float seg(float s,float y,vec2 a,vec2 b){ vec2 n=normalize(vec2(abs(b.y-a.y),(b.x-a.x)*sign(b.y-a.y))); return n.x*(s+a.x)+n.y*(y-a.y); }
// Emerald (step) cut, half sizes .7 x 1
float stepcut(vec3 p){
  vec2 q=abs(p.xz);
  float s=max(max(q.x-.7,q.y-1.),dot(q,vec2(.7071))-1.02), y=p.y;
  float d=max(s,y-.27);
  d=max(d,seg(s,y,vec2(0.,.03),vec2(.09,.13)));
  d=max(d,seg(s,y,vec2(.09,.13),vec2(.19,.21)));
  d=max(d,seg(s,y,vec2(.19,.21),vec2(.32,.27)));
  d=max(d,seg(s,y,vec2(0.,-.03),vec2(.14,-.24)));
  d=max(d,seg(s,y,vec2(.14,-.24),vec2(.36,-.52)));
  d=max(d,seg(s,y,vec2(.36,-.52),vec2(.70,-.86)));
  return d;
}

// The cream: slow spoon swirls that go calm under the jewellery
float rise(vec2 x){ float b=max(-x.y-4.5,0.); return .16*b*b; }
float H(vec2 x){
  vec2 w=x+.35*sin(x.yx*.9+uSeed)+.10*sin(x.yx*2.1+uSeed*2.);
  float r=length(x), ph=pow(length(w),.80)*1.25*uSwirl.y-atan(w.y,w.x)*uSwirl.w;
  float v=.5+.5*sin(ph); v=mix(v,v*v*v,.55);
  float am=smoothstep(uSwirl.z*.4,uSwirl.z*1.7,r);
  return rise(x)+uSwirl.x*am*v+.0035*am*sin(ph*8.)+.02*sin(x.x*1.7+uSeed)*sin(x.y*1.4);
}
// repeat round the y axis: returns offset from the nearest cell centre in (radial,tangent)
vec3 polar(vec2 x, float n, float off, out float k){
  float a=atan(x.y,x.x); k=floor(a/TAU*n-off+.5); float c=(k+off)*TAU/n;
  vec2 d=vec2(cos(c),sin(c)); return vec3(dot(x,d),dot(x,vec2(-d.y,d.x)),c);
}
`;

// Materials: 1 metal, 2 main stone, 3 diamond, 4 pearl, 5 ruby cabochon, 6 second metal
const PARTS = `
void band(vec3 q, float w, inout vec2 S){
  float t=mix(1.,.6,smoothstep(.1,1.,q.y));
  S=U(S,vec2(box2(vec2(length(q.xy)-1.,q.z),vec2(.012,w*t),.052),1.));
}
void solitaire(vec3 q, inout vec2 S, inout vec2 G){
  band(q,.07,S);
  vec3 f=vec3(abs(q.x),q.y,abs(q.z));
  S=U(S,vec2(cap(f,vec3(.05,1.04,.05),vec3(.325,1.49,.325),.030),1.));
  S=U(S,vec2(cap(f,vec3(.325,1.49,.325),vec3(.292,1.56,.292),.036),1.));
  S=U(S,vec2(tor(q-vec3(0,1.25,0),.185,.02),1.));
  G=U(G,vec2(brill((q-vec3(0,1.47,0))/.44)*.44,2.));
}
void halo(vec3 q, inout vec2 S, inout vec2 G){
  band(q,.075,S);
  vec3 f=vec3(abs(q.x),q.y,abs(q.z));
  S=U(S,vec2(cap(f,vec3(.05,1.00,.05),vec3(.37,1.42,.45),.040),1.));
  vec2 ab=vec2(.545,.665); vec2 x=q.xz;
  float k0=length(x/ab),k1=length(x/(ab*ab)); float e=k0*(k0-1.)/max(k1,1e-3);
  S=U(S,vec2(box2(vec2(e,q.y-1.435),vec2(.085,.022),.018),1.));
  G=U(G,vec2(brill((q-vec3(0,1.47,0))/vec3(.42,.44,.54))*.42,2.));
  float n=22.,a=atan(x.y/ab.y,x.x/ab.x),k=floor(a/TAU*n+.5)*TAU/n;
  vec2 c=ab*vec2(cos(k),sin(k));
  G=U(G,vec2(brill((q-vec3(c.x,1.475,c.y))/.083)*.083,3.));
  float k2=(floor(a/TAU*n)+.5)*TAU/n; vec2 u=vec2(cos(k2),sin(k2));
  S=U(S,vec2(length(q-vec3((ab+.066)*u,1.485).xzy)-.021,1.));
  S=U(S,vec2(length(q-vec3((ab-.062)*u,1.485).xzy)-.021,1.));
  S=U(S,vec2(cap(f,vec3(.315,1.46,.405),vec3(.272,1.57,.35),.034),1.));
}
void eternity(vec3 q, inout vec2 S, inout vec2 G){
  float l=length(q.xy),k;
  S=U(S,vec2(box2(vec2(l-1.02,abs(q.z)-.142),vec2(.05,.010),.016),1.));
  S=U(S,vec2(box2(vec2(l-.93,q.z),vec2(.010,.13),.012),1.));
  vec3 c=polar(q.xy,26.,0.,k);
  G=U(G,vec2(brill(vec3(c.y,c.x-1.065,q.z)/.121)*.121,2.));
  c=polar(q.xy,26.,.5,k);
  S=U(S,vec2(length(vec3(c.x-1.08,c.y,abs(q.z)-.100))-.027,1.));
}
void rope(vec3 q, float tw, float m, inout vec2 S){
  vec2 c=rot(atan(q.y,q.x)*tw)*vec2(length(q.xy)-1.,q.z);
  float a=atan(c.y,c.x),k=floor(a/TAU*3.+.5)*TAU/3.;
  S=U(S,vec2((length(c-.068*vec2(cos(k),sin(k)))-.074)*.72,m));
}
// flower of diamonds round a coloured stone, face up
void flower(vec3 q, inout vec2 S, inout vec2 G){
  float k,l=length(q.xz);
  S=U(S,vec2(box2(vec2(l,q.y+.02),vec2(.52,.015),.03),1.));
  G=U(G,vec2(brill((q-vec3(0,.21,0))/.25)*.25,2.));
  S=U(S,vec2(tor(q-vec3(0,.17,0),.262,.030),1.));
  S=U(S,vec2(box2(vec2(l-.262,q.y-.07),vec2(.004,.09),.018),1.));
  vec3 c=polar(q.xz,8.,0.,k);
  vec3 g=vec3(c.x-.47,q.y-.12,c.y);
  G=U(G,vec2(brill(g/vec3(.165,.15,.14))*.14,3.));
  vec2 ab=vec2(.18,.155); float k0=length(g.xz/ab),k1=length(g.xz/(ab*ab)),e=k0*(k0-1.)/max(k1,1e-3);
  S=U(S,vec2(box2(vec2(e,q.y-.06),vec2(.004,.055),.016),1.));
  c=polar(q.xz,8.,.5,k);
  S=U(S,vec2(length(vec3(c.x-.62,q.y-.05,c.y))-.055,1.));
}
void jhumka(vec3 q, inout vec2 S, inout vec2 G){
  float k,l=length(q.xz),a=atan(q.z,q.x); vec3 c;
  vec2 ab=vec2(.80,.76),x=vec2(l,q.y);
  float k0=length(x/ab),k1=length(x/(ab*ab)),e=k0*(k0-1.)/max(k1,.4);
  e+=.012*cos(a*28.)*smoothstep(.30,.42,q.y)*smoothstep(.72,.6,q.y);
  S=U(S,vec2(max(abs(e)-.022,-q.y),1.));
  S=U(S,vec2(tor(q,.80,.034),1.));
  S=U(S,vec2(tor(q-vec3(0,.385,0),.70,.020),1.));
  S=U(S,vec2(tor(q-vec3(0,.075,0),.812,.014),1.));
  c=polar(q.xz,52.,0.,k); S=U(S,vec2(length(vec3(c.x-.828,q.y-.035,c.y))-.030,1.));
  c=polar(q.xz,40.,0.,k); S=U(S,vec2(length(vec3(c.x-.715,q.y-.335,c.y))-.026,1.));
  c=polar(q.xz,18.,0.,k); S=U(S,vec2(length(vec3(c.x-.765,q.y-.195,c.y)*vec3(1.4,1.,1.))/1.4-.056,5.));
  c=polar(q.xz,18.,.5,k); S=U(S,vec2(length(vec3(c.x-.785,q.y-.195,c.y))-.026,1.));
  c=polar(q.xz,24.,0.,k); S=U(S,vec2(length(vec3(c.x-.785,q.y+.105,c.y))-.080,4.));
  c=polar(q.xz,12.,0.,k); S=U(S,vec2(length(vec3(c.x-.17,q.y-.765,c.y))-.045,1.));
  S=U(S,vec2(length(q-vec3(0,.83,0))-.10,1.));
  vec3 r=q-vec3(0,.985,0); S=U(S,vec2(length(vec2(length(r.xy)-.06,r.z))-.018,1.));
  vec3 h=(q-vec3(0,1.52,0)).xzy; h.y-=.02; h/=.80;
  vec2 s2=vec2(1e3,0),g2=vec2(1e3,0); flower(h,s2,g2); s2.x*=.80; g2.x*=.80; S=U(S,s2); G=U(G,g2);
}
float ball(vec3 p, vec3 c, float r){ return length(p-c)-r; }
`;

const SCENES = {
  bare: ``,
  solitaire: `vec3 q=p-vec3(0,1.0,0); q.xz=rot(.55)*q.xz; q.yz=rot(-.30)*q.yz; solitaire(q,S,G);`,
  halo: `vec3 q=p-vec3(0,1.0,0); q.xz=rot(.50)*q.xz; q.yz=rot(-.34)*q.yz; halo(q,S,G);`,
  eternity: `vec3 q=p-vec3(0,.98,0); q.xz=rot(.95)*q.xz; q.yz=rot(-.16)*q.yz; eternity(q,S,G);`,
  rope: `vec3 q=p-vec3(-.3,.98,-.15); q.xz=rot(.7)*q.xz; q.yz=rot(-.08)*q.yz; rope(q,7.,1.,S);
    q=p-vec3(.62,.42,.55); q.yz=rot(1.22)*q.yz; q.xy=rot(.3)*q.xy; q.xz=rot(-.25)*q.xz; rope(q,7.,6.,S);`,
  jhumka: `for(int i=ZERO;i<2;i++){ vec3 q=p-(i==0?vec3(-.98,.36,-.30):vec3(.98,.34,.30)); float b=length(q-vec3(0,.85,0))-1.32;
      if(b<.25){ q.xz=rot(i==0?-.30:.22)*q.xz; q.yz=rot(-.06)*q.yz; jhumka(q,S,G); } else S=U(S,vec2(b,1.)); }`,
  studs: `vec3 q=p-vec3(-.62,.42,-.1); q.xy=rot(.25)*q.xy; q.yz=rot(-.80)*q.yz; float b=length(q)-.8;
    if(b<.2) flower(q,S,G); else S=U(S,vec2(b,1.));
    q=p-vec3(.72,.26,.45); q.xy=rot(-.30)*q.xy; q.yz=rot(-.34)*q.yz; b=length(q)-.8;
    if(b<.2) flower(q,S,G); else S=U(S,vec2(b,1.));`,
  hoops: `for(int i=ZERO;i<2;i++){ vec3 q=p-(i==0?vec3(-.55,.95,-.35):vec3(.55,.92,.35)); q.xz=rot(i==0?.95:.35)*q.xz; q.yz=rot(i==0?-.12:-.2)*q.yz;
    vec2 c=rot(atan(q.y,q.x)*4.)*vec2(length(q.xy)-1.,q.z); S=U(S,vec2(box2(c,vec2(.066),.050)*.72,1.)); }`,
  pearls: `for(int i=ZERO;i<2;i++){ float R=i==0?2.02:1.66,n=i==0?48.:39.,k; vec3 c=polar(p.xz,n,0.,k); vec2 u=R*vec2(cos(c.z),sin(c.z));
      float y=H(u)+.125; S=U(S,vec2(length(p-vec3(u.x,y,u.y))-.129,4.)); }
    vec3 q=p-vec3(0,H(vec2(0,1.70))+.22,1.70); q.yz=rot(-.35)*q.yz; float b=length(q)-.8;
    if(b<.2) flower(q,S,G); else S=U(S,vec2(b,1.));`,
  pendant: `vec3 q=p-vec3(0,.66,.95); q.yz=rot(-.62)*q.yz; vec3 g=q/.62;
    G=U(G,vec2(stepcut(g-vec3(0,.10,0))*.62,2.));
    vec2 f=abs(q.xz); float s=max(max(f.x-.434,f.y-.62),dot(f,vec2(.7071))-.632);
    S=U(S,vec2(box2(vec2(s-.030,q.y-.01),vec2(.004,.095),.020),1.));
    S=U(S,vec2(box2(vec2(s-.135,q.y+.03),vec2(.010,.020),.020),1.));
    S=U(S,vec2(max(box2(vec2(s-.08,q.y+.05),vec2(.05,.004),.012),0.)+min(box2(vec2(s-.08,q.y+.05),vec2(.05,.004),.012),0.),1.));
    S=U(S,vec2(cap(vec3(f.x,q.y,f.y),vec3(.385,.05,.560),vec3(.335,.225,.510),.034),1.));
    vec3 t=q-vec3(0,.06,-.90); G=U(G,vec2(brill(t/.125)*.125,3.));
    S=U(S,vec2(box2(vec2(length(t.xz)-.135,t.y+.02),vec2(.004,.05),.016),1.));
    vec3 r=q-vec3(0,.0,-1.09); S=U(S,vec2(length(vec2(length(r.xz)-.075,r.y))-.024,1.));
    { float k,R=1.62; vec2 x=p.xz-vec2(0,-1.55); vec3 c=polar(x,84.,0.,k); for(int i=ZERO;i<2;i++){ float kk=k+(i==0?0.:sign(c.y)),a=kk*TAU/84.; vec2 d=vec2(cos(a),sin(a)),w=R*d+vec2(0,-1.55);
        vec3 l=vec3(dot(p.xz-w,d),p.y-H(w)-.055,dot(p.xz-w,vec2(-d.y,d.x))); if(mod(kk,2.)>.5) l.xy=l.yx; l.z=max(abs(l.z)-.040,0.)*sign(l.z);
        S=U(S,vec2(length(vec2(length(l.xz)-.040,l.y))-.0175,1.)); } }`,
  tennis: `{ float k,R=1.55; vec3 c=polar(p.xz,38.,0.,k); vec2 u=R*vec2(cos(c.z),sin(c.z)); float y=H(u)+.15; vec3 l=vec3(c.x-R,p.y-y,c.y);
      G=U(G,vec2(brill(l/.118)*.118,2.));
      vec3 f=vec3(abs(l.x),l.y,abs(l.z));
      S=U(S,vec2(cap(f,vec3(.05,-.11,.05),vec3(.090,.02,.090),.017),1.));
      S=U(S,vec2(length(f-vec3(.084,.034,.084))-.024,1.));
      S=U(S,vec2(box2(vec2(max(f.x,f.z)-.075,l.y+.075),vec2(.012,.012),.012),1.));
      S=U(S,vec2(length(vec2(length(p.xz)-R,p.y-y+.10))-.026,1.)); }`,
  bangles: `for(int i=ZERO;i<3;i++){ vec3 q=p-(i==0?vec3(0,.12,0):i==1?vec3(.10,.50,.05):vec3(-.06,.90,-.04)); q.xy=rot(i==2?.05:-.02*float(i))*q.xy; q/=1.5; vec2 s=vec2(1e3,0); float k,l=length(q.xz);
      if(i==1){ s=U(s,vec2(box2(vec2(l-1.,q.y),vec2(.012,.095),.016),1.));
        s=U(s,vec2(length(vec2(l-1.02,abs(q.y)-.105))-.022,1.));
        vec3 c=polar(q.xz,44.,0.,k); s=U(s,vec2(length(vec3(c.x-1.03,c.y,q.y))-.050,5.));
        c=polar(q.xz,88.,0.,k); s=U(s,vec2(length(vec3(c.x-1.035,c.y,abs(q.y)-.075))-.018,1.)); }
      else { s=U(s,vec2(box2(vec2(l-.985,q.y),vec2(.012,.055),.016),1.));
        vec3 c=polar(q.xz,58.,0.,k); s=U(s,vec2(length(vec3(c.x-1.03,c.y,q.y))-.052,i==0?4.:1.));
        s=U(s,vec2(length(vec2(l-1.01,abs(q.y)-.066))-.016,1.)); }
      s.x*=1.5; S=U(S,s); }`,
  chain: `{ float k,R=1.55; vec3 c=polar(p.xz,34.,0.,k); vec2 u=R*vec2(cos(c.z),sin(c.z)); vec3 l=vec3(c.x-R,p.y-H(u)-.125,c.y);
      for(int i=-1;i<2;i++){ float kk=k+float(i),a=kk*TAU/34.; vec2 d=vec2(cos(a),sin(a)); vec2 w=R*d; vec3 m=vec3(dot(p.xz-w,d),p.y-H(w)-.125,dot(p.xz-w,vec2(-d.y,d.x)));
        m.xy=rot(mod(kk,2.)>.5?.80:-.80)*m.xy; m.z=max(abs(m.z)-.095,0.)*sign(m.z); S=U(S,vec2(length(vec2(length(m.xz)-.098,m.y))-.044,1.)); } }`,
  hero: `vec3 q=p-vec3(0,1.0,0); q.xz=rot(.46)*q.xz; q.yz=rot(-.36)*q.yz; float b=length(q-vec3(0,.3,0))-1.75;
    if(b<.25) halo(q,S,G); else S=U(S,vec2(b,1.));
    { float k,R=3.05; vec2 x=p.xz-vec2(1.75,-.05); vec3 c=polar(x,74.,0.,k); for(int i=0;i<2;i++){ float a=(k+(i==0?0.:sign(c.y)))*TAU/74.; vec2 u=R*vec2(cos(a),sin(a))+vec2(1.75,-.05);
      float y=H(u)+.12; S=U(S,vec2(length(p-vec3(u.x,y,u.y))-.129,4.)); } }
    G=U(G,vec2(brill((p-vec3(-.35,H(vec2(-.35,1.35))+.12,1.35))/.17)*.17,3.));
    vec3 g=p-vec3(.12,H(vec2(.12,1.75))+.10,1.75); g.xy=rot(.5)*g.xy; G=U(G,vec2(brill(g/.13)*.13,3.));`
};

const BODY = `
vec2 gemsOnly(vec3 p){ vec2 S=vec2(1e3,0),G=vec2(1e3,0); scene(p,S,G); return G; }
vec2 map(vec3 p, bool noGem){
  vec2 S=vec2(1e3,0),G=vec2(1e3,0); scene(p,S,G);
  float top=uSwirl.x+.06;
  float back=p.z<-4.3?.42:1.; top+=rise(p.xz); float f=p.y>top+.15?(p.y-top)*back:(p.y-H(p.xz))*.62*back;
  S=U(S,vec2(f,0.));
  return noGem?S:U(S,G);
}
vec3 nrm(vec3 p, bool gem){
  vec3 n=vec3(0); float e=gem?.0006:.0009;
  for(int i=ZERO;i<4;i++){ vec3 d=.5773*(2.*vec3((((i+3)>>1)&1),((i>>1)&1),(i&1))-1.);
    n+=d*(gem?gemsOnly(p+d*e).x:map(p+d*e,false).x); }
  return normalize(n);
}
struct Lamp{ vec3 w,u,v; vec2 s; vec3 c; };
Lamp lamp(int i){
  vec3 w; vec2 s; vec3 c;
  if(i==0){ w=vec3(-.62,.95,-.35); s=vec2(.62,.40); c=vec3(1.,.955,.89)*5.2; }
  else if(i==1){ w=vec3(1.05,.55,.10); s=vec2(.16,.85); c=vec3(1.,.95,.92)*4.6; }
  else { w=vec3(.15,.85,1.10); s=vec2(.60,.22); c=vec3(1.,.97,.96)*1.1; }
  w.xz=rot(uLight)*w.xz; w=normalize(w);
  vec3 u=normalize(cross(vec3(0,1,0),w)); return Lamp(w,u,cross(w,u),s,c);
}
vec3 env(vec3 d, bool lamps, bool gem){
  vec3 c=mix(uCream*.30+.02,vec3(.50,.47,.50),smoothstep(-.1,1.,d.y))*.42;
  if(lamps) for(int i=ZERO;i<3;i++){ Lamp l=lamp(i); float z=dot(d,l.w);
    if(z>0.){ vec2 q=abs(vec2(dot(d,l.u),dot(d,l.v))/z)-l.s; float e=max(q.x,q.y); c+=l.c*smoothstep(.02,-.04,e); } }
  if(gem&&d.y>0.){ vec2 q=d.xz/(1.+d.y)*7.+vec2(uLight*2.,0.); vec2 f=fract(q)-.5; vec2 i=floor(q); float h=fract(sin(dot(i,vec2(127.1,311.7)))*43758.5);
    if(h>.72) c+=vec3(15.)*smoothstep(.26,.18,length(f)); }
  return c;
}
vec3 soft(vec3 d, float bl){ vec3 c=vec3(0); for(int i=ZERO;i<3;i++){ Lamp l=lamp(i); float z=dot(d,l.w); if(z>.05){ vec2 q=abs(vec2(dot(d,l.u),dot(d,l.v))/z)-l.s; float e=length(max(q,0.))+min(max(q.x,q.y),0.); c+=l.c*smoothstep(bl,-bl,e); } } return c; }
vec3 ball3(){ float z=2.*rnd()-1.,a=TAU*rnd(),r=sqrt(max(0.,1.-z*z)); return vec3(r*cos(a),r*sin(a),z); }
vec3 metalC(int m){ return m==0?vec3(1.,.70,.27):m==1?vec3(.98,.62,.47):vec3(.90,.885,.87); }
void stone(int id, out float ior, out vec3 sig, out float ds){
  int s=id==3?0:uStone; ds=0.;
  if(s==0){ ior=2.40; sig=vec3(.04,.03,.02); ds=.035; }
  else if(s==1){ ior=1.77; sig=vec3(.30,8.5,5.6); }
  else if(s==2){ ior=1.60; sig=vec3(11.,2.5,6.2); }
  else if(s==3){ ior=1.77; sig=vec3(3.3,1.75,.16); }
  else { ior=1.72; sig=vec3(.45,1.5,.35); }
}
vec3 trace(vec3 ro, vec3 rd){
  vec3 T=vec3(1),L=vec3(0); bool in_=false,skip=false,gp=false; int gid=2,nd=0; float cs=-1.;
  for(int b=ZERO;b<20;b++){
    float t=0.; float id=-1.; vec3 p;
    for(int i=ZERO;i<170;i++){ p=ro+rd*t; vec2 m;
      if(in_){ m=gemsOnly(p); m.x=-m.x; } else m=map(p,false);
      if(m.x<.00035+.00012*t){ id=in_?float(gid):m.y; break; }
      t+=m.x*.93; if(t>26.) break; }
    if(id<-.5){ if(t>26.||rd.y>0.) L+=T*env(rd,!skip,gp); break; }
    if(id>1.5&&id<3.5){
      vec3 n=nrm(p,true); float ior,ds; vec3 sg; stone(int(id),ior,sg,ds);
      if(in_) T*=exp(-sg*t);
      if(ds>0.){ if(cs<0.){ int c=int(rnd()*3.); cs=float(min(c,2)); T*=3.*vec3(c==0,c==1,c>=2); } ior+=ds*(cs-1.); }
      if(in_) n=-n;
      float e=in_?ior:1./ior, c=clamp(-dot(rd,n),0.,1.), k=1.-e*e*(1.-c*c), F=1.;
      if(k>0.){ float ct=sqrt(k),a=in_?ior:1.,g=in_?1.:ior; float rs=(a*c-g*ct)/(a*c+g*ct),rp=(a*ct-g*c)/(a*ct+g*c); F=.5*(rs*rs+rp*rp); }
      gid=int(id); bool shine=!in_; if(shine) L+=T*F*soft(reflect(rd,n),.03);
      if(rnd()<F){ rd=reflect(rd,n); ro=p+n*.0016; }
      else { rd=normalize(e*rd+(e*c-sqrt(max(k,0.)))*n); ro=p-n*.0016; in_=!in_; }
      skip=shine&&!in_; gp=true;
    } else {
      vec3 n=nrm(p,false); if(dot(n,rd)>0.) n=-n; ro=p+n*.0016; in_=false;
      int m=int(id+.5); float c=clamp(-dot(rd,n),0.,1.),f5=pow(1.-c,5.);
      if(m==1||m==6){ vec3 f0=metalC(m==6?(uMetal==1?0:1):uMetal); T*=f0+(1.-f0)*f5; rd=normalize(reflect(rd,n)+uRough*ball3()*rnd()); if(dot(rd,n)<0.) rd=reflect(rd,n); skip=false; gp=false; }
      else {
        vec3 al; float F,ro_;
        if(m==0){ al=uCream; F=.045+.80*f5; ro_=.085; }
        else if(m==4){ al=mix(vec3(.66,.50,.52),vec3(.93,.87,.78),smoothstep(.05,.75,c)); al=mix(al,vec3(.70,.82,.80),.40*smoothstep(.30,.0,abs(c-.42))); F=.13+.6*f5; ro_=.05; }
        else { al=vec3(.62,.012,.05); F=.06+.8*f5; ro_=.02; }
        // the sheen of the lamps and the soft light, both worked out directly so they stay free of grain
        { float pk=rnd(); int li=pk<.6?0:pk<.85?1:2; float pi_=li==0?1./.6:li==1?1./.25:1./.15; Lamp l=lamp(li); vec2 q=(vec2(rnd(),rnd())*2.-1.)*l.s; vec3 dl=l.w+l.u*q.x+l.v*q.y; float r2=dot(dl,dl); dl/=sqrt(r2);
          vec3 R=normalize(reflect(rd,n)+ro_*.6*ball3()); float nl=dot(n,dl);
          vec3 wd=nl>0.?T*al*(1.-F)*l.c*nl/3.14159*(4.*l.s.x*l.s.y)/(r2*sqrt(r2))*pi_:vec3(0);
          vec3 wr=nd<2&&dot(R,n)>0.?T*F*soft(R,m==0?.30:.10)*(m==0?.62:1.):vec3(0);
          for(int k=ZERO;k<2;k++){ vec3 W=k==0?wd:wr,d=k==0?dl:R; if(W.x+W.y+W.z<.0004) continue;
            float s=.004; vec3 V=vec3(1); bool ng=false,hit=false;
            for(int i=ZERO;i<90;i++){ vec2 h=map(ro+d*s,ng); if(h.x<.0008){ if(h.y>1.5&&h.y<3.5){ ng=true; float io,dz; vec3 sg; stone(int(h.y),io,sg,dz); V*=.85*exp(-sg*.30); s+=.002; continue; } hit=true; break; } s+=h.x; if(s>9.) break; }
            if(!hit) L+=W*V; } }
        if(rnd()<F){ rd=normalize(reflect(rd,n)+ro_*ball3()); if(dot(rd,n)<0.) rd=reflect(rd,n); skip=true; gp=false; }
        else {
          T*=al; nd++;
          vec3 w=n+ball3()*.999; rd=normalize(w); skip=true; gp=false;
        }
      }
    }
    if(b>3){ float q=clamp(max(T.x,max(T.y,T.z)),.05,1.); if(rnd()>q) break; T/=q; }
    if(nd>5) break;
  }
  return L;
}
void main(){
  sd=uint(gl_FragCoord.x)*1973u+uint(gl_FragCoord.y)*9277u*4099u+uint(uFrame)*26699u*7919u; rnd(); rnd(); sd^=uint(uFrame)*2654435769u; rnd();
  vec2 j=vec2(rnd()+rnd(),rnd()+rnd())-1.;
  vec2 u=(2.*(gl_FragCoord.xy+j*.9)-uRes)/uRes.y+uShift;
  vec3 f=normalize(uCamT-uCamP),r=normalize(cross(f,vec3(0,1,0))),up=cross(r,f);
  vec3 d=normalize(f*uFov+u.x*r+u.y*up);
  float fd=length(uCamT-uCamP)/dot(d,f); vec3 P=uCamP+d*fd; float a=TAU*rnd(),q=sqrt(rnd())*uAp; vec3 o=uCamP+(r*cos(a)+up*sin(a))*q;
  vec3 c=trace(o,normalize(P-o));
  if(any(isnan(c))||any(isinf(c))) c=vec3(0);
  float m=max(c.x,max(c.y,c.z)); if(m>6.5) c*=6.5/m;
  outC=vec4(c,1.);
}`;

const POST = `#version 300 es
precision highp float; uniform sampler2D uT; uniform float uExp; out vec4 o;
vec3 at(ivec2 p){ ivec2 s=textureSize(uT,0); vec4 c=texelFetch(uT,clamp(p,ivec2(0),s-1),0); return c.rgb/max(c.a,1.); }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec3 c0=at(p); vec3 lc=log(c0+.02); vec3 s=c0; float w=1.;
  for(int y=-3;y<=3;y++) for(int x=-3;x<=3;x++){ if(x==0&&y==0) continue; vec3 c=at(p+ivec2(x,y)); vec3 d=log(c+.02)-lc; float k=exp(-float(x*x+y*y)/7.-dot(d,d)/.026); s+=c*k; w+=k; }
  vec3 c=s/w*uExp; vec3 g=vec3(0); float gw=0.;
  for(int i=0;i<64;i++){ float r=sqrt((float(i)+.5)/64.)*38.,a=float(i)*2.39996; vec3 b=max(at(p+ivec2(r*cos(a),r*sin(a)))-3.2,0.); float k=exp(-r*r/420.); g+=b*k; gw+=k; }
  c+=g/gw*.22;
  c=mix(c,vec3(.70)+.30*(1.-exp(-(c-.70)/.30)),step(.70,c));
  c=mix(12.92*c,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));
  o=vec4(c,1.);
}`;

function program(gl, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, `#version 300 es\nvoid main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`], [gl.FRAGMENT_SHADER, fs]]) {
    const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x));
    gl.attachShader(p, x);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
const tick = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });

const canvas = document.getElementById("view");
const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, powerPreference: "high-performance" });
gl.getExtension("EXT_color_buffer_float"); gl.getExtension("EXT_float_blend");
const cache = {}, post = program(gl, POST);
const state = window.state = { busy: false, done: [], error: null, job: "", pct: 0, queue: [] };

async function render(o) {
  const w = o.w || 1200, h = o.h || 1200, spp = o.spp || 32, W = canvas.width = w, HH = canvas.height = h;
  const t0 = performance.now();
  const pr = cache[o.scene] || (cache[o.scene] = program(gl, HEAD + PARTS + `void scene(vec3 p, inout vec2 S, inout vec2 G){ ${SCENES[o.scene]} }` + BODY));
  const compile = performance.now() - t0;
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, W, HH);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, W, HH); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(pr);
  const u = (n, f, ...v) => gl["uniform" + f](gl.getUniformLocation(pr, n), ...v);
  const t = o.target || [0, .8, 0], az = o.az || 0, el = o.el ?? .6, D = o.dist || 7;
  u("uRes", "2f", W, HH); u("uCamT", "3f", ...t);
  u("uCamP", "3f", t[0] + D * Math.cos(el) * Math.sin(az), t[1] + D * Math.sin(el), t[2] + D * Math.cos(el) * Math.cos(az));
  u("uFov", "1f", o.zoom || 3.2); u("uAp", "1f", o.ap ?? .05); u("uShift", "2f", ...(o.shift || [0, 0]));
  u("uCream", "3f", ...o.cream); u("uMetal", "1i", o.metal || 0); u("uStone", "1i", o.stone || 0);
  u("uSwirl", "4f", ...(o.swirl || [.34, 2.6, 1.3, 2])); u("uSeed", "1f", o.seed || 0); u("uLight", "1f", o.light || 0); u("uRough", "1f", o.rough ?? .07);
  gl.enable(gl.SCISSOR_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  const S = o.tile || 200, px = new Float32Array(4), fr = gl.getUniformLocation(pr, "uFrame");
  for (let i = 0; i < spp; i++) {
    gl.uniform1i(fr, i + 1);
    for (let y = 0; y < HH; y += S) for (let x = 0; x < W; x += S) {
      gl.scissor(x, y, S, S); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, px);
      if (gl.isContextLost()) throw new Error("context lost");
    }
    state.pct = Math.round(100 * (i + 1) / spp); await tick();
    if (state.stop) break;
  }
  gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(post); gl.uniform1f(gl.getUniformLocation(post, "uExp"), o.exp || 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
  for (const [suffix, size, q] of o.out || []) {
    const c = new OffscreenCanvas(size, Math.round(size * HH / W)), x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(canvas, 0, 0, c.width, c.height);
    const b = await c.convertToBlob({ type: "image/webp", quality: q || .86 });
    const r = await fetch("/save/" + o.name + suffix + ".webp", { method: "POST", body: b }); if (!r.ok) throw new Error("save failed " + r.status);
  }
  return { name: o.name || o.scene, compile: Math.round(compile), ms: Math.round(performance.now() - t0) };
}
async function run(jobs) {
  state.queue.push(...jobs); if (state.busy) return; state.busy = true; state.error = null;
  try { while (state.queue.length && !state.stop) { const j = state.queue.shift(); state.job = j.name || j.scene; state.done.push(await render(j)); } }
  catch (e) { state.error = String(e); }
  state.busy = false; state.stop = false;
}
window.render = render; window.run = run;
