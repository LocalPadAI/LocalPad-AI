import { forced, isSoftware } from './gpu';
import { isNarrow, sheetsFor, strandsOf, type Arrangement, type Sheet } from './threads';
import { seededRandom } from './rosette';

/**
 * The thread sheets, alive. Every strand is an instanced ribbon whose curve is evaluated in the
 * vertex shader, so the CPU only moves a few springs. With the clock at zero it draws exactly the
 * still sheet of `drawSheet`.
 */

const SEGMENTS = 60;
const HISTORY = 24;
const LIGHTS = 9;

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aStrand; // place in the sheet, opacity, width, own random number
uniform vec4 uPoint[7];
uniform vec4 uMap;
uniform vec2 uSize;
uniform float uScale;
uniform vec2 uSpan;
uniform float uTime;
uniform float uAwake;    // 0 is the still sheet, 1 is the flowing one
uniform float uGather;   // scroll response: the sheet closes towards its knot
uniform vec4 uPointer;   // x, y, strength, radius
uniform vec2 uWake;      // springy drag left behind the pointer
uniform vec2 uPull[${HISTORY}]; // where the knot was held, newest first
uniform float uLit;      // 0 strands, 1 or -1 travelling lights and their direction
out float vS;
out float vX;
out float vAcross;
out float vOpacity;
out float vOwn;
flat out float vWidth;
flat out float vHead;

const float TAU = 6.2831853;

vec2 bezier(vec2 a, vec2 b, vec2 c, vec2 d, float k) {
  float j = 1.0 - k;
  return j * j * j * a + 3.0 * j * j * k * b + 3.0 * j * k * k * c + k * k * k * d;
}
vec2 along(int i, float t) { return uPoint[i].xy + uPoint[i].zw * t; }

vec2 place(float s, float t, out float x) {
  // Neighbours close up and open again as a fold passes, which is what makes the sheen of silk.
  float fold = 0.052 * sin(TAU * (1.45 * t - 0.62 * s) + uTime * 0.36)
             + 0.024 * sin(TAU * (3.2 * t + 0.45 * s) - uTime * 0.27 + 1.7);
  float q = t + fold * uAwake;
  q = mix(q, 0.5 + (q - 0.5) * 0.72, uGather);
  vec2 p = s < 1.0
    ? bezier(along(0, q), along(1, q), along(2, q), along(3, q), s)
    : bezier(along(3, q), along(4, q), along(5, q), along(6, q), s - 1.0);
  float away = abs(s - 1.0);
  float loose = smoothstep(0.0, 1.0, away);
  // The whole sheet breathes around the knot, further out later.
  p.y += uAwake * loose * 0.016 * sin(uTime * 0.31 - away * 2.6 + t * 1.3 + step(1.0, s) * 1.9);
  x = p.x;
  vec2 q2 = p * uMap.xy + uMap.zw;

  // A pull on the knot runs outwards along the strands.
  float reach = min(away, 1.0);
  float late = reach * reach / (reach + 0.14) * float(${HISTORY - 2});
  int at = int(late);
  vec2 pull = mix(uPull[at], uPull[at + 1], fract(late));
  float hold = cos(reach * 1.5707963);
  q2 += pull * hold * hold;

  vec2 d = q2 - uPointer.xy;
  float near = exp(-dot(d, d) / (uPointer.w * uPointer.w)) * smoothstep(0.02, 0.45, away);
  q2 += near * (d * 0.34 * uPointer.z + uWake * (0.75 + 0.5 * aStrand.w));
  return q2;
}

void main() {
  float side = float(gl_VertexID & 1) * 2.0 - 1.0;
  float k = float(gl_VertexID >> 1) / float(${SEGMENTS});
  float s = mix(uSpan.x, uSpan.y, k);
  float t = aStrand.x;
  float x; float unused;
  vec2 here = place(s, t, x);
  vec2 dir = place(s + 0.004, t, unused) - here;
  float len = max(length(dir), 1e-5);
  // The reference strokes in a stretched space, so a strand is thinner where it runs across the stretch.
  float width = aStrand.z * abs(uMap.x * uMap.y) * length(dir / uMap.xy) / len * uScale;
  vHead = 0.0;
  float reach = 0.5 * width + 0.6;
  if (uLit != 0.0) {
    width = 1.25 * uScale;
    reach = 4.5 * uScale;
    vHead = -0.25 + 3.4 * fract(uTime * aStrand.z + aStrand.w);
  }
  vec2 normal = vec2(-dir.y, dir.x) / len;
  vec2 page = here + normal * side * reach / uScale;
  vS = s;
  vX = x;
  vAcross = side * reach;
  vWidth = width;
  vOpacity = aStrand.y;
  vOwn = aStrand.w;
  gl_Position = vec4(page.x / uSize.x * 2.0 - 1.0, 1.0 - page.y / uSize.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in float vS;
in float vX;
in float vAcross;
in float vOpacity;
in float vOwn;
flat in float vWidth;
flat in float vHead;
uniform vec4 uLight[4];
uniform vec4 uLightAt;
uniform float uDrawn;    // 0 to 1, how far the strands have been drawn on
uniform float uFromEdges; // 1 when both ends start at an edge
uniform float uLit;
uniform float uAwake;
uniform float uDensity;
uniform vec2 uPulse;     // distance from the knot, strength
out vec4 color;

void main() {
  vec4 c = vX < uLightAt.y ? mix(uLight[0], uLight[1], clamp((vX - uLightAt.x) / (uLightAt.y - uLightAt.x), 0.0, 1.0))
         : vX < uLightAt.z ? mix(uLight[1], uLight[2], (vX - uLightAt.y) / (uLightAt.z - uLightAt.y))
         : mix(uLight[2], uLight[3], clamp((vX - uLightAt.z) / (uLightAt.w - uLightAt.z), 0.0, 1.0));
  float away = abs(vS - 1.0);
  float alpha;
  if (uLit == 0.0) {
    alpha = c.a * vOpacity * uDensity * clamp(0.5 * vWidth + 0.5 - abs(vAcross), 0.0, min(vWidth, 1.0));
    float ring = (away - uPulse.x) / 0.11;
    alpha *= 1.0 + 2.4 * uPulse.y * exp(-ring * ring);
  } else {
    float behind = uLit > 0.0 ? vHead - vS : vS - (2.0 - vHead);
    float trail = behind > 0.0 ? exp(-behind / 0.075) : exp(-behind * behind / 0.00012);
    float d = abs(vAcross) / vWidth;
    alpha = trail * (0.9 * exp(-d * d * 1.6) + 0.13 * exp(-d * d * 0.16)) * smoothstep(0.02, 0.42, c.a) * uAwake;
    c.rgb = vec3(1.0, 0.945, 0.85);
  }
  float path = uFromEdges > 0.5 ? 1.0 - away : vS * 0.5;
  float front = uDrawn * 1.46 - 0.32 * vOwn;
  alpha *= smoothstep(0.0, 0.14, front - path);
  color = vec4(c.rgb * alpha, alpha);
}`;

/** The quiet part behind the words, taken out of the finished picture the way a CSS mask would. */
const COVER = `#version 300 es
out vec2 vPage;
void main() {
  vPage = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(vPage.x * 2.0 - 1.0, 1.0 - vPage.y * 2.0, 0.0, 1.0);
}`;
const QUIET = `#version 300 es
precision highp float;
in vec2 vPage;
uniform int uMask;
uniform float uHeld;
out vec4 color;
float quiet(vec2 p) {
  if (uMask == 1) return clamp((length((p - vec2(0.5, 0.43)) / vec2(0.32, 0.35)) - 0.42) / 0.58, 0.0, 1.0);
  if (uMask == 2) {
    return mix(0.1, 1.0, smoothstep(uHeld - 0.24, uHeld - 0.08, p.y)) * mix(1.0, 0.3, smoothstep(uHeld + 0.12, uHeld + 0.3, p.y));
  }
  return smoothstep(0.0, 0.16, p.y) * smoothstep(1.0, 0.8, p.y);
}

void main() { color = vec4(quiet(vPage)); }`;

type Program = { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };

function build(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program | null {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (process.env.NODE_ENV !== 'production') console.error(gl.getProgramInfoLog(program), ...(gl.getAttachedShaders(program) ?? []).map((s) => gl.getShaderInfoLog(s)));
    return null;
  }
  const known = new Map<string, WebGLUniformLocation | null>();
  return { program, at: (name) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name)); return known.get(name)!; } };
}

/** The curve parameter where the visible part of x starts and ends. */
function spanOf({ points, visible }: Sheet): [number, number] {
  const x = (s: number) => {
    const o = s < 1 ? 0 : 3;
    const k = s < 1 ? s : s - 1;
    const j = 1 - k;
    return j ** 3 * points[o]![0] + 3 * j * j * k * points[o + 1]![0] + 3 * j * k * k * points[o + 2]![0] + k ** 3 * points[o + 3]![0];
  };
  let from = 0;
  let to = 2;
  while (from < 1 && x(from + 0.01) < visible[0]) from += 0.01;
  while (to > 1 && x(to - 0.01) > visible[1]) to -= 0.01;
  return [from, to];
}

/** Leaves at once, then takes its time to arrive. */
const ease = (x: number) => 1 - (1 - x) ** 1.6;

export type ThreadsGL = {
  resize: () => void;
  run: (on: boolean) => void;
  /** Where the pointer is on the page, or null when it left. */
  point: (at: { x: number; y: number } | null) => void;
  /** Hold the knot at an offset from its place, in CSS pixels, or let it go. */
  pull: (to: { x: number; y: number } | null) => void;
  finish: () => void;
  stop: () => void;
};

export function threadsGL(canvas: HTMLCanvasElement, kind: Arrangement, { introduce, held: heldAt = () => null, onDrawn, onTooSlow }: { introduce: boolean; held?: () => number | null; onDrawn: () => void; onTooSlow: () => void }): ThreadsGL | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true, powerPreference: 'low-power' });
  if (!gl || isSoftware(gl)) return null;
  const shader = build(gl, VERTEX, FRAGMENT);
  const cover = build(gl, COVER, QUIET);
  if (!shader || !cover) return null;
  const { program, at } = shader;
  const bare = gl.createVertexArray();

  const upload = (data: Float32Array) => {
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    return { array, buffer };
  };
  const drawn = sheetsFor(kind, 1440, 900).map((sheet) => {
    const list = strandsOf(sheet);
    const own = seededRandom(sheet.seed + 7);
    const strands = new Float32Array(sheet.strands * 4);
    for (let i = 0; i < sheet.strands; i++) strands.set([list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!, own()], i * 4);
    const lights = new Float32Array(LIGHTS * 4);
    // For a light, the third number is how often it passes: once in 16 to 28 seconds.
    for (let i = 0; i < LIGHTS; i++) lights.set([(i + 0.15 + own() * 0.7) / LIGHTS, 1, 1 / (16 + own() * 12), (i * 0.618 + own() * 0.1) % 1], i * 4);
    return { strands: upload(strands), lights: upload(lights) };
  });

  let w = 0;
  let h = 0;
  let sheets: Sheet[] = [];
  let mark: number | null = null; // where the hero's knot holds a mark
  let spans: [number, number][] = [];
  let quality = 2; // the highest pixel ratio
  let share = 1; // of the strands
  let running = false;
  let frame = 0;
  let last = 0;
  let clock = 0;
  let intro = introduce ? 0 : 1;
  let awake = 0;
  let gather = 0;
  let told = false;
  let held: { x: number; y: number } | null = null;
  let pointer: { x: number; y: number } | null = null;
  let still = 0;
  const follow = { x: 0, y: 0, vx: 0, vy: 0, on: 0 };
  const wake = { x: 0, y: 0, vx: 0, vy: 0 };
  const knot = { x: 0, y: 0, vx: 0, vy: 0 };
  const pulse = { at: 9, power: 0 };
  const history = new Float32Array(HISTORY * 2);
  const shifted = new Float32Array(HISTORY * 2);
  let sampled = 0;

  const size = () => {
    const scale = Math.min(window.devicePixelRatio || 1, quality);
    const cw = Math.round(w * scale);
    const ch = Math.round(h * scale);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    gl.viewport(0, 0, cw, ch);
    return cw / w;
  };

  const draw = () => {
    if (!w || !h || gl.isContextLost()) return;
    const scale = size();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(at('uSize'), w, h);
    gl.uniform1f(at('uScale'), scale);
    gl.uniform1f(at('uTime'), clock);
    gl.uniform1f(at('uAwake'), awake * awake * (3 - 2 * awake));
    gl.uniform1f(at('uGather'), gather);
    gl.uniform4f(at('uPointer'), follow.x, follow.y, follow.on, isNarrow(w) ? 110 : 190);
    gl.uniform2f(at('uWake'), wake.x, wake.y);
    // The newest sample is live, the rest slide between samples, so the wave never steps.
    const between = sampled * 30;
    shifted[0] = knot.x;
    shifted[1] = knot.y;
    for (let i = 1; i < HISTORY; i++) for (const o of [0, 1]) shifted[i * 2 + o] = history[i * 2 + o]! + (history[i * 2 - 2 + o]! - history[i * 2 + o]!) * between;
    gl.uniform2fv(at('uPull'), shifted);
    gl.uniform2f(at('uPulse'), pulse.at, pulse.power);
    gl.uniform1f(at('uDrawn'), ease(intro));
    gl.uniform1f(at('uFromEdges'), kind === 'closing' || mark !== null ? 1 : 0);
    sheets.forEach((sheet, i) => {
      gl.uniform4fv(at('uPoint'), sheet.points.flat());
      gl.uniform4f(at('uMap'), ...sheet.map);
      gl.uniform2f(at('uSpan'), ...spans[i]!);
      gl.uniform4fv(at('uLight'), sheet.light.flatMap(([, r, g, b, a]) => [r / 255, g / 255, b / 255, a]));
      gl.uniform4f(at('uLightAt'), sheet.light[0][0], sheet.light[1][0], sheet.light[2][0], sheet.light[3][0]);
      gl.uniform1f(at('uLit'), 0);
      gl.uniform1f(at('uDensity'), 1 / share);
      gl.bindVertexArray(drawn[i]!.strands.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, Math.round(sheet.strands * share));
      if (!awake) return;
      gl.uniform1f(at('uLit'), sheet.lights);
      gl.bindVertexArray(drawn[i]!.lights.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, LIGHTS);
    });
    gl.useProgram(cover.program);
    gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
    gl.uniform1i(cover.at('uMask'), kind === 'closing' ? 3 : mark !== null ? 2 : 1);
    gl.uniform1f(cover.at('uHeld'), mark ?? 0);
    gl.bindVertexArray(bare);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const spring = (o: { x: number; y: number; vx: number; vy: number }, tx: number, ty: number, stiffness: number, damping: number, dt: number) => {
    o.vx += ((tx - o.x) * stiffness - o.vx * damping) * dt;
    o.vy += ((ty - o.y) * stiffness - o.vy * damping) * dt;
    o.x += o.vx * dt;
    o.y += o.vy * dt;
  };

  const step = (dt: number, gap: number) => {
    clock += dt;
    // The entrance follows the clock on the wall, so late frames shorten it instead of stretching it.
    if (intro < 1) intro = Math.min(1, intro + Math.min(gap, 0.4) / 1.6);
    else awake = Math.min(1, awake + dt / 3.5);
    if (intro >= 1 && !told) {
      told = true;
      onDrawn();
    }
    still += dt;
    const strength = pointer ? (still > 1.2 ? 0.45 : 1) : 0;
    follow.on += (strength - follow.on) * (1 - Math.exp(-dt * (strength > follow.on ? 5 : 1.8)));
    for (let left = dt; left > 0; left -= 1 / 120) {
      const d = Math.min(left, 1 / 120);
      if (pointer) spring(follow, pointer.x, pointer.y, 90, 19, d);
      const speed = Math.hypot(follow.vx, follow.vy);
      const drag = pointer && speed > 1 ? Math.min(speed * 0.09, 88) / speed : 0;
      spring(wake, follow.vx * drag, follow.vy * drag, 34, 4.6, d);
      if (held) spring(knot, held.x, held.y, 70, 13, d);
      else spring(knot, 0, 0, 62, 4.2, d);
    }
    sampled += dt;
    while (sampled >= 1 / 30) {
      sampled -= 1 / 30;
      history.copyWithin(2, 0);
      history[0] = knot.x;
      history[1] = knot.y;
    }
    pulse.at += dt * 0.85;
    pulse.power *= Math.exp(-dt * 1.1);
  };

  // If frames keep arriving late, lower the resolution first and thin the strands after that. If a
  // step does not help, the screen itself is slow, so take the step back and stop looking.
  const steps = [[2, 1], [1.5, 1], [1, 1], [1, 0.6], [1, 0.36]].filter(([ratio], i) => i === 0 || ratio! < (window.devicePixelRatio || 1) || i > 2);
  let level = 0;
  let before = 0;
  let judged = 0;
  let total = 0;
  let stuck = 0;
  const judge = (gap: number) => {
    // Eight frames in a row under 10 a second: no lighter version will do, so give the page back.
    stuck = gap > 0.1 ? stuck + 1 : 0;
    if (stuck >= 8 && !forced()) return onTooSlow();
    if (gap > 0.25 || level < 0) return;
    total += gap;
    judged += 1;
    if (judged < 50) return;
    const mean = total / judged;
    judged = total = 0;
    const apply = (i: number) => { [quality, share] = steps[i] as [number, number]; };
    if (before && mean > before * 0.92) {
      apply(level - 1);
      level = -1;
    } else if (mean > 0.0225 && level < steps.length - 1) {
      before = mean;
      apply(level += 1);
    } else before = 0;
  };

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const gap = (now - last) / 1000;
    if (gap < 0.0125) return; // 60 a second is plenty for silk
    last = now;
    judge(gap);
    if (!running) return;
    if (kind === 'hero') {
      const top = -canvas.getBoundingClientRect().top;
      const goal = Math.min(1, Math.max(0, top / h));
      gather += (goal - gather) * (1 - Math.exp(-gap * 7));
    }
    step(Math.min(gap, 1 / 20), gap);
    draw();
  };

  return {
    resize() {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (!w || !h) return;
      mark = heldAt();
      sheets = sheetsFor(kind, w, h, mark);
      spans = sheets.map(spanOf);
      draw();
    },
    run(on) {
      if (on === running) return;
      running = on;
      cancelAnimationFrame(frame);
      if (!on) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    },
    point(to) {
      if (to && follow.on < 0.02) Object.assign(follow, to, { vx: 0, vy: 0 });
      pointer = to;
      still = 0;
    },
    pull(to) {
      if (held && !to) {
        pulse.at = 0;
        pulse.power = Math.min(1, Math.hypot(knot.x, knot.y) / 110);
      }
      held = to;
    },
    finish() {
      if (intro >= 1) return;
      intro = 1;
      told = true;
      draw();
      onDrawn();
    },
    stop() {
      cancelAnimationFrame(frame);
      for (const { strands, lights } of drawn) for (const { array, buffer } of [strands, lights]) {
        gl.deleteVertexArray(array);
        gl.deleteBuffer(buffer);
      }
      gl.deleteVertexArray(bare);
      gl.deleteProgram(program);
      gl.deleteProgram(cover.program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
