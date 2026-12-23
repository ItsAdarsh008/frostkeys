// WebGL2 renderer: the lake (path-traced plates blended by time of day, with live water, stars, aurora and glow),
// then glass tiles that refract it, then petals and light.
const Stage = (() => {
  const cv = document.getElementById('cv'); let gl, W = 0, H = 0, D = 1, P = {}, T = {}, F = {}, quad, inst, instBuf, ready = false, custom = null, lost = false;
  const VS = `#version 300 es
in vec2 a;out vec2 uv;void main(){uv=a*.5+.5;uv.y=1.-uv.y;gl_Position=vec4(a,0,1);}`;
  const VSF = `#version 300 es
in vec2 a;out vec2 uv;void main(){uv=a*.5+.5;gl_Position=vec4(a,0,1);}`; // framebuffer-to-framebuffer, no flip
  const HEAD = `#version 300 es
precision highp float;precision highp int;in vec2 uv;out vec4 o;
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 h2(vec2 p){float n=h1(p);return vec2(n,h1(p+n+7.1));}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float a=.5,r=0.;for(int i=0;i<4;i++){r+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return r;}
`;
  const AUR = HEAD + `uniform float t,pw;uniform vec2 ext;
float ribbon(vec2 q){q+=vec2(sin(q.y*.35+t*.07)*.9,cos(q.x*.30-t*.05)*.8);float w=fb(q*.42+vec2(t*.018,-t*.011))*2.-1.;float r=sin(q.x*.85+q.y*.38+w*3.6+t*.05);float l=exp(-abs(r)*5.5)*(.35+.9*fb(q*vec2(1.7,.9)+t*.04));return l*smoothstep(.38,.72,fb(q*.21+vec2(-t*.008,t*.006)+4.));}
void main(){vec2 s=vec2((uv.x-.5)*ext.x,uv.y*ext.y);float z=max(s.y,.02);vec3 d=normalize(vec3(s.x,1.,z));vec3 c=vec3(0);float jit=h1(gl_FragCoord.xy+fract(t));
 for(int i=0;i<30;i++){float k=(float(i)+jit)/30.;float hgt=mix(1.,2.55,k);vec2 q=d.xy/d.z*hgt*1.55;float n=ribbon(q);float v=exp(-k*2.3)*smoothstep(0.,.07,k);vec3 col=mix(vec3(.10,1.,.62),vec3(.16,.78,.92),smoothstep(.05,.35,k));col=mix(col,vec3(.62,.30,1.),smoothstep(.3,.72,k));col=mix(col,vec3(1.,.34,.72),smoothstep(.7,1.,k));c+=col*n*v;}
 c*=.135*pw*smoothstep(.03,.30,s.y)*(1.-.35*smoothstep(.55,.9,s.y));o=vec4(c,1);}`;
  const BG = HEAD + `uniform sampler2D A,B,GP,GN,MK,AU;uniform float ab,t,lant,petal,stars,aur,custom,shoot;uniform vec2 tilt,cs,co;uniform vec4 sh;
const float HOR=.57,SY=1.2018,SX=.5547;
vec3 lin(vec3 c){return c*c*(c*.305306+.682171)+c*.012523;}
float star(vec2 s,float g,float den,float r){s*=g;vec2 i=floor(s);float h=h1(i+g);if(h>den)return 0.;vec2 c=.25+.5*h2(i+3.3);float d=length(fract(s)-c)/r;float tw=.55+.45*sin(t*(1.2+h1(i+9.)*3.4)+h*900.);return exp(-d*d*2.2)*tw*(.25+.75*pow(h1(i+5.),3.));}
void main(){vec2 p=co+uv*cs;
 if(custom>.5){vec3 c=lin(texture(A,p+tilt*.012).rgb);o=vec4(c*(1.+petal*.10),1);return;}
 vec3 m=texture(MK,p).rgb;float dep=m.g*m.g;vec2 q=p+tilt*(dep-.12)*.055;m=texture(MK,q).rgb;float wat=m.b;vec2 rp=vec2(0);
 float below=(q.y-HOR)*SY;if(wat>.02&&below>.0015){float yw=2.5/below,xw=(q.x-.5)*SX*yw;vec2 w=vec2(xw*1.1,yw*1.9),gr=vec2(0);float wob=vn(w*.31+vec2(t*.04,-t*.06))*2.6;float y2=yw*yw;gr+=vec2(0.2064,0.5634)*cos(dot(w,vec2(0.5848,1.5963))+t*1.499+0.+wob*1.)*exp(-y2*0.0000925);gr+=vec2(-0.3596,0.5047)*cos(dot(w,vec2(-1.682,2.3606))+t*1.958+1.7+wob*1.45)*exp(-y2*0.0002691);gr+=vec2(0.4884,0.3486)*cos(dot(w,vec2(3.8258,2.7307))+t*2.493+3.4+wob*1.9)*exp(-y2*0.0007069);gr+=vec2(-0.0997,0.551)*cos(dot(w,vec2(-1.4062,7.7736))+t*3.232+5.1+wob*2.35)*exp(-y2*0.0019971);gr+=vec2(-0.456,0.2045)*cos(dot(w,vec2(-11.5824,5.1943))+t*4.098+6.8+wob*2.8)*exp(-y2*0.0051613);gr+=vec2(0.2197,0.3578)*cos(dot(w,vec2(10.6169,17.2956))+t*5.181+8.5+wob*3.25)*exp(-y2*0.0131869);gr+=vec2(-0.1323,0.3131)*cos(dot(w,vec2(-12.7981,30.3009))+t*6.596+10.2+wob*3.7)*exp(-y2*0.0346371);
  float a=exp(-yw/70.)*(.55+.45*smoothstep(0.,.35,below));rp=gr*vec2(.0026,.0050)*a;vec2 q2=q+rp;rp*=smoothstep(.55,.98,texture(MK,q2).b)*smoothstep(.4,.9,wat);}
 vec2 r=q+rp;vec3 c=mix(lin(texture(A,r).rgb),lin(texture(B,r).rgb),ab);float vis=texture(MK,r).r;vis*=vis;
 vec3 g1=lin(texture(GN,r).rgb),g2=lin(texture(GP,r).rgb);float fl=.94+.06*sin(t*7.3+sin(t*3.1)*2.)*vn(vec2(t*2.,q.x*4.));
 if(stars+aur>.001){vec2 s=vec2((r.x-.5)*SX,(HOR-r.y)*SY);float ref=s.y<0.?.85:1.;s.y=abs(s.y);vec3 add=vec3(0);
  if(stars>.001){float hz=smoothstep(.02,.28,s.y);float st=star(s,42.,.30,.075)*1.5+star(s+7.,86.,.34,.11)*.8+star(s+3.,150.,.30,.17)*.42;vec3 sc=mix(vec3(.70,.82,1.),vec3(1.,.88,.74),h1(floor(s*42.)));add+=sc*st*stars*hz*1.25;
   if(shoot>0.){vec2 a=sh.xy,dv=normalize(sh.zw),x=s-a;float al=dot(x,dv),ac=abs(dot(x,vec2(-dv.y,dv.x)));float hd=shoot*.55;float tail=smoothstep(hd-.20,hd,al)*step(al,hd);add+=vec3(.85,.93,1.)*tail*exp(-ac*ac*5.5e5)*sin(shoot*3.1416)*1.5;}}
  add+=texture(AU,vec2(s.x/.72+.5,s.y/.76)).rgb*aur;c+=add*vis*ref;}
 c=1.-(1.-min(c,vec3(.995)))*pow(1.-min(g1,vec3(.985)),vec3(lant*fl))*pow(1.-min(g2,vec3(.985)),vec3(petal));
 o=vec4(c,1);}`;
  const BLUR = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D A;uniform vec2 d;void main(){vec4 c=texture(A,uv)*.2270;c+=(texture(A,uv+d*1.3846)+texture(A,uv-d*1.3846))*.3162;c+=(texture(A,uv+d*3.2308)+texture(A,uv-d*3.2308))*.0703;o=c;}`;
  const COMP = HEAD + `uniform sampler2D A,B;uniform float dof,veil,lanes,t,top,flash,night;uniform vec2 res;uniform vec4 lit;
vec3 enc(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));}
void main(){vec2 u=vec2(uv.x,1.-uv.y);vec3 c=texture(A,u).rgb,b=texture(B,u).rgb;c=mix(c,b,dof);
 if(lanes>.001){float y=uv.y*res.y;float inF=step(top,y);float x=uv.x*4.;int l=int(x);float f=fract(x);vec3 fr=mix(c,b,.26*lanes);fr=mix(fr,fr*mix(vec3(.76,.80,.94),vec3(.74,.83,1.),night)+mix(.016,.010,night),veil);c=mix(c,fr,inF*lanes);
  float px=res.x/4.;float dl=min(f,1.-f)*px;float edge=(l==0&&f<.5)||(l==3&&f>.5)?0.:1.;float fade=smoothstep(top,top+90.,y);c+=edge*inF*lanes*fade*(exp(-dl*dl*1.6)*.20+exp(-dl*.16)*.030)*mix(vec3(1.),vec3(.65,.85,1.),night);
  float li=l==0?lit.x:l==1?lit.y:l==2?lit.z:lit.w;c+=li*inF*lanes*vec3(.75,.88,1.)*.17*smoothstep(res.y*.25,res.y,y)*(.5+.5*smoothstep(0.,.3,min(f,1.-f)));}
 vec2 v=(uv-.5)*vec2(.9,1.);c*=1.-.32*dot(v,v)*(1.-lanes*.4);c+=flash;c=enc(clamp(c,0.,1.));c+=(h1(gl_FragCoord.xy+fract(t)*61.)-.5)/255.;o=vec4(c,1);}`;
  // tiles: r=(x,y,w,h) px, s=(kind,state time,fillY,seed); kind 0 tap,1 hold,2 start; c=(hit,hold,miss,alpha)
  // kind 3 is the line to aim for, laid over the tiles: s=(3,beat,shown,lane of the start tile + how solid it is, or -1), c=flare of each lane; the line lies LUP px below the top of its strip
  const TV = `#version 300 es
in vec2 a;in vec4 r,s,c;uniform vec2 res;out vec2 p;flat out vec4 R,S,C;const float M=26.;void main(){vec2 q=(a*.5+.5)*(r.zw+2.*M)-M;p=q;R=r;S=s;C=c;vec2 z=(r.xy+q)/res*2.-1.;gl_Position=vec4(z.x,-z.y,0,1);}`;
  const TF = `#version 300 es
precision highp float;in vec2 p;flat in vec4 R,S,C;out vec4 o;uniform sampler2D A,B;uniform vec2 res,sheen;uniform float t,night,unit;uniform vec3 ink;
float box(vec2 q,vec2 b,float r){vec2 d=abs(q)-b+r;return length(max(d,0.))+min(max(d.x,d.y),0.)-r;}
vec3 enc(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));}
float h1(vec2 q){q=fract(q*vec2(123.34,456.21));q+=dot(q,q+45.32);return fract(q.x*q.y);}
const float LUP=104.;
vec4 beam(){float X=(R.x+p.x)/res.x,y=p.y-LUP,lx=clamp(X,0.,.9999)*4.;int l=int(lx);float f=fract(lx)-.5,dx=abs(f)*res.x*.25,hi=l==0?C.x:l==1?C.y:l==2?C.z:C.w,be=S.y;
 float side=smoothstep(.5,.34,abs(f)),ends=smoothstep(0.,.055,X)*smoothstep(1.,.945,X),run=.90+.10*sin(X*21.-t*1.1+sin(X*8.+t*.7)*1.6);hi*=side;
 float lvl=(.66+.34*exp(-f*f*11.))*run*(1.+.30*be),k=abs(dx)+abs(y),cut=smoothstep(5.5,9.5,k); // the line opens into a small diamond in the middle of each lane, where the mark on a tile lands
 float core=exp(-y*y*mix(1.05,.40,hi*fract(1.-abs(f)*1.2)))*mix(cut,1.,hi*.35),glow=exp(-abs(y)*.17)*(.30+.12*be)+exp(-y*y*.0052)*(.085+.05*be),gem=smoothstep(1.35,.25,abs(k-9.))*(.46+.24*be);
 vec3 ice=mix(vec3(.93,.96,1.),vec3(.74,.89,1.),night),warm=vec3(1.,.77,.58);vec3 c=mix(ice,vec3(1.),.45)*(core*lvl*1.05+gem*.9)+ice*glow*lvl;
 float fl=exp(-dx*dx*.0016); // a good tap: the line warms, and light rises off it
 c+=hi*(mix(warm,vec3(1.),.4)*core*.45+warm*fl*(exp(-abs(y)*.13)*.34+exp(min(y,0.)*.030)*smoothstep(16.,-10.,y)*.26));
 float shade=(.30*exp(-y*y*.0065)+.22*exp(-y*y*.05))*(1.-.45*night)*(1.-hi*.6),cov=clamp(core*lvl*.85+gem*.5,0.,1.),a=max(shade,cov);vec3 ink2=vec3(.045,.060,.135)*shade*(1.-cov);
 float g=S.w<0.?0.:(int(S.w)==l?fract(S.w):0.);float up=smoothstep(0.,16.,p.y+26.)*smoothstep(R.w+26.,R.w+8.,p.y);return vec4(c+ink2,a)*ends*S.z*(1.-g*smoothstep(.5,.485,abs(f)))*up;}
void main(){if(S.x>2.5){o=beam();return;}vec2 hf=R.zw*.5;float gp=1.6,rad=min(16.,min(hf.x,hf.y));float hit=C.x,hold=C.y,miss=C.z;vec2 q=p-hf;vec2 bx=hf-gp+hit*6.;rad+=hit*6.;float d=box(q,bx,rad),aa=clamp(.5-d,0.,1.);
 float sh=exp(-max(box(q-vec2(0,5),bx,rad),0.)*.13)*.30*(1.-hit),ha=(hit*.60+hold*.46)*exp(-max(d,0.)*.12);vec4 outer=vec4(mix(vec3(.72,.88,1.),vec3(1.,.74,.87),hold)*ha,sh+ha*.15)*C.w;if(aa<=0.){o=outer;return;}
 vec2 e=vec2(.6,0);vec2 n=normalize(vec2(box(q+e.xy,bx,rad)-box(q-e.xy,bx,rad),box(q+e.yx,bx,rad)-box(q-e.yx,bx,rad))+1e-5);
 float ed=clamp(1.+d/20.,0.,1.);float lens=ed*ed*ed;vec2 sp=R.xy+p;vec2 u=(sp-n*lens*30.)/res;vec2 ab=n*lens*2.6/res;u.y=1.-u.y;vec2 abf=vec2(ab.x,-ab.y);
 vec3 bl=vec3(texture(B,u+abf).r,texture(B,u).g,texture(B,u-abf).b);vec3 g=mix(bl,texture(A,u).rgb,.13*(1.-min(1.,lens*5.)));float v=p.y/R.w,lum=dot(g,vec3(.25,.6,.15));
 vec3 smoke=mix(vec3(.225,.185,.315),vec3(.46,.62,.95),night);vec3 body=g*smoke+ink*mix(.80,.60,night)+night*vec3(.016,.036,.070)*(1.1-v*.6);body=mix(body,vec3(lum)*smoke,.10);
 body+=g*.11*(1.-smoothstep(0.,.55,v));float diag=(p.x+(R.y+p.y)*.55)/unit+sheen.x;float sw=exp(-pow((fract(diag*.16+t*.012)-.5)*9.,2.));body+=sw*vec3(.050,.055,.075);
 if(S.x>1.5){float br=.5+.5*sin(t*2.6);body=mix(body,g*.45+vec3(.62,.70,.86)*(.62+.14*br),.72);}
 if(S.x>.5&&S.x<1.5){float cx=abs(p.x-hf.x);float by=R.w-unit*.5,ty=max(unit*.36,22.);float on=step(ty,p.y)*step(p.y,by);float ln=exp(-pow(max(cx-1.1,0.)*.95,2.))*on;body+=ln*vec3(.75,.88,1.)*.42*(1.-hold*.5);
  float cap=length(vec2(cx,p.y-ty));body+=(smoothstep(1.4,0.,abs(cap-6.)-.6))*vec3(.80,.90,1.)*.55;float dt=length(vec2(cx,p.y-by));float pu=.5+.5*sin(t*4.4);body+=(1.-hold)*(smoothstep(1.5,0.,abs(dt-17.-pu*2.)-.9)*.75+smoothstep(1.5,0.,dt-8.5))*vec3(.92,.96,1.);
  float fy=S.z;if(hold>0.){float wv=sin(p.x*.13+t*6.)*1.8+sin(p.x*.31-t*9.)*.8;float in1=smoothstep(-1.2,1.2,p.y-fy-wv);float dp=(p.y-fy)/unit;vec3 lt=mix(vec3(1.,.80,.92),vec3(1.,.42,.68),smoothstep(-.1,1.5,dp));lt=mix(lt,vec3(.52,.40,1.),smoothstep(1.2,3.4,dp)*.80);
   float ca=pow(.5+.5*sin(p.x*.15+sin(p.y*.040+t*2.2)*2.2+t*1.5)*sin(p.y*.036-t*2.1+p.x*.030),3.);vec3 liq=lt*(.92+.08*sin(p.y*.05-t*3.))+g*.10+vec3(1.,.93,.97)*(ca*.42+exp(-max(dp,0.)*4.2)*.50);body=mix(body,liq,in1*hold*.90);body+=exp(-abs(p.y-fy-wv)*.20)*vec3(1.,.97,1.)*hold*.95;}}
 if(S.x<1.5){vec2 m=vec2(max(abs(q.x)-R.z*.28,0.),p.y-R.w+unit*.5);float md=length(m),on=(1.-hold)*(1.-miss)*(1.-min(1.,hit*3.));body+=on*(smoothstep(1.55,.45,md)*.78+exp(-md*.26)*.15)*mix(vec3(1.),vec3(.80,.92,1.),night);}
 vec2 L=normalize(vec2(-.55+sheen.x*.6,-1.+sheen.y*.4));float nl=dot(n,L);float rim=smoothstep(2.3,.2,abs(d+1.1));body+=rim*(pow(clamp(nl,0.,1.),1.6)*1.15+pow(clamp(-nl,0.,1.),2.2)*.50+.13)*mix(vec3(1.,.96,1.),vec3(.72,.88,1.),night)*(1.-hit);body+=lens*lens*(.5+.5*nl)*vec3(.10,.12,.15);
 body=mix(body,vec3(.74,.040,.10)*(.8+.5*lum)+rim*.4,miss);body=mix(body,vec3(.90,.96,1.),clamp(hit*1.5,0.,1.));body+=(h1(gl_FragCoord.xy)-.5)/255.;
 float al=aa*C.w;o=vec4(enc(clamp(body,0.,1.))*al,al)+outer*(1.-aa);}`;
  // particles: r=(x,y,size,rot) s=(kind,alpha,flip,seed) c=rgb,bloom
  const PV = `#version 300 es
in vec2 a;in vec4 r,s,c;uniform vec2 res;out vec2 p;flat out vec4 S,C;void main(){float k=cos(r.w),n=sin(r.w);p=a;vec2 q=a*r.z;if(s.x<.5)q.y*=s.z;q=mat2(k,n,-n,k)*q;S=s;C=c;vec2 z=(r.xy+q)/res*2.-1.;gl_Position=vec4(z.x,-z.y,0,1);}`;
  const PF = `#version 300 es
precision highp float;in vec2 p;flat in vec4 S,C;out vec4 o;void main(){float a=0.;vec3 c=C.rgb;float l=length(p);
 if(S.x<.5){vec2 q=p*1.15;float w=.62*sqrt(max(0.,1.-q.x*q.x))*(1.-.30*q.x);float nt=smoothstep(.0,.22,length(q-vec2(-1.02,0.)));a=smoothstep(w,w-.16,abs(q.y))*nt;c*=.86+.22*q.y+.16*(1.-abs(q.x));}
 else if(S.x<1.5){a=exp(-l*l*4.5);}
 else if(S.x<2.5){float w=.09;a=smoothstep(w,0.,abs(l-.86))*.9+exp(-pow((l-.80)*7.,2.))*.22;}
 else{a=(exp(-l*l*22.)+exp(-abs(p.x)*26.)*exp(-abs(p.y)*4.)*.7+exp(-abs(p.y)*26.)*exp(-abs(p.x)*4.)*.7);}
 a*=S.y;o=vec4(c*a,a*(1.-C.a));}`;
  function prog(vs, fs, attrs = ['a']) {
    const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    attrs.forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, c = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < c; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); } return { p, u };
  }
  function tex(src, w, h) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, src); else gl.texStorage2D(gl.TEXTURE_2D, 1, half ? gl.R11F_G11F_B10F : gl.RGBA8, w, h); return t; }
  let half = false;
  function fbo(w, h) { const t = tex(null, w, h), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; }
  const free = f => { if (f) { gl.deleteTexture(f.t); gl.deleteFramebuffer(f.f); } };
  function init() {
    gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); if (!gl) return false;
    half = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    P = { aur: prog(VSF, AUR), bg: prog(VS, BG), blur: prog(VSF, BLUR), comp: prog(VS, COMP), tile: prog(TV, TF, ['a', 'r', 's', 'c']), part: prog(PV, PF, ['a', 'r', 's', 'c']) };
    quad = gl.createVertexArray(); const b = gl.createBuffer(); gl.bindVertexArray(quad); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    inst = gl.createVertexArray(); gl.bindVertexArray(inst); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, MAXI * 48, gl.DYNAMIC_DRAW);
    for (let i = 1; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, (i - 1) * 16); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null);
    T = {}; F = {}; for (const k in imgs) up(k); W = 0; size(); return true;
  }
  const MAXI = 512, data = new Float32Array(MAXI * 12); let ni = 0; const imgs = {};
  function up(k) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); if (T[k]) gl.deleteTexture(T[k]); T[k] = tex(imgs[k]); }
  function setImage(k, im) { quietTill = performance.now() + 1500; imgs[k] = im; if (gl && !gl.isContextLost()) up(k); ready = !!(imgs.mask && ['k0', 'k1', 'k2', 'k3', 'k4'].some(n => imgs[n])); }
  const CAP = [[3, 2.25], [2, 1.6], [1.5, 1.1], [1, .8], [.75, .5]]; let q = 0, win = null, low = 0, was = 0, settled = false, quietTill = 0;
  function pace() { // frames a second, a window at a time
    const n = performance.now(); if (settled || n < quietTill) { win = null; return; } if (!win || n - win.p > 2500) { win = { t: n, p: n, k: 0 }; return; } win.p = n; win.k++; if (n - win.t < 1300 || win.k < 2) return; const fps = win.k * 1000 / (n - win.t); win = null;
    if (was) { if (fps < was * 1.12) { q--; settled = true; } was = 0; quietTill = n + 900; if (settled) { size(); return; } } if (fps >= 40) { low = 0; return; } if (fps < 10 && q < 3) { q += 2; quietTill = n + 700; size(); return; } if (++low < 2) return; low = 0; if (q < CAP.length - 1) { was = fps; q++; quietTill = n + 700; size(); }
  }
  function size() {
    const w = innerWidth, h = innerHeight, d = Math.min(window.devicePixelRatio || 1, CAP[q][0]); if (!w || !h || !gl) return; if (w === W && h === H && d === D && F.bg) return; W = w; H = h; D = d; cv.width = Math.round(w * d); cv.height = Math.round(h * d);
    const s = Math.min(d, CAP[q][1]); ['bg', 'b1', 'b2', 'b3', 'b4', 'au'].forEach(k => free(F[k])); F.bg = fbo(Math.round(w * s), Math.round(h * s)); F.b1 = fbo(Math.round(w * .5), Math.round(h * .5)); F.b2 = fbo(Math.round(w * .25), Math.round(h * .25)); F.b3 = fbo(F.b2.w, F.b2.h); F.b4 = fbo(F.b2.w, F.b2.h); F.au = fbo(200, 230);
  }
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; }); cv.addEventListener('webglcontextrestored', () => { lost = false; init(); });
  const bind = (u, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u, unit); };
  const target = f => { gl.bindFramebuffer(gl.FRAMEBUFFER, f ? f.f : null); gl.viewport(0, 0, f ? f.w : cv.width, f ? f.h : cv.height); };
  const push = (...v) => { if (ni < MAXI) { data.set(v, ni * 12); ni++; } };
  function flush(pr, add) { if (!ni) return; gl.useProgram(pr.p); gl.bindVertexArray(inst); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, ni * 12); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ni); ni = 0; }
  const SEQ = ['k0', 'k1', 'k2', 'k3', 'k4'], near = i => { for (let d = 0; d < 5; d++) for (const s of [i - d, i + d]) if (T[SEQ[s]]) return T[SEQ[s]]; };
  let auFrame = 0, odd = 0, prevT = 0, avg = 16;
  // s: {t, tod 0..4, lant, petal, tilt:[x,y], dof, veil, lanes, top, lit[4], flash, shoot, sh, tiles(fn), parts(fn), ink, night, unit, line, beat 0..1, hits[4] 0..1}
  const LUP = 104, NONE = [0, 0, 0, 0]; let start = -1; const pushTile = (...v) => { if (v[4] === 2 && v[11] > .01) start = Math.round(v[0] / (W / 4)) + Math.min(.99, v[11]); push(...v); };
  function pushLine(s) { const l = s.line || 0, h = s.hits || NONE; if (!l || !(s.lanes > .002)) return; push(0, l - LUP, W, LUP + 44, 3, s.beat || 0, s.lanes, start < 0 ? -1 : start, h[0], h[1], h[2], h[3]); }
  function draw(s) {
    if (!gl || lost || gl.isContextLost() || !ready || !F.bg) return; pace(); gl.disable(gl.BLEND); gl.bindVertexArray(quad); const cus = custom && T.custom;
    const i0 = clamp(Math.floor(s.tod), 0, 4), ab = s.tod - i0, stars = cus ? 0 : sstep(.75, 1.7, s.tod) * (1 - sstep(2.35, 3.05, s.tod)), aur = cus ? 0 : sstep(1.25, 2, s.tod) * (1 - sstep(2.15, 2.95, s.tod));
    if (aur > .01 && (auFrame++ & 1) === 0) { target(F.au); gl.useProgram(P.aur.p); gl.uniform1f(P.aur.u.t, s.t); gl.uniform1f(P.aur.u.pw, 1 + s.petal * .35); gl.uniform2f(P.aur.u.ext, .72, .76); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    avg += ((s.t - prevT) * 1000 - avg) * .05; prevT = s.t; odd ^= 1; const skip = avg < 11 && odd; if (!skip) { const u = P.bg.u; target(F.bg); gl.useProgram(P.bg.p); const im = cus ? imgs.custom : null, ar = im ? im.width / im.height : 1080 / 2340, sa = W / H, zoom = 1.035; let cx = 1, cy = 1; if (sa < ar) cx = sa / ar; else cy = ar / sa; cx /= zoom; cy /= zoom;
      bind(u.A, 0, cus ? T.custom : near(i0)); if (!cus) { bind(u.B, 1, near(Math.min(4, i0 + 1))); bind(u.GP, 2, T.gp); bind(u.GN, 3, T.gl); bind(u.MK, 4, T.mask); bind(u.AU, 5, F.au.t); } else for (let k = 1; k < 6; k++) bind([0, u.B, u.GP, u.GN, u.MK, u.AU][k], k, T.custom);
      gl.uniform1f(u.ab, sstep(0, 1, ab)); gl.uniform1f(u.t, s.t); gl.uniform1f(u.lant, s.lant); gl.uniform1f(u.petal, s.petal); gl.uniform1f(u.stars, stars); gl.uniform1f(u.aur, aur); gl.uniform1f(u.custom, cus ? 1 : 0); gl.uniform1f(u.shoot, s.shoot || 0); gl.uniform4f(u.sh, ...(s.sh || [0, 0, 1, 0])); gl.uniform2f(u.tilt, s.tilt[0], s.tilt[1]); gl.uniform2f(u.cs, cx, cy); gl.uniform2f(u.co, (1 - cx) / 2, (1 - cy) * (cus ? .5 : .52)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    if (!skip) { gl.useProgram(P.blur.p); const bl = (from, to, x, y) => { target(to); bind(P.blur.u.A, 0, from.t); gl.uniform2f(P.blur.u.d, x / from.w, y / from.h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    bl(F.bg, F.b1, 1, 1); bl(F.b1, F.b2, 1, -1); bl(F.b2, F.b3, 1, 0); bl(F.b3, F.b4, 0, 1); bl(F.b4, F.b3, 2, 0); bl(F.b3, F.b4, 0, 2); }
    target(null); { const u = P.comp.u; gl.useProgram(P.comp.p); bind(u.A, 0, F.bg.t); bind(u.B, 1, F.b4.t); gl.uniform1f(u.dof, s.dof || 0); gl.uniform1f(u.veil, s.veil); gl.uniform1f(u.lanes, s.lanes); gl.uniform1f(u.t, s.t); gl.uniform1f(u.top, s.top || 0); gl.uniform1f(u.flash, s.flash || 0); gl.uniform1f(u.night, s.night); gl.uniform2f(u.res, W, H); gl.uniform4f(u.lit, ...s.lit); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); if (s.top) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, cv.width, Math.round((H - s.top) * D)); }
    start = -1; s.tiles(pushTile); pushLine(s); if (ni) { const u = P.tile.u; gl.useProgram(P.tile.p); bind(u.A, 0, F.bg.t); bind(u.B, 1, F.b4.t); gl.uniform2f(u.res, W, H); gl.uniform2f(u.sheen, s.tilt[0], s.tilt[1]); gl.uniform1f(u.t, s.t); gl.uniform1f(u.night, s.night); gl.uniform1f(u.unit, s.unit || 150); gl.uniform3f(u.ink, ...s.ink); flush(P.tile); }
    s.parts(push); if (ni) { gl.useProgram(P.part.p); gl.uniform2f(P.part.u.res, W, H); flush(P.part); } gl.disable(gl.SCISSOR_TEST);
  }
  return { init, setImage, size, draw, get w() { return W; }, get h() { return H; }, get ok() { return ready && !!gl; }, get q() { return q; }, get dev() { return { gl, P, T, F, BG, VS, VSF, prog, quad, imgs }; }, set q(v) { q = clamp(v, 0, CAP.length - 1); settled = true; size(); }, custom(on) { custom = on; }, drop(k) { delete imgs[k]; if (T[k]) { gl.deleteTexture(T[k]); delete T[k]; } } };
})();
