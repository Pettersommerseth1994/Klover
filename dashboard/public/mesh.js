// Rav-meshen som flyter: på hilsenen øverst på oversikten og på siden ved innloggingen. Samme tegner som på kloverdata.no
// (assets/app.js, «Rav-meshen som flyter»). De sju fargeflekkene er de samme som --mesh i stil.css, men hver flekk går sin
// egen vei, og flaten bøyes sakte, så fargene renner inn i hverandre. Tegnes i WebGL på et lite lerret som strekkes opp.
// De små kortene, flisene og ikonene har den faste meshen. Uten WebGL, og for dem som har slått av bevegelse, har alle det.
'use strict';
(() => {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  // FART er farten (samme som MESH_FART på kloverdata.no): høyere tall går raskere.
  // skygge: [sted fra 0 til 1, styrke], nedover flaten eller bortover. Mørkere der det står hvit tekst, så den kan leses
  // uansett hvor det lyse er. På hilsenen står teksten til venstre, så høyre side beholder fargene.
  const FART = 1.9, B = 288, H = 180;
  const FLATER = Object.entries({
    '.velk-bg': { bortover: true, skygge: [[0, .5], [.3, .42], [.75, .06], [1, 0]] },
    '.inn-side': { skygge: [[0, .46], [1, .5]] },
  });
  const FS = `precision highp float;
varying vec2 u; uniform float t;
void flekk(inout vec3 f, vec2 p, vec2 c, vec2 r, float slutt, vec3 farge) {
  float a = 1. - clamp(length((p - c) / r) / slutt, 0., 1.);
  f = mix(f, farge, mix(a, a * a * (3. - 2. * a), .6));
}
void main() {
  vec2 p = (u + .22) / 1.44;
  for (float i = 1.; i < 4.; i++) {
    p += .05 / i * vec2(sin(p.y * 5.2 * i + t * .31 + i * 1.7), cos(p.x * 4.6 * i - t * .27 + i * 2.3));
  }
  vec3 f = vec3(.133, .075, .043);
  flekk(f, p, vec2(.46 + .16 * sin(t * .17), 1.04 + .07 * cos(t * .21)), vec2(.64, .46), .76, vec3(.290, .165, .110));
  flekk(f, p, vec2(.66 + .15 * sin(t * .23 + 1.), .40 + .17 * cos(t * .19)), vec2(.30, .34), .70, vec3(.831, .361, .063));
  flekk(f, p, vec2(.94 + .09 * cos(t * .20), .60 + .20 * sin(t * .16 + .6)), vec2(.34, .44), .70, vec3(.831, .361, .063));
  flekk(f, p, vec2(.80 + .10 * sin(t * .15 + 2.), .16 + .09 * cos(t * .22 + .4)), vec2(.42, .46), .72, vec3(.275, .267, .227));
  flekk(f, p, vec2(.44 + .12 * cos(t * .18 + 1.4), .56 + .10 * sin(t * .24)), vec2(.50, .50), .70, vec3(.925, .502, .043));
  flekk(f, p, vec2(.20 + .08 * sin(t * .19 + .8), .36 + .10 * cos(t * .15)), vec2(.46, .52), .72, vec3(.953, .651, .169));
  flekk(f, p, vec2(.12 + .06 * cos(t * .22), .08 + .06 * sin(t * .18 + 1.)), vec2(.34, .40), .70, vec3(1., .796, .420));
  gl_FragColor = vec4(f, 1.);
}`;
  const lerret = () => { const c = document.createElement('canvas'); c.width = B; c.height = H; return c; };
  const bokser = new Map(); // flaten → { c: lerretet, x, skygge, tid, synlig }
  let tegner = null, ramme = 0, sist = 0, vent = 0;

  // Gir et lerret med meshen slik den ser ut ved tiden t, eller false uten WebGL
  function lagTegner() {
    const c = lerret(), gl = c.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return false;
    const pr = gl.createProgram();
    for (const [type, kode] of [[gl.VERTEX_SHADER, 'attribute vec2 a; varying vec2 u; void main() { u = vec2(a.x, -a.y) * .5 + .5; gl_Position = vec4(a, 0., 1.); }'], [gl.FRAGMENT_SHADER, FS]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, kode); gl.compileShader(sh); gl.attachShader(pr, sh);
    }
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'a'), ut = gl.getUniformLocation(pr, 't');
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    // Mister nettleseren WebGL, tar den faste meshen over
    c.addEventListener('webglcontextlost', () => { tegner = false; [...bokser.keys()].forEach(slipp); });
    return t => { gl.uniform1f(ut, t); gl.drawArrays(gl.TRIANGLES, 0, 3); return c; };
  }
  function tegn(m) { m.x.drawImage(tegner(m.tid), 0, 0); m.x.fillStyle = m.skygge; m.x.fillRect(0, 0, B, H); }
  function slipp(boks) { io.unobserve(boks); bokser.get(boks)?.c.remove(); boks.classList.remove('flyt'); bokser.delete(boks); }
  // 30 bilder i sekundet er nok til en så langsom bevegelse. Står stille når flaten ikke er på skjermen.
  function loop(na) {
    const synlige = [...bokser.values()].filter(m => m.synlig);
    ramme = synlige.length ? requestAnimationFrame(loop) : 0;
    if (na - sist < 32) return;
    const steg = Math.min(na - sist, 100) / 1000 * FART; sist = na;
    synlige.forEach(m => { m.tid += steg; tegn(m); });
  }
  const io = new IntersectionObserver(xs => {
    xs.forEach(x => { const m = bokser.get(x.target); if (m) m.synlig = x.isIntersecting; });
    if (!ramme) ramme = requestAnimationFrame(loop);
  });
  // Finner flatene på siden: nye får meshen, og de som er borte, slippes
  function finn() {
    vent = 0;
    bokser.forEach((m, b) => { if (!b.isConnected) slipp(b); else if (m.c.parentNode !== b) { b.append(m.c); b.classList.add('flyt'); } });
    for (const [velger, { bortover, skygge }] of FLATER) for (const b of document.querySelectorAll(velger)) {
      if (bokser.has(b)) continue;
      tegner ??= lagTegner();
      if (!tegner) return;
      const c = lerret(), x = c.getContext('2d', { alpha: false }), g = x.createLinearGradient(0, 0, bortover ? B : 0, bortover ? 0 : H), m = { c, x, skygge: g, tid: 0, synlig: false };
      c.className = 'mesh-fl'; c.setAttribute('aria-hidden', 'true');
      skygge.forEach(([h, s]) => g.addColorStop(h, `rgba(22,9,2,${s})`));
      bokser.set(b, m); tegn(m);
      b.append(c); b.classList.add('flyt'); io.observe(b);
    }
  }
  new MutationObserver(() => { vent ||= requestAnimationFrame(finn); }).observe(document.body, { subtree: true, childList: true });
  finn();
})();
