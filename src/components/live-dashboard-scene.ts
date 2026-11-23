/* eslint-disable @typescript-eslint/no-explicit-any */
import type { LiveEvent, LiveSnapshot, LiveSource } from "@/lib/live-dashboard-types";

/**
 * The Live Dashboard's 3D stage: customers on the right, the lines, MegaChat in the middle with
 * its waiting orbit, and the teams on the left. Driven by real events (spawn) and the server's
 * picture (setSnapshot); it never invents traffic.
 *
 * three.js is not a dependency of the app: it is served as static files from
 * /vendor/three-0.160.0 and handed in here already loaded, so the deploy installs nothing.
 * Everything three-shaped is typed `any` for the same reason.
 */

export const BRAND_COLOR: Record<string, string> = {
  birdie: "#3DA5FF",
  melsya: "#B76BF0",
  mismon: "#FF7AA8",
  iboria: "#22D3C5",
  other: "#9AD15B",
};
export const BRAND_NAME: Record<string, string> = {
  birdie: "بيردي",
  melsya: "ميلسا",
  mismon: "مس مون",
  iboria: "إيبوريا",
  other: "أخرى",
};
export const SOURCE_INFO: Record<LiveSource, { name: string; color: string }> = {
  facebook: { name: "فيسبوك", color: "#5B9BFF" },
  instagram: { name: "إنستجرام", color: "#F472B6" },
  snapchat: { name: "سناب شات", color: "#FFE94D" },
};

/** The page follows the app's language switch (Arabic / English). */
export type LiveLang = "ar" | "en";
const BRAND_NAME_EN: Record<string, string> = { birdie: "Birdie", melsya: "Melsya", mismon: "Mismon", iboria: "Iboria", other: "Other" };
const SOURCE_NAME_EN: Record<LiveSource, string> = { facebook: "Facebook", instagram: "Instagram", snapchat: "Snapchat" };
export const brandName = (b: string, lang: LiveLang) => (lang === "en" ? BRAND_NAME_EN[b] : BRAND_NAME[b]) || b;
export const sourceName = (s: LiveSource, lang: LiveLang) => (lang === "en" ? SOURCE_NAME_EN[s] : SOURCE_INFO[s].name);

export type SceneCallbacks = {
  onAgentClick: (username: string) => void;
  onFeed: (color: string, html: string) => void;
};

export type SceneApi = {
  setSnapshot: (snap: LiveSnapshot) => void;
  spawn: (event: LiveEvent) => void;
  setPlaying: (on: boolean) => void;
  setCamera: (mode: "front" | "top" | "follow") => void;
  setBrandOn: (brand: string, on: boolean) => void;
  focusAgent: (username: string | null) => void;
  resize: () => void;
  dispose: () => void;
};

const ORBIT_R = 4.1;
const TRAIL = 9;
const AGENT_GAP_X = 3.8;
const AGENT_GAP_Y = 3.4;
const AGENTS_PER_ROW = 5;
const ROW_NEAR = -8.6;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pad = (n: number) => String(n).padStart(2, "0");
const mmss = (s: number) => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ESCAPES[c] || c);

function hashOf(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Short enough to sit under a seat: the first name, or the first two when the first repeats. */
function shortNames(names: { username: string; name: string }[]): Map<string, string> {
  const first = new Map<string, number>();
  for (const n of names) {
    const f = n.name.trim().split(/\s+/)[0] || n.username;
    first.set(f, (first.get(f) || 0) + 1);
  }
  const out = new Map<string, string>();
  for (const n of names) {
    const parts = n.name.trim().split(/\s+/);
    const f = parts[0] || n.username;
    out.set(n.username, (first.get(f) || 0) > 1 && parts[1] ? `${f} ${parts[1]}` : f);
  }
  return out;
}

export function createScene(
  container: HTMLElement,
  THREE: any,
  OrbitControls: any,
  CSS2DRenderer: any,
  CSS2DObject: any,
  callbacks: SceneCallbacks,
  reduceMotion: boolean,
  lang: LiveLang = "ar",
): SceneApi {
  const L = (ar: string, en: string) => (lang === "en" ? en : ar);
  const SAND = new THREE.Color("#E9D6AE");
  const REPLY = new THREE.Color("#BFFBE0");
  const WAIT = new THREE.Color("#FFC857");
  const LATE = new THREE.Color("#FF5D63");

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x070b18, 1);
  renderer.domElement.className = "lvd-canvas";
  container.appendChild(renderer.domElement);
  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = "lvd-labels";
  container.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x070b18, 0.013);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 500);
  // Framed a little to the left of centre: the numbers panel sits over the right edge, and the
  // customers live there. Still a fixed camera (no rotation).
  const HOME_TARGET = new THREE.Vector3(5, 0, 0);
  const HOME_CAM = new THREE.Vector3(6.5, 8, 54);
  camera.position.copy(HOME_CAM);
  const controls = new OrbitControls(camera, labelRenderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 10;
  controls.maxDistance = 90;
  controls.maxPolarAngle = Math.PI * 0.62;
  // A still camera: labels stay where the eye left them and nothing slides over anything.
  controls.autoRotate = false;
  controls.target.copy(HOME_TARGET);

  // ---------- shared pieces ----------
  const glow = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d") as CanvasRenderingContext2D;
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.22, "rgba(255,255,255,0.75)");
    grd.addColorStop(0.55, "rgba(255,255,255,0.14)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();

  const disposables: any[] = [glow];
  const track = <T,>(o: T): T => {
    disposables.push(o);
    return o;
  };

  function label(html: string, className: string) {
    const anchor = document.createElement("div");
    anchor.className = "lvd-anchor";
    const el = document.createElement("div");
    el.className = className;
    el.innerHTML = html;
    anchor.appendChild(el);
    return { obj: new CSS2DObject(anchor), el };
  }
  function glowSprite(color: any, size: number, opacity: number) {
    const s = new THREE.Sprite(
      track(new THREE.SpriteMaterial({ map: glow, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false })),
    );
    s.scale.setScalar(size);
    return s;
  }
  function rail(group: any, from: any, to: any, color: any, opacity: number, bend = 0.1) {
    const mid = from.clone().lerp(to, 0.5);
    mid.y += (from.y - to.y) * bend;
    const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
    const geo = track(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40)));
    group.add(new THREE.Line(geo, track(new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }))));
  }
  const CORE = new THREE.Vector3(0, 0, 0);
  const coreEdge = (toward: any) => CORE.clone().add(toward.clone().sub(CORE).setLength(2.4));
  const lifted = (a: any, b: any, lift: number) => {
    const m = a.clone().lerp(b, 0.5);
    m.y += lift;
    m.z += rand(-1.5, 1.5);
    return m;
  };

  // ---------- backdrop ----------
  {
    const n = 1400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = rand(70, 160);
      const th = rand(0, Math.PI * 2);
      const ph = Math.acos(rand(-1, 1));
      pos.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.6, r * Math.sin(ph) * Math.sin(th)], i * 3);
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(geo, track(new THREE.PointsMaterial({ color: 0x7f92cc, size: 0.5, transparent: true, opacity: 0.35, depthWrite: false }))));
    const grid = new THREE.PolarGridHelper(36, 18, 9, 96, 0x22305a, 0x161f3d);
    grid.position.y = -12;
    grid.material.transparent = true;
    grid.material.opacity = 0.45;
    track(grid.geometry);
    track(grid.material);
    scene.add(grid);
  }

  // ---------- the core and its waiting orbit ----------
  const core = new THREE.Group();
  const ico = new THREE.Mesh(track(new THREE.IcosahedronGeometry(2.3, 1)), track(new THREE.MeshBasicMaterial({ color: SAND, wireframe: true, transparent: true, opacity: 0.55 })));
  const inner = new THREE.Mesh(track(new THREE.IcosahedronGeometry(1.35, 2)), track(new THREE.MeshBasicMaterial({ color: SAND, transparent: true, opacity: 0.16 })));
  const coreGlow = glowSprite(SAND, 10, 0.42);
  core.add(ico, inner, coreGlow);
  scene.add(core);
  {
    const orbit = new THREE.Mesh(track(new THREE.TorusGeometry(ORBIT_R, 0.025, 8, 160)), track(new THREE.MeshBasicMaterial({ color: WAIT, transparent: true, opacity: 0.35 })));
    orbit.rotation.x = Math.PI / 2;
    scene.add(orbit);
    const t = label(`<b>MegaChat</b><small>${L("التوزيع على الموظفين", "Routing to agents")}</small>`, "lvd-core");
    t.obj.position.set(0, -2.6, 0);
    scene.add(t.obj);
  }

  // ---------- sections rebuilt from the snapshot ----------
  let custGroup = new THREE.Group();
  let lineGroup = new THREE.Group();
  let teamGroup = new THREE.Group();
  scene.add(custGroup, lineGroup, teamGroup);

  const CUST_CENTER = new THREE.Vector3(19, 0, 0);
  type CustPoint = { pos: any; brand: string };
  let custPoints: CustPoint[] = [];
  let custByBrand: Record<string, number[]> = {};
  let custGeo: any = null;
  let custBase: Float32Array = new Float32Array(0);
  const brandZoneLabels = new Map<string, HTMLElement>();

  type LineState = { key: string; label: string; brand: string; pos: any; ring: any; halo: any; tag: HTMLElement; pulse: number };
  const lines = new Map<string, LineState>();
  type TeamState = { id: string; entry: any; door: any; tag: HTMLElement; pulse: number; members: AgentState[] };
  type AgentState = {
    username: string;
    name: string;
    pos: any;
    body: any;
    ring: any;
    halo: any;
    tag: HTMLElement;
    team: TeamState;
    pulse: number;
    pending: Set<string>;
    open: number;
    waiting: number;
  };
  const teams = new Map<string, TeamState>();
  const agents = new Map<string, AgentState>();
  let rosterSig = "";
  let linesSig = "";
  let brandsSig = "";
  const brandOn: Record<string, boolean> = {};

  function clearGroup(group: any) {
    group.traverse((o: any) => {
      if (o.isCSS2DObject && o.element?.parentNode) o.element.parentNode.removeChild(o.element);
    });
    scene.remove(group);
  }

  function buildCustomers(brandWeights: Record<string, number>) {
    clearGroup(custGroup);
    custGroup = new THREE.Group();
    scene.add(custGroup);
    brandZoneLabels.clear();
    custPoints = [];
    custByBrand = {};
    const keys = Object.keys(brandWeights);
    const total = keys.reduce((s, k) => s + brandWeights[k], 0) || 1;
    const positions: number[] = [];
    const colors: number[] = [];
    let start = 0;
    for (const k of keys) {
      const share = brandWeights[k] / total;
      const span = share * Math.PI * 2;
      const count = Math.round(120 + 420 * share);
      custByBrand[k] = [];
      const c = new THREE.Color(BRAND_COLOR[k] || BRAND_COLOR.other);
      for (let i = 0; i < count; i++) {
        const a = Math.sqrt(Math.random()) * 1.05;
        const b = start + rand(0.04, Math.max(0.05, span - 0.04));
        const R = 8 + rand(-0.5, 0.5);
        const p = new THREE.Vector3(-Math.cos(a), Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b)).multiplyScalar(R).add(CUST_CENTER);
        custByBrand[k].push(custPoints.length);
        custPoints.push({ pos: p, brand: k });
        positions.push(p.x, p.y, p.z);
        colors.push(c.r, c.g, c.b);
      }
      const mid = start + span / 2;
      const lp = new THREE.Vector3(-Math.cos(0.75), Math.sin(0.75) * Math.cos(mid), Math.sin(0.75) * Math.sin(mid)).multiplyScalar(8.8).add(CUST_CENTER);
      const zl = label(esc(brandName(k, lang)), "lvd-zone");
      zl.obj.position.copy(lp);
      custGroup.add(zl.obj);
      brandZoneLabels.set(k, zl.el);
      start += span;
    }
    custGeo = track(new THREE.BufferGeometry());
    custGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    custGeo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    custBase = Float32Array.from(colors);
    custGroup.add(
      new THREE.Points(
        custGeo,
        track(new THREE.PointsMaterial({ size: 0.42, vertexColors: true, map: glow, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false })),
      ),
    );
    const zl = label(L("العملاء", "Customers"), "lvd-zone big");
    zl.obj.position.set(CUST_CENTER.x, 11.2, -1);
    custGroup.add(zl.obj);
    applyBrandFilter();
  }

  function buildLines(list: LiveSnapshot["lines"]) {
    clearGroup(lineGroup);
    lineGroup = new THREE.Group();
    scene.add(lineGroup);
    lines.clear();
    const n = list.length;
    list.forEach((line, i) => {
      const y = n === 1 ? 0 : 7.8 - i * (15.6 / (n - 1));
      const z = -Math.pow(y / 7.8, 2) * 2.4;
      const pos = new THREE.Vector3(8, y, z);
      const color = new THREE.Color(BRAND_COLOR[line.brand] || BRAND_COLOR.other);
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.85, 0.07, 12, 48)), track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })));
      ring.position.copy(pos);
      ring.rotation.y = Math.PI / 2;
      const halo = glowSprite(color, 3.2, 0.25);
      halo.position.copy(pos);
      const kind = line.kind === "cloud" ? L("رسمي", "Official") : "Evolution";
      const tag = label(`<i style="--c:${BRAND_COLOR[line.brand] || BRAND_COLOR.other}"></i>${esc(line.label)} <em>${kind}</em>`, "lvd-line");
      tag.obj.position.copy(pos);
      lineGroup.add(ring, halo, tag.obj);
      rail(lineGroup, pos, coreEdge(pos), color, 0.18);
      lines.set(line.key, { key: line.key, label: line.label, brand: line.brand, pos, ring, halo, tag: tag.el, pulse: 0 });
    });
    applyBrandFilter();
  }

  function capsulePoints(x0: number, x1: number, y0: number, y1: number, r: number) {
    const pts: any[] = [];
    const corners: [number, number, number][] = [
      [x1 - r, y1 - r, 0],
      [x0 + r, y1 - r, Math.PI / 2],
      [x0 + r, y0 + r, Math.PI],
      [x1 - r, y0 + r, Math.PI * 1.5],
    ];
    for (const [cx, cy, a0] of corners) {
      for (let i = 0; i <= 10; i++) {
        const a = a0 + (i / 10) * (Math.PI / 2);
        pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
      }
    }
    return pts;
  }

  function buildTeams(list: LiveSnapshot["teams"]) {
    const pending = new Map<string, Set<string>>();
    for (const [u, a] of agents) pending.set(u, a.pending);
    clearGroup(teamGroup);
    teamGroup = new THREE.Group();
    scene.add(teamGroup);
    teams.clear();
    agents.clear();
    const names = shortNames(list.flatMap((t) => t.agents.map((a) => ({ username: a.username, name: a.name }))));

    // Stack the team blocks top to bottom; each block is rows of up to five seats. A block is
    // its title (TITLE_H), the frame around its seats with every name inside it, and a gap.
    const TITLE_H = 2.0;
    const blocks = list.map((t) => Math.max(1, Math.ceil(t.agents.length / AGENTS_PER_ROW)));
    const blockH = (rows: number) => TITLE_H + 0.95 + (rows - 1) * AGENT_GAP_Y + 2.8 + 1.0;
    const totalH = blocks.reduce((s, rows) => s + blockH(rows), 0);
    let top = Math.min(11.5, totalH / 2);
    const firstTop = top;
    list.forEach((team, ti) => {
      const rows = blocks[ti];
      const cols = Math.min(AGENTS_PER_ROW, Math.max(1, team.agents.length));
      const z = ti % 2 ? 0.5 : -0.5;
      const color = new THREE.Color(team.color);
      const y1 = top - TITLE_H;
      const yTop = y1 - 0.95;
      const x1 = ROW_NEAR + 1.9;
      const x0 = ROW_NEAR - (cols - 1) * AGENT_GAP_X - 1.9;
      const y0 = yTop - (rows - 1) * AGENT_GAP_Y - 2.8;
      const outline = capsulePoints(x0, x1, y0, y1, 0.9);
      const fill = new THREE.Mesh(
        track(new THREE.ShapeGeometry(new THREE.Shape(outline))),
        track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false })),
      );
      fill.position.z = z;
      const frame = new THREE.Line(
        track(new THREE.BufferGeometry().setFromPoints([...outline, outline[0]].map((p: any) => new THREE.Vector3(p.x, p.y, z)))),
        track(new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false })),
      );
      const entry = new THREE.Vector3(x1, yTop, z);
      const door = glowSprite(color, 1.6, 0.35);
      door.position.copy(entry);
      const tl = label(`<b style="color:${team.color}">${esc(team.name)}</b><small>—</small>`, "lvd-team");
      tl.obj.position.set((x0 + x1) / 2, y1, z);
      teamGroup.add(fill, frame, door, tl.obj);
      rail(teamGroup, coreEdge(entry), entry, SAND, 0.16, 0.05);
      const ts: TeamState = { id: team.id, entry, door, tag: tl.el, pulse: 0, members: [] };
      teams.set(team.id, ts);

      team.agents.forEach((a, i) => {
        const row = Math.floor(i / AGENTS_PER_ROW);
        const col = i % AGENTS_PER_ROW;
        const pos = new THREE.Vector3(ROW_NEAR - col * AGENT_GAP_X, yTop - row * AGENT_GAP_Y, z);
        const body = new THREE.Mesh(track(new THREE.SphereGeometry(0.3, 24, 16)), track(new THREE.MeshBasicMaterial({ color: 0xdfe6ff })));
        body.position.copy(pos);
        const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.62, 0.045, 10, 48)), track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65 })));
        ring.position.copy(pos);
        ring.rotation.y = Math.PI / 2;
        const halo = glowSprite(color, 2.2, 0.22);
        halo.position.copy(pos);
        const tag = label(`<b><span class="st"></span>${esc(names.get(a.username) || a.name)}</b><small>—</small>`, "lvd-agent");
        tag.el.tabIndex = 0;
        tag.el.setAttribute("role", "button");
        tag.el.setAttribute("title", a.name);
        tag.el.setAttribute("aria-label", L(`شغل ${a.name}`, `${a.name}'s work`));
        tag.el.addEventListener("pointerdown", (e) => e.stopPropagation());
        tag.el.addEventListener("click", () => callbacks.onAgentClick(a.username));
        tag.el.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            callbacks.onAgentClick(a.username);
          }
        });
        tag.obj.position.copy(pos);
        teamGroup.add(body, ring, halo, tag.obj);
        const state: AgentState = {
          username: a.username,
          name: a.name,
          pos,
          body,
          ring,
          halo,
          tag: tag.el,
          team: ts,
          pulse: 0,
          pending: pending.get(a.username) || new Set(),
          open: a.open,
          waiting: a.waiting,
        };
        agents.set(a.username, state);
        ts.members.push(state);
      });
      top = y0 - 1.0;
    });
    const zl = label(L("الموظفين", "Agents"), "lvd-zone big");
    zl.obj.position.set(ROW_NEAR - 8, firstTop + 1.0, 0);
    teamGroup.add(zl.obj);
  }

  function refreshTags(snap: LiveSnapshot) {
    for (const team of snap.teams) {
      const ts = teams.get(team.id);
      if (!ts) continue;
      const open = team.agents.reduce((n, a) => n + a.open, 0);
      const waiting = team.agents.reduce((n, a) => n + a.waiting, 0);
      const small = ts.tag.querySelector("small");
      if (small) small.textContent = L(
        `${team.agents.length} موظفين · ${open} مفتوحة · ${waiting} مستنية رد`,
        `${team.agents.length} agents · ${open} open · ${waiting} waiting`,
      );
      for (const a of team.agents) {
        const st = agents.get(a.username);
        if (!st) continue;
        st.open = a.open;
        st.waiting = a.waiting;
        // The server knows who is waiting on whom; the screen's own list follows it.
        st.pending = new Set(a.conversations.filter((c) => c.waitingSec !== null).map((c) => c.customer));
        const dot = st.tag.querySelector(".st");
        if (dot) dot.className = `st${a.waiting >= 5 ? " busy" : ""}`;
        // Two small counts under the name: open conversations, and how many wait for a reply.
        const s = st.tag.querySelector("small");
        if (s) {
          s.innerHTML = a.open === 0
            ? L("فاضي", "Free")
            : `<span class="o" title="${L("محادثات آخر 24 ساعة", "Conversations, last 24 h")}">${a.open}</span>${a.waiting ? `<span class="w" title="${L("مستنيين رد", "Waiting for a reply")}">${a.waiting}</span>` : ""}`;
        }
      }
    }
  }

  // ---------- particles ----------
  const pool: any[] = [];
  function sprite() {
    const s =
      pool.pop() ||
      new THREE.Sprite(track(new THREE.SpriteMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    s.visible = true;
    if (!s.parent) scene.add(s);
    return s;
  }
  function release(s: any) {
    s.visible = false;
    pool.push(s);
  }
  type Flight = { curve: any; t: number; duration: number; head: any; trail: any[]; history: any[]; brand: string; size: number; ride: any; keepHead?: boolean; onArrive?: (f: Flight) => void };
  const flights = new Set<Flight>();
  function fly(o: { points: any[]; color: any; size?: number; duration: number; brand: string; head?: any; ride?: any; onArrive?: (f: Flight) => void }): Flight {
    const curve = new THREE.CatmullRomCurve3(o.points, false, "centripetal");
    const h = o.head || sprite();
    h.material.color.copy(o.color);
    h.material.opacity = 1;
    const size = o.size ?? 0.9;
    h.scale.setScalar(size);
    const trail = Array.from({ length: TRAIL }, () => {
      const t = sprite();
      t.material.color.copy(o.color);
      t.visible = false;
      return t;
    });
    const f: Flight = { curve, t: 0, duration: o.duration, head: h, trail, history: [], brand: o.brand, size, ride: o.ride || null, onArrive: o.onArrive };
    flights.add(f);
    return f;
  }
  function sourceTag(source: LiveSource) {
    const info = SOURCE_INFO[source];
    const r = label(`<i></i>${sourceName(source, lang)}`, "lvd-ride");
    r.el.style.setProperty("--c", info.color);
    scene.add(r.obj);
    return r.obj;
  }
  function dropTag(obj: any) {
    if (!obj) return;
    scene.remove(obj);
    if (obj.element?.parentNode) obj.element.parentNode.removeChild(obj.element);
  }
  const ripples = new Set<any>();
  function ripple(pos: any, color: any) {
    const s = sprite();
    s.position.copy(pos);
    s.material.color.copy(color);
    s.userData.age = 0;
    ripples.add(s);
  }

  type Waiting = { customer: string; brand: string; sprite: any; ride: any; theta: number; since: number; lateLogged: boolean };
  const queue = new Map<string, Waiting>();
  const lastIn = new Map<string, number>();
  let lateAfterSec = 600;

  function custPos(customer: string, brand: string) {
    const list = custByBrand[brand] || custByBrand[Object.keys(custByBrand)[0]] || [];
    if (!list.length) return CUST_CENTER.clone();
    return custPoints[list[hashOf(customer) % list.length]].pos;
  }
  function lineFor(e: { line: string; brand: string }): LineState | null {
    return lines.get(e.line) || [...lines.values()].find((l) => l.brand === e.brand) || null;
  }

  function park(customer: string, brand: string, head: any, ride: any, sinceMs: number) {
    const old = queue.get(customer);
    if (old) {
      release(old.sprite);
      dropTag(old.ride);
    }
    queue.set(customer, { customer, brand, sprite: head, ride, theta: rand(-0.5, 0.5), since: sinceMs, lateLogged: false });
  }

  function spawn(e: LiveEvent) {
    const brand = BRAND_COLOR[e.brand] ? e.brand : "other";
    const color = new THREE.Color(BRAND_COLOR[brand]);
    const line = lineFor(e);
    const agent = e.owner ? agents.get(e.owner) || null : null;
    const from = custPos(e.customer, brand);
    const via = line ? line.pos : coreEdge(from);
    const at = Date.parse(e.at) || Date.now();

    if (e.kind === "in") {
      lastIn.set(e.customer, at);
      ripple(from, color);
      if (line) line.pulse = 1;
      const ride = e.source ? sourceTag(e.source) : null;
      const pts = [from, lifted(from, via, rand(1.5, 3.5)), via, coreEdge(via)];
      const where = line ? line.label : brandName(brand, lang);
      const src = e.source
        ? ` · ${L("من إعلان على", "from an ad on")} <span class="src" style="--c:${SOURCE_INFO[e.source].color}">${sourceName(e.source, lang)}</span>`
        : "";
      if (agent) {
        const door = agent.team.entry;
        pts.push(CORE.clone().add(new THREE.Vector3(0, rand(-0.6, 0.6), rand(-0.6, 0.6))), coreEdge(door), door, lifted(door, agent.pos, 0.7), agent.pos);
        fly({
          points: pts, color, duration: 3.6, brand, ride,
          onArrive: () => {
            agent.pulse = 1;
            agent.pending.add(e.customer);
          },
        });
        callbacks.onFeed(
          BRAND_COLOR[brand],
          L(
            `رسالة من عميل ${esc(brandName(brand, lang))} على <b>${esc(where)}</b> ← ${esc(agent.name)}${src}`,
            `${esc(brandName(brand, lang))} customer on <b>${esc(where)}</b> → ${esc(agent.name)}${src}`,
          ),
        );
      } else {
        const theta = rand(-0.5, 0.5);
        pts.push(new THREE.Vector3(Math.cos(theta) * ORBIT_R, 0, Math.sin(theta) * ORBIT_R));
        fly({
          points: pts, color, duration: 2.8, brand, ride,
          onArrive: (f) => {
            park(e.customer, brand, f.head, f.ride, at);
            f.keepHead = true;
            f.ride = null;
          },
        });
        callbacks.onFeed(BRAND_COLOR[brand], L(`محادثة مستنية توزيع على <b>${esc(where)}</b>${src}`, `Waiting to be assigned on <b>${esc(where)}</b>${src}`));
      }
      return;
    }

    if (e.kind === "assign") {
      const q = queue.get(e.customer);
      if (!q || !agent) return;
      queue.delete(e.customer);
      const door = agent.team.entry;
      agent.team.pulse = 1;
      fly({
        points: [q.sprite.position.clone(), coreEdge(door), lifted(coreEdge(door), door, rand(0.3, 1.0)), door, lifted(door, agent.pos, 0.7), agent.pos],
        color, duration: 2.0, brand, head: q.sprite, ride: q.ride,
        onArrive: () => {
          agent.pulse = 1;
          agent.pending.add(e.customer);
        },
      });
      callbacks.onFeed(
        BRAND_COLOR[brand],
        L(
          `اتوزعت على <b>${esc(agent.name)}</b> بعد ${mmss(Math.max(0, (at - q.since) / 1000))}`,
          `Assigned to <b>${esc(agent.name)}</b> after ${mmss(Math.max(0, (at - q.since) / 1000))}`,
        ),
      );
      return;
    }

    // kind === "out": our reply, from whoever owns the customer.
    const q = queue.get(e.customer);
    if (q) {
      queue.delete(e.customer);
      release(q.sprite);
      dropTag(q.ride);
    }
    const started = lastIn.get(e.customer);
    const waited = started ? Math.max(0, (at - started) / 1000) : null;
    lastIn.delete(e.customer);
    const back = [coreEdge(via), via, lifted(via, from, rand(-3, -1.2)), from];
    if (agent) {
      agent.pending.delete(e.customer);
      fly({
        points: [agent.pos, lifted(agent.pos, agent.team.entry, -0.7), agent.team.entry, coreEdge(agent.team.entry), CORE.clone().add(new THREE.Vector3(0, rand(-0.5, 0.5), rand(-0.5, 0.5))), ...back],
        color: REPLY, size: 0.75, duration: 3.4, brand,
        onArrive: () => ripple(from, REPLY),
      });
      const after = waited !== null && waited < 6 * 3600 ? ` <span class="ok">${L("بعد", "after")} ${mmss(waited)}</span>` : "";
      callbacks.onFeed(
        "#BFFBE0",
        L(`<b>${esc(agent.name)}</b> ردّ على عميل ${esc(brandName(brand, lang))}${after}`, `<b>${esc(agent.name)}</b> replied to a ${esc(brandName(brand, lang))} customer${after}`),
      );
    } else {
      fly({ points: [CORE.clone(), ...back], color: REPLY, size: 0.75, duration: 2.6, brand, onArrive: () => ripple(from, REPLY) });
    }
  }

  // ---------- snapshot ----------
  function setSnapshot(snap: LiveSnapshot) {
    lateAfterSec = snap.kpis.lateAfterSec || 600;
    const brands = [...new Set(snap.lines.map((l) => (BRAND_COLOR[l.brand] ? l.brand : "other")))];
    for (const b of brands) if (brandOn[b] === undefined) brandOn[b] = true;
    // Each brand gets a sector of the dish; the small ones at least a quarter of the largest,
    // so their names do not pile up on each other.
    const counts = brands.map((b) => snap.kpis.brandDay[b] || 0);
    const most = Math.max(4, ...counts);
    const weights: Record<string, number> = {};
    brands.forEach((b, i) => {
      weights[b] = Math.max(counts[i], most * 0.25);
    });
    const bSig = brands.join(",");
    if (bSig !== brandsSig) {
      brandsSig = bSig;
      buildCustomers(weights);
    }
    const lSig = snap.lines.map((l) => `${l.key}:${l.label}:${l.brand}`).join("|");
    if (lSig !== linesSig) {
      linesSig = lSig;
      buildLines(snap.lines);
    }
    const rSig = snap.teams.map((t) => `${t.id}:${t.agents.map((a) => a.username).join(",")}`).join("|");
    if (rSig !== rosterSig) {
      rosterSig = rSig;
      buildTeams(snap.teams);
    }
    refreshTags(snap);
    // Customers already waiting with nobody on them start in the orbit.
    for (const c of snap.unassigned) {
      if (queue.has(c.customer)) continue;
      const brand = BRAND_COLOR[c.brand] ? c.brand : "other";
      const s = sprite();
      s.material.color.copy(new THREE.Color(BRAND_COLOR[brand]));
      s.scale.setScalar(0.95);
      park(c.customer, brand, s, c.source ? sourceTag(c.source) : null, Date.now() - (c.waitingSec || 0) * 1000);
    }
    const stillWaiting = new Set(snap.unassigned.map((c) => c.customer));
    for (const [key, q] of queue) {
      // The picture says this customer is no longer an unowned wait (answered or assigned
      // while we were not looking): let it go quietly rather than keep a ghost in the orbit.
      if (!stillWaiting.has(key) && Date.now() - q.since > 60_000) {
        queue.delete(key);
        release(q.sprite);
        dropTag(q.ride);
      }
    }
    applyBrandFilter();
  }

  function applyBrandFilter() {
    if (custGeo) {
      const col = custGeo.getAttribute("color");
      custPoints.forEach((c, i) => {
        const f = brandOn[c.brand] === false ? 0.12 : 1;
        col.setXYZ(i, custBase[i * 3] * f, custBase[i * 3 + 1] * f, custBase[i * 3 + 2] * f);
      });
      col.needsUpdate = true;
    }
    for (const l of lines.values()) l.tag.classList.toggle("dim", brandOn[l.brand] === false);
    for (const [b, el] of brandZoneLabels) el.style.opacity = brandOn[b] === false ? "0.25" : "1";
  }

  // ---------- camera ----------
  let camMode: "front" | "top" | "follow" = "front";
  let focusTarget: any = null;
  let focusCam: any = null;
  let followed: Flight | null = null;
  function setCamera(mode: "front" | "top" | "follow") {
    camMode = mode;
    followed = null;
    if (mode === "front") {
      focusTarget = HOME_TARGET.clone();
      focusCam = HOME_CAM.clone().setZ(wide() ? HOME_CAM.z : 76);
    } else if (mode === "top") {
      focusTarget = HOME_TARGET.clone();
      focusCam = new THREE.Vector3(HOME_TARGET.x, wide() ? 58 : 78, 0.01);
    } else {
      focusTarget = null;
    }
    if (mode !== "follow") {
      const m = mode;
      setTimeout(() => {
        if (camMode === m) focusTarget = null;
      }, 1800);
    }
  }
  function focusAgent(username: string | null) {
    const a = username ? agents.get(username) : null;
    if (!a) {
      setCamera(camMode === "follow" ? "front" : camMode);
      return;
    }
    focusTarget = a.pos.clone();
    focusCam = a.pos.clone().add(new THREE.Vector3(9, 2.5, 12));
  }
  controls.addEventListener("start", () => {
    focusTarget = null;
  });
  const wide = () => container.clientWidth / Math.max(1, container.clientHeight) > 1.1;

  // ---------- loop ----------
  let playing = !reduceMotion;
  let raf = 0;
  let last = performance.now();
  function frame(now: number) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const motion = playing ? dt : 0;

    ico.rotation.y += motion * 0.25;
    ico.rotation.x += motion * 0.08;
    inner.rotation.y -= motion * 0.4;
    coreGlow.material.opacity = 0.36 + Math.sin(now / 900) * 0.06;

    for (const f of flights) {
      f.t += motion / f.duration;
      const e = ease(Math.min(f.t, 1));
      const p = f.curve.getPointAt(e);
      f.head.position.copy(p);
      if (f.ride) {
        f.ride.position.copy(p);
        f.ride.visible = brandOn[f.brand] !== false;
      }
      f.history.unshift(p.clone());
      if (f.history.length > TRAIL) f.history.length = TRAIL;
      const show = brandOn[f.brand] !== false;
      f.head.visible = show;
      f.trail.forEach((s, i) => {
        const hp = f.history[i + 1];
        if (!hp) {
          s.visible = false;
          return;
        }
        s.visible = show;
        s.position.copy(hp);
        const k = 1 - (i + 1) / (TRAIL + 1);
        s.scale.setScalar(f.size * 0.75 * k);
        s.material.opacity = 0.55 * k;
      });
      if (f.t >= 1) {
        flights.delete(f);
        f.trail.forEach(release);
        f.onArrive?.(f);
        if (f.ride) dropTag(f.ride);
        let parked = false;
        for (const q of queue.values()) if (q.sprite === f.head) parked = true;
        let flying = false;
        for (const g of flights) if (g.head === f.head) flying = true;
        if (!f.keepHead && !parked && !flying) release(f.head);
        if (followed === f) followed = null;
      }
    }

    for (const q of queue.values()) {
      q.theta += motion * 0.35;
      const wait = (Date.now() - q.since) / 1000;
      q.sprite.position.set(Math.cos(q.theta) * ORBIT_R, Math.sin(q.theta * 3) * 0.15, Math.sin(q.theta) * ORBIT_R);
      const late = wait > lateAfterSec;
      if (late && !q.lateLogged) {
        q.lateLogged = true;
        callbacks.onFeed(
          "#FF5D63",
          L(
            `<span class="late">متأخرة:</span> عميل ${esc(brandName(q.brand, lang))} مستني توزيع من ${mmss(wait)}`,
            `<span class="late">Late:</span> ${esc(brandName(q.brand, lang))} customer unassigned for ${mmss(wait)}`,
          ),
        );
      }
      q.sprite.material.color.copy(late ? LATE : WAIT.clone().lerp(new THREE.Color(BRAND_COLOR[q.brand] || BRAND_COLOR.other), 0.35));
      q.sprite.scale.setScalar(late ? 1.1 + Math.sin(now / 160) * 0.25 : 0.95);
      const show = brandOn[q.brand] !== false;
      q.sprite.visible = show;
      if (q.ride) {
        q.ride.position.copy(q.sprite.position);
        q.ride.visible = show;
      }
    }

    for (const s of ripples) {
      s.userData.age += motion;
      s.scale.setScalar(0.6 + s.userData.age * 4);
      s.material.opacity = Math.max(0, 0.9 - s.userData.age * 1.3);
      if (s.userData.age > 0.7) {
        ripples.delete(s);
        release(s);
      }
    }

    for (const l of lines.values()) {
      l.pulse = Math.max(0, l.pulse - motion * 1.8);
      const on = brandOn[l.brand] !== false;
      l.ring.scale.setScalar(1 + l.pulse * 0.35);
      l.halo.material.opacity = on ? 0.18 + l.pulse * 0.5 : 0.03;
      l.ring.material.opacity = on ? 0.9 : 0.15;
    }
    for (const t of teams.values()) {
      t.pulse = Math.max(0, t.pulse - motion * 1.6);
      t.door.material.opacity = 0.3 + t.pulse * 0.6;
      t.door.scale.setScalar(1.6 + t.pulse * 1.2);
    }
    for (const a of agents.values()) {
      a.pulse = Math.max(0, a.pulse - motion * 1.5);
      const load = Math.min(1, a.open / 25);
      const typing = a.pending.size > 0;
      a.ring.scale.setScalar(1 + load * 0.5 + a.pulse * 0.3);
      a.ring.rotation.x += motion * (typing ? 2.2 : 0.3);
      a.halo.material.opacity = 0.14 + load * 0.25 + a.pulse * 0.4;
      a.body.material.color.set(a.waiting >= 5 ? 0xffd27a : 0xdfe6ff);
    }

    // camera
    if (focusTarget) {
      controls.target.lerp(focusTarget, Math.min(1, dt * 2.5));
      camera.position.lerp(focusCam, Math.min(1, dt * 2));
    } else if (camMode === "follow") {
      if (!followed || !flights.has(followed)) {
        const candidates = [...flights].filter((f) => brandOn[f.brand] !== false && f.t < 0.3 && f.duration > 2);
        followed = candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : null;
      }
      if (followed) {
        const p = followed.head.position;
        controls.target.lerp(p, Math.min(1, dt * 3));
        camera.position.lerp(p.clone().add(new THREE.Vector3(5, 3.5, 9)), Math.min(1, dt * 1.6));
      }
    }
    controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  if (!wide()) camera.position.set(HOME_CAM.x, 10, 76);
  raf = requestAnimationFrame(frame);

  return {
    setSnapshot,
    spawn,
    setPlaying: (on) => {
      playing = on;
    },
    setCamera,
    setBrandOn: (brand, on) => {
      brandOn[brand] = on;
      applyBrandFilter();
    },
    focusAgent,
    resize,
    dispose: () => {
      cancelAnimationFrame(raf);
      controls.dispose();
      for (const d of disposables) d?.dispose?.();
      renderer.dispose();
      renderer.domElement.remove();
      labelRenderer.domElement.remove();
    },
  };
}
