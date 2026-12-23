import * as THREE from 'three';
import { clamp, lerp, smooth, TAU } from '../core/math';

export interface Weather { cloud: number; rain: number; fog: number; wind: number; snow: number }

const c = (h: number) => new THREE.Color(h);
/** Colour keys by sun elevation in degrees. */
const KEYS: { e: number; top: THREE.Color; hor: THREE.Color; sun: THREE.Color; si: number; amb: number; ground: THREE.Color }[] = [
  { e: -18, top: c(0x060a18), hor: c(0x0d1428), sun: c(0x8fa8d8), si: 0.0, amb: 1.25, ground: c(0x141a26) },
  { e: -8, top: c(0x0e1836), hor: c(0x2c3454), sun: c(0x9ab0dd), si: 0.0, amb: 1.35, ground: c(0x1e2433) },
  { e: -2, top: c(0x24386e), hor: c(0xc9826a), sun: c(0xff8a50), si: 0.12, amb: 1.6, ground: c(0x3f3d48) },
  { e: 3, top: c(0x3b62a6), hor: c(0xf0b687), sun: c(0xff9d5c), si: 1.6, amb: 1.45, ground: c(0x57504a) },
  { e: 12, top: c(0x3a74c2), hor: c(0xcfd3cf), sun: c(0xffd2a0), si: 2.7, amb: 1.35, ground: c(0x5d5848) },
  { e: 35, top: c(0x2f6fc6), hor: c(0xb5cfe2), sun: c(0xfff0d8), si: 3.3, amb: 1.5, ground: c(0x6a6650) },
  { e: 70, top: c(0x2a69c4), hor: c(0xaecbe3), sun: c(0xfff6e6), si: 3.6, amb: 1.55, ground: c(0x6e6a54) },
];

export class Sky {
  sun = new THREE.DirectionalLight(0xffffff, 3);
  hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 1);
  dome: THREE.Mesh;
  fog = new THREE.FogExp2(0xb5cfe2, 0.0002);
  sunDir = new THREE.Vector3(0, 1, 0);
  /** 0 = full day, 1 = full night */
  night = 0;
  elevation = 45;
  exposure = 1;
  lightning = 0;
  private u = {
    top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, moonDir: { value: new THREE.Vector3() },
    night: { value: 0 }, cloud: { value: 0.3 }, time: { value: 0 }, dark: { value: 0 }, flash: { value: 0 }, mist: { value: 0 }, fogC: { value: new THREE.Color() },
  };
  private envScene = new THREE.Scene();
  private envDome: THREE.Mesh;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envKey = '';

  constructor(scene: THREE.Scene, shadowSize: number) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: this.u,
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        varying vec3 vD; uniform vec3 top, hor, sunC, sunDir, moonDir, fogC; uniform float night, cloud, time, dark, flash, mist;
        float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h1(i), h1(i+vec2(1,0)), f.x), mix(h1(i+vec2(0,1)), h1(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
        void main(){
          vec3 d = normalize(vD); float y = max(d.y, 0.0);
          vec3 col = mix(hor, top, pow(smoothstep(0.0, 0.62, y), 0.62));
          float sd = max(dot(d, sunDir), 0.0);
          col += sunC * (pow(sd, 12.0) * 0.07 + pow(sd, 120.0) * 0.25) * (1.0 - dark * 0.9) * (1.0 - night);
          float disc = smoothstep(0.99955, 0.99975, sd) * (1.0 - dark);
          if (night > 0.02) {
            vec3 q = floor(d * 230.0); float st = step(0.9972, h3(q)) * smoothstep(0.02, 0.3, d.y);
            col += st * night * (1.0 - dark) * (0.35 + 0.65 * h3(q + 3.0)) * (0.8 + 0.2 * sin(time * 3.0 + h3(q) * 80.0));
            float md = dot(d, moonDir); vec2 mc = (d.xy - moonDir.xy) * 60.0;
            float m = smoothstep(0.99975, 0.99984, md);
            col = mix(col, vec3(0.93, 0.93, 0.86) * (0.72 + 0.28 * vn(mc * 2.0)), m * night * (1.0 - dark * 0.8));
            col += vec3(0.3, 0.36, 0.5) * pow(max(md, 0.0), 220.0) * night * 0.35 * (1.0 - dark);
          }
          if (d.y > 0.012) {
            vec2 p = d.xz / (d.y + 0.11) * 1.5 + time * vec2(0.006, 0.0023);
            float n = fbm(p) + 0.32 * fbm(p * 3.1 + 7.0) - 0.16;
            float cv = smoothstep(1.0 - cloud * 0.92, 1.32 - cloud * 0.72, n + 0.28);
            float lit = clamp(0.62 + (fbm(p + sunDir.xz * 0.35) - n) * -1.4, 0.0, 1.0);
            vec3 cc = mix(mix(vec3(0.62, 0.66, 0.74), vec3(1.05), lit) * mix(hor * 1.15, vec3(1.0), 0.55), vec3(0.4, 0.42, 0.46), dark * 0.75);
            cc = mix(cc, sunC * 1.05, 0.22 * pow(sd, 3.0) * (1.0 - dark)); cc *= mix(1.0, 0.09, night);
            float a = cv * smoothstep(0.012, 0.16, d.y);
            col = mix(col, cc, a); disc *= 1.0 - a;
          }
          col += disc * sunC * 9.0 * (1.0 - night) * (1.0 - mist * 0.9);
          col = mix(col, fogC, mist * mix(1.0, 0.8, smoothstep(0.1, 0.9, y)));
          col += flash * vec3(0.55, 0.6, 0.75);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome, this.sun, this.sun.target, this.hemi);
    scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    this.setShadowRange(85);
    this.envDome = new THREE.Mesh(this.dome.geometry, mat);
    this.envScene.add(this.envDome);
  }
  setShadowRange(r: number) {
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -r;
    s.right = s.top = r;
    s.near = 10;
    s.far = 520;
    s.updateProjectionMatrix();
  }

  private A = { top: new THREE.Color(), hor: new THREE.Color(), sun: new THREE.Color(), ground: new THREE.Color() };
  private grey = new THREE.Color();
  /** @param hour 0-24, @param doy day of year */
  update(hour: number, doy: number, w: Weather, focus: THREE.Vector3, dt: number) {
    // solar position for 47.47° N; the game clock is local solar-ish time (noon at 12:40)
    const lat = 0.8286, dec = 0.4093 * Math.sin((TAU * (doy - 81)) / 365), ha = ((hour - 12.67) / 24) * TAU;
    const se = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha), el = Math.asin(se);
    const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)); // from south, west positive
    const e = (this.elevation = (el * 180) / Math.PI);
    this.sunDir.set(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); // x east, z south
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].e < e) i++;
    const k = KEYS[i], n = KEYS[i + 1], t = clamp((e - k.e) / (n.e - k.e), 0, 1), A = this.A;
    A.top.copy(k.top).lerp(n.top, t);
    A.hor.copy(k.hor).lerp(n.hor, t);
    A.sun.copy(k.sun).lerp(n.sun, t);
    A.ground.copy(k.ground).lerp(n.ground, t);
    this.night = 1 - smooth(-9, 1, e);
    const dark = clamp(smooth(0.55, 1, w.cloud) * 0.65 + w.rain * 0.45, 0, 1), day = 1 - this.night;
    this.grey.setRGB(0.42, 0.45, 0.49).multiplyScalar(lerp(0.045, 1, day));
    A.top.lerp(this.grey, dark * 0.85);
    A.hor.lerp(this.grey.multiplyScalar(1.22), dark * 0.85);
    this.lightning = Math.max(0, this.lightning - dt * 5);
    const u = this.u;
    u.top.value.copy(A.top);
    u.hor.value.copy(A.hor);
    u.sunC.value.copy(A.sun);
    u.sunDir.value.copy(this.sunDir);
    u.moonDir.value.set(-this.sunDir.x, Math.max(0.35, -this.sunDir.y), -this.sunDir.z + 0.2).normalize();
    u.night.value = this.night;
    u.cloud.value = clamp(w.cloud, 0, 1);
    u.dark.value = dark;
    u.time.value += dt * (0.6 + w.wind * 2);
    u.flash.value = this.lightning;

    this.fog.color.copy(A.hor);
    if (w.fog > 0.05) this.fog.color.lerp(this.grey.setRGB(0.66, 0.69, 0.72).multiplyScalar(lerp(0.06, 1, day)), w.fog * 0.6);
    this.fog.density = 0.000085 + 0.00016 * w.cloud * 0.6 + 0.0007 * w.rain + 0.0009 * w.snow + 0.0225 * Math.pow(w.fog, 1.5);
    u.mist.value = Math.max(smooth(0.1, 0.55, w.fog), smooth(0.2, 0.9, w.snow) * 0.7);
    u.fogC.value.copy(this.fog.color);

    // one directional light plays the sun by day and the moon by night
    const moon = e < -4, dir = moon ? u.moonDir.value : this.sunDir;
    const si = lerp(k.si, n.si, t) * (1 - dark * 0.86) * (1 - w.fog * 0.6);
    this.sun.intensity = moon ? 0.75 * smooth(-4, -11, e) * (1 - dark * 0.7) : si;
    this.sun.color.copy(moon ? this.grey.setRGB(0.55, 0.67, 1) : A.sun);
    this.hemi.intensity = lerp(k.amb, n.amb, t) * lerp(1, 1.5, dark) + this.lightning * 2;
    this.hemi.color.copy(A.hor).lerp(A.top, 0.45).lerp(this.grey.setRGB(0.75, 0.78, 0.82).multiplyScalar(lerp(0.16, 1, day)), 0.35);
    // eyes adapt: moonlight and town glow never let the ground go completely black
    const h = this.hemi.color;
    h.setRGB(Math.max(h.r, 0.2 + 0.06 * day), Math.max(h.g, 0.25 + 0.06 * day), Math.max(h.b, 0.4 + 0.02 * day));
    this.hemi.groundColor.copy(A.ground);
    this.exposure = lerp(0.98, 1.3, this.night);

    // snap the shadow frustum to texels so that shadows do not shimmer
    const sc = this.sun.shadow.camera, tx = (sc.right - sc.left) / this.sun.shadow.mapSize.x, d = dir;
    const rx = new THREE.Vector3(0, 1, 0).cross(d).normalize(), up = new THREE.Vector3().crossVectors(d, rx);
    const a = focus.dot(rx), b = focus.dot(up), g = focus.dot(d);
    const f = new THREE.Vector3().addScaledVector(rx, Math.round(a / tx) * tx).addScaledVector(up, Math.round(b / tx) * tx).addScaledVector(d, g);
    this.sun.target.position.copy(f);
    this.sun.position.copy(f).addScaledVector(d, 260);
    this.sun.target.updateMatrixWorld();
  }

  /** Refreshes the reflection environment when the light changed noticeably. */
  updateEnv(r: THREE.WebGLRenderer, scene: THREE.Scene) {
    const key = `${Math.round(this.elevation / 4)}|${Math.round(this.u.dark.value * 4)}`;
    if (key === this.envKey) return;
    this.envKey = key;
    this.pmrem ??= new THREE.PMREMGenerator(r);
    const tm = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 10);
    r.toneMapping = tm;
    this.envRT?.dispose();
    this.envRT = rt;
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.32;
  }
}

/** Rain / snow particles in a box that follows the camera. */
export class Precipitation {
  rain: THREE.LineSegments;
  snow: THREE.Points;
  private u = { cam: { value: new THREE.Vector3() }, time: { value: 0 }, op: { value: 0 }, wind: { value: 0 } };
  private us = { cam: this.u.cam, time: this.u.time, op: { value: 0 }, wind: this.u.wind };
  constructor(scene: THREE.Scene) {
    const n = 5000, B = 26, p = new Float32Array(n * 6), e = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * B, y = Math.random() * B, z = Math.random() * B;
      p.set([x, y, z, x, y, z], i * 6);
      e[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('e', new THREE.BufferAttribute(e, 1));
    const wrap = `vec3 w = mod(position + off - cam, ${B}.0) - ${B / 2}.0 + cam;`;
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: `attribute float e; uniform vec3 cam; uniform float time, wind; varying float vA; void main(){ vec3 off = vec3(time * wind * 3.0, -time * 17.0, time * wind); ${wrap} w += e * vec3(-wind * 0.09, 0.55, -wind * 0.03); vA = e * 0.8 + 0.1; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: `uniform float op; varying float vA; void main(){ gl_FragColor = vec4(0.72, 0.78, 0.86, vA * op * 0.34); }`,
    }));
    const gs = new THREE.BufferGeometry();
    gs.setAttribute('position', new THREE.BufferAttribute(p.filter((_, i) => i % 6 < 3), 3));
    this.snow = new THREE.Points(gs, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.us,
      vertexShader: `uniform vec3 cam; uniform float time, wind; void main(){ vec3 off = vec3(time * wind * 1.6 + sin(time + position.y) * 0.4, -time * 1.5, cos(time * 0.8 + position.x) * 0.4); ${wrap} vec4 mv = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(42.0 / -mv.z, 1.0, 9.0); }`,
      fragmentShader: `uniform float op; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.95), smoothstep(0.5, 0.2, d) * op * 0.85); }`,
    }));
    for (const m of [this.rain, this.snow]) (m.frustumCulled = false), (m.renderOrder = 20), scene.add(m);
  }
  update(w: Weather, cam: THREE.Vector3, dt: number, sheltered: boolean) {
    this.u.cam.value.copy(cam);
    this.u.time.value = (this.u.time.value + dt) % 2600;
    this.u.wind.value = w.wind;
    this.u.op.value = sheltered ? 0 : w.rain;
    this.us.op.value = sheltered ? 0 : w.snow;
    this.rain.visible = this.u.op.value > 0.02;
    this.snow.visible = this.us.op.value > 0.02;
  }
}
