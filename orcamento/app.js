/* Orçamento — controle do orçamento familiar (local-first).
   Os dados ficam no aparelho (localStorage). Tudo passa por save(), para a
   sincronização do casal poder ser ligada depois sem mudar o resto. */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = 'orcamento.v1';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const r2 = n => Math.round(n * 100) / 100;

/* ---------- números e datas ---------- */
const BRL = new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'});
const NUM = new Intl.NumberFormat('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const money = n => BRL.format(r2(n || 0));
const num = n => NUM.format(r2(n || 0));
const kmoney = n => { const a = Math.abs(n); return (n < 0 ? '−' : '') + (a >= 1000 ? (a / 1000).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' mil' : Math.round(a)); };
const MES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const mk = (y, m) => y + '-' + String(m).padStart(2, '0');
const ym = k => k.split('-').map(Number);
const addM = (k, d) => { let [y, m] = ym(k); m += d; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return mk(y, m); };
const mLong = k => { const [y, m] = ym(k); return MES[m - 1][0].toUpperCase() + MES[m - 1].slice(1) + ' ' + y; };
const mShort = k => { const [y, m] = ym(k); return MES[m - 1].slice(0, 3) + '/' + String(y).slice(2); };
const today = () => { const d = new Date(); return mk(d.getFullYear(), d.getMonth() + 1); };
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const yearOf = k => +k.slice(0, 4);

/* Lê um valor como na planilha: "1.234,56", "99,9", "99.9", "20+58+108", "=20+58+108". */
function parseVal(str) {
  let s = String(str ?? '').trim().replace(/^=/, '').replace(/R\$/gi, '').replace(/\s+/g, '');
  if (s === '') return null;
  s = s.replace(/[\d.,]+/g, t => {
    if (t.includes(',')) return t.replace(/\./g, '').replace(',', '.');
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) return t.replace(/\./g, '');
    return t;
  });
  let i = 0;
  const peek = () => s[i];
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const w = term(); v = o === '+' ? v + w : v - w; } return v; }
  function term() { let v = fac(); while (peek() === '*' || peek() === '/' || peek() === 'x') { const o = s[i++]; const w = fac(); v = o === '/' ? v / w : v * w; } return v; }
  function fac() {
    if (peek() === '-') { i++; return -fac(); }
    if (peek() === '+') { i++; return fac(); }
    if (peek() === '(') { i++; const v = expr(); if (s[i++] !== ')') throw 0; return v; }
    const m = /^\d+(\.\d+)?|^\.\d+/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; return parseFloat(m[0]);
  }
  try { const v = expr(); if (i !== s.length || !isFinite(v)) return NaN; return r2(v); } catch { return NaN; }
}

/* ---------- estado ---------- */
let S = load();
let cur = today();
let view = 'mes';
let pYear = null;
const openSecs = new Set();
const closedSecs = new Set(JSON.parse(localStorage.getItem('orcamento.fechados') || '[]'));
const gName = s => s.name.replace(/\s*\([+-]\)\s*$/, '');
const undo = [];

function blank() { return {v: 1, months: [], sections: [], cfg: {reserva: 0, acumDesde: null, tema: 'auto'}, upd: 0}; }
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1) return fix(s); } catch {}
  return blank();
}
const VARIA = /mercado|gasolina|combust|cart[ãa]o|fatura|nubank|inter\b|c6|sicoob|bradesco|mercado livre|farm[áa]cia|lazer|custos/i;
function fix(s) {
  s.cfg = Object.assign({reserva: 0, acumDesde: null, tema: 'auto'}, s.cfg || {});
  for (const sec of s.sections) for (const it of sec.items) { it.vals ||= {}; it.pago ||= {}; it.lanc ||= {}; it.tipo ||= 'variavel'; it.modo ||= 'valor'; }
  if (!s.cfg.mig2) { // v3: gastos do dia a dia (mercado, gasolina, cartões…) passam a ser variáveis
    for (const sec of s.sections) for (const it of sec.items) if (VARIA.test(it.name) || /CART/i.test(sec.name)) it.tipo = 'variavel';
    s.cfg.mig2 = true;
  }
  s.months.sort();
  return s;
}
function save(label) {
  S.upd = Date.now();
  localStorage.setItem(KEY, JSON.stringify(S));
  cloudPush();
  render();
  if (label) toast(label, true);
}
/* Chame antes de mudar o estado; permite "Desfazer". */
function snap() { undo.push(JSON.stringify(S)); if (undo.length > 40) undo.shift(); }
function doUndo() { const s = undo.pop(); if (!s) return; S = fix(JSON.parse(s)); localStorage.setItem(KEY, JSON.stringify(S)); cloudPush(); render(); toast('Desfeito'); }

/* ---------- cálculos (iguais aos da planilha) ---------- */
const sumL = (it, m) => r2((it.lanc[m] || []).reduce((a, l) => a + (+l.v || 0), 0));
const cell = (it, m) => it.modo === 'lanc' ? sumL(it, m) : (it.vals[m] ?? 0);
const hasCell = (it, m) => it.modo === 'lanc' ? (it.lanc[m] || []).length > 0 : it.vals[m] != null;
const secTot = (sec, m) => r2(sec.items.reduce((a, it) => a + cell(it, m), 0));
const rec = m => r2(S.sections.filter(s => s.kind === 'in').reduce((a, s) => a + secTot(s, m), 0));
const gas = m => r2(S.sections.filter(s => s.kind !== 'in').reduce((a, s) => a + secTot(s, m), 0));
const saldo = m => r2(rec(m) - gas(m));
function acum(m) {
  const from = S.cfg.acumDesde || S.months[0];
  if (!from || m < from) return null;
  let a = +S.cfg.reserva || 0;
  for (const k of S.months) { if (k < from) continue; if (k > m) break; a += saldo(k); }
  return r2(a);
}
const extras = m => r2(S.sections.filter(s => s.kind === 'in').reduce((a, s) => a + s.items.filter(i => i.extra).reduce((b, i) => b + cell(i, m), 0), 0));
const years = () => [...new Set(S.months.map(yearOf))];
const monthsOf = y => S.months.filter(k => yearOf(k) === y);
const findItem = id => { for (const s of S.sections) { const it = s.items.find(i => i.id === id); if (it) return [s, it]; } return [null, null]; };

/* ---------- navegação ---------- */
function go(v) {
  if (!['mes', 'ano', 'painel', 'ajustes'].includes(v)) v = 'mes';
  view = v;
  $$('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  $('#mnav').style.visibility = v === 'mes' && S.months.length ? 'visible' : 'hidden';
  render();
  scrollTo(0, 0);
}
addEventListener('hashchange', () => go((location.hash || '#mes').slice(1)));
$('#mPrev').onclick = () => setCur(-1);
$('#mNext').onclick = () => setCur(1);
$('#mSel').onchange = e => { cur = e.target.value; render(); };
function setCur(d) { const i = S.months.indexOf(cur) + d; if (i >= 0 && i < S.months.length) { cur = S.months[i]; render(); } }

function render() {
  document.documentElement.dataset.theme = S.cfg.tema === 'auto' ? '' : S.cfg.tema;
  const gate = phase !== 'ready';
  document.body.classList.toggle('gate', gate);
  for (const k of ['mes', 'ano', 'painel', 'ajustes']) $('#v-' + k).hidden = gate || k !== view;
  $('#v-gate').hidden = !gate;
  $$('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === view));
  if (gate) { $('#mnav').style.visibility = 'hidden'; $('#sub').textContent = 'Família'; rGate(); return; }
  if (S.months.length && !S.months.includes(cur)) cur = S.months.includes(today()) ? today() : (today() > S.months.at(-1) ? S.months.at(-1) : S.months[0]);
  $('#mSel').innerHTML = S.months.map(k => `<option value="${k}"${k === cur ? ' selected' : ''}>${mLong(k)}</option>`).join('');
  $('#mPrev').disabled = S.months.indexOf(cur) <= 0;
  $('#mNext').disabled = S.months.indexOf(cur) >= S.months.length - 1;
  $('#sub').textContent = famNames() || (S.months.length ? `${mShort(S.months[0])} a ${mShort(S.months.at(-1))}` : 'Família');
  $('#mnav').style.visibility = view === 'mes' && S.months.length ? 'visible' : 'hidden';
  if (view === 'mes') rMes();
  else if (view === 'ano') rAno();
  else if (view === 'painel') rPainel();
  else rAjustes();
}

/* ---------- tela vazia ---------- */
function emptyState() {
  return `<div class="card empty-st">
    <h2 style="margin-top:0">Vamos começar</h2>
    <p class="mut">Importe a sua planilha de orçamento (.xlsx). O app lê os grupos, as linhas e os valores de cada mês do jeito que estão nela.</p>
    <div class="btns"><button class="btn pri" data-act="import">Importar planilha</button><button class="btn" data-act="novo">Começar do zero</button></div>
    ${hasSeed() ? '<p style="margin-top:14px"><button class="btn" data-act="seed">Carregar a planilha oficial</button></p>' : ''}
  </div>`;
}

/* ---------- MÊS ---------- */
function rMes() {
  const el = $('#v-mes');
  if (!S.months.length) { el.innerHTML = emptyState(); return; }
  const m = cur, R = rec(m), G = gas(m), sd = r2(R - G), ac = acum(m);
  let tot = 0, pg = 0;
  for (const s of S.sections) if (s.kind !== 'in') for (const it of s.items) { const v = cell(it, m); if (v > 0) { tot += v; if (it.pago[m]) pg += v; } }
  const pct = tot ? Math.round(pg / tot * 100) : 0;
  const left = r2(tot - pg);
  const pv = S.months[S.months.indexOf(m) - 1];
  let h = `<div class="hero ${sd < 0 ? 'bad' : 'good'}">
      <div class="hero-top"><div><span>Saldo do mês</span><b class="${sd < 0 ? 'neg' : 'pos'}">${money(sd)}</b><small class="mut">${sd < 0 ? 'vai faltar' : 'vai sobrar'}${pv ? ` · mês passado ${money(saldo(pv))}` : ''}</small></div>
        <div class="acc"><span>Acumulado</span><b class="${ac == null ? '' : ac < 0 ? 'neg' : 'pos'}">${ac == null ? '—' : money(ac)}</b></div></div>
      <div class="hero-row"><div><small>Entra</small><b>${money(R)}</b></div><div><small>Sai</small><b>${money(G)}</b></div></div>
    </div>
    <div class="card paybox"><div class="row"><b>Contas pagas</b><span>${pct}%</span></div><div class="prog"><i style="width:${pct}%"></i></div>
      <p class="small mut" style="margin:6px 0 0">${left > 0 ? `Falta pagar ${money(left)} — toque no círculo quando pagar` : tot ? 'Tudo pago neste mês 🎉' : 'Nenhuma conta neste mês'}</p></div>
    <div class="grid2">`;
  for (const s of S.sections) {
    const its = s.items.filter(it => hasCell(it, m) && (cell(it, m) !== 0 || (it.lanc[m] || []).length)), rest = s.items.filter(it => !its.includes(it));
    const np = its.filter(it => it.pago[m]).length;
    const open = openSecs.has(s.id), shut = closedSecs.has(s.id);
    h += `<div class="card sec ${s.kind === 'in' ? 'in' : ''} ${shut ? 'shut' : ''}"><button class="sech" data-act="fold" data-sec="${s.id}" aria-expanded="${!shut}"><span class="sect">${shut ? '▸' : '▾'} ${esc(gName(s))}</span><span class="val">${money(secTot(s, m))}</span></button>
      <div class="secsub">${its.length ? `${np} de ${its.length} ${s.kind === 'in' ? 'recebidas' : 'pagas'}` : 'Nada neste mês'}</div>`;
    if (shut) { h += '</div>'; continue; }
    const line = it => {
      const v = cell(it, m), has = hasCell(it, m), p = !!it.pago[m];
      const ls = it.lanc[m] || [], lsum = sumL(it, m);
      let extra = '';
      if (it.modo !== 'lanc' && ls.length) {
        const over = lsum > v;
        extra = `<small>${money(lsum)} de ${money(v)} · ${over ? 'passou ' + money(lsum - v) : 'resta ' + money(v - lsum)}</small><div class="bar2 ${over ? 'over' : ''}"><i style="width:${v ? Math.min(100, lsum / v * 100) : 100}%"></i></div>`;
      } else if (it.modo === 'lanc') extra = `<small>${ls.length} lançamento${ls.length === 1 ? '' : 's'}</small>`;
      else if (it.nota) extra = `<small>${esc(it.nota)}</small>`;
      return `<div class="it ${p ? 'pago' : ''}" data-id="${it.id}">
        <button class="chk ${p ? 'on' : ''}" data-act="pago" aria-label="${p ? 'Desmarcar' : 'Marcar como pago'}: ${esc(it.name)}"><i>${p ? '✓' : ''}</i></button>
        <div class="nm" data-act="edit"><span>${esc(it.name)}</span>${it.tipo === 'fixa' ? '<span class="tag">fixa</span>' : ''}${it.extra ? '<span class="tag">extra</span>' : ''}${extra}</div>
        <div class="val ${has ? '' : 'empty'}" data-act="edit">${has ? money(v) : '—'}</div></div>`;
    };
    h += its.map(line).join('');
    if (rest.length) h += `<button class="more" data-act="togsec" data-sec="${s.id}">${open ? '▴ Esconder' : '▾ Mostrar'} ${rest.length} sem valor neste mês</button>${open ? rest.map(line).join('') : ''}`;
    h += `<div class="secf"><button class="btn link" data-act="additem" data-sec="${s.id}">+ Adicionar</button><button class="btn link sm mut" data-act="editsec" data-sec="${s.id}">Editar grupo</button></div></div>`;
  }
  h += `</div><div class="btns" style="margin-top:4px"><button class="btn" data-act="addsec">+ Novo grupo</button></div>`;
  el.innerHTML = h;
}

/* ---------- ANO: os meses em cartões ---------- */
function rAno() {
  const el = $('#v-ano');
  if (!S.months.length) { el.innerHTML = emptyState(); return; }
  const td = today();
  const mx = Math.max(1, ...S.months.map(k => Math.max(rec(k), gas(k))));
  let h = '<p class="small mut" style="margin:0 0 4px">Toque em um mês para ver e editar as contas dele.</p>', yy = null;
  for (const k of S.months) {
    if (yearOf(k) !== yy) {
      if (yy !== null) h += '</div>';
      yy = yearOf(k);
      const sd = r2(monthsOf(yy).reduce((a, x) => a + saldo(x), 0));
      h += `<div class="yhead"><h2>${yy}</h2><span class="${sd < 0 ? 'neg' : 'pos'}">${sd < 0 ? 'falta' : 'sobra'} ${money(Math.abs(sd))} no ano</span></div><div class="mgrid">`;
    }
    const R = rec(k), G = gas(k), sd = r2(R - G), ac = acum(k);
    h += `<button class="mcard ${k === td ? 'now' : ''}" data-act="openm" data-m="${k}">
      <div class="row"><b>${mLong(k).split(' ')[0]}${k === td ? ' <span class="tag">agora</span>' : ''}</b><span class="${sd < 0 ? 'neg' : 'pos'} num">${sd < 0 ? '−' : '+'}${money(Math.abs(sd))}</span></div>
      <div class="mb"><i style="width:${R / mx * 100}%;background:var(--series-1)"></i></div>
      <div class="mb"><i style="width:${G / mx * 100}%;background:var(--series-2)"></i></div>
      <div class="row small mut"><span>Entra ${money(R)}</span><span>Sai ${money(G)}</span></div>
      ${ac != null ? `<div class="small mut">Acumulado: <b class="${ac < 0 ? 'neg' : 'pos'}">${money(ac)}</b></div>` : ''}
    </button>`;
  }
  h += `</div><div class="legend"><span><i style="background:var(--series-1)"></i>Entra (receitas)</span><span><i style="background:var(--series-2)"></i>Sai (gastos)</span></div>`;
  el.innerHTML = h;
}

/* ---------- PAINEL ---------- */
function rPainel() {
  const el = $('#v-painel');
  if (!S.months.length) { el.innerHTML = emptyState(); return; }
  const ys = years();
  if (!ys.includes(pYear)) pYear = ys.includes(new Date().getFullYear() + 1) && monthsOf(new Date().getFullYear()).length <= 3 ? new Date().getFullYear() + 1 : (ys.includes(new Date().getFullYear()) ? new Date().getFullYear() : ys.at(-1));
  const ms = monthsOf(pYear);
  const sum = f => r2(ms.reduce((a, k) => a + f(k), 0));
  const R = sum(rec), G = sum(gas), SD = r2(R - G), EX = sum(extras);
  let h = `<div class="chips">${ys.map(y => `<button class="chip ${y === pYear ? 'on' : ''}" data-act="pyear" data-y="${y}">${y}</button>`).join('')}</div>
  <div class="kp5">
    <div class="kpi"><span>Receitas ${pYear}</span><b>${money(R)}</b></div>
    <div class="kpi"><span>Despesas ${pYear}</span><b>${money(G)}</b></div>
    <div class="kpi"><span>Saldo previsto</span><b class="${SD < 0 ? 'neg' : 'pos'}">${money(SD)}</b></div>
    <div class="kpi"><span>Saldo sem extras</span><b class="${SD - EX < 0 ? 'neg' : 'pos'}">${money(SD - EX)}</b><small>sem PLR, 13º e extras</small></div>
    <div class="kpi"><span>Final com reserva</span><b class="${SD + (+S.cfg.reserva || 0) < 0 ? 'neg' : 'pos'}">${money(SD + (+S.cfg.reserva || 0))}</b><small>reserva: ${money(S.cfg.reserva)}</small></div>
  </div>`;
  h += `<div class="card"><h3>Receitas × gastos por mês</h3><div class="legend"><span><i style="background:var(--series-1)"></i>Receitas</span><span><i style="background:var(--series-2)"></i>Gastos</span></div><div class="chart" id="ch1"></div></div>`;
  h += `<div class="card"><h3>Saldo de cada mês</h3><p class="small mut" style="margin:2px 0 6px">Acima da linha sobra dinheiro; abaixo, falta.</p><div class="chart" id="ch2"></div></div>`;
  // categorias
  const cats = S.sections.filter(s => s.kind !== 'in').map(s => ({n: s.name.replace(/\s*\([+-]\)\s*$/, ''), v: sum(k => secTot(s, k))})).sort((a, b) => b.v - a.v);
  const mx = Math.max(1, ...cats.map(c => c.v));
  h += `<div class="grid2"><div class="card"><h3>Para onde vai o dinheiro em ${pYear}</h3>${cats.map(c => `<div class="hb"><span>${esc(c.n)}</span><span class="tr"><i style="width:${c.v / mx * 100}%"></i></span><b>${money(c.v)} <span class="mut small">${G ? Math.round(c.v / G * 100) : 0}%</span></b></div>`).join('')}</div>`;
  // dívidas / parcelamentos
  const td = today();
  const dvs = [];
  for (const s of S.sections) for (const it of s.items) if (it.divida) {
    const fut = S.months.filter(k => k >= td && cell(it, k) > 0);
    const last = S.months.filter(k => cell(it, k) > 0).at(-1);
    dvs.push({it, rest: r2(fut.reduce((a, k) => a + cell(it, k), 0)), n: fut.length, last, livre: last ? addM(last, 1) : null});
  }
  h += `<div class="card"><h3>Empréstimos e parcelamentos</h3>${dvs.length ? dvs.map(d => `<div class="dv"><div><b>${esc(d.it.name)}</b><br><span class="small mut">${d.n} parcela${d.n === 1 ? '' : 's'} a partir de ${mShort(td)}${d.last ? ' · última em ' + mShort(d.last) : ''}</span>${d.livre ? `<br><span class="small pos">Livre a partir de ${mLong(d.livre)}</span>` : ''}</div><b class="num">${money(d.rest)}</b></div>`).join('') : '<p class="small mut">Nenhuma linha marcada. Abra uma linha (ex.: um empréstimo), toque em “Configurar linha” e marque “Acompanhar como empréstimo”.</p>'}</div></div>`;
  el.innerHTML = h;
  barsChart($('#ch1'), ms, [{f: rec, c: 'var(--series-1)', n: 'Receitas'}, {f: gas, c: 'var(--series-2)', n: 'Gastos'}]);
  saldoChart($('#ch2'), ms);
}

function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return 10 * p; }
function tipAt(box, x, y, html) { let t = $('.tip', box); if (!t) { t = document.createElement('div'); t.className = 'tip'; box.append(t); } t.innerHTML = html; t.style.display = 'block'; const w = box.clientWidth; t.style.left = Math.min(Math.max(x, 70), w - 70) + 'px'; t.style.top = y + 'px'; }
function tipInfo(k) { const sd = saldo(k); return `<b>${mLong(k)}</b><br>Receitas: ${money(rec(k))}<br>Gastos: ${money(gas(k))}<br>Saldo: <b>${money(sd)}</b>`; }
function wireHits(box, ms, W) {
  const svg = $('svg', box);
  $$('.hit', box).forEach(r => {
    const show = () => { $$('.hit.on', box).forEach(x => x.classList.remove('on')); r.classList.add('on'); const sc = svg.clientWidth / W; tipAt(box, (+r.getAttribute('x') + +r.getAttribute('width') / 2) * sc, 8, tipInfo(r.dataset.m)); };
    r.addEventListener('pointerenter', show); r.addEventListener('click', show);
  });
  box.addEventListener('pointerleave', () => { const t = $('.tip', box); if (t) t.style.display = 'none'; $$('.hit.on', box).forEach(x => x.classList.remove('on')); });
}
function barsChart(box, ms, series) {
  const W = Math.max(300, Math.min(900, box.clientWidth || 640)), H = 230, L = 44, B = 24, T = 10, pw = W - L - 6, ph = H - T - B;
  const max = niceMax(Math.max(0, ...ms.flatMap(k => series.map(s => s.f(k)))));
  const gw = pw / ms.length, bw = Math.max(3, Math.min(18, (gw - 8) / 2));
  let g = '';
  for (let i = 0; i <= 4; i++) { const y = T + ph - ph * i / 4; g += `<line class="gl" x1="${L}" x2="${W - 6}" y1="${y}" y2="${y}"/><text class="ax" x="${L - 6}" y="${y + 4}" text-anchor="end">${kmoney(max * i / 4)}</text>`; }
  ms.forEach((k, i) => {
    const cx = L + gw * i + gw / 2;
    series.forEach((s, j) => {
      const v = Math.max(0, s.f(k)), hh = ph * v / max, x = cx - bw - 1 + j * (bw + 2), y = T + ph - hh;
      if (hh > 0) g += `<path d="M${x},${T + ph}V${y + Math.min(4, hh)}q0,-${Math.min(4, hh)} ${Math.min(4, bw / 2)},-${Math.min(4, hh)}h${bw - 2 * Math.min(4, bw / 2)}q${Math.min(4, bw / 2)},0 ${Math.min(4, bw / 2)},${Math.min(4, hh)}V${T + ph}Z" fill="${s.c}"/>`;
    });
    g += `<text class="ax" x="${cx}" y="${H - 6}" text-anchor="middle">${MES[ym(k)[1] - 1].slice(0, 3)}</text><rect class="hit" data-m="${k}" x="${L + gw * i}" y="${T}" width="${gw}" height="${ph}"/>`;
  });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Receitas e gastos por mês">${g}</svg>`;
  wireHits(box, ms, W);
}
function saldoChart(box, ms) {
  const W = Math.max(300, Math.min(900, box.clientWidth || 640)), H = 200, L = 44, B = 24, T = 10, pw = W - L - 6, ph = H - T - B;
  const vals = ms.map(saldo);
  const hi = niceMax(Math.max(0, ...vals)), lo = -niceMax(Math.max(0, ...vals.map(v => -v))) * (Math.min(0, ...vals) < 0 ? 1 : 0);
  const span = hi - lo || 1, y0 = T + ph * hi / span;
  const gw = pw / ms.length, bw = Math.max(4, Math.min(26, gw - 10));
  let g = `<text class="ax" x="${L - 6}" y="${T + 4}" text-anchor="end">${kmoney(hi)}</text>${lo < 0 ? `<text class="ax" x="${L - 6}" y="${T + ph + 4}" text-anchor="end">${kmoney(lo)}</text><line class="gl" x1="${L}" x2="${W - 6}" y1="${T + ph}" y2="${T + ph}"/>` : ''}<line class="gl" x1="${L}" x2="${W - 6}" y1="${T}" y2="${T}"/>`;
  ms.forEach((k, i) => {
    const v = vals[i], cx = L + gw * i + gw / 2, hh = Math.abs(v) / span * ph, x = cx - bw / 2, r = Math.min(4, hh, bw / 2);
    if (hh > 0.5) g += v >= 0
      ? `<path d="M${x},${y0}V${y0 - hh + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${y0}Z" fill="var(--series-1)"/>`
      : `<path d="M${x},${y0}V${y0 + hh - r}q0,${r} ${r},${r}h${bw - 2 * r}q${r},0 ${r},-${r}V${y0}Z" fill="var(--neg-bar)"/>`;
    g += `<text class="ax" x="${cx}" y="${H - 6}" text-anchor="middle">${MES[ym(k)[1] - 1].slice(0, 3)}</text><rect class="hit" data-m="${k}" x="${L + gw * i}" y="${T}" width="${gw}" height="${ph}"/>`;
  });
  g += `<line class="zero" x1="${L}" x2="${W - 6}" y1="${y0}" y2="${y0}"/><text class="ax" x="${L - 6}" y="${y0 + 4}" text-anchor="end">0</text>`;
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Saldo de cada mês">${g}</svg>`;
  wireHits(box, ms, W);
}

/* ---------- AJUSTES ---------- */
function rAjustes() {
  const el = $('#v-ajustes');
  const opts = S.months.map(k => `<option value="${k}"${k === (S.cfg.acumDesde || S.months[0]) ? ' selected' : ''}>${mLong(k)}</option>`).join('');
  el.innerHTML = `
  <div class="card"><h3>Planilha</h3>
    <p class="small mut">Importar substitui os dados do app pelos da planilha (grupos, linhas, valores de cada mês, reserva e os gastos da aba Mercado). Exportar gera um .xlsx no mesmo formato, com as fórmulas de total.</p>
    <div class="btns"><button class="btn pri" data-act="import">Importar planilha (.xlsx)</button>${S.months.length ? '<button class="btn" data-act="export">Exportar para Excel</button>' : ''}</div></div>
  ${S.months.length ? `<div class="card"><h3>Saldo</h3>
    <div class="field" style="margin-top:8px"><label for="cfRes">Reserva atual (soma no saldo acumulado e no “final com reserva”)</label><input id="cfRes" inputmode="decimal" value="${num(S.cfg.reserva)}"></div>
    <div class="field"><label for="cfAc">Somar o saldo acumulado a partir de</label><select id="cfAc">${opts}</select></div></div>
  <div class="card"><h3>Meses</h3><p class="small mut">${S.months.length} meses: ${mLong(S.months[0])} a ${mLong(S.months.at(-1))}.</p>
    <div class="btns"><button class="btn" data-act="addyear">+ Mais 12 meses</button><button class="btn" data-act="addm">+ 1 mês</button><button class="btn" data-act="delfirst">Remover ${mShort(S.months[0])}</button></div>
    <p class="small mut" style="margin-top:8px">Ao criar meses novos, as linhas fixas copiam o valor do último mês; as variáveis ficam em branco.</p></div>` : ''}
  <div class="card"><h3>Backup</h3><p class="small mut">${me ? 'Os dados ficam no servidor (e uma cópia neste aparelho). Um backup extra de vez em quando não faz mal.' : 'Os dados estão guardados só neste aparelho. Baixe um backup de vez em quando.'}</p>
    <div class="btns">${S.months.length ? '<button class="btn" data-act="bkp">Baixar backup</button>' : ''}<button class="btn" data-act="restore">Restaurar backup</button></div>
    <p class="small mut" style="margin-top:8px">Última alteração: ${S.upd ? new Date(S.upd).toLocaleString('pt-BR') : '—'}</p></div>
  ${famCard()}
  <div class="card"><h3>Aparência</h3><div class="chips" style="margin-top:8px">${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([v, n]) => `<button class="chip ${S.cfg.tema === v ? 'on' : ''}" data-act="tema" data-t="${v}">${n}</button>`).join('')}</div></div>
  ${S.months.length ? '<div class="card"><h3>Apagar</h3><p class="small mut">Remove todos os dados deste aparelho.</p><button class="btn dan" data-act="wipe">Apagar tudo</button></div>' : ''}
  ${window.AndroidApp ? '' : `<div class="card"><h3>App para Android</h3><p class="small mut">Instale o Orçamento como um app de verdade, com ícone próprio (sem ser atalho do Chrome).</p><a class="btn pri" href="Orcamento.apk" download>Baixar o app (.apk)</a>
    <p class="small mut" style="margin-top:8px">Depois de baixar, toque no arquivo e permita instalar (“fontes desconhecidas”). Seus dados continuam os mesmos: é só entrar com sua conta.</p></div>`}
  <p class="small mut" style="text-align:center">Orçamento · versão 3</p>`;
  const n = $('#myN'); if (n) n.onchange = async () => {
    const v = n.value.trim(); if (!v) return;
    try { await me.updateProfile({displayName: v}); if (fam) await db.doc('orc/' + fam).update({['names.' + me.uid]: v}); toast('Nome salvo'); } catch (e) { toast('Não consegui salvar o nome (' + e.code + ')'); }
  };
  const r = $('#cfRes'); if (r) r.onchange = () => { const v = parseVal(r.value); if (isNaN(v)) return toast('Valor inválido'); snap(); S.cfg.reserva = v || 0; save('Reserva salva'); };
  const a = $('#cfAc'); if (a) a.onchange = () => { snap(); S.cfg.acumDesde = a.value; save('Salvo'); };
}

/* ---------- diálogos ---------- */
const dlg = $('#dlg'), form = $('#dlgForm');
function openDlg(html, onSubmit) {
  form.innerHTML = html;
  form.onsubmit = e => { e.preventDefault(); if (onSubmit(e.submitter && e.submitter.value) !== false) dlg.close(); };
  $$('[data-close]', form).forEach(b => b.onclick = () => dlg.close());
  dlg.showModal();
}
const head = (t, s) => `<div class="dh"><div><h3>${t}</h3>${s ? `<div class="small mut">${s}</div>` : ''}</div><button type="button" class="x" data-close aria-label="Fechar">✕</button></div>`;

function editCell(id, m) {
  const [sec, it] = findItem(id); if (!it) return;
  const y = yearOf(m);
  const def = it.tipo === 'fixa' ? 'next' : 'one';
  const pm = S.months[S.months.indexOf(m) - 1], cv = it.vals[m] ?? 0;
  const prevTxt = pm && hasCell(it, pm) ? `${mShort(pm)}: ${money(cell(it, pm))}` : '';
  const isL = it.modo === 'lanc';
  const lanc = () => {
    const ls = it.lanc[m] || [], s = sumL(it, m), v = cell(it, m);
    return `${ls.map(l => `<div class="lc"><span class="mut">${l.d ? l.d.slice(8, 10) + '/' + l.d.slice(5, 7) : ''}</span><span>${esc(l.desc || '')}</span><b>${money(l.v)}</b><button type="button" class="btn link" data-dl="${l.id}" aria-label="Apagar lançamento">✕</button></div>`).join('') || '<p class="small mut" style="margin:4px 0">Nenhum lançamento neste mês.</p>'}
      ${ls.length && !isL ? `<p class="small" style="margin:6px 0 0">Gasto ${money(s)} de ${money(v)} · <b class="${s > v ? 'neg' : 'pos'}">${s > v ? 'passou ' + money(s - v) : 'resta ' + money(v - s)}</b></p>` : ''}
      <div class="lcadd"><input type="date" id="lD" value="${todayISO().startsWith(m) ? todayISO() : m + '-01'}" min="${m}-01" max="${m}-31"><input id="lT" placeholder="Descrição (opcional)"><input id="lV" inputmode="decimal" placeholder="Valor"><button type="button" class="btn sm" id="lAdd">Lançar</button></div>`;
  };
  openDlg(`${head(esc(it.name), `${esc(sec.name)} · ${mLong(m)}`)}
    ${isL ? `<p class="small mut">O valor deste mês é a soma dos lançamentos: <b>${money(cell(it, m))}</b></p>` : `
    <div class="field"><label for="eV">Valor do mês ${prevTxt ? `<span class="mut" style="font-weight:400">· ${prevTxt}</span>` : ''}</label><input id="eV" class="bigin" inputmode="decimal" autocomplete="off" value="${it.vals[m] != null ? num(it.vals[m]) : ''}" placeholder="0,00"></div>
    ${sec.kind !== 'in' ? `<div class="addrow"><label for="eA">Gastei mais</label><input id="eA" inputmode="decimal" autocomplete="off" placeholder="ex.: 85,40"><button type="button" class="btn sm" id="eAdd">+ Somar</button></div>
    <p class="small mut" id="eHint" style="margin:-4px 0 10px">Troque o valor ou some um gasto novo. Aceita contas: 20+58+108.</p>` : ''}
    <details class="box scope" ${def === 'next' ? 'open' : ''}><summary>Aplicar em: <b id="scLbl">${def === 'next' ? 'este e os próximos meses' : 'só ' + mLong(m)}</b></summary>
    <div class="radios">
      <label><input type="radio" name="sc" value="one" ${def === 'one' ? 'checked' : ''}> Só em ${mLong(m)}</label>
      <label><input type="radio" name="sc" value="next" ${def === 'next' ? 'checked' : ''}> Em ${mShort(m)} e todos os meses seguintes</label>
      <label><input type="radio" name="sc" value="year"> Em todos os meses de ${y}</label>
    </div></details>`}
    <label class="check"><input type="checkbox" id="eP" ${it.pago[m] ? 'checked' : ''}> ${sec.kind === 'in' ? 'Recebido' : 'Pago'} em ${mLong(m)}</label>
    <details class="box" ${isL || (it.lanc[m] || []).length ? 'open' : ''}><summary>Lançamentos do mês ${isL ? '' : '(ex.: compras do mercado)'}</summary><div id="lBox">${lanc()}</div></details>
    <div class="dfoot"><button type="button" class="btn link" id="eCfg">Configurar linha</button><div class="btns"><button type="button" class="btn" data-close>Cancelar</button><button class="btn pri" value="ok">Salvar</button></div></div>`,
  () => {
    const before = JSON.stringify(S);
    if (!isL) {
      const raw = $('#eV').value, v = parseVal(raw);
      if (Number.isNaN(v)) { toast('Valor inválido: ' + raw); return false; }
      const sc = $('input[name=sc]:checked', form).value;
      const tgt = sc === 'one' ? [m] : sc === 'next' ? S.months.filter(k => k >= m) : monthsOf(y);
      for (const k of tgt) { if (v == null) delete it.vals[k]; else it.vals[k] = v; }
    }
    if ($('#eP').checked) it.pago[m] = true; else delete it.pago[m];
    if (JSON.stringify(S) !== before) { undo.push(before); save('Salvo'); }
  });
  const wire = () => {
    $('#lAdd').onclick = () => {
      const v = parseVal($('#lV').value); if (!v) { toast('Digite o valor'); $('#lV').focus(); return; }
      snap(); (it.lanc[m] ||= []).push({id: uid(), d: $('#lD').value || m + '-01', desc: $('#lT').value.trim(), v});
      it.lanc[m].sort((a, b) => a.d < b.d ? -1 : 1);
      save(); $('#lBox').innerHTML = lanc(); wire(); $('#lV').focus();
    };
    $('#lV').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#lAdd').click(); } };
    $$('[data-dl]', form).forEach(b => b.onclick = () => { snap(); it.lanc[m] = it.lanc[m].filter(l => l.id !== b.dataset.dl); if (!it.lanc[m].length) delete it.lanc[m]; save(); $('#lBox').innerHTML = lanc(); wire(); });
  };
  wire();
  $('#eCfg').onclick = () => { dlg.close(); editItem(id); };
  const e = $('#eV');
  if (e) {
    $$('input[name=sc]', form).forEach(r => r.onchange = () => { $('#scLbl').textContent = r.value === 'one' ? 'só ' + mLong(m) : r.value === 'next' ? 'este e os próximos meses' : 'todos os meses de ' + y; });
    const add = $('#eAdd');
    if (add) {
      const doAdd = () => {
        const a = parseVal($('#eA').value); if (!a || Number.isNaN(a)) { toast('Digite quanto gastou'); $('#eA').focus(); return; }
        const base = parseVal(e.value); const nv = r2((Number.isNaN(base) || base == null ? 0 : base) + a);
        e.value = num(nv); $('#eA').value = '';
        $('#eHint').innerHTML = `Somado ${money(a)} → novo valor <b>${money(nv)}</b>. Toque em Salvar.`;
      };
      add.onclick = doAdd;
      $('#eA').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); doAdd(); } };
    }
    e.focus(); e.select();
  }
}

function editItem(id, secId) {
  let [sec, it] = id ? findItem(id) : [S.sections.find(s => s.id === secId), null];
  const isNew = !it;
  it ||= {id: uid(), name: '', tipo: 'variavel', extra: false, divida: false, modo: 'valor', nota: '', vals: {}, pago: {}, lanc: {}};
  let stats = '';
  if (!isNew) {
    const vs = S.months.map(k => cell(it, k)), nz = vs.filter(v => v);
    const lastK = S.months.filter(k => cell(it, k) > 0).at(-1);
    stats = `<div class="stats"><span class="mut">Total no período</span><b>${money(vs.reduce((a, b) => a + b, 0))}</b><span class="mut">Média dos meses com valor</span><b>${money(nz.length ? nz.reduce((a, b) => a + b, 0) / nz.length : 0)}</b><span class="mut">Último mês com valor</span><b>${lastK ? mLong(lastK) : '—'}</b></div>`;
  }
  openDlg(`${head(isNew ? 'Nova linha' : 'Configurar linha', esc(sec.name))}
    <div class="field"><label for="iN">Descrição</label><input id="iN" value="${esc(it.name)}" required placeholder="Ex.: Internet"></div>
    <div class="field"><label for="iS">Grupo</label><select id="iS">${S.sections.map(s => `<option value="${s.id}" ${s.id === sec.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
    <div class="lbl">Tipo</div><div class="radios">
      <label><input type="radio" name="tp" value="fixa" ${it.tipo === 'fixa' ? 'checked' : ''}> Fixa — mesmo valor todo mês (ao editar, já sugere aplicar nos meses seguintes)</label>
      <label><input type="radio" name="tp" value="variavel" ${it.tipo !== 'fixa' ? 'checked' : ''}> Variável — muda de mês para mês</label></div>
    ${isNew ? `<div class="field"><label for="iV">Valor mensal (opcional)</label><input id="iV" inputmode="decimal" placeholder="0,00"><span class="small mut">Preenche de ${mShort(cur)} em diante.</span></div>` : ''}
    <label class="check"><input type="checkbox" id="iL" ${it.modo === 'lanc' ? 'checked' : ''}> O valor do mês é a soma dos lançamentos</label>
    <label class="check"><input type="checkbox" id="iE" ${it.extra ? 'checked' : ''}> Entrada extra (PLR, 13º…) — fica fora do “saldo sem extras”</label>
    <label class="check"><input type="checkbox" id="iD" ${it.divida ? 'checked' : ''}> Acompanhar como empréstimo/parcelamento no Painel</label>
    <div class="field"><label for="iO">Observação</label><input id="iO" value="${esc(it.nota || '')}"></div>
    ${stats}
    <div class="dfoot">${isNew ? '<span></span>' : `<div class="btns"><button type="button" class="btn sm" id="iUp">↑</button><button type="button" class="btn sm" id="iDn">↓</button><button type="button" class="btn sm dan" id="iDel">Excluir</button></div>`}
      <div class="btns"><button type="button" class="btn" data-close>Cancelar</button><button class="btn pri" value="ok">Salvar</button></div></div>`,
  () => {
    const name = $('#iN').value.trim(); if (!name) { toast('Dê um nome para a linha'); return false; }
    let v = null; if (isNew) { v = parseVal($('#iV').value); if (Number.isNaN(v)) { toast('Valor inválido'); return false; } }
    snap();
    Object.assign(it, {name, tipo: $('input[name=tp]:checked', form).value, modo: $('#iL').checked ? 'lanc' : 'valor', extra: $('#iE').checked, divida: $('#iD').checked, nota: $('#iO').value.trim()});
    if (v != null) for (const k of S.months) if (k >= cur) it.vals[k] = v;
    const to = S.sections.find(s => s.id === $('#iS').value);
    if (!isNew && to !== sec) sec.items.splice(sec.items.indexOf(it), 1);
    if (isNew || to !== sec) to.items.push(it);
    save(isNew ? 'Linha criada' : 'Salvo');
  });
  if (!isNew) {
    const mv = d => { const i = sec.items.indexOf(it), j = i + d; if (j < 0 || j >= sec.items.length) return; snap(); [sec.items[i], sec.items[j]] = [sec.items[j], sec.items[i]]; save('Movido'); };
    $('#iUp').onclick = () => mv(-1); $('#iDn').onclick = () => mv(1);
    $('#iDel').onclick = () => { if (!confirm(`Excluir “${it.name}” de todos os meses?`)) return; snap(); sec.items.splice(sec.items.indexOf(it), 1); dlg.close(); save('Linha excluída'); };
  }
}

function editSec(id) {
  const sec = id ? S.sections.find(s => s.id === id) : null;
  openDlg(`${head(sec ? 'Grupo' : 'Novo grupo')}
    <div class="field"><label for="gN">Nome</label><input id="gN" value="${esc(sec ? sec.name : '')}" required placeholder="Ex.: EDUCAÇÃO (-)"></div>
    <div class="radios"><label><input type="radio" name="gk" value="out" ${!sec || sec.kind !== 'in' ? 'checked' : ''}> Despesas (−)</label><label><input type="radio" name="gk" value="in" ${sec && sec.kind === 'in' ? 'checked' : ''}> Receitas (+)</label></div>
    <div class="dfoot">${sec ? '<div class="btns"><button type="button" class="btn sm" id="gUp">↑</button><button type="button" class="btn sm" id="gDn">↓</button><button type="button" class="btn sm dan" id="gDel">Excluir</button></div>' : '<span></span>'}<div class="btns"><button type="button" class="btn" data-close>Cancelar</button><button class="btn pri" value="ok">Salvar</button></div></div>`,
  () => {
    const name = $('#gN').value.trim(); if (!name) return false;
    snap();
    if (sec) Object.assign(sec, {name, kind: $('input[name=gk]:checked', form).value});
    else S.sections.push({id: uid(), name, kind: $('input[name=gk]:checked', form).value, items: []});
    save('Salvo');
  });
  if (sec) {
    const mv = d => { const i = S.sections.indexOf(sec), j = i + d; if (j < 0 || j >= S.sections.length) return; snap(); [S.sections[i], S.sections[j]] = [S.sections[j], S.sections[i]]; save('Movido'); };
    $('#gUp').onclick = () => mv(-1); $('#gDn').onclick = () => mv(1);
    $('#gDel').onclick = () => { if (!confirm(`Excluir o grupo “${sec.name}” e suas ${sec.items.length} linhas?`)) return; snap(); S.sections.splice(S.sections.indexOf(sec), 1); dlg.close(); save('Grupo excluído'); };
  }
}

/* ---------- meses ---------- */
function addMonths(n) {
  snap();
  for (let i = 0; i < n; i++) {
    const last = S.months.at(-1), k = addM(last, 1);
    S.months.push(k);
    for (const s of S.sections) for (const it of s.items) if (it.tipo === 'fixa' && it.vals[last] != null) it.vals[k] = it.vals[last];
  }
  save(`${n === 1 ? 'Mês adicionado' : n + ' meses adicionados'}`);
}

/* ---------- ações (delegação de cliques) ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, row = b.closest('[data-id]'), id = row && row.dataset.id;
  if (a === 'pago') { const [, it] = findItem(id); snap(); if (it.pago[cur]) delete it.pago[cur]; else it.pago[cur] = true; save(); }
  else if (a === 'edit') editCell(id, cur);
  else if (a === 'cell') editCell(id, b.dataset.m);
  else if (a === 'additem') editItem(null, b.dataset.sec);
  else if (a === 'addsec') editSec();
  else if (a === 'editsec') editSec(b.dataset.sec);
  else if (a === 'pyear') { pYear = +b.dataset.y; render(); }
  else if (a === 'tema') { S.cfg.tema = b.dataset.t; save(); }
  else if (a === 'import') { if (S.months.length && !confirm('Importar substitui todos os dados atuais do app pelos da planilha. Continuar?')) return; $('#fileXlsx').click(); }
  else if (a === 'export') exportXlsx();
  else if (a === 'bkp') download(new Blob([JSON.stringify(S, null, 1)], {type: 'application/json'}), `orcamento-backup-${todayISO()}.json`);
  else if (a === 'restore') { if (S.months.length && !confirm('Restaurar substitui todos os dados atuais. Continuar?')) return; $('#fileJson').click(); }
  else if (a === 'novo') startBlank();
  else if (a === 'seed') askSeed();
  else if (a === 'fold') { const k = b.dataset.sec; closedSecs.has(k) ? closedSecs.delete(k) : closedSecs.add(k); localStorage.setItem('orcamento.fechados', JSON.stringify([...closedSecs])); render(); }
  else if (a === 'togsec') { openSecs.has(b.dataset.sec) ? openSecs.delete(b.dataset.sec) : openSecs.add(b.dataset.sec); render(); }
  else if (a === 'openm') { cur = b.dataset.m; location.hash = '#mes'; }
  else if (a === 'invite') shareInvite();
  else if (a === 'logout') { if (confirm('Sair da conta neste aparelho?')) auth.signOut(); }
  else if (a === 'leave') leaveFam();
  else if (a === 'addyear') addMonths(12);
  else if (a === 'addm') addMonths(1);
  else if (a === 'delfirst') { if (S.months.length < 2 || !confirm(`Remover ${mLong(S.months[0])} e os valores desse mês?`)) return; snap(); const k = S.months.shift(); for (const s of S.sections) for (const it of s.items) { delete it.vals[k]; delete it.pago[k]; delete it.lanc[k]; } if (S.cfg.acumDesde === k) S.cfg.acumDesde = null; save('Mês removido'); }
  else if (a === 'wipe') { if (!confirm('Apagar todos os dados deste aparelho? (Baixe um backup antes, se quiser.)')) return; snap(); S = blank(); save('Dados apagados'); }
});

function startBlank() {
  snap();
  const t = today();
  S = blank();
  S.months = Array.from({length: 15}, (_, i) => addM(t, i));
  S.sections = ['RECEITAS (+)', 'COMPROMISSOS E ROTINA (-)', 'DESPESAS VARIÁVEIS / FAMÍLIA (-)', 'CARTÕES DE CRÉDITO (-)', 'MORADIA (-)']
    .map((n, i) => ({id: uid(), name: n, kind: i ? 'out' : 'in', items: []}));
  cur = t;
  stateReady('Orçamento criado');
}

/* ---------- arquivos ---------- */
function download(blob, name) {
  if (window.AndroidApp && AndroidApp.save) {
    const r = new FileReader();
    r.onload = () => AndroidApp.save(name, blob.type || 'application/octet-stream', String(r.result).split(',')[1]);
    r.readAsDataURL(blob); return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
let xlsxP = null;
const needXlsx = () => xlsxP ||= new Promise((ok, no) => { if (window.XLSX) return ok(); const s = document.createElement('script'); s.src = 'vendor/xlsx.mini.min.js'; s.onload = ok; s.onerror = () => { xlsxP = null; no(new Error('Não consegui carregar o leitor de planilhas.')); }; document.head.append(s); });

$('#fileJson').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const s = JSON.parse(await f.text()); if (!s || s.v !== 1 || !Array.isArray(s.sections)) throw 0; snap(); S = fix(s); stateReady('Backup restaurado'); }
  catch { toast('Esse arquivo não é um backup do Orçamento.'); }
};
$('#fileXlsx').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    toast('Lendo planilha…');
    await needXlsx();
    const wb = XLSX.read(await f.arrayBuffer(), {type: 'array'});
    const r = importWb(wb);
    snap(); S = r; cur = today(); stateReady();
    const n = S.sections.reduce((a, s) => a + s.items.length, 0);
    toast(`Importado: ${S.sections.length} grupos, ${n} linhas, ${S.months.length} meses`, true);
    location.hash = '#mes';
  } catch (err) { console.error(err); toast(err.message || 'Não consegui ler essa planilha.'); }
};

/* Lê a planilha no formato "Orçamento mensal": linha de cabeçalho com os meses,
   grupos (linha só com o nome na coluna A), linhas (descrição na coluna B),
   linhas de TOTAL ignoradas (o app recalcula), para em "RESULTADO". */
function importWb(wb) {
  const serial = v => typeof v === 'number' && v > 36000 && v < 73000;
  const toKey = v => { const d = XLSX.SSF.parse_date_code(v); return d && d.d === 1 ? mk(d.y, d.m) : null; };
  let ws = null, rows = null, hr = -1;
  const names = [...wb.SheetNames].sort((a, b) => (/or[çc]amento/i.test(b) ? 1 : 0) - (/or[çc]amento/i.test(a) ? 1 : 0));
  for (const n of names) {
    const rs = XLSX.utils.sheet_to_json(wb.Sheets[n], {header: 1, raw: true, defval: null, blankrows: true});
    const i = rs.findIndex(r => r && r.filter(v => serial(v) && toKey(v)).length >= 3);
    if (i >= 0) { ws = n; rows = rs; hr = i; break; }
  }
  if (!ws) throw new Error('Não achei a linha com os meses (ex.: out/26, nov/26…) na planilha.');
  const head = rows[hr], cols = [];
  head.forEach((v, c) => { if (serial(v) && toKey(v)) cols.push({c, k: toKey(v)}); });
  let noteC = -1;
  for (let r = 0; r <= hr; r++) (rows[r] || []).forEach((v, c) => { if (typeof v === 'string' && /observa/i.test(v)) noteC = c; });
  const firstC = cols[0].c;
  const N = blank();
  N.months = [...new Set(cols.map(x => x.k))].sort();
  let sec = null, resRow = {};
  const str = v => typeof v === 'string' ? v.trim() : (v == null ? '' : String(v));
  for (let r = hr + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const lab = row.slice(0, firstC).map(str).filter(Boolean);
    const a = str(row[0]), b = str(row[1]);
    const hasVals = cols.some(x => typeof row[x.c] === 'number');
    if (/^RESULTADO/i.test(a) || /^RESULTADO/i.test(b)) { // guarda o bloco de resultado para descobrir de onde soma o acumulado
      for (let q = r + 1; q < rows.length; q++) { const t = str((rows[q] || [])[1]) || str((rows[q] || [])[0]); if (/saldo do m/i.test(t)) resRow.sd = rows[q]; if (/acumulado/i.test(t)) resRow.ac = rows[q]; }
      break;
    }
    if (!lab.length) continue;
    const desc = firstC >= 2 ? b : a;
    if (/^TOTAL/i.test(desc) || /^TOTAL/i.test(lab.at(-1))) continue;
    if (!desc || (lab.length === 1 && a && !b && !hasVals)) { // cabeçalho de grupo
      const name = a || lab[0];
      sec = {id: uid(), name, kind: /RECEITA|ENTRADA|GANHO|RENDA|\(\+\)/i.test(name) ? 'in' : 'out', items: []};
      N.sections.push(sec); continue;
    }
    if (!sec) { sec = {id: uid(), name: 'GERAL', kind: 'out', items: []}; N.sections.push(sec); }
    const it = {id: uid(), name: desc, tipo: 'variavel', extra: false, divida: false, modo: 'valor', nota: noteC >= 0 ? str(row[noteC]) : '', vals: {}, pago: {}, lanc: {}};
    for (const x of cols) { const v = row[x.c]; if (typeof v === 'number') it.vals[x.k] = r2(v); }
    // fixa quando a maior parte dos meses tem o mesmo valor
    const vs = Object.values(it.vals).filter(v => v), cnt = {};
    vs.forEach(v => cnt[v] = (cnt[v] || 0) + 1);
    const top = Math.max(0, ...Object.values(cnt));
    if (vs.length >= 4 && top / vs.length >= 0.8 && !VARIA.test(desc) && !/CART/i.test(sec.name)) it.tipo = 'fixa';
    if (sec.kind === 'in' && /extra|plr|13|d[ée]cimo|b[ôo]nus/i.test(desc)) it.extra = true;
    if (/empr[ée]stimo|financiamento|parcelamento/i.test(desc)) it.divida = true;
    sec.items.push(it);
  }
  // de onde começa o saldo acumulado: primeiro mês em que acumulado == saldo do mês
  if (resRow.sd && resRow.ac) for (const x of cols) { const s = resRow.sd[x.c], ac = resRow.ac[x.c]; if (typeof s === 'number' && typeof ac === 'number' && Math.abs(s - ac) < 0.01) { N.cfg.acumDesde = x.k; break; } }
  // aba de premissas: reserva atual
  for (const n of wb.SheetNames) {
    const rs = XLSX.utils.sheet_to_json(wb.Sheets[n], {header: 1, raw: true, defval: null});
    for (const r of rs) if (r && typeof r[0] === 'string' && /^reserva/i.test(r[0].trim()) && typeof r[1] === 'number') N.cfg.reserva = r2(r[1]);
  }
  // aba Mercado (ou outra com o nome de uma linha): data + valor viram lançamentos dessa linha
  for (const n of wb.SheetNames) {
    if (n === ws) continue;
    const target = N.sections.flatMap(s => s.items).find(i => i.name.trim().toLowerCase() === n.trim().toLowerCase());
    if (!target) continue;
    const rs = XLSX.utils.sheet_to_json(wb.Sheets[n], {header: 1, raw: true, defval: null});
    let prev = null;
    for (const r of rs) (r || []).forEach((v, c) => { if (typeof v === 'string' && /previs/i.test(v) && typeof r[c + 1] === 'number') prev = r2(r[c + 1]); });
    for (const r of rs) {
      if (!r || !serial(r[0]) || typeof r[1] !== 'number') continue;
      const d = XLSX.SSF.parse_date_code(r[0]), k = mk(d.y, d.m);
      if (!N.months.includes(k)) continue;
      const iso = k + '-' + String(d.d).padStart(2, '0');
      (target.lanc[k] ||= []).push({id: uid(), d: iso, desc: typeof r[2] === 'string' ? r[2] : '', v: r2(r[1])});
    }
    // a previsão da aba vale para o mês dos gastos, se a planilha principal estiver em branco nesse mês
    if (prev != null) for (const k of Object.keys(target.lanc)) if (target.vals[k] == null) target.vals[k] = prev;
  }
  N.sections = N.sections.filter(s => s.items.length || !/^GERAL$/.test(s.name));
  return N;
}

/* Exporta no mesmo formato da planilha, com fórmulas de SOMA. */
async function exportXlsx() {
  try { await needXlsx(); } catch (e) { return toast(e.message); }
  const E = XLSX.utils.encode_cell, col = c => XLSX.utils.encode_col(c);
  const ms = S.months, ys = years(), C0 = 2, ws = {};
  const yc = {}; ys.forEach((y, i) => yc[y] = C0 + ms.length + i);
  const noteC = C0 + ms.length + ys.length + 1;
  const put = (r, c, v) => { ws[E({r, c})] = v; };
  const serialOf = k => { const [y, m] = ym(k); return (Date.UTC(y, m - 1, 1) - Date.UTC(1899, 11, 30)) / 864e5; };
  const yearSum = (r, y) => { const idx = ms.map((k, i) => yearOf(k) === y ? i : -1).filter(i => i >= 0); return {t: 'n', f: `SUM(${col(C0 + idx[0])}${r + 1}:${col(C0 + idx.at(-1))}${r + 1})`}; };
  put(0, 0, {t: 's', v: 'ORÇAMENTO FAMILIAR | ' + ys.join('—')});
  put(1, 0, {t: 's', v: 'Valores em R$ • exportado do app Orçamento em ' + new Date().toLocaleDateString('pt-BR')});
  put(2, 0, {t: 's', v: 'GRUPO'}); put(2, 1, {t: 's', v: 'DESCRIÇÃO'});
  ms.forEach((k, i) => put(2, C0 + i, {t: 'n', v: serialOf(k), z: 'mmm/yy'}));
  ys.forEach(y => put(2, yc[y], {t: 's', v: 'TOTAL ' + y}));
  put(2, noteC, {t: 's', v: 'Observações'});
  let r = 3; const totRows = {in: [], out: []};
  const fmt = '#,##0.00';
  for (const s of S.sections) {
    put(r++, 0, {t: 's', v: s.name});
    const r0 = r, gname = s.name.replace(/\s*\([+-]\)\s*$/, '');
    for (const it of s.items) {
      put(r, 0, {t: 's', v: gname}); put(r, 1, {t: 's', v: it.name});
      ms.forEach((k, i) => { if (hasCell(it, k)) put(r, C0 + i, {t: 'n', v: cell(it, k), z: fmt}); });
      ys.forEach(y => put(r, yc[y], {...yearSum(r, y), z: fmt}));
      if (it.nota) put(r, noteC, {t: 's', v: it.nota});
      r++;
    }
    put(r, 1, {t: 's', v: 'TOTAL ' + gname});
    ms.forEach((k, i) => put(r, C0 + i, s.items.length ? {t: 'n', f: `SUM(${col(C0 + i)}${r0 + 1}:${col(C0 + i)}${r})`, z: fmt} : {t: 'n', v: 0, z: fmt}));
    ys.forEach(y => put(r, yc[y], {...yearSum(r, y), z: fmt}));
    totRows[s.kind === 'in' ? 'in' : 'out'].push(r + 1);
    r += 2;
  }
  put(r++, 0, {t: 's', v: 'RESULTADO DO MÊS'});
  const rr = r;
  const sumOf = (rows, c) => rows.length ? {t: 'n', f: 'SUM(' + rows.map(x => col(c) + x).join(',') + ')', z: fmt} : {t: 'n', v: 0, z: fmt};
  put(rr, 1, {t: 's', v: 'RECEITAS'}); put(rr + 1, 1, {t: 's', v: 'GASTOS'}); put(rr + 2, 1, {t: 's', v: 'SALDO DO MÊS'}); put(rr + 3, 1, {t: 's', v: 'SALDO ACUMULADO'});
  const from = S.cfg.acumDesde || ms[0];
  ms.forEach((k, i) => {
    const c = C0 + i, L = col(c);
    put(rr, c, sumOf(totRows.in, c)); put(rr + 1, c, sumOf(totRows.out, c));
    put(rr + 2, c, {t: 'n', f: `${L}${rr + 1}-${L}${rr + 2}`, z: fmt});
    if (k === from) put(rr + 3, c, {t: 'n', f: `${+S.cfg.reserva || 0}+${L}${rr + 3}`, z: fmt});
    else if (k > from) put(rr + 3, c, {t: 'n', f: `${col(c - 1)}${rr + 4}+${L}${rr + 3}`, z: fmt});
  });
  ys.forEach(y => { for (let q = 0; q < 3; q++) put(rr + q, yc[y], {...yearSum(rr + q, y), z: fmt}); });
  ws['!ref'] = XLSX.utils.encode_range({s: {r: 0, c: 0}, e: {r: rr + 3, c: noteC}});
  ws['!cols'] = [{wch: 12}, {wch: 26}, ...ms.map(() => ({wch: 11})), ...ys.map(() => ({wch: 13})), {wch: 2}, {wch: 24}];
  ws['!freeze'] = {xSplit: 2, ySplit: 3};
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Orçamento mensal');
  const pr = [['PREMISSAS'], [], ['Parâmetro', 'Valor'], ['Reserva atual', +S.cfg.reserva || 0], ['Saldo acumulado a partir de', mLong(from)]];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pr), 'Premissas');
  const lr = [['Linha', 'Mês', 'Data', 'Descrição', 'Valor']];
  for (const s of S.sections) for (const it of s.items) for (const k of Object.keys(it.lanc).sort()) for (const l of it.lanc[k]) lr.push([it.name, mShort(k), l.d.split('-').reverse().join('/'), l.desc || '', l.v]);
  if (lr.length > 1) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lr), 'Lançamentos');
  const out = XLSX.write(wb, {bookType: 'xlsx', type: 'array'});
  download(new Blob([out], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), `Orcamento-Familiar-${todayISO()}.xlsx`);
  toast('Planilha exportada');
}

/* ---------- servidor (Firebase): conta, família e sincronização ----------
   Um documento orc/{código} guarda o orçamento inteiro e a lista de membros.
   O código é longo e aleatório; quem tem o link do convite entra na família. */
const FBC = {apiKey: 'AIzaSyCAsITwLCO94tLSKkOUfEj748XTde0V8mQ', authDomain: 'app-menos-10.firebaseapp.com', projectId: 'app-menos-10', storageBucket: 'app-menos-10.firebasestorage.app', messagingSenderId: '806110677144', appId: '1:806110677144:web:0bb15b5442d1b6ff03a8ed'};
const FAMKEY = 'orcamento.fam', INVKEY = 'orcamento.convite';
let FB = !!(window.firebase && firebase.initializeApp), auth = null, db = null, me = null;
let fam = null, famDoc = null, unsubFam = null, lastS = '', pushT = 0, gateMsg = '', busy = false;
var phase = FB ? 'boot' : 'ready';
{
  const q = new URLSearchParams(location.search).get('f');
  if (q && /^[a-z0-9]{8,32}$/.test(q)) localStorage.setItem(INVKEY, q);
  if (q) history.replaceState(null, '', location.pathname + location.hash);
}
const FV = () => firebase.firestore.FieldValue;
const famNames = () => famDoc && famDoc.names ? Object.values(famDoc.names).filter(Boolean).join(' e ') : '';
const myName = () => (me && (me.displayName || (me.email || '').split('@')[0])) || '';

if (FB) {
  try {
    firebase.initializeApp(FBC);
    auth = firebase.auth(); auth.languageCode = 'pt-BR'; db = firebase.firestore();
    if (window.ORC_EMU) { auth.useEmulator(ORC_EMU.auth); db.useEmulator('127.0.0.1', ORC_EMU.fs); }
    else db.enablePersistence({synchronizeTabs: true}).catch(() => {});
    auth.onAuthStateChanged(onAuth);
  } catch (e) { console.error(e); FB = false; phase = 'ready'; }
}

function stopFam() { if (unsubFam) unsubFam(); unsubFam = null; famDoc = null; lastS = ''; }
async function onAuth(u) {
  me = u; stopFam(); gateMsg = '';
  if (!u) { fam = null; phase = 'login'; render(); return; }
  phase = 'loading'; render();
  const inv = localStorage.getItem(INVKEY);
  let saved = localStorage.getItem(FAMKEY + '.' + u.uid);
  if (!saved) { try { const d = await db.doc('orcu/' + u.uid).get(); saved = d.exists ? d.data().fam : null; } catch (e) { console.error(e); } }
  if (inv && inv !== saved) {
    if (!saved || confirm('Você abriu um convite para outro orçamento de família. Entrar nele?')) { await joinFam(inv); return; }
    localStorage.removeItem(INVKEY);
  }
  if (saved) watchFam(saved); else { phase = 'setup'; render(); }
}
function watchFam(code) {
  stopFam(); fam = code; phase = 'loading'; render();
  localStorage.setItem(FAMKEY + '.' + me.uid, code);
  unsubFam = db.doc('orc/' + code).onSnapshot(snap => {
    if (!snap.exists) { if (snap.metadata.fromCache) return; return lostFam('O orçamento da família não foi encontrado.'); }
    famDoc = snap.data();
    if (!famDoc.members || !famDoc.members.includes(me.uid)) return lostFam('Você não faz mais parte deste orçamento.');
    if (famDoc.s && famDoc.s !== lastS && !snap.metadata.hasPendingWrites) {
      try { S = fix(JSON.parse(famDoc.s)); lastS = famDoc.s; localStorage.setItem(KEY, famDoc.s); } catch (e) { console.error(e); }
    }
    if (phase !== 'ready') { phase = 'ready'; if (!S.months.includes(cur)) cur = today(); }
    if (!dlg.open) render(); else $('#sub').textContent = famNames();
  }, err => {
    console.error(err);
    if (err.code === 'permission-denied') lostFam('Sem acesso a este orçamento. Se as regras do servidor ainda não foram publicadas, publique-as no Firebase.');
    else { gateMsg = 'Não consegui falar com o servidor (' + err.code + ').'; phase = 'setup'; render(); }
  });
}
function lostFam(msg) {
  stopFam(); fam = null; if (me) { localStorage.removeItem(FAMKEY + '.' + me.uid); db.doc('orcu/' + me.uid).set({fam: null}, {merge: true}).catch(() => {}); }
  gateMsg = msg; phase = 'setup'; render();
}
function newCode() { const a = 'abcdefghjkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(14)); return [...r].map(x => a[x % a.length]).join(''); }
async function createFam(label) {
  const code = newCode(), s = JSON.stringify(S);
  busy = true; render();
  try {
    await db.doc('orc/' + code).set({members: [me.uid], names: {[me.uid]: myName()}, s, t: FV().serverTimestamp(), by: myName()});
    await db.doc('orcu/' + me.uid).set({fam: code}, {merge: true});
    localStorage.setItem(KEY, s); lastS = s;
    busy = false; watchFam(code); toast(label || 'Orçamento criado');
  } catch (e) { console.error(e); busy = false; gateMsg = 'Não consegui criar no servidor (' + (e.code || e.message) + '). Confira se as regras do Firebase foram publicadas.'; render(); }
}
async function joinFam(code) {
  phase = 'loading'; render();
  try {
    await db.doc('orc/' + code).update({members: FV().arrayUnion(me.uid), ['names.' + me.uid]: myName()});
    await db.doc('orcu/' + me.uid).set({fam: code}, {merge: true});
    localStorage.removeItem(INVKEY);
    watchFam(code); toast('Você entrou no orçamento da família');
  } catch (e) {
    console.error(e); localStorage.removeItem(INVKEY);
    gateMsg = e.code === 'permission-denied' || e.code === 'not-found' ? 'Esse convite não vale mais (ou o orçamento já tem 4 pessoas). Peça um link novo.' : 'Não consegui entrar (' + e.code + '). Tente de novo com internet.';
    phase = 'setup'; render();
  }
}
async function leaveFam() {
  if (!confirm('Sair do orçamento da família? Você deixa de ver e editar os dados (os outros continuam com eles).')) return;
  const code = fam; stopFam();
  try { await db.doc('orc/' + code).update({members: FV().arrayRemove(me.uid)}); } catch (e) { console.error(e); }
  lostFam('Você saiu do orçamento da família.');
}
function cloudPush() {
  if (!me || !fam || phase !== 'ready') return;
  clearTimeout(pushT); pushT = setTimeout(pushNow, 400);
}
function pushNow() {
  clearTimeout(pushT); pushT = 0;
  if (!me || !fam) return;
  const s = JSON.stringify(S); if (s === lastS) return;
  lastS = s;
  db.doc('orc/' + fam).update({s, t: FV().serverTimestamp(), by: myName()})
    .catch(e => { console.error(e); lastS = ''; toast('Não salvou no servidor (' + e.code + '). Ficou guardado neste aparelho.'); });
}
addEventListener('pagehide', () => { if (pushT) pushNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && pushT) pushNow(); });
/* depois de criar/importar/carregar um orçamento novo */
function stateReady(label) {
  if (FB && me && phase === 'setup') { localStorage.setItem(KEY, JSON.stringify(S)); createFam(label); }
  else save(label);
}
function inviteLink() { return location.origin + location.pathname + '?f=' + fam; }
async function shareInvite() {
  const link = inviteLink(), text = 'Esse é o nosso orçamento da família. Abra o link, crie sua senha e pronto:';
  if (window.AndroidApp && AndroidApp.share) { AndroidApp.share(text + ' ' + link); return; }
  if (navigator.share) { try { await navigator.share({title: 'Orçamento da família', text, url: link}); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text + ' ' + link); toast('Link copiado. Cole no WhatsApp.'); } catch { prompt('Copie o link:', link); }
}
function famCard() {
  if (!FB) return '';
  if (!me) return '';
  const names = famDoc && famDoc.names ? famDoc.members.map(u => esc(famDoc.names[u] || 'alguém') + (u === me.uid ? ' (você)' : '')).join(', ') : '';
  return `<div class="card"><h3>Família</h3>
    <p class="small" style="margin:6px 0">${names ? 'No orçamento: <b>' + names + '</b>' : ''}</p>
    ${famDoc && famDoc.by ? `<p class="small mut">Última alteração por ${esc(famDoc.by)}${famDoc.t && famDoc.t.toDate ? ' em ' + famDoc.t.toDate().toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}) : ''}.</p>` : ''}
    <div class="btns"><button class="btn pri" data-act="invite">Convidar (enviar link)</button></div>
    <p class="small mut" style="margin-top:8px">Mande o link para quem vai usar junto. A pessoa abre, cria a conta dela e já vê tudo. Qualquer mudança aparece na hora nos dois celulares.</p>
    <div class="field" style="margin-top:10px"><label for="myN">Seu nome</label><input id="myN" value="${esc(myName())}" autocomplete="given-name"></div>
    <p class="small mut">Conta: ${esc(me.email)}</p>
    <div class="btns"><button class="btn sm" data-act="logout">Sair da conta</button><button class="btn sm dan" data-act="leave">Sair do orçamento</button></div></div>`;
}

/* telas antes do app: entrar, criar o orçamento, carregando */
function rGate() {
  const el = $('#v-gate');
  const inv = localStorage.getItem(INVKEY);
  if (phase === 'boot' || phase === 'loading' || busy) { el.innerHTML = `<div class="card empty-st"><p class="mut">${busy ? 'Guardando no servidor…' : 'Carregando…'}</p></div>`; return; }
  if (phase === 'login') {
    el.innerHTML = `<div class="card login">
      <h2 style="margin-top:0">${inv ? 'Você foi convidada(o) 💙' : 'Entrar'}</h2>
      <p class="mut small">${inv ? 'Crie sua conta (ou entre, se já tiver uma, inclusive a do Menos 10) para ver e editar o orçamento da família.' : 'Use a mesma conta do Menos 10, se já tiver. Seu orçamento fica guardado no servidor e aparece em qualquer celular.'}</p>
      <div class="field" id="fName" hidden><label for="lgN">Seu nome</label><input id="lgN" autocomplete="given-name" placeholder="Ex.: Júlia"></div>
      <div class="field"><label for="lgE">E-mail</label><input id="lgE" type="email" autocomplete="email" inputmode="email"></div>
      <div class="field"><label for="lgP">Senha</label><input id="lgP" type="password" autocomplete="current-password" placeholder="mínimo 6 caracteres"></div>
      <p class="small neg" id="lgMsg">${esc(gateMsg)}</p>
      <div class="btns"><button class="btn pri" id="lgIn">Entrar</button><button class="btn" id="lgNew">Criar conta</button></div>
      <p style="margin-top:12px"><button class="btn link sm" id="lgFg">Esqueci a senha</button></p></div>`;
    const msg = t => { $('#lgMsg').textContent = t; };
    const vals = () => [$('#lgE').value.trim(), $('#lgP').value];
    const run = async (fn, txt) => { const [e, p] = vals(); if (!e || !p) return msg('Preencha e-mail e senha.'); msg(txt); try { await fn(e, p); } catch (err) { msg(authErr(err)); } };
    $('#lgIn').onclick = () => run((e, p) => auth.signInWithEmailAndPassword(e, p), 'Entrando…');
    $('#lgNew').onclick = () => {
      const f = $('#fName'); if (f.hidden) { f.hidden = false; $('#lgN').focus(); $('#lgNew').classList.add('pri'); $('#lgIn').classList.remove('pri'); msg(''); return; }
      const n = $('#lgN').value.trim(); if (!n) return msg('Digite seu nome.');
      run(async (e, p) => { const c = await auth.createUserWithEmailAndPassword(e, p); await c.user.updateProfile({displayName: n}); me = auth.currentUser; }, 'Criando conta…');
    };
    $('#lgFg').onclick = async () => { const e = $('#lgE').value.trim(); if (!e) return msg('Digite seu e-mail acima.'); try { await auth.sendPasswordResetEmail(e); msg('Enviamos um e-mail para trocar a senha.'); } catch (err) { msg(authErr(err)); } };
    if (inv) { $('#fName').hidden = false; $('#lgNew').classList.add('pri'); $('#lgIn').classList.remove('pri'); }
    return;
  }
  // setup: logado, sem orçamento
  el.innerHTML = `${gateMsg ? `<div class="card"><p class="neg small" style="margin:0">${esc(gateMsg)}</p></div>` : ''}
    <div class="card empty-st">
    <h2 style="margin-top:0">Olá, ${esc(myName())}!</h2>
    <p class="mut">Vamos criar o orçamento da família. Depois é só mandar o link de convite para quem vai usar junto.</p>
    <div class="btns" style="flex-direction:column;align-items:stretch;max-width:340px;margin:14px auto 0">
      ${hasSeed() ? '<button class="btn pri" data-act="seed">Carregar a planilha oficial (2026–2027)</button>' : ''}
      <button class="btn ${hasSeed() ? '' : 'pri'}" data-act="import">Importar uma planilha (.xlsx)</button>
      <button class="btn" data-act="novo">Começar do zero</button>
    </div>
    <p class="small mut" style="margin-top:16px">Recebeu um convite? Abra o link que mandaram para você.</p>
    <p><button class="btn link sm" data-act="logout">Sair da conta (${esc(me.email)})</button></p></div>`;
}
function authErr(e) {
  return ({'auth/invalid-email': 'Esse e-mail não parece válido.', 'auth/user-not-found': 'Não existe conta com esse e-mail. Toque em "Criar conta".', 'auth/wrong-password': 'Senha errada.', 'auth/invalid-credential': 'E-mail ou senha errados.', 'auth/invalid-login-credentials': 'E-mail ou senha errados.', 'auth/email-already-in-use': 'Já existe uma conta com esse e-mail. Toque em "Entrar".', 'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.', 'auth/network-request-failed': 'Sem internet. Conecte e tente de novo.', 'auth/too-many-requests': 'Muitas tentativas. Espere alguns minutos.', 'auth/missing-password': 'Digite a senha.'})[e && e.code] || 'Não deu certo (' + ((e && (e.code || e.message)) || e) + ').';
}

/* ---------- planilha oficial embutida (criptografada) ----------
   O repositório é público: os valores vão cifrados (AES-GCM) e só abrem com a senha. */
const hasSeed = () => !!window.ORC_SEED;
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function openSeed(pass) {
  const z = window.ORC_SEED;
  const key = await crypto.subtle.deriveKey({name: 'PBKDF2', salt: b64(z.salt), iterations: z.it, hash: 'SHA-256'},
    await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.trim()), 'PBKDF2', false, ['deriveKey']), {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  const out = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64(z.iv)}, key, b64(z.ct));
  return JSON.parse(new TextDecoder().decode(out));
}
function askSeed() {
  if (S.months.length && phase === 'ready' && !confirm('Carregar a planilha oficial substitui os dados atuais. Continuar?')) return;
  openDlg(`${head('Planilha oficial', 'Orçamento Familiar 2026 e 2027')}
    <div class="field"><label for="sdP">Senha da planilha</label><input id="sdP" autocomplete="off" autocapitalize="none" placeholder="a senha que o Claude te passou"></div>
    <p class="small mut">Só precisa disso uma vez: depois os dados ficam no servidor, protegidos pela sua conta.</p>
    <div class="dfoot"><span></span><div class="btns"><button type="button" class="btn" data-close>Cancelar</button><button class="btn pri" value="ok">Carregar</button></div></div>`,
  () => {
    openSeed($('#sdP').value).then(d => { dlg.close(); snap(); S = fix(d); cur = today(); stateReady('Planilha carregada'); location.hash = '#mes'; })
      .catch(() => toast('Senha errada. Confira e tente de novo.'));
    return false;
  });
}

/* arrastar o dedo para o lado troca o mês */
{
  let x0 = null, y0 = 0;
  const box = $('#v-mes');
  box.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, {passive: true});
  box.addEventListener('touchend', e => {
    if (x0 == null || view !== 'mes') return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) { setCur(dx < 0 ? 1 : -1); toast(mLong(cur)); }
  }, {passive: true});
}

/* ---------- aviso ---------- */
let tt = 0;
function toast(msg, canUndo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${canUndo && undo.length ? '<button type="button" id="tUndo">Desfazer</button>' : ''}`;
  t.classList.add('on');
  const u = $('#tUndo'); if (u) u.onclick = () => { t.classList.remove('on'); doUndo(); };
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), canUndo ? 5000 : 3000);
}

/* ---------- início ---------- */
addEventListener('storage', e => { if (e.key === KEY) { S = load(); render(); } });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
go((location.hash || '#mes').slice(1).replace(/[^a-z]/g, '') || 'mes');
