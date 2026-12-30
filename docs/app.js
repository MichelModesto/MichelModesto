'use strict';

/* ---------- utilitários ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = v => fmtBRL.format(Number(v) || 0);
const pct = (v, d = 1) => (Number(v || 0) * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
const num = (v, d = 2) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });
const fmtDate = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';
const fmtDia = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sign = v => v < -0.005 ? 'neg' : v > 0.005 ? 'pos' : '';
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const compact = v => Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : v.toLocaleString('pt-BR');
const tile = (label, value, sub = '', cls = '') =>
  `<div class="tile"><div class="tile-label">${label}</div><div class="tile-value ${cls}">${value}</div>${sub ? `<div class="tile-sub">${sub}</div>` : ''}</div>`;

const state = { layout: (() => { try { return localStorage.getItem('fin_layout') === '2' ? 2 : 1; } catch (e) { return 1; } })(), dados: null, mes: 0, tab: 'resumo', sub: 'cartao', vsub: 'resumo', vcid: null, cat: 'Todas', maps: [] };
const charts = [];

/* ---------- criptografia (WebCrypto) ---------- */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function decrypt(pkg, pwd) {
  const enc = new TextEncoder();
  const km = await crypto.subtle.importKey('raw', enc.encode(pwd), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(pkg.salt), iterations: pkg.iter, hash: 'SHA-256' },
    km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(pkg.iv) }, key, b64(pkg.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

/* ---------- tela de senha ---------- */
async function tryUnlock(pwd, remember) {
  const st = $('#lock-status'), btn = $('#unlock');
  st.textContent = 'Abrindo…'; st.classList.remove('err'); btn.disabled = true;
  try {
    const res = await fetch('dados.enc?v=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('fetch');
    state.dados = await decrypt(await res.json(), pwd);
    if (remember) localStorage.setItem('fin_pwd', pwd); else localStorage.removeItem('fin_pwd');
    st.textContent = '';
    start();
  } catch (err) {
    st.textContent = err.message === 'fetch' ? 'Não encontrei o arquivo de dados.' : 'Senha incorreta.';
    st.classList.add('err');
    localStorage.removeItem('fin_pwd');
    $('#pwd').focus();
  } finally {
    btn.disabled = false;
  }
}

function init() {
  $('#lock-form').addEventListener('submit', e => { e.preventDefault(); tryUnlock($('#pwd').value, $('#remember').checked); });
  $('#layout').addEventListener('click', () => { state.layout = state.layout === 2 ? 1 : 2; try { localStorage.setItem('fin_layout', state.layout); } catch (e) { /* sem armazenamento */ } if (state.dados) render(true); });
  $('#logout').addEventListener('click', () => { localStorage.removeItem('fin_pwd'); location.reload(); });
  let saved = null;
  try { saved = localStorage.getItem('fin_pwd'); } catch (e) { /* armazenamento bloqueado */ }
  if (saved) tryUnlock(saved, true); else $('#pwd').focus();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => state.dados && render());
}

/* ---------- estado do mês ---------- */
function situacao(m) {
  const hoje = new Date();
  const ini = new Date(m.ano, m.mes - 1, 1), fim = new Date(m.ano, m.mes, 1);
  if (ini > hoje) return 'Previsto';
  if (fim <= hoje) return 'Fechado';
  return 'Em curso';
}
const sitClass = s => s === 'Em curso' ? 'accent' : s === 'Fechado' ? 'good' : '';

function start() {
  const d = state.dados;
  let idx = d.meses.findIndex(x => situacao(x) === 'Em curso');
  if (idx < 0) { idx = d.meses.map(situacao).lastIndexOf('Fechado'); if (idx < 0) idx = 0; }
  state.mes = idx;
  if (location.hash === '#metas') state.tab = 'metas';
  $('#updated').textContent = `Atualizado em ${fmtDate(d.gerado_em.slice(0, 10))} às ${d.gerado_em.slice(11, 16)}`;
  $('#lock').classList.add('hidden');
  $('#app').classList.remove('hidden');
  renderMonths();
  render(true);
}

/* ---------- render ---------- */
function renderMonths() {
  $('#months').innerHTML = state.dados.meses.map((m, i) => {
    const s = situacao(m);
    return `<button class="chip ${i === state.mes ? 'active' : ''} ${s === 'Previsto' ? 'future' : ''}" data-mes="${i}">${esc(m.rotulo)}</button>`;
  }).join('');
  const act = $('#months .chip.active');
  if (act) act.scrollIntoView({ inline: 'center', block: 'nearest' });
}

function render(toTop = false) {
  charts.forEach(c => c.destroy()); charts.length = 0;
  state.maps.forEach(x => x.remove()); state.maps = [];
  const d = state.dados, m = d.meses[state.mes];
  $$('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  $('#layout').textContent = `Layout ${state.layout}`;
  $('#layout').title = state.layout === 2 ? 'Trocar para o layout 1' : 'Trocar para o layout 2';
  $('#months').classList.toggle('hidden', !(state.tab === 'resumo' || state.tab === 'gastos'));
  const views = { resumo: renderResumo, gastos: renderGastos, investir: renderInvestir, imovel: renderImovel, viagem: renderViagem, metas: renderMetas };
  $('#view').innerHTML = views[state.tab](m, d);
  afterRender(m, d);
  if (toTop) window.scrollTo({ top: 0 });
}

/* --- Resumo --- */
function compararMetas(m, plano, gasto, dias) {
  const { saldo, reserva } = orcamentoPlano(m, plano);
  const cenario = (titulo, valor, reservado) => {
    const limite = valor + gasto;
    const proporcao = limite > 0 ? gasto / limite : null;
    const uso = proporcao == null ? (valor < 0 ? 100 : 0) : Math.max(0, Math.min(100, proporcao * 100));
    const legenda = valor < 0 ? 'Acima do orçamento'
      : proporcao == null ? 'Sem verba para gastos' : `${pct(proporcao, 0)} de ${brl(limite)} usados`;
    return `<div class="budget-case">
      <h3>${titulo}</h3>
      <div class="hero-value num ${sign(valor)}">${brl(valor)}</div>
      <div class="hero-sub">${reservado < 0 ? 'Resgate de' : 'Reserva de'} ${brl(Math.abs(reservado))}</div>
      <div class="meter"><div class="meter-fill ${valor < 0 ? 'crit' : uso >= 90 ? 'warn' : ''}" style="width:${uso}%"></div></div>
      <div class="meter-label">${legenda}</div>
    </div>`;
  };
  const diferenca = reserva - m.resumo.aportes;
  return `<div class="budget-compare">
    ${cenario('Se seguir a meta', saldo, reserva)}
    ${cenario('Sem a meta', m.resumo.saldo, m.resumo.aportes)}
  </div>
  <button class="plan-link" data-tab="metas">
    ${diferenca > 0 ? `<span>A meta reserva mais ${brl(diferenca)}</span>` : ''}
    <b>Ver metas ${dias ? `· ${dias} dias restantes` : ''} →</b>
  </button>`;
}

function renderResumo(m, d) {
  const r = m.resumo, s = situacao(m), p = r.pct || 0;
  const cats = m.categorias.filter(c => c.total > 0).sort((a, b) => b.total - a.total);
  const max = cats.length ? cats[0].total : 1;
  const comReal = m.fixos.filter(f => f.real != null).length;
  // livre = o que sobra da renda para cartão e Pix depois de dízimo, fixos e aportes
  const livre = m.entradas - r.dizimo - r.fixos - r.aportes, gasto = r.cartao + r.variaveis, resta = livre - gasto;
  const plano = d.plano?.ano === m.ano ? d.plano : null;
  const dias = s === 'Em curso' ? new Date(m.ano, m.mes, 0).getDate() - new Date().getDate() + 1 : 0;
  const uso = Math.min(100, gasto / Math.max(1, livre) * 100);
  // A reserva mínima do orçamento pode ocultar um resgate no saldo do mês.
  const resgates = d.investimentos.historico
    .filter(h => h.data.slice(0, 7) === m.chave && h.aporte < 0)
    .reduce((total, h) => total - h.aporte, 0);
  const tiles = [
    ['Entradas', brl(m.entradas), m.outras ? `líquido ${brl(m.liquido)} + ${m.outras_desc || 'outras'} ${brl(m.outras)}` : 'salário líquido'],
    ['Saídas', brl(r.saidas), `${pct(p)} da renda comprometida`],
    ['Sobra do mês', brl(r.sobra), plano ? 'antes das reservas' : `saldo após investir ${brl(r.saldo)}`, sign(r.sobra)],
    ['Dízimo', brl(r.dizimo), `${pct(d.pct_dizimo, 0)} do bruto de ${brl(m.bruto)}`],
    ['Gastos fixos', brl(r.fixos), `${comReal} de ${m.fixos.length} com valor real`],
    r.aportes_real < 0 && r.aportes >= 0 && resgates > 0
      ? ['Resgates', brl(resgates), `Aportes de ${brl(resgates + r.aportes_real)} · retirada líquida de ${brl(-r.aportes_real)} · reserva de ${brl(r.aportes)}`]
      : r.aportes < 0
        ? ['Resgate', brl(-r.aportes), 'tirado dos investimentos · esporádico']
        : r.aportes_real != null && Math.abs(r.aportes_real - r.aportes) > 0.005
          ? ['Aportes', brl(r.aportes_real), `aportado de fato · reservado ${brl(r.aportes)} no mês`]
          : ['Aportes', brl(r.aportes), r.variaveis ? `débito / Pix ${brl(r.variaveis)}` : 'investido no mês'],
  ];
  // aporte negativo = resgate: dinheiro esporádico que entra no livre do mês
  const resg = Math.max(0, -r.aportes);
  const esporadico = resg ? `<div class="hero-sub">Do salário <b>${brl(resta - resg)}</b> + resgate dos investimentos <b>${brl(resg)}</b> (esporádico)</div>` : '';
  const ult = [...m.cartao].sort((a, b) => (b.data || '').localeCompare(a.data || '')).slice(0, 7);
  const fx = m.fixos.filter(f => f.previsto > 0 || f.real > 0).sort((a, b) => (a.pago === 'Sim') - (b.pago === 'Sim') || (a.dia || 99) - (b.dia || 99));
  const abertas = fx.filter(f => f.pago !== 'Sim');
  const cc = `
    <div class="cc">
      <div class="cc-chip"></div>
      <div><small>Fatura de ${esc(m.rotulo)} · ${m.cartao.length} lançamentos</small><strong class="num">${brl(r.cartao)}</strong></div>
      <div class="cc-nm"><span>Michel Modesto</span><span>Latam Pass</span></div>
    </div>`;
  const rotulo = s === 'Em curso' ? 'Livre até o fim do mês' : s === 'Fechado' ? 'Sobrou livre no mês' : 'Livre previsto no mês';
  const usoTxt = `${pct(gasto / Math.max(1, livre), 0)} do livre do mês usado · restam ${brl(resta)} de ${brl(livre)}${dias ? ` · ${dias} dias até o fim do mês` : ''}`;
  const livreResumo = plano ? compararMetas(m, plano, gasto, dias) : `
    <div class="hero-value num ${state.layout === 2 ? '' : sign(resta)}">${brl(resta)}</div>
    ${esporadico}
    ${state.layout === 2 ? `<div class="hero-sub">Sobra do mês <b>${brl(r.sobra)}</b> · ${s.toLowerCase()}</div>` : ''}
    <div class="meter"><div class="meter-fill ${uso >= 100 ? 'crit' : uso >= 90 ? 'warn' : ''}" style="width:${uso}%"></div></div>
    <div class="meter-label">${usoTxt}</div>`;
  const kpis = `<section class="kpis">${tiles.map(([l, v, sub, c]) => tile(l, v, esc(sub), c || '')).join('')}</section>`;
  const extrato = (q, cls) => `
  <section class="card ${cls}">
    <h2>Extrato do cartão <small>${m.cartao.length} lançamentos</small></h2>
    ${ult.length ? `<div class="list">${ult.slice(0, q).map(c => `
      <div class="row">
        <div class="row-main">
          <span class="row-title">${esc(c.descricao)}</span>
          <span class="row-sub">${c.categoria ? `<span class="badge">${esc(c.categoria)}</span>` : ''}${c.parcela ? `<span>parcela ${esc(c.parcela)}</span>` : ''}</span>
        </div>
        <div class="row-side"><span class="row-val num">${brl(c.valor)}</span><span class="row-date">${c.data ? fmtDia(c.data) : 'parcela fixa'}</span></div>
      </div>`).join('')}</div><button class="mais" data-tab="gastos" data-sub="cartao">Ver a fatura inteira</button>` : '<p class="empty">Nenhuma compra lançada ainda.</p>'}
  </section>`;
  const contas = (q, cls) => `
  <section class="card ${cls}">
    <h2>Contas do mês <small>${abertas.length} a pagar · ${brl(abertas.reduce((a, f) => a + f.previsto, 0))}</small></h2>
    <div class="list">${fx.slice(0, q).map(f => `
      <div class="row">
        <div class="row-main"><span class="row-title">${esc(f.nome)}</span><span class="row-sub">${f.dia ? `dia ${f.dia}` : 'sem dia definido'}</span></div>
        <div class="row-side"><span class="row-val num">${brl(f.real ?? f.previsto)}</span><span class="badge ${f.pago === 'Sim' ? 'good' : 'warn'}">${f.pago === 'Sim' ? 'Pago' : 'A pagar'}</span></div>
      </div>`).join('')}</div>
    ${fx.length > q ? '<button class="mais" data-tab="gastos" data-sub="fixos">Ver todas as contas</button>' : ''}
  </section>`;
  const categorias = cls => `
  <section class="card ${cls}">
    <h2>Gastos por categoria <small>sem dízimo</small></h2>
    ${cats.length ? `<div class="bars">${cats.map(c => `
      <div class="bar-row">
        <span class="bar-name">${esc(c.nome)}</span>
        <span class="bar-val">${brl(c.total)}<span class="bar-pct">${pct(c.pct, 0)}</span></span>
        <div class="bar-track"><div class="bar-fill" style="width:${c.total / max * 100}%"></div></div>
      </div>`).join('')}</div>` : '<p class="empty">Nada lançado ainda.</p>'}
  </section>`;
  const grafico = cls => `<section class="card ${cls}"><h2>Mês a mês <small>entradas × saídas</small></h2><div class="chart tall"><canvas id="ch-meses"></canvas></div></section>`;

  if (state.layout === 2) {
    const car = d.carteira, f = d.financiamento, v = d.viagem;
    const cl = car.classes.filter(c => c.saldo > 0), ideais = car.classes.filter(c => c.ideal > 0);
    const ativos = [...car.ativos].sort((a, b) => b.saldo - a.saldo).slice(0, 6);
    const dv = v ? Math.ceil((new Date(v.chegada) - new Date()) / 864e5) : 0;
    const svg = t => $(`#tabbar [data-tab="${t}"] svg`).outerHTML;
    const at = [['Fatura', 'gastos', 'cartao'], ['Contas', 'gastos', 'fixos'], ['Débito / Pix', 'gastos', 'variaveis'], ['Carteira', 'investir'], ['Imóvel', 'imovel'], ['Viagem', 'viagem'], ['Metas', 'metas']];
    return `
  <section class="card ouro c4">
    <div class="hero-label">${rotulo}</div>
    ${livreResumo}
  </section>
  <div class="c4">${cc}</div>
  <section class="card c4">
    <h2>Atalhos</h2>
    <div class="atalhos q">${at.map(([l, t, sub]) => `<button data-tab="${t}" ${sub ? `data-sub="${sub}"` : ''}>${svg(t)}<span>${l}</span></button>`).join('')}</div>
  </section>
  <section class="card c8">
    <div class="hero-label">Patrimônio investido ${car.atualizado_em ? `<span class="badge">em ${fmtDate(car.atualizado_em)}</span>` : ''} <span class="badge accent">${car.ativos.length} ativos</span></div>
    <div class="hero-value num">${brl(car.total.saldo)}</div>
    <div class="hero-sub"><b class="${sign(car.total.resultado)}">${brl(car.total.resultado)} (${pct(car.total.rentab, 1)})</b> sobre o custo · proventos <b>${brl(car.proventos_total)}</b></div>
    <div class="cls-bar">${cl.map((c, i) => `<i style="flex:${c.saldo};background:var(--k${i % 5 + 1})"></i>`).join('')}</div>
    <div class="cls-leg">${cl.map((c, i) => `<span><i style="background:var(--k${i % 5 + 1})"></i>${esc(c.classe)} <b class="num">${brl(c.saldo)}</b></span>`).join('')}</div>
  </section>
  <div class="k8-col c4">
    ${tile('Sobra do mês', brl(r.sobra), `${pct(p)} da renda comprometida`, sign(r.sobra))}
    ${tile('Fatura do cartão', brl(r.cartao), `${m.cartao.length} lançamentos`)}
  </div>
  ${kpis.replace('class="kpis"', 'class="kpis seis"')}
  ${grafico('c6')}
  <section class="card c3">
    <h2>Alocação <small>atual × ideal</small></h2>
    <div class="bars">${ideais.map(c => `
      <div class="bar-row">
        <span class="bar-name">${esc(c.classe)}</span>
        <span class="bar-val">${pct(c.pct, 0)}<span class="bar-pct">de ${pct(c.ideal, 0)}</span></span>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, c.pct * 100)}%"></div><i class="bar-tick" style="left:${Math.min(100, c.ideal * 100)}%"></i></div>
        ${c.falta > 0 ? `<span class="row-sub" style="grid-column:1/-1">faltam ${brl(c.falta)}</span>` : ''}
      </div>`).join('')}</div>
  </section>
  <div class="k8-col c3">
    ${v ? tile('Eurotrip · Londres', dv > 0 ? `${dv} dias` : 'Em viagem', `chegada ${fmtDate(v.chegada)} · ${v.documentos.filter(x => x.status === 'Pendente').length} documentos pendentes`) : ''}
    ${tile('Apartamento', `${f.pagas}/${f.prazo}`, `parcelas pagas · deve ${brl(f.saldo_devedor)}`)}
  </div>
  <section class="card c4">
    <h2>Carteira <small>${brl(car.total.saldo)}</small></h2>
    <div class="list">${ativos.map(a => `
      <div class="row">
        <div class="row-main"><span class="row-title">${esc(a.ativo)}</span><span class="row-sub"><span class="badge">${esc(a.classe)}</span></span></div>
        <div class="row-side"><span class="row-val num">${brl(a.saldo)}</span><span class="row-val small ${sign(a.resultado)}">${pct(a.rentab, 1)}</span></div>
      </div>`).join('')}</div>
    <button class="mais" data-tab="investir">Ver a carteira inteira</button>
  </section>
  ${extrato(6, 'c4')}
  ${contas(6, 'c4')}
  ${categorias('c12')}`;
  }

  return `
  <div class="k8-col c5">${cc}
    <div class="atalhos">
      <button data-tab="gastos" data-sub="cartao">Fatura</button>
      <button data-tab="gastos" data-sub="fixos">Contas</button>
      <button data-tab="investir">Carteira</button>
      <button data-tab="viagem">Viagem</button>
    </div>
  </div>
  <div class="k8-col c7">
    <section class="card">
      <div class="hero-label">${rotulo} <span class="badge ${sitClass(s)}">${esc(m.rotulo)} · ${s}</span></div>
      ${livreResumo}
    </section>
    ${kpis}
  </div>
  ${extrato(7, 'c7')}
  ${contas(99, 'c5')}
  ${categorias('c6')}
  ${grafico('c6')}`;
}

/* --- Gastos --- */
const rowCartao = c => `
  <div class="row">
    <div class="row-main">
      <span class="row-title">${esc(c.descricao)}</span>
      <span class="row-sub">${c.categoria ? `<span class="badge">${esc(c.categoria)}</span>` : ''}${c.parcela ? `<span>parcela ${esc(c.parcela)}</span>` : ''}</span>
    </div>
    <div class="row-side"><span class="row-val">${brl(c.valor)}</span></div>
  </div>`;

function renderGastos(m) {
  const segs = [['cartao', 'Cartão'], ['fixos', 'Fixos'], ['variaveis', 'Débito / Pix']];
  const body = state.sub === 'fixos' ? renderFixos(m) : state.sub === 'variaveis' ? renderVariaveis(m) : renderCartao(m);
  return `<div class="seg">${segs.map(([k, l]) => `<button data-sub="${k}" class="${state.sub === k ? 'active' : ''}">${l}</button>`).join('')}</div>${body}`;
}

function renderCartao(m) {
  const auto = m.cartao.filter(c => c.auto), manual = m.cartao.filter(c => !c.auto);
  const catsPresent = [...new Set(manual.map(c => c.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (state.cat !== 'Todas' && !catsPresent.includes(state.cat)) state.cat = 'Todas';
  const filt = state.cat === 'Todas' ? manual : manual.filter(c => c.categoria === state.cat);
  const total = m.cartao.reduce((a, c) => a + c.valor, 0);
  const totalAuto = auto.reduce((a, c) => a + c.valor, 0);
  const totalFilt = filt.reduce((a, c) => a + c.valor, 0);
  const byDate = {};
  filt.forEach(c => { (byDate[c.data || ''] ||= []).push(c); });
  const dates = Object.keys(byDate).sort().reverse();
  // compras recentes caem na fatura seguinte; avisa quando ela já tem lançamentos
  const iProx = state.dados.meses.indexOf(m) + 1, prox = state.dados.meses[iProx];
  const novas = prox && situacao(m) !== 'Previsto' ? prox.cartao.filter(c => !c.auto) : [];
  return `
  ${novas.length ? `<button class="notice" data-mes="${iProx}">${novas.length} compra${novas.length > 1 ? 's' : ''} recente${novas.length > 1 ? 's' : ''} já na fatura de <b>${esc(prox.rotulo)}</b> · ver →</button>` : ''}
  <section class="card">
    <div class="hero-label">Fatura de ${esc(m.nome)}</div>
    <div class="hero-value">${brl(total)}</div>
    <div class="hero-sub">${auto.length ? `Parcelamentos <b>${brl(totalAuto)}</b> · ` : ''}Compras do mês <b>${brl(total - totalAuto)}</b></div>
  </section>
  ${auto.length ? `<section class="card"><h2>Parcelamentos</h2><div class="list">${auto.map(rowCartao).join('')}</div></section>` : ''}
  <section class="card">
    <h2>Compras <small>${filt.length} lançamentos · ${brl(totalFilt)}</small></h2>
    <div class="chips">${['Todas', ...catsPresent].map(c => `<button class="chip ${state.cat === c ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    ${dates.length
      ? dates.map(dt => `<div class="group-title">${dt ? fmtDate(dt) : 'Sem data'}</div><div class="list">${byDate[dt].map(rowCartao).join('')}</div>`).join('')
      : '<p class="empty">Nenhuma compra lançada.</p>'}
  </section>`;
}

function renderFixos(m) {
  const prev = m.fixos.reduce((a, f) => a + (f.previsto || 0), 0);
  const badge = f => f.pago === 'Sim' ? '<span class="badge good">Pago</span>'
    : f.pago === 'Não' ? '<span class="badge bad">Em aberto</span>'
    : f.real != null ? '<span class="badge accent">Lançado</span>' : '<span class="badge">Previsto</span>';
  return `
  <section class="card">
    <h2>Gastos fixos <small>previsto ${brl(prev)}</small></h2>
    <div class="list">${m.fixos.map(f => `
      <div class="row">
        <div class="row-main">
          <span class="row-title">${esc(f.nome)}</span>
          <span class="row-sub"><span class="badge">${esc(f.categoria || '')}</span>${f.dia ? `<span>dia ${f.dia}</span>` : ''}${badge(f)}</span>
        </div>
        <div class="row-side">
          <span class="row-val">${brl(f.considerado)}</span>
          ${f.real != null && f.previsto != null && Math.abs(f.real - f.previsto) > 0.005 ? `<span class="row-val small">previsto ${brl(f.previsto)}</span>` : ''}
        </div>
      </div>`).join('')}</div>
    <div class="total-row"><span>Total considerado</span><span>${brl(m.resumo.fixos)}</span></div>
  </section>`;
}

function renderVariaveis(m) {
  return `
  <section class="card">
    <h2>Débito, Pix e dinheiro <small>${brl(m.resumo.variaveis)}</small></h2>
    ${m.variaveis.length ? `<div class="list">${m.variaveis.map(v => `
      <div class="row">
        <div class="row-main">
          <span class="row-title">${esc(v.descricao)}</span>
          <span class="row-sub">${v.categoria ? `<span class="badge">${esc(v.categoria)}</span>` : ''}${v.data ? `<span>${fmtDia(v.data)}</span>` : ''}${v.forma ? `<span>${esc(v.forma)}</span>` : ''}</span>
        </div>
        <div class="row-side"><span class="row-val">${brl(v.valor)}</span></div>
      </div>`).join('')}</div>` : '<p class="empty">Nenhum lançamento no débito ou pix este mês.</p>'}
  </section>`;
}

/* --- Investir --- */
function renderInvestir(m, d) {
  const inv = d.investimentos, car = d.carteira;
  const cls = car.classes.filter(c => c.saldo > 0 || c.ideal > 0);
  const ativos = [...car.ativos].sort((a, b) => b.saldo - a.saldo);
  const vendas = car.vendas || [];
  const prov = [...car.proventos].sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  return `
  <section class="card">
    <div class="hero-label">Patrimônio investido ${car.atualizado_em ? `<span class="badge">em ${fmtDate(car.atualizado_em)}</span>` : ''}</div>
    <div class="hero-value">${brl(inv.patrimonio)}</div>
    <div class="hero-sub">Resultado sobre o custo <b class="${sign(car.total.resultado)}">${brl(car.total.resultado)} (${pct(car.total.rentab, 2)})</b></div>
  </section>
  <section class="kpis four">
    ${tile('Rendimento', brl(inv.rendimento), 'desde a 1ª linha do histórico', sign(inv.rendimento))}
    ${tile('Aportes', brl(inv.aportado), 'total no período')}
    ${tile('Proventos', brl(car.proventos_total), 'dividendos, JSCP e FIIs')}
    ${tile('Rentabilidade', pct(inv.rentabilidade, 2), 'rendimento ÷ (inicial + aportes)')}
  </section>
  ${vendas.length ? `<section class="card">
    <h2>Vendas de ${fmtDate(car.vendas_em)} <small>${brl(vendas.reduce((s, v) => s + v.bruto, 0))} brutos</small></h2>
    <div class="list">${vendas.map(v => `
      <div class="row">
        <div class="row-main">
          <span class="row-title">${esc(v.ativo)}</span>
          <span class="row-sub">${num(v.qtd)} × ${brl(v.preco)} · custo médio ${brl(v.pm)}</span>
        </div>
        <div class="row-side">
          <span class="row-val">${brl(v.bruto)}</span>
          <span class="row-val small ${sign(v.resultado)}">${v.resultado > 0 ? '+' : ''}${brl(v.resultado)}</span>
        </div>
      </div>`).join('')}</div>
    <p class="legend-note">Resultado das vendas antes de custos e impostos <b>${brl(vendas.reduce((s, v) => s + v.resultado, 0))}</b></p>
  </section>` : ''}
  <section class="card"><h2>Patrimônio por mês</h2><div class="chart"><canvas id="ch-patri"></canvas></div></section>
  ${inv.historico.length >= 2 ? '<section class="card"><h2>Evolução semanal</h2><div class="chart"><canvas id="ch-hist"></canvas></div></section>' : ''}
  <section class="card">
    <h2>Carteira por classe <small>atual × ideal</small></h2>
    <div class="bars">${cls.map(c => `
      <div class="bar-row">
        <span class="bar-name">${esc(c.classe)}</span>
        <span class="bar-val">${brl(c.saldo)}<span class="bar-pct">${c.classe === 'Tesouro Direto' ? '0% · reserva para viagem' : `${pct(c.pct, 0)} de ${pct(c.ideal, 0)}`}</span></span>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, c.pct * 100)}%"></div><i class="bar-tick" style="left:${Math.min(100, c.ideal * 100)}%"></i></div>
        ${c.falta > 0 ? `<span class="row-sub" style="grid-column:1/-1">Falta ${brl(c.falta)} para chegar ao ideal</span>` : ''}
      </div>`).join('')}</div>
    <p class="legend-note">Barra = participação atual · traço = participação ideal · Tesouro Direto é reserva para a viagem de abr/2027 e fica fora do cálculo (0%)</p>
  </section>
  <section class="card">
    <h2>Ativos <small>${ativos.length}</small></h2>
    <div class="list">${ativos.map(a => `
      <div class="row">
        <div class="row-main">
          <span class="row-title">${esc(a.ativo)}</span>
          <span class="row-sub"><span class="badge">${esc(a.classe)}</span><span>${num(a.qtd, a.classe === 'Cripto' ? 8 : 2)} × ${brl(a.atual)}</span></span>
        </div>
        <div class="row-side">
          <span class="row-val">${brl(a.saldo)}</span>
          <span class="row-val small ${sign(a.resultado)}">${a.resultado > 0 ? '+' : ''}${brl(a.resultado)} · ${pct(a.rentab, 2)}</span>
        </div>
      </div>`).join('')}</div>
  </section>
  <section class="card">
    <h2>Proventos <small>${brl(car.proventos_total)} no período</small></h2>
    ${prov.length ? `<div class="list">${prov.slice(0, 15).map(p => `
      <div class="row">
        <div class="row-main">
          <span class="row-title">${esc(p.ativo)} <span class="muted">· ${esc(p.tipo || '')}</span></span>
          <span class="row-sub"><span>${fmtDate(p.data)}</span>${p.status === 'A receber' ? '<span class="badge warn">A receber</span>' : '<span class="badge good">Pago</span>'}</span>
        </div>
        <div class="row-side"><span class="row-val">${brl(p.liquido)}</span></div>
      </div>`).join('')}</div>` : '<p class="empty">Nenhum provento lançado.</p>'}
  </section>`;
}

/* --- Imóvel --- */
function renderImovel(m, d) {
  const f = d.financiamento;
  const pagas = f.parcelas.filter(p => p.pago != null), abertas = f.parcelas.filter(p => p.pago == null);
  const prox = abertas[0];
  const pctPago = f.prazo ? f.pagas / f.prazo : 0;
  const rowP = p => `
    <div class="row ${p.origem === 'Projeção' ? 'muted' : ''}">
      <div class="row-main">
        <span class="row-title">Parcela ${p.n}</span>
        <span class="row-sub"><span>vence ${fmtDate(p.vencimento)}</span>${p.pago != null ? '<span class="badge good">Paga</span>' : p.origem === 'Projeção' ? '<span class="badge">Projeção</span>' : '<span class="badge accent">Em aberto</span>'}</span>
      </div>
      <div class="row-side">
        <span class="row-val">${brl(p.pago ?? p.total)}</span>
        ${p.pago != null && Math.abs(p.diferenca || 0) > 0.005 ? `<span class="row-val small">devido ${brl(p.total)}</span>` : ''}
      </div>
    </div>`;
  return `
  <section class="card">
    <div class="hero-label">Saldo devedor <span class="badge">em ${esc(f.saldo_em)}</span></div>
    <div class="hero-value">${brl(f.saldo_devedor)}</div>
    <div class="hero-sub"><b>${f.pagas}</b> de ${f.prazo} parcelas pagas · faltam <b>${f.remanescente}</b></div>
    <div class="meter"><div class="meter-fill" style="width:${pctPago * 100}%"></div></div>
    <div class="meter-label">${pct(pctPago)} do prazo cumprido</div>
  </section>
  <section class="kpis">
    ${prox ? tile('Próxima parcela', brl(prox.total), `nº ${prox.n} · vence ${fmtDate(prox.vencimento)}${prox.origem === 'Projeção' ? ' · projeção' : ''}`) : ''}
    ${tile('Juros nominais', pct(f.taxa, 1) + ' a.a.', esc(f.sistema || ''))}
  </section>
  <section class="card">
    <h2>Parcelas <small>em aberto e projeção</small></h2>
    <div class="list">${abertas.map(rowP).join('')}</div>
    ${pagas.length ? `<details><summary>Ver ${pagas.length} parcelas pagas</summary><div class="list">${pagas.map(rowP).join('')}</div></details>` : ''}
  </section>
  <section class="card">
    <h2>Contrato</h2>
    <dl class="stat-grid">
      <dt>Banco</dt><dd>Caixa</dd>
      <dt>Sistema</dt><dd>${esc(f.sistema || '')}</dd>
      <dt>Indexador</dt><dd>${esc(f.indexador || '')}</dd>
      <dt>Aumento médio por mês</dt><dd>${brl((f.aumento_aj || 0) + (f.aumento_seguro || 0))}</dd>
      <dt>Taxa de administração</dt><dd>${brl(f.adm)}</dd>
    </dl>
  </section>`;
}

/* --- Viagem --- */
const MESES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const fmtHora = iso => iso && iso.length > 10 ? iso.slice(11, 16) : '';
const diaMes = iso => `${+iso.slice(8, 10)} ${MESES_C[+iso.slice(5, 7) - 1]}`;
function renderViagem(m, d) {
  const v = d.viagem;
  if (!v) return '<section class="card"><p class="empty">Sem aba Viagem na planilha.</p></section>';
  const segs = [['resumo', 'Resumo'], ['roteiro', 'Mapa'], ['dias', 'Roteiro'], ['docs', 'Documentos']];
  const body = state.vsub === 'roteiro' ? renderViagemRoteiro(v) : state.vsub === 'dias' ? renderViagemDias(v) : state.vsub === 'docs' ? renderViagemDocs(v) : renderViagemResumo(v);
  return `<div class="seg">${segs.map(([k, l]) => `<button data-vsub="${k}" class="${state.vsub === k ? 'active' : ''}">${l}</button>`).join('')}</div>${body}`;
}

// coordenadas das cidades do mapa (as de traslado local ficam de fora)
const COORDS = {
  'Londres': [51.5390, -0.1426], 'Paris': [48.8216, 2.2905], 'Milão': [45.4960, 9.2160], 'St. Moritz': [46.4983, 9.8390],
  'Roma': [41.8890, 12.5110], 'Madri': [40.4280, -3.7050], 'Barcelona': [41.3920, 2.1530],
};
const ROTULO = { 'Madri': 'left', 'Barcelona': 'top', 'Londres': 'left', 'Paris': 'left' };
const coordDe = nome => COORDS[String(nome || '').split(' (')[0]];
const linkSite = s => `<a href="https://${esc(s)}" target="_blank" rel="noopener">${esc(s.split('/')[0])}</a>`;

function renderViagemRoteiro(v) {
  const trechos = [...(v.trechos || [])].sort((a, b) => (a.data || '').localeCompare(b.data || ''));
  const abertos = trechos.filter(t => t.status !== 'Comprado').length;
  return `
  <section class="card">
    <h2>Mapa <small>trem — · voo - - -</small></h2>
    <div id="mapa" class="mapa"></div>
  </section>
  <section class="card">
    <h2>Trechos <small>${abertos ? `${abertos} a definir` : 'tudo comprado'}</small></h2>
    <div class="list">${trechos.map(t => {
      const voo = /^voo/i.test(t.meio || '');
      const sites = String(t.sites || '').split('·').map(x => x.trim()).filter(Boolean);
      return `
      <div class="trip">
        <div class="trip-date ${t.status === 'Comprado' ? '' : 'todo'}"><b>${+t.data.slice(8, 10)}</b><span>${MESES_C[+t.data.slice(5, 7) - 1]}</span></div>
        <div class="trip-main">
          <span class="row-title">${esc(t.de)} → ${esc(t.para)}</span>
          <span class="row-sub"><span class="badge ${voo ? 'accent' : ''}">${voo ? 'Avião' : 'Trem / metrô'}</span>${esc(t.meio || '')}</span>
          ${t.distancia || t.duracao ? `<span class="row-sub">${esc(t.distancia || '')}${t.distancia && t.duracao ? ' · ' : ''}${esc(t.duracao || '')}</span>` : ''}
          ${t.dica ? `<span class="row-sub">${esc(t.dica)}</span>` : ''}
          ${sites.length ? `<span class="row-sub">Onde comprar: ${sites.map(linkSite).join(' · ')}</span>` : ''}
        </div>
        <div class="row-side">${t.valor ? `<span class="row-val">${brl(t.valor)}</span>` : ''}<span class="badge ${t.status === 'Comprado' ? 'good' : 'warn'}">${esc(t.status || 'A definir')}</span></div>
      </div>`; }).join('')}</div>
  </section>`;
}

// roteiro ("folha do dia"): uma cidade por vez; cada dia fica na cidade onde dormimos (o último dia fica na última cidade).
// atividades vêm de Viagem!B65:H164; foto e busca de mapa são anexadas pelo build_site.py (financeiro/viagem/fotos.py)
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const maisDia = (iso, n) => { const x = new Date(iso + 'T12:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const stCls = st => st === 'Comprado' ? 'good' : st === 'A comprar' ? 'warn' : '';
const linkMapa = q => `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}" target="_blank" rel="noopener">Mapa</a>`;
const credito = f => `Foto: ${esc(f.a || 'autor não informado')}${f.l ? `, ${esc(f.l)}` : ''}, <a href="${esc(f.p)}" target="_blank" rel="noopener">Wikimedia Commons</a>`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function rtItem(i, cid) {
  const f = i.foto, nome = i.atividade || i.txt;
  const sites = String(i.onde || '').split('·').map(x => x.trim()).filter(Boolean);
  const meta = [i.status ? `<span class="badge ${stCls(i.status)}">${esc(i.status)}</span>` : '', i.mapa ? linkMapa(i.mapa) : '', ...sites.map(x => sites.length > 1 ? linkSite(x) : linkSite(x).replace(/>[^<]*<\/a>$/, '>Site</a>'))].join('');
  return `
      <div class="rt-item${f ? '' : ' log'}">
        <span class="rt-h">${esc(i.h || '')}</span>
        <div class="rt-tx">
          <span class="rt-nome">${esc(nome)}${i.cidade && i.cidade !== cid && !nome.includes(i.cidade) ? ` <span class="muted">(${esc(i.cidade)})</span>` : ''}</span>
          ${i.obs ? `<span class="rt-obs">${esc(i.obs)}</span>` : ''}
          ${meta ? `<span class="rt-meta">${meta}</span>` : ''}
        </div>
        ${f ? `<button class="rt-mini" type="button" aria-expanded="false" aria-label="Ver foto: ${esc(nome)}"><img src="${esc(f.t)}" alt="" width="72" height="72" loading="lazy" decoding="async"></button>
        <figure class="rt-foto${f.v ? ' alta' : ''}" hidden><img data-src="${esc(f.g)}" alt="${esc(nome)}" decoding="async"><figcaption class="rt-cred">${credito(f)}</figcaption></figure>` : ''}
      </div>`;
}

function renderViagemDias(v) {
  const dia = iso => String(iso || '').slice(0, 10);
  const cidades = v.roteiro.filter(c => c.checkin && c.checkout).sort((a, b) => a.checkin.localeCompare(b.checkin));
  if (!cidades.length) return '<section class="card"><p class="empty">Sem hospedagens com data.</p></section>';
  const voos = (v.voos || []).filter(f => f.data && !/NÃO vamos embarcar/i.test(f.obs || ''));
  const hoje = new Date().toLocaleDateString('sv');
  const dias = [];
  for (let d = dia(cidades[0].checkin), fim = dia(cidades.at(-1).checkout); d <= fim; d = maisDia(d, 1)) {
    const c = cidades.find(x => dia(x.checkin) <= d && d < dia(x.checkout)) || cidades.at(-1);
    const saiu = cidades.find(x => x !== c && dia(x.checkout) === d);
    const itens = [];
    if (saiu || dia(c.checkout) === d) itens.push({ h: fmtHora((saiu || c).checkout), txt: `Check-out${saiu ? ` em ${saiu.cidade}` : ''}` });
    if (dia(c.checkin) === d) itens.push({ h: fmtHora(c.checkin), txt: `Check-in · ${c.hospedagem || ''}`, mapa: c.endereco });
    voos.forEach(f => {
      const n = String(f.voo || '').split(' · ')[0];
      if (dia(f.data) === d) itens.push({ h: f.saida, txt: `Voo ${n} · ${f.de} → ${f.para}` });
      if (/\+1/.test(f.chegada || '') && maisDia(dia(f.data), 1) === d) itens.push({ h: String(f.chegada).slice(0, 5), txt: `Voo ${n} chega em ${f.para}` });
    });
    const ativ = (v.programacao || []).filter(a => dia(a.data) === d);
    ativ.forEach(a => itens.push({ ...a, h: a.hora || '' }));
    itens.sort((a, b) => (a.h || '24:00').localeCompare(b.h || '24:00'));
    dias.push({ d, c, saiu, itens, ativ });
  }
  const c = cidades.find(x => x.cidade === state.vcid) || (dias.find(x => x.d === hoje) || dias[0]).c;
  const meus = dias.filter(x => x.c === c), todas = meus.flatMap(x => x.ativ);
  const conta = (l, st) => l.filter(a => a.status === st).length;
  const sub = `${esc(c.pais || '')} · ${diaMes(dia(c.checkin))} a ${diaMes(dia(c.checkout))} · ${plural(c.noites || meus.length - 1, 'noite', 'noites')}`;
  return `
  <div class="chips rt-cids">${cidades.map(x => `<button class="chip ${x === c ? 'active' : ''}" data-vcid="${esc(x.cidade)}">${esc(x.cidade)}</button>`).join('')}</div>
  <section class="card rt-capa">
    <div class="rt-capa-img${c.capa ? '' : ' sem'}">
      ${c.capa ? `<img src="${esc(c.capa.g)}" alt="" width="1280" height="640" decoding="async">` : ''}
      <div class="rt-capa-txt"><h3>${esc(c.cidade)}</h3><span>${sub}</span></div>
    </div>
    <div class="rt-capa-pe">
      <div class="rt-bs"><span class="badge">${plural(todas.length, 'atividade', 'atividades')}</span>${conta(todas, 'A comprar') ? `<span class="badge warn">${conta(todas, 'A comprar')} a comprar</span>` : ''}${conta(todas, 'Comprado') ? `<span class="badge good">${plural(conta(todas, 'Comprado'), 'comprado', 'comprados')}</span>` : ''}</div>
      ${c.hospedagem ? `<span class="rt-hosp">${esc(c.hospedagem)}</span>` : ''}
      ${c.capa ? `<span class="rt-cred">${credito(c.capa)}</span>` : ''}
    </div>
  </section>
  ${meus.map(x => { const ac = conta(x.ativ, 'A comprar'); return `
  <section class="card rt-dia">
    <div class="rt-dia-h">
      <div class="trip-date ${x.ativ.length ? '' : 'todo'}"><b>${+x.d.slice(8, 10)}</b><span>${MESES_C[+x.d.slice(5, 7) - 1]}</span></div>
      <div><b>${SEM[new Date(x.d + 'T12:00').getDay()]} · ${x.saiu ? `${esc(x.saiu.cidade)} → ${esc(c.cidade)}` : esc(c.cidade)}${x.d === hoje ? ' <span class="badge accent">Hoje</span>' : ''}</b>
        <small>${x.ativ.length ? plural(x.ativ.length, 'atividade', 'atividades') : 'Nada planejado ainda'}${ac ? ` · <span class="w">${ac} a comprar</span>` : ''}</small></div>
    </div>
    <div class="rt-itens">${x.itens.map(i => rtItem(i, c.cidade)).join('')}</div>
  </section>`; }).join('')}
  <p class="rt-cred rt-pe">Fotos do Wikimedia Commons. Toque numa atividade para abrir a foto e ver o crédito.</p>`;
}

function renderViagemDocs(v) {
  const docs = v.documentos || [];
  const ok = docs.filter(x => x.status === 'OK' || x.status === 'Sem ação').length;
  const cls = st => st === 'OK' ? 'good' : st === 'Sem ação' ? '' : st === 'Verificar' ? 'accent' : 'warn';
  return `
  <section class="card">
    <div class="hero-label">Documentos para a viagem</div>
    <div class="hero-value mid">${ok} <span class="unit">de ${docs.length} resolvidos</span></div>
    <div class="meter"><div class="meter-fill" style="width:${docs.length ? ok / docs.length * 100 : 0}%"></div></div>
    <div class="meter-label">Quando tirar um, me manda o comprovante que eu marco como OK e guardo.</div>
  </section>
  <section class="card">
    <h2>Checklist <small>Michel e Ariana</small></h2>
    <div class="list">${docs.map(x => `
      <div class="row">
        <div class="row-main">
          <span class="row-title wrap">${esc(x.doc)}</span>
          <span class="row-sub">${esc(x.para || '')}${x.obrigatorio ? ` · ${esc(x.obrigatorio)}` : ''}</span>
          ${x.obs ? `<span class="row-sub">${esc(x.obs)}</span>` : ''}
          ${x.onde ? `<span class="row-sub">Onde: ${linkSite(x.onde)}</span>` : ''}
          ${x.comprovante ? `<span class="row-sub">Comprovante salvo: ${esc(x.comprovante)}</span>` : ''}
        </div>
        <div class="row-side"><span class="badge ${cls(x.status)}">${esc(x.status || 'Pendente')}</span></div>
      </div>`).join('')}</div>
  </section>`;
}

function renderViagemResumo(v) {
  const dias = Math.ceil((new Date(v.chegada + 'T00:00') - new Date()) / 864e5);
  const ok = v.roteiro.filter(c => c.status === 'Reservado');
  const pend = v.roteiro.filter(c => c.status !== 'Reservado');
  const noites = ok.reduce((s, c) => s + (c.noites || 0), 0);
  const mapa = e => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e)}`;
  const cidade = c => {
    const res = c.status === 'Reservado';
    return `
    <div class="trip">
      <div class="trip-date ${res ? '' : 'todo'}">${res ? `<b>${+c.checkin.slice(8, 10)}</b><span>${MESES_C[+c.checkin.slice(5, 7) - 1]}</span>` : '<b>?</b>'}</div>
      <div class="trip-main">
        <div class="trip-head"><span class="row-title">${esc(c.cidade)}</span><span class="muted small">${esc(c.pais || '')}</span></div>
        ${res ? `
        <div class="row-sub">${diaMes(c.checkin)} → ${diaMes(c.checkout)} · ${c.noites} noite${c.noites === 1 ? '' : 's'}</div>
        <div class="row-sub">${esc(c.hospedagem || '')}</div>
        <div class="row-sub">${fmtHora(c.checkin) ? `check-in ${fmtHora(c.checkin)} · check-out ${fmtHora(c.checkout)}` : 'horários a confirmar'}</div>
        ${c.endereco ? `<div class="row-sub"><a href="${mapa(c.endereco)}" target="_blank" rel="noopener">${esc(c.endereco)}</a></div>` : ''}`
        : '<div class="row-sub">datas e hospedagem a definir</div>'}
      </div>
      <div class="row-side">${res
        ? `<span class="row-val">${brl(c.total)}</span>${c.parcelas ? `<span class="row-val small">${c.parcelas}× ${brl(c.parcela)}</span>` : ''}`
        : `<span class="badge warn">${esc(c.status || 'Falta reservar')}</span>`}</div>
    </div>`;
  };
  const moedas = v.moedas.filter(x => x.valor);
  const transporte = v.transporte || [];
  const moedaT = (x, m) => `${m === 'GBP' ? '£' : '€'} ${Number(x || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const totalT = m => transporte.filter(t => t.moeda === m).reduce((s, t) => s + (t.valor || 0), 0);
  const saldoT = m => (v.moedas.find(x => x.moeda === m) || {}).valor || 0;
  const trechos = [...(v.trechos || [])].sort((a, b) => (a.data || '').localeCompare(b.data || ''));
  const tAbertos = trechos.filter(t => t.status !== 'Comprado');
  const locomocao = trechos.reduce((s, t) => s + (t.valor || 0), 0);
  const partes = [
    ['Passagens aéreas', v.parcelamento, 'cartão'],
    ['Hospedagens', v.hospedagens, `${ok.length} reservas · 6× ${brl(v.hospedagens / 6)}`],
    ['Câmbio', v.cambio, 'Wise, Michel + Ariana'],
    ['Locomoção', locomocao, tAbertos.length ? `${tAbertos.length} trechos a definir` : 'tudo comprado'],
  ];
  const total = partes.reduce((s, p) => s + p[1], 0);
  return `
  <section class="card">
    <div class="hero-label">Eurotrip · chegada em Londres <span class="badge accent">${fmtDate(v.chegada)}</span></div>
    <div class="hero-value">${dias > 0 ? `${dias} <span class="unit">dias</span>` : 'Boa viagem!'}</div>
    <div class="hero-sub"><b>${ok.length}</b> de ${v.roteiro.length} cidades reservadas · <b>${noites}</b> noites</div>
    <div class="meter"><div class="meter-fill" style="width:${v.roteiro.length ? ok.length / v.roteiro.length * 100 : 0}%"></div></div>
    <div class="meter-label">${pend.length ? `falta reservar ${pend.map(c => esc(c.cidade)).join(', ')}` : 'hospedagens fechadas'}${tAbertos.length ? ` · ${tAbertos.length} trechos de locomoção a definir` : ''}</div>
  </section>
  <section class="card">
    <h2>Custo total da viagem <small>até agora</small></h2>
    <div class="hero-value mid">${brl(total)}</div>
    <div class="bars">${partes.map(([nome, valor, sub]) => `
      <div class="bar-row">
        <span class="bar-name">${nome} <small class="muted">${sub}</small></span>
        <span class="bar-val">${brl(valor)}<span class="bar-pct">${pct(total ? valor / total : 0, 0)}</span></span>
        <div class="bar-track"><div class="bar-fill" style="width:${total ? valor / total * 100 : 0}%"></div></div>
      </div>`).join('')}</div>
    <p class="legend-note">Reserva no Tesouro Selic: ${brl(v.reserva)}${v.resgatado ? ` (${brl(v.resgatado)} já foi para a Wise)` : ''}. Não entra na soma: é de onde sai o dinheiro.</p>
  </section>
  <section class="card">
    <h2>Hospedagens <small>${v.roteiro.length} cidades</small></h2>
    <div class="list">${v.roteiro.map(cidade).join('')}</div>
  </section>
  ${(v.voos || []).length ? `<section class="card">
    <h2>Voos <small>Latam · ida e volta</small></h2>
    <div class="list">${v.voos.map(f => {
      const pula = /NÃO vamos embarcar/i.test(f.obs || '');
      return `
      <div class="trip ${pula ? 'skip' : ''}">
        <div class="trip-date ${pula ? 'todo' : ''}"><b>${+f.data.slice(8, 10)}</b><span>${MESES_C[+f.data.slice(5, 7) - 1]}</span></div>
        <div class="trip-main">
          <span class="row-title">${esc(f.de)} → ${esc(f.para)}</span>
          <span class="row-sub">${esc(f.voo)} · ${esc(f.saida)} → ${esc(f.chegada)}</span>
          ${f.obs ? `<span class="row-sub">${esc(f.obs)}</span>` : ''}
        </div>
        ${pula ? '<div class="row-side"><span class="badge warn">Não embarcar</span></div>' : ''}
      </div>`; }).join('')}</div>
    ${v.bagagem ? `<p class="legend-note">${esc(v.bagagem)}</p>` : ''}
  </section>` : ''}
  ${transporte.length ? `<section class="card">
    <h2>Transporte nas cidades <small>estimativa para o casal</small></h2>
    <div class="hero-value mid">${moedaT(totalT('EUR'), 'EUR')} <span class="unit">+ ${moedaT(totalT('GBP'), 'GBP')}</span></div>
    <div class="hero-sub">${moedaT(totalT('EUR') / 2, 'EUR')} + ${moedaT(totalT('GBP') / 2, 'GBP')} por pessoa</div>
    <div class="list">${transporte.map(t => `
      <div class="row">
        <div class="row-main">
          <span class="row-title">${esc(t.cidade)}</span>
          <span class="row-sub">${esc(t.inclui || '')}</span>
          ${t.tarifas ? `<span class="row-sub">${esc(t.tarifas)}</span>` : ''}
        </div>
        <div class="row-side"><span class="row-val">${moedaT(t.valor, t.moeda)}</span><span class="row-val small">${moedaT(t.pessoa, t.moeda)} cada</span></div>
      </div>`).join('')}</div>
    <p class="legend-note">Pago lá com o dinheiro da Wise: comprados ${moedaT(saldoT('EUR'), 'EUR')} e ${moedaT(saldoT('GBP'), 'GBP')}. Não entra no custo total, porque o câmbio já está somado.</p>
  </section>` : ''}
  <section class="card">
    <h2>Câmbio <small>Wise</small></h2>
    ${moedas.length ? `<div class="kpis">${moedas.map(x => tile(x.moeda, num(x.valor), `pago ${brl(x.pago)} · média ${num(x.pago / x.valor, 4)}`)).join('')}</div>` : ''}
    <div class="list">${v.compras.map(c => `
      <div class="row">
        <div class="row-main">
          <span class="row-title">${esc(c.moeda)} ${num(c.valor)}</span>
          <span class="row-sub">${fmtDate(c.data)} · ${esc(c.conta || '')} · cotação ${num(c.cotacao, 4)}</span>
        </div>
        <div class="row-side"><span class="row-val">${brl(c.pago)}</span></div>
      </div>`).join('')}</div>
  </section>`;
}

/* --- Metas --- */
function orcamentoPlano(m, p) {
  // A sobra já desconta as despesas, inclusive parcelas. O saldo já descontaria
  // o mínimo da planilha. Usar a sobra evita reservar esse mínimo duas vezes.
  const carteira = Math.max(p.investir, m.resumo.aportes_real || 0);
  const viagens = m.mes >= p.inicio_viagens ? p.viagens : 0;
  const reserva = carteira + p.emergencia + viagens;
  const saldo = Math.round((m.resumo.sobra - reserva) * 100) / 100;
  return { carteira, viagens, saldo, reserva };
}

function mesDoPlano(m, p) {
  const { carteira, viagens, saldo } = orcamentoPlano(m, p);
  const itens = [
    ['Entradas', m.entradas], ['Despesas previstas e lançadas', -m.resumo.saidas],
    [carteira > p.investir ? 'Aporte registrado' : 'Investimentos', -carteira],
    ['Porquinho', -p.emergencia],
  ];
  if (viagens) itens.push(['Próximas viagens', -viagens]);
  return `<dl class="stat-grid">${itens.map(([k, v]) => `<dt>${k}</dt><dd>${brl(v)}</dd>`).join('')}</dl>
    <div class="total-row"><span>${saldo < 0 ? 'Falta para o plano' : 'Sobra prevista'}</span><span class="${sign(saldo)}">${brl(Math.abs(saldo))}</span></div>
    <p class="hero-sub">A projeção muda com os lançamentos. Desconte os gastos que ainda faltam antes de usar a sobra.</p>`;
}

function renderPlano(m, d) {
  const p = d.plano;
  const meses = d.meses.filter(x => x.ano === p.ano);
  const selecionado = meses.find(x => x.chave === m.chave) || meses[0];
  const base = p.investir + p.emergencia;
  const alvoViagens = (13 - p.inicio_viagens) * p.viagens;
  const metas = [
    ['Investimentos', p.alvo_carteira, p.investir, 'o ano todo', 'var(--accent)'],
    ['Porquinho de emergência', p.alvo_emergencia, p.emergencia, 'o ano todo', 'var(--good)'],
    ['Próximas viagens', alvoViagens, p.viagens, 'a partir de maio', 'var(--k4)'],
  ];
  return `<section class="card plan-head num">
    <div>
      <div class="hero-label">Meta para dezembro de ${p.ano}</div>
      <div class="hero-value">${brl(p.alvo_carteira + p.alvo_emergencia + alvoViagens)}</div>
      <div class="hero-sub">Patrimônio desejado nas três reservas</div>
    </div>
    <div>
      <div class="plan-breakdown">${metas.map(([nome, alvo, mensal, quando, cor]) => `
        <div><span><i style="background:${cor}"></i>${nome}</span>
          <strong>${brl(alvo)}</strong><small>${brl(mensal)}/mês ${quando}</small></div>`).join('')}</div>
      <div class="cls-bar" aria-hidden="true">${metas.map(([,alvo,,,cor]) => `<i style="flex:${alvo};background:${cor}"></i>`).join('')}</div>
    </div>
  </section>
  <section class="card plan-steps">
    <h2>Quanto guardar por mês</h2>
    ${[['Janeiro a abril', base, p.antes], ['Maio a dezembro', base + p.viagens, p.depois]].map(([periodo, total, nota]) => `
      <div class="plan-period">
        <div><span>${periodo}</span><strong>${brl(total)}</strong></div>
        <p class="hero-sub">${esc(nota)}</p>
      </div>`).join('')}
    <div class="plan-review"><strong>Primeira revisão em ${fmtDate(p.revisao)}</strong>
      <div class="hero-sub">Conferir o salário recebido, as despesas pendentes e quanto sobrou para a viagem.</div>
    </div>
  </section>
  ${selecionado ? `<section class="card plan-month num">
    <h2><label for="plan-month">Orçamento mensal</label>
      <select id="plan-month">${meses.map(x => `<option value="${x.chave}" ${x === selecionado ? 'selected' : ''}>${esc(x.rotulo)}</option>`).join('')}</select>
    </h2>
    <div id="plan-balance" aria-live="polite">${mesDoPlano(selecionado, p)}</div>
    <button class="mais" data-tab="resumo" data-mes="${d.meses.indexOf(selecionado)}">Ver resumo do mês →</button>
  </section>` : ''}`;
}

function renderMetas(m, d) {
  const plano = d.plano ? renderPlano(m, d) : '';
  if (!d.metas.length) return plano || '<section class="card"><p class="empty">Nenhuma meta cadastrada. Cadastre na aba Metas da planilha.</p></section>';
  return plano + d.metas.map(g => `
  <section class="card">
    <h2>${esc(g.meta)} <small>${g.prazo ? 'até ' + fmtDate(g.prazo) : ''}</small></h2>
    <div class="hero-value mid">${brl(g.guardado)} <span class="unit">de ${brl(g.alvo)}</span></div>
    <div class="progress"><div style="width:${Math.min(100, (g.pct || 0) * 100)}%"></div></div>
    <dl class="stat-grid">
      <dt>Concluído</dt><dd>${pct(g.pct, 0)}</dd>
      <dt>Falta</dt><dd>${brl(g.falta)}</dd>
      ${g.meses ? `<dt>Meses restantes</dt><dd>${g.meses}</dd><dt>Aporte mensal necessário</dt><dd>${brl(g.aporte)}</dd>` : ''}
    </dl>
  </section>`).join('');
}

/* ---------- gráficos ---------- */
function mkChart(id, type, labels, datasets) {
  const el = document.getElementById(id);
  if (!el) return;
  const muted = css('--muted'), grid = css('--grid'), text2 = css('--text-2');
  datasets.forEach(ds => Object.assign(ds, type === 'bar'
    ? { borderRadius: 4, borderSkipped: 'bottom', maxBarThickness: 28, categoryPercentage: .62, barPercentage: .85 }
    : { borderColor: ds.backgroundColor, backgroundColor: 'transparent', borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, pointBackgroundColor: ds.backgroundColor, tension: .25 }));
  charts.push(new Chart(el, {
    type, data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: datasets.length > 1, position: 'bottom', labels: { color: text2, boxWidth: 8, boxHeight: 8, usePointStyle: true, padding: 14 } },
        tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${brl(c.parsed.y)}` } },
      },
      scales: {
        x: { grid: { display: false }, border: { color: grid }, ticks: { color: muted, font: { size: 11 } } },
        y: { beginAtZero: true, grid: { color: grid }, border: { display: false }, ticks: { color: muted, font: { size: 11 }, callback: v => compact(v) } },
      },
    },
  }));
}

function desenhaMapa(v) {
  const el = document.getElementById('mapa');
  if (!el || !window.L) return;
  const map = L.map(el, { scrollWheelZoom: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap', maxZoom: 12 }).addTo(map);
  const cor = css('--accent'), cor2 = css('--warn');
  const pts = [];
  [...(v.trechos || [])].sort((a, b) => (a.data || '').localeCompare(b.data || '')).forEach(t => {
    const a = coordDe(t.de), b = coordDe(t.para);
    if (!a || !b) return;
    const voo = /^voo/i.test(t.meio || ''), extra = /opcional|bate-volta/i.test(`${t.meio} ${t.para}`);
    L.polyline([a, b], { color: extra ? cor2 : cor, weight: 3, opacity: .9, dashArray: voo ? '6 8' : extra ? '2 6' : null })
      .bindTooltip(`${t.de} → ${t.para}<br>${t.distancia || ''} · ${t.duracao || ''}`).addTo(map);
    pts.push(a, b);
  });
  v.roteiro.forEach((c, i) => {
    const p = coordDe(c.cidade);
    if (!p) return;
    L.circleMarker(p, { radius: 7, color: cor, fillColor: cor, fillOpacity: 1, weight: 2 })
      .bindTooltip(`${i + 1}. ${c.cidade}`, { permanent: true, direction: ROTULO[c.cidade] || 'right', className: 'map-label' }).addTo(map);
    pts.push(p);
  });
  const st = coordDe('St. Moritz');
  if ((v.trechos || []).some(t => /St\. Moritz/.test(t.para || ''))) {
    L.circleMarker(st, { radius: 5, color: cor2, fillColor: cor2, fillOpacity: 1 }).bindTooltip('St. Moritz (opcional)', { permanent: true, direction: 'right', className: 'map-label' }).addTo(map);
  }
  if (pts.length) map.fitBounds(pts, { padding: [24, 24] });
  state.maps.push(map);
}

function afterRender(m, d) {
  if (state.tab === 'viagem' && state.vsub === 'roteiro' && d.viagem) desenhaMapa(d.viagem);
  if (state.tab === 'resumo') {
    const ms = d.meses.filter(x => situacao(x) !== 'Previsto');
    mkChart('ch-meses', 'bar', ms.map(x => x.rotulo), [
      { label: 'Entradas', data: ms.map(x => x.entradas), backgroundColor: css('--accent') },
      { label: 'Saídas', data: ms.map(x => x.resumo.saidas), backgroundColor: css('--series-2') },
    ]);
  }
  if (state.tab === 'investir') {
    const ms = d.investimentos.mensal.filter(x => x.patrimonio > 0);
    mkChart('ch-patri', 'bar', ms.map(x => x.rotulo), [{ label: 'Patrimônio', data: ms.map(x => x.patrimonio), backgroundColor: css('--accent') }]);
    const h = d.investimentos.historico;
    if (h.length >= 2) mkChart('ch-hist', 'line', h.map(x => fmtDia(x.data)), [{ label: 'Total', data: h.map(x => x.total), backgroundColor: css('--accent') }]);
  }
}

/* ---------- eventos ---------- */
document.addEventListener('change', e => {
  if (e.target.id !== 'plan-month') return;
  const d = state.dados;
  const idx = d.meses.findIndex(m => m.chave === e.target.value);
  if (idx < 0) return;
  state.mes = idx;
  $('#plan-balance').innerHTML = mesDoPlano(d.meses[idx], d.plano);
  $('.plan-month button').dataset.mes = idx;
  renderMonths();
});

document.addEventListener('click', e => {
  const it = e.target.closest('.rt-item:not(.log)');   // roteiro: abre/fecha a atividade (observação inteira + foto grande)
  if (it && !e.target.closest('a')) {
    const ab = it.classList.toggle('open'), fig = it.querySelector('.rt-foto'), img = fig && fig.querySelector('img');
    if (fig) { fig.hidden = !ab; it.querySelector('.rt-mini').setAttribute('aria-expanded', ab); if (ab && !img.src) img.src = img.dataset.src; }
    return;
  }
  const t = e.target.closest('[data-tab],[data-mes],[data-sub],[data-vsub],[data-vcid],[data-cat]');
  if (!t || !state.dados) return;
  let toTop = false;
  if (t.dataset.tab) { state.tab = t.dataset.tab; toTop = true; }
  if (t.dataset.mes != null) { state.mes = +t.dataset.mes; state.cat = 'Todas'; renderMonths(); toTop = true; }
  if (t.dataset.sub) state.sub = t.dataset.sub;
  if (t.dataset.vsub) { state.vsub = t.dataset.vsub; toTop = true; }
  if (t.dataset.vcid) state.vcid = t.dataset.vcid;
  if (t.dataset.cat) state.cat = t.dataset.cat;
  render(toTop);
});

// foto do roteiro que não carrega: some a miniatura (o texto ocupa a largura) ou a capa vira bloco liso
document.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  const it = img.closest('.rt-item'), capa = img.closest('.rt-capa-img');
  if (it) it.querySelectorAll('.rt-mini, .rt-foto').forEach(x => x.remove());
  else if (capa) { capa.classList.add('sem'); img.remove(); }
}, true);

if (window.Chart) Chart.defaults.font.family = 'Lexend, system-ui, sans-serif';
init();
