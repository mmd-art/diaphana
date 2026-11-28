// The body of the stage. It opens as particles that fly in from a tall column and settle on the skin
// (frontend_references/17-19), then turns into the solid atlas body, which stays for the rest of the visit:
// it can be turned, zoomed and tapped. On a region the camera flies in, the body steps back, the detailed
// pack of that region takes its place and the marked structures glow. The fly-in and its opacity rules are
// the ones of web/src/body3d/focus.js (F13-to-3D lane), moved into the stage's own scene.
import {
  ACESFilmicToneMapping, Box3, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight,
  DoubleSide, HemisphereLight, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, PerspectiveCamera, Points, type PointLight,
  Raycaster, Scene, ShaderMaterial, Sphere, Vector2, Vector3, WebGLRenderer, type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { SYSTEM_LOOK, type PackId, type Region } from "./atlas";
import type { BodyPack } from "./bodyPack";
import type { FullBody } from "./fullBody";
import { pullApart, type ApartPiece } from "./apart";
import { viewDirection, type ViewAngle } from "./cameraView";
import { focusPose } from "./focusPose";
import { MOTIONS, jointSide, motionFrame, motionSeconds, type JointSide, type MotionFrame, type MotionName } from "./motions";
import { bodyOpacity, frameMarks, glide, isInner, kneeOpacity, swapShares } from "./visibility";
import { AtlasShin } from "./kneeDrag/AtlasShin";
import type { KneeMode, Pose as ShinPose } from "./kneeDrag/drag";
import { fractureMeshes } from "./tibia/meshes";
import type { TibiaModel } from "./tibia/model";
import { Implants } from "./implantMeshes";
import type { ImplantAsk } from "./implants";
import { ASSEMBLE_SECONDS, DELAY_SHARE, bodyFlight, columnOf, dust, dustBehind, mulberry32, type Column } from "./particles";

/** How the doctor marked a structure: the problem itself, or a part worth pointing at (docs/CONTRACTS.md). */
export type MarkKind = "damaged" | "important";
export interface Picked { pack: PackId; id: string }

const FOV = 30;
const SEED = 20261128;
const DUST_POINTS = 900;
/** Specks behind the body, across the middle of the field. */
const DUST_BEHIND = 420;
/** How strongly the dust shows: quiet, but there. On the light field it is ink, not light, and needs more than light did. */
const DUST_OPACITY = 0.9;
const FADE_SECONDS = 0.32; // reduced motion: a fade the length of a UI entrance, no flight
const SOLID_SECONDS = 0.7; // the particles dissolve away as the solid body comes up, and are gone for good
const FLIGHT_SECONDS = 1.5; // camera moves take 900-1800 ms (docs/FRONTEND.md 4)
/** Seconds a structure takes to fade or change colour: nothing on the stage snaps. */
const FADE = 0.4;
/** A region fills this share of the canvas height, and at most this share of the free width between the panels. */
const REGION_TALL = 0.78;
const REGION_WIDE = 0.85;
/** Seconds the full-detail body takes to stand where the light one stood. */
const SWAP_SECONDS = 0.4;
/** Seconds the region takes to follow the pull-apart slider from one end to the other. */
const APART_SECONDS = 0.5;
/** The strength of the lamp in the room environment, as in the atlas viewer (see the constructor). */
const ROOM_LAMP = 5;
/** The idle sway: the body turns about 20 degrees to each side of where it faces, very slowly. */
const SWAY = 0.35;
/** Seconds for one full sway, there and back. */
const SWAY_SECONDS = 36;
/** Seconds of rest after a drag or a hover before the sway picks up again. */
const SWAY_REST = 1.5;

// 3D simplex noise by Ian McEwan and Stefan Gustavson (Ashima Arts, MIT licence), github.com/ashima/webgl-noise (R5).
const SNOISE = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}`;

// position is where the point belongs (the target); aFrom is where it flies in from.
const VERT = /* glsl */ `
${SNOISE}
attribute vec3 aFrom;
attribute float aDelay;
attribute float aSeed;
uniform float uProgress;
uniform float uTime;
uniform float uSize;
uniform float uDrift;
uniform float uRefDepth;
uniform float uOpacity;
uniform vec3 uColor;
varying vec3 vColor;
varying float vAlpha;
// easeOutQuint is cubic-bezier(.22,1,.36,1)
float enter(float x) { float t = clamp(x, 0.0, 1.0); return 1.0 - pow(1.0 - t, 5.0); }
void main() {
  vec3 to = position;
  float alpha = uOpacity;
  float size = uSize * mix(0.75, 1.25, aSeed);
#ifdef DUST
  vec3 p = to + 0.04 * vec3(snoise(to * 0.7 + uTime * 0.03), snoise(to * 0.7 + 31.0 + uTime * 0.03), 0.0) * uDrift;
  alpha *= mix(0.35, 1.0, aSeed);
#else
  float local = (uProgress - aDelay * ${DELAY_SHARE.toFixed(6)}) / ${(1 - DELAY_SHARE).toFixed(6)};
  float e = enter(local);
  vec3 p = mix(aFrom, to, e);
  // Nothing shows before a point leaves: frame one of the assemble is empty.
  alpha *= smoothstep(0.0, 0.18, local);
  // A slow idle drift of +-0.003 m; in flight the same noise loosens the cloud.
  vec3 q = to * 7.0 + uTime * 0.11;
  float sway = 0.003 + 0.05 * 4.0 * e * (1.0 - e);
  p += uDrift * sway * vec3(snoise(q), snoise(q + 17.0), snoise(q + 41.0));
#endif
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float depth = -mv.z;
#ifdef DUST
  // Dust is the same quiet speck from wherever the camera stands: it does not swell when the camera goes in
  // on a region, as a point of the body does.
  alpha *= 0.42;
  gl_PointSize = size;
#else
  // Alpha by depth: the side facing the camera is brighter than the far side.
  alpha *= mix(1.0, 0.42, smoothstep(-0.12, 0.16, depth - uRefDepth));
  gl_PointSize = size * clamp(uRefDepth / depth, 0.6, 2.4);
#endif
  vColor = uColor;
  vAlpha = alpha;
}`;

const FRAG = /* glsl */ `
uniform float uSoft;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  gl_FragColor = vec4(vColor, vAlpha * pow(1.0 - d, uSoft));
}`;

function pointsMaterial(dustLayer: boolean, u: { size: number; opacity: number; soft: number; color?: Color }): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines: dustLayer ? { DUST: 1 } : {},
    uniforms: {
      uProgress: { value: 0 }, uTime: { value: 0 }, uDrift: { value: 1 }, uRefDepth: { value: 5 },
      uSize: { value: u.size }, uOpacity: { value: u.opacity }, uSoft: { value: u.soft },
      uColor: { value: u.color ?? new Color("#ffffff") },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // Plain blending in a colour of the palette: the field is light, and light added to light shows nothing.
  });
}

interface Layer { points: Points; material: ShaderMaterial; size: number; opacity: number; dust: boolean }
interface Pose { at: Vector3; look: Vector3 }
/** One mesh of a pack with what it looks like at rest. */
interface Piece { mesh: Mesh; material: MeshStandardMaterial; base: number; baseColor: Color; group: string; want: number; level: number; glow?: number; old?: Outgoing; home?: Vector3; fade?: Fade }
/** A whole system of the body drawn as one mesh: 2,126 structures would be 2,126 draw calls otherwise. */
interface SystemPiece { mesh: Mesh; material: MeshStandardMaterial; base: number; want: number; level: number; old?: Outgoing; fade?: Fade }
/** A piece on its way from one opacity to another: where it started, where it is going, and how far it has got (0 to 1). */
interface Fade { from: number; to: number; t: number }
/** The light mesh of a piece while the full-detail one takes its place. Both are drawn from the piece's one `level`. */
interface Outgoing { mesh: Mesh; material: MeshStandardMaterial }
/** The full-detail body on its way in: built, but not yet standing where the light one stands. */
interface Incoming { systems: Map<string, Mesh>; pieces: Map<string, Mesh>; parts: Map<string, { mesh: Mesh; group: string }>; warm: Mesh[]; warmed: Mesh | null }
/** How much of a system stays when a region matters: the body turns into a soft x-ray around it. */
const XRAY = 0.11;
/** How solid a bone stays while a treatment's shapes are drawn in it: enough to read as bone, see-through enough for what is inside. */
const IMPLANT_BONE = 0.5;

export class StageScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.01, 60);
  private readonly controls: OrbitControls;
  private readonly observer: ResizeObserver;
  private readonly layers: Layer[] = [];
  // "knee" holds every mesh of the detailed pack; "body" only the bones a detailed pack can replace.
  private readonly pieces: Record<PackId, Map<string, Piece>> = { body: new Map(), knee: new Map() };
  private readonly systems = new Map<string, SystemPiece>();
  /** Every structure of the body by name, for picking; they are not drawn themselves. */
  private readonly bodyParts = new Map<string, { mesh: Mesh; group: string }>();
  private incoming: Incoming | null = null;
  /** 0 to 1 while the full-detail body takes over; null when no swap is running. */
  private swapT: number | null = null;
  private detailed = false;
  /** Geometry of the light body, to let go of once the full one stands. */
  private outgoing: BufferGeometry[] = [];
  /** The only structures of the open region to show, and whether the rest goes altogether or stays as a trace. */
  private isolated: { ids: Set<string>; trace: boolean } | null = null;
  /** Structures shown as "healthy" or "yours" for a comparison: the red copy that fades over the intact one. */
  private readonly compare = new Map<string, { look: "healthy" | "yours"; fade: number; overlay: Mesh; material: MeshStandardMaterial; leaving: boolean }>();
  /** The shapes of a treatment in the open knee (implantMeshes.ts): built when first asked for, with the knee at rest. */
  private shin: AtlasShin | null = null;
  private wholeBody = false;
  onShinPose?: (pose: ShinPose) => void;

  frameShin(wide: boolean) {
    if (!this.region) return;
    this.wholeBody = wide;
    this.applyRegion();
    if (wide) { this.framed = false; this.fly(this.home, true); return; }
    const look = new Vector3().fromArray(this.region.position);
    const angle = new Vector3(Math.sign(this.region.scale[0]), .14, .35).normalize();
    const distance = this.region.scale[2] * Math.max(2.9, 3 / this.camera.aspect);
    this.framed = false;
    this.fly({look, at: look.clone().addScaledVector(angle, distance)}, false);
  }

  private displayImplants(): readonly ImplantAsk[] {
    if (this.shin?.mode === "graft" && !this.implantAsks.length) return [{id:"replacement", kind:"graft"}];
    return this.implantAsks;
  }

  setShin(mode: KneeMode | null) {
    if (!mode) {
      if (!this.shin) return;
      this.shin.dispose();
      this.shin = null;
      this.wholeBody = false;
    } else {
      const root = this.roots.knee, acl = this.pieces.knee.get("anterior_cruciate_ligament")?.mesh;
      if (!root || !acl || !this.zoomed || this.apartGoal > 0) return;
      if (!this.shin) {
        this.endMotion(false);
        this.implants ??= Implants.forKnee(root, id => this.pieces.knee.get(id)?.mesh);
        const lower = [...this.pieces.knee].filter(([id,p]) => jointSide(id,p.group) === "lower").map(([,p]) => p.mesh);
        this.shin = new AtlasShin(this.canvas,this.camera,this.controls,root,acl,lower,(pose,matrix) => {
          this.implants?.moveShin(matrix);
          this.onShinPose?.(pose);
        });
      }
      this.shin.setMode(mode);
    }
    this.implants?.set(this.displayImplants());
    this.applyRegion();
  }

  showShinMovement() { this.shin?.show(this.reduced); }

  /**
   * Plays how it happened in the open knee (D-032): from the front, where buckling inward is seen as what it is,
   * the whole knee gives way, the ACL tears and stays torn. `done` is called when the knee is back at rest.
   * Returns false, and calls nothing, while the knee is not open.
   */
  playInjury(done?: () => void): boolean {
    this.setShin("healthy");
    if (!this.shin || !this.region) return false;
    if (!this.reduced) {
      const look = new Vector3().fromArray(this.region.position);
      const front = new Vector3(Math.sign(this.region.scale[0]) * .22, .1, 1).normalize();
      this.framed = false;
      this.fly({look, at: look.clone().addScaledVector(front, this.region.scale[2] * Math.max(2.9, 3 / this.camera.aspect))}, false);
    }
    this.shin.showInjury(this.reduced, () => {
      // The drag that follows is seen from the side again.
      if (!this.reduced && this.shin) this.frameShin(false);
      done?.();
    });
    return true;
  }

  private fracture: { model: TibiaModel; art: ReturnType<typeof fractureMeshes> } | null = null;
  private implants: Implants | null = null;
  private implantAsks: ImplantAsk[] = [];
  /** Structures of the open region a treatment has taken away: gone whatever their mark says. */
  private gone = new Set<string>();
  /** A movement of the open region being played (motions.ts), and where the camera stood before it. */
  private motion: { name: MotionName; t: number; started: boolean; from: Pose | null } | null = null;
  private motionNow: MotionFrame | null = null;
  /** The region's structures at rest: each one's own matrix, and its parent's way into the world and back. */
  private motionPieces: { piece: Piece; side: JointSide; rest: Matrix4; out: Matrix4; back: Matrix4 }[] | null = null;
  /** The region is being pointed at from outside the scene (a row about it is under the pointer). */
  private nudged = false;
  /** How far the region is pulled apart, 0 to 1: where the slider stands, and where the scene has got to. */
  private apartGoal = 0;
  private apart = 0;
  /** The region's structures as they stand assembled, each with the way from the world into its own space. */
  private apartPieces: { piece: Piece; box: ApartPiece; toLocal: Matrix3 }[] | null = null;
  /** Where the camera stood when the pulling apart began; it goes back there. */
  private apartFrom: Pose | null = null;
  private zoomed = false;
  private free = 1;
  /** true while the camera stands where the scene put it for a region, not where someone moved it. */
  private framed = false;
  private glow: Mesh | null = null;
  /** Marks on the whole body, and the bones to keep around them (D-026). */
  private bodyMarks = new Map<string, MarkKind>();
  private bodyContext = new Set<string>();
  /** Single structures of the body drawn on their own while marks stand on it. */
  private readonly singles = new Map<string, { mesh: Mesh; material: MeshStandardMaterial; base: Color; want: number }>();
  private roots: Partial<Record<PackId, Object3D>> = {};
  private column: Column | null = null;
  private region: Region | null = null;
  private marks = new Map<string, MarkKind>();
  private hiddenGroups = new Set<string>();
  private only: Set<string> | null = null;
  /** Knee structures that stay although their group is hidden: the context the transcript route names. */
  private keep = new Set<string>();
  private hover: Picked | null = null;
  private colors: Record<MarkKind | "hover", Color> = { damaged: new Color("#e23d2d"), important: new Color("#3b5bdb"), hover: new Color("#c9d2ff") };
  /** The points that build the person, and the far dust; the layers hold these very objects, so a change shows at once. */
  private particle = { near: new Color("#5b47d6"), far: new Color("#8f7ff0") };
  private formed = false;
  private progress = 0;
  private opacity = 1;
  private solid = 0;
  private home: Pose = { at: new Vector3(0, 0.86, 5), look: new Vector3(0, 0.86, 0) };
  private flight: { from: Pose; to: Pose; t: number; seconds: number } | null = null;
  private atHome = true;
  private reduced: boolean;
  private time = 0;
  private last = 0;
  private raf = 0;
  private disposed = false;
  private refDepth = 5;
  private shift = 0;
  private shiftGoal = 0;
  private down: { x: number; y: number; at: number } | null = null;
  private lastHover = 0;
  private held = false;
  /** Seconds since the body was last dragged or hovered. */
  private rested = SWAY_REST;
  private swayClock = 0;
  private swayAngle = 0;
  /** 0 to 1: how far the body, the region and the floor have stepped aside, leaving only the dust (setAway). */
  private away = 0;
  private awayGoal = 0;
  private ground!: Mesh;
  private outline!: Mesh;
  /** The dust behind the body. It clears the outline's depth after itself, so the outline is only drawn while it is there. */
  private behind: Layer | null = null;
  /** Called after every frame, so labels can follow their structures without going through React state. */
  onFrame: (() => void) | null = null;
  /** A tap on a structure, or on nothing. */
  onPick: ((picked: Picked | null) => void) | null = null;
  /** The structure under the pointer, or none. */
  onHover: ((picked: Picked | null) => void) | null = null;
  /** Frames drawn, so a page can measure the frame rate. */
  frames = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly host: HTMLElement, reducedMotion: boolean) {
    this.reduced = reducedMotion;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 0);
    // The look of the solid body is the atlas viewer's own (atlas/app/scene.tsx, human-atlas, MIT): filmic
    // tone mapping at its exposure, a soft room as the environment, a white sky, a warm key from the upper
    // left and a cool rim from behind. No fog and no tinted light: the anatomy keeps its colours on our field.
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    const pmrem = new PMREMGenerator(this.renderer), room = new RoomEnvironment();
    // The viewer runs three 0.159. Built the way the viewer builds it, that version's room has a lamp of
    // strength 5 and stands with its floor just under the origin; the three of this app gives the lamp 900
    // and sets the room 3.5 lower, and the body came out pale and flat. Both are put back to what the viewer
    // has (compared in the two versions' RoomEnvironment.js), so the light on the body is the viewer's.
    room.position.y = 0;
    room.traverse((o) => { if ((o as PointLight).isPointLight) (o as PointLight).intensity = ROOM_LAMP; });
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.add(new HemisphereLight(0xffffff, 0xa7acb2, 1.05));
    const key = new DirectionalLight(0xfffaf4, 2.3);
    key.position.set(-2, 4, 3);
    const rim = new DirectionalLight(0xe9f0ff, 1.8);
    rim.position.set(2, 2, -3);
    this.scene.add(key, rim);
    this.ground = this.makeGround();
    this.scene.add(this.ground);
    // The body's outline, drawn first and without colour: it only says "something stands here", so the
    // dust behind the body is left out where the body is. Its shape is the body surface of the pack.
    this.outline = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ colorWrite: false }));
    this.outline.visible = false;
    this.outline.frustumCulled = false;
    this.scene.add(this.outline);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.12;
    this.controls.maxDistance = 9;
    // The body can be turned from the first frame, the particle intro included.
    this.controls.addEventListener("start", () => { this.flight = null; this.atHome = false; this.framed = false; this.held = true; });
    this.controls.addEventListener("end", () => { this.held = false; this.rested = 0; });
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerleave", this.onLeave);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
  }

  /** 0 empty, 1 formed: where the particle assemble is right now. */
  get assembled(): number { return this.reduced ? (this.formed ? this.opacity : 0) : this.progress; }
  /** 0 particles, 1 the solid atlas body. */
  get solidity(): number { return this.solid; }
  /** Where the camera is and what it looks at, for checks. */
  get pose(): { at: number[]; look: number[] } { return { at: this.camera.position.toArray(), look: this.controls.target.toArray() }; }

  setPack(pack: BodyPack): void {
    this.column = columnOf(pack.points);
    const rand = mulberry32(SEED);
    const flight = bodyFlight(pack.points, this.column, rand);
    const body = new BufferGeometry();
    body.setAttribute("position", new BufferAttribute(pack.points, 3));
    body.setAttribute("aFrom", new BufferAttribute(flight.from, 3));
    body.setAttribute("aDelay", new BufferAttribute(flight.delay, 1));
    body.setAttribute("aSeed", new BufferAttribute(flight.seed, 1));
    const specks = dust(DUST_POINTS, this.column, rand);
    const far = new BufferGeometry();
    far.setAttribute("position", new BufferAttribute(specks.at, 3));
    far.setAttribute("aFrom", new BufferAttribute(specks.at, 3));
    far.setAttribute("aDelay", new BufferAttribute(new Float32Array(DUST_POINTS), 1));
    far.setAttribute("aSeed", new BufferAttribute(specks.seed, 1));
    this.addLayer(far, true, { size: 2.9, opacity: DUST_OPACITY, soft: 1.1 });
    // The same dust behind the body. It is drawn against the body's outline (see `outline`), so a speck
    // behind the body is not drawn at all, also while the body is see-through.
    const back = dustBehind(DUST_BEHIND, this.column, rand);
    const behind = new BufferGeometry();
    behind.setAttribute("position", new BufferAttribute(back.at, 3));
    behind.setAttribute("aFrom", new BufferAttribute(back.at, 3));
    behind.setAttribute("aDelay", new BufferAttribute(new Float32Array(DUST_BEHIND), 1));
    behind.setAttribute("aSeed", new BufferAttribute(back.seed, 1));
    const layer = this.addLayer(behind, true, { size: 2.9, opacity: DUST_OPACITY, soft: 1.1 });
    layer.material.depthTest = true;
    layer.points.renderOrder = -1.5;
    this.behind = layer;
    // The outline has done its work once these specks are drawn: the body itself must not be hidden by it.
    layer.points.onAfterRender = (renderer) => {
      renderer.state.buffers.depth.setMask(true);
      renderer.clearDepth();
    };
    this.addLayer(body, false, { size: 1.7, opacity: 0.6, soft: 0.9,  });
    this.resize();
  }

  /**
   * A pack of named meshes: "body" is the whole person, "knee" the detailed region. `groups` maps mesh name
   * to its group; `replaceable` names the body meshes a detailed pack can stand in for.
   */
  setAtlas(pack: PackId, root: Object3D, groups: ReadonlyMap<string, string>, replaceable: ReadonlySet<string> = new Set()): void {
    this.roots[pack] = root;
    root.updateMatrixWorld(true);
    const meshes: Mesh[] = [];
    root.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
    const own = (mesh: Mesh): void => {
      const material = (mesh.material as MeshStandardMaterial).clone();
      mesh.material = material;
      const base = material.opacity;
      material.transparent = true;
      material.side = DoubleSide;
      material.opacity = 0;
      mesh.visible = false;
      this.pieces[pack].set(mesh.name, { mesh, material, base, baseColor: material.color.clone(), group: groups.get(mesh.name) ?? "", want: 0, level: 0, fade: { from: 0, to: 0, t: 1 }, home: mesh.position.clone() });
    };
    if (pack === "knee") {
      meshes.forEach(own);
      this.scene.add(root);
      return this.applyRegion();
    }
    // The body: its structures stay as they are for picking, and each system is drawn as one merged mesh.
    const bySystem = new Map<string, Mesh[]>();
    for (const mesh of meshes) {
      const group = groups.get(mesh.name) ?? "";
      this.bodyParts.set(mesh.name, { mesh, group });
      if (replaceable.has(mesh.name)) {
        own(mesh);
        const piece = this.pieces.body.get(mesh.name)!;
        if (SYSTEM_LOOK.color[group]) piece.material.color.set(SYSTEM_LOOK.color[group]);
        piece.baseColor.copy(piece.material.color);
        piece.material.metalness = SYSTEM_LOOK.metalness;
        piece.material.roughness = SYSTEM_LOOK.roughness;
        this.scene.attach(mesh);
        continue;
      }
      bySystem.set(group, [...(bySystem.get(group) ?? []), mesh]);
    }
    for (const [group, list] of bySystem) {
      const src = list[0].material as MeshStandardMaterial;
      // The atlas viewer's material for a system: its colour, a little metal, a soft sheen.
      const material = new MeshStandardMaterial({ color: SYSTEM_LOOK.color[group] ?? src.color.clone(), metalness: SYSTEM_LOOK.metalness, roughness: SYSTEM_LOOK.roughness, transparent: true, opacity: 0, side: DoubleSide });
      const mesh = new Mesh(mergeMeshes(list), material);
      mesh.visible = false;
      this.scene.add(mesh);
      this.systems.set(group, { mesh, material, base: src.opacity, want: 0, level: 0, fade: { from: 0, to: 0, t: 1 } });
    }
    this.applyRegion();
  }

  /**
   * The same body in full detail (fullBody.ts), to take the place of the light one that is on screen. It is
   * handed to the graphics card one mesh a frame, unseen, so no frame stalls on it; then the two cross-fade.
   * Camera, switches, marks and x-ray stay as they are: only the meshes change. What the full body has and
   * the light one lacks (whole systems, even) fades in with it. A body that does not hold every structure
   * of the light one is not taken.
   */
  setFullBody(full: FullBody): void {
    if (this.disposed || this.incoming || this.swapT !== null || this.detailed || this.systems.size === 0) return;
    const has = new Set(full.parts.map((p) => p.id));
    for (const id of this.bodyParts.keys()) if (!has.has(id)) return;
    const attributes = new Map([...full.buffers].map(([key, b]) => [key, { position: new BufferAttribute(b.position, 3), normal: new BufferAttribute(b.normal, 3, true), index: new BufferAttribute(b.index, 1) }]));
    // A structure and its system share the same buffers: the structure is a stretch of the system's triangles.
    const geometryOf = (key: string, box: Box3, start?: number, count?: number): BufferGeometry => {
      const a = attributes.get(key)!, g = new BufferGeometry();
      g.setAttribute("position", a.position);
      g.setAttribute("normal", a.normal);
      g.setIndex(a.index);
      if (start !== undefined && count !== undefined) g.setDrawRange(start, count);
      // Given, not computed: computing would measure the whole system for every one of its structures.
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new Sphere());
      return g;
    };
    const unseen = (from: MeshStandardMaterial): MeshStandardMaterial => {
      const m = from.clone();
      m.opacity = 0;
      m.depthWrite = false;
      return m;
    };
    const incoming: Incoming = { systems: new Map(), pieces: new Map(), parts: new Map(), warm: [], warmed: null };
    const around = new Map<string, Box3>();
    for (const part of full.parts) {
      const box = new Box3(new Vector3().fromArray(part.min), new Vector3().fromArray(part.max));
      const alone = this.pieces.body.get(part.id);
      const mesh = new Mesh(geometryOf(part.buffers, box, part.start, part.count), alone ? unseen(alone.material) : undefined);
      mesh.name = part.id;
      mesh.visible = false;
      mesh.updateMatrixWorld(true);
      incoming.parts.set(part.id, { mesh, group: part.group });
      if (alone) {
        incoming.pieces.set(part.id, mesh);
        this.scene.add(mesh);
        incoming.warm.push(mesh);
      } else around.set(part.buffers, (around.get(part.buffers) ?? new Box3()).union(box));
    }
    for (const [group, box] of around) {
      const light = this.systems.get(group);
      const material = light ? unseen(light.material) : new MeshStandardMaterial({ color: SYSTEM_LOOK.color[group] ?? "#aebbb8", metalness: SYSTEM_LOOK.metalness, roughness: SYSTEM_LOOK.roughness, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide });
      const mesh = new Mesh(geometryOf(group, box), material);
      mesh.visible = false;
      this.scene.add(mesh);
      incoming.systems.set(group, mesh);
      incoming.warm.push(mesh);
    }
    this.incoming = incoming;
  }

  /**
   * Lets everything but the background dust fade out, or come back: for a step that shows its own picture
   * over the stage and still wants the stage's air behind it.
   */
  setAway(on: boolean): void {
    this.awayGoal = on ? 1 : 0;
  }

  /** Draws the eye to the region's detailed pack: a soft glow that breathes, or holds still for reduced motion. */
  setNudge(on: boolean): void {
    this.nudged = on;
  }

  /**
   * Pulls the open region apart: 0 is the joint as it is, 1 every structure on its own place of a flat sheet
   * (apart.ts). The camera steps back to take the sheet in and returns when the region is put together again.
   * A movement that is playing stops: the two cannot be shown at once.
   */
  setExplode(amount: number): void {
    this.apartGoal = Math.min(1, Math.max(0, amount));
    if (this.apartGoal > 0) this.endMotion(false);
  }

  /**
   * Shows only the given structures of the open region; everything else, the body round it included, fades
   * out over the scene's usual 0.4 s. With `fadeOthers` false the rest of the region stays as a faint trace,
   * so the joint can still be made out. null (or an empty list) brings everything back the same way. Ids
   * the pack does not have are ignored; if none is known nothing is isolated.
   */
  isolate(ids: readonly string[] | null, fadeOthers = true): void {
    const known = (ids ?? []).filter((id) => this.pieces.knee.has(id));
    this.isolated = known.length ? { ids: new Set(known), trace: !fadeOthers } : null;
    this.applyRegion();
  }

  /**
   * What a treatment adds to the open knee and takes from it (docs/CONTRACTS.md "Treatment scripts"): the
   * tunnels, graft, screws and button to draw, and the structures that are gone, such as the torn ligament
   * once it is cleared away. Each shape fades and grows into place; one no longer asked for fades out. Two
   * empty lists end the treatment. Ids the pack does not have are ignored.
   */
  setTreatment(implants: readonly ImplantAsk[], gone: readonly string[]): void {
    this.implantAsks = [...implants];
    this.gone = new Set(gone.filter((id) => this.pieces.knee.has(id)));
    this.implants?.set(this.displayImplants());
    this.applyRegion();
  }

  // The shapes are placed from the ligament and hung on the bones as they stand, so they are built only
  // while the knee is open and at rest: not mid-movement and not pulled apart.
  private advanceImplants(dt: number, hush: number): void {
    const open = !!this.region && this.zoomed;
    if (!this.implants && this.implantAsks.length && open && this.roots.knee && !this.motion && this.apart === 0) {
      this.implants = Implants.forKnee(this.roots.knee, (id) => this.pieces.knee.get(id)?.mesh);
      this.implants?.set(this.displayImplants());
    }
    this.implants?.advance(dt, { reduced: this.reduced, level: (open ? 1 - this.apart : 0) * this.solid * this.opacity * (1 - this.away), hush });
  }

  /**
   * Flies the camera to show the given structures of the open region. Without an angle it picks the side
   * they lie on, as `focusOn` does; with one ("front", "back", "outer", "inner", "above": cameraView.ts) it
   * looks from there, near enough that they are the picture. An empty list goes back to the open region.
   */
  setCameraView(ids: readonly string[], angle?: ViewAngle, seconds = FLIGHT_SECONDS): void {
    const picked = ids.filter((id) => this.pieces.knee.has(id)).map((id): Picked => ({ pack: "knee", id }));
    const region = this.region && this.zoomed ? this.region : null;
    if (!angle || !region || picked.length === 0) return this.focusOn(picked, seconds);
    if (this.apartGoal > 0 || this.apart > 0) return;
    this.roots.knee?.updateMatrixWorld(true);
    const box = new Box3();
    for (const p of picked) box.expandByObject(this.pieces.knee.get(p.id)!.mesh);
    const pose = focusPose({
      box: [...box.min.toArray(), ...box.max.toArray()], region: null, from: viewDirection(angle, Math.sign(region.focus[0]) || 1),
      farthest: this.regionDepth(region), tan: Math.tan((FOV * Math.PI) / 360), aspect: this.camera.aspect, free: this.free,
    });
    // The picture is now the caller's, as after focusOn.
    this.framed = false;
    this.fly({ at: new Vector3().fromArray(pose.at), look: new Vector3().fromArray(pose.look) }, false, seconds);
  }

  /**
   * Shows one structure of the open region as it is when healthy (intact, in its own colour) or as it is in
   * this patient ("yours": the clear red of a damaged structure), cross-fading between the two. null ends
   * the comparison and gives the structure back to its mark. The structure stays where it is and is seen
   * either way, also inside the joint. An id the pack does not have is ignored.
   */
  setCompare(id: string, look: "healthy" | "yours" | null): void {
    const piece = this.pieces.knee.get(id);
    if (!piece) return;
    const on = this.compare.get(id);
    if (look === null) {
      // It leaves as what its mark says it is, so nothing changes at the moment it is let go.
      if (on) {
        on.leaving = true;
        on.look = this.marks.get(id) === "damaged" ? "yours" : "healthy";
      }
      return;
    }
    if (on) {
      on.look = look;
      on.leaving = false;
      return;
    }
    // The red copy is the piece's own mesh again, a child of it, so it follows a movement or the pull-apart.
    const material = piece.material.clone();
    material.transparent = true;
    material.opacity = 0;
    material.depthWrite = false;
    this.paintDamaged(material, 1, 1, 0);
    const overlay = new Mesh(piece.mesh.geometry, material);
    overlay.renderOrder = ON_TOP;
    overlay.visible = false;
    piece.mesh.add(overlay);
    // A structure already marked damaged looks like the copy: the copy starts fully there and nothing jumps.
    this.compare.set(id, { look, fade: this.marks.get(id) === "damaged" ? 1 : 0, overlay, material, leaving: false });
    this.applyRegion();
  }

  private dropCompare(id: string): void {
    const on = this.compare.get(id);
    if (!on) return;
    on.overlay.removeFromParent();
    on.material.dispose();
    this.compare.delete(id);
  }

  /**
   * Plays one of the fixed movements of the open knee (motions.ts): there and back, twice, then everything
   * is where it was. With reduced motion it is one still picture of the furthest point instead. Nothing
   * happens while no region is open. A movement seen best from the side turns the camera there and back,
   * unless someone has moved the camera themselves.
   */
  playMotion(name: MotionName): void {
    if (this.shin && name !== "meniscus-load") {
      this.shin.show(this.reduced, name === "knee-bend");
      return;
    }
    if (!this.region || !this.zoomed || !this.roots.knee) return;
    this.endMotion(false);
    this.apartGoal = 0;
    this.motion = { name, t: 0, started: false, from: null };
  }

  private endMotion(flyBack: boolean): void {
    const m = this.motion;
    this.motion = null;
    this.motionNow = null;
    for (const { piece } of this.motionPieces ?? []) {
      piece.mesh.matrixAutoUpdate = true;
      piece.mesh.updateMatrix();
    }
    if (flyBack && m?.from && this.framed) this.fly(m.from, false);
  }

  private advanceMotion(dt: number): void {
    const m = this.motion, region = this.region;
    if (!m) return;
    if (!region || !this.zoomed || !this.roots.knee) return this.endMotion(false);
    // A region that is still pulled apart is put together first.
    if (this.apart > 0) return;
    if (!this.motionPieces) {
      this.roots.knee.updateMatrixWorld(true);
      this.motionPieces = [...this.pieces.knee].filter(([, p]) => p.mesh.parent).map(([id, piece]) => {
        piece.mesh.updateMatrix();
        const out = piece.mesh.parent!.matrixWorld.clone();
        return { piece, side: jointSide(id, piece.group), rest: piece.mesh.matrix.clone(), out, back: out.clone().invert() };
      });
    }
    const joint = new Vector3().fromArray(region.focus);
    if (!m.started) {
      m.started = true;
      if (MOTIONS[m.name].fromSide && this.framed && !this.reduced) {
        m.from = { at: this.camera.position.clone(), look: this.controls.target.clone() };
        // From the outer side of the leg, where bending and sliding are seen as what they are.
        const dir = new Vector3(Math.sign(region.focus[0]) || 1, 0.08, 0.2).normalize();
        this.fly({ at: joint.clone().add(dir.multiplyScalar(this.regionDepth(region) * 1.2)), look: joint }, false);
      }
    }
    // The movement waits for the camera to arrive.
    if (this.flight) return;
    m.t = Math.min(1, m.t + dt / motionSeconds(m.name));
    const f = motionFrame(m.name, m.t, this.reduced);
    this.motionNow = f;
    // The lower leg turns round the joint, from side to side through it, and slides forward; the thigh presses down.
    const lower = new Matrix4().makeTranslation(joint.x, joint.y, joint.z + f.slide).multiply(new Matrix4().makeRotationX(f.bend)).multiply(new Matrix4().makeTranslation(-joint.x, -joint.y, -joint.z));
    const upper = new Matrix4().makeTranslation(0, -f.press, 0);
    for (const { piece, side, rest, out, back } of this.motionPieces) {
      piece.mesh.matrixAutoUpdate = false;
      if (side === "across") piece.mesh.matrix.copy(rest);
      else piece.mesh.matrix.copy(back).multiply(side === "lower" ? lower : upper).multiply(out).multiply(rest);
      piece.mesh.matrixWorldNeedsUpdate = true;
    }
    if (m.t === 1) this.endMotion(true);
  }

  // Moves the region's structures to where the slider says, and the camera with them while it still stands
  // where the scene put it. The whole body is not part of this picture: it fades out as the pieces part.
  private advanceApart(dt: number): void {
    const goal = this.region && this.zoomed ? this.apartGoal : 0;
    if (this.apart === goal && goal === 0) return;
    const region = this.region;
    if (!region || !this.roots.knee) {
      this.apart = 0;
      return;
    }
    if (!this.apartPieces) {
      // Measured once, while everything is still in its place.
      for (const p of this.pieces.knee.values()) if (p.home) p.mesh.position.copy(p.home);
      this.roots.knee.updateMatrixWorld(true);
      this.apartPieces = [...this.pieces.knee].filter(([, p]) => p.mesh.parent).map(([id, piece]) => {
        const b = new Box3().setFromObject(piece.mesh);
        return { piece, box: { id, group: piece.group, min: b.min.toArray(), max: b.max.toArray() }, toLocal: new Matrix3().setFromMatrix4(piece.mesh.parent!.matrixWorld).invert() };
      });
    }
    if (this.apart === 0 && !this.flight) this.apartFrom = { at: this.camera.position.clone(), look: this.controls.target.clone() };
    this.apart = this.reduced ? goal : approach(this.apart, goal, dt / APART_SECONDS);
    const aspect = this.camera.aspect * this.free;
    const plan = pullApart(this.apartPieces.map((p) => p.box), region.focus, region.radius, this.apart, aspect);
    const v = new Vector3();
    for (const { piece, box, toLocal } of this.apartPieces) {
      piece.mesh.position.copy(piece.home!).add(v.fromArray(plan.offsets.get(box.id)!).applyMatrix3(toLocal));
    }
    if (!this.framed || this.flight || !this.apartFrom) return;
    const tan = Math.tan((FOV * Math.PI) / 360), look = new Vector3().fromArray(region.focus);
    const depth = Math.max(plan.height / REGION_TALL / (2 * tan), plan.width / REGION_WIDE / (2 * tan * aspect));
    const sheet = { at: look.clone().add(new Vector3(0, 0.02, 1).normalize().multiplyScalar(depth)).toArray(), look: look.toArray() };
    const g = glide({ at: this.apartFrom.at.toArray(), look: this.apartFrom.look.toArray() }, sheet, easeInOut(this.apart));
    this.place({ at: new Vector3().fromArray(g.at), look: new Vector3().fromArray(g.look) });
  }

  /** Which body is drawn, for a page that wants to watch the swap. */
  get detail(): "light" | "warming" | "swapping" | "full" {
    return this.detailed ? "full" : this.swapT !== null ? "swapping" : this.incoming ? "warming" : "light";
  }

  /** true plays the assemble, false the same move backwards. */
  setFormed(formed: boolean): void {
    this.formed = formed;
  }

  /**
   * The region that matters, or null for the plain whole body. With a region the body turns into a soft
   * x-ray and the detailed pack stands solid and coloured in its place; `zoomed` also flies the camera in.
   */
  setRegion(region: Region | null, zoomed: boolean): void {
    const was = this.region && this.zoomed ? JSON.stringify(this.region) : "";
    if (JSON.stringify(region) !== JSON.stringify(this.region) || !zoomed) {
      this.setShin(null);
      for (const id of [...this.compare.keys()]) this.dropCompare(id);
      this.isolated = null;
    }
    if (JSON.stringify(region) !== JSON.stringify(this.region)) {
      this.endMotion(false);
      this.apartPieces = null;
      this.motionPieces = null;
    }
    this.region = region;
    this.zoomed = !!region && zoomed;
    this.applyRegion();
    const now = this.region && this.zoomed ? JSON.stringify(this.region) : "";
    if (was === now) return;
    if (!region || !this.zoomed) return this.fly(this.home, true);
    this.fly(this.regionPose(region), false);
  }

  /**
   * The share of the canvas width that is free between the panels at its sides. A region is framed to fit
   * that middle, not the whole canvas; when the share changes while the scene's own framing still stands,
   * the camera glides to the new one.
   */
  setFree(share: number): void {
    const free = Math.min(1, Math.max(0.2, share));
    if (Math.abs(free - this.free) < 0.02) return;
    this.free = free;
    if (this.region && this.zoomed && this.framed && !this.motion) this.fly(this.regionPose(this.region), false);
  }

  // The whole region, as tall as most of the canvas and no wider than the free middle of it; from the front
  // and a little to the outer side of the leg, as focus.js and the atlas viewer do.
  private regionPose(region: Region): Pose {
    this.framed = true;
    const look = new Vector3().fromArray(region.focus);
    const dir = new Vector3(Math.sign(region.focus[0]) * 0.35, 0.15, 1).normalize();
    return { at: look.clone().add(dir.multiplyScalar(this.regionDepth(region))), look };
  }

  private regionDepth(region: Region): number {
    const tan = Math.tan((FOV * Math.PI) / 360);
    return Math.max((2 * region.radius) / REGION_TALL / (2 * tan), (1.1 * region.radius) / REGION_WIDE / (2 * tan * this.camera.aspect * this.free));
  }

  setTibiaFracture(model: TibiaModel | null, time: number): void {
    if (this.fracture?.model !== model) {
      this.fracture?.art.dispose();
      this.fracture = null;
      if (model) {
        const art = fractureMeshes(model);
        this.scene.add(art.root);
        this.fracture = { model, art };
        const look = model.cut.center.clone();
        const distance = model.length * 1.52 / (2 * Math.tan(FOV * Math.PI / 360));
        this.fly({ at: look.clone().addScaledVector(new Vector3(.24, .06, 1).normalize(), distance), look }, false);
        this.zoomed = true;
      }
    }
    this.fracture?.art.update(time);
  }

  /**
   * Marks anywhere on the whole body, with the bones the route names around them (D-026). The body turns
   * into a ghost, the marked structures stand solid in their mark colour, and the camera frames them.
   * An empty map goes back to the whole person.
   */
  setBodyFocus(marks: ReadonlyMap<string, MarkKind>, context: readonly string[]): void {
    const was = [...this.bodyMarks.keys()].sort().join(",");
    this.bodyMarks = new Map([...marks].filter(([id]) => this.bodyParts.has(id) || this.bodyParts.size === 0));
    this.bodyContext = new Set(context);
    this.applyRegion();
    const now = [...this.bodyMarks.keys()].sort().join(",");
    if (was === now || this.region) return;
    const boxes = [...this.bodyMarks.keys()].map((id) => this.bodyParts.get(id)).filter((p) => !!p).map((p) => {
      const b = new Box3().setFromObject(p.mesh);
      return [...b.min.toArray(), ...b.max.toArray()];
    });
    const frame = frameMarks(boxes);
    if (!frame) return this.fly(this.home, true);
    this.zoomed = true;
    this.fly({ at: new Vector3().fromArray(frame.at), look: new Vector3().fromArray(frame.look) }, false);
  }

  /** The doctor's marks on the detailed pack, by mesh name. */
  setMarks(marks: ReadonlyMap<string, MarkKind>): void {
    this.marks = new Map(marks);
    this.applyRegion();
  }

  /** Groups to leave out, by the packs' own group names ("muscle", "skeletal"...), and optionally the only knee structures to show. */
  setShown(hiddenGroups: readonly string[], only: readonly string[] | null, keep: readonly string[] = []): void {
    this.hiddenGroups = new Set(hiddenGroups);
    this.only = only ? new Set(only) : null;
    this.keep = new Set(keep);
    this.applyRegion();
  }

  /** Colours read from the page's tokens, so a new palette needs no change here. */
  setColors(damaged: string, important: string, hover: string, particle: string, particleFar: string): void {
    if (particle) this.particle.near.set(particle);
    if (particleFar) this.particle.far.set(particleFar);
    if (damaged) this.colors.damaged.set(damaged);
    if (important) this.colors.important.set(important);
    if (hover) this.colors.hover.set(hover);
    this.applyRegion();
  }

  /** Flies the camera back to the framing of the whole body, whatever the user has turned or zoomed to. */
  goHome(): void {
    // Already there and untouched (as on the first load): nothing to undo.
    if (this.atHome && !this.flight) return;
    this.swayClock = 0;
    this.swayAngle = 0;
    this.fly(this.home, true);
  }

  /** Flies the camera onto one structure. */
  lookAt(picked: Picked): void {
    const mesh = this.pieces[picked.pack].get(picked.id)?.mesh ?? (picked.pack === "body" ? this.bodyParts.get(picked.id)?.mesh : undefined);
    if (!mesh) return;
    // The pack may have been placed in its region a moment ago; its meshes must know before they are measured.
    if (picked.pack === "knee") this.roots.knee?.updateMatrixWorld(true);
    const box = new Box3().setFromObject(mesh);
    const look = box.getCenter(new Vector3());
    const from = this.camera.position.clone().sub(this.controls.target).normalize();
    // In an open region the region stays the picture: the camera only leans towards the structure, so the
    // joint is still whole and the x-ray body still runs out of the frame around it.
    if (picked.pack === "knee" && this.region && this.zoomed) {
      // Pulled apart, the sheet is the picture; the camera does not go looking for one piece of it.
      if (this.apartGoal > 0 || this.apart > 0 || this.motion) return;
      look.lerp(new Vector3().fromArray(this.region.focus), 0.5);
      return this.fly({ at: look.clone().add(from.multiplyScalar(this.regionDepth(this.region) * 0.85)), look }, false);
    }
    const size = box.getSize(new Vector3());
    const tan = Math.tan((FOV * Math.PI) / 360);
    // A third of the view for the structure itself: the bones around it stay in the picture as context.
    const depth = Math.max(size.y / 0.34 / (2 * tan), size.x / 0.34 / (2 * tan * this.camera.aspect), 0.2);
    this.fly({ at: look.clone().add(from.multiplyScalar(depth)), look }, false);
  }

  /**
   * Flies the camera onto a few structures together, in `seconds`: near enough that they are the picture,
   * and from their own side of the open region when they lie off its middle (focusPose.ts). An empty list
   * goes back to the framing of the open region. For an answer that names structures.
   */
  focusOn(picked: readonly Picked[], seconds = FLIGHT_SECONDS, fill?: { tall: number; wide: number }): void {
    // Pulled apart, the sheet is the picture; the camera does not go looking for pieces of it.
    if (this.apartGoal > 0 || this.apart > 0) return;
    this.roots.knee?.updateMatrixWorld(true);
    const box = new Box3();
    for (const p of picked) {
      const mesh = this.pieces[p.pack].get(p.id)?.mesh ?? (p.pack === "body" ? this.bodyParts.get(p.id)?.mesh : undefined);
      if (mesh) box.expandByObject(mesh);
    }
    const region = this.region && this.zoomed ? this.region : null;
    const whole = region ? this.regionPose(region) : null;
    if (box.isEmpty()) {
      if (whole) this.fly(whole, false, seconds);
      return;
    }
    const off = whole ? whole.at.clone().sub(whole.look) : this.camera.position.clone().sub(this.controls.target);
    const pose = focusPose({
      box: [...box.min.toArray(), ...box.max.toArray()], region, from: off.clone().normalize().toArray(), farthest: off.length(),
      tan: Math.tan((FOV * Math.PI) / 360), aspect: this.camera.aspect, free: this.free, fill,
    });
    // The picture is now the caller's: a panel changing its width must not pull the camera back to the region.
    this.framed = false;
    this.fly({ at: new Vector3().fromArray(pose.at), look: new Vector3().fromArray(pose.look) }, false, seconds);
  }

  /**
   * Flies the camera to a pose given from outside, in `seconds`: a replay puts the camera where the recording
   * says it was. After it the picture is the caller's, as after focusOn.
   */
  flyTo(at: readonly number[], look: readonly number[], seconds = FLIGHT_SECONDS): void {
    this.framed = false;
    this.fly({ at: new Vector3().fromArray(at as number[]), look: new Vector3().fromArray(look as number[]) }, false, seconds);
  }

  /** Moves the picture sideways by a share of the canvas width, so a panel can stand beside the body. */
  setShift(share: number): void {
    this.shiftGoal = share;
  }

  /** Where a structure is on the canvas in CSS pixels, or null while it is not shown. */
  project(picked: Picked): { x: number; y: number } | null {
    if (this.fracture && picked.pack === "body") {
      const { model } = this.fracture;
      const anchor = picked.id === "left_tibia" ? model.cut.center : picked.id === "tibial_nail" ? model.nail[8] : picked.id === "locking_screw" ? model.locks[0].to : null;
      if (anchor) {
        const v = anchor.clone().project(this.camera);
        return Math.abs(v.z) <= 1 ? { x: (v.x + 1) * this.host.clientWidth / 2, y: (1 - v.y) * this.host.clientHeight / 2 } : null;
      }
    }
    const piece = this.pieces[picked.pack].get(picked.id) ?? (picked.pack === "body" ? this.singles.get(picked.id) : undefined);
    // A piece's level, not its material: mid-swap the level is shared by two meshes and neither alone says it.
    if (!piece || ("level" in piece ? piece.level : piece.material.opacity) < 0.5) return null;
    const p = new Box3().setFromObject(piece.mesh).getCenter(new Vector3()).project(this.camera);
    if (p.z > 1) return null;
    return { x: (p.x * 0.5 + 0.5) * this.host.clientWidth, y: (-p.y * 0.5 + 0.5) * this.host.clientHeight };
  }

  setReducedMotion(reduced: boolean): void {
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    // Land on the state the other mode was heading for, so a switch mid-flight cannot strand the body.
    this.progress = reduced || this.formed ? 1 : 0;
    this.opacity = reduced ? (this.formed ? 1 : 0) : 1;
  }

  dispose(): void {
    this.setShin(null);
    this.disposed = true;
    (this.outline.material as MeshBasicMaterial).dispose();
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.canvas.removeEventListener("pointerdown", this.onDown);
    this.canvas.removeEventListener("pointerup", this.onUp);
    this.canvas.removeEventListener("pointermove", this.onMove);
    this.canvas.removeEventListener("pointerleave", this.onLeave);
    this.controls.dispose();
    for (const l of this.layers) {
      l.points.geometry.dispose();
      l.material.dispose();
    }
    for (const pack of Object.values(this.pieces)) for (const p of pack.values()) {
      p.mesh.geometry.dispose();
      p.material.dispose();
    }
    for (const p of this.systems.values()) {
      p.mesh.geometry.dispose();
      p.material.dispose();
    }
    for (const p of this.bodyParts.values()) p.mesh.geometry.dispose();
    for (const p of [...this.systems.values(), ...this.pieces.body.values()]) {
      p.old?.mesh.geometry.dispose();
      p.old?.material.dispose();
    }
    for (const g of this.outgoing) g.dispose();
    for (const mesh of [...(this.incoming?.systems.values() ?? []), ...(this.incoming?.pieces.values() ?? [])]) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
    }
    (this.glow?.material as MeshStandardMaterial | undefined)?.dispose();
    for (const single of this.singles.values()) single.material.dispose();
    this.fracture?.art.dispose();
    this.implants?.dispose();
    this.ground.geometry.dispose();
    (this.ground.material as MeshBasicMaterial).map?.dispose();
    (this.ground.material as MeshBasicMaterial).dispose();
    this.renderer.dispose();
  }

  // A soft dark ellipse under the feet: the body stands on something.
  private makeGround(): Mesh {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, "rgba(30, 22, 90, .55)");
    g.addColorStop(0.45, "rgba(30, 22, 90, .22)");
    g.addColorStop(1, "rgba(30, 22, 90, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const mesh = new Mesh(new CircleGeometry(0.62, 48), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, opacity: 0, depthWrite: false, fog: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.y = 0.6;
    mesh.position.y = 0.002;
    mesh.renderOrder = -2;
    return mesh;
  }

  private addLayer(geometry: BufferGeometry, dustLayer: boolean, u: { size: number; opacity: number; soft: number; color?: Color }): Layer {
    const mat = pointsMaterial(dustLayer, { ...u, color: dustLayer ? this.particle.far : this.particle.near });
    const points = new Points(geometry, mat);
    points.frustumCulled = false; // the points move in the shader, so the box three computes is not where they are
    points.renderOrder = dustLayer ? -1 : 3;
    this.scene.add(points);
    const layer = { points, material: mat, size: u.size, opacity: u.opacity, dust: dustLayer };
    this.layers.push(layer);
    return layer;
  }

  // What every piece should look like for the region, the marks and the toggles. Opacity rules from focus.js:
  // see into the joint when the problem is inside it; muscles, fat, vessels and nerves stay a hint.
  private applyRegion(): void {
    const region = this.region;
    const knee = this.roots.knee;
    if (knee && region) {
      knee.position.fromArray(region.position);
      knee.scale.fromArray(region.scale);
    }
    // A structure being compared is looked at like a marked one: it stands solid, and the joint opens for it.
    const shown = new Set([...this.marks.keys(), ...this.compare.keys()]);
    const inner = isInner(shown);
    const focused = this.zoomed && shown.size > 0;
    for (const [id, p] of this.pieces.knee) {
      p.want = kneeOpacity({
        group: p.group, base: p.base, region: !!region, marked: shown.has(id), focused, inner,
        hidden: this.hiddenGroups.has(p.group), kept: this.keep.has(id), alone: this.only ? this.only.has(id) : null,
      });
      // Isolated: the named structures whole, the rest gone or a faint trace, whatever the other rules say.
      if (this.isolated && region) p.want = this.isolated.ids.has(id) ? 1 : this.isolated.trace ? 0.04 : 0;
      if (this.gone.has(id) || (this.shin?.mode === "graft" && id === "anterior_cruciate_ligament")) p.want = 0;
      if (this.shin && p.group === "bone" && !this.hiddenGroups.has(p.group)) p.want = Math.max(p.want, IMPLANT_BONE);
      // Tunnels and screws sit in bone: the bones stay clearly there, so the shapes do not float in an empty joint.
      if (this.implantAsks.length && p.group === "bone" && region && !this.isolated && !this.hiddenGroups.has(p.group)) p.want = Math.max(p.want, IMPLANT_BONE);
    }
    // The body: whole and solid when no region matters; a soft x-ray around the region when one does. It
    // stays when the camera is in on the region, fainter, so the joint is seen inside a leg and not afloat:
    // the atlas viewer's own values for a case (atlas/app/scene.tsx: skeleton 0.12, the rest 0.04).
    const onBody = !region && this.bodyMarks.size > 0;
    if (!region && !onBody && this.zoomed) this.zoomed = false;
    const near = !!region && this.zoomed;
    // While structures of the region are isolated the body round it is not part of the picture.
    const alone = !!region && !!this.isolated;
    const xray = (base: number, group: string) => Math.min(base, this.wholeBody ? (group === "skeletal" ? .75 : .22) : near ? (group === "skeletal" ? 0.12 : 0.04) : base > 0.5 ? XRAY : XRAY / 2);
    for (const [group, p] of this.systems) {
      p.want = this.hiddenGroups.has(group) || alone ? 0 : onBody ? bodyOpacity({ base: p.base, marked: false, context: false, anyMarked: true }) : region ? xray(p.base, group) : p.base;
    }
    // The marked structures and the bones around them come out of their merged system as meshes of their own.
    const wanted = new Set(onBody ? [...this.bodyMarks.keys(), ...this.bodyContext] : []);
    for (const id of wanted) {
      const part = this.bodyParts.get(id);
      if (!part || this.singles.has(id) || this.pieces.body.has(id)) continue;
      const base = (this.systems.get(part.group)?.material.color ?? BLACK).clone();
      const material = new MeshStandardMaterial({ color: base.clone(), metalness: SYSTEM_LOOK.metalness, roughness: SYSTEM_LOOK.roughness, transparent: true, opacity: 0, side: DoubleSide });
      const mesh = new Mesh(part.mesh.geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(part.mesh.matrixWorld);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      this.singles.set(id, { mesh, material, base, want: 0 });
    }
    for (const [id, single] of this.singles) {
      single.want = wanted.has(id) ? bodyOpacity({ base: 1, marked: this.bodyMarks.has(id), context: this.bodyContext.has(id), anyMarked: true }) : 0;
    }
    const replaced = new Set(region?.bodyParts ?? []);
    for (const [id, p] of this.pieces.body) {
      const mark = onBody && (this.bodyMarks.has(id) || this.bodyContext.has(id));
      p.want = this.hiddenGroups.has(p.group) || (!this.wholeBody && replaced.has(id)) || alone ? 0 : mark ? bodyOpacity({ base: 1, marked: this.bodyMarks.has(id), context: this.bodyContext.has(id), anyMarked: true }) : onBody ? 0.04 : region ? xray(p.base, p.group) : p.base;
    }
  }

  // One mesh of the full body a frame goes to the graphics card, drawn fully see-through; when all are
  // there the pieces take them on and the swap runs; at its end the light body is let go.
  private advanceSwap(dt: number): void {
    const inc = this.incoming;
    if (inc) {
      if (inc.warmed) inc.warmed.visible = false;
      inc.warmed = inc.warm.pop() ?? null;
      if (inc.warmed) {
        inc.warmed.visible = true;
        return;
      }
      this.incoming = null;
      const take = (p: Piece | SystemPiece, mesh: Mesh): void => {
        p.old = { mesh: p.mesh, material: p.material };
        p.mesh = mesh;
        p.material = mesh.material as MeshStandardMaterial;
        p.material.color.copy(p.old.material.color);
        p.material.emissive.copy(p.old.material.emissive);
        p.material.emissiveIntensity = p.old.material.emissiveIntensity;
      };
      for (const [group, mesh] of inc.systems) {
        const light = this.systems.get(group);
        if (light) take(light, mesh);
        else this.systems.set(group, { mesh, material: mesh.material as MeshStandardMaterial, base: 1, want: 0, level: 0, fade: { from: 0, to: 0, t: 1 } });
      }
      for (const [id, mesh] of inc.pieces) take(this.pieces.body.get(id)!, mesh);
      for (const [id, part] of inc.parts) {
        const light = this.bodyParts.get(id);
        if (light) this.outgoing.push(light.mesh.geometry);
        this.bodyParts.set(id, part);
        const single = this.singles.get(id);
        if (single) single.mesh.geometry = part.mesh.geometry;
      }
      this.swapT = 0;
      this.applyRegion();
    }
    if (this.swapT === null) return;
    this.swapT = this.reduced ? 1 : Math.min(1, this.swapT + dt / SWAP_SECONDS);
    if (this.swapT < 1) return;
    for (const p of [...this.systems.values(), ...this.pieces.body.values()]) {
      if (!p.old) continue;
      this.scene.remove(p.old.mesh);
      p.old.mesh.geometry.dispose();
      p.old.material.dispose();
      p.old = undefined;
    }
    for (const g of this.outgoing) g.dispose();
    this.outgoing = [];
    this.swapT = null;
    this.detailed = true;
  }

  // The damaged structure is the one thing that must not be missed: its own clear red, not the red the
  // lights and the film curve make of it (a salmon that sank into the see-through joint), and drawn over
  // whatever stands in front of it. A little of the light is kept so it still has a shape.
  private paintDamaged(m: MeshStandardMaterial, ease: number, glow: number, pulse: number): void {
    if (m.toneMapped) {
      m.toneMapped = false;
      m.depthTest = false;
      m.needsUpdate = true;
    }
    m.color.lerp(TINT.copy(this.colors.damaged).multiplyScalar(0.3), ease);
    m.emissive.lerp(this.colors.damaged, ease);
    m.emissiveIntensity = glow * (0.82 + 0.08 * pulse);
    m.envMapIntensity = 0.15;
  }

  // Back to a structure like any other, lit and behind what is in front of it.
  private lit(m: MeshStandardMaterial): void {
    if (m.toneMapped) return;
    m.toneMapped = true;
    m.depthTest = true;
    m.envMapIntensity = 1;
    m.needsUpdate = true;
  }

  // What a piece's rules ask of it, eased: when they change (a switch, a mark, the x-ray, isolating), it
  // goes from where it is to where it should be in FADE seconds, whatever the distance. A fixed speed
  // instead made the faint layers of the x-ray vanish in a frame or two while solid ones took the full time.
  private shown(p: Piece | SystemPiece, dt: number): number {
    // A piece comes into being unseen, so the first thing its rules ask of it is faded to as well.
    const f = (p.fade ??= { from: 0, to: 0, t: 1 });
    const now = f.from + (f.to - f.from) * f.t * f.t * (3 - 2 * f.t);
    if (p.want !== f.to) {
      f.from = now;
      f.to = p.want;
      f.t = 0;
    }
    f.t = this.reduced ? 1 : Math.min(1, f.t + dt / FADE);
    return f.from + (f.to - f.from) * f.t * f.t * (3 - 2 * f.t);
  }

  // How see-through a piece is drawn. While the full body takes over, its two meshes share the piece's
  // level (swapShares). A solid piece writes depth with both, so the order they are drawn in decides what
  // is seen: the full one after the light one while it comes up, then the rest of the light one after the
  // full one. Left to itself three orders meshes by how far their middles are, which says nothing here.
  // See-through pieces are left in that order: for them it changes nothing, and stepping out of it would
  // put the x-ray in front of the detailed region for the length of the swap.
  private draw(p: Piece | SystemPiece): void {
    const s = p.old && this.swapT !== null ? swapShares(this.swapT, p.level) : null;
    // A see-through piece must not hide what lies inside it; a solid one must, also while it changes meshes.
    const solid = p.level >= 0.99;
    const put = (mesh: Mesh, material: MeshStandardMaterial, opacity: number, after: boolean): void => {
      material.opacity = opacity;
      material.depthWrite = solid;
      // Left alone, three draws a see-through double-sided mesh twice, back faces and then front faces. A
      // solid piece that writes and tests depth shows its nearest face either way, so one pass draws the
      // same picture with half the triangles. Not a damaged one: it ignores depth and needs its front faces last.
      material.forceSinglePass = solid && opacity >= 0.99 && material.depthTest;
      mesh.visible = opacity > 0.004;
      mesh.renderOrder = after && solid ? 1 : 0;
    };
    put(p.mesh, p.material, s ? s.full : p.level, !!s && !s.lightOnTop);
    if (p.old && s) put(p.old.mesh, p.old.material, s.light, s.lightOnTop);
  }

  private fly(to: Pose, home: boolean, seconds = FLIGHT_SECONDS): void {
    this.atHome = home;
    if (this.reduced) {
      this.flight = null;
      this.place(to);
      return;
    }
    this.flight = { from: { at: this.camera.position.clone(), look: this.controls.target.clone() }, to, t: 0, seconds };
  }

  private pickAt(e: PointerEvent): Picked | null {
    if (this.solid < 0.9) return null;
    const r = this.canvas.getBoundingClientRect();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    // Only what is really shown can be picked: a ghost is not a thing to tap. The detailed pack wins while it is up.
    const knee = [...this.pieces.knee.values()].filter((p) => p.level > 0.25).map((p) => p.mesh);
    const hit = ray.intersectObjects(knee, false)[0];
    if (hit) return { pack: "knee", id: hit.object.name };
    const shown = (group: string, id: string) => (this.pieces.body.get(id)?.level ?? this.systems.get(group)?.level ?? 0) > 0.25;
    const body = [...this.bodyParts.values()].filter((p) => shown(p.group, p.mesh.name)).map((p) => p.mesh);
    const far = ray.intersectObjects(body, false)[0];
    return far ? { pack: "body", id: far.object.name } : null;
  }

  // A tap, not a drag: the pointer came up where it went down, soon after.
  private onDown = (e: PointerEvent): void => {
    this.down = { x: e.clientX, y: e.clientY, at: performance.now() };
  };

  private onUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    if (!d || !this.onPick) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || performance.now() - d.at > 450) return;
    this.onPick(this.pickAt(e));
  };

  private onMove = (e: PointerEvent): void => {
    // Not while dragging, and not on every event: a ray through the whole body is not free.
    if (this.down || e.pointerType === "touch" || performance.now() - this.lastHover < 60) return;
    this.lastHover = performance.now();
    const hit = this.pickAt(e);
    if (hit?.id === this.hover?.id && hit?.pack === this.hover?.pack) return;
    this.hover = hit;
    this.onHover?.(hit);
  };

  private onLeave = (): void => {
    if (!this.hover) return;
    this.hover = null;
    this.onHover?.(null);
  };

  // The hovered structure of a merged system lights up as a copy of itself, drawn a hair in front.
  private showGlow(): void {
    const part = this.hover?.pack === "body" && !this.pieces.body.has(this.hover.id) ? this.bodyParts.get(this.hover.id) : undefined;
    if (!part) {
      if (this.glow) this.glow.visible = false;
      return;
    }
    if (!this.glow) {
      this.glow = new Mesh(part.mesh.geometry, new MeshStandardMaterial({ transparent: true, opacity: 0.9, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      this.glow.renderOrder = 2;
      this.glow.matrixAutoUpdate = false;
      this.scene.add(this.glow);
    }
    const m = this.glow.material as MeshStandardMaterial;
    this.glow.geometry = part.mesh.geometry;
    this.glow.matrix.copy(part.mesh.matrixWorld);
    this.glow.matrixWorldNeedsUpdate = true;
    m.color.copy(this.systems.get(part.group)?.material.color ?? BLACK);
    m.emissive.copy(this.colors.hover);
    m.emissiveIntensity = 0.45;
    this.glow.visible = true;
  }

  private place(pose: Pose): void {
    this.camera.position.copy(pose.at);
    this.controls.target.copy(pose.look);
    this.camera.lookAt(pose.look);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // The page decides how much of the box the body fills (--body-fill), so the layout stays in CSS.
    const fill = Number.parseFloat(getComputedStyle(this.host).getPropertyValue("--body-fill")) || 0.72;
    const col = this.column ?? { minY: 0, maxY: 1.72, cx: 0, cz: 0 };
    const height = col.maxY - col.minY;
    const tan = Math.tan((FOV * Math.PI) / 360);
    // Far enough for the height to fill its share, and for the arm span to fit a narrow screen.
    this.refDepth = Math.max(height / fill / (2 * tan), 0.9 / (2 * tan * this.camera.aspect));
    const mid = new Vector3(col.cx, (col.minY + col.maxY) / 2, col.cz);
    this.home = { at: new Vector3(mid.x, mid.y, mid.z + this.refDepth), look: mid };
    // A resize must not throw away where the user has turned the body to.
    if (this.atHome && !this.flight) this.place(this.home);
    this.camera.updateProjectionMatrix();
    for (const l of this.layers) {
      l.material.uniforms.uSize.value = l.size * ratio;
      l.material.uniforms.uRefDepth.value = this.refDepth;
    }
  }

  private tick = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    // A background tab pauses frames; without the cap the assemble would jump to its end on return.
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0);
    this.last = now;
    const goal = this.formed ? 1 : 0;
    if (this.reduced) {
      this.progress = 1;
      this.opacity = approach(this.opacity, goal, dt / FADE_SECONDS);
    } else {
      this.opacity = 1;
      this.progress = approach(this.progress, goal, dt / ASSEMBLE_SECONDS);
      this.time += dt;
    }
    // The particles hand over to the solid body once they have settled and the anatomy is in.
    const ready = this.formed && this.systems.size > 0 && (this.reduced || this.progress === 1);
    this.solid = approach(this.solid, ready ? 1 : 0, dt / (this.reduced ? FADE_SECONDS : SOLID_SECONDS));

    if (this.flight) {
      this.flight.t = Math.min(1, this.flight.t + dt / this.flight.seconds);
      const g = glide({ at: this.flight.from.at.toArray(), look: this.flight.from.look.toArray() }, { at: this.flight.to.at.toArray(), look: this.flight.to.look.toArray() }, easeInOut(this.flight.t));
      this.place({ at: new Vector3().fromArray(g.at), look: new Vector3().fromArray(g.look) });
      if (this.flight.t === 1) this.flight = null;
    } else {
      // A very slow idle sway of the whole body. It rests while someone drags or hovers the body and picks
      // up from where they left it; it is off in a region and for reduced motion.
      this.rested = this.held || this.hover ? 0 : this.rested + dt;
      if (!this.reduced && !this.zoomed && this.solid === 1 && this.rested >= SWAY_REST) {
        this.swayClock += dt;
        const angle = Math.sin((this.swayClock * 2 * Math.PI) / SWAY_SECONDS) * SWAY;
        const turn = angle - this.swayAngle;
        this.swayAngle = angle;
        // Turn the camera round the body by the difference, so the sway works from any view the user chose.
        const off = this.camera.position.clone().sub(this.controls.target);
        const cos = Math.cos(turn), sin = Math.sin(turn);
        this.camera.position.set(this.controls.target.x + off.x * cos + off.z * sin, this.camera.position.y, this.controls.target.z - off.x * sin + off.z * cos);
      }
      this.controls.update();
    }
    const ground = this.ground.material as MeshBasicMaterial;
    ground.opacity = approach(ground.opacity, this.solid * this.opacity * (1 - this.away) * (this.zoomed ? 0 : 1), dt / FADE);
    this.ground.visible = ground.opacity > 0.01;
    this.shift = this.reduced ? this.shiftGoal : this.shift + (this.shiftGoal - this.shift) * Math.min(1, dt * 4);
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (Math.abs(this.shift) > 0.0005) this.camera.setViewOffset(w, h, -this.shift * w, 0, w, h);
    else if (this.camera.view) this.camera.clearViewOffset();

    const skin = this.systems.get("integumentary")?.mesh;
    if (skin && this.outline.geometry !== skin.geometry) this.outline.geometry = skin.geometry;
    this.away = this.reduced ? this.awayGoal : approach(this.away, this.awayGoal, dt / FADE);
    // No body, no outline: with the body away the dust behind it is simply seen.
    this.outline.visible = !!skin && !!this.behind && this.solid > 0 && this.away < 1;
    for (const l of this.layers) {
      const u = l.material.uniforms;
      u.uProgress.value = this.progress;
      u.uTime.value = this.time;
      // The particles are the opening only: once the body is solid nothing sparkles on it or around it.
      u.uDrift.value = this.reduced ? 0 : 1;
      u.uOpacity.value = l.opacity * (l.dust ? 1 : this.opacity * (1 - this.solid));
      l.points.visible = l.dust || (!this.fracture && this.solid < 1);
    }
    const pulse = 0.5 + 0.5 * Math.sin((this.time * 2 * Math.PI) / 1.6);
    // An even fade over FADE seconds, whatever the distance: toggles, marks and the x-ray all cross-fade.
    const step = this.reduced ? 1 : dt / FADE;
    this.advanceSwap(dt);
    this.advanceApart(dt);
    if (this.motion) this.advanceMotion(dt);
    else this.shin?.advance(dt);
    const damaged = [...this.marks.values()].includes("damaged");
    // What cannot bend with a movement steps back while it plays: the body round the region, and in the
    // region whatever runs across the joint.
    const hush = this.motionNow?.hush ?? 0, load = this.motionNow?.glow ?? 0;
    this.advanceImplants(dt, hush);
    // Pulled apart, every piece of the region shows itself whole, and the body round it is gone.
    const aside = this.region ? (1 - this.apart) * (1 - hush) : 1;
    for (const pack of ["body", "knee"] as const) {
      for (const [id, p] of this.pieces[pack]) {
        // The rigid reference ACL cannot stay attached to a translating tibia (D-028).
        const drawerAcl = this.motion?.name === "anterior-drawer" && pack === "knee" && id === "anterior_cruciate_ligament";
        const across = drawerAcl ? 0 : pack === "knee" && hush > 0 && jointSide(id, p.group) === "across" ? 1 - hush : 1;
        const shown = this.shown(p, dt);
        const want = pack === "knee" ? (p.want === 0 ? shown : shown + (1 - shown) * this.apart) * across : shown * aside;
        p.level = want * this.solid * this.opacity * (1 - this.away);
        if (this.fracture) p.level *= pack === "knee" || id === "left_tibia" ? 0 : .14;
        const hovered = this.hover?.pack === pack && this.hover.id === id;
        // While a structure is compared, the piece itself is the healthy one; its red copy is drawn below.
        const compared = pack === "knee" ? this.compare.get(id) : undefined;
        const intactComparison = this.shin && this.shin.mode !== "torn" && id === "anterior_cruciate_ligament";
        const mark = pack === "knee" && !compared && !intactComparison ? this.marks.get(id) : undefined;
        // Colour and glow ease to where they belong; a mark never switches on like a lamp.
        const ease = Math.min(1, step * 2.5);
        // Round a damaged structure the rest of the region steps back in colour too, so the red is the one colour
        // there; pulled apart, each piece is looked at for itself and has its own colour again.
        const rest = pack === "knee" && damaged && !compared ? TINT.copy(p.baseColor).lerp(MUTED, 0.6 * (1 - this.apart)) : p.baseColor;
        // Menisci under load light up like the region does when it is pointed at, as strongly as they are loaded.
        const loaded = pack === "knee" && p.group === "meniscus" && !mark && !hovered ? load : 0;
        const nudged = pack === "knee" && (this.nudged || loaded > 0) && !mark && !hovered;
        p.glow = approach(p.glow ?? 0, mark || hovered || nudged ? 1 : 0, step);
        if (mark === "damaged") this.paintDamaged(p.material, ease, p.glow, pulse);
        else {
          this.lit(p.material);
          p.material.color.lerp(mark ? this.colors[mark] : rest, ease);
          p.material.emissive.lerp(mark ? this.colors[mark] : hovered || nudged ? this.colors.hover : BLACK, ease);
          p.material.emissiveIntensity = p.glow * (mark ? 0.25 + 0.5 * pulse : loaded > 0 ? 0.1 + 0.6 * loaded : nudged ? (this.reduced ? 0.3 : 0.12 + 0.4 * pulse) : 0.35);
        }
        if (p.old) {
          p.old.material.color.copy(p.material.color);
          p.old.material.emissive.copy(p.material.emissive);
          p.old.material.emissiveIntensity = p.material.emissiveIntensity;
        }
        this.draw(p);
        if (mark === "damaged") p.mesh.renderOrder = ON_TOP;
        if (compared) {
          compared.fade = approach(compared.fade, compared.look === "yours" ? 1 : 0, step);
          compared.material.opacity = compared.fade * p.level;
          compared.material.emissiveIntensity = 0.82 + 0.08 * pulse;
          compared.overlay.visible = compared.material.opacity > 0.004;
          // Let go once it shows what the mark shows: the piece takes over from its copy unseen.
          if (compared.leaving && compared.fade === (compared.look === "yours" ? 1 : 0)) {
            // A damaged piece puts on the copy's look in the same frame the copy goes, not eased towards it.
            if (this.marks.get(id) === "damaged") {
              this.paintDamaged(p.material, 1, 1, pulse);
              p.glow = 1;
              p.mesh.renderOrder = ON_TOP;
            }
            this.dropCompare(id);
            this.applyRegion();
          }
        }
      }
    }
    for (const p of this.systems.values()) {
      p.level = this.shown(p, dt) * aside * this.solid * this.opacity * (1 - this.away);
      if (this.fracture) p.level *= .065;
      this.draw(p);
    }
    for (const [id, single] of this.singles) {
      const mark = this.bodyMarks.get(id), m = single.material;
      m.opacity = approach(m.opacity, single.want * this.solid * this.opacity * (1 - this.away), step);
      single.mesh.visible = m.opacity > 0.004 && !(this.fracture && id === "left_tibia");
      m.depthWrite = m.opacity >= 0.99;
      if (mark === "damaged") this.paintDamaged(m, Math.min(1, step * 2.5), 1, pulse);
      else {
        this.lit(m);
        m.color.lerp(mark ? this.colors[mark] : single.base, Math.min(1, step * 2.5));
        m.emissive.lerp(mark ? this.colors[mark] : BLACK, Math.min(1, step * 2.5));
        m.emissiveIntensity = mark ? 0.25 + 0.5 * pulse : 0;
      }
      m.forceSinglePass = m.depthWrite && m.depthTest; // as in draw(): solid and depth-tested, so one pass is enough
      single.mesh.renderOrder = mark === "damaged" ? ON_TOP : 2;
      // A single that has faded out and is no longer wanted goes away; its geometry belongs to the body.
      if (single.want === 0 && m.opacity === 0) {
        this.scene.remove(single.mesh);
        m.dispose();
        this.singles.delete(id);
      }
    }
    this.showGlow();
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    this.onFrame?.();
  };
}

const BLACK = new Color(0);
/** What the colours of a region lean to while something in it is marked damaged: a pale lilac grey. */
const MUTED = new Color("#d8d4e6");
const TINT = new Color();
/** Drawn after everything else in the scene. */
const ON_TOP = 6;

/** Many meshes as one geometry, each moved to where it stands in the world: positions, normals, indices. */
function mergeMeshes(meshes: readonly Mesh[]): BufferGeometry {
  let vertices = 0, indices = 0;
  for (const m of meshes) {
    vertices += m.geometry.getAttribute("position").count;
    indices += m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute("position").count;
  }
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3), index = new Uint32Array(indices);
  const v = new Vector3();
  let vAt = 0, iAt = 0;
  for (const m of meshes) {
    const g = m.geometry;
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const pos = g.getAttribute("position"), nor = g.getAttribute("normal");
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld).toArray(position, (vAt + k) * 3);
      v.fromBufferAttribute(nor, k).transformDirection(m.matrixWorld).toArray(normal, (vAt + k) * 3);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) index[iAt + k] = g.index.getX(k) + vAt;
    else for (let k = 0; k < pos.count; k++) index[iAt + k] = k + vAt;
    vAt += pos.count;
    iAt += g.index ? g.index.count : pos.count;
  }
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(position, 3));
  out.setAttribute("normal", new BufferAttribute(normal, 3));
  out.setIndex(new BufferAttribute(index, 1));
  return out;
}

function easeInOut(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function approach(value: number, goal: number, step: number): number {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}
