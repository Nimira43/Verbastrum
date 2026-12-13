// WebGL CRT monitor: barrel curvature, scanlines, phosphor glow,
// vignette and a gentle flicker. The text canvas is uploaded as a
// texture whenever the screen changes.

import { TEX_W, TEX_H, CELL_H } from './TextRenderer.js'
import { ROWS } from './Screen.js'

export const PHOSPHORS = [
  { name: 'amber', tint: [1.0, 0.68, 0.12] },
  { name: 'green', tint: [0.3, 1.0, 0.42] },
  { name: 'white', tint: [0.88, 0.93, 1.0] },
]

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  vUv.y = 1.0 - vUv.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

const FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexSize;
uniform float uLines;
uniform float uTime;
uniform float uCurve;
uniform vec3 uTint;

vec2 curve(vec2 uv) {
  uv = uv * 2.0 - 1.0;
  vec2 off = abs(uv.yx) / vec2(5.5, 4.5);
  uv = uv + uv * off * off * uCurve;
  return uv * 0.5 + 0.5;
}

float lum(vec2 uv) {
  return texture2D(uTex, uv).r;
}

void main() {
  vec2 uv = curve(vUv);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec2 px = 1.0 / uTexSize;
  float base = lum(uv);

  // Two-ring phosphor glow
  float near = 0.0;
  float far = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398;
    vec2 dir = vec2(cos(a), sin(a));
    near += lum(uv + dir * px * 3.0);
    far += lum(uv + dir * px * 9.0);
  }
  near /= 8.0;
  far /= 8.0;
  float v = base + near * 0.35 + far * 0.18;

  // Scanlines: one dark gap between every row of logical pixels
  float scan = mix(0.62, 1.0, abs(sin(uv.y * uLines * 3.14159)));
  v *= scan;

  // Vignette
  float vig = pow(16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y), 0.18);
  v *= vig;

  // Mains-hum flicker and a little noise
  v *= 0.985 + 0.015 * sin(uTime * 0.11);
  float n = fract(sin(dot(uv * uTime * 0.001, vec2(12.9898, 78.233))) * 43758.5453);
  v += (n - 0.5) * 0.025;

  // Faint lit-glass background so black isn't dead black
  vec3 col = uTint * v + uTint * 0.018 * vig;
  col = pow(max(col, 0.0), vec3(0.95));
  gl_FragColor = vec4(col, 1.0);
}
`

export class Crt {
  constructor(canvas, source) {
    this.canvas = canvas
    this.source = source
    this.phosphor = 0
    this.curve = 1
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false })
    if (!gl) throw new Error('WebGL is not available')
    this.gl = gl
    this.program = this.link(VERT, FRAG)
    gl.useProgram(this.program)

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    )
    const aPos = gl.getAttribLocation(this.program, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    this.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    this.u = {}
    for (const n of ['uTexSize', 'uLines', 'uTime', 'uCurve', 'uTint']) {
      this.u[n] = gl.getUniformLocation(this.program, n)
    }

    this.restore()
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  link(vs, fs) {
    const gl = this.gl
    const compile = (type, src) => {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(s))
      }
      return s
    }
    const p = gl.createProgram()
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs))
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p))
    }
    return p
  }

  // Fit a 4:3 monitor into the window
  resize() {
    const margin = 40
    const w = Math.max(320, window.innerWidth - margin)
    const h = Math.max(240, window.innerHeight - margin)
    let cssW = w
    let cssH = (w * 3) / 4
    if (cssH > h) {
      cssH = h
      cssW = (h * 4) / 3
    }
    const dpr = window.devicePixelRatio || 1
    this.canvas.style.width = `${Math.round(cssW)}px`
    this.canvas.style.height = `${Math.round(cssH)}px`
    this.canvas.width = Math.round(cssW * dpr)
    this.canvas.height = Math.round(cssH * dpr)
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height)
  }

  upload() {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.source,
    )
  }

  render(time) {
    const gl = this.gl
    gl.uniform2f(this.u.uTexSize, TEX_W, TEX_H)
    gl.uniform1f(this.u.uLines, ROWS * CELL_H)
    gl.uniform1f(this.u.uTime, time)
    gl.uniform1f(this.u.uCurve, this.curve)
    gl.uniform3fv(this.u.uTint, PHOSPHORS[this.phosphor].tint)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  cyclePhosphor() {
    this.phosphor = (this.phosphor + 1) % PHOSPHORS.length
    this.save()
  }

  toggleCurvature() {
    this.curve = this.curve ? 0 : 1
    this.save()
  }

  save() {
    try {
      localStorage.setItem(
        'verbastrum.crt',
        JSON.stringify({ phosphor: this.phosphor, curve: this.curve }),
      )
    } catch {
      // storage unavailable - settings just won't stick
    }
  }

  restore() {
    try {
      const s = JSON.parse(localStorage.getItem('verbastrum.crt') ?? '{}')
      if (Number.isInteger(s.phosphor))
        this.phosphor = s.phosphor % PHOSPHORS.length
      if (s.curve === 0 || s.curve === 1) this.curve = s.curve
    } catch {
      // ignore
    }
  }
}
