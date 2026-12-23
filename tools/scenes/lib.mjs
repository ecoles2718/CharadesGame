// Little scene language: every helper returns a piece of SVG, later pieces are drawn on top.
//   i(name, x, y, h, opt)  emoji artwork standing on y (x = middle, h = visible height), with contact shadow
//   f(name, x, y, h, opt)  the same, floating with its middle on x, y and no shadow
//   fig(head, x, y, h, opt) a drawn body (any pose, any clothes) under an emoji head
//   opt: flip, rot, sil (one flat colour), op, br (brightness), blur, sh (shadow strength), css (filter)
let icons = {}, boxes = {};
let defs = new Map();
let uid = 0;
export const setArt = (i, b) => { icons = i; boxes = b; };
export const takeDefs = () => { const s = [...defs.values()].join(''); defs = new Map(); return s; };
const n1 = (v) => Math.round(v * 10) / 10;
const J = (a) => a.flat(9).filter(Boolean).join('');

export function rng(seed) { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hex = (c) => { c = c.replace('#', ''); if (c.length === 3) c = [...c].map((x) => x + x).join(''); return [0, 2, 4].map((k) => parseInt(c.slice(k, k + 2), 16)); };
export const mix = (a, b, t) => '#' + hex(a).map((v, k) => Math.round(v + (hex(b)[k] - v) * t).toString(16).padStart(2, '0')).join('');
export const lt = (c, t = .25) => mix(c, '#ffffff', t);
export const dk = (c, t = .25) => mix(c, '#000000', t);

export function lin(cols, x1 = 0, y1 = 0, x2 = 0, y2 = 1) {
  const key = 'l' + cols.join() + x1 + y1 + x2 + y2;
  if (!defs.has(key)) defs.set(key, `<linearGradient id="g${++uid}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${cols.map((c, k) => { const [col, op] = c.split('@'); return `<stop offset="${k / (cols.length - 1 || 1)}" stop-color="${col}"${op ? ` stop-opacity="${op}"` : ''}/>`; }).join('')}</linearGradient>`);
  return `url(#${defs.get(key).match(/id="(\w+)"/)[1]})`;
}
export function rad(cols) {
  const key = 'r' + cols.join();
  if (!defs.has(key)) defs.set(key, `<radialGradient id="g${++uid}">${cols.map((c, k) => { const [col, op] = c.split('@'); return `<stop offset="${k / (cols.length - 1)}" stop-color="${col}"${op ? ` stop-opacity="${op}"` : ''}/>`; }).join('')}</radialGradient>`);
  return `url(#${defs.get(key).match(/id="(\w+)"/)[1]})`;
}
function sil(c) {
  const key = 's' + c;
  if (!defs.has(key)) defs.set(key, `<filter id="g${++uid}" x="-10%" y="-10%" width="120%" height="120%"><feFlood flood-color="${c}"/><feComposite in2="SourceAlpha" operator="in"/></filter>`);
  return `url(#${defs.get(key).match(/id="(\w+)"/)[1]})`;
}
function blurF(v) {
  const key = 'b' + v;
  if (!defs.has(key)) defs.set(key, `<filter id="g${++uid}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${v}"/></filter>`);
  return `url(#${defs.get(key).match(/id="(\w+)"/)[1]})`;
}

// ---- plain shapes
const at = (o = {}) => Object.entries(o).map(([k, v]) => k === 'bl' ? ` filter="${blurF(v)}"` : k === 'op' ? ` opacity="${v}"` : k === 'st' ? ` stroke="${v}" stroke-linecap="round" stroke-linejoin="round"` : k === 'sw' ? ` stroke-width="${v}"` : k === 'rot' ? '' : ` ${k}="${v}"`).join('');
export const rect = (x, y, w, h, fill, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${o.rot ? ` transform="rotate(${o.rot} ${x + w / 2} ${y + h / 2})"` : ''}${at(o)}/>`;
export const circ = (x, y, r, fill, o) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${at(o)}/>`;
export const ell = (x, y, rx, ry, fill, o = {}) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''}${at(o)}/>`;
export const path = (d, fill = 'none', o) => `<path d="${d}" fill="${fill}"${at(o)}/>`;
export const poly = (pts, fill, o) => `<polygon points="${pts}" fill="${fill}"${at(o)}/>`;
export const line = (x1, y1, x2, y2, c, w = 4, o) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"${at(o)}/>`;
export const txt = (s, x, y, size, c = '#fff', o = {}) => `<text x="${x}" y="${y}" font-size="${size}" fill="${c}" text-anchor="${o.a || 'middle'}" font-family="${o.f || 'Inter, Arial'}" font-weight="${o.w || 800}"${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''}${o.op ? ` opacity="${o.op}"` : ''}>${s}</text>`;
export const G = (t, ...k) => `<g transform="${t}">${J(k)}</g>`;
export const op = (v, ...k) => `<g opacity="${v}">${J(k)}</g>`;
export const css = (filter, ...k) => `<g style="filter:${filter}">${J(k)}</g>`;
export const soft = (v, ...k) => `<g filter="${blurF(v)}">${J(k)}</g>`;
export function clip(shape, ...k) { const id = 'g' + ++uid; defs.set(id, `<clipPath id="${id}">${shape}</clipPath>`); return `<g clip-path="url(#${id})">${J(k)}</g>`; }

// ---- emoji artwork
function art(name, x, y, h, o, mid) {
  const ic = icons[name], b = boxes[name];
  if (!ic) throw new Error('no such artwork: ' + name);
  const s = h / b[3], w = b[2] * s, cx = b[0] + b[2] / 2, cy = mid ? b[1] + b[3] / 2 : b[1] + b[3];
  const st = [o.sil ? '' : null, o.css, o.br ? `brightness(${o.br})` : null, o.bl ? `blur(${o.bl}px)` : null].filter(Boolean).join(' ');
  let g = `<g transform="translate(${n1(x)} ${n1(y)})${o.rot ? ` rotate(${o.rot})` : ''} scale(${o.flip ? -s : s} ${o.vflip ? -s : s}) translate(${-cx} ${-cy})">${ic}</g>`;
  if (o.sil) g = `<g filter="${sil(o.sil)}">${g}</g>`;
  if (st || o.op) g = `<g${st ? ` style="filter:${st}"` : ''}${o.op ? ` opacity="${o.op}"` : ''}>${g}</g>`;
  if (!mid && o.sh !== 0) g = shadow(x, y, w * (o.sw || .5), o.sh || .35) + g;
  return g;
}
export const i = (name, x, y, h, o = {}) => art(name, x, y, h, o, false);
export const f = (name, x, y, h, o = {}) => art(name, x, y, h, o, true);
export const shadow = (x, y, rx, k = .35, c = '#000000') => `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(rx)}" ry="${n1(Math.max(3, rx * .16))}" fill="${rad([c + '@' + k, c + '@' + k * .7, c + '@0'])}"/>`;

// ---- a drawn body. Unit: 100 = whole height, 0,0 = between the feet, up is minus.
const LEGS = { stand: [[-7, -2], [7, -2]], wide: [[-15, -2], [15, -2]], walk: [[-13, -3], [12, -2]], run: [[-20, -12], [17, -4]], ride: [[-20, -10], [20, -10]], sit: [[-9, -2], [9, -2]], kick: [[-6, -2], [26, -24]], jump: [[-14, -12], [14, -14]], none: null };
const SKIN = { light: '#f5cfb3', dark: '#7a4b34', tan: '#c68a5e', y: '#ffc93c' };
export function fig(head, x, y, h, o = {}) {
  const k = h / 100, H = o.hs || 36, W = o.bw || 25, skin = SKIN[o.skin] || o.skin || SKIN.y;
  const top = o.top || '#3f7fd1', bot = o.bot || dk(top, .45), shoe = o.shoe || '#33303d';
  const sh = -(100 - H) + 4, hip = o.dress ? sh * .3 : sh * .47;
  const aw = o.aw || 8, lw = o.lw || 10;
  const limb = (x1, y1, [x2, y2], bend, c, w) => { const mx = (x1 + x2) / 2 + (o.nobend ? 0 : bend), my = (y1 + y2) / 2 + Math.abs(bend) * .5; return `<path d="M${n1(x1)} ${n1(y1)}Q${n1(mx)} ${n1(my)} ${n1(x2)} ${n1(y2)}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`; };
  const legs = Array.isArray(o.legs) ? o.legs : LEGS[o.legs || 'stand'];
  const la = o.la || [-W / 2 - 7, hip + 1], ra = o.ra || [W / 2 + 7, hip + 1];
  let s = '';
  if (o.cape) s += `<path d="M${-W * .4} ${sh + 3}Q${-W * 1.2} ${hip} ${-W * 1.1} -8Q0 -2 ${W * 1.1} -8Q${W * 1.2} ${hip} ${W * .4} ${sh + 3}Z" fill="${lin([lt(o.cape, .1), dk(o.cape, .3)])}"/>`;
  if (o.tail) s += `<path d="M${W * .3} ${hip}q22 6 24 -16" fill="none" stroke="${o.tail}" stroke-width="6" stroke-linecap="round"/>`;
  if (legs) legs.forEach(([lx, ly], n) => { const sx = n ? 6 : -6; s += limb(sx, hip - 3, [lx, ly - 3], (n ? 1 : -1) * (o.knee || 2), n ? bot : dk(bot, .15), lw); s += `<ellipse cx="${lx + (o.face || 0) * 3 + (o.face ? 0 : n ? 2 : -2)}" cy="${ly - 1}" rx="7" ry="4" fill="${shoe}"/>`; });
  const hw = o.dress ? W * .85 : W * .46, by = o.dress ? -14 : hip + 4;
  s += `<path d="M${-W / 2 + 4} ${sh}Q${-W / 2 - 1} ${sh} ${-W / 2 - 1} ${sh + 7}L${-hw} ${by - 3}Q${-hw} ${by} ${-hw + 4} ${by}L${hw - 4} ${by}Q${hw} ${by} ${hw} ${by - 3}L${W / 2 + 1} ${sh + 7}Q${W / 2 + 1} ${sh} ${W / 2 - 4} ${sh}Z" fill="${lin([lt(top, .15), top, dk(top, .22)])}"/>`;
  if (o.belly) s += `<ellipse cx="0" cy="${(sh + hip) / 2 + 3}" rx="${W * .33}" ry="${(hip - sh) * .4}" fill="${o.belly}"/>`;
  if (o.shirt) s += `<path d="M-5 ${sh}H5L${o.dress ? 8 : 5} ${by - 1}H${o.dress ? -8 : -5}Z" fill="${o.shirt}"/>`;
  if (o.tie) s += `<path d="M-6 ${sh}L0 ${sh + 14}L6 ${sh}Z" fill="#fff"/><path d="M-2 ${sh + 1}h4l1.5 13l-3.500 4l-3.500 -4z" fill="${o.tie}"/>`;
  if (o.stripe) s += `<path d="M${-W / 2} ${sh + 10}H${W / 2}M${-W / 2 + .5} ${sh + 17}H${W / 2 - .5}" stroke="${o.stripe}" stroke-width="3.500"/>`;
  if (o.buttons) s += [8, 15, 22].map((d) => `<circle cx="0" cy="${sh + d}" r="1.500" fill="${o.buttons}"/>`).join('');
  if (o.scarf) s += `<path d="M${-W / 2 + 3} ${sh + 3}Q0 ${sh + 9} ${W / 2 - 3} ${sh + 3}" stroke="${o.scarf}" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M6 ${sh + 5}l3 16" stroke="${dk(o.scarf, .12)}" stroke-width="6" stroke-linecap="round"/>`;
  const drawHead = head ? art(head, (o.hx || 0), sh + 4 + (o.hy || 0), H * (o.hk || 1), { sh: 0, flip: o.hflip, rot: o.hrot }, false) : '';
  const hatS = o.hat ? art(o.hat[0], o.hat[3] || 0, sh + 4 - H + (o.hat[2] || 8), o.hat[1], { sh: 0, rot: o.hat[4], flip: o.hat[5] }, false) : '';
  const rawS = o.raw ? `<g transform="translate(0 ${sh + 4 - H})">${o.raw}</g>` : ''; // drawn from the top of the head
  const held = (o.held || []).map((q) => { const p = q.hand === 'l' ? la : ra; return art(q.n, p[0] + (q.dx || 0), p[1] + (q.dy || 0), q.h, { rot: q.rot, flip: q.flip }, true); }).join('');
  const slv = o.sleeve === 0 ? skin : dk(top, .1), hand = o.hand || skin;
  const arms = [[-1, la], [1, ra]].map(([d, p]) => limb(d * (W / 2 - 1.5), sh + 5, p, d * (o.bend ?? 5), slv, aw) + `<circle cx="${p[0]}" cy="${p[1]}" r="${aw * .58}" fill="${hand}"/>`).join('');
  s += o.armsBack ? arms + held + drawHead + hatS + rawS : drawHead + hatS + rawS + held + arms;
  const t = `translate(${n1(x)} ${n1(y)})${o.rot ? ` rotate(${o.rot})` : ''} scale(${o.flip ? -k : k} ${k})`;
  let g = `<g transform="${t}">${s}</g>`;
  if (o.sil) g = `<g filter="${sil(o.sil)}">${g}</g>`;
  if (o.br || o.css || o.op) g = `<g${o.br || o.css ? ` style="filter:${o.css || ''} ${o.br ? `brightness(${o.br})` : ''}"` : ''}${o.op ? ` opacity="${o.op}"` : ''}>${g}</g>`;
  return (o.sh === 0 ? '' : shadow(x, y, h * .24, o.sh || .35)) + g;
}

// ---- scenery (960 x 540)
export let W = 960, H = 540;
export const size = (w, h) => { W = w; H = h; };
const SKY = { day: ['#4aa8ec', '#9ad6f7', '#dff3fb'], night: ['#0a1030', '#1b2a5c', '#3a4d86'], dusk: ['#2b2456', '#a1467b', '#f58f62', '#ffd48a'], dawn: ['#6d8fd6', '#f3b6b0', '#ffe3a8'], storm: ['#1d2733', '#3f5061', '#76879a'], space: ['#05060f', '#0c1130', '#1c1743'], blood: ['#1b0408', '#6d0f1d', '#e2492f'], mist: ['#8fa3ad', '#c1cdd1', '#e8ecec'], gold: ['#f59b38', '#ffc95e', '#fff0bd'], green: ['#02130f', '#0b3a2c', '#1f7a56'], teal: ['#06303f', '#12697b', '#5cc0bb'], desert: ['#5fb6e6', '#c5e4ea', '#fbe7bf'], pink: ['#8c6bd8', '#f29ac4', '#ffe0d4'] };
export const bg = (...c) => rect(0, 0, W, H, lin(c));
export const sky = (k) => bg(...SKY[k]);
export function stars(n = 90, maxY = 340, seed = 3, c = '#ffffff') { const r = rng(seed); let s = ''; for (let k = 0; k < n; k++) s += `<circle cx="${n1(r() * W)}" cy="${n1(r() * maxY)}" r="${n1(.7 + r() * r() * 2.600)}" opacity="${n1(.35 + r() * .65)}"/>`; return `<g fill="${c}">${s}</g>`; }
export const glow = (x, y, r, c = '#fff3c4', k = .8) => circ(x, y, r, rad([c + '@' + k, c + '@' + k * .35, c + '@0']));
export const moon = (x, y, r, c = '#fbf4d9') => glow(x, y, r * 2.4, c, .45) + circ(x, y, r, lin([c, dk(c, .12)], 0, 0, 1, 1)) + `<g fill="${dk(c, .16)}" opacity=".55"><circle cx="${x - r * .35}" cy="${y - r * .2}" r="${r * .2}"/><circle cx="${x + r * .3}" cy="${y + r * .35}" r="${r * .26}"/><circle cx="${x + r * .3}" cy="${y - r * .45}" r="${r * .12}"/><circle cx="${x - r * .2}" cy="${y + r * .55}" r="${r * .11}"/></g>`;
export const sun = (x, y, r, c = '#fff2b0') => glow(x, y, r * 3, c, .7) + circ(x, y, r, lin([lt(c, .5), c]));
export const cl = (x, y, s = 1, c = '#ffffff', o = .92) => `<g transform="translate(${x} ${y}) scale(${s})" opacity="${o}" fill="${lin([c, mix(c, '#7f93b8', .22)])}"><path d="M-70 24a24 24 0 0 1 4-47a38 38 0 0 1 68-16a30 30 0 0 1 50 18a23 23 0 0 1 6 45z"/></g>`;
export function hills(y, amp, c, seed = 1, n = 3) { const r = rng(seed), a = [0, 1, 2].map(() => [r() * 6.28, (1 + r() * n) * 6.28 / 960, .4 + r() * .6]); let d = `M0 ${H}`; for (let x = 0; x <= W; x += 20) d += `L${x} ${n1(y - amp * a.reduce((t, [p, q, w]) => t + Math.sin(x * q + p) * w, 0) / 2)}`; return path(d + `L${W} ${H}Z`, lin([lt(c, .1), dk(c, .28)])); }
export function mts(y, amp, c, seed = 1, snow, n = 7) { const r = rng(seed); let s = ''; for (let k = 0; k < n; k++) { const x = (k + .5 + (r() - .5) * .9) * W / n, h = amp * (.55 + r() * .45), w = h * (.8 + r() * .5); s += poly(`${n1(x - w)},${y} ${n1(x)},${n1(y - h)} ${n1(x + w)},${y}`, lin([lt(c, .12), c])) + poly(`${n1(x)},${n1(y - h)} ${n1(x + w)},${y} ${n1(x + w * .15)},${y}`, dk(c, .3), { op: .45 }); if (snow) s += path(`M${n1(x)} ${n1(y - h)}l${n1(w * .27)} ${n1(h * .27)}l${n1(-w * .13)} ${n1(-h * .05)}l${n1(-w * .1)} ${n1(h * .09)}l${n1(-w * .12)} ${n1(-h * .08)}l${n1(-w * .18)} ${n1(h * .04)}Z`, snow); } return s + rect(0, y - 1, W, 90, c); }
export const gnd = (y, c1, c2 = dk(c1, .35)) => rect(0, y, W, H - y, lin([c1, c2]));
export function sea(y, c1 = '#2f7fae', c2 = dk(c1, .55), seed = 5, gl = '#ffffff') { const r = rng(seed); let s = gnd(y, c1, c2); for (let k = 0; k < 46; k++) { const t = r(), yy = y + 5 + t * t * (H - y), w = 14 + t * 90; s += `<path d="M${n1(r() * W)} ${n1(yy)}q${n1(w / 2)} ${n1(-2 - t * 5)} ${n1(w)} 0" stroke="${gl}" stroke-width="${n1(1 + t * 2)}" fill="none" stroke-linecap="round" opacity="${n1(.12 + r() * .25)}"/>`; } return s; }
export function city(y, h, c, seed = 1, lit = '#ffd97a', x0 = 0, x1 = W, k = .4) { const r = rng(seed); let s = '', x = x0; const g = lin([lt(c, .08), dk(c, .2)]); while (x < x1) { const w = 34 + r() * 50, hh = h * (.35 + r() * .65); s += rect(n1(x), n1(y - hh), n1(w + 1), n1(hh), g); if (r() > .7) s += rect(n1(x + w / 2 - 1.5), n1(y - hh - 22), 3, 22, c); if (lit) for (let yy = y - hh + 10; yy < y - 10; yy += 15) for (let xx = x + 7; xx < x + w - 9; xx += 12) if (r() < k) s += `<rect x="${n1(xx)}" y="${n1(yy)}" width="5.500" height="7.500" fill="${lit}" opacity="${n1(.45 + r() * .55)}"/>`; x += w + (r() > .8 ? 8 : 0); } return s; }
export function pines(y, h, c, seed = 1, n = 16, x0 = 0, x1 = W, jy = 0) { const r = rng(seed); let s = ''; for (let k = 0; k < n; k++) { const x = x0 + (k + .5 + (r() - .5) * .8) * (x1 - x0) / n, hh = h * (.6 + r() * .4), w = hh * .27, yy = y + (r() - .5) * jy; s += rect(n1(x - 3), n1(yy - hh * .16), 6, n1(hh * .18), dk(c, .4)); for (const [a, b, q] of [[.1, .55, 1], [.32, .78, .78], [.55, 1, .55]]) s += poly(`${n1(x - w * q)},${n1(yy - hh * a)} ${n1(x)},${n1(yy - hh * b)} ${n1(x + w * q)},${n1(yy - hh * a)}`, lin([lt(c, .1), dk(c, .15)])); } return s; }
export function bare(x, y, h, c = '#1b1522', seed = 1) { const r = rng(seed); let s = ''; const go = (x1, y1, a, l, w) => { if (l < h * .045) return; const x2 = x1 + Math.cos(a) * l, y2 = y1 + Math.sin(a) * l; s += `<path d="M${n1(x1)} ${n1(y1)}L${n1(x2)} ${n1(y2)}" stroke-width="${n1(w)}"/>`; const m = r() > .4 ? 3 : 2; for (let k = 0; k < m; k++) go(x2, y2, a + (k - (m - 1) / 2) * (.55 + r() * .45) + (r() - .5) * .3, l * (.62 + r() * .15), w * .62); }; go(x, y, -Math.PI / 2 + (r() - .5) * .2, h * .32, h * .075); return `<g stroke="${c}" stroke-linecap="round" fill="none">${s}</g>`; }
export const fog = (y, h, c = '#ffffff', k = .5) => rect(0, y, W, h, lin([c + '@0', c + '@' + k, c + '@0']));
export const beam = (x, y, x2, y2, w2, c = '#fff6c8', k = .55, w1 = 6) => { const a = Math.atan2(y2 - y, x2 - x), px = -Math.sin(a), py = Math.cos(a); const v = Math.abs(y2 - y) > Math.abs(x2 - x); return poly(`${n1(x + px * w1)},${n1(y + py * w1)} ${n1(x2 + px * w2)},${n1(y2 + py * w2)} ${n1(x2 - px * w2)},${n1(y2 - py * w2)} ${n1(x - px * w1)},${n1(y - py * w1)}`, lin([c + '@' + k, c + '@0'], v ? 0 : x2 > x ? 0 : 1, v ? (y2 > y ? 0 : 1) : 0, v ? 0 : x2 > x ? 1 : 0, v ? (y2 > y ? 1 : 0) : 0), { bl: 3 }); };
export const road = (vx, y, w1 = 14, w2 = 620, c = '#4b4f5c', dash = '#f5d76a', bx = vx) => { let s = poly(`${vx - w1},${y} ${vx + w1},${y} ${bx + w2 / 2},${H} ${bx - w2 / 2},${H}`, lin([lt(c, .15), dk(c, .2)])); if (dash) for (let k = 0; k < 7; k++) { const p = (t) => { const u = t * t, xx = vx + (bx - vx) * u; return [xx, y + (H - y) * u, 1 + u * 9]; }; const [xa, ya, wa] = p((k + .3) / 7), [xb, yb, wb] = p((k + .75) / 7); s += poly(`${n1(xa - wa)},${n1(ya)} ${n1(xa + wa)},${n1(ya)} ${n1(xb + wb)},${n1(yb)} ${n1(xb - wb)},${n1(yb)}`, dash); } return s; };
export const room = (w, fl = '#8a5a3c', y = 400, o = {}) => rect(0, 0, W, y, lin([dk(w, .12), w, lt(w, .1)])) + (o.paper ? papr(o.paper, y) : '') + gnd(y, lt(fl, .08), dk(fl, .3)) + (o.boards === 0 ? '' : boards(y, dk(fl, .35))) + rect(0, y - 14, W, 14, o.skirt || lt(w, .45)) + rect(0, y, W, 4, '#000000', { op: .22 });
const papr = (c, y) => { let s = ''; for (let x = 16; x < W; x += 48) s += `<rect x="${x}" y="0" width="18" height="${y}" fill="${c}" opacity=".3"/>`; return s; };
export const boards = (y, c) => { let s = ''; for (let k = -12; k <= 12; k++) s += `<path d="M${480 + k * 58} ${y}L${480 + k * 150} ${H}"/>`; return `<g stroke="${c}" stroke-width="2" opacity=".35">${s}</g>`; };
export const tiles = (y, a, b) => { let s = gnd(y, a, dk(a, .1)); const ys = [0, .1, .24, .44, .7, 1].map((t) => y + (H - y) * t), xs = (k, yy) => 480 + k * (58 + (yy - y) / (H - y) * 92); for (let q = 0; q < 5; q++) for (let k = -10; k < 10; k++) if ((q + k) & 1) s += poly(`${n1(xs(k, ys[q]))},${n1(ys[q])} ${n1(xs(k + 1, ys[q]))},${n1(ys[q])} ${n1(xs(k + 1, ys[q + 1]))},${n1(ys[q + 1])} ${n1(xs(k, ys[q + 1]))},${n1(ys[q + 1])}`, b); return s; };
export const win = (x, y, w, h, inner, c = '#f3ead8', o = {}) => rect(x - 10, y - 10, w + 20, h + 20, c, { rx: 5 }) + clip(rect(x, y, w, h, '#000'), inner) + (o.bars === 0 ? '' : rect(x + w / 2 - 4, y, 8, h, c) + rect(x, y + h / 2 - 4, w, 8, c)) + (o.sill === 0 ? '' : rect(x - 20, y + h + 8, w + 40, 12, dk(c, .1), { rx: 3 }));
export const table = (x, y, w, h, c = '#7b4a2d') => shadow(x, y, w * .5, .3) + rect(x - w * .43, y - h, 14, h, dk(c, .3)) + rect(x + w * .43 - 14, y - h, 14, h, dk(c, .3)) + rect(x - w / 2, y - h - 6, w, 16, lin([lt(c, .18), c]), { rx: 5 });
export function rain(n = 90, c = '#cfe2f5', dx = -8, seed = 2, k = .5) { const r = rng(seed); let s = ''; for (let q = 0; q < n; q++) { const l = 14 + r() * 22, x = r() * (W + 60), y = r() * H; s += `<path d="M${n1(x)} ${n1(y)}l${n1(dx * l / 24)} ${n1(l)}" stroke-width="${n1(1 + r() * 1.500)}"/>`; } return `<g stroke="${c}" stroke-linecap="round" opacity="${k}">${s}</g>`; }
export function snow(n = 90, seed = 2, c = '#ffffff', k = 4) { const r = rng(seed); let s = ''; for (let q = 0; q < n; q++) s += `<circle cx="${n1(r() * W)}" cy="${n1(r() * H)}" r="${n1(1 + r() * r() * k)}" opacity="${n1(.4 + r() * .6)}"/>`; return `<g fill="${c}">${s}</g>`; }
export function rays(y0 = 0, c = '#ffffff', k = .16, seed = 4, n = 6) { const r = rng(seed); let s = ''; for (let q = 0; q < n; q++) { const x = (q + r()) * W / n, w = 18 + r() * 45; s += poly(`${n1(x)},${y0} ${n1(x + w)},${y0} ${n1(x + w * 2 - 120)},${H} ${n1(x - w - 120)},${H}`, lin([c + '@' + k, c + '@0'])); } return s; }
export function burst(x, y, c, k = .35, n = 16) { let s = ''; for (let q = 0; q < n; q++) { const a = q / n * 6.283, b = a + 3.1416 / n; s += `M${x} ${y}L${n1(x + Math.cos(a) * 1300)} ${n1(y + Math.sin(a) * 1300)}L${n1(x + Math.cos(b) * 1300)} ${n1(y + Math.sin(b) * 1300)}Z`; } return path(s, c, { op: k }); }
export const tint = (c, k = .4, mode = 'multiply') => `<rect width="${W}" height="${H}" fill="${c}" opacity="${k}" style="mix-blend-mode:${mode}"/>`;
export const vig = (k = .32, c = '#000000') => rect(0, 0, W, H, rad([c + '@0', c + '@0', c + '@' + k]), { transform: `translate(${W / 2} ${H / 2}) scale(1.42) translate(${-W / 2} ${-H / 2})` });
export const curtains = (c = '#a3182b', w = 150) => { const one = (x, d) => { let s = path(`M${x} 0H${x + d * w}Q${x + d * w * 1.05} 260 ${x + d * w * .55} ${H}H${x}Z`, lin([c, dk(c, .35)])); for (let k = 1; k < 5; k++) s += path(`M${x + d * w * k / 5} 0Q${x + d * w * k / 5} 260 ${x + d * w * k / 8.500} ${H}`, 'none', { st: dk(c, .45), sw: 5, op: .5 }); return s; }; let v = ''; for (let k = 0; k < 8; k++) v += path(`M${k * 120} 0h120v36q-60 44 -120 0z`, lin([lt(c, .08), dk(c, .3)])); return one(0, 1) + one(W, -1) + v; };
export const lamp = (x, y, h, c = '#ffe9a3', post = '#23242e') => glow(x, y - h, h * .55, c, .75) + rect(x - 4, y - h, 8, h, post) + rect(x - 11, y - 8, 22, 8, post, { rx: 3 }) + rect(x - 11, y - h - 22, 22, 28, lin([lt(c, .5), c]), { rx: 5 }) + poly(`${x - 15},${y - h - 20} ${x + 15},${y - h - 20} ${x},${y - h - 36}`, post);
export const flames = (y, h, seed = 2, n = 14, x0 = 0, x1 = W) => { const r = rng(seed); let s = ''; for (let k = 0; k < n; k++) s += i('fire', x0 + (k + .5 + (r() - .5) * .6) * (x1 - x0) / n, y + 6, h * (.55 + r() * .45), { sh: 0, flip: r() > .5 }); return s; };
// hats and other bits for fig({ raw })
export const fedora = (c = '#6b4a2c') => `<ellipse cx="0" cy="11" rx="26" ry="5.500" fill="${dk(c, .15)}"/><path d="M-15 10Q-16 -8 -8 -9Q0 -5 8 -9Q16 -8 15 10Z" fill="${lin([lt(c, .15), c])}"/><path d="M-15 6Q0 11 15 6V10Q0 15 -15 10Z" fill="${dk(c, .5)}"/>`;
export const cone = (c, h = 34) => `<path d="M-14 12L0 ${-h + 8}L14 12Q0 17 -14 12Z" fill="${lin([lt(c, .2), c])}"/>`;
export const specs = (y = 19, r = 5.500, c = '#1b1c28') => `<g fill="#ffffff33" stroke="${c}" stroke-width="1.800"><circle cx="-6.500" cy="${y}" r="${r}"/><circle cx="6.500" cy="${y}" r="${r}"/></g>`;
export const boat = (x, y, s = 1, hull = '#c8542f', sail = '#fdf3dc', flag = '#e0304a') => `<g transform="translate(${x} ${y}) scale(${s})">` + ell(0, 6, 90, 8, '#00000033') + path('M-80 -26H84L58 8H-56Z', lin([lt(hull, .15), dk(hull, .3)])) + rect(-4, -190, 7, 166, '#6b452a') + path('M8 -182Q92 -110 86 -40H8Z', lin([lt(sail, .3), dk(sail, .1)])) + path('M-10 -160Q-66 -96 -70 -40H-10Z', lin([sail, dk(sail, .16)])) + poly('-1,-190 34,-200 -1,-212', flag) + '</g>';
export const mug = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})">` + path('M20 -30a16 14 0 1 1 0 22', 'none', { st: c, sw: 7 }) + rect(-24, -44, 48, 44, lin([lt(c, .2), dk(c, .15)]), { rx: 7 }) + ell(0, -43, 24, 6, dk(c, .55)) + '</g>';
export const steam = (x, y, h = 70, c = '#ffffff') => soft(4, path(`M${x} ${y}q${-h * .25} ${-h * .25} 0 ${-h * .5}t0 ${-h * .5}`, 'none', { st: c, sw: 9, op: .55 }));
export const fit = (name, w, h) => { const b = boxes[name]; if (!b) throw new Error('no such artwork: ' + name); return Math.min(h, w * b[3] / b[2]); };
