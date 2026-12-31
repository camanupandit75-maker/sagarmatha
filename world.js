// World: terrain from real elevation data, sky, light, weather, props
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const MOBILE = matchMedia('(pointer:coarse)').matches || innerWidth < 800;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mulberry = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

export const W = { route: null, R: null, U: null, scene: new THREE.Scene(), props: {} };

// ---------- shared uniforms (every lit material reads these)
const U = W.U = {
  tNear: { value: null }, tFar: { value: null }, tNrm: { value: null }, tNrmF: { value: null }, tShade: { value: null },
  tRock: { value: null }, tSnow: { value: null }, uTime: { value: 0 }, uCam: { value: new THREE.Vector3() },
  uFogC: { value: new THREE.Color() }, uFogD: { value: .0006 }, uSunD: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() },
  uZen: { value: new THREE.Color() }, uNight: { value: 0 }, uWind: { value: new THREE.Vector3(1, 0, .3) }, uDrift: { value: .3 }, uStorm: { value: 0 }, uGnd: { value: new THREE.Color() }, uBlob: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -999, 0, 1)) }
};

let near, far, NW, NN, FW, FN;
const bil = (A, N, w, x, z) => {
  const u = clamp((x / w + .5) * N - .5, 0, N - 1.001), v = clamp((z / w + .5) * N - .5, 0, N - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * N + i;
  return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + N] * (1 - a) + A[k + N + 1] * a) * b;
};
export function H(x, z) {
  const e = Math.max(Math.abs(x), Math.abs(z)), k = smooth(NW * .5 - 60, NW * .5 - 4, e);
  return k <= 0 ? bil(near, NN, NW, x, z) : k >= 1 ? bil(far, FN, FW, x, z) : lerp(bil(near, NN, NW, x, z), bil(far, FN, FW, x, z), k);
}
export function normalAt(x, z, o = new THREE.Vector3(), e = .8) { return o.set(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize(); }

const GL_H = `
uniform highp sampler2D tNear,tFar; const float NW=__NW,FW=__FW;
float hb(highp sampler2D t,float n,float w,vec2 p){vec2 q=clamp((p/w+.5)*n-.5,vec2(0.),vec2(n-1.001));ivec2 i=ivec2(floor(q));vec2 f=q-vec2(i);
 return mix(mix(texelFetch(t,i,0).r,texelFetch(t,i+ivec2(1,0),0).r,f.x),mix(texelFetch(t,i+ivec2(0,1),0).r,texelFetch(t,i+ivec2(1,1),0).r,f.x),f.y);}
float HT(vec2 p){float e=max(abs(p.x),abs(p.y)),k=smoothstep(NW*.5-60.,NW*.5-4.,e);
 if(k<=0.)return hb(tNear,__NN,NW,p);if(k>=1.)return hb(tFar,__FN,FW,p);return mix(hb(tNear,__NN,NW,p),hb(tFar,__FN,FW,p),k);}
`;
let glH;
const GL_FOG = `
uniform vec3 uFogC,uSunD,uSunC,uCam;uniform float uFogD,uTime,uNight,uStorm;
vec3 air(vec3 c,vec3 p){vec3 d=p-uCam;float l=length(d);vec3 v=d/max(l,.001);
 float f=1.-exp(-l*uFogD*(1.+.6*exp(-max(p.y,0.)*.006)));float s=pow(max(dot(v,uSunD),0.),6.);
 return mix(c,uFogC+uSunC*(s*.13+.10*pow(max(dot(v,uSunD),0.),24.))*(1.-uStorm),clamp(f,0.,1.));}
`;
// ---------- material patch: terrain shadowing + aerial perspective + optional rock / ice / fur skin
export function patch(m, kind) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U); if (m.userData.u) Object.assign(s.uniforms, m.userData.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vWP;${kind === 'fur' ? 'attribute float fur;uniform float uShell;varying vec3 vBase;varying float vFur;' : ''}${kind === 'cloth' ? 'uniform float uTime;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      ${kind === 'fur' ? 'vBase=position;vFur=fur;transformed+=objectNormal*uShell*fur*.115;transformed.y-=uShell*uShell*fur*.07;' : ''}
      ${kind === 'cloth' ? 'float cw=color.a;transformed.y+=sin(position.x*2.3+position.z*1.9+uTime*7.)*.10*cw;transformed.x+=cos(position.z*3.+uTime*6.)*.08*cw;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wq=vec4(transformed,1.);
      #ifdef USE_INSTANCING
       wq=instanceMatrix*wq;
      #endif
      vWP=(modelMatrix*wq).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP;uniform highp sampler2D tShade;uniform sampler2D tRock,tSnow;${kind === 'terrain' ? 'uniform vec4 uBlob[4];' : ''}
      ${kind === 'fur' ? 'uniform float uShell;varying vec3 vBase;varying float vFur;' : ''}
      ${GL_FOG}
      float sunAt(vec3 p){vec2 u=p.xz/${NW.toFixed(1)}+.5;if(u.x<.004||u.y<.004||u.x>.996||u.y>.996)return 1.;return smoothstep(-5.,-1.2,p.y-texture2D(tShade,u).r);}`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );directLight.color*=sunAt(vWP);'))
      .replace('#include <aomap_fragment>', kind === 'terrain' ? `float sky=nt.w;for(int i=0;i<4;i++){vec3 q=vWP-uBlob[i].xyz;q.y*=.6;sky*=1.-.62*exp(-dot(q,q)/(uBlob[i].w*uBlob[i].w));}
        reflectedLight.indirectDiffuse*=sky;reflectedLight.indirectSpecular*=sky;reflectedLight.directDiffuse*=mix(1.,sky,.25);` : kind === 'ice' ? `float rim=pow(1.-clamp(dot(normal,geometryViewDir),0.,1.),2.);float thin=.35+.65*rim;
        reflectedLight.indirectDiffuse+=vec3(.05,.20,.30)*thin*(uFogC*.7+uSunC*.05*sunAt(vWP))*(1.-cap);` : '')
      .replace('#include <fog_fragment>', '')
      .replace('#include <opaque_fragment>', 'outgoingLight=air(outgoingLight,vWP);\n#include <opaque_fragment>');
    if (kind === 'rock' || kind === 'ice') s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `
      vec3 wn=inverseTransformDirection(normal,viewMatrix);vec3 bw=pow(abs(wn),vec3(3.));bw/=bw.x+bw.y+bw.z;
      vec3 ta=texture2D(${kind === 'rock' ? 'tRock' : 'tSnow'},${kind === 'rock' ? 'vWP.zy*.23' : 'vWP.zy*vec2(.05,.16)'}).rgb,tb=texture2D(${kind === 'rock' ? 'tRock' : 'tSnow'},vWP.xz*.23).rgb,tc=texture2D(${kind === 'rock' ? 'tRock' : 'tSnow'},${kind === 'rock' ? 'vWP.xy*.23' : 'vWP.xy*vec2(.05,.16)'}).rgb;
      vec3 dn=vec3(0.,ta.g-.5,ta.r-.5)*bw.x+vec3(tb.r-.5,0.,tb.g-.5)*bw.y+vec3(tc.r-.5,tc.g-.5,0.)*bw.z;
      float lum=ta.b*bw.x+tb.b*bw.y+tc.b*bw.z;
      wn=normalize(wn+dn*${kind === 'rock' ? '1.5' : '.8'});
      float cap=smoothstep(.55,.8,wn.y+(lum-.5)*.5);
      diffuseColor.rgb*=${kind === 'rock' ? '.35+lum*1.3' : '.75+lum*.5'};diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.84,.88,.94),cap);
      roughnessFactor=mix(roughnessFactor,.8,cap);normal=normalize((viewMatrix*vec4(wn,0.)).xyz);`);
    if (kind === 'fur') s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if(uShell>0.){if(vFur<.05)discard;vec3 q=vBase*vec3(74.,46.,74.);vec3 c=floor(q),f=fract(q)-.5;float r=fract(sin(dot(c,vec3(12.9,78.2,37.7)))*43758.5);
       float cl=.5+.5*sin(vBase.x*31.+sin(vBase.y*17.)*2.)*sin(vBase.z*29.+vBase.y*23.);
       if(r*.7+cl*.3<uShell*.92||length(f.xz)+abs(f.y)*.3>(1.-uShell)*.55+.12)discard;}
      diffuseColor.rgb*=mix(.38,1.08,uShell);`);
    if (kind === 'terrain') terrainShader(s);
  };
  m.customProgramCacheKey = () => 'p' + kind + (m.userData.key || '');
  return m;
}
const GRID = 96, CELL = .75, LEVELS = 8;
function terrainShader(s) {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uCam;flat varying float vCell;' + glH)
    .replace('flat varying float vCell;', 'flat out float vCell;')
    .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
    .replace('#include <begin_vertex>', `vec2 g=position.xz;float cell=modelMatrix[0][0];vCell=cell;
      float ma=smoothstep(.8,.97,max(abs(g.x),abs(g.y))/${(GRID / 2).toFixed(1)});g-=mod(g,2.)*ma;
      vec3 transformed=vec3(g.x,0.,g.y);vec2 wxz=(modelMatrix*vec4(transformed,1.)).xz;transformed.y=HT(wxz);`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
    flat in float vCell;uniform sampler2D tNrm,tNrmF;uniform vec3 uWind;uniform float uDrift;float gIce,gRock;`)
    .replace('#include <clipping_planes_fragment>', `if(vCell>${(CELL * 1.5).toFixed(3)}){float fc=vCell*.5;vec2 ce=floor(uCam.xz/(2.*fc)+.5)*2.*fc;vec2 q=abs(vWP.xz-ce);if(max(q.x,q.y)<${(GRID / 2).toFixed(1)}*fc-.001)discard;}`)
    .replace('#include <color_fragment>', '')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=.8;')
    .replace('#include <normal_fragment_begin>', 'float faceDirection=1.;vec3 normal,nonPerturbedNormal;')
    .replace('#include <normal_fragment_maps>', `
    vec2 p=vWP.xz;float dist=length(vWP-uCam);float e=max(abs(p.x),abs(p.y)),kf=smoothstep(${(NW * .5 - 60).toFixed(1)},${(NW * .5 - 4).toFixed(1)},e);
    vec4 nt=texture2D(tNrm,p/${NW.toFixed(1)}+.5),nf=texture2D(tNrmF,p/${FW.toFixed(1)}+.5);nt=mix(nt,vec4(nf.xy,0.,.94),kf);
    vec2 nxz=nt.xy*2.-1.;vec3 wn=normalize(vec3(nxz.x,sqrt(max(.02,1.-dot(nxz,nxz))),nxz.y));gIce=nt.z;
    float alt=vWP.y*8.+5000.;
    vec3 bw=pow(abs(wn),vec3(4.));bw/=bw.x+bw.y+bw.z;
    #define TRI(t,s) (texture2D(t,vWP.zy*s).rgb*bw.x+texture2D(t,p*s).rgb*bw.y+texture2D(t,vWP.xy*s).rgb*bw.z)
    vec3 r1=TRI(tRock,.19),r2=TRI(tRock,.031),r3=texture2D(tRock,p*.0063).rgb;
    vec3 s1=texture2D(tSnow,p*.21).rgb,s2=texture2D(tSnow,p*.037+.3).rgb;
    float nearF=exp(-dist*.02);
    float bare=smoothstep(.80,.60,wn.y+(r2.b-.5)*.55+(r3.b-.5)*.45+(r1.b-.5)*.25*nearF)*(1.-gIce*.9);
    bare*=.55+.45*smoothstep(4900.,5500.,alt);bare=max(bare,smoothstep(5450.,5290.,alt+(r2.b-.5)*160.)*.9*(1.-gIce));gRock=bare;
    float ly=vWP.y+p.x*.10-p.y*.05+(r2.b-.5)*5.;float strat=clamp(.5+(texture2D(tRock,vec2((p.x+p.y)*.0011,ly*.0125)).b-.5)*1.5+(texture2D(tRock,vec2((p.x-p.y)*.0023+.4,ly*.041)).b-.5)*.9,0.,1.);
    vec3 rock=mix(vec3(.105,.092,.084),vec3(.235,.205,.18),r1.b*.55+r2.b*.45)*(.62+.6*strat*r3.b*1.4);
    float yb=smoothstep(7560.,7640.,alt+p.x*.3-90.+(r2.b-.5)*90.)*smoothstep(7900.,7820.,alt+p.x*.3-90.);rock=mix(rock,rock*vec3(1.9,1.45,.92),yb*.75);
    vec3 snow=mix(vec3(.76,.82,.90),vec3(.94,.95,.965),s2.b*.6+s1.b*.4);
    float steepIce=gIce*smoothstep(.93,.55,wn.y);snow=mix(snow,vec3(.27,.52,.66)*(.7+.6*s1.b),steepIce*.85);
    float blow=smoothstep(.55,.95,texture2D(tSnow,p*.045+uWind.xz*uTime*.10).b+texture2D(tSnow,p*.11+uWind.xz*uTime*.23).b*.35-.12)*uDrift;
    diffuseColor.rgb=mix(snow,rock,bare);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.88,.91,.95),blow*.8*exp(-dist*.012));
    vec3 dr=vec3(r1.r-.5+(r2.r-.5)*1.3,0.,r1.g-.5+(r2.g-.5)*1.3)*1.7;vec3 dsn=vec3((s1.r-.5)*nearF+(s2.r-.5)*.9,0.,(s1.g-.5)*nearF+(s2.g-.5)*.9)*.75;
    wn=normalize(wn+mix(dsn,dr,bare));
    roughnessFactor=mix(mix(.72,.22,steepIce),.93,bare);
    float gl=step(.986,fract(sin(dot(floor(vWP.xz*46.),vec2(12.98,78.23)))*43758.5))*exp(-dist*.16)*(1.-bare);
    diffuseColor.rgb+=gl*.9*pow(max(0.,fract(dot(normalize(vWP-uCam),vec3(17.,31.,23.)))),6.);
    normal=normalize((viewMatrix*vec4(wn,0.)).xyz);nonPerturbedNormal=normal;`);
}

// ---------- loading
async function img(url) { const r = await fetch(url); const b = await r.blob(); return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
function pixels(im) { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height).data; }
function nrmTex(A, n, w, ice) {
  const d = new Uint8Array(n * n * 4), s = n / w / 2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, l = A[j * n + Math.max(0, i - 1)], r = A[j * n + Math.min(n - 1, i + 1)], u = A[Math.max(0, j - 1) * n + i], b = A[Math.min(n - 1, j + 1) * n + i];
    const nx = (l - r) * s, nz = (u - b) * s, q = 1 / Math.sqrt(1 + nx * nx + nz * nz);
    d[k * 4] = (nx * q * .5 + .5) * 255; d[k * 4 + 1] = (nz * q * .5 + .5) * 255; d[k * 4 + 2] = ice ? ice[k * 4 + 2] : 0; d[k * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
let envScene, pmrem, envRT, envKey = [-1e3, 0], envT = 0;
// HDR environment light: the game's own sky, sun glow and snow bounce, re-captured as the day moves on
export function light(renderer, idx, dt) { envT -= dt; const st = U.uStorm.value, d = Math.abs(idx - envKey[0]); if (d < 60 && (envT > 0 || d < (MOBILE ? 12 : 5) && Math.abs(st - envKey[1]) < .1)) return; pmrem ||= new THREE.PMREMGenerator(renderer); const o = envRT; envRT = pmrem.fromScene(envScene, .02); W.scene.environment = envRT.texture; o?.dispose(); envKey = [idx, st]; envT = 1.2; }
function skyVisibility() {
  const n = 512, c = NW / n, h = new Float32Array(n * n), o = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = near[(j * 2) * NN + i * 2];
  const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], R = [1, 2, 4, 8, 16, 30];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const y = h[j * n + i]; let v = 0; for (const [a, b] of D) { let m = 0; const l = a && b ? 1.414 : 1; for (const r of R) { const x = i + a * r, z = j + b * r; if (x < 0 || z < 0 || x >= n || z >= n) break; const t = (h[z * n + x] - y) / (r * l * c); if (t > m) m = t; } v += 1 - m / Math.sqrt(1 + m * m); } o[j * n + i] = v / 8; }
  const t = U.tNrm.value, px = t.image.data; for (let j = 0; j < NN; j++) for (let i = 0; i < NN; i++) { const x = Math.min(i / 2, n - 1.01), z = Math.min(j / 2, n - 1.01), a = x | 0, b = z | 0, f = x - a, g = z - b, k = b * n + a; px[(j * NN + i) * 4 + 3] = 255 * clamp(.22 + .84 * ((o[k] * (1 - f) + o[k + 1] * f) * (1 - g) + (o[k + n] * (1 - f) + o[k + n + 1] * f) * g)); }
  for (const s of W.solids) { const r = s.r * 1.9 + .8, q = Math.ceil(r / NW * NN), ci = (s.x / NW + .5) * NN - .5, cj = (s.z / NW + .5) * NN - .5; for (let j = Math.floor(cj - q); j <= cj + q; j++) for (let i = Math.floor(ci - q); i <= ci + q; i++) { if (i < 0 || j < 0 || i >= NN || j >= NN) continue; const e = Math.hypot(i - ci, j - cj) / NN * NW; px[(j * NN + i) * 4 + 3] *= 1 - .5 * Math.exp(-((e / (s.r * 1.25)) ** 2)); } }
  t.needsUpdate = true;
}
export async function load(progress) {
  let done = 0; const tick = p => p.then(v => (progress(++done / 9), v)); const G = new GLTFLoader(), A = 'assets/';
  const model = async n => { const s = atob((await (await fetch(A + n + '.json')).json()).glb), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return G.parseAsync(b.buffer, ''); };
  const [R, n, f, rk, sn, cl, ye, pr, cl2] = await Promise.all([tick(fetch(A + 'route.json').then(r => r.json())), tick(img(A + 'near.png')), tick(img(A + 'far.png')), tick(img(A + 'rock.jpg')), tick(img(A + 'snow.jpg')),
    tick(model('climber')), tick(model('yeti')), tick(model('props')), tick(model('climber'))]);
  W.R = R; W.route = R.route; NW = R.W; NN = R.N; FW = R.FW; FN = R.FN;
  const dec = d => { const o = new Float32Array(d.length / 4); for (let i = 0; i < o.length; i++) o[i] = R.lo + (d[i * 4] * 256 + d[i * 4 + 1]) / 65535 * (R.hi - R.lo); return o; };
  const nd = pixels(n); near = dec(nd); far = dec(pixels(f));
  const ft = (a, n) => { const t = new THREE.DataTexture(a, n, n, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; };
  U.tNear.value = ft(near, NN); U.tFar.value = ft(far, FN); U.tNrm.value = nrmTex(near, NN, NW, nd); U.tNrmF.value = nrmTex(far, FN, FW);
  for (const [k, im] of [['tRock', rk], ['tSnow', sn]]) { const t = new THREE.Texture(im); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = MOBILE ? 2 : 8; t.flipY = false; t.needsUpdate = true; U[k].value = t; }
  glH = GL_H.replaceAll('__NW', NW.toFixed(1)).replaceAll('__FW', FW.toFixed(1)).replaceAll('__NN', NN.toFixed(1)).replaceAll('__FN', FN.toFixed(1));
  shade.init(); W.climber = cl.scene; W.arjun = cl2.scene; W.yeti = ye.scene; pr.scene.traverse(o => { if (o.isMesh) W.props[o.name] = o; });
  build();
}

// ---------- mountain shadows: sweep the height field away from the sun, store the height at which light returns
const SN = 512;
const shade = { a: null, h: null, tex: null, init() {
    this.a = new Float32Array(SN * SN); this.o = new Uint16Array(SN * SN); this.h = new Float32Array(SN * SN);
    for (let j = 0; j < SN; j++) for (let i = 0; i < SN; i++) this.h[j * SN + i] = H(((i + .5) / SN - .5) * NW, ((j + .5) / SN - .5) * NW);
    this.tex = new THREE.DataTexture(this.o, SN, SN, THREE.RedFormat, THREE.HalfFloatType); this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter; U.tShade.value = this.tex;
  }, run(d) {
    const { a, h, o } = this, ax = Math.abs(d.x) >= Math.abs(d.z), m = ax ? d.x : d.z, s = ax ? d.z / Math.abs(m) : d.x / Math.abs(m), st = m > 0 ? 1 : -1, hl = Math.hypot(d.x, d.z) || 1e-4;
    const drop = Math.max(d.y, .01) / hl * (NW / SN) * Math.hypot(1, s);
    for (let q = 0; q < SN; q++) { const r = st > 0 ? SN - 1 - q : q, pr = r + st;
      for (let c = 0; c < SN; c++) { const k = ax ? c * SN + r : r * SN + c; if (q === 0) { a[k] = -500; continue; }
        const f = c + s, i = Math.floor(f), t = f - i; if (i < 0 || i >= SN - 1) { a[k] = -500; continue; }
        const k0 = ax ? i * SN + pr : pr * SN + i, k1 = k0 + (ax ? SN : 1);
        a[k] = Math.max(a[k0], h[k0]) * (1 - t) + Math.max(a[k1], h[k1]) * t - drop; } }
    for (let i = 0; i < a.length; i++) o[i] = THREE.DataUtils.toHalfFloat(a[i]); this.tex.needsUpdate = true; }, last: new THREE.Vector3()
};
export function sunlit(x, y, z) { const i = clamp(((x / NW + .5) * SN) | 0, 0, SN - 1), j = clamp(((z / NW + .5) * SN) | 0, 0, SN - 1); return y > shade.a[j * SN + i]; }

// ---------- scene
const levels = []; let sky, clouds, snow; export const sun = new THREE.DirectionalLight(0xffffff, 3), hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1), lamp = new THREE.SpotLight(0xfff0d8, 0, 60, .52, .6, 1.1);
export const at = (i, lat = 0) => { const r = W.route, k = clamp(Math.round(i), 1, r.length - 2), a = r[k - 1], b = r[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l; return { x: r[k][0] - tz * lat, z: r[k][1] + tx * lat, tx, tz, y: r[k][2], hw: r[k][3] }; };
function build() {
  const S = W.scene, rnd = mulberry(11);
  // clip-map rings
  const gm = hole => { const n = GRID, h = n / 2, p = [], ix = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) p.push(i - h, 0, j - h);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i - h, z = j - h; if (hole && x >= -22 && x < 22 && z >= -22 && z < 22) continue; const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; if ((i + j) & 1) ix.push(a, c, b, b, c, d); else ix.push(a, c, d, a, d, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); return g; };
  const mt = patch(new THREE.MeshStandardMaterial(), 'terrain'), g0 = gm(false), g1 = gm(true);
  for (let l = 0; l < LEVELS; l++) { const m = new THREE.Mesh(l ? g1 : g0, mt), c = CELL * 2 ** l; m.scale.set(c, 1, c); m.frustumCulled = false; m.receiveShadow = l < 2; m.userData.c = c; levels.push(m); S.add(m); }
  // sky
  sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: U,
    vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position*3000.,1.);gl_Position=p.xyww;}',
    fragmentShader: `varying vec3 d;uniform vec3 uZen,uFogC,uSunD,uSunC,uGnd;uniform float uNight,uStorm,uTime;uniform sampler2D tSnow;
    float h3(vec3 p){return fract(sin(dot(p,vec3(12.98,78.23,37.71)))*43758.5453);}
    float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=h3(vec3(i,1.)),b=h3(vec3(i+vec2(1.,0.),1.)),c=h3(vec3(i+vec2(0.,1.),1.)),e=h3(vec3(i+1.,1.));return mix(mix(a,b,f.x),mix(c,e,f.x),f.y);}
    float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}
    void main(){vec3 v=normalize(d);float y=max(v.y,0.);vec3 c=mix(uFogC,uZen,1.-pow(1.-y,3.2));c=mix(uFogC,c,smoothstep(-.02,.16,v.y));
     float s=max(dot(v,uSunD),0.);
     #ifdef ENV
     c+=uSunC*(pow(s,6.)*.10+pow(s,60.)*.22)*(1.-uStorm);c=mix(c,uFogC*1.05+uSunC*.06,.16*(1.-uNight));c=mix(c,uGnd,smoothstep(.03,-.12,v.y));gl_FragColor=vec4(c,1.);
     #else
     c+=uSunC*(pow(s,6.)*.10+pow(s,60.)*.22+pow(s,900.)*.8+smoothstep(.99955,.9998,s)*mix(9.,1.6,uNight))*(1.-uStorm);
     if(v.y>.02){vec2 q=v.xz/(v.y+.22);vec2 w=vec2(fb(q*.8+uTime*.004),fb(q*.8+5.2));float ci=smoothstep(.46,.86,fb(q*vec2(.9,2.1)+w*1.5+vec2(uTime*.006,0.)));float cu=smoothstep(.56,.80,fb(q*1.25+w*.7+11.+uTime*.005));float cu2=smoothstep(.56,.80,fb((q+uSunD.xz*.16)*1.25+w*.7+11.+uTime*.005));
      vec3 lit=uFogC*1.02+uSunC*(.075+.16*pow(s,8.));vec3 cc=mix(lit,uFogC*.72,clamp(cu2*.75,0.,1.));float day=(1.-uNight*.85);c=mix(c,lit,ci*.42*smoothstep(.04,.35,v.y)*day);c=mix(c,cc,cu*.80*smoothstep(.03,.16,v.y)*smoothstep(1.05,.45,v.y)*day);}
     vec3 g=floor(v*190.);float r=h3(g);float st=step(.9965,r)*smoothstep(.55,.1,length(fract(v*190.)-.5));c+=st*uNight*(1.-uStorm)*(.3+1.5*h3(g+3.))*smoothstep(.0,.25,v.y);
     float mw=smoothstep(.35,0.,abs(dot(v,normalize(vec3(.5,.45,-.74)))));c+=vec3(.035,.038,.055)*mw*uNight*(1.-uStorm)*(.4+texture2D(tSnow,v.xz*.8).b);
     gl_FragColor=vec4(c,1.);
     #endif
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
    }` })); sky.frustumCulled = false; sky.renderOrder = -5; S.add(sky);
  const em = sky.material.clone(); em.uniforms = U; em.defines = { ENV: 1 }; envScene = new THREE.Scene(); const ed = new THREE.Mesh(sky.geometry, em); ed.frustumCulled = false; envScene.add(ed);
  // sea of cloud in the valleys, seen from high camps
  clouds = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, uA: { value: 0 } },
    vertexShader: 'varying vec3 vWP;void main(){vWP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWP,1.);}',
    fragmentShader: GL_FOG + glH + `varying vec3 vWP;uniform sampler2D tSnow;uniform float uA;void main(){vec2 p=vWP.xz;float n=texture2D(tSnow,p*.0021+uTime*.0009).b*.6+texture2D(tSnow,p*.0007-uTime*.0004).b*.7+texture2D(tSnow,p*.009).b*.15;
      float n2=texture2D(tSnow,(p+uSunD.xz*22.)*.0021+uTime*.0009).b*.6+texture2D(tSnow,(p+uSunD.xz*22.)*.0007-uTime*.0004).b*.7;
      float a=smoothstep(.0,26.,vWP.y-HT(p)+n*14.-8.)*smoothstep(.42,.72,n)*uA;float li=clamp(.62+(n-n2)*2.2,.15,1.4);
      vec3 c=uFogC*.75+uSunC*.16*li*(.4+max(uSunD.y,0.)*1.6);gl_FragColor=vec4(air(c,vWP),a*.96);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` })); clouds.position.y = 96; clouds.renderOrder = 2; S.add(clouds);
  // light
  sun.castShadow = true; sun.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048); Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 90 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
  S.add(sun, sun.target, hemi, lamp, lamp.target);
  scatter(rnd); snowfall(); ropes(); camps(rnd); skyVisibility(); W.slide = slideFx();
}
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
function inst(geo, mat, list, shadow = true) { const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((o, i) => { E.set(o.rx || 0, o.ry || 0, o.rz || 0); Q.setFromEuler(E); if (o.n) Q.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), o.n)); M4.compose(P3.set(o.x, o.y, o.z), Q, S3.set(o.sx || o.s, o.sy || o.s, o.sz || o.s)); m.setMatrixAt(i, M4); if (o.c) m.setColorAt(i, o.c); }); m.castShadow = shadow; m.receiveShadow = true; m.frustumCulled = false; W.scene.add(m); return m; }
W.solids = []; W.shelters = [];
let rockM, iceM;
function scatter(rnd) {
  rockM = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 }), 'rock'); iceM = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .16 }), 'ice');
  const R = W.R, n = W.route.length, c1 = R.marks['Camp 1'], c4 = R.marks['Camp 4'], rocks = [[], [], []], ice = [[], [], []], K = MOBILE ? .6 : 1;
  const ok = (x, z) => { let d = 1e9, h = 5; for (let i = 0; i < n; i += 3) { const q = W.route[i], e = Math.hypot(q[0] - x, q[1] - z); if (e < d) { d = e; h = q[3]; } } return d - h; };
  const put = (L, i, lat, s, sink, v) => { const p = at(i, lat); if (ok(p.x, p.z) < s * .9 - 1.2) return; const o = { x: p.x, z: p.z, y: H(p.x, p.z) - s * sink, s, sy: s * (.8 + rnd() * .5), ry: rnd() * 6.3, rx: (rnd() - .5) * .5, rz: (rnd() - .5) * .5 }; L[v].push(o); if (Math.abs(lat) < 22) W.solids.push({ x: p.x, z: p.z, r: s * .95 }); };
  for (let k = 0; k < 230 * K; k++) { const i = R.ice[0] - 8 + rnd() * (R.ice[1] - R.ice[0] + 8), side = rnd() < .5 ? -1 : 1, d = 6.5 + rnd() ** 1.7 * 44, s = (.8 + rnd() ** 2 * 2.6) * (.7 + d / 40); put(ice, i, side * d, s, .12, (rnd() * 3) | 0); }
  for (let k = 0; k < 110 * K; k++) put(rocks, rnd() * 46, (rnd() < .5 ? -1 : 1) * (6 + rnd() * 50), .25 + rnd() ** 3 * 1.8, .2, (rnd() * 3) | 0);
  for (let k = 0; k < 150 * K; k++) put(rocks, c1 + 20 + rnd() * (c4 - c1), (rnd() < .5 ? -1 : 1) * (9 + rnd() ** 1.5 * 50), .3 + rnd() ** 3 * 2.4, .25, (rnd() * 3) | 0);
  for (let k = 0; k < 150 * K; k++) put(rocks, c4 - 14 + rnd() * (n - c4 + 10), (rnd() < .5 ? -1 : 1) * (3 + rnd() ** 1.4 * 24), .2 + rnd() ** 2 * 1.0, .3, (rnd() * 3) | 0);
  // boulders big enough to hide behind when the slope lets go
  W.shelterIdx.forEach(([i, side, lat]) => { const p = at(i, lat || side * (at(i).hw * .62)); const s = 1.75; const o = { x: p.x, z: p.z, y: H(p.x, p.z) + .35, s, sy: s * 1.15, ry: i, rx: 0, rz: .1 }; rocks[i % 2 ? 0 : 1].push(o); const sh = { x: p.x, z: p.z, r: 1.75, i }; W.shelters.push(sh); W.solids.push(sh); });
  rocks.forEach((L, v) => inst(W.props['rock' + v].geometry, rockM, L)); ice.forEach((L, v) => inst(W.props['serac' + v].geometry, iceM, L));
}
W.shelterIdx = [[158, 1], [452, -1], [566, 1], [785, -1], [858, 1], [968, 1], [1100, 1, 3.1]];
// ---------- blowing snow around the camera
function snowfall() {
  const n = MOBILE ? 1800 : 4200, a = new Float32Array(n * 3); for (let i = 0; i < a.length; i++) a[i] = Math.random();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  snow = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, uOff: { value: new THREE.Vector3() }, uAmt: { value: .3 }, uPx: { value: 900 } },
    vertexShader: `uniform vec3 uCam,uOff;uniform float uTime,uAmt,uPx;varying float a;void main(){vec3 B=vec3(34.,20.,34.);vec3 p=mod(position*B+uOff*(.7+.6*fract(position.x*91.))+vec3(sin(uTime*1.7+position.z*40.),0.,cos(uTime*1.3+position.x*40.))*.35-uCam,B)-B*.5;
      float l=length(p);a=step(fract(position.y*57.),uAmt)*smoothstep(17.,9.,l)*smoothstep(.5,1.6,l);vec4 v=viewMatrix*vec4(p+uCam,1.);gl_Position=projectionMatrix*v;gl_PointSize=clamp(uPx*(.018+.022*fract(position.z*33.))/max(-v.z,.2),1.,uPx*.02);}`,
    fragmentShader: 'uniform vec3 uFogC,uSunC;varying float a;void main(){float d=length(gl_PointCoord-.5);if(a<=0.||d>.5)discard;gl_FragColor=vec4(uFogC*.9+uSunC*.10+.05,a*smoothstep(.5,.1,d)*.8);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
  snow.frustumCulled = false; snow.renderOrder = 6; W.scene.add(snow);
}
// ---------- fixed ropes, pickets, marker wands
export const ropeLat = -1.5; W.ropeSpans = [[34, 346], [790, 1024], [1066, 1277]];
function ropes() {
  const pick = [], wand = [], flagc = [], rm = patch(new THREE.MeshStandardMaterial({ color: 0xd8541a, roughness: .8 }), 'o');
  for (const [a, b] of [[34, 346], [790, 1024], [1066, 1121], [1121, 1187], [1187, 1277]]) { const pos = [], ix = []; let prev = -1; for (let i = a; i <= b; i++) { const p = at(i, ropeLat), t = ((i - a) % 11) / 11, cv = W.R.crev.find(c => Math.abs(c.k - i) < 5), y = (cv ? cv.y + .05 : H(p.x, p.z)) + .62 - Math.sin(t * Math.PI) * .34, k = pos.length / 3; for (let q = 0; q < 4; q++) { const an = q * Math.PI / 2; pos.push(p.x - p.tz * Math.cos(an) * .016, y + Math.sin(an) * .016, p.z + p.tx * Math.cos(an) * .016); } if (prev >= 0) for (let q = 0; q < 4; q++) { const r = (q + 1) % 4; ix.push(prev + q, k + q, prev + r, prev + r, k + q, k + r); } prev = k; if ((i - a) % 11 === 0 && !cv) pick.push({ x: p.x, y: y - .28, z: p.z, s: 1, rz: .06 }); } 
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, rm); m.frustumCulled = false; m.castShadow = true; W.scene.add(m); if (a === 1121) W.ropeMid = m; }
  inst(new THREE.CylinderGeometry(.018, .022, .85, 6), patch(new THREE.MeshStandardMaterial({ color: 0x3c4248, metalness: .35, roughness: .5 }), 'o'), pick);
  const n = W.route.length; for (let i = 20; i < n - 8; i += 19) for (const s of [1]) { const p = at(i, s * Math.min(at(i).hw * .8, 4.5)); if (W.R.crev.some(c => Math.abs(c.k - i) < 7)) continue; wand.push({ x: p.x, y: H(p.x, p.z) + .55, z: p.z, s: 1, rx: .05 }); flagc.push(p); }
  inst(new THREE.CylinderGeometry(.012, .014, 1.3, 5), patch(new THREE.MeshStandardMaterial({ color: 0x9c7a45, roughness: .9 }), 'o'), wand);
  const f = [], fc = [], fi = []; const quad = (a, dx, dy, dz, col) => { const k = f.length / 3; for (let u = 0; u <= 3; u++) for (let v = 0; v < 2; v++) { f.push(a.x + dx * u / 3, a.y - dy * v, a.z + dz * u / 3); fc.push(col.r, col.g, col.b, u / 3); if (u < 3 && v < 1) { const q = k + u * 2; fi.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); } } };
  const red = new THREE.Color(.75, .05, .02); flagc.forEach(p => quad({ x: p.x, y: H(p.x, p.z) + 1.2, z: p.z }, .34, .2, .12, red));
  // prayer flags
  const C5 = [[.02, .10, .45], [.85, .85, .82], [.62, .03, .02], [.02, .28, .08], [.85, .52, .03]].map(c => new THREE.Color(...c));
  const line = (a, b, sag, cnt) => { for (let i = 0; i < cnt; i++) { const t = (i + .5) / cnt, x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t), y = lerp(a.y, b.y, t) - Math.sin(t * Math.PI) * sag, l = Math.hypot(b.x - a.x, b.z - a.z), c = C5[i % 5], k = f.length / 3, w = .13; for (let u = 0; u < 2; u++) for (let v = 0; v < 3; v++) { f.push(x + (b.x - a.x) / l * w * (u * 2 - 1), y - v * .14, z + (b.z - a.z) / l * w * (u * 2 - 1)); fc.push(c.r, c.g, c.b, v / 2); } for (let v = 0; v < 2; v++) { const q = k + v; fi.push(q, q + 1, q + 3, q + 3, q + 1, q + 4); } } };
  const bc = at(14, 8), top = { x: bc.x, y: H(bc.x, bc.z) + 4.3, z: bc.z }; W.chorten = bc;
  for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28 + .3, r = 13, x = bc.x + Math.cos(a) * r, z = bc.z + Math.sin(a) * r; line(top, { x, y: H(x, z) + .4, z }, 1.1, 30); }
  const sm = at(n - 4), st = { x: sm.x + .9, y: H(sm.x, sm.z) + 1.6, z: sm.z + .4 }; for (let k = 0; k < 5; k++) { const a = k / 5 * 6.28, x = st.x + Math.cos(a) * 2.2, z = st.z + Math.sin(a) * 2.2; line(st, { x, y: H(x, z) + .08, z }, .25, 9); } W.summitPole = st;
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(f, 3)); fg.setAttribute('color', new THREE.Float32BufferAttribute(fc, 4)); fg.setIndex(fi); fg.computeVertexNormals();
  const fm = new THREE.Mesh(fg, patch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .85 }), 'cloth')); fm.frustumCulled = false; fm.castShadow = true; W.scene.add(fm);
  const poles = [{ x: top.x, y: top.y - 2.1, z: top.z, s: 1, sy: 3.4 }, { x: st.x, y: st.y - .8, z: st.z, s: 1, sy: 1.3 }]; inst(new THREE.CylinderGeometry(.035, .04, 1.3, 7), rockM, poles);
  const ch = []; for (let k = 0; k < 26; k++) { const l = (k / 9) | 0, a = k * .7; ch.push({ x: bc.x + Math.cos(a) * (.95 - l * .3), y: H(bc.x, bc.z) + .2 + l * .5, z: bc.z + Math.sin(a) * (.95 - l * .3), s: .38 - l * .05, ry: k }); } inst(W.props.rock0.geometry, rockM, ch);
}
function camps(rnd) {
  const mk = W.R.marks, tent = [], col = c => new THREE.Color(...c); W.camps = [];
  const add = (name, list) => list.forEach(([di, lat, c]) => { const p = at(mk[name] + di, lat), n = normalAt(p.x, p.z, new THREE.Vector3(), 1.6).lerp(new THREE.Vector3(0, 1, 0), .35).normalize(); tent.push({ x: p.x, y: H(p.x, p.z) - .02, z: p.z, s: 1, ry: rnd() * 6.3, n, c: col(c) }); W.solids.push({ x: p.x, z: p.z, r: 1.6 }); });
  const y = [1, 1, 1], o = [1, .5, .6], w = [.8, 1.1, 3]; add('Base Camp', [[-6, -7, y], [0, -11, o], [6, -7.5, y], [12, -12, y], [-8, 12, o], [16, 13, y], [2, -16.5, w], [22, -14, o]]);
  add('Camp 1', [[0, -7.5, y], [5, -8.5, o], [-4, 8, y]]); add('Camp 2', [[0, -8, y], [6, -8.5, o], [2, 8.5, y], [-5, -9, y], [9, 9, o]]); add('Camp 3', [[0, 4.6, y], [4.5, 4.8, o]]); add('Camp 4', [[0, 7, y], [5, 8, o], [-5, 7.5, y], [3, -8, y]]);
  const m = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, side: THREE.DoubleSide }), 'o'); m.userData.key = 'tent'; W.tents = inst(W.props.tent.geometry, m, tent);
  const metal = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, metalness: .75 }), 'o'); W.metal = metal;
  for (const c of W.R.crev) { const l = new THREE.Mesh(W.props.ladder.geometry, metal); l.position.set(c.x, c.y + .06, c.z); l.rotation.y = Math.atan2(c.tx, c.tz); l.castShadow = l.receiveShadow = true; W.scene.add(l); }
}
export function bottleAt(i, lat) { const p = at(i, lat), g = new THREE.Group(); for (let k = 0; k < 1; k++) { const b = new THREE.Mesh(W.props.bottle.geometry, W.metal); b.rotation.z = .25; b.castShadow = true; g.add(b); } g.position.set(p.x, H(p.x, p.z) - .03, p.z); W.scene.add(g); return g; }
// ---------- avalanche: powder cloud drawn on the GPU, ice blocks on the CPU
function slideFx() {
  const n = MOBILE ? 260 : 520, q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); q.setAttribute('r', new THREE.InstancedBufferAttribute(a, 4)); q.instanceCount = n;
  const u = { ...U, uO: { value: new THREE.Vector2() }, uD: { value: new THREE.Vector2(0, 1) }, uF: { value: -200 }, uHalf: { value: 26 }, uA: { value: 0 } };
  const m = new THREE.Mesh(q, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: u, vertexShader: glH + `attribute vec4 r;uniform vec2 uO,uD;uniform float uF,uHalf,uA,uTime;varying vec2 q;varying float a,g;varying vec3 vWP;varying float sd;
     void main(){float bk=pow(r.x,1.5)*62.;float s=uF-bk+sin(r.y*50.)*4.*(1.-r.x);float la=(r.y*2.-1.)*uHalf*(1.05+.12*sin(uTime*2.+r.z*20.));vec2 p=uO+uD*s+vec2(-uD.y,uD.x)*la;
      float sz=mix(3.,8.5,r.z)*(.55+.6*smoothstep(0.,26.,bk));float y=HT(p)+sz*.35+r.w*r.w*(8.+bk*.34)*(1.-.55*pow(abs(r.y*2.-1.),2.));
      vWP=vec3(p.x,y,p.y);vec4 v=viewMatrix*vec4(vWP,1.);float an=r.w*6.28+uTime*(r.z-.5)*1.6;v.xy+=mat2(cos(an),sin(an),-sin(an),cos(an))*position.xy*sz;gl_Position=projectionMatrix*v;vWP=(inverse(viewMatrix)*v).xyz;q=position.xy;a=uA*(1.-smoothstep(30.,62.,bk))*smoothstep(1.2,5.,-v.z);g=r.z;sd=r.w;}`,
    fragmentShader: GL_FOG + glH + `varying vec2 q;varying float a,g,sd;varying vec3 vWP;
     float hs(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1.,0.)),f.x),mix(hs(i+vec2(0.,1.)),hs(i+1.),f.x),f.y);}
     void main(){float d=length(q);if(d>1.)discard;vec2 o=q*2.1+vec2(sd*37.,g*53.);float n=vn(o)*.55+vn(o*2.3+7.)*.3+vn(o*5.1)*.15;float al=(1.-smoothstep(.45,.98,d+(n-.5)*.75))*a*.88;if(al<.01)discard;al*=smoothstep(-.3,3.2,vWP.y-HT(vWP.xz));
      vec3 N=normalize(vec3(q+(vec2(vn(o*1.7+3.),vn(o*1.7+19.))-.5)*1.5,sqrt(1.-d*d)*.8));vec3 L=normalize((viewMatrix*vec4(uSunD,0.)).xyz);float lt=clamp(dot(N,L)*.55+.55,0.,1.)*(.72+.28*sd);
      vec3 c=uFogC*(.55+.20*N.y+.22*n)+uSunC*.215*lt;gl_FragColor=vec4(air(c,vWP),al);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` }));
  m.frustumCulled = false; m.renderOrder = 5; m.visible = false; W.scene.add(m);
  const c = 90, blocks = new THREE.InstancedMesh(W.props.serac1.geometry, iceM, c); blocks.frustumCulled = false; blocks.castShadow = true; blocks.visible = false; W.scene.add(blocks);
  const B = Array.from({ length: c }, () => [Math.random(), Math.random() * 2 - 1, Math.random(), Math.random()]);
  return { u, half: 26, set(o, d, f, alpha, t) { m.visible = blocks.visible = alpha > .01; u.uO.value.set(o.x, o.z); u.uD.value.set(d.x, d.z); u.uF.value = f; u.uA.value = alpha; if (!m.visible) return;
      B.forEach((b, i) => { const s = f - b[0] * 34 + 1, la = b[1] * 25, x = o.x + d.x * s - d.z * la, z = o.z + d.z * s + d.x * la, sc = .06 + b[2] ** 3 * .42; E.set(t * 7 * (b[3] + .4), b[3] * 6, t * 5 * b[2]); M4.compose(P3.set(x, H(x, z) + sc * .7 + Math.abs(Math.sin(t * 5 + b[3] * 9)) * 1.3 * b[3], z), Q.setFromEuler(E), S3.setScalar(sc)); blocks.setMatrixAt(i, M4); }); blocks.instanceMatrix.needsUpdate = true; } };
}

// ---------- time of day follows the climb
// idx, sun elevation, bearing, strength, sun colour, zenith, horizon, ambient, night
const K = [
  [0, 27, 116, 3.6, [1, .80, .58], [.075, .19, .46], [.50, .60, .74], .95, 0], [180, 33, 122, 3.8, [1, .88, .72], [.055, .165, .46], [.46, .60, .78], 1.0, 0], [363, 40, 130, 4.0, [1, .95, .87], [.040, .135, .43], [.44, .60, .80], 1.05, 0],
  [658, 57, 190, 4.0, [1, .97, .92], [.030, .11, .40], [.42, .58, .80], 1.05, 0], [912, 31, 250, 3.8, [1, .88, .70], [.028, .095, .35], [.46, .56, .72], .95, 0], [1015, 13, 268, 3.0, [1, .60, .32], [.030, .075, .25], [.62, .47, .42], .75, 0],
  [1036, 5, 275, 1.6, [1, .42, .18], [.028, .05, .16], [.55, .30, .24], .5, .15], [1043, 6, 276, 0, [1, .4, .2], [.010, .018, .06], [.10, .08, .11], .30, .7], [1044, 44, 150, 0, [.55, .68, 1], [.010, .018, .06], [.09, .08, .11], .30, .7], [1052, 44, 152, .5, [.55, .68, 1], [.0035, .008, .024], [.022, .034, .062], .42, 1],
  [1165, 38, 175, .5, [.55, .68, 1], [.006, .013, .042], [.055, .055, .085], .42, .9], [1195, 33, 180, 0, [.55, .68, 1], [.014, .030, .095], [.30, .19, .17], .34, .55], [1196, 1.5, 68, 0, [1, .42, .18], [.014, .030, .095], [.30, .19, .17], .34, .55], [1235, 6, 70, 2.8, [1, .52, .24], [.028, .085, .29], [.60, .40, .34], .55, .12], [1280, 10, 74, 3.4, [1, .72, .46], [.028, .100, .37], [.52, .53, .62], .85, 0],
  // the day after the summit: morning, noon, afternoon, sunset, night
  [1300, 38, 100, 4.0, [1, .95, .86], [.026, .095, .36], [.42, .57, .78], 1.0, 0], [1320, 74, 180, 4.0, [1, .98, .94], [.022, .085, .34], [.40, .56, .78], 1.05, 0], [1350, 48, 255, 3.8, [1, .93, .80], [.026, .090, .34], [.44, .56, .74], 1.0, 0], [1380, 16, 277, 3.0, [1, .62, .34], [.030, .075, .25], [.62, .47, .42], .75, 0], [1395, 3, 284, 1.2, [1, .40, .18], [.024, .045, .15], [.50, .28, .24], .48, .2], [1400, 3, 285, 0, [1, .4, .2], [.010, .018, .06], [.10, .08, .11], .34, .7], [1401, 44, 150, 0, [.55, .68, 1], [.010, .018, .06], [.09, .08, .11], .34, .7], [1410, 44, 152, .5, [.55, .68, 1], [.0035, .008, .024], [.022, .034, .062], .42, 1]];
// clock hours after leaving Camp 4 (22 = 10 pm, 38 = 2 pm) to a point in the light table
const HR = [[22, 1053], [28, 1165], [28.9, 1195], [29, 1196], [30, 1235], [31.5, 1280], [33.5, 1300], [36, 1320], [39, 1350], [41.5, 1380], [42.5, 1395], [42.9, 1400], [43, 1401], [44, 1410]];
export const lightAt = h => { let k = 0; while (k < HR.length - 2 && HR[k + 1][0] <= h) k++; return lerp(HR[k][1], HR[k + 1][1], clamp((h - HR[k][0]) / (HR[k + 1][0] - HR[k][0]))); };
const cA = new THREE.Color(), cB = new THREE.Color(), dirV = new THREE.Vector3(); let shT = 0;
export const sunDir = U.uSunD.value;
export function setTime(i) { let k = 0; while (k < K.length - 2 && K[k + 1][0] <= i) k++; const a = K[k], b = K[k + 1], t = clamp((i - a[0]) / (b[0] - a[0])), L = j => lerp(a[j], b[j], t), C = (c, j) => c.setRGB(lerp(a[j][0], b[j][0], t), lerp(a[j][1], b[j][1], t), lerp(a[j][2], b[j][2], t));
  const el = L(1) * Math.PI / 180, az = L(2) * Math.PI / 180; dirV.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
  sunDir.copy(dirV); const st = U.uStorm.value, I = L(3); C(U.uSunC.value, 4).multiplyScalar(I * (1 - st * .75)); C(sun.color, 4); sun.intensity = I * 1.24 * (1 - st * .82);
  C(U.uZen.value, 5); C(U.uFogC.value, 6); const night = U.uNight.value = L(8), day = 1 - night; cA.setRGB(.60 * (.08 + .92 * day), .65 * (.08 + .92 * day), .70 * (.09 + .91 * day)); U.uFogC.value.lerp(cA, st * .9); U.uZen.value.lerp(cA, st * .85);
  U.uGnd.value.copy(U.uFogC.value).lerp(U.uZen.value, .35).multiplyScalar(.80); cB.copy(U.uSunC.value).multiplyScalar(Math.max(sunDir.y, 0) * .16 + .02); U.uGnd.value.add(cB); // light bounced off the snow
  hemi.intensity = 0; W.scene.environmentIntensity = L(7) * lerp(1.12, .84, clamp(I / 3) * (1 - st)); }
export function frame(cam, focus, dt, w) {
  U.uTime.value += dt; U.uCam.value.copy(cam.position); U.uStorm.value = w.storm; U.uFogD.value = lerp(lerp(.00042, .00024, smooth(150, 420, cam.position.y)), .034, w.storm ** 2.2); U.uDrift.value = clamp(w.wind * .55); const wd = U.uWind.value;
  snow.material.uniforms.uOff.value.addScaledVector(wd, dt * (3 + w.wind * 17)); snow.material.uniforms.uOff.value.y -= dt * 1.4; snow.material.uniforms.uAmt.value = clamp(.07 + w.wind * .35 + w.storm * .8);
  for (const m of levels) { const c = m.userData.c, s = 2 * c; m.position.set(Math.floor(cam.position.x / s + .5) * s, 0, Math.floor(cam.position.z / s + .5) * s); }
  clouds.material.uniforms.uA.value = smooth(170, 250, cam.position.y) * (1 - w.storm);
  sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(sunDir, 45);
  shT -= dt; if (shade.last.angleTo(sunDir) > .012 && shT <= 0) { shade.last.copy(sunDir); shade.run(sunDir); shT = .5; }
}
export const setPx = h => { snow.material.uniforms.uPx.value = h; };

// ---------- rigs: pose bones with rotations given in the model's own axes (x = left, y = up, z = forward)
export function rig(root, fur) {
  const b = {}, tmp = new THREE.Quaternion(), e = new THREE.Euler(); root.updateMatrixWorld(true); const inv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  let sk; root.traverse(o => { if (o.isBone) { const pw = inv.clone().multiply(o.parent.getWorldQuaternion(new THREE.Quaternion())); b[o.name] = { o, rest: o.quaternion.clone(), pw, pi: pw.clone().invert(), c: [0, 0, 0], t: [0, 0, 0] }; } if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; if (o.isSkinnedMesh) sk = o; } });
  const mats = new Map(); root.traverse(o => { if (o.isMesh) { if (!mats.has(o.material)) { const m = o.material.clone(); mats.set(o.material, patch(m, fur && /fur/i.test(m.name) ? 'fur' : 'o')); if (fur && /fur/i.test(m.name)) { m.userData.u = { uShell: { value: 0 } }; prepFur(o, m); } } o.material = mats.get(o.material); } });
  return { root, b, set(n, x = 0, y = 0, z = 0) { b[n].t[0] = x; b[n].t[1] = y; b[n].t[2] = z; }, apply(k = 1) { for (const n in b) { const q = b[n]; for (let i = 0; i < 3; i++)q.c[i] += (q.t[i] - q.c[i]) * k; e.set(q.c[0], q.c[1], q.c[2]); q.o.quaternion.copy(q.pi).multiply(tmp.setFromEuler(e)).multiply(q.pw).multiply(q.rest); } } };
}
function prepFur(o, m) { const g = o.geometry, c = g.attributes.color, n = c.count, rgb = new Float32Array(n * 3), f = new Float32Array(n); for (let i = 0; i < n; i++) { rgb[i * 3] = c.getX(i); rgb[i * 3 + 1] = c.getY(i); rgb[i * 3 + 2] = c.getZ(i); f[i] = c.itemSize > 3 ? c.getW(i) : 1; } g.setAttribute('color', new THREE.BufferAttribute(rgb, 3)); g.setAttribute('fur', new THREE.BufferAttribute(f, 1)); const N = MOBILE ? 9 : 16;
  m.vertexColors = true; m.transparent = false; m.alphaTest = 0; queueMicrotask(() => { for (let k = 1; k <= N; k++) { const mm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }); mm.userData.u = { uShell: { value: k / N } }; mm.name = 'fur'; patch(mm, 'fur'); const s = new THREE.SkinnedMesh(g, mm); s.bind(o.skeleton, o.bindMatrix); s.frustumCulled = false; s.receiveShadow = false; o.parent.add(s); s.position.copy(o.position); s.quaternion.copy(o.quaternion); } }); }
