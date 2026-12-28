import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Mesh as Tri } from '../core/mesh';
import { add, len, mul, sub, unit, type Vec3 } from '../core/types';

export type Preset = 'back' | 'side' | 'head' | 'needle';
const v3 = (p: Vec3) => new THREE.Vector3(...p);

/** Cảnh 3D trong hệ LPS; trục lên của máy ảnh = phía lưng, tức bệnh nhân nằm sấp. */
export class Scene3D {
  private r: THREE.WebGLRenderer; private s = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(32, 1, 1, 6000); private ctl: OrbitControls;
  private body = new THREE.Group(); private stones = new THREE.Group(); private plan = new THREE.Group(); private organs = new THREE.Group(); private patch = new THREE.Group();
  private skinMat = new THREE.MeshPhongMaterial({ color: 0xe0b49a, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, shininess: 8 });
  private queued = false; private center: Vec3 = [0, 0, 0]; private size: Vec3 = [300, 200, 300];
  constructor(readonly canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.s.background = new THREE.Color(0x0c2321);
    this.cam.up.set(0, 1, 0);
    this.ctl = new OrbitControls(this.cam, canvas); this.ctl.addEventListener('change', () => this.render()); this.ctl.maxPolarAngle = Math.PI;
    this.s.add(new THREE.HemisphereLight(0xffffff, 0x456360, 1.1)); const l = new THREE.DirectionalLight(0xffffff, 1.5); this.cam.add(l); l.position.set(0.4, 0.8, 1); this.s.add(this.cam, this.body, this.organs, this.patch, this.stones, this.plan);
    new ResizeObserver(() => this.render()).observe(canvas);
  }
  render() { if (this.queued) return; this.queued = true; requestAnimationFrame(() => { this.queued = false; this.now(); }); }
  now() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.r.setPixelRatio(Math.min(2, devicePixelRatio)); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.r.render(this.s, this.cam);
  }
  private clear(g: THREE.Group) { g.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); if (m.material && m.material !== this.skinMat) (m.material as THREE.Material).dispose(); }); g.clear(); }
  private tri(m: Tri, mat: THREE.Material) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); g.setIndex(new THREE.BufferAttribute(m.indices, 1)); g.computeVertexNormals(); return new THREE.Mesh(g, mat); }
  private label(text: string, p: Vec3, color = '#d9f2ef', size = 22) {
    const c = document.createElement('canvas'), g = c.getContext('2d')!; g.font = '600 44px "Be Vietnam Pro", sans-serif'; c.width = g.measureText(text).width + 16; c.height = 60;
    g.font = '600 44px "Be Vietnam Pro", sans-serif'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = '#0c2321'; g.strokeText(text, 8, 32); g.fillStyle = color; g.fillText(text, 8, 32);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); s.position.copy(v3(p)); s.scale.set((size * c.width) / 60, size, 1); s.renderOrder = 10; return s;
  }
  /** Vẽ sau lớp da trong suốt để màu không bị da phủ mờ. */
  private front<T extends THREE.Object3D>(o: T): T { o.renderOrder = 6; return o; }
  setBody(skin: Tri, bone: Tri, lo: Vec3, hi: Vec3) {
    this.clear(this.body); this.center = mul(add(lo, hi), 0.5); this.size = sub(hi, lo);
    const b = this.tri(bone, new THREE.MeshPhongMaterial({ color: 0xf0e7d2, shininess: 12, side: THREE.DoubleSide })), k = this.tri(skin, this.skinMat); k.renderOrder = 5;
    const c = this.center; this.body.add(b, k, this.label('Đầu', [c[0], c[1], hi[2] + 8]), this.label('Chân', [c[0], c[1], lo[2] - 8]), this.label('Phải', [lo[0] + 8, c[1], c[2]]), this.label('Trái', [hi[0] - 8, c[1], c[2]]));
    this.view('back');
  }
  setOrgans(list: { mesh: Tri; color: string; opacity: number }[]) {
    this.clear(this.organs); for (const o of list) { const m = this.tri(o.mesh, new THREE.MeshPhongMaterial({ color: o.color, transparent: true, opacity: o.opacity, depthWrite: false, side: THREE.DoubleSide, shininess: 20 })); m.renderOrder = 3; this.organs.add(m); } this.render();
  }
  showOrgans(on: boolean) { this.organs.visible = on; this.render(); }
  /** Vùng da tương ứng với các hướng kim đã quét: màu theo dung sai, xám là hướng bị loại. */
  setPatch(p: { positions: Float32Array; colors: Float32Array; indices: Uint32Array } | null) {
    this.clear(this.patch); if (p) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3)); g.setAttribute('color', new THREE.BufferAttribute(p.colors, 4)); g.setIndex(new THREE.BufferAttribute(p.indices, 1)); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false })); m.renderOrder = 5.5; this.patch.add(m); } this.render();
  }
  setSkin(opacity: number) { this.skinMat.opacity = opacity; this.skinMat.visible = opacity > 0.01; this.render(); }
  setStones(list: { mesh: Tri; color: string }[]) { this.clear(this.stones); for (const s of list) this.stones.add(this.front(this.tri(s.mesh, new THREE.MeshPhongMaterial({ color: s.color, emissive: s.color, emissiveIntensity: 0.25, shininess: 40, side: THREE.DoubleSide, transparent: true })))); this.render(); }
  setPlan(needle: { entry: Vec3; target: Vec3; shifted: Vec3 | null } | null, marks: { p: Vec3; color: string; text: string }[]) {
    this.clear(this.plan);
    const ball = (p: Vec3, r: number, color: string, top = false) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshPhongMaterial({ color, depthTest: !top })); m.position.copy(v3(p)); if (top) m.renderOrder = 8; this.plan.add(m); };
    const rod = (a: Vec3, b: Vec3, r: number, color: string) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len(sub(a, b)), 14), new THREE.MeshPhongMaterial({ color, emissive: color, emissiveIntensity: 0.3, shininess: 60, transparent: true })); this.front(m); m.position.copy(v3(mul(add(a, b), 0.5))); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v3(unit(sub(a, b)))); this.plan.add(m); };
    for (const m of marks) { ball(m.p, 3, m.color, true); this.plan.add(this.label(m.text, add(m.p, [0, 6, 11]), m.color, 11)); }
    if (needle) {
      const o = unit(sub(needle.entry, needle.target)); rod(add(needle.entry, mul(o, 90)), needle.target, 1.1, '#ffe14d'); rod(add(needle.entry, mul(o, 108)), add(needle.entry, mul(o, 90)), 4, '#ff7d5c');
      const ring = new THREE.Mesh(new THREE.TorusGeometry(7, 1.1, 10, 36), new THREE.MeshBasicMaterial({ color: '#ffe14d', depthTest: false })); ring.renderOrder = 9; ring.position.copy(v3(needle.entry)); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v3(o)); this.plan.add(ring);
      if (needle.shifted) { const g = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff9ad5', wireframe: true, depthTest: false })); g.position.copy(v3(needle.shifted)); this.plan.add(g); }
    }
    this.last = needle; this.render();
  }
  private last: { entry: Vec3; target: Vec3 } | null = null;
  view(p: Preset, side: 'R' | 'L' = 'R') {
    const c = this.last ? this.last.target : this.center, s = side === 'R' ? -1 : 1, asp = (this.canvas.clientWidth || 1) / (this.canvas.clientHeight || 1), tan = Math.tan((16 * Math.PI) / 180);
    const [w, h] = p === 'back' ? [this.size[0], this.size[2]] : p === 'needle' ? [190, 190] : p === 'head' ? [this.size[0], this.size[1]] : [Math.hypot(this.size[2], this.size[0] * 0.5), this.size[1] * 1.2];
    const d = (Math.max(h, w / asp) * 0.56) / tan + (p === 'needle' ? 60 : this.size[1] / 2);
    // 'back': nhìn từ trên xuống lưng, đầu bệnh nhân ở phía trên hình.
    const dir: Vec3 = p === 'back' ? [0, 1, -0.0015] : p === 'side' ? unit([s, 0.75, -0.2]) : p === 'head' ? unit([0, 0.35, 1]) : this.last ? unit(sub(this.last.entry, this.last.target)) : [0, 1, -0.0015];
    const t = p === 'needle' ? c : this.center; this.ctl.target.copy(v3(t)); this.cam.position.copy(v3(add(t, mul(dir, d)))); this.ctl.update(); this.render();
  }
  snapshot(w: number, h: number): string {
    const pr = this.r.getPixelRatio(); this.r.setPixelRatio(1); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.r.render(this.s, this.cam);
    const u = this.canvas.toDataURL('image/jpeg', 0.9); this.r.setPixelRatio(pr); this.now(); return u;
  }
}
