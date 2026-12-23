import * as THREE from 'three';
import { clamp, damp, hash2, lerp, wrapAngle } from '../core/math';
import { Character, randomLook } from '../entities/character';
import { makeRod } from '../npc/crowd';
import { h } from '../ui/dom';
import type { Marker } from '../ui/mapview';
import { Kit } from '../world/kit';
import { LANDMARKS } from '../world/landmarks';
import type { Pitch } from '../world/props';
import { Ball } from './ball';
import type { Game } from './game';
import type { Act } from './interact';
import { ITEMS } from './items';
import type { Track } from './jobs';

type Goal = Pitch['goals'][number];
const WEIGHT: Record<string, [number, number]> = { keszeg: [0.2, 1.4], ponty: [1.2, 9.5], csuka: [1, 7.5] };

/** Free-time activities: fishing, penalties, basketball, photography, swimming, stamps, hidden bees and discoveries. */
export class Play {
  busy: string | null = null;
  private g: Game;
  private f: { t: number; st: 'wait' | 'bite' | 'reel'; ten: number; prog: number; pull: number; slack: number; bait: boolean; bob: THREE.Mesh; line: THREE.Line; bx: number; bz: number; by: number; kind: string } | null = null;
  private pen: { goal: Goal; ball: Ball; keeper: Character; kz: number; dive: number; n: number; score: number; pow: number; st: 'aim' | 'fly' | 'show'; t: number; side: number } | null = null;
  private hoop: { goal: Goal; ball: Ball; n: number; score: number; m: number; st: 'aim' | 'fly' | 'show'; t: number; hit: boolean; from: THREE.Vector3; to: THREE.Vector3; streak: number } | null = null;
  balls: Ball[] = [];
  private held = false;
  photo = false;
  private zoom = 1;
  private look = 0;
  private subject: { id: string; name: string; q: number } | null = null;
  bees: { id: string; x: number; z: number; y: number; near: string; m: THREE.Mesh }[] = [];
  areas: { x: number; z: number; y: number; name: string; buoys: { x: number; z: number; lap: boolean }[] }[] = [];
  private lap: { a: number; got: Set<number>; t: number } | null = null;
  private outside = 0;
  private bar = { i: h('i'), u: h('u'), big: h('div.big'), p: h('p'), box: null as HTMLElement | null };

  constructor(g: Game) {
    this.g = g;
    this.makeBees();
    this.makeSwim();
    g.act.extra.push((x, z, y, add) => this.acts(x, z, y, add));
    g.updaters.push((dt) => this.update(dt));
    g.markers.push(() => this.markers());
  }
  private panel(big: string, text: string, zone?: [number, number], needle?: number) {
    const b = this.bar;
    if (!b.box) { b.box = h('div.meter', null, b.u, b.i); this.g.hud.setPanel(b.big, b.box, b.p); }
    b.big.textContent = big;
    b.p.textContent = text;
    b.box.style.display = zone ? '' : 'none';
    if (zone) (b.u.style.left = `${zone[0] * 100}%`), (b.u.style.width = `${(zone[1] - zone[0]) * 100}%`), (b.i.style.left = `calc(${clamp(needle ?? 0, 0, 1) * 100}% - 2px)`);
  }
  private endPanel() { this.bar.box = null; this.g.hud.setPanel(); }
  private get press() { return this.g.input.held('interact') || this.g.input.mouseDown; }
  /** leaves whatever is running, e.g. before loading a save */
  quit() { if (this.f) this.stopFish(); if (this.pen) this.stopPen(); if (this.hoop) this.stopHoop(); if (this.photo) this.camera(false); }

  // ------------------------------------------------------------------ what can be done here
  private acts(x: number, z: number, y: number, add: (a: Act) => void) {
    const g = this.g, L = g.life;
    if (g.player.mode !== 'foot' || this.busy) return;
    for (const p of g.props.piers) if (Math.hypot(p.x - x, p.z - z) < 3.2 && Math.abs(p.y - y) < 1) add({ key: 'E', d: 0.8, label: L.count('bot') ? 'Fish here' : 'You need a fishing rod', sub: L.count('bot') ? (L.count('csali') ? `${L.count('csali')} bait` : 'without bait') : 'sold in hardware stores', run: () => (L.count('bot') ? this.startFish(p) : g.audio?.ui('no')) });
    for (const p of g.props.pitches) {
      if (Math.hypot(p.x - x, p.z - z) > p.len / 2 + 6) continue;
      for (const o of p.goals) {
        const d = Math.hypot(o.x + Math.sin(o.a) * (p.sport === 'basketball' ? 4 : 10) - x, o.z + Math.cos(o.a) * (p.sport === 'basketball' ? 4 : 10) - z);
        if (d < 4) add({ key: 'E', d: 1 + d * 0.05, label: p.sport === 'basketball' ? 'Shoot hoops' : 'Take five penalties', sub: this.bestText(p.sport === 'basketball' ? 'hoops' : 'penalties'), run: () => (p.sport === 'basketball' ? this.startHoop(o) : this.startPen(o)) });
      }
    }
    for (const b of this.balls) if (Math.hypot(b.pos.x - x, b.pos.z - z) < 1.2) add({ key: 'E', d: 0.6, label: 'Pick up the ball', run: () => { this.balls.splice(this.balls.indexOf(b), 1); g.scene.remove(b.mesh); L.give(b.kind === 'foot' ? 'foci' : 'kosar'); } });
    for (const b of this.bees) if (Math.hypot(b.x - x, b.z - z) < 1.9 && Math.abs(b.y - y) < 2 && b.m.visible) add({ key: 'E', d: -0.5, label: 'Take the stone bee', run: () => this.takeBee(b) });
    for (const l of LANDMARKS) if (l.view && !g.S.stats[`stamp:${l.id}`] && Math.hypot(l.x - x, l.z - z) < Math.min(l.r, 30)) add({ key: 'E', d: 1.5, label: 'Stamp your trail booklet', sub: `${this.stamps()} of ${LANDMARKS.filter((q) => q.view).length}`, run: () => { g.S.stats[`stamp:${l.id}`] = 1; g.player.ch.play('give', 1); g.audio?.ui('stamp'); const n = this.stamps(), all = LANDMARKS.filter((q) => q.view).length; L.earn(n === all ? 60000 : 3000, n === all ? 'Trail booklet complete!' : `Stamp ${n} of ${all}, ${l.name}`); g.events.emit('stamp', l.id); } });
  }
  stamps() { return LANDMARKS.filter((q) => q.view && this.g.S.stats[`stamp:${q.id}`]).length; }
  private bestText(k: string) { const b = this.g.S.best[k]; return b === undefined ? undefined : `best ${b}`; }
  private record(k: string, v: number, more = true): boolean { const b = this.g.S.best[k]; if (b === undefined || (more ? v > b : v < b)) { this.g.S.best[k] = v; return b !== undefined; } return false; }
  itemUse(id: string): { label: string; run: () => void } | null {
    const g = this.g;
    if ((id === 'foci' || id === 'kosar') && g.player.mode === 'foot') return { label: 'Drop it', run: () => { g.life.take(id); const b = new Ball(id === 'foci' ? 'foot' : 'basket', g.surf), p = g.player; b.pos.set(p.pos.x + Math.sin(p.heading) * 0.8, p.pos.y + 0.8, p.pos.z + Math.cos(p.heading) * 0.8); b.onBounce = (v) => g.audio?.bounce?.(v); g.scene.add(b.mesh); this.balls.push(b); g.hud.toast('Walk into the ball to dribble, sprint to shoot.', 'info'); } };
    if (id === 'ujsag') return { label: 'Read', run: () => g.panels.journal('events') };
    if (id === 'fenykep' && g.player.mode === 'foot') return { label: 'Take photos', run: () => this.camera(true) };
    return null;
  }

  // ------------------------------------------------------------------ fishing
  private startFish(p0: { x: number; z: number; a: number; y: number }) {
    const g = this.g, P = g.player, free = [[0.55, 0], [-0.55, 0], [0.55, -1.3], [-0.55, -1.3], [0, -2.6]].map(([s, d]) => ({ ...p0, x: p0.x + Math.cos(p0.a) * s + Math.sin(p0.a) * d, z: p0.z - Math.sin(p0.a) * s + Math.cos(p0.a) * d })).filter((q) => !g.crowd.list.some((a) => Math.hypot(a.pos.x - q.x, a.pos.z - q.z) < 0.8)), p = free[0] ?? p0, bait = g.life.take('csali'), d = 9 + Math.random() * 4, bx = p.x + Math.sin(p.a) * d, bz = p.z + Math.cos(p.a) * d, by = g.water.level(bx, bz) ?? p.y - 0.4;
    const bob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ color: 0xd8412c, roughness: 0.4 })), line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xe8e8e8, transparent: true, opacity: 0.6 }));
    line.frustumCulled = false;
    g.scene.add(bob, line);
    P.mode = 'seat';
    P.teleport(p.x, p.z, p.y, p.a);
    P.ch.anim = 'fish';
    P.ch.speed = 0;
    P.ch.hold(makeRod());
    const h0 = g.S.hour, good = (h0 > 5 && h0 < 9) || (h0 > 17 && h0 < 21) ? 0.6 : 1;
    this.busy = 'fish';
    this.f = { t: (3 + Math.random() * 7) * good * (bait ? 0.7 : 1.3) * (g.wx.rain > 0.2 ? 0.8 : 1), st: 'wait', ten: 0.45, prog: 0, pull: 0, slack: 0, bait, bob, line, bx, bz, by, kind: '' };
    g.audio?.ui('splash');
  }
  private stopFish() {
    const f = this.f!, g = this.g, P = g.player;
    g.scene.remove(f.bob, f.line);
    f.line.geometry.dispose();
    this.f = null;
    this.busy = null;
    P.mode = 'foot';
    P.ch.hold(null);
    P.ch.anim = 'move';
    this.endPanel();
  }
  private fishing(dt: number) {
    const f = this.f!, g = this.g, inp = g.input, P = g.player;
    if (inp.hit('sit') || inp.hit('jump')) return this.stopFish();
    f.t -= dt;
    const tm = performance.now() / 1000;
    if (f.st === 'wait') {
      this.panel('Waiting for a bite', 'Watch the float. X packs up.');
      if (f.t <= 0) { f.st = 'bite'; f.t = 1.5; const r = Math.random(); f.kind = r < 0.07 ? 'csizma' : r < (f.bait ? 0.42 : 0.62) ? 'keszeg' : r < 0.88 ? 'ponty' : 'csuka'; g.audio?.ui('splash'); }
    } else if (f.st === 'bite') {
      this.panel('A bite!', 'Press E now');
      if (inp.hit('interact') || inp.mouseHit) { f.st = 'reel'; f.ten = 0.45; f.prog = 0.25; }
      else if (f.t <= 0) { g.hud.toast('It got away with the bait.', 'warn'); return this.stopFish(); }
    } else {
      const hard = { csizma: 0.4, keszeg: 0.7, ponty: 1, csuka: 1.35 }[f.kind]!;
      f.pull = damp(f.pull, Math.sin(tm * 1.7 * hard) * 0.3 + Math.sin(tm * 3.9) * 0.22 * hard, 6, dt);
      f.ten = clamp(f.ten + ((this.press ? 0.62 : -0.5) + f.pull) * dt, 0, 1);
      const lo = 0.36, hi = 0.74, ok = f.ten > lo && f.ten < hi;
      f.prog = clamp(f.prog + (ok ? 0.17 / hard : -0.1) * dt, 0, 1);
      f.slack = f.ten > 0.985 || f.prog <= 0 ? f.slack + dt : 0;
      this.panel(`${Math.round(f.prog * 100)}%`, 'Hold E to reel, let go when the line gets tight', [lo, hi], f.ten);
      if (f.slack > 0.55) { g.hud.toast(f.ten > 0.9 ? 'The line snapped.' : 'It shook itself loose.', 'warn'); return this.stopFish(); }
      if (f.prog >= 1) {
        const k = f.kind;
        this.stopFish();
        g.life.stat('fish');
        if (k === 'csizma') { g.life.give('csizma', 1, true); return g.hud.toast('👢  An old boot. The lake thanks you for cleaning up.', 'info'); }
        const [a, b] = WEIGHT[k], w = Math.round(lerp(a, b, Math.pow(Math.random(), 1.8)) * 10) / 10, rec = this.record(`fish:${k}`, w);
        g.life.give(k, 1, true);
        g.life.feel(0, 0, 0.08);
        g.hud.banner(`${ITEMS[k].name}, ${w} kg`, rec ? 'A new personal record!' : 'Restaurants and food shops buy fresh fish.', 'k', 3800);
        P.ch.play('cheer', 1.2);
        g.events.emit('fish', { kind: k, w });
        return;
      }
    }
    const pr = f.st === 'reel' ? f.prog * 0.8 : 0, x = lerp(f.bx, P.pos.x, pr), z = lerp(f.bz, P.pos.z, pr);
    f.bob.position.set(x + (f.st === 'reel' ? Math.sin(tm * 2.3) * 0.7 : 0), f.by + 0.02 + Math.sin(tm * 2) * 0.02 - (f.st === 'bite' ? 0.1 + Math.abs(Math.sin(tm * 14)) * 0.08 : 0), z);
    const hd = P.ch.held?.localToWorld(new THREE.Vector3(0, 1.15, 2.2)) ?? P.pos, at = f.line.geometry.attributes.position as THREE.BufferAttribute;
    at.setXYZ(0, hd.x, hd.y, hd.z);
    at.setXYZ(1, f.bob.position.x, f.bob.position.y, f.bob.position.z);
    at.needsUpdate = true;
  }

  // ------------------------------------------------------------------ penalties
  private startPen(o: Goal) {
    const g = this.g, ball = new Ball('foot', g.surf), keeper = new Character(randomLook(() => Math.random(), 24, false));
    g.scene.add(ball.mesh, keeper.root);
    this.busy = 'pen';
    this.pen = { goal: o, ball, keeper, kz: 0, dive: 0, n: 0, score: 0, pow: 0, st: 'aim', t: 0, side: 0 };
    this.spot();
  }
  private spot() {
    const s = this.pen!, o = s.goal, g = this.g, x = o.x + Math.sin(o.a) * 10, z = o.z + Math.cos(o.a) * 10, P = g.player;
    s.ball.vel.set(0, 0, 0);
    s.ball.pos.set(x, g.surf.ground(x, z) + s.ball.r, z);
    s.st = 'aim';
    s.pow = s.dive = s.side = 0;
    this.held = false;
    P.mode = 'seat';
    P.ch.anim = 'move';
    P.ch.speed = 0;
    P.teleport(x + Math.sin(o.a) * 1.1 + Math.cos(o.a) * 0.25, z + Math.cos(o.a) * 1.1 - Math.sin(o.a) * 0.25, undefined, o.a + Math.PI);
    P.mode = 'seat';
    g.rig.yaw = o.a + Math.PI;
    g.rig.pitch = 0.12;
  }
  private stopPen() {
    const s = this.pen!, g = this.g;
    g.scene.remove(s.ball.mesh, s.keeper.root);
    s.keeper.dispose();
    this.pen = null;
    this.busy = null;
    g.player.mode = 'foot';
    this.endPanel();
  }
  private penalties(dt: number) {
    const s = this.pen!, g = this.g, o = s.goal, sx = Math.cos(o.a), sz = -Math.sin(o.a), fx = Math.sin(o.a), fz = Math.cos(o.a), gy = o.y;
    if (g.input.hit('sit')) return this.stopPen();
    s.t += dt;
    if (s.st === 'aim') {
      s.kz = damp(s.kz, Math.sin(s.t * 2.1) * 0.8, 6, dt);
      if (this.press && s.t > 0.4) { this.held = true; s.pow = Math.min(1, s.pow + dt * 0.95); }
      else if (this.held) {
        const yaw = g.rig.yaw, wild = s.pow > 0.88 ? (s.pow - 0.88) * 1.6 : 0;
        s.ball.kick(Math.sin(yaw + (Math.random() - 0.5) * wild), Math.cos(yaw + (Math.random() - 0.5) * wild), 11 + s.pow * 15, 0.06 + s.pow * 0.24 + wild);
        g.player.ch.play('kick', 0.55);
        g.audio?.ui('kick');
        s.st = 'fly';
        s.t = 0;
        // the keeper reads the shot late and sometimes guesses wrong
        const l = Math.abs(Math.cos(wrapAngle(yaw - o.a))), aim = (Math.tan(wrapAngle(yaw - o.a - Math.PI)) * 10) / Math.max(0.3, l);
        s.side = Math.random() < 0.62 ? clamp(aim, -3, 3) : -clamp(aim, -3, 3) * Math.random();
      }
      this.panel(`Penalty ${s.n + 1} of 5   ${s.score} scored`, 'Look at your corner, hold E for power, release to shoot. X to leave.', [0.45, 0.88], s.pow);
    } else if (s.st === 'fly') {
      s.dive = damp(s.dive, s.t > 0.16 ? 1 : 0, 9, dt);
      const px = s.ball.pos.x, pz = s.ball.pos.z;
      s.ball.update(dt);
      const d0 = (px - o.x) * fx + (pz - o.z) * fz, d1 = (s.ball.pos.x - o.x) * fx + (s.ball.pos.z - o.z) * fz, lat = (s.ball.pos.x - o.x) * sx + (s.ball.pos.z - o.z) * sz, hy = s.ball.pos.y - gy;
      const kx = s.kz + (s.side - s.kz) * s.dive, reach = 0.55 + s.dive * 0.65;
      if (d1 < 0.9 && d1 > 0.2 && Math.abs(lat - kx) < reach && hy < 2.05) { s.ball.vel.set(s.ball.vel.x * -0.3 + sx * 2, 2, s.ball.vel.z * -0.3 + sz * 2); this.shot(false, 'Saved!'); }
      else if (d0 > 0 && d1 <= 0) this.shot(Math.abs(lat) < 3.6 && hy < 2.4, Math.abs(lat) < 3.6 && hy < 2.4 ? 'Goal!' : 'Wide.');
      else if (s.t > 3) this.shot(false, 'Too weak.');
    } else {
      s.ball.update(dt);
      if (s.t > 1.5) {
        if (s.n >= 5) {
          const n = s.score, rec = this.record('penalties', n);
          this.stopPen();
          g.life.stat('football');
          g.life.feel(-0.02, -0.04, 0.1);
          g.hud.banner(`${n} of 5`, n === 5 ? 'Perfect. Somebody call the club.' : rec ? 'New personal best.' : n > 2 ? 'Solid shooting.' : 'The keeper had a good day.', 'z', 3600);
          g.events.emit('penalties', n);
          return;
        }
        s.t = 0;
        this.spot();
      }
    }
    if (!this.pen) return;
    const kx = s.kz + (s.side - s.kz) * s.dive, tilt = s.dive * clamp(s.side - s.kz, -1, 1) * 1.15, K = s.keeper;
    K.anim = 'move';
    K.speed = 0;
    K.root.position.set(o.x + fx * 0.6 + sx * kx, gy + Math.sin(s.dive * 3.1) * 0.35, o.z + fz * 0.6 + sz * kx);
    K.root.rotation.set(0, o.a, -tilt, 'YXZ');
    if (s.st === 'fly' && s.t < dt * 1.5) K.play('cheer', 1.4);
    K.update(dt);
  }
  private shot(ok: boolean, text: string) { const s = this.pen!; s.st = 'show'; s.t = 0; s.n++; if (ok) (s.score++), this.g.player.ch.play('cheer', 1.2); this.g.audio?.ui(ok ? 'good' : 'no'); this.panel(text, `${s.score} of ${s.n} scored`); }

  // ------------------------------------------------------------------ basketball
  private startHoop(o: Goal) {
    const g = this.g, ball = new Ball('basket', g.surf);
    ball.held = true;
    g.scene.add(ball.mesh);
    this.busy = 'hoop';
    this.hoop = { goal: o, ball, n: 0, score: 0, m: 0, st: 'aim', t: 0, hit: false, from: new THREE.Vector3(), to: new THREE.Vector3(o.x + Math.sin(o.a) * 0.28, o.y + 3.05, o.z + Math.cos(o.a) * 0.28), streak: 0 };
    this.place();
  }
  private place() {
    const s = this.hoop!, o = s.goal, g = this.g, k = [0, 0.7, -0.7, 0.4, -0.4][s.n % 5], r = 4.4 + (s.n > 4 ? 1.9 : 0), a = o.a + k, x = o.x + Math.sin(a) * r, z = o.z + Math.cos(a) * r;
    g.player.teleport(x, z, undefined, Math.atan2(s.to.x - x, s.to.z - z));
    g.player.mode = 'seat';
    g.player.ch.anim = 'move';
    g.player.ch.speed = 0;
    g.rig.yaw = g.player.heading;
    g.rig.pitch = -0.02;
    s.st = 'aim';
    s.t = s.m = 0;
    s.ball.held = true;
    this.held = false;
  }
  private stopHoop() { const s = this.hoop!; this.g.scene.remove(s.ball.mesh); this.hoop = null; this.busy = null; this.g.player.mode = 'foot'; this.endPanel(); }
  private hoops(dt: number) {
    const s = this.hoop!, g = this.g, P = g.player, zone: [number, number] = s.n > 4 ? [0.68, 0.79] : [0.62, 0.77];
    if (g.input.hit('sit')) return this.stopHoop();
    s.t += dt;
    if (s.st === 'aim') {
      const w = P.pos, f = P.heading;
      s.ball.pos.set(w.x + Math.sin(f) * 0.36, w.y + (this.held ? 1.55 : 1.05 + Math.abs(Math.sin(s.t * 5)) * -0.75 + 0.1), w.z + Math.cos(f) * 0.36);
      if (this.press && s.t > 0.35) { this.held = true; s.m += dt * 1.05; if (s.m > 1) this.throwBall(zone); }
      else if (this.held) this.throwBall(zone);
      if (s.st === 'aim') this.panel(`Shot ${s.n + 1} of 10   ${s.score} points`, 'Hold E and release in the green. X to leave.', zone, s.m);
    } else {
      if (s.st === 'fly') {
        const T = 0.95, q = Math.min(1, s.t / T), p = s.ball.pos.lerpVectors(s.from, s.to, q);
        p.y += Math.sin(q * Math.PI) * 1.5;
        s.ball.mesh.rotation.x -= dt * 9;
        if (q >= 1) {
          s.st = 'show';
          s.t = 0;
          s.ball.held = false;
          if (s.hit) { s.streak++; const pt = (s.n > 4 ? 3 : 2) + (s.streak > 2 ? 1 : 0); s.score += pt; s.ball.vel.set(0, -2.5, 0); g.audio?.ui('swish'); this.panel(`+${pt}`, s.streak > 2 ? `${s.streak} in a row!` : 'Clean.'); }
          else { s.streak = 0; s.ball.vel.set((Math.random() - 0.5) * 5, 1.5, (Math.random() - 0.5) * 5); g.audio?.ui('rim'); this.panel('Off the rim', `${s.score} points`); }
          s.n++;
        }
      } else {
        s.ball.update(dt);
        if (s.t > 1.05) {
          if (s.n >= 10) {
            const n = s.score, rec = this.record('hoops', n);
            this.stopHoop();
            g.life.stat('basketball');
            g.life.feel(-0.02, -0.04, 0.1);
            g.hud.banner(`${n} points`, rec ? 'New personal best.' : n >= 20 ? 'The court goes quiet in respect.' : 'Ten shots done.', 'z', 3600);
            g.events.emit('hoops', n);
          } else this.place();
        }
      }
    }
  }
  private throwBall(zone: [number, number]) {
    const s = this.hoop!;
    s.hit = s.m >= zone[0] && s.m <= zone[1];
    s.st = 'fly';
    s.t = 0;
    s.from.copy(s.ball.pos).setY(this.g.player.pos.y + 2.1);
    const o = s.goal, off = s.hit ? 0 : (s.m - (zone[0] + zone[1]) / 2) * 1.6 + (Math.random() - 0.5) * 0.5;
    s.to.set(o.x + Math.sin(o.a) * (0.28 - off), o.y + 3.05 + (s.hit ? 0 : 0.12), o.z + Math.cos(o.a) * (0.28 - off));
    this.g.player.ch.play('shoot', 0.9);
  }

  // ------------------------------------------------------------------ photography
  camera(on: boolean) {
    const g = this.g;
    if (on && (g.player.mode !== 'foot' || this.busy)) return;
    this.photo = on;
    this.busy = on ? 'photo' : null;
    this.zoom = 1;
    g.camOpts = on ? { photo: true } : {};
    g.rig.zoom = 1;
    g.player.ch.root.visible = !on;
    g.player.frozen = on;
    g.hud.setFinder(on ? '' : null);
    if (!on) g.camera.fov = 0; // the rig restores its own field of view
  }
  private find(): { id: string; name: string; q: number } | null {
    const g = this.g, c = g.camera, f = c.getWorldDirection(new THREE.Vector3()), v = new THREE.Vector3(), half = (c.fov * Math.PI) / 360;
    const all: { id: string; name: string; q: number; x: number; y: number; z: number; r: number }[] = [];
    const clear = (tx: number, ty: number, tz: number, r: number) => { const c = g.camera.position; let n = 0; for (const [q, u] of [[0, 0], [-0.5, 0.2], [0.5, 0.2], [0, 0.7], [0, -0.3]]) { const ex = tx + Math.cos(g.rig.yaw) * q * r - c.x, ey = ty + u * Math.min(r, 6) - c.y, ez = tz - Math.sin(g.rig.yaw) * q * r - c.z, L = Math.hypot(ex, ez) || 1, far = Math.max(0.5, L - r); if (g.surf.raycast(c.x, c.z, ex / L, ez / L, far, c.y, ey / L) >= far - 0.3 && !g.veg.hides(c.x, c.y, c.z, ex / L, ey / L, ez / L, far)) n++; } return n / 5; };
    const test = (id: string, name: string, x: number, y: number, z: number, near: number, far: number, bonus: number) => {
      const d = v.set(x, y, z).sub(c.position).length();
      if (d > far || d < near) return;
      const a = f.angleTo(v.normalize());
      if (a > half * 1.1) return;
      const q = (1 - a / (half * 1.1)) * 0.55 + (1 - Math.abs(d / far - 0.3)) * 0.3 + bonus;
      all.push({ id, name, q, x, y, z, r: id.startsWith('place') ? Math.max(4, near * 0.5) : 0.4 });
    };
    for (const a of g.wild.list) if (a.mesh.visible) test(`animal:${a.kind}`, { dog: 'Dog', cat: 'Cat', deer: 'Roe deer', pigeon: 'Pigeons', duck: 'Mallards', swan: 'Swans', stork: 'White stork', horse: 'Horse' }[a.kind], a.pos.x, a.pos.y + 0.5, a.pos.z, 2, 42 * this.zoom, a.kind === 'deer' || a.kind === 'stork' ? 0.35 : 0.12);
    for (const l of LANDMARKS) if (l.photo) test(`place:${l.id}`, l.name, l.x, g.map.height(l.x, l.z) + (l.id === 'viaduct' ? 9 : 5), l.z, l.r * 0.35, l.r * 5 + 160, 0.2);
    for (const a of g.crowd.list) test('people', 'Street portrait', a.pos.x, a.pos.y + 1.4, a.pos.z, 1.2, 9 * this.zoom, 0);
    for (const t of g.traffic.trains) if (t.head) test('train', 'Passing train', t.head.x, g.map.height(t.head.x, t.head.z) + 2, t.head.z, 8, 220, 0.3);
    // the best subject that is really in view: walls and trees in front of it cost points
    let b: { id: string; name: string; q: number } | null = null;
    for (const a of all.sort((p, q) => q.q - p.q).slice(0, 5)) { const v = clear(a.x, a.y, a.z, a.r), q = a.q * (0.35 + 0.65 * v); if (v > 0.15 && (!b || q > b.q)) b = { id: a.id, name: a.name, q }; }
    return b;
  }
  private photographing(dt: number) {
    const g = this.g, inp = g.input, max = g.life.count('fenykep') ? 5 : 2.4;
    if (inp.hit('photo') || inp.hit('sit') || inp.hit('vehicle')) return this.camera(false);
    this.zoom = clamp(this.zoom * Math.pow(1.13, -inp.wheel) * (1 + inp.move.y * dt * 1.4), 1, max);
    g.rig.zoom = 1 / this.zoom;
    g.camera.fov = 58 / this.zoom;
    g.camera.updateProjectionMatrix();
    if (--this.look <= 0) (this.look = 6), (this.subject = this.find());
    const s = this.subject, gold = g.sky.elevation > 0 && g.sky.elevation < 12;
    g.hud.setFinder(`${s ? s.name : 'No clear subject'}${gold ? ', golden light' : ''}    ${this.zoom.toFixed(1)}×    click or E takes the photo, wheel zooms, C puts the camera away`);
    if (inp.mouseHit || inp.hit('interact')) g.shoot = (img) => this.taken(img);
  }
  private taken(img: string) {
    const g = this.g, s = this.subject, S = g.S;
    g.hud.flash();
    g.audio?.ui('shutter');
    g.life.stat('photos');
    if (!s) return g.hud.toast('A nice memory, but the agency wants a clear subject in plain view.', 'info');
    const e = g.sky.elevation, light = e > 0 && e < 12 ? 0.28 : e < 0 ? 0.05 : g.wx.fog > 0.3 ? 0.18 : 0.12, score = Math.round(clamp(s.q * 0.75 + light, 0.1, 1) * 100), old = S.photos.find((p) => p.id === s.id), pro = g.life.count('fenykep') ? 2 : 1;
    if (!old || score > old.score) {
      if (old) S.photos.splice(S.photos.indexOf(old), 1);
      S.photos.push({ id: s.id, day: S.day, score, img });
      const pay = Math.round(((old ? 12 * (score - old.score) : 1500 + score * 25) * pro) / 50) * 50;
      g.hud.toast(`${s.name}: ${score} points.${old ? ' Better than your last one.' : ''}`, 'good');
      if (pay) g.life.earn(pay, 'Photo agency');
    } else g.hud.toast(`${s.name}: ${score} points. Your best is ${old.score}.`, 'info');
    g.events.emit('photo', { id: s.id, score });
  }

  // ------------------------------------------------------------------ swimming
  private makeSwim() {
    const g = this.g, k = new Kit();
    for (const [lm, name] of [['pecato', 'Peca-tó bathing area'], ['biaito', 'Bia lake bathing area']] as [string, string][]) {
      const l = LANDMARKS.find((q) => q.id === lm)!, deep = (x: number, z: number) => { const w = g.water.level(x, z); return w !== null && w - g.map.height(x, z) > 0.9; };
      let best: { x: number; z: number; n: number } | null = null;
      for (const p of g.props.piers) {
        if (Math.hypot(p.x - l.x, p.z - l.z) > 620) continue;
        for (const d of [16, 22, 28]) { const x = p.x + Math.sin(p.a) * d, z = p.z + Math.cos(p.a) * d; let n = 0; for (let i = 0; i < 12; i++) if (deep(x + Math.sin(i / 1.9) * 15, z + Math.cos(i / 1.9) * 15)) n++; if (deep(x, z) && (!best || n > best.n)) best = { x, z, n }; }
      }
      if (!best) continue;
      const y = g.water.level(best.x, best.z)!, buoys: { x: number; z: number; lap: boolean }[] = [];
      for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, lap = i % 3 === 0; for (let r = 15; r > 4; r -= 1) { const x = best.x + Math.sin(a) * r, z = best.z + Math.cos(a) * r; if (!deep(x, z)) continue; buoys.push({ x, z, lap }); k.add(new THREE.SphereGeometry(lap ? 0.34 : 0.2, 12, 8), lap ? 0xd8412c : 0xf2efe6, new THREE.Matrix4().makeTranslation(x, y + 0.06, z)); break; } }
      this.areas.push({ x: best.x, z: best.z, y, name, buoys });
    }
    if (this.areas.length) { const m = k.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 })); g.scene.add(m); }
  }
  private swimming(dt: number) {
    const g = this.g, p = g.player.pos;
    if (!g.player.swimming) { this.outside = 0; if (this.lap && (this.lap.t += dt) > 8 && !this.lap.got.size) this.lap = null; return; }
    let ai = -1;
    this.areas.forEach((a, i) => { if (Math.hypot(a.x - p.x, a.z - p.z) < 20) ai = i; });
    if (ai < 0) { this.outside += dt; this.lap = null; if (this.outside > 4 && this.outside - dt <= 4) g.hud.toast('This is outside the bathing area. The marked ones are at Peca-tó and the Bia lake.', 'warn', 6000); g.life.feel(0, -0.002 * dt, -0.004 * dt); return; }
    this.outside = 0;
    g.life.feel(0, 0, 0.004 * dt);
    const A = this.areas[ai], laps = A.buoys.map((b, i) => (b.lap ? i : -1)).filter((i) => i >= 0);
    if (!this.lap || this.lap.a !== ai) this.lap = { a: ai, got: new Set(), t: 0 };
    const L = this.lap;
    if (L.got.size) L.t += dt;
    for (const i of laps) if (!L.got.has(i) && Math.hypot(A.buoys[i].x - p.x, A.buoys[i].z - p.z) < 1.9) {
      if (!L.got.size) L.t = 0;
      L.got.add(i);
      g.audio?.ui('bell');
      if (L.got.size === laps.length) {
        const t = Math.round(L.t * 10) / 10, rec = this.record('swim', t, false);
        this.lap = null;
        g.life.stat('swim');
        g.S.stats.fitness = Math.min(100, (g.S.stats.fitness ?? 0) + 3);
        g.hud.banner(`Swim lap in ${t} s`, rec ? 'New personal best.' : 'All red buoys touched.', 'k', 3600);
        g.events.emit('swim', t);
      } else g.hud.toast(`Red buoy ${L.got.size} of ${laps.length}`, 'info', 1800);
    }
  }

  // ------------------------------------------------------------------ hidden stone bees
  private makeBees() {
    const g = this.g, k = new Kit(), s = (x: number, y: number, z: number, a: number, b: number, c: number, col: number, rz = 0) => k.add(new THREE.SphereGeometry(1, 12, 9), col, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rz)), new THREE.Vector3(a, b, c)));
    k.cyl(0, 0.08, 0, 0.16, 0.2, 0.16, 0xb8b0a0, 10);
    s(0, 0.33, -0.05, 0.12, 0.11, 0.17, 0xe0a92c); s(0, 0.33, -0.1, 0.124, 0.114, 0.03, 0x3a2c1c); s(0, 0.33, 0, 0.122, 0.112, 0.03, 0x3a2c1c); s(0, 0.35, 0.14, 0.08, 0.08, 0.08, 0x3a2c1c); s(0.13, 0.44, -0.04, 0.13, 0.015, 0.07, 0xf2ecd8, 0.5); s(-0.13, 0.44, -0.04, 0.13, 0.015, 0.07, 0xf2ecd8, -0.5);
    const geo = k.geo(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0x5a3c08, emissiveIntensity: 0.7 });
    LANDMARKS.forEach((l, i) => {
      for (let t = 0; t < 60; t++) {
        const a = hash2(i, t, 5) * 6.283, d = Math.min(l.r, 60) * (0.35 + hash2(i, t, 9) * 0.75), q = { x: l.x + Math.sin(a) * d, z: l.z + Math.cos(a) * d };
        if (g.water.level(q.x, q.z) !== null || g.idx.buildingGap(q.x, q.z, 3) < 1.2 || g.idx.roadGap(q.x, q.z, 4) < 1) continue;
        const y = g.map.height(q.x, q.z), n = g.map.normal(q.x, q.z);
        if (n.y < 0.86) continue;
        const o = { ...q };
        if (g.surf.resolve(o, 0.6, y + 0.1, y + 1.4)) continue;
        const m = new THREE.Mesh(geo, mat);
        m.position.set(q.x, y, q.z);
        m.castShadow = true;
        g.scene.add(m);
        this.bees.push({ id: `bee:${l.id}`, ...q, y, near: l.name, m });
        break;
      }
    });
  }
  refreshBees() { for (const b of this.bees) b.m.visible = !this.g.S.coll.includes(b.id); }
  private takeBee(b: Play['bees'][number]) {
    const g = this.g, S = g.S;
    S.coll.push(b.id);
    b.m.visible = false;
    g.player.ch.play('pick', 0.9);
    g.audio?.ui('good');
    const n = S.coll.length, all = this.bees.length;
    g.life.earn(n === all ? 250000 : n % 8 === 0 ? 40000 : 5000, n === all ? 'All stone bees found!' : `Stone bee ${n} of ${all}`);
    g.events.emit('bee', n);
  }
  hint(): { x: number; z: number; text: string } | null {
    const g = this.g, w = g.worldPos(), l = this.bees.filter((b) => !g.S.coll.includes(b.id)).sort((a, b) => Math.hypot(a.x - w.x, a.z - w.z) - Math.hypot(b.x - w.x, b.z - w.z));
    return l.length ? { x: l[0].x, z: l[0].z, text: `someone hides little stone bees all over town. I saw one near ${l[0].near}.` } : null;
  }

  // ------------------------------------------------------------------ per frame
  private discT = 0;
  private update(dt: number) {
    const g = this.g, p = g.player;
    if (this.f) this.fishing(dt);
    else if (this.pen) this.penalties(dt);
    else if (this.hoop) this.hoops(dt);
    else if (this.photo) this.photographing(dt);
    else if (g.input.hit('photo') && p.mode === 'foot') this.camera(true);
    if (!g.indoor.inside) this.swimming(dt);
    for (const b of this.balls) { b.update(dt); this.dribble(b); }
    const cb = g.crowd.ball;
    if (cb) this.dribble(cb);
    this.discT -= dt;
    if (this.discT <= 0 && !g.indoor.inside && !g.races?.on && !this.busy) {
      this.discT = 0.5;
      for (const b of this.bees) if (b.m.visible) b.m.rotation.y += 0.02;
      for (const l of LANDMARKS) if (!g.S.found.includes(l.id) && Math.hypot(l.x - p.pos.x, l.z - p.pos.z) < l.r) {
        g.S.found.push(l.id);
        g.hud.banner(l.hu, l.info, l.view ? 'k' : 's', 7000);
        g.life.earn(2000, `Discovered ${l.name}`, true);
        g.life.feel(0, 0, 0.06);
        g.audio?.ui('discover');
        g.events.emit('found', l.id);
        break;
      }
    }
  }
  private dribble(b: Ball) {
    const p = this.g.player;
    if (p.mode !== 'foot' || p.speed < 0.4 || b.held) return;
    const dx = b.pos.x - p.pos.x, dz = b.pos.z - p.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.62 || b.pos.y - p.pos.y > 0.9 || dx * Math.sin(p.heading) + dz * Math.cos(p.heading) < 0 || performance.now() - b.lastKick < 160) return;
    const shot = p.speed > 5;
    if (shot) (p.ch.play('kick', 0.5), this.g.audio?.ui('kick'));
    b.kick(Math.sin(p.heading) + dx * 0.4, Math.cos(p.heading) + dz * 0.4, shot ? 15 : p.speed * 1.25 + 1.1, shot ? 0.3 : 0.03);
  }
  private markers(): Marker[] {
    return [];
  }
  track(): Track | null { return null; }
}
