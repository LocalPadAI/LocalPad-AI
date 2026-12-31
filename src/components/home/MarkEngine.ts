import { isSoftware } from '@/lib/gpu';
import { MarkSpring, markFor } from '@/lib/mark';

/** Half the canvas in rosette units. The disc is 30, the rest is room for the lace around it. */
export const MARK_VIEW = 39;

/** Every point leans in space before it is flattened, so rings at different depths slide over each other. */
const SPACE = `#version 300 es
precision highp float;
uniform vec2 uLean;
vec4 project(vec2 p, float z) {
  float cx = cos(uLean.x), sx = sin(uLean.x), cy = cos(uLean.y), sy = sin(uLean.y);
  vec3 q = vec3(p.x, p.y * cx - z * sx, p.y * sx + z * cx);
  q = vec3(q.x * cy + q.z * sy, q.y, -q.x * sy + q.z * cy);
  float w = 1.0 - q.z / 170.0;
  return vec4(q.x / ${MARK_VIEW.toFixed(1)}, -q.y / ${MARK_VIEW.toFixed(1)}, 0.0, w);
}`;

const DISC_VERTEX = `${SPACE}
out vec2 vP;
void main() {
  vP = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * 31.0;
  gl_Position = project(vP, -0.6);
}`;

const DISC_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vP;
uniform vec3 uFrom, uTo;
uniform vec2 uLight;
uniform float uPx;
out vec4 color;
void main() {
  float r = length(vP);
  float cover = clamp((30.0 - r) * uPx + 0.5, 0.0, 1.0);
  if (cover <= 0.0) discard;
  vec2 n = vP / max(r, 0.001);
  vec3 c = mix(uFrom, uTo, clamp((vP.x + vP.y) / 60.0 + 0.5, 0.0, 1.0));
  // Turned metal: light gathers in two fans along the light's direction and falls away across it.
  float along = dot(n, uLight);
  float fan = along * along;
  float body = smoothstep(0.0, 9.0, r);
  c *= 1.0 - 0.13 * body * (1.0 - fan);
  c = mix(c, vec3(1.0, 0.965, 0.91), body * (0.5 * fan * fan * max(along, 0.0) + 0.24 * fan * fan * fan * max(-along, 0.0)));
  // A bevel at the edge and one struck line inside it.
  float bevel = smoothstep(29.05, 29.5, r);
  c = mix(c, along > 0.0 ? vec3(1.0, 0.97, 0.9) : vec3(0.26, 0.17, 0.24), bevel * (along > 0.0 ? along * 0.75 : -along * 0.6));
  color = vec4(c * cover, cover);
}`;

/** One ribbon per instance. Shape 0 is a ring of petals, shape 1 a set of waves around the center. */
const LINE_VERTEX = `${SPACE}
uniform int uShape;
uniform float uSegments, uCount, uTurn, uZ, uHalf, uReach, uPx, uKnot;
uniform vec4 uPetal;   // rx, ry, offset, tilt
uniform vec4 uRing;    // radius, spread, depth, swell
uniform vec3 uWave;    // waves, swells, phase shift across the set
out float vAcross;
out float vWeight;
out float vRadius;
out vec2 vNormal;
const float TAU = 6.28318530718;
vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.x * s + p.y * c); }
vec2 at(float t, float i) {
  if (uShape == 0) {
    vec2 q = turn(vec2(uPetal.x * cos(t * TAU), uPetal.y * sin(t * TAU)), uPetal.w);
    q.y -= uPetal.z;
    return turn(q, i * TAU / uCount + uTurn);
  }
  float u = i / max(uCount - 1.0, 1.0);
  float a = t * TAU;
  // While a count changes the ends would not meet, so the threads gather at one knot until it settles.
  float seam = min(t, 1.0 - t) * TAU;
  float hold = 1.0 - uKnot * exp(-seam * seam * 26.0);
  float swell = 1.0 + uRing.w * cos(uWave.y * a);
  float r = uRing.x + uRing.y * (u - 0.5) + uRing.z * swell * hold * cos(uWave.x * a + u * uWave.z);
  return turn(vec2(0.0, -r), a + uTurn);
}
void main() {
  float t = float(gl_VertexID >> 1) / uSegments;
  float side = float(gl_VertexID & 1) * 2.0 - 1.0;
  float i = float(gl_InstanceID);
  vec2 p = at(t, i);
  vec2 d = at(t + 0.0004, i) - at(t - 0.0004, i);
  vec2 n = normalize(vec2(d.y, -d.x));
  float reach = uReach + 1.0 / uPx;
  vAcross = side * reach * uPx;
  vNormal = n;
  vRadius = length(p);
  // A new petal slides out from behind the first one, so it only needs to soften as it parts.
  vWeight = uShape == 0 ? clamp((uCount - i) * 7.0, 0.0, 1.0) : 1.0;
  gl_Position = project(p + n * side * reach, uZ);
}`;

const LINE_FRAGMENT = `#version 300 es
precision highp float;
in float vAcross;
in float vWeight;
in float vRadius;
in vec2 vNormal;
uniform vec3 uInk;
uniform vec2 uLight, uFade;
uniform float uHalf, uPx, uAlpha, uLip, uGlint;
out vec4 color;
void main() {
  float d = abs(vAcross), h = uHalf * uPx;
  float facing = dot(normalize(vNormal), uLight);
  float ink = clamp(h - d + 0.5, 0.0, 1.0) * min(1.0, h * 2.0);
  float glint = facing * facing;
  float a = ink * uAlpha * mix(1.0, 0.3 + 1.15 * glint * glint, uGlint);
  a *= 1.0 - smoothstep(uFade.x, uFade.y, vRadius);
  vec3 c = uInk;
  if (uLip > 0.0) {
    // The lit edge of a groove, on the side that faces away from the light.
    float lip = clamp(h + uLip * uPx - d + 0.5, 0.0, 1.0);
    float shine = lip * max(0.0, -facing * sign(vAcross)) * 0.8;
    color = vec4(vec3(1.0, 0.96, 0.88) * shine, shine) * vWeight;
    return;
  }
  color = vec4(c * a, a) * vWeight;
}`;

function build(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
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
    gl.deleteProgram(program);
    return null;
  }
  const names = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!names.has(name)) names.set(name, gl.getUniformLocation(program, name));
    return names.get(name)!;
  };
  return {
    program,
    set(values: Record<string, number | readonly number[]>) {
      for (const [name, v] of Object.entries(values)) {
        if (typeof v === 'number') gl.uniform1f(at(name), v);
        else if (v.length === 2) gl.uniform2f(at(name), v[0]!, v[1]!);
        else if (v.length === 3) gl.uniform3f(at(name), v[0]!, v[1]!, v[2]!);
        else gl.uniform4f(at(name), v[0]!, v[1]!, v[2]!, v[3]!);
      }
    },
    shape(value: 0 | 1) { gl.uniform1i(at('uShape'), value); },
  };
}

const INK = [0.129, 0.098, 0.133] as const;
const REST = [-0.52, -0.76] as const;

/** Null shows an example's artwork instead, and the engine rests behind it. */
export type MarkEngine = { show: (seed: string | null) => void; stop: () => void };

/** Returns null where WebGL 2 is missing. The page then keeps the SVG rosette it already shows. */
export function startMark(stage: HTMLElement, canvas: HTMLCanvasElement, first: string | null): MarkEngine | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl || gl.isContextLost() || isSoftware(gl)) return null;
  const disc = build(gl, DISC_VERTEX, DISC_FRAGMENT);
  const line = build(gl, LINE_VERTEX, LINE_FRAGMENT);
  if (!disc || !line) return null;
  const vertices = gl.createVertexArray();
  gl.bindVertexArray(vertices);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const root = document.documentElement;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const spring = new MarkSpring(markFor(first ?? ''));
  const pointer = { x: 0, y: 0 };
  const lean = { x: 0, y: 0, vx: 0, vy: 0 };
  let knot = 0;
  let turned = 0;
  let clock = 0;
  let last = 0;
  let frame = 0;
  let visible = false;
  let lost = false;
  let idle = first === null;
  let frames = 0;
  let late = 0;
  let slow = false;

  const ring = (count: number, segments: number, values: Record<string, number | readonly number[]>) => {
    line.set({ uSegments: segments, uCount: count, uLip: 0, uGlint: 0, uFade: [90, 91], ...values });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (segments + 1) * 2, Math.ceil(count - 0.0005));
  };

  const draw = () => {
    if (lost || !canvas.width) return;
    const m = spring.now;
    const px = canvas.width / 2 / MARK_VIEW;
    const hair = Math.max(0.055, 0.42 / px);
    // The light follows the pointer, and otherwise wanders a little around the upper left.
    const drift = Math.sin(clock * 0.31) * 0.2;
    const light = [REST[0] + lean.x * 1.25 + drift, REST[1] + lean.y * 1.25 - drift * 0.5];
    const long = Math.hypot(light[0]!, light[1]!);
    if (long > 1) { light[0]! /= long; light[1]! /= long; }
    const space = { uLean: [lean.y * -0.2, lean.x * 0.2], uLight: light, uPx: px };

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(line.program);
    line.set({ ...space, uKnot: knot });
    line.shape(1);
    const wide = Math.max(256, Math.ceil(Math.max(m.rimWaves, m.laceWaves) * 12));
    // Lace: threads in the mark's own metal that come out from under the disc and cross at knots.
    const metal = [m.r0 * 0.6 + m.r1 * 0.4, m.g0 * 0.6 + m.g1 * 0.4, m.b0 * 0.6 + m.b1 * 0.4];
    const lace = { uInk: metal, uHalf: hair, uReach: hair, uAlpha: 0.62, uGlint: 0.8, uFade: [30, 38.4] };
    ring(13, wide, { ...lace, uZ: -2.6, uTurn: turned * 0.8, uRing: [31.4, 5, m.laceDepth, m.laceSwell], uWave: [m.laceWaves, m.petals, 2.2] });
    ring(13, wide, { ...lace, uZ: -1.4, uTurn: -turned * 0.55, uRing: [31.4, 5, m.laceDepth, m.laceSwell], uWave: [m.laceWaves, m.petals, -2.2] });

    gl.useProgram(disc.program);
    disc.set({ ...space, uFrom: [m.r0, m.g0, m.b0], uTo: [m.r1, m.g1, m.b1] });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.useProgram(line.program);

    // Ground: two sets of the same waves turning against each other. Their crossings are the moire.
    const ground = { uInk: INK, uHalf: hair, uReach: hair, uAlpha: 0.32 };
    ring(34, 420, { ...ground, uZ: -1.6, uTurn: turned * 0.7, uRing: [14.6, 25, m.groundDepth, 0], uWave: [m.groundWaves, 0, m.groundTwist] });
    ring(34, 420, { ...ground, uZ: -0.9, uTurn: -turned * 0.7, uRing: [14.6, 25, m.groundDepth, 0], uWave: [m.groundWaves, 0, -m.groundTwist] });
    // Rim: threads woven between the petals and the edge.
    ring(8, wide, { uInk: INK, uHalf: hair, uReach: hair, uAlpha: 0.72, uZ: 0.3, uTurn: -turned, uRing: [26.9, 0, 1.75 / (1 + m.rimSwell), m.rimSwell], uWave: [m.rimWaves, m.petals, 5.498] });
    // The rosette itself: the ellipses of the small mark.
    line.shape(0);
    const tilt = (m.tilt * Math.PI) / 180;
    const petals = { uInk: INK, uZ: 0.4, uTurn: turned * 0.5 };
    // Lit edges first, then every stroke, then a scored line, so no petal lies on top of another.
    const engrave = (count: number, half: number, values: Record<string, number | readonly number[]>) => {
      ring(count, 144, { ...values, uAlpha: 1, uHalf: half, uReach: half + 0.2, uLip: 0.2 });
      ring(count, 144, { ...values, uAlpha: 1, uHalf: half, uReach: half });
      ring(count, 144, { ...values, uAlpha: 0.8, uHalf: hair, uReach: hair, uInk: metal, uGlint: 0.75 });
    };
    engrave(m.petals, 0.6, { ...petals, uPetal: [m.rx, m.ry, m.offset, tilt] });
    if (m.inner > 0.01) {
      const inner = Math.min(1, Math.max(0, m.inner));
      engrave(m.innerPetals, 0.45 * inner, { ...petals, uZ: 0.8, uTurn: turned * -0.5, uPetal: [m.innerRx * inner, m.innerRy * inner, (m.innerRy + 1) * inner, -tilt / 2] });
    }
    stage.dataset.drawn = 'true';
  };

  const paused = () => calm.matches || root.hasAttribute('data-busy');
  const tick = (time: number) => {
    frame = 0;
    if (!visible || idle || document.hidden) return;
    if (paused()) {
      spring.settle();
      knot = 0;
      draw();
      return;
    }
    const gap = last ? time - last : 16;
    const dt = Math.min(0.05, gap / 1000);
    last = time;
    // Where the graphics are too slow for this, the mark turns only while something is changing it.
    if (gap > 38) late++;
    if (++frames === 40) {
      if (late > 28 && !slow) { slow = true; size(); }
      frames = 0;
      late = 0;
    }
    clock += dt;
    turned += dt * 0.035;
    spring.step(dt);
    knot += ((spring.open ? 1 : 0) - knot) * Math.min(1, dt * (spring.open ? 30 : 9));
    for (const [axis, speed] of [['x', 'vx'], ['y', 'vy']] as const) {
      lean[speed] += (46 * (pointer[axis] - lean[axis]) - 10.5 * lean[speed]) * dt;
      lean[axis] += lean[speed] * dt;
    }
    draw();
    const still = !spring.moving && knot < 0.01 && Math.abs(lean.vx) + Math.abs(lean.vy) + Math.abs(pointer.x - lean.x) + Math.abs(pointer.y - lean.y) < 0.004;
    if (!lost && (!slow || !still)) frame = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (frame || !visible || idle || lost) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  };

  const size = () => {
    const ratio = Math.min(slow ? 1 : window.devicePixelRatio || 1, 1600 / Math.max(1, canvas.clientWidth));
    const side = Math.round(canvas.clientWidth * ratio);
    if (side === canvas.width) return;
    canvas.width = side;
    canvas.height = side;
    draw();
  };
  const point = (e: PointerEvent) => {
    if (!visible || idle || calm.matches) return;
    const box = stage.getBoundingClientRect();
    const reach = Math.max(box.width, 360);
    const x = (e.clientX - box.left - box.width / 2) / reach;
    const y = (e.clientY - box.top - box.height / 2) / reach;
    const far = Math.max(1, Math.hypot(x, y));
    pointer.x = x / far;
    pointer.y = y / far;
    wake();
  };
  const rest = () => { pointer.x = 0; pointer.y = 0; wake(); };
  const lose = (e: Event) => {
    e.preventDefault();
    lost = true;
    delete stage.dataset.drawn;
  };

  const seen = new IntersectionObserver((entries) => {
    const entry = entries.at(-1);
    visible = Boolean(entry?.isIntersecting);
    wake();
  }, { rootMargin: '80px' });
  const resize = new ResizeObserver(size);
  const busy = new MutationObserver(wake);
  size();
  draw();
  seen.observe(stage);
  resize.observe(canvas);
  busy.observe(root, { attributeFilter: ['data-busy'] });
  calm.addEventListener('change', wake);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pointermove', point, { passive: true });
  root.addEventListener('pointerleave', rest);
  stage.addEventListener('pointercancel', rest);
  canvas.addEventListener('webglcontextlost', lose);

  return {
    show(seed) {
      if (seed === null) { idle = true; return; }
      spring.aim(markFor(seed));
      if (idle) { spring.settle(); draw(); }
      idle = false;
      wake();
    },
    stop() {
      cancelAnimationFrame(frame);
      visible = false;
      seen.disconnect();
      resize.disconnect();
      busy.disconnect();
      calm.removeEventListener('change', wake);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pointermove', point);
      root.removeEventListener('pointerleave', rest);
      stage.removeEventListener('pointercancel', rest);
      canvas.removeEventListener('webglcontextlost', lose);
      gl.deleteProgram(disc.program);
      gl.deleteProgram(line.program);
      gl.deleteVertexArray(vertices);
      delete stage.dataset.drawn;
    },
  };
}
