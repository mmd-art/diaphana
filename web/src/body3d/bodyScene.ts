// The particle heart, ported from setup3d in prototype/index.html and restyled per docs/DESIGN.md
// section 8: every group is drawn as dark points on the light field; a marked group turns into a
// solid mesh in its mark colour with a pulsing glow, and the camera swings round to frame it.
import {
  Box3, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh,
  MeshStandardMaterial, PerspectiveCamera, Points, Raycaster, Scene, ShaderMaterial, Sphere,
  Vector2, Vector3, WebGLRenderer, type BufferGeometry,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { HeartModel } from "./heartModel";
import type { GroupId } from "./parts";

export type MarkKind = "damaged" | "important" | "info";

// Mark colours from docs/DESIGN.md section 4; chrome never uses them.
export const MARK_COLOR: Record<MarkKind, string> = { damaged: "#e23d2d", important: "#f5b82e", info: "#3b5bdb" };
const INK = new Color("#121317");

// The ventricle wall wraps the chambers; taps go through it to what is inside, like the prototype's X-ray.
const SHELL = new Set<GroupId>(["muscle"]);
const HOME_POSITION = new Vector3(1.0, 0.45, 5.6); // prototype HOME.body
const FOV = 32;
const MOVE_MS = 1400; // camera moves 900-1800 ms (DESIGN.md section 7)
const IDLE_MS = 4000;

const POINT_VERT = /* glsl */ `
uniform float uSize;
varying float vDepth;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vDepth = -mv.z;
  gl_PointSize = uSize * (4.0 / -mv.z);
}`;
const POINT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uNear;
uniform float uFar;
varying float vDepth;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = dot(c, c);
  if (d > 0.25) discard;
  float fade = 1.0 - 0.8 * smoothstep(uNear, uFar, vDepth);
  gl_FragColor = vec4(uColor, uOpacity * fade * smoothstep(0.25, 0.12, d));
}`;
const GLOW_VERT = /* glsl */ `
varying float vRim;
void main() {
  vec4 mv = modelViewMatrix * vec4(position + normal * 0.012, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying float vRim;
void main() { gl_FragColor = vec4(uColor, pow(vRim, 2.2) * uStrength); }`;

interface Part {
  id: GroupId;
  root: Group;
  points: Points<BufferGeometry, ShaderMaterial>[];
  solid: Mesh<BufferGeometry, MeshStandardMaterial>[];
  glow: Mesh<BufferGeometry, ShaderMaterial>[];
  centre: Vector3;
  sphere: Sphere;
  kind: MarkKind | null;
}

export interface SceneTap { id: GroupId }

interface Move { from: Vector3; to: Vector3; fromTarget: Vector3; toTarget: Vector3; start: number }

export class BodyScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.05, 60);
  private controls: OrbitControls;
  private parts = new Map<GroupId, Part>();
  private raycaster = new Raycaster();
  private ndc = new Vector2();
  private still: boolean;
  private frame = 0;
  private appearAt = 0;
  private move: Move | null = null;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private down: { x: number; y: number } | null = null;
  private hover: GroupId | null = null;
  private resizeObserver: ResizeObserver;
  private tmp = new Vector3();

  constructor(
    private canvas: HTMLCanvasElement,
    private host: HTMLElement,
    private onTap: (tap: SceneTap | null) => void,
    private onFrame: (project: (id: GroupId) => { x: number; y: number } | null) => void,
  ) {
    this.still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.camera.position.copy(HOME_POSITION);
    this.scene.add(new HemisphereLight(0xffffff, 0x8a7fa6, 1.1));
    const key = new DirectionalLight(0xffffff, 1.4);
    key.position.set(2.5, 3, 4);
    this.scene.add(key);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 9;
    this.controls.autoRotateSpeed = 0.7;
    this.controls.autoRotate = !this.still;
    this.controls.addEventListener("start", this.onControlStart);
    this.controls.addEventListener("end", this.onControlEnd);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(host);
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  setModel(model: HeartModel): void {
    for (const g of model.groups) {
      const root = new Group();
      const part: Part = { id: g.id, root, points: [], solid: [], glow: [], centre: new Vector3(), sphere: new Sphere(), kind: null };
      for (const geo of g.geometries) {
        const pointMat = new ShaderMaterial({
          vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, transparent: true, depthWrite: false,
          uniforms: { uSize: { value: 2.2 }, uColor: { value: INK.clone() }, uOpacity: { value: 0 }, uNear: { value: 4 }, uFar: { value: 7 } },
        });
        const points = new Points(geo, pointMat);
        points.userData.part = g.id;
        const solid = new Mesh(geo, new MeshStandardMaterial({ color: MARK_COLOR.damaged, roughness: 0.5, metalness: 0.05, side: DoubleSide }));
        solid.userData.part = g.id;
        solid.visible = false; // raycasting ignores visibility, so hidden solids still take taps
        const glow = new Mesh(geo, new ShaderMaterial({
          vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false,
          uniforms: { uColor: { value: new Color(MARK_COLOR.damaged) }, uStrength: { value: 0 } },
        }));
        glow.visible = false;
        root.add(points, solid, glow);
        part.points.push(points);
        part.solid.push(solid);
        part.glow.push(glow);
      }
      const box = new Box3().setFromObject(root);
      box.getCenter(part.centre);
      box.getBoundingSphere(part.sphere);
      this.scene.add(root);
      this.parts.set(g.id, part);
    }
    this.appearAt = performance.now();
  }

  /** Marks replace the previous set; the camera frames the union, or goes home when it is empty. */
  setMarks(marks: ReadonlyMap<GroupId, MarkKind>): void {
    for (const part of this.parts.values()) {
      const kind = marks.get(part.id) ?? null;
      part.kind = kind;
      for (const m of part.solid) {
        m.visible = kind !== null;
        if (kind) {
          m.material.color.set(MARK_COLOR[kind]);
          m.material.emissive.set(MARK_COLOR[kind]);
        }
      }
      for (const g of part.glow) {
        g.visible = kind !== null;
        if (kind) g.material.uniforms.uColor.value.set(MARK_COLOR[kind]);
      }
      for (const p of part.points) p.visible = kind === null;
    }
    this.frameMarked();
  }

  /** Back to the home view; the marks stay. */
  reset(): void {
    this.flyTo(HOME_POSITION.clone(), new Vector3());
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.idle);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerleave", this.onPointerLeave);
    this.controls.dispose();
    const geometries = new Set<BufferGeometry>();
    for (const part of this.parts.values()) {
      for (const o of [...part.points, ...part.solid, ...part.glow]) {
        geometries.add(o.geometry);
        o.material.dispose();
      }
    }
    geometries.forEach((g) => g.dispose());
    this.renderer.dispose();
  }

  private frameMarked(): void {
    const marked = [...this.parts.values()].filter((p) => p.kind);
    if (!marked.length) return this.reset();
    const box = new Box3();
    for (const p of marked) box.union(new Box3().setFromObject(p.root));
    const sphere = box.getBoundingSphere(new Sphere());
    const dist = Math.max(1.4, (sphere.radius / Math.sin((FOV * Math.PI) / 360)) * 1.35);
    // Look from the side the parts sit on, so the wall in front of them is not in the way.
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (sphere.center.length() > 0.15) dir.lerp(sphere.center.clone().normalize(), 0.65).normalize();
    this.flyTo(sphere.center.clone().addScaledVector(dir, dist), sphere.center.clone());
  }

  private flyTo(position: Vector3, target: Vector3): void {
    if (this.still) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.move = null;
      return;
    }
    this.move = { from: this.camera.position.clone(), to: position, fromTarget: this.controls.target.clone(), toTarget: target, start: performance.now() };
    this.controls.autoRotate = false;
  }

  private resize = (): void => {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private onControlStart = (): void => {
    clearTimeout(this.idle);
    this.move = null;
    this.controls.autoRotate = false;
  };

  private onControlEnd = (): void => {
    clearTimeout(this.idle);
    if (!this.still) this.idle = setTimeout(() => { this.controls.autoRotate = true; }, IDLE_MS);
  };

  private pick(e: PointerEvent): GroupId | null {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const solids = [...this.parts.values()].flatMap((p) => p.solid);
    let first: GroupId | null = null;
    for (const hit of this.raycaster.intersectObjects(solids, false)) {
      const id = hit.object.userData.part as GroupId;
      first ??= id;
      if (!SHELL.has(id)) return id;
    }
    return first;
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.down) return;
    const moved = Math.abs(e.clientX - this.down.x) + Math.abs(e.clientY - this.down.y);
    this.down = null;
    if (moved > 6) return; // a drag rotates; only a still press is a tap
    const id = this.pick(e);
    this.onTap(id ? { id } : null);
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.down || e.pointerType === "touch") return;
    this.hover = this.pick(e);
    this.canvas.style.cursor = this.hover ? "pointer" : "";
  };

  private onPointerLeave = (): void => {
    this.hover = null;
    this.canvas.style.cursor = "";
  };

  private tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    if (this.move) {
      const t = Math.min(1, (now - this.move.start) / MOVE_MS);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.camera.position.lerpVectors(this.move.from, this.move.to, e);
      this.controls.target.lerpVectors(this.move.fromTarget, this.move.toTarget, e);
      if (t === 1) {
        this.move = null;
        this.onControlEnd();
      }
    }
    this.controls.update();

    const anyMarked = [...this.parts.values()].some((p) => p.kind);
    const dist = this.camera.position.distanceTo(this.controls.target);
    const pulse = this.still ? 0.6 : 0.5 + 0.5 * Math.sin((now / 1000) * 3.2);
    let index = 0;
    for (const part of this.parts.values()) {
      // Groups appear one after another, like the prototype's 70 ms stagger.
      const a = this.still ? 1 : Math.max(0, Math.min(1, (now - this.appearAt - index * 70) / 600));
      index++;
      const base = anyMarked ? 0.2 : 0.55; // with a mark, everything else steps back to faint particles
      const opacity = a * (part.id === this.hover ? Math.min(1, base + 0.35) : base);
      for (const p of part.points) {
        const u = p.material.uniforms;
        u.uOpacity.value = opacity;
        u.uNear.value = dist - 0.6;
        u.uFar.value = dist + 1.2;
      }
      if (part.kind) {
        for (const m of part.solid) m.material.emissiveIntensity = 0.15 + 0.35 * pulse;
        for (const g of part.glow) g.material.uniforms.uStrength.value = 0.35 + 0.5 * pulse;
      }
    }
    this.renderer.render(this.scene, this.camera);

    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    this.onFrame((id) => {
      const part = this.parts.get(id);
      if (!part) return null;
      this.tmp.copy(part.centre).project(this.camera);
      if (this.tmp.z > 1) return null;
      return { x: ((this.tmp.x + 1) / 2) * w, y: ((1 - this.tmp.y) / 2) * h };
    });
  };
}
