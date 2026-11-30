/* ==========================================================
   sim.js — 공정별 파라미터 시뮬레이션 (process.html의 05 섹션)
   - 슬라이더·버튼으로 공정 조건을 바꾸면 수식으로 결과를 계산하고 SVG 단면을 다시 그림
   - [U3] classList.toggle로 버튼·탭 상태 전환 / input 이벤트로 실시간 갱신
   - 모든 모델은 원리를 보여 주기 위한 "교육용 단순 모델"이라 실제 장비 값과는 차이가 있음
   ========================================================== */
(function () {
  'use strict';

  /* ---------- 공통 도구 ---------- */
  const kB = 8.617e-5;                 // 볼츠만 상수 (eV/K)
  const EPS0 = 8.854e-12;              // 진공 유전율 (F/m)
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fmt = (v, d = 1) => (Number.isFinite(v)
    ? v.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
  const auto = (v) => {
    const a = Math.abs(v);
    return a >= 100 ? fmt(v, 0) : a >= 10 ? fmt(v, 1) : a >= 1 ? fmt(v, 2) : fmt(v, 3);
  };
  const sciParts = (v) => {
    let e = Math.floor(Math.log10(v));
    let m = v / 10 ** e;
    if (m >= 9.95) { m /= 10; e += 1; }
    return [m.toFixed(1), e];
  };
  const sci = (v) => { if (!(v > 0)) return '0'; const [m, e] = sciParts(v); return `${m}×10<sup>${e}</sup>`; };
  const sciSvg = (v) => { if (!(v > 0)) return '0'; const [m, e] = sciParts(v); return `${m}×10<tspan dy="-5" font-size="9">${e}</tspan>`; };
  const nice = (v) => {
    const e = 10 ** Math.floor(Math.log10(v));
    const m = v / e;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * e;
  };
  // 한글 받침에 따라 조사 선택 (예: 구리가 / 루테늄이)
  const josa = (word, withJong, noJong) => {
    const code = word.charCodeAt(word.length - 1) - 0xAC00;
    return word + (code >= 0 && code <= 11171 && code % 28 ? withJong : noJong);
  };
  const hoursText = (h) => (h < 1 ? `${Math.round(h * 60)}분` : `${fmt(h, 1)}시간`);

  // 같은 시드면 같은 결과가 나오는 난수 (웨이퍼 결함 배치를 슬라이더 조작 중에도 일정하게)
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function poisson(lam, r) {
    if (lam > 30) return Math.max(0, Math.round(lam + Math.sqrt(lam) * gauss(r)));
    const L = Math.exp(-lam); let k = 0; let p = 1;
    do { k += 1; p *= r(); } while (p > L);
    return k - 1;
  }
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r()); }
  function gamma(shape, scale, r) {          // Marsaglia–Tsang
    if (shape < 1) return gamma(shape + 1, scale, r) * r() ** (1 / shape);
    const d = shape - 1 / 3; const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x; let v;
      do { x = gauss(r); v = 1 + c * x; } while (v <= 0);
      v = v * v * v;
      const u = r();
      if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v * scale;
    }
  }

  /* ---------- SVG 도우미 ---------- */
  const W = 600; const H = 340;
  const svgWrap = (inner) => `
    <svg class="sim__svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <marker id="sim-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" class="sim-arrowhead"/>
        </marker>
      </defs>
      ${inner}
    </svg>`;
  const txt = (x, y, s, cls = 'sim-t', anchor = 'start') =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="${cls}" text-anchor="${anchor}">${s}</text>`;
  const line = (x1, y1, x2, y2, cls = 'sim-axis', extra = '') =>
    `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="${cls}" ${extra}/>`;
  const rect = (x, y, w, h, cls, extra = '') =>
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" class="${cls}" ${extra}/>`;
  const arrow = (x1, y1, x2, y2, cls = 'sim-arrowline') => line(x1, y1, x2, y2, cls, 'marker-end="url(#sim-arrow)"');
  const dimArrow = (x1, y1, x2, y2) => line(x1, y1, x2, y2, 'sim-arrowline', 'marker-start="url(#sim-arrow)" marker-end="url(#sim-arrow)"');
  const pts = (arr) => arr.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  // 간단한 꺾은선 그래프 틀 (축 + 눈금)
  function axes(box, xmax, ymax, xLabel, yLabel, xFmt = auto, yFmt = auto) {
    const { x0, x1, y0, y1 } = box;
    let s = line(x0, y0, x1, y0) + line(x0, y0, x0, y1);
    [0, 0.5, 1].forEach((f) => {
      const gx = x0 + (x1 - x0) * f; const gy = y0 - (y0 - y1) * f;
      if (f > 0) s += line(gx, y0, gx, y1, 'sim-grid') + line(x0, gy, x1, gy, 'sim-grid');
      s += txt(gx, y0 + 15, f === 0 ? '0' : xFmt(xmax * f), 'sim-tm', 'middle');
      s += txt(x0 - 6, gy + 4, f === 0 ? '0' : yFmt(ymax * f), 'sim-tm', 'end');
    });
    s += txt((x0 + x1) / 2, y0 + 32, xLabel, 'sim-tm', 'middle');
    s += txt(x0, y1 - 10, yLabel, 'sim-tm', 'start');
    return s;
  }

  /* ==========================================================
     1. 웨이퍼 제조 — CZ 성장, Voronkov v/G 기준
     ========================================================== */
  const czSim = {
    key: 'cz',
    title: 'CZ 단결정 성장 — 인상 속도와 결정 결함 (Voronkov 기준)',
    intro: '실리콘 잉곳을 끌어올리는 속도 v와 고체-액체 경계면의 온도 기울기 G의 비율(v/G)이 결정 속 결함 종류를 정해요. 빨리 뽑으면 생산성은 오르지만 빈자리(공공) 결함이, 너무 느리면 끼어든 원자(격자간) 결함이 생겨요.',
    controls: [
      { id: 'dia', label: '웨이퍼 직경', type: 'seg', options: [[200, '200 mm'], [300, '300 mm']], value: 300 },
      { id: 'v', label: '인상 속도 v', type: 'range', min: 0.2, max: 1.6, step: 0.01, value: 0.58, show: (v) => `${fmt(v, 2)} mm/min` },
      { id: 'G', label: '경계면 온도 기울기 G', type: 'range', min: 2.5, max: 6, step: 0.1, value: 4.5, show: (v) => `${fmt(v, 1)} K/mm` },
      { id: 'L', label: '잉곳 몸통 길이', type: 'range', min: 400, max: 2000, step: 50, value: 1500, show: (v) => `${fmt(v, 0)} mm` },
    ],
    presets: [
      { label: '무결함 조건', values: { v: 0.58, G: 4.5 } },
      { label: '빠르게 (생산성↑)', values: { v: 1.2, G: 4.5 } },
      { label: '너무 느리게', values: { v: 0.35, G: 4.5 } },
    ],
    compute(s) {
      const xi = s.v / s.G;
      const LO = 0.122; const HI = 0.138; const XT = 0.13;
      const regime = xi > HI ? 'vac' : xi < LO ? 'int' : 'perfect';
      const tw = s.dia === 300 ? 0.775 : 0.725;            // 웨이퍼 두께 (mm)
      const wafers = Math.floor(s.L / (tw + 0.2));         // 커프·연마 손실 ≈ 0.2 mm
      const hours = s.L / s.v / 60;
      const rcm = s.dia / 20;
      const mass = (Math.PI * rcm * rcm * (s.L / 10) * 2.33) / 1000;

      // --- 그림: 인상 장치 단면 ---
      const cx = 170; const meltY = 284;
      const wpx = s.dia === 300 ? 116 : 80;
      const hb = 50 + (140 * (s.L - 400)) / 1600;
      const top = meltY - hb; const sh = 26;
      let g = '';
      g += rect(22, 228, 14, 92, 'sim-heater', 'rx="3"') + rect(304, 228, 14, 92, 'sim-heater', 'rx="3"');
      g += txt(29, 222, '히터', 'sim-tm', 'middle');
      g += rect(42, meltY - 6, 256, 50, 'sim-crucible', 'rx="12"');
      g += rect(50, meltY, 240, 38, 'sim-melt', 'rx="8"');
      g += txt(170, meltY + 25, 'Si 융액 (~1,420 °C)', 'sim-on', 'middle');
      g += `<polygon points="${pts([[cx - wpx / 2, top], [cx + wpx / 2, top], [cx + 5, top - sh], [cx - 5, top - sh]])}" class="sim-ingot sim-ingot--${regime}"/>`;
      g += rect(cx - wpx / 2, top, wpx, hb, `sim-ingot sim-ingot--${regime}`);
      g += `<ellipse cx="${cx}" cy="${meltY}" rx="${wpx / 2 + 6}" ry="4" class="sim-melt"/>`;
      g += rect(cx - 3, top - sh - 26, 6, 26, 'sim-ingot');
      g += rect(cx - 7, 10, 14, Math.max(4, top - sh - 36), 'sim-shaft');
      g += `<path d="M ${cx - 20} 30 A 20 6 0 1 0 ${cx + 20} 30" class="sim-arrowline" marker-end="url(#sim-arrow)" fill="none"/>`;
      g += txt(cx + 26, 26, '회전', 'sim-tm');
      // 결함 표시 (공공 → 점, 격자간 → 짧은 고리)
      const r = rng(7);
      const n = Math.round(clamp((Math.abs(xi - XT) / XT) * 90, 0, 60));
      for (let i = 0; i < (regime === 'perfect' ? 0 : n); i += 1) {
        const x = cx - wpx / 2 + 8 + r() * (wpx - 16); const y = top + 8 + r() * (hb - 16);
        g += regime === 'vac'
          ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" class="sim-defect-dot"/>`
          : `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="4" ry="1.8" class="sim-defect-loop"/>`;
      }
      g += arrow(cx + wpx / 2 + 22, top + 50, cx + wpx / 2 + 22, top + 6);
      g += txt(cx + wpx / 2 + 30, top + 32, `v = ${fmt(s.v, 2)}`, 'sim-t sim-tb');
      g += txt(cx + wpx / 2 + 30, top + 48, 'mm/min', 'sim-tm');
      g += txt(cx, top + hb / 2 + 4, `${s.dia} mm 잉곳`, 'sim-on', 'middle');

      // --- 그림: v/G 결함 지도 (세로 게이지) ---
      const gy = (x) => 40 + ((0.3 - clamp(x, 0.05, 0.3)) / 0.25) * 260;
      g += txt(430, 26, 'v/G 결함 지도', 'sim-t sim-tb', 'middle');
      g += rect(416, gy(0.3), 28, gy(HI) - gy(0.3), 'sim-zone-vac');
      g += rect(416, gy(HI), 28, gy(LO) - gy(HI), 'sim-zone-perfect');
      g += rect(416, gy(LO), 28, gy(0.05) - gy(LO), 'sim-zone-int');
      [0.3, XT, 0.05].forEach((v) => { g += txt(410, gy(v) + 4, fmt(v, 2), 'sim-tm', 'end'); });
      g += txt(452, gy(0.22), '공공(빈자리) 우세', 'sim-t');
      g += txt(452, gy(0.22) + 16, '→ COP 결함', 'sim-tm');
      g += txt(452, gy(XT) + 4, '무결함 Perfect', 'sim-t sim-tb');
      g += txt(452, gy(0.085), '격자간 원자 우세', 'sim-t');
      g += txt(452, gy(0.085) + 16, '→ 전위 루프', 'sim-tm');
      const my = gy(xi);
      g += line(412, my, 448, my, 'sim-line sim-line--thick');
      g += `<circle cx="430" cy="${my.toFixed(1)}" r="6" class="sim-dot"/>`;

      const verdict = regime === 'perfect'
        ? { level: 'ok', text: `v/G = ${fmt(xi, 3)} — 임계값(≈0.13) 부근이라 공공·격자간 결함이 모두 적은 무결함 결정이에요.` }
        : regime === 'vac'
          ? { level: 'warn', text: '인상 속도가 빨라 빈자리(공공)가 남아요. 뭉치면 COP(결정 기인 구멍)가 생겨 얇은 게이트 산화막 신뢰성을 떨어뜨려요.' }
          : { level: 'warn', text: '인상 속도가 느려 격자 사이에 끼어든 원자가 많아요. 이들이 모이면 전위 루프 결함이 되고 성장 시간도 길어져요.' };

      return {
        svg: svgWrap(g),
        verdict,
        out: [
          ['v/G', `${fmt(xi, 3)} mm²/(min·K)`],
          ['결정 영역', regime === 'perfect' ? '무결함' : regime === 'vac' ? '공공 우세' : '격자간 우세'],
          ['성장 시간', hoursText(hours)],
          ['잉곳 무게', `약 ${fmt(mass, 0)} kg`],
          ['웨이퍼 수', `약 ${wafers.toLocaleString('ko-KR')}장`],
        ],
        formula: `
          <p>ξ = v / G = ${fmt(s.v, 2)} / ${fmt(s.G, 1)} = <b>${fmt(xi, 3)}</b> mm²/(min·K)</p>
          <p>ξ<sub>t</sub> ≈ 0.13 → ξ &gt; ξ<sub>t</sub> 공공 우세, ξ &lt; ξ<sub>t</sub> 격자간 우세</p>
          <p>웨이퍼 수 ≈ L / (두께 ${tw} + 손실 0.2 mm) ≈ <b>${wafers.toLocaleString('ko-KR')}</b>장</p>`,
      };
    },
  };

  /* ==========================================================
     2. 산화 — Deal-Grove 모델 (Jaeger 교재 계수)
     ========================================================== */
  function dealGrove(mode, T, orient) {
    const kT = kB * (T + 273.15);
    const P = mode === 'dry'
      ? { C1: 772, E1: 1.23, C2: 6.23e6, E2: 2.0 }
      : { C1: 386, E1: 0.78, C2: 1.63e8, E2: 2.05 };
    const B = P.C1 * Math.exp(-P.E1 / kT);                       // µm²/h
    const BA = (P.C2 * Math.exp(-P.E2 / kT)) / (orient === '100' ? 1.68 : 1);  // µm/h
    const A = B / BA;
    const x0 = mode === 'dry' ? 0.025 : 0;                       // 건식 초기 급성장 보정 (25 nm)
    const tau = (x0 * x0 + A * x0) / B;
    const x = (t) => (A / 2) * (Math.sqrt(1 + (t + tau) / ((A * A) / (4 * B))) - 1);
    return { B, BA, A, tau, x };
  }
  // SiO₂/Si 박막 간섭색 근사 (R·G·B 대표 파장의 반사율)
  function oxideColor(nm) {
    const n1 = 1.46; const n2 = 3.88;
    const r1 = (1 - n1) / (1 + n1); const r2 = (n1 - n2) / (n1 + n2);
    return [620, 545, 465].map((lam) => {
      const c = Math.cos((4 * Math.PI * n1 * nm) / lam);
      const R = (r1 * r1 + r2 * r2 + 2 * r1 * r2 * c) / (1 + r1 * r1 * r2 * r2 + 2 * r1 * r2 * c);
      return Math.round(255 * clamp(R / 0.42, 0, 1) ** 0.8);
    });
  }

  const oxSim = {
    key: 'ox',
    title: '열산화 성장 — Deal-Grove 모델',
    intro: '산소(건식) 또는 수증기(습식)가 산화막을 뚫고 들어가 실리콘과 반응해요. 처음엔 표면 반응 속도가(선형), 막이 두꺼워지면 산화제가 막을 통과하는 확산 속도가(포물선) 성장을 결정해요.',
    controls: [
      { id: 'mode', label: '산화 방식', type: 'seg', options: [['dry', '건식 (O₂)'], ['wet', '습식 (H₂O)']], value: 'dry' },
      { id: 'orient', label: '웨이퍼 결정면', type: 'seg', options: [['100', '(100)'], ['111', '(111)']], value: '100' },
      { id: 'T', label: '온도', type: 'range', min: 800, max: 1200, step: 10, value: 1000, show: (v) => `${v} °C` },
      { id: 't', label: '시간', type: 'range', scale: 'log', min: 0.05, max: 10, step: 0.01, value: 1, show: hoursText },
    ],
    presets: [
      { label: '게이트 산화막 (얇게)', values: { mode: 'dry', T: 850, t: 0.5 } },
      { label: '필드 산화막 (두껍게)', values: { mode: 'wet', T: 1100, t: 2 } },
      { label: '습식으로 같은 조건 (1000°C·1h)', values: { mode: 'wet', T: 1000, t: 1, orient: '100' } },
    ],
    compute(s) {
      const m = dealGrove(s.mode, s.T, s.orient);
      const xum = m.x(s.t); const xnm = xum * 1000;
      const tStar = (m.A * m.A) / (4 * m.B);
      const ratio = (s.t + m.tau) / tStar;
      const regime = ratio < 0.3 ? '선형 (반응 지배)' : ratio > 3 ? '포물선 (확산 지배)' : '선형→포물선 전이';
      const [cr, cg, cb] = oxideColor(xnm);

      // --- 단면 (두께는 로그 스케일로 표현) ---
      let g = '';
      const y0 = 160;
      const hx = 14 + 52 * Math.log10(1 + xnm / 10);
      g += rect(30, y0 + 0.44 * hx, 220, 320 - (y0 + 0.44 * hx), 'sim-si');
      g += rect(30, y0 - 0.56 * hx, 220, hx, 'sim-ox');
      g += line(20, y0, 260, y0, 'sim-ref', 'stroke-dasharray="5 4"');
      g += txt(140, y0 - 0.56 * hx - 8, `SiO₂ ${auto(xnm)} nm`, 'sim-t sim-tb', 'middle');
      g += txt(140, y0 + 4, '― 원래 Si 표면 ―', 'sim-on', 'middle');
      g += txt(140, y0 + 0.44 * hx + 22, `Si 소모 ≈ 0.44x = ${auto(0.44 * xnm)} nm`, 'sim-on', 'middle');
      g += txt(140, 312, 'Si 기판', 'sim-on', 'middle');
      g += rect(30, 18, 46, 26, 'sim-swatch', `rx="5" style="fill:rgb(${cr},${cg},${cb})"`);
      g += txt(84, 30, '웨이퍼가 보이는 색', 'sim-t');
      g += txt(84, 44, '(박막 간섭 근사)', 'sim-tm');
      g += txt(140, 334, '※ 두께는 로그 스케일로 표현', 'sim-tm', 'middle');

      // --- x–t 그래프 ---
      const box = { x0: 340, x1: 580, y0: 290, y1: 50 };
      const tmax = nice(Math.max(s.t * 1.6, 0.5));
      const ymax = nice(m.x(tmax) * 1000 * 1.05);
      g += axes(box, tmax, ymax, '시간 (h)', '두께 (nm)');
      const px = (t) => box.x0 + ((box.x1 - box.x0) * t) / tmax;
      const py = (v) => box.y0 - ((box.y0 - box.y1) * v) / ymax;
      const curve = [];
      for (let i = 0; i <= 60; i += 1) { const t = (tmax * i) / 60; curve.push([px(t), py(m.x(t) * 1000)]); }
      g += `<polyline points="${pts(curve)}" class="sim-line"/>`;
      const ts = tStar - m.tau;
      if (ts > 0 && ts < tmax) {
        g += line(px(ts), box.y0, px(ts), box.y1, 'sim-ref', 'stroke-dasharray="3 4"');
        g += txt(px(ts) + 4, box.y1 + 14, '선형→포물선', 'sim-tm');
      }
      g += `<circle cx="${px(s.t).toFixed(1)}" cy="${py(xnm).toFixed(1)}" r="6" class="sim-dot"/>`;

      const verdict = xnm < 20
        ? { level: 'ok', text: `두께 ${auto(xnm)} nm — 게이트 절연막처럼 아주 얇고 치밀한 막이에요. 건식 산화가 유리해요.` }
        : xnm > 300
          ? { level: 'ok', text: `두께 ${auto(xnm)} nm — 소자 분리·마스크용 두꺼운 막이에요. 습식이 훨씬 빠르게 자라요.` }
          : { level: 'ok', text: `두께 ${auto(xnm)} nm — 지금은 ${regime} 구간이에요.` };

      return {
        svg: svgWrap(g),
        verdict,
        out: [
          ['산화막 두께 x', `${auto(xnm)} nm`],
          ['Si 소모량', `${auto(0.44 * xnm)} nm`],
          ['B (포물선 계수)', `${sci(m.B)} µm²/h`],
          ['B/A (선형 계수)', `${sci(m.BA)} µm/h`],
          ['성장 영역', regime],
        ],
        formula: `
          <p>x² + A·x = B·(t + τ)</p>
          <p>B = C₁·e<sup>−E₁/kT</sup>, B/A = C₂·e<sup>−E₂/kT</sup> ${s.orient === '100' ? '÷ 1.68 (100)' : ''}</p>
          <p>x = (A/2)·[√(1 + (t+τ)/(A²/4B)) − 1] = <b>${auto(xnm)} nm</b></p>
          <p>A = ${fmt(m.A, 3)} µm, τ = ${fmt(m.tau, 2)} h</p>`,
      };
    },
  };

  /* ==========================================================
     3. 포토 — Rayleigh 해상도 + 노광량에 따른 선폭
     ========================================================== */
  const SOURCES = {
    i: { name: 'i-line', lam: 365, na: [0.3, 0.65] },
    krf: { name: 'KrF', lam: 248, na: [0.4, 0.93] },
    arf: { name: 'ArF', lam: 193, na: [0.5, 0.93] },
    arfi: { name: 'ArF 이머전', lam: 193, na: [0.85, 1.35] },
    euv: { name: 'EUV', lam: 13.5, na: [0.25, 0.55] },
  };
  const mtf = (nu) => (nu >= 1 ? 0 : (2 / Math.PI) * (Math.acos(nu) - nu * Math.sqrt(1 - nu * nu)));

  const photoSim = {
    key: 'photo',
    title: '노광 해상도 — Rayleigh 식과 노광량',
    intro: '빛의 파장 λ가 짧고 렌즈의 개구수 NA가 클수록 더 가는 선을 그릴 수 있어요. 목표 선폭이 해상 한계보다 작아지면 마스크 무늬의 명암 대비가 무너지고, 노광량이 틀어지면 선폭이 달라져요.',
    controls: [
      { id: 'src', label: '광원', type: 'seg', options: Object.entries(SOURCES).map(([k, v]) => [k, `${v.name} ${v.lam}nm`]), value: 'arfi' },
      { id: 'NA', label: '개구수 NA', type: 'range', min: 0.25, max: 1.35, step: 0.01, value: 1.35, range: (s) => SOURCES[s.src].na, show: (v) => fmt(v, 2) },
      { id: 'k1', label: '공정 계수 k₁', type: 'range', min: 0.25, max: 0.8, step: 0.01, value: 0.28, show: (v) => fmt(v, 2) },
      { id: 'cd', label: '목표 선폭 (하프 피치)', type: 'range', scale: 'log', min: 5, max: 400, step: 0.01, value: 40, show: (v) => `${auto(v)} nm` },
      { id: 'dose', label: '노광량 (기준 대비)', type: 'range', min: 0.7, max: 1.4, step: 0.01, value: 1, show: (v) => `${Math.round(v * 100)}%` },
    ],
    presets: [
      { label: 'ArF 이머전 40nm', values: { src: 'arfi', NA: 1.35, k1: 0.28, cd: 40, dose: 1 } },
      { label: 'EUV 13nm', values: { src: 'euv', NA: 0.33, k1: 0.32, cd: 13, dose: 1 } },
      { label: 'High-NA EUV 8nm', values: { src: 'euv', NA: 0.55, k1: 0.33, cd: 8, dose: 1 } },
      { label: 'KrF로 40nm 도전', values: { src: 'krf', NA: 0.93, k1: 0.3, cd: 40, dose: 1 } },
    ],
    compute(s) {
      const lam = SOURCES[s.src].lam;
      const R = (s.k1 * lam) / s.NA;
      const DOF = (0.5 * lam) / (s.NA * s.NA);
      const m = mtf((0.5 * R) / s.cd);              // 명암 대비 (교육용 근사)
      const p = 2 * s.cd;
      const c = (1 - 1 / s.dose) / Math.max(m, 1e-6);
      // 남는 PR 폭: 빛 세기 I(x)가 문턱(0.5/노광량)보다 약한 구간
      let lineW;
      if (m < 1e-4) lineW = s.dose >= 1 ? 0 : p;
      else if (c >= 1) lineW = 0;
      else if (c <= -1) lineW = p;
      else lineW = (p * Math.acos(c)) / Math.PI;
      const err = lineW - s.cd;

      // --- 그림 ---
      let g = '';
      const X0 = 40; const X1 = 580; const per = (X1 - X0) / 3;
      const I = (x) => 0.5 - 0.5 * m * Math.cos((2 * Math.PI * (x - per / 4)) / per);
      g += txt(X0, 18, '① 마스크 (크롬 = 빛 차단)', 'sim-tm');
      g += rect(X0, 26, X1 - X0, 22, 'sim-glass');
      for (let k = 0; k < 3; k += 1) g += rect(X0 + k * per, 26, per / 2, 22, 'sim-chrome');
      g += txt(X0, 72, '② 웨이퍼에 맺힌 빛 세기', 'sim-tm');
      const yI = (v) => 214 - v * 128;
      const thr = 0.5 / s.dose;
      const curve = [];
      for (let i = 0; i <= 180; i += 1) { const x = X0 + ((X1 - X0) * i) / 180; curve.push([x, yI(I(x - X0))]); }
      g += `<polygon points="${pts([[X0, yI(0)], ...curve, [X1, yI(0)]])}" class="sim-light"/>`;
      g += `<polyline points="${pts(curve)}" class="sim-line"/>`;
      g += line(X0, yI(thr), X1, yI(thr), 'sim-thr', 'stroke-dasharray="6 4"');
      g += txt(X1, yI(thr) - 6, `현상 문턱 (노광량 ${Math.round(s.dose * 100)}%)`, 'sim-tm', 'end');
      g += txt(X0, 244, '③ 현상 후 남은 PR', 'sim-tm');
      g += rect(X0, 300, X1 - X0, 22, 'sim-si');
      // PR 구간 계산
      let start = null;
      for (let i = 0; i <= 540; i += 1) {
        const x = X0 + i;
        const keep = s.dose * I(x - X0) < 0.5 && i < 540;
        if (keep && start === null) start = x;
        if (!keep && start !== null) { g += rect(start, 254, x - start, 46, 'sim-pr'); start = null; }
      }
      g += txt(X1, 336, `한 주기 = ${auto(p)} nm`, 'sim-tm', 'end');

      let verdict;
      if (m < 0.15 || lineW <= 0.02 * p || lineW >= 0.98 * p) {
        verdict = { level: 'bad', text: `목표 ${auto(s.cd)} nm가 해상 한계(${auto(R)} nm)를 넘어서 명암이 무너졌어요. 파장을 줄이거나 NA를 키워야 해요.` };
      } else if (m < 0.3 || Math.abs(err) / s.cd > 0.1) {
        verdict = { level: 'warn', text: `패턴은 생기지만 ${m < 0.3 ? '명암 대비가 낮아 공정 여유가 작아요' : `선폭 오차가 ${err > 0 ? '+' : ''}${auto(err)} nm로 커요 (노광량 조정 필요)`}.` };
      } else {
        verdict = { level: 'ok', text: `해상 한계 ${auto(R)} nm 안쪽이라 ${auto(s.cd)} nm 패턴이 깔끔하게 인쇄돼요.` };
      }

      return {
        svg: svgWrap(g),
        verdict,
        out: [
          ['해상 한계 R', `${auto(R)} nm`],
          ['초점 심도 DOF', `${auto(DOF)} nm`],
          ['명암 대비', `${Math.round(m * 100)}%`],
          ['인쇄된 PR 선폭', `${auto(lineW)} nm`],
          ['선폭 오차', `${err > 0.05 ? '+' : ''}${fmt(Math.abs(err) < 0.05 ? 0 : err, 1)} nm`],
        ],
        formula: `
          <p>R = k₁·λ / NA = ${fmt(s.k1, 2)} × ${lam} / ${fmt(s.NA, 2)} = <b>${auto(R)} nm</b></p>
          <p>DOF = k₂·λ / NA² (k₂ = 0.5) = <b>${auto(DOF)} nm</b></p>
          <p>I(x) = ½ − ½·m·cos(2πx/p), PR은 노광량·I(x) &lt; ½ 인 곳에 남음</p>`,
      };
    },
  };

  /* ==========================================================
     4. 식각 — 수직/수평 식각률, 이방성, 선택비
     ========================================================== */
  function etchRates(s) {
    if (s.mode === 'wet') return { Rv: 90, Rl: 90, S: 50, siSel: Infinity };
    if (s.mode === 'rie') {
      const rc = 12 * Math.sqrt(s.press / 40);
      const ri = (140 * Math.sqrt(s.bias / 200)) / (1 + s.press / 120);
      return { Rv: rc + ri, Rl: 0.7 * rc, S: 2 + 10 / (1 + s.bias / 150), siSel: 15 };
    }
    const rc = 25 * Math.sqrt(s.press / 20);
    const ri = (330 * Math.sqrt(s.bias / 200)) / (1 + s.press / 60);
    return { Rv: rc + ri, Rl: 0.5 * rc, S: 3 + 12 / (1 + s.bias / 150), siSel: 20 };
  }

  const etchSim = {
    key: 'etch',
    title: '산화막 식각 — 이방성과 선택비',
    intro: '습식은 사방으로 똑같이 녹여(등방성) 마스크 아래까지 파고들고, 플라즈마 건식은 이온을 수직으로 때려 곧게 깎아요(이방성). 이온 에너지(바이어스)를 올리면 더 곧고 빨라지지만 마스크(PR)도 함께 깎여 선택비가 떨어져요.',
    controls: [
      { id: 'mode', label: '식각 방식', type: 'seg', options: [['wet', '습식 (BOE)'], ['rie', '건식 RIE'], ['icp', '고밀도 플라즈마 ICP']], value: 'rie' },
      { id: 'bias', label: '바이어스 전력 (이온 에너지)', type: 'range', min: 0, max: 500, step: 10, value: 200, show: (v) => `${v} W`, disabled: (s) => s.mode === 'wet' },
      { id: 'press', label: '챔버 압력', type: 'range', min: 5, max: 200, step: 5, value: 40, show: (v) => `${v} mTorr`, disabled: (s) => s.mode === 'wet' },
      { id: 't', label: '식각 시간', type: 'range', min: 0.5, max: 12, step: 0.1, value: 5, show: (v) => `${fmt(v, 1)}분` },
    ],
    presets: [
      { label: '습식 BOE', values: { mode: 'wet', t: 6.5 } },
      { label: 'RIE 표준', values: { mode: 'rie', bias: 200, press: 40, t: 5 } },
      { label: 'ICP 수직 식각', values: { mode: 'icp', bias: 250, press: 10, t: 2 } },
      { label: '고압 RIE (등방성↑)', values: { mode: 'rie', bias: 60, press: 200, t: 8 } },
    ],
    compute(s) {
      const { Rv, Rl, S, siSel } = etchRates(s);
      const FILM = 500; const PR = 600; const OPEN = 500; const k = 0.2;   // px/nm
      const reach = Rv * s.t;
      const d = Math.min(reach, FILM);
      const tClear = FILM / Rv;
      const cleared = reach >= FILM;
      const lat = (y) => Rl * s.t * Math.sqrt(Math.max(0, 1 - (y / reach) ** 2));
      const uTop = lat(0); const uBot = cleared ? lat(FILM) : 0;
      const prLeft = PR - reach / S;
      const prGone = prLeft <= 0;
      const tGone = (PR * S) / Rv;
      const topLoss = prGone ? Math.min(FILM, Rv * (s.t - tGone)) : 0;
      const recess = cleared && Number.isFinite(siSel) ? (Rv * (s.t - tClear)) / siSel : 0;
      const over = cleared ? ((s.t - tClear) / tClear) * 100 : 0;
      const A = 1 - Rl / Rv;

      // --- 그림 ---
      const yF = 160; const yS = yF + FILM * k; const xL = 300 - (OPEN * k) / 2; const xR = 300 + (OPEN * k) / 2;
      let g = '';
      if (s.mode === 'wet') { g += rect(0, 0, W, yF, 'sim-liquid'); g += txt(300, 22, 'BOE 용액 (HF + NH₄F) 속에 담금', 'sim-tm', 'middle'); }
      g += rect(0, yS, W, H - yS, 'sim-si');
      g += rect(0, yF, W, FILM * k, 'sim-ox');
      if (topLoss > 0) g += rect(0, yF, W, topLoss * k, 'sim-bgfill');
      // 식각된 빈 공간
      const left = []; const right = [];
      for (let i = 0; i <= 30; i += 1) {
        const y = (d * i) / 30;
        left.push([xL - lat(y) * k, yF + y * k]);
        right.unshift([xR + lat(y) * k, yF + y * k]);
      }
      g += `<polygon points="${pts([...left, ...right])}" class="sim-bgfill"/>`;
      if (recess > 0) g += rect(xL - uBot * k, yS, (OPEN + 2 * uBot) * k, Math.min(60, recess * k), 'sim-bgfill');
      if (!prGone) {
        const hp = prLeft * k;
        g += rect(0, yF - hp, xL, hp, 'sim-pr') + rect(xR, yF - hp, W - xR, hp, 'sim-pr');
        g += txt(110, yF - hp / 2 + 4, `PR 마스크 ${auto(prLeft)} nm`, 'sim-on', 'middle');
      }
      // 이온(수직 화살표)·라디칼(점)
      if (s.mode !== 'wet') {
        const nIon = 3 + Math.round(s.bias / 100);
        for (let i = 0; i < nIon; i += 1) {
          const x = xL + 8 + ((OPEN * k - 16) * (i + 0.5)) / nIon;
          g += arrow(x, 6, x, 34, 'sim-ion');
        }
        const r = rng(3);
        const nRad = Math.round(4 + s.press / 15);
        for (let i = 0; i < nRad; i += 1) g += `<circle cx="${(30 + r() * 540).toFixed(1)}" cy="${(8 + r() * 30).toFixed(1)}" r="2.5" class="sim-radical"/>`;
        g += txt(590, 52, '↓ 이온 (수직)  ● 라디칼 (사방)', 'sim-tm', 'end');
      }
      g += txt(520, yF + 54, 'SiO₂ 500 nm', 'sim-on', 'middle');
      g += txt(520, yS + 40, 'Si 기판', 'sim-on', 'middle');
      if (uTop * k > 14) g += dimArrow(xL - uTop * k, yF + 10, xL, yF + 10);
      if (uTop > 2) g += txt(xL - uTop * k - 8, yF + 30, `언더컷 ${auto(uTop)} nm ▶`, 'sim-t sim-tb', 'end');
      if (!cleared) g += txt(300, yF + d * k + 18, `잔막 ${auto(FILM - d)} nm`, 'sim-t sim-tb', 'middle');

      let verdict;
      if (prGone) verdict = { level: 'bad', text: '마스크(PR)가 다 깎여 없어졌어요! 덮여 있던 산화막까지 깎이고 있어요. 선택비를 높이거나 시간을 줄여야 해요.' };
      else if (!cleared) verdict = { level: 'warn', text: `아직 바닥까지 뚫리지 않았어요 (잔막 ${auto(FILM - d)} nm). 바닥까지 약 ${fmt(tClear, 1)}분이 필요해요.` };
      else if (uTop > 0.2 * OPEN) verdict = { level: 'warn', text: `뚫리긴 했지만 옆으로 ${auto(uTop)} nm나 파고들어 선폭이 크게 넓어졌어요. 미세 패턴에는 이방성 건식 식각이 필요해요.` };
      else if (over > 50 && recess > 3) verdict = { level: 'warn', text: `과식각 ${Math.round(over)}%로 아래 Si가 ${auto(recess)} nm 파였어요. 종점 검출(EPD)로 멈춰야 해요.` };
      else verdict = { level: 'ok', text: `이방성 ${fmt(A, 2)}로 거의 수직하게 뚫렸고 마스크도 충분히 남았어요.` };

      return {
        svg: svgWrap(g),
        verdict,
        out: [
          ['수직 식각률', `${auto(Rv)} nm/min`],
          ['수평 식각률', `${auto(Rl)} nm/min`],
          ['이방성 A', fmt(A, 2)],
          ['선택비 (SiO₂:PR)', `${auto(S)} : 1`],
          ['언더컷', `${auto(uTop)} nm`],
          ['과식각', cleared ? `${Math.round(over)}%` : '미완료'],
        ],
        formula: `
          <p>A = 1 − R<sub>수평</sub>/R<sub>수직</sub> = 1 − ${auto(Rl)}/${auto(Rv)} = <b>${fmt(A, 2)}</b></p>
          <p>선택비 S = R<sub>SiO₂</sub>/R<sub>PR</sub> → PR 손실 = ${auto(Math.min(reach, PR * S))} / ${auto(S)} ≈ ${auto(Math.min(PR, reach / S))} nm</p>
          <p>과식각 = (t − t<sub>clear</sub>)/t<sub>clear</sub>, t<sub>clear</sub> = ${fmt(tClear, 1)}분</p>`,
      };
    },
  };

  /* ==========================================================
     5-1. 증착 — 스텝 커버리지 (PVD / CVD / ALD)
     ========================================================== */
  const DEP = {
    pvd: { name: 'PVD 스퍼터', bot: (ar) => 1 / (1 + 0.9 * ar), side: 0.55, sideBot: (ar) => 0.8 / (1 + 0.9 * ar), oh: 0.45 },
    cvd: { name: 'CVD', bot: (ar) => 1 / (1 + 0.12 * ar), side: 0.9, sideBot: (ar) => 1 / (1 + 0.12 * ar), oh: 0.1 },
    ald: { name: 'ALD', bot: () => 0.98, side: 0.99, sideBot: () => 0.98, oh: 0 },
  };

  const depSim = {
    key: 'dep',
    tab: '증착 (스텝 커버리지)',
    title: '박막 증착 — 트렌치를 얼마나 고르게 덮을까?',
    intro: '깊고 좁은 홈(종횡비 AR이 큰 트렌치)일수록 바닥까지 막을 고르게 입히기 어려워요. 원자가 직진하는 PVD는 입구에 몰려 쌓이고(오버행), 표면 반응으로 한 층씩 쌓는 ALD는 바닥까지 거의 같은 두께로 덮어요.',
    controls: [
      { id: 'method', label: '증착 방식', type: 'seg', options: [['pvd', 'PVD 스퍼터'], ['cvd', 'CVD'], ['ald', 'ALD']], value: 'cvd' },
      { id: 'ar', label: '트렌치 종횡비 AR (깊이/폭)', type: 'range', min: 0.5, max: 20, step: 0.5, value: 4, show: (v) => `${fmt(v, 1)} : 1` },
      { id: 'tt', label: '윗면 증착 두께', type: 'range', min: 5, max: 60, step: 1, value: 20, show: (v) => `${v} nm` },
    ],
    presets: [
      { label: 'PVD로 깊은 홈', values: { method: 'pvd', ar: 6, tt: 30 } },
      { label: 'CVD 라이너', values: { method: 'cvd', ar: 4, tt: 20 } },
      { label: 'ALD 고종횡비 (3D NAND)', values: { method: 'ald', ar: 20, tt: 10 } },
    ],
    compute(s) {
      const M = DEP[s.method];
      const Wt = 100; const D = s.ar * Wt;
      const tt = s.tt; const tb = tt * M.bot(s.ar);
      const ts = (z) => tt * (M.side + ((M.sideBot(s.ar) - M.side) * clamp(z, 0, D)) / D);
      const oh = M.oh * tt;
      const bulge = (z) => oh * Math.exp(-((z / (0.8 * tt + 2)) ** 2));
      const gap = (z) => Wt / 2 - (z > 0 ? ts(z) : 0) - bulge(z);
      // 입구가 먼저 막히는지 확인 → 아래에 빈 공간이 남으면 보이드
      let zPinch = null; let voidBelow = false;
      for (let i = 0; i <= 200; i += 1) {
        const z = -tt + ((D - tb + tt) * i) / 200;
        if (gap(z) <= 0 && zPinch === null) zPinch = z;
        if (zPinch !== null && gap(z) > 0.5) { voidBelow = true; break; }
      }
      const filled = zPinch !== null && !voidBelow;

      // --- 그림 ---
      const sc = Math.min(250 / (D + tt), 300 / Wt);
      const cx = 300; const yTop = 50 + tt * sc;   // 기판 윗면
      const X = (n) => n * sc;
      let g = '';
      g += rect(0, yTop, W, H - yTop, 'sim-si');
      g += rect(cx - X(Wt / 2), yTop, X(Wt), X(D), 'sim-film');
      g += rect(0, yTop - X(tt), W, X(tt), 'sim-film');
      const L = []; const R = [];
      for (let i = 0; i <= 120; i += 1) {
        const z = -tt + ((D - tb + tt) * i) / 120;
        const gz = Math.max(0, gap(z));
        L.push([cx - X(gz), yTop + X(z)]);
        R.unshift([cx + X(gz), yTop + X(z)]);
      }
      g += `<polygon points="${pts([...L, ...R])}" class="sim-bgfill"/>`;
      if (filled) g += line(cx, yTop + X(Math.max(0, zPinch)), cx, yTop + X(D - tb), 'sim-seam', 'stroke-dasharray="3 3"');
      g += txt(80, yTop - X(tt) - 10, `${M.name} 막`, 'sim-t sim-tb', 'middle');
      g += txt(80, yTop + 30, '기판', 'sim-on', 'middle');
      g += txt(cx + X(Wt / 2) + 12, yTop + X(D / 2), `깊이 ${auto(D)} nm`, 'sim-on');
      g += txt(cx + X(Wt / 2) + 12, yTop + X(D / 2) + 16, `폭 ${Wt} nm`, 'sim-on');
      if (voidBelow) g += txt(cx - X(Wt / 2) - 12, yTop + X((Math.max(zPinch, 0) + D) / 2), '보이드 ▶', 'sim-t sim-tb', 'end');
      if (filled) g += txt(cx - X(Wt / 2) - 12, yTop + X(D / 2), '이음선(seam) ▶', 'sim-t sim-tb', 'end');

      const SC = (tb / tt) * 100;
      let verdict;
      if (voidBelow) verdict = { level: 'bad', text: `입구가 먼저 막혀 안쪽에 빈 공간(보이드)이 갇혔어요. 저항 증가·신뢰성 불량의 원인이라 ${s.method === 'pvd' ? 'CVD/ALD로 바꾸거나' : ''} 두께를 줄여야 해요.` };
      else if (filled) verdict = { level: 'ok', text: '홈이 위아래 고르게 채워져 가운데 얇은 이음선만 남았어요. 균일하게 덮는 증착의 장점이에요.' };
      else if (SC < 50) verdict = { level: 'warn', text: `바닥 두께가 윗면의 ${Math.round(SC)}%뿐이에요. 바닥·모서리가 얇아 배리어나 절연이 끊길 수 있어요.` };
      else verdict = { level: 'ok', text: `스텝 커버리지 ${Math.round(SC)}% — 트렌치 안쪽까지 비교적 고르게 덮였어요.` };

      const out = [
        ['윗면 두께', `${auto(tt)} nm`],
        ['측벽 (바닥 근처)', `${auto(ts(D))} nm`],
        ['바닥 두께', `${auto(tb)} nm`],
        ['스텝 커버리지', `${Math.round(SC)}%`],
      ];
      if (s.method === 'ald') out.push(['ALD 사이클', `약 ${Math.round(tt / 0.1)}회 (0.1 nm/cycle)`]);
      else out.push(['오버행', `${auto(oh)} nm`]);

      return {
        svg: svgWrap(g),
        verdict,
        out,
        formula: `
          <p>스텝 커버리지 SC = t<sub>바닥</sub> / t<sub>윗면</sub> = ${auto(tb)} / ${auto(tt)} = <b>${Math.round(SC)}%</b></p>
          <p>종횡비 AR = 깊이 / 폭 = ${auto(D)} / ${Wt}</p>
          <p>ALD 두께 = 사이클 수 × GPC (≈ 0.1 nm/cycle)</p>`,
      };
    },
  };

  /* ==========================================================
     5-2. 이온주입 — 가우시안 분포 + 열처리 확산
     ========================================================== */
  const IONS = {
    B: { name: '붕소 B', type: 'p', Rp: [3.6, 0.96], dR: [2.85, 0.70], D0: 0.76, Ea: 3.46 },
    P: { name: '인 P', type: 'n', Rp: [1.82, 0.917], dR: [1.06, 0.82], D0: 3.85, Ea: 3.66 },
    As: { name: '비소 As', type: 'n', Rp: [1.73, 0.763], dR: [0.76, 0.72], D0: 0.066, Ea: 3.44 },
  };

  const implSim = {
    key: 'impl',
    tab: '이온주입 (도핑 분포)',
    title: '이온주입 — 에너지·도즈와 접합 깊이',
    intro: '불순물 이온을 가속해 실리콘에 박아 넣으면 일정 깊이(Rp) 근처에 종 모양으로 분포해요. 에너지가 클수록 깊이, 도즈가 클수록 진하게 들어가고, 열처리(어닐)를 하면 퍼지면서 접합이 깊어져요.',
    controls: [
      { id: 'ion', label: '이온 종류', type: 'seg', options: [['B', '붕소 B (p형)'], ['P', '인 P (n형)'], ['As', '비소 As (n형)']], value: 'B' },
      { id: 'E', label: '가속 에너지', type: 'range', scale: 'log', min: 2, max: 200, step: 0.01, value: 20, show: (v) => `${auto(v)} keV` },
      { id: 'Q', label: '도즈 (주입량)', type: 'range', scale: 'log', min: 1e12, max: 1e16, step: 0.01, value: 1e15, show: (v) => `${sci(v)} cm⁻²` },
      { id: 'NB', label: '기판 농도', type: 'range', scale: 'log', min: 1e15, max: 1e18, step: 0.01, value: 1e16, show: (v) => `${sci(v)} cm⁻³` },
      { id: 'Ta', label: '어닐 온도', type: 'range', min: 800, max: 1100, step: 10, value: 1000, show: (v) => `${v} °C` },
      { id: 'ta', label: '어닐 시간 (RTA)', type: 'range', min: 0, max: 60, step: 1, value: 10, show: (v) => (v === 0 ? '안 함' : `${v} 초`) },
    ],
    presets: [
      { label: '얕은 S/D 확장 (As)', values: { ion: 'As', E: 5, Q: 1e15, NB: 1e17, Ta: 1050, ta: 1 } },
      { label: '웰 형성 (P 고에너지)', values: { ion: 'P', E: 180, Q: 3e13, NB: 1e15, Ta: 1000, ta: 30 } },
      { label: '문턱전압 조절 (B 저도즈)', values: { ion: 'B', E: 15, Q: 5e12, NB: 1e16, Ta: 950, ta: 10 } },
    ],
    compute(s) {
      const ion = IONS[s.ion];
      const Rp = ion.Rp[0] * s.E ** ion.Rp[1];                 // nm
      const dR = ion.dR[0] * s.E ** ion.dR[1];                 // nm
      const D = ion.D0 * Math.exp(-ion.Ea / (kB * (s.Ta + 273.15)));   // cm²/s
      const diffNm = Math.sqrt(2 * D * s.ta) * 1e7;
      const dRe = Math.sqrt(dR * dR + diffNm * diffNm);
      const Np0 = s.Q / (Math.sqrt(2 * Math.PI) * dR * 1e-7);
      const Np = s.Q / (Math.sqrt(2 * Math.PI) * dRe * 1e-7);
      const N = (x, np, dr) => np * Math.exp(-((x - Rp) ** 2) / (2 * dr * dr));
      const xj = Np > s.NB ? Rp + dRe * Math.sqrt(2 * Math.log(Np / s.NB)) : null;

      // --- 그래프 (세로축 로그) ---
      const box = { x0: 70, x1: 580, y0: 290, y1: 40 };
      const xmax = nice(Math.max(Rp + 4 * dRe, (xj || 0) * 1.25));
      const LOG0 = 14; const LOG1 = 22;
      const px = (x) => box.x0 + ((box.x1 - box.x0) * x) / xmax;
      const py = (v) => box.y0 - ((box.y0 - box.y1) * (clamp(Math.log10(Math.max(v, 1e13)), LOG0, LOG1) - LOG0)) / (LOG1 - LOG0);
      let g = '';
      g += line(box.x0, box.y0, box.x1, box.y0) + line(box.x0, box.y0, box.x0, box.y1);
      for (let e = LOG0; e <= LOG1; e += 2) {
        g += line(box.x0, py(10 ** e), box.x1, py(10 ** e), 'sim-grid');
        g += `<text x="${box.x0 - 6}" y="${(py(10 ** e) + 4).toFixed(1)}" class="sim-tm" text-anchor="end">10<tspan dy="-5" font-size="9">${e}</tspan></text>`;
      }
      [0, 0.5, 1].forEach((f) => { g += txt(px(xmax * f), box.y0 + 15, f === 0 ? '0' : auto(xmax * f), 'sim-tm', 'middle'); });
      g += txt((box.x0 + box.x1) / 2, box.y0 + 32, '깊이 (nm)', 'sim-tm', 'middle');
      g += txt(box.x0, box.y1 - 12, '농도 (cm⁻³)', 'sim-tm');
      const cA = []; const cB = [];
      for (let i = 0; i <= 160; i += 1) {
        const x = (xmax * i) / 160;
        cA.push([px(x), py(N(x, Np0, dR))]);
        cB.push([px(x), py(N(x, Np, dRe))]);
      }
      g += `<polygon points="${pts([[px(0), box.y0], ...cB, [px(xmax), box.y0]])}" class="sim-light"/>`;
      if (s.ta > 0) g += `<polyline points="${pts(cA)}" class="sim-line sim-line--ghost" stroke-dasharray="5 4"/>`;
      g += `<polyline points="${pts(cB)}" class="sim-line"/>`;
      g += line(box.x0, py(s.NB), box.x1, py(s.NB), 'sim-thr', 'stroke-dasharray="6 4"');
      g += txt(box.x1, py(s.NB) - 6, `${ion.type === 'p' ? 'n' : 'p'}형 기판 농도 N<tspan dy="3" font-size="9">B</tspan>`, 'sim-tm', 'end');
      g += line(px(Rp), box.y0, px(Rp), py(Np), 'sim-ref', 'stroke-dasharray="2 3"');
      g += txt(px(Rp), box.y1 - 12 + 0, `Rp ${auto(Rp)} nm`, 'sim-t sim-tb', 'middle');
      if (xj) {
        g += `<circle cx="${px(xj).toFixed(1)}" cy="${py(s.NB).toFixed(1)}" r="6" class="sim-dot"/>`;
        g += txt(px(xj) + 9, py(s.NB) + 18, `접합 깊이 xj = ${auto(xj)} nm`, 'sim-t sim-tb');
      }
      if (s.ta > 0) g += txt(box.x1, box.y1 + 4, '점선: 주입 직후 / 실선: 어닐 후', 'sim-tm', 'end');

      let verdict;
      if (!xj) verdict = { level: 'bad', text: '주입한 농도가 기판 농도보다 낮아서 PN 접합이 생기지 않아요. 도즈를 늘려 보세요.' };
      else if (xj < 30) verdict = { level: 'ok', text: `xj = ${auto(xj)} nm의 초박형 접합(USJ)이에요. 짧은 채널 효과를 막는 최신 소스/드레인 확장 영역 수준이에요.` };
      else verdict = { level: 'ok', text: `${ion.name} 이온이 ${auto(Rp)} nm 근처에 모이고, 기판과 만나는 접합은 ${auto(xj)} nm 깊이에 생겨요.` };

      return {
        svg: svgWrap(g),
        verdict,
        out: [
          ['투영 비정 Rp', `${auto(Rp)} nm`],
          ['분포 폭 ΔRp', `${auto(dR)} nm`],
          ['피크 농도', `${sci(Np)} cm⁻³`],
          ['접합 깊이 xj', xj ? `${auto(xj)} nm` : '없음'],
          ['확산 길이 √(2Dt)', s.ta > 0 ? `${auto(diffNm)} nm` : '어닐 안 함'],
        ],
        formula: `
          <p>N(x) = N<sub>p</sub>·exp[−(x − R<sub>p</sub>)² / 2ΔR<sub>p</sub>²]</p>
          <p>N<sub>p</sub> = Q / (√(2π)·ΔR<sub>p</sub>) = <b>${sci(Np)}</b> cm⁻³</p>
          <p>x<sub>j</sub> = R<sub>p</sub> + ΔR<sub>p</sub>·√(2·ln(N<sub>p</sub>/N<sub>B</sub>))</p>
          <p>어닐: ΔR<sub>eff</sub>² = ΔR<sub>p</sub>² + 2Dt, D = D₀e<sup>−Ea/kT</sup></p>`,
      };
    },
  };

  /* ==========================================================
     6. 금속 배선 — 크기 효과 비저항 + RC 지연
     ========================================================== */
  const METALS = {
    Cu: { name: '구리 Cu', rho: 1.72, lam: 39, tb: 2.5 },
    Co: { name: '코발트 Co', rho: 6.2, lam: 11.8, tb: 1.0 },
    Ru: { name: '루테늄 Ru', rho: 7.6, lam: 6.6, tb: 0 },
    W: { name: '텅스텐 W', rho: 5.3, lam: 15.5, tb: 1.5 },
  };
  function lineRho(mt, w) {
    const h = 2 * w; const wc = w - 2 * mt.tb; const hc = h - mt.tb;
    if (wc <= 0) return { rhoLine: Infinity, wc, hc, h };
    const rc = mt.rho * (1 + 0.375 * mt.lam * (1 / wc + 1 / hc) + 0.643 * (mt.lam / wc));  // FS + MS 근사
    return { rhoC: rc, rhoLine: (rc * w * h) / (wc * hc), wc, hc, h };
  }

  const metalSim = {
    key: 'metal',
    title: '배선 미세화 — 저항이 폭증하는 이유와 RC 지연',
    intro: '선폭이 전자가 자유롭게 달리는 거리(평균 자유 행로)에 가까워지면, 전자가 표면·결정립 경계에 부딪혀 비저항이 커져요. 구리는 확산 방지막(배리어)까지 필요해 좁아질수록 불리하고, 그래서 루테늄·코발트 같은 대체 금속이 연구되고 있어요.',
    controls: [
      { id: 'metal', label: '배선 금속', type: 'seg', options: Object.entries(METALS).map(([k, v]) => [k, v.name]), value: 'Cu' },
      { id: 'w', label: '선폭 w (높이 = 2w, 간격 = w)', type: 'range', scale: 'log', min: 8, max: 200, step: 0.01, value: 20, show: (v) => `${auto(v)} nm` },
      { id: 'L', label: '배선 길이', type: 'range', scale: 'log', min: 1, max: 1000, step: 0.01, value: 100, show: (v) => `${auto(v)} µm` },
      { id: 'k', label: '층간 절연막 유전율 k', type: 'seg', options: [[3.9, 'SiO₂ 3.9'], [2.7, 'SiCOH 2.7'], [2.2, 'Ultra low-k 2.2'], [1.6, '에어갭 ≈1.6']], value: 2.7 },
    ],
    presets: [
      { label: '넓은 배선 (Cu 유리)', values: { metal: 'Cu', w: 100, k: 2.7 } },
      { label: '최첨단 M0 (12nm)', values: { metal: 'Ru', w: 12, k: 2.7 } },
      { label: '저유전율로 C 줄이기', values: { metal: 'Cu', w: 20, k: 2.2 } },
    ],
    compute(s) {
      const mt = METALS[s.metal];
      const r = lineRho(mt, s.w);
      const A = s.w * r.h * 1e-18;                                   // m²
      const R = (r.rhoLine * 1e-8 * s.L * 1e-6) / A;                  // Ω
      const C = 6 * EPS0 * s.k * s.L * 1e-6;                          // F
      const tau = 0.38 * R * C;
      const all = Object.entries(METALS).map(([key, m]) => ({ key, name: m.name, v: lineRho(m, s.w).rhoLine, bulk: m.rho }));
      const best = all.reduce((a, b) => (b.v < a.v ? b : a));
      const barrierShare = Number.isFinite(r.rhoLine) ? (1 - (r.wc * r.hc) / (s.w * r.h)) * 100 : 100;

      // --- 단면 (자기 닮음: 비율은 그대로, 배리어만 상대적으로 두꺼워짐) ---
      let g = '';
      const op = clamp(0.12 + 0.14 * (s.k - 1.6), 0.1, 0.5);
      g += rect(16, 62, 270, 214, 'sim-diel', `style="fill-opacity:${op.toFixed(2)}"`);
      g += rect(16, 104, 270, 6, 'sim-cap');
      g += txt(150, 56, `층간 절연막 (k = ${s.k})`, 'sim-tm', 'middle');
      const ww = 44; const hh = 88; const y = 110; const bpx = (mt.tb * ww) / s.w;
      [40, 128, 216].forEach((x, i) => {
        g += rect(x, y, ww, hh, 'sim-barrier');
        g += rect(x + bpx, y, Math.max(0, ww - 2 * bpx), Math.max(0, hh - bpx), `sim-metal sim-metal--${s.metal}${i === 1 ? '' : ' sim-metal--side'}`);
      });
      g += line(84, 150, 128, 150, 'sim-cline', 'stroke-dasharray="3 3"') + line(172, 150, 216, 150, 'sim-cline', 'stroke-dasharray="3 3"');
      g += txt(106, 144, 'C', 'sim-t sim-tb', 'middle') + txt(194, 144, 'C', 'sim-t sim-tb', 'middle');
      g += dimArrow(128, 216, 172, 216) + txt(150, 232, `w = ${auto(s.w)} nm`, 'sim-t', 'middle');
      g += dimArrow(84, 252, 128, 252) + txt(106, 268, `s = ${auto(s.w)}`, 'sim-tm', 'middle');
      g += txt(150, 300, mt.tb > 0 ? `배리어 ${mt.tb} nm가 단면의 ${Math.round(barrierShare)}% 차지` : '배리어 없이 증착 가능', 'sim-t', 'middle');

      // --- 막대: 같은 선폭에서 금속별 유효 비저항 ---
      g += txt(330, 40, `선폭 ${auto(s.w)} nm에서 유효 비저항`, 'sim-t sim-tb');
      g += txt(330, 56, '(µΩ·cm · 세로선 = 벌크 값)', 'sim-tm');
      const vmax = Math.max(...all.map((a) => (Number.isFinite(a.v) ? a.v : 0)), 1) * 1.1;
      all.forEach((a, i) => {
        const yb = 84 + i * 54; const bw = Number.isFinite(a.v) ? (a.v / vmax) * 160 : 160;
        g += txt(330, yb + 15, a.name.split(' ')[1], 'sim-t sim-tb');
        g += rect(362, yb, bw, 22, a.key === s.metal ? 'sim-bar sim-bar--on' : 'sim-bar', 'rx="4"');
        g += line(362 + (a.bulk / vmax) * 160, yb - 3, 362 + (a.bulk / vmax) * 160, yb + 25, 'sim-ref');
        g += txt(366 + bw + 4, yb + 15, Number.isFinite(a.v) ? auto(a.v) : '∞', 'sim-t');
        if (a.key === best.key) g += txt(588, yb + 15, '최저', 'sim-t sim-tb', 'end');
      });

      let verdict;
      if (!Number.isFinite(r.rhoLine)) verdict = { level: 'bad', text: '배리어가 선폭을 다 차지해서 금속이 들어갈 자리가 없어요!' };
      else if (best.key !== s.metal) verdict = { level: 'warn', text: `이 선폭에선 ${josa(best.name.split(' ')[0], '이', '가')}(${auto(best.v)}) ${mt.name.split(' ')[0]}(${auto(r.rhoLine)} µΩ·cm)보다 저항이 낮아요.` };
      else verdict = { level: 'ok', text: `${auto(s.w)} nm 선폭에서는 ${josa(mt.name.split(' ')[0], '이', '가')} 가장 유리해요. RC 지연은 약 ${tau < 1e-9 ? `${auto(tau * 1e12)} ps` : `${auto(tau * 1e9)} ns`}예요.` };

      return {
        svg: svgWrap(g),
        verdict,
        out: [
          ['유효 비저항', Number.isFinite(r.rhoLine) ? `${auto(r.rhoLine)} µΩ·cm` : '∞'],
          ['벌크 대비', Number.isFinite(r.rhoLine) ? `× ${fmt(r.rhoLine / mt.rho, 1)}` : '—'],
          ['저항 R', R >= 1000 ? `${auto(R / 1000)} kΩ` : `${auto(R)} Ω`],
          ['정전용량 C', `${auto(C * 1e15)} fF`],
          ['RC 지연 τ', tau < 1e-9 ? `${auto(tau * 1e12)} ps` : `${auto(tau * 1e9)} ns`],
        ],
        formula: `
          <p>ρ(w) ≈ ρ₀·[1 + ⅜·λ(1/w + 1/h) + 0.64·λ/w] (표면 + 결정립 산란)</p>
          <p>R = ρ·L / A, C ≈ 6·ε₀·k·L (양옆 + 위아래 + 프린지)</p>
          <p>τ ≈ 0.38·R·C = <b>${tau < 1e-9 ? `${auto(tau * 1e12)} ps` : `${auto(tau * 1e9)} ns`}</b></p>`,
      };
    },
  };

  /* ==========================================================
     7. EDS — 웨이퍼 맵 + 수율 모델
     ========================================================== */
  const edsSim = {
    key: 'eds',
    title: '웨이퍼 테스트 — 결함 밀도와 다이 크기가 수율을 정한다',
    intro: '웨이퍼 위에 결함이 무작위로 떨어진다고 하면, 다이(칩)가 클수록 결함을 하나라도 맞을 확률이 커져 수율이 급격히 떨어져요. 결함이 한곳에 뭉쳐 있으면(클러스터) 같은 결함 수라도 수율이 조금 덜 떨어져요.',
    controls: [
      { id: 'D0', label: '결함 밀도 D₀', type: 'range', scale: 'log', min: 0.02, max: 2, step: 0.01, value: 0.1, show: (v) => `${auto(v)} /cm²` },
      { id: 'A', label: '다이 면적', type: 'range', min: 10, max: 800, step: 5, value: 100, show: (v) => `${v} mm²` },
      { id: 'dist', label: '결함 분포', type: 'seg', options: [['poisson', '균일 (푸아송)'], ['cluster', '뭉침 (음이항)']], value: 'poisson' },
      { id: 'alpha', label: '뭉침 계수 α (작을수록 더 뭉침)', type: 'range', min: 0.5, max: 5, step: 0.1, value: 1.5, show: (v) => fmt(v, 1), disabled: (s) => s.dist !== 'cluster' },
      { id: 'seed', label: '🔄 새 웨이퍼로 다시 측정', type: 'button', value: 1, onClick: (s) => { s.seed += 1; } },
    ],
    presets: [
      { label: '모바일 AP급 (100mm²)', values: { A: 100, D0: 0.1 } },
      { label: '대형 GPU (800mm²)', values: { A: 800, D0: 0.1 } },
      { label: '신규 공정 초기 (D₀↑)', values: { A: 100, D0: 0.5 } },
    ],
    compute(s) {
      const R0 = 150; const Ru = 147;             // 웨이퍼 반지름, 가장자리 3 mm 제외
      const a = Math.sqrt(s.A);                   // 다이 한 변 (mm)
      const Acm = s.A / 100;
      const r = rng(1000 + s.seed * 7919);
      const n = Math.ceil(Ru / a) + 1;
      const dies = [];
      for (let i = -n; i < n; i += 1) {
        for (let j = -n; j < n; j += 1) {
          const x = i * a; const y = j * a;
          const far = Math.max(Math.hypot(x, y), Math.hypot(x + a, y), Math.hypot(x, y + a), Math.hypot(x + a, y + a));
          if (far <= Ru) dies.push({ x, y, i, j });
        }
      }
      // 뭉침: 약 20 mm 블록마다 결함 밀도를 감마 분포로 다르게
      const block = Math.max(1, Math.round(20 / a));
      const blockLam = new Map();
      let defects = []; let good = 0;
      dies.forEach((d) => {
        let lam = Acm * s.D0;
        if (s.dist === 'cluster') {
          const key = `${Math.floor(d.i / block)},${Math.floor(d.j / block)}`;
          if (!blockLam.has(key)) blockLam.set(key, gamma(s.alpha, (Acm * s.D0) / s.alpha, r));
          lam = blockLam.get(key);
        }
        const k = poisson(lam, r);
        d.bad = k > 0;
        if (!d.bad) good += 1;
        for (let q = 0; q < k && defects.length < 2500; q += 1) defects.push([d.x + r() * a, d.y + r() * a]);
      });
      const total = dies.length;
      const ySim = total ? good / total : 0;
      const AD = Acm * s.D0;
      const yP = Math.exp(-AD);
      const yM = ((1 - Math.exp(-AD)) / AD) ** 2;
      const yN = (1 + AD / s.alpha) ** -s.alpha;
      const dpw = (Math.PI * 300 * 300) / (4 * s.A) - (Math.PI * 300) / Math.sqrt(2 * s.A);

      // --- 그림: 웨이퍼 맵 ---
      const cx = 165; const cy = 170; const k = 1;   // 1 px = 1 mm
      let g = `<circle cx="${cx}" cy="${cy}" r="${R0}" class="sim-wafer"/>`;
      g += `<circle cx="${cx}" cy="${cy + R0}" r="5" class="sim-bgfill"/>`;
      const gap = a > 6 ? 0.6 : 0.25;
      dies.forEach((d) => { g += rect(cx + d.x * k + gap, cy + d.y * k + gap, a * k - 2 * gap, a * k - 2 * gap, d.bad ? 'sim-die-bad' : 'sim-die-ok'); });
      defects.forEach(([x, y]) => { g += `<circle cx="${(cx + x).toFixed(1)}" cy="${(cy + y).toFixed(1)}" r="1.3" class="sim-defect"/>`; });
      g += `<circle cx="${cx}" cy="${cy}" r="${Ru}" class="sim-ref" fill="none" stroke-dasharray="4 4"/>`;

      // --- 그림: 다이 면적별 수율 곡선 ---
      const box = { x0: 370, x1: 585, y0: 270, y1: 60 };
      g += axes(box, 800, 100, '다이 면적 (mm²)', '수율 (%)', (v) => fmt(v, 0), (v) => fmt(v, 0));
      const px = (v) => box.x0 + ((box.x1 - box.x0) * v) / 800;
      const py = (v) => box.y0 - (box.y0 - box.y1) * v;
      const models = [
        ['푸아송', (ad) => Math.exp(-ad), 'sim-line'],
        ['머피', (ad) => ((1 - Math.exp(-ad)) / ad) ** 2, 'sim-line sim-line--b'],
        ['음이항', (ad) => (1 + ad / s.alpha) ** -s.alpha, 'sim-line sim-line--c'],
      ];
      models.forEach(([nm, f, cls], idx) => {
        const c = [];
        for (let i = 1; i <= 80; i += 1) { const A = (800 * i) / 80; c.push([px(A), py(f((A / 100) * s.D0))]); }
        g += `<polyline points="${pts(c)}" class="${cls}"/>`;
        g += `<line x1="${372 + idx * 72}" y1="322" x2="${388 + idx * 72}" y2="322" class="${cls}"/>`;
        g += txt(392 + idx * 72, 326, nm, 'sim-tm');
      });
      g += line(px(s.A), box.y0, px(s.A), box.y1, 'sim-ref', 'stroke-dasharray="3 4"');
      g += `<circle cx="${px(s.A).toFixed(1)}" cy="${py(ySim).toFixed(1)}" r="6" class="sim-dot"/>`;
      g += txt(box.x1, box.y1 - 24, '● 이번 웨이퍼 측정값', 'sim-tm', 'end');

      const verdict = ySim >= 0.8
        ? { level: 'ok', text: `수율 ${Math.round(ySim * 100)}% — 웨이퍼 한 장에서 양품 다이 ${good}개를 얻었어요.` }
        : ySim >= 0.5
          ? { level: 'warn', text: `수율 ${Math.round(ySim * 100)}% — 다이가 크거나 결함이 많아 버려지는 칩이 늘었어요.` }
          : { level: 'bad', text: `수율 ${Math.round(ySim * 100)}% — 절반 이상이 불량이에요. 큰 칩은 칩렛으로 쪼개거나 결함 밀도를 낮춰야 해요.` };

      return {
        svg: svgWrap(g),
        verdict,
        out: [
          ['총 다이 수', `${total.toLocaleString('ko-KR')}개 (공식 ≈ ${Math.round(dpw).toLocaleString('ko-KR')})`],
          ['양품 다이', `${good.toLocaleString('ko-KR')}개`],
          ['측정 수율', `${fmt(ySim * 100, 1)}%`],
          ['푸아송 모델', `${fmt(yP * 100, 1)}%`],
          ['머피 모델', `${fmt(yM * 100, 1)}%`],
          ['음이항 모델', `${fmt(yN * 100, 1)}%`],
        ],
        formula: `
          <p>DPW ≈ π·d²/(4A) − π·d/√(2A) (d = 300 mm)</p>
          <p>푸아송 Y = e<sup>−A·D₀</sup> = e<sup>−${fmt(AD, 2)}</sup> = <b>${fmt(yP * 100, 1)}%</b></p>
          <p>머피 Y = [(1 − e<sup>−AD₀</sup>)/AD₀]², 음이항 Y = (1 + AD₀/α)<sup>−α</sup></p>`,
      };
    },
  };

  /* ==========================================================
     8. 패키징 — 접속 피치와 I/O 밀도
     ========================================================== */
  const PKG = {
    wb: { name: '와이어 본딩', pitch: [35, 120], def: 60, len: '1~3 mm (금선)', ind: '≈ 1~2 nH', use: '메모리 카드·저가 칩' },
    fc: { name: '플립칩', pitch: [100, 250], def: 150, len: '≈ 0.1 mm (범프)', ind: '≈ 50~100 pH', use: 'CPU·모바일 AP' },
    ub: { name: '마이크로 범프', pitch: [20, 60], def: 40, len: '≈ 20~40 µm', ind: '≈ 5~10 pH', use: 'HBM 적층·2.5D 인터포저' },
    hb: { name: '하이브리드 본딩', pitch: [1, 10], def: 9, len: '≈ 1 µm (Cu-Cu 직접 접합)', ind: '< 1 pH', use: '이미지 센서·차세대 HBM·3D 적층' },
  };

  const pkgSim = {
    key: 'pkg',
    title: '칩 연결 방식 — 피치가 좁아질수록 늘어나는 연결 수',
    intro: '칩 가장자리에서만 금선을 뽑는 와이어 본딩과 달리, 플립칩·범프·하이브리드 본딩은 칩 전체 면을 연결 단자로 써요. 연결 간격(피치)이 절반이 되면 면 배열 연결 수는 4배가 되고, 연결 길이가 짧아져 신호도 빨라져요.',
    controls: [
      { id: 'type', label: '연결 방식', type: 'seg', options: Object.entries(PKG).map(([k, v]) => [k, v.name]), value: 'fc', after: (s) => { s.pitch = PKG[s.type].def; } },
      { id: 'pitch', label: '연결 피치', type: 'range', scale: 'log', min: 1, max: 250, step: 0.01, value: 150, range: (s) => PKG[s.type].pitch, show: (v) => `${auto(v)} µm` },
      { id: 'die', label: '칩 한 변 길이', type: 'range', min: 5, max: 30, step: 1, value: 12, show: (v) => `${v} mm` },
    ],
    presets: [
      { label: '와이어 본딩 60µm', values: { type: 'wb', pitch: 60 } },
      { label: 'HBM 마이크로 범프', values: { type: 'ub', pitch: 40, die: 11 } },
      { label: '하이브리드 본딩 9µm', values: { type: 'hb', pitch: 9 } },
    ],
    compute(s) {
      const P = PKG[s.type];
      const side = s.die * 1000;                         // µm
      const nSide = Math.floor(side / s.pitch);
      const io = s.type === 'wb' ? 4 * nSide : nSide * nSide;
      const dens = io / (s.die * s.die);
      const ioWB = 4 * Math.floor(side / 60);

      // --- 위에서 본 모습 ---
      let g = txt(150, 22, '위에서 본 칩', 'sim-t sim-tb', 'middle');
      const dx = 50; const dy = 40; const ds = 200;
      if (s.type === 'wb') {
        g += rect(dx - 26, dy - 26 + 10, ds + 52, ds + 52, 'sim-substrate', 'rx="6"');
        g += rect(dx, dy + 10, ds, ds, 'sim-die');
        const m = Math.min(nSide, 24);
        for (let i = 0; i < m; i += 1) {
          const t = 8 + ((ds - 16) * (i + 0.5)) / m;
          [[dx + t, dy + 10 + 6, dx + t, dy + 10 - 20], [dx + t, dy + 10 + ds - 6, dx + t, dy + 10 + ds + 20],
            [dx + 6, dy + 10 + t, dx - 20, dy + 10 + t], [dx + ds - 6, dy + 10 + t, dx + ds + 20, dy + 10 + t]].forEach(([x1, y1, x2, y2]) => {
            g += line(x1, y1, x2, y2, 'sim-wire');
            g += rect(x1 - 2, y1 - 2, 4, 4, 'sim-pad');
          });
        }
        if (nSide > 24) g += txt(150, 290, `한 변 ${nSide}개 중 일부만 표시`, 'sim-tm', 'middle');
      } else {
        g += rect(dx, dy + 10, ds, ds, 'sim-die');
        const m = Math.min(nSide, 30);
        const step = (ds - 12) / m;
        for (let i = 0; i < m; i += 1) {
          for (let j = 0; j < m; j += 1) {
            g += `<circle cx="${(dx + 6 + step * (i + 0.5)).toFixed(1)}" cy="${(dy + 16 + step * (j + 0.5)).toFixed(1)}" r="${Math.max(0.8, step * 0.3).toFixed(1)}" class="sim-pad"/>`;
          }
        }
        if (nSide > 30) g += txt(150, 270, `실제로는 한 변에 ${nSide.toLocaleString('ko-KR')}개 (일부만 표시)`, 'sim-tm', 'middle');
      }

      // --- 옆에서 본 단면 ---
      g += txt(455, 22, '옆에서 본 단면', 'sim-t sim-tb', 'middle');
      if (s.type === 'wb') {
        g += rect(330, 230, 250, 26, 'sim-substrate') + rect(390, 196, 130, 34, 'sim-die');
        [[400, 345], [510, 565]].forEach(([a, b]) => { g += `<path d="M ${a} 198 Q ${(a + b) / 2} 140 ${b} 230" class="sim-wire" fill="none"/>`; });
        g += txt(455, 218, '칩 (윗면이 위로)', 'sim-on', 'middle');
        g += txt(455, 130, '금선이 가장자리 패드에서 기판으로', 'sim-tm', 'middle');
      } else if (s.type === 'fc') {
        g += rect(330, 236, 250, 26, 'sim-substrate') + rect(380, 180, 150, 34, 'sim-die');
        for (let i = 0; i < 9; i += 1) g += `<circle cx="${388 + i * 16.8}" cy="225" r="7" class="sim-bump"/>`;
        g += txt(455, 202, '칩 (뒤집어서 아래로)', 'sim-on', 'middle');
        g += txt(455, 160, '솔더 범프로 면 전체 연결', 'sim-tm', 'middle');
      } else if (s.type === 'ub') {
        g += rect(330, 250, 250, 20, 'sim-substrate');
        for (let k = 0; k < 4; k += 1) {
          const y = 222 - k * 34;
          g += rect(390, y, 130, 24, 'sim-die');
          for (let i = 0; i < 12; i += 1) g += `<circle cx="${396 + i * 10.7}" cy="${y + 28}" r="3" class="sim-bump"/>`;
          [420, 455, 490].forEach((x) => { g += line(x, y, x, y + 24, 'sim-tsv'); });
        }
        g += txt(455, 92, 'DRAM 다이 적층 + TSV(관통 전극)', 'sim-tm', 'middle');
      } else {
        g += rect(330, 236, 250, 22, 'sim-substrate');
        g += rect(390, 196, 130, 40, 'sim-die') + rect(390, 152, 130, 40, 'sim-die');
        for (let i = 0; i < 16; i += 1) g += rect(394 + i * 7.9, 190, 4, 8, 'sim-cu');
        g += txt(455, 140, '범프 없이 Cu 패드끼리 직접 접합', 'sim-tm', 'middle');
      }
      g += txt(455, 296, `연결 길이 ${P.len}`, 'sim-t', 'middle');
      g += txt(455, 314, `기생 인덕턴스 ${P.ind}`, 'sim-t', 'middle');

      const ratio = io / ioWB;
      const verdict = {
        level: 'ok',
        text: s.type === 'wb'
          ? `가장자리만 쓰므로 ${io.toLocaleString('ko-KR')}개가 한계예요. 연결이 길어 고속 신호엔 불리하지만 저렴해요 (주 용도: ${P.use}).`
          : `와이어 본딩(60µm) 대비 약 ${ratio >= 100 ? Math.round(ratio).toLocaleString('ko-KR') : fmt(ratio, 1)}배 많은 연결이 가능해요 (주 용도: ${P.use}).`,
      };

      return {
        svg: svgWrap(g),
        verdict,
        out: [
          ['연결(I/O) 수', `${io.toLocaleString('ko-KR')}개`],
          ['연결 밀도', `${auto(dens)} 개/mm²`],
          ['배열 방식', s.type === 'wb' ? '가장자리 (주변 배열)' : '칩 전체 면 (면 배열)'],
          ['연결 길이', P.len],
          ['기생 인덕턴스', P.ind],
        ],
        formula: s.type === 'wb'
          ? `<p>주변 배열: N = 4 × ⌊변 길이 / 피치⌋ = 4 × ⌊${side.toLocaleString('ko-KR')} / ${auto(s.pitch)}⌋ = <b>${io.toLocaleString('ko-KR')}</b></p><p>→ 피치에 반비례 (1/p)</p>`
          : `<p>면 배열: N = ⌊변 길이 / 피치⌋² = ⌊${side.toLocaleString('ko-KR')} / ${auto(s.pitch)}⌋² = <b>${io.toLocaleString('ko-KR')}</b></p><p>→ 피치 제곱에 반비례 (1/p²)</p>`,
      };
    },
  };

  /* ---------- 공정 id → 시뮬레이션 ---------- */
  const SIMS = { 1: [czSim], 2: [oxSim], 3: [photoSim], 4: [etchSim], 5: [depSim, implSim], 6: [metalSim], 7: [edsSim], 8: [pkgSim] };

  /* ==========================================================
     화면 구성: 프리셋 · 컨트롤 · 그림 · 결과 · 수식
     ========================================================== */
  function controlHTML(sim, c) {
    const id = `sim-${sim.key}-${c.id}`;
    if (c.type === 'seg') {
      return `
        <div class="sim__ctrl" data-ctrl="${c.id}">
          <span class="sim__label" id="${id}-label">${c.label}</span>
          <div class="sim__seg" role="group" aria-labelledby="${id}-label">
            ${c.options.map(([v, t], i) => `<button type="button" class="sim__seg-btn" data-i="${i}" aria-pressed="false">${t}</button>`).join('')}
          </div>
        </div>`;
    }
    if (c.type === 'button') {
      return `<div class="sim__ctrl" data-ctrl="${c.id}"><button type="button" class="sim__action">${c.label}</button></div>`;
    }
    const toS = (v) => (c.scale === 'log' ? Math.log10(v) : v);
    return `
      <div class="sim__ctrl" data-ctrl="${c.id}">
        <label class="sim__label" for="${id}">${c.label}<output class="sim__value" for="${id}"></output></label>
        <input class="sim__range" type="range" id="${id}" min="${toS(c.min)}" max="${toS(c.max)}" step="${c.step}" value="${toS(c.value)}">
      </div>`;
  }

  function build(body, sim) {
    const state = {};
    sim.controls.forEach((c) => { state[c.id] = c.value; });

    body.innerHTML = `
      <div class="sim">
        <h3 class="sim__title">${sim.title}</h3>
        <p class="sim__intro">${sim.intro}</p>
        <div class="sim__layout">
          <div class="sim__stage">
            <div class="sim__canvas" role="img" aria-label="${sim.title} 시뮬레이션 그림"></div>
            <p class="sim__verdict" aria-live="polite"></p>
            <dl class="sim__readouts"></dl>
          </div>
          <div class="sim__panel">
            <div class="sim__presets" role="group" aria-label="예시 조건">
              <span class="sim__presets-label">예시 조건</span>
              ${sim.presets.map((p, i) => `<button type="button" class="sim__preset" data-i="${i}">${p.label}</button>`).join('')}
            </div>
            <div class="sim__controls">${sim.controls.map((c) => controlHTML(sim, c)).join('')}</div>
            <div class="sim__formula">
              <p class="sim__formula-title">핵심 수식 · 현재 값 대입</p>
              <div class="sim__formula-body"></div>
            </div>
          </div>
        </div>
      </div>`;

    const canvas = body.querySelector('.sim__canvas');
    const verdictEl = body.querySelector('.sim__verdict');
    const readouts = body.querySelector('.sim__readouts');
    const formula = body.querySelector('.sim__formula-body');
    const ctrlEl = (c) => body.querySelector(`[data-ctrl="${c.id}"]`);
    let frame = null;

    function sync() {
      sim.controls.forEach((c) => {
        const el = ctrlEl(c);
        const off = c.disabled ? c.disabled(state) : false;
        el.classList.toggle('sim__ctrl--disabled', off);
        if (c.type === 'range') {
          const input = el.querySelector('input');
          const [lo, hi] = c.range ? c.range(state) : [c.min, c.max];
          state[c.id] = clamp(state[c.id], lo, hi);
          const toS = (v) => (c.scale === 'log' ? Math.log10(v) : v);
          input.min = toS(lo); input.max = toS(hi);
          input.value = toS(state[c.id]);
          input.disabled = off;
          el.querySelector('output').innerHTML = c.show ? c.show(state[c.id]) : auto(state[c.id]);
        } else if (c.type === 'seg') {
          el.querySelectorAll('.sim__seg-btn').forEach((b, i) => {
            const on = c.options[i][0] === state[c.id];
            b.classList.toggle('sim__seg-btn--active', on);
            b.setAttribute('aria-pressed', String(on));
          });
        }
      });
    }

    function render() {
      frame = null;
      sync();
      try {
        const res = sim.compute(state);
        canvas.innerHTML = res.svg;
        verdictEl.className = `sim__verdict sim__verdict--${res.verdict.level}`;
        verdictEl.textContent = res.verdict.text;
        canvas.setAttribute('aria-label', `${sim.title}: ${res.verdict.text}`);
        readouts.innerHTML = res.out.map(([k, v]) => `<div class="sim__readout"><dt>${k}</dt><dd>${v}</dd></div>`).join('');
        formula.innerHTML = res.formula;
      } catch (err) {
        console.error(err);
        verdictEl.className = 'sim__verdict sim__verdict--bad';
        verdictEl.textContent = '시뮬레이션 계산 중 오류가 발생했어요.';
      }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };

    sim.controls.forEach((c) => {
      const el = ctrlEl(c);
      if (c.type === 'range') {
        el.querySelector('input').addEventListener('input', (e) => {
          const v = Number(e.target.value);
          state[c.id] = c.scale === 'log' ? 10 ** v : v;
          schedule();
        });
      } else if (c.type === 'seg') {
        el.querySelectorAll('.sim__seg-btn').forEach((b, i) => b.addEventListener('click', () => {
          state[c.id] = c.options[i][0];
          if (c.after) c.after(state);
          render();
        }));
      } else if (c.type === 'button') {
        el.querySelector('button').addEventListener('click', () => { c.onClick(state); render(); });
      }
    });

    body.querySelectorAll('.sim__preset').forEach((b) => b.addEventListener('click', () => {
      const p = sim.presets[Number(b.dataset.i)];
      // 종류(seg)를 먼저 바꾼 뒤 값을 넣어야 슬라이더 범위가 맞음
      Object.entries(p.values).sort(([a], [b2]) => {
        const ta = sim.controls.find((c) => c.id === a)?.type === 'seg' ? 0 : 1;
        const tb = sim.controls.find((c) => c.id === b2)?.type === 'seg' ? 0 : 1;
        return ta - tb;
      }).forEach(([k, v]) => {
        state[k] = v;
        const c = sim.controls.find((x) => x.id === k);
        if (c?.after && !(Object.prototype.hasOwnProperty.call(p.values, 'pitch') && k === 'type')) c.after(state);
      });
      body.querySelectorAll('.sim__preset').forEach((x) => x.classList.toggle('sim__preset--active', x === b));
      render();
    }));

    render();
  }

  function mount(container, pid) {
    const list = SIMS[pid];
    if (!container) return;
    if (!list) { container.closest('section')?.remove(); return; }
    container.innerHTML = `
      ${list.length > 1 ? `<div class="sim__tabs" role="tablist" aria-label="시뮬레이션 선택">
        ${list.map((s, i) => `<button type="button" class="sim__tab" role="tab" data-i="${i}" aria-selected="false">${s.tab}</button>`).join('')}
      </div>` : ''}
      <div class="sim__body"></div>`;
    const body = container.querySelector('.sim__body');
    const tabs = container.querySelectorAll('.sim__tab');
    const show = (i) => {
      tabs.forEach((t, k) => {
        t.classList.toggle('sim__tab--active', k === i);
        t.setAttribute('aria-selected', String(k === i));
      });
      build(body, list[i]);
    };
    tabs.forEach((t) => t.addEventListener('click', () => show(Number(t.dataset.i))));
    show(0);
  }

  window.FabSim = { mount, SIMS };
}());
