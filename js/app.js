/* ===== Constantes e utilitários ===== */

const $ = (i) => document.getElementById(i),
  Q = ['paletes', 'refeitos', 'batidas', 'strech'],
  TXT = ['carga', 'fornecedor', 'obs'],
  DT = ['data', 'pagoEm'],
  CAMPOS = [...DT, ...TXT, ...Q];
const PRAZO = 180,
  NOME = { paletes: 'Paletes', refeitos: 'Palete refeito', batidas: 'Carga batida', strech: 'Strechamento' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'),
  brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const iso = (d) =>
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0'),
  hoje = () => iso(new Date());
const br = (s) => (s ? s.split('-').reverse().join('/') : ''),
  lim = (s) =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase(),
  limpo = (s) => s.trim().replace(/\s+/g, ' ').toUpperCase();
const vence = (s) => {
  const [a, m, d] = s.split('-').map(Number);
  return iso(new Date(a, m - 1, d + PRAZO));
};
const valor = (r, p) => Math.round(Q.reduce((t, q) => t + (+r[q] || 0) * (+p?.[q] || 0), 0) * 100) / 100;
const sit = (r) => (r.pagoEm ? 'pago' : 'pend'),
  exp = (r) => sit(r) === 'pend' && vence(r.data) <= hoje();
const FIL = [
  ['pend', 'Pendentes', (r) => sit(r) === 'pend'],
  ['exp', 'Expirados', exp],
  ['pago', 'Pagos e retirados', (r) => sit(r) === 'pago'],
  ['todos', 'Todos', () => true],
];

/* ===== Estado da página ===== */

let regs = [],
  precos = null,
  pronto = false,
  podeEscrever = false,
  podePrecos = false,
  salvando = false,
  fil = 'pend',
  ord = 'data',
  dir = -1,
  maxi = 100,
  ed = null,
  rascunho = null,
  dupOk = '',
  dataMexida = false,
  desfazer = null;
const sel = new Set(),
  linhas = new Map(),
  pega = (id) => regs.find((r) => r.id === id);

/* ===== Formulário: leitura e valor ===== */

const lerForm = () => Object.fromEntries(CAMPOS.map((c) => [c, $(c).value])),
  porForm = (v) => {
    for (const c of CAMPOS) $(c).value = v[c] ?? '';
  };
const precoAtual = () => (ed ? pega(ed.id)?.precos || ed.precos : precos);
const conta = (n) => n + (n === 1 ? ' canhoto' : ' canhotos');
function previa() {
  const f = lerForm();
  $('vCarga').textContent = limpo(f.carga) || '–';
  $('v_fornecedor').textContent = limpo(f.fornecedor) || '–';
  $('vData').textContent = br(f.data) || '–';
  $('vVence').textContent = f.data ? br(vence(f.data)) : '–';
  $('vTotal').textContent = brl(valor(f, precos));
  $('vItens').innerHTML =
    Q.filter((q) => +f[q])
      .map(
        (q) =>
          `<li><span>${esc(+f[q])} × ${NOME[q]}</span><span>${brl(Math.round(+f[q] * (+precos?.[q] || 0) * 100) / 100)}</span></li>`,
      )
      .join('') || '<li><span>Preencha a descarga para ver o cálculo.</span></li>';
}
function recalcula() {
  if (!ed) previa();
  const p = precoAtual();
  for (const q of Q) $('p-' + q).textContent = NOME[q] + (p ? ` (${brl(+p[q])})` : '');
  $('total').textContent = brl(valor(lerForm(), p));
}
function trava() {
  $('salvar').disabled = !pronto || !precos || !podeEscrever || salvando;
  $('excluir').disabled = $('salvar').disabled;
}
function erro(el, t) {
  el.textContent = t || '';
  el.hidden = !t;
}
const porque = (e) =>
  e?.code === 'nada_alterado' || e?.code === '42501'
    ? 'O banco não permitiu a alteração. Recarregue a página e confira seu acesso.'
    : e?.code?.startsWith?.('23') || e?.code?.startsWith?.('22')
      ? 'O banco recusou os dados. Confira os campos preenchidos.'
      : 'Não deu para salvar agora. Confira a conexão e tente de novo.';
let tt;
function avisa(t, des) {
  clearTimeout(tt);
  $('toast').firstElementChild.textContent = t;
  desfazer = des || null;
  $('desfaz').hidden = !des;
  $('toast').hidden = false;
  tt = setTimeout(() => ($('toast').hidden = true), des ? 10000 : 5000);
}

/* ===== Lista e resumo ===== */

function lista() {
  const f = FIL.find((x) => x[0] === fil)[2],
    b = lim($('busca').value).split(/\s+/).filter(Boolean);
  return regs
    .filter((r) => f(r) && b.every((p) => r._b.includes(p)))
    .sort((x, y) => {
      const k = (r) => (ord === 'valor' ? r._v : r[ord] || '');
      const a = k(x),
        c = k(y);
      return (a < c ? -1 : a > c ? 1 : x.carga < y.carga ? -1 : 1) * dir;
    });
}
const gasto = (r) => {
  const [a, m, d] = r.data.split('-').map(Number);
  return Math.max(
    3,
    Math.min(
      100,
      Math.round(((new Date().setHours(0, 0, 0, 0) - new Date(a, m - 1, d)) / 864e5 / PRAZO) * 100),
    ),
  );
};
function linhaHTML(r) {
  const s = sit(r),
    e = exp(r);
  const t =
    s === 'pend'
      ? `<span class="tag ${e ? 'exp' : 'pend'}">${e ? 'Expirado' : 'Pendente'}</span><small>${e ? 'Venceu' : 'Vence'} em ${br(vence(r.data))}</small><i class="pz${e ? ' fim' : ''}"><i style="width:${gasto(r)}%"></i></i>`
      : `<span class="tag pago">Pago e retirado</span><small>Em ${br(r.pagoEm)}</small>`;
  const q = Q.filter((k) => r[k])
    .map(
      (k) =>
        r[k] + ' ' + { paletes: 'paletes', refeitos: 'refeitos', batidas: 'batidas', strech: 'strech.' }[k],
    )
    .join(', ');
  return `<td class="ck">${s === 'pago' ? '' : `<label><input type="checkbox" data-c="${esc(r.id)}" aria-label="Selecionar carga ${esc(r.carga)}"></label>`}</td><td class="f"><span class="av a${[...r.fornecedor].reduce((t, c) => t + c.charCodeAt(0), 0) % 3}" aria-hidden="true">${esc(
    r.fornecedor
      .replace(/[^A-Z0-9 ]/gi, '')
      .split(' ')
      .slice(0, 2)
      .map((p) => p[0] || '')
      .join(''),
  )}</span>${esc(r.fornecedor)}<small>Carga ${esc(r.carga)}</small>${r.obs ? `<small>${esc(r.obs)}</small>` : ''}</td><td class="n">${br(r.data)}</td><td class="n v">${brl(r._v)}<small style="white-space:normal;font-weight:400">${q}</small></td><td>${t}</td><td class="ed">${podeEscrever ? `${s === 'pend' ? `<button class="y" data-b="${esc(r.id)}" aria-label="Dar baixa na carga ${esc(r.carga)}">Dar baixa</button>` : ''}<button data-e="${esc(r.id)}" aria-label="Editar carga ${esc(r.carga)}" title="Editar"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/></svg></button>` : ''}</td>`;
}
function pinta() {
  if (!pronto) return;
  const L = lista(),
    pend = regs.filter((r) => sit(r) === 'pend'),
    soma = (a) => a.reduce((t, r) => t + r._v, 0);
  const ex = pend.filter(exp),
    pg = regs.filter((r) => r.pagoEm),
    tp = soma(pend),
    te = soma(ex);
  $('kReceber').textContent = brl(tp);
  $('kExp').textContent = brl(te);
  $('kExpN').textContent = conta(ex.length);
  $('kPrazo').textContent = brl(tp - te);
  $('kPrazoN').textContent = conta(pend.length - ex.length);
  $('kPago').textContent = `${brl(soma(pg))} já recebidos em ${conta(pg.length)}`;
  {
    const p = tp ? (te / tp) * 100 : 0;
    $('arco').setAttribute('stroke-dasharray', `${p} 100`);
    $('arcoN').textContent = Math.round(p) + '%';
  }
  const G = {};
  for (const r of pend) G[r.fornecedor] = (G[r.fornecedor] || 0) + r._v;
  const top = Object.entries(G)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5),
    th =
      top
        .map(
          ([n, v]) =>
            `<button data-n="${esc(n)}"><span>${esc(n)}</span><b>${brl(v)}</b><i style="width:${(v / top[0][1]) * 100}%"></i></button>`,
        )
        .join('') || '<p>Nenhum valor pendente.</p>';
  if ($('top')._h !== th) $('top').innerHTML = $('top')._h = th;
  for (const [k, n, f] of FIL) {
    const b = $('f-' + k);
    b.innerHTML = `${n} <b>${regs.filter(f).length}</b>`;
    b.setAttribute('aria-pressed', k === fil);
  }
  for (const id of sel) {
    const r = pega(id);
    if (!r || sit(r) === 'pago') sel.delete(id);
  }
  const vis = L.slice(0, maxi),
    quer = vis.map((r) => {
      let l = linhas.get(r.id);
      const h = linhaHTML(r);
      if (!l) {
        l = { tr: document.createElement('tr') };
        linhas.set(r.id, l);
      }
      if (l.h !== h) {
        l.h = h;
        l.tr.innerHTML = h;
      }
      const c = l.tr.querySelector('[data-c]');
      if (c) c.checked = sel.has(r.id);
      l.tr.className = sel.has(r.id) ? 'sel' : '';
      return l.tr;
    });
  const cor = $('corpo');
  if (quer.length !== cor.children.length || quer.some((t, i) => cor.children[i] !== t)) {
    const a = document.activeElement,
      k = cor.contains(a) && a;
    cor.replaceChildren(...quer);
    if (k && k.isConnected) k.focus({ preventScroll: true });
  }
  $('tab').hidden = !L.length;
  $('mais').hidden = L.length <= maxi;
  $('vazio').hidden = !!L.length;
  $('resumo').textContent = L.length
    ? `${L.length} ${L.length === 1 ? 'canhoto' : 'canhotos'} na lista, somando ${brl(soma(L))}`
    : '';
  $('vazio').textContent =
    !regs.length && !podeEscrever
      ? 'Seu acesso ainda não permite ver os canhotos. Peça ao responsável para convidar você como editor.'
      : !regs.length
        ? 'Nenhum canhoto cadastrado ainda. Abra a tela Adicionar canhoto para fazer o primeiro cadastro.'
        : $('busca').value
          ? 'Nada encontrado para essa busca nesta situação. Tente em Todos.'
          : 'Nenhum canhoto nesta situação.';
  for (const b of document.querySelectorAll('[data-s]'))
    b.parentNode.setAttribute(
      'aria-sort',
      b.dataset.s === ord ? (dir > 0 ? 'ascending' : 'descending') : 'none',
    );
  const sv = L.filter((r) => sit(r) !== 'pago'),
    ns = sv.filter((r) => sel.has(r.id)).length;
  $('todos').checked = !!ns && ns === sv.length;
  $('todos').indeterminate = !!ns && ns < sv.length;
  $('todos').disabled = !podeEscrever;
  const S = [...sel].map(pega);
  $('sel').hidden = !S.length || !podeEscrever;
  $('selTxt').textContent =
    `${S.length} ${S.length === 1 ? 'selecionado' : 'selecionados'}, ${brl(soma(S.filter((r) => !r.pagoEm)))} a receber`;
}

/* ===== Eventos da lista ===== */

const chipsHTML = FIL.map(
  ([k, n]) => `<button id="f-${k}" data-f="${k}" aria-pressed="${k === fil}">${n}</button>`,
).join('');
$('chips').innerHTML = chipsHTML;
$('chips').onclick = (e) => {
  const f = e.target.closest('button')?.dataset.f;
  if (f) {
    fil = f;
    maxi = 100;
    sel.clear();
    pinta();
  }
};
$('busca').oninput = () => {
  maxi = 100;
  pinta();
};
$('mais').onclick = () => {
  maxi += 100;
  pinta();
};
$('tab').tHead.onclick = (e) => {
  const s = e.target.dataset.s;
  if (s) {
    dir = s === ord ? -dir : s === 'data' || s === 'valor' ? -1 : 1;
    ord = s;
    pinta();
  }
};
$('todos').onchange = (e) => {
  for (const r of lista()) if (sit(r) !== 'pago') e.target.checked ? sel.add(r.id) : sel.delete(r.id);
  pinta();
};
$('corpo').addEventListener('change', (e) => {
  const c = e.target.dataset.c;
  if (c) {
    e.target.checked ? sel.add(c) : sel.delete(c);
    pinta();
  }
});
$('corpo').addEventListener('click', (e) => {
  const { e: x, b } = e.target.closest('button')?.dataset || {};
  if (x) edita(x);
  if (b) {
    sel.clear();
    sel.add(b);
    pinta();
    abreBaixa();
  }
});
$('limpa').onclick = () => {
  sel.clear();
  pinta();
};

/* ===== Cadastro e edição ===== */

function modo() {
  const x = !!ed;
  // Na edição, o canhoto mantém os preços do dia em que foi cadastrado.
  $('abrePrecos2').hidden = x || !podePrecos;
  $('salvar').textContent = x ? 'Salvar' : 'Adicionar';
  for (const i of ['baixa', 'cancelar', 'excluir']) $(i).hidden = !x;
  $('excluir').textContent = 'Excluir';
  dupOk = '';
  erro($('fmsg'));
  recalcula();
  trava();
}
function novo(v) {
  ed = null;
  porForm(v || { data: hoje() });
  dataMexida = !!v && v.data !== hoje();
  modo();
}
function edita(id) {
  const r = pega(id);
  if (!r) return;
  if (!ed) rascunho = lerForm();
  ed = {
    id,
    precos: r.precos,
    antes: Object.fromEntries(CAMPOS.map((c) => [c, r[c] ?? (Q.includes(c) ? 0 : '')])),
  };
  porForm(ed.antes);
  modo();
  abreEd();
}
function abreEd() {
  $('dEd').append($('form'));
  if (!$('dEd').open) $('dEd').showModal();
}
function sai() {
  $('casa').append($('form'));
  if ($('dEd').open) $('dEd').close();
  const v = rascunho;
  rascunho = null;
  novo(v);
}
$('cancelar').onclick = sai;
$('dEd').addEventListener('cancel', (e) => {
  e.preventDefault();
  if (!salvando) sai();
});
$('data').addEventListener('change', () => (dataMexida = true));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (!ed && !dataMexida) $('data').value = hoje();
    pinta();
  }
});
$('form').addEventListener('input', () => {
  recalcula();
  if (dupOk && dupOk !== $('carga').value.trim()) {
    dupOk = '';
    erro($('fmsg'));
  } else if (!dupOk) erro($('fmsg'));
});
// Sugestões vêm do banco enquanto a pessoa digita.
let esperaForn,
  pedidoForn = 0;
$('fornecedor').addEventListener('input', () => {
  clearTimeout(esperaForn);
  const termo = limpo(lim($('fornecedor').value)),
    pedido = ++pedidoForn;
  if (termo.length < 2) {
    $('lf').textContent = '';
    return;
  }
  esperaForn = setTimeout(async () => {
    try {
      const nomes = await banco.fornecedores(termo);
      if (pedido === pedidoForn) $('lf').innerHTML = nomes.map((n) => `<option value="${esc(n)}">`).join('');
    } catch {
      // Sem sugestões, o campo continua aceitando o nome digitado.
    }
  }, 200);
});
$('form').onsubmit = async (e) => {
  e.preventDefault();
  if ($('salvar').disabled) return;
  const m = $('fmsg');
  if (!ed && !dataMexida) $('data').value = hoje();
  const f = lerForm(),
    v = {};
  for (const c of DT) v[c] = f[c];
  for (const c of TXT) v[c] = limpo(f[c]);
  for (const q of Q) v[q] = f[q] === '' ? 0 : Number(f[q]);
  const falta = (i, t) => {
    erro(m, t);
    $(i).focus();
  };
  if (!v.data) return falta('data', 'Informe a data.');
  if (v.data > hoje()) return falta('data', 'A data não pode ser no futuro.');
  if (!v.carga) return falta('carga', 'Informe o número da carga.');
  if (!v.fornecedor) return falta('fornecedor', 'Informe o fornecedor.');
  for (const q of Q)
    if ($(q).validity.badInput || !Number.isInteger(v[q]) || v[q] < 0)
      return falta(q, 'Use um número inteiro em ' + NOME[q].toLowerCase() + '.');
  if (!Q.some((q) => v[q])) return falta('paletes', 'Informe a quantidade de paletes ou de retrabalho.');
  if (ed) {
    if (v.pagoEm > hoje()) return falta('pagoEm', 'A data não pode ser no futuro.');
  }
  const dp = regs.find((r) => r.carga === v.carga && r.id !== ed?.id);
  if (dp && dupOk !== v.carga) {
    dupOk = v.carga;
    return erro(
      m,
      `A carga ${v.carga} já está cadastrada (${dp.fornecedor}, ${br(dp.data)}). Toque de novo no botão para salvar mesmo assim.`,
    );
  }
  salvando = true;
  trava();
  erro(m);
  try {
    if (ed) {
      const mud = {};
      for (const c of CAMPOS) if (v[c] !== ed.antes[c]) mud[c] = v[c];
      if (Object.keys(mud).length) await banco.alterar(ed.id, mud);
      await carrega();
      sai();
      avisa('Alterações salvas.');
    } else {
      await banco.adicionar(v);
      await carrega();
      novo();
      $('carga').focus({ preventScroll: true });
      avisa('Canhoto adicionado. Carga ' + v.carga + '.');
    }
  } catch (x) {
    erro(m, porque(x));
  } finally {
    salvando = false;
    trava();
  }
};
$('excluir').onclick = async () => {
  const b = $('excluir');
  if (b.textContent === 'Excluir') {
    b.textContent = 'Confirmar exclusão';
    return;
  }
  const id = ed.id;
  salvando = true;
  trava();
  try {
    await banco.excluir(id);
    await carrega();
    sai();
    avisa('Canhoto excluído.', () => banco.restaurar(id));
  } catch (x) {
    erro($('fmsg'), porque(x));
  } finally {
    salvando = false;
    trava();
  }
};
$('desfaz').onclick = async () => {
  const f = desfazer;
  $('toast').hidden = true;
  if (f)
    try {
      await f();
      await carrega();
      avisa('Desfeito.');
    } catch (x) {
      avisa(porque(x));
    }
};

/* ===== Dar baixa ===== */

// Guarda o que a janela mostrou: a lista pode mudar enquanto ela está aberta.
let aBaixar = [];
function abreBaixa(v) {
  const S = [...sel].map(pega).filter(Boolean);
  if (!S.length) return;
  aBaixar = S.map((r) => r.id);
  $('bLista').innerHTML = S.map(
    (r) => `<li><span>${esc(r.fornecedor)}<br>Carga ${esc(r.carga)}</span><b class="n">${brl(r._v)}</b></li>`,
  ).join('');
  const fornecedores = new Set(S.map((r) => r.fornecedor));
  erro(
    $('bAviso'),
    fornecedores.size > 1 ? 'Os canhotos são de fornecedores diferentes. Confira antes de entregar.' : '',
  );
  $('dbt').textContent = 'Receber ' + brl(S.filter((r) => !r.pagoEm).reduce((t, r) => t + r._v, 0));
  $('bData').value = v?.bData || hoje();
  erro($('bErro'));
  if (!$('dBaixa').open) $('dBaixa').showModal();
}
$('darBaixa').onclick = () => abreBaixa();
for (const b of document.querySelectorAll('[data-fecha]')) b.onclick = () => b.closest('dialog').close();
$('fBaixa').onsubmit = async (e) => {
  e.preventDefault();
  const d = $('bData').value;
  if (d > hoje()) return erro($('bErro'), 'A data não pode ser no futuro.');
  $('bOk').disabled = true;
  const ids = aBaixar,
    { feitos, falha } = await banco.darBaixa(ids, d);
  for (const id of feitos) sel.delete(id);
  await carrega();
  $('bOk').disabled = false;
  if (falha) {
    abreBaixa({ bData: d });
    erro($('bErro'), `${feitos.length} salvos, ${ids.length - feitos.length} faltando. ${porque(falha)}`);
    return;
  }
  sel.clear();
  $('dBaixa').close();
  pinta();
  const resto = ids.length - feitos.length,
    texto = feitos.length === 1 ? 'Baixa registrada.' : `Baixa registrada em ${feitos.length} canhotos.`;
  avisa(
    resto
      ? `${texto} ${conta(resto)} já não estava${resto > 1 ? 'm' : ''} pendente${resto > 1 ? 's' : ''}.`
      : texto,
    feitos.length ? () => banco.desfazerBaixa(feitos) : null,
  );
};

/* ===== Valores cobrados ===== */

const pendentes = () => regs.filter((r) => sit(r) === 'pend');
const lerPrecos = () => Object.fromEntries(Q.map((q) => [q, Number($('v-' + q).value)]));

// Mostra quanto o total a receber muda se os novos valores forem aplicados aos pendentes.
function mostraEfeito() {
  const novos = lerPrecos(),
    P = pendentes(),
    antes = P.reduce((t, r) => t + r._v, 0),
    depois = P.reduce((t, r) => t + valor(r, novos), 0);
  $('pEfeito').textContent = $('pAplica').checked
    ? `O total a receber passa de ${brl(antes)} para ${brl(depois)}.`
    : 'Os canhotos já cadastrados continuam com o valor atual.';
}

$('abrePrecos').onclick = $('abrePrecos2').onclick = () => {
  if (!precos || !pronto) return avisa('Os dados ainda estão carregando. Tente de novo em instantes.');
  for (const q of Q) $('v-' + q).value = precos[q];
  const n = pendentes().length;
  $('pAplica').checked = false;
  $('pAplica').disabled = !n;
  $('pAplicaTxt').textContent = `Aplicar também aos pendentes já cadastrados (${n})`;
  mostraEfeito();
  erro($('pErro'));
  $('dPrecos').showModal();
};
$('fPrecos').addEventListener('input', mostraEfeito);
$('dPrecos').addEventListener('cancel', (e) => {
  if ($('pOk').disabled) e.preventDefault();
});
$('fPrecos').onsubmit = async (e) => {
  e.preventDefault();
  if ($('pOk').disabled) return;
  const novos = lerPrecos(),
    antigos = { ...precos },
    aplicar = $('pAplica').checked,
    itens = aplicar
      ? pendentes()
          .filter((r) => Q.some((q) => r.precos[q] !== novos[q]))
          .map((r) => ({ id: r.id, precos: r.precos }))
      : [];
  const trocaBotoes = (x) => {
    for (const b of $('fPrecos').querySelectorAll('button, input')) b.disabled = x;
    $('pOk').textContent = x ? 'Salvando…' : 'Salvar valores';
  };
  trocaBotoes(true);
  try {
    const n = await banco.alterarValores(novos, aplicar);
    await carrega();
    $('dPrecos').close();
    avisa(n ? `Valores atualizados em ${conta(n)}.` : 'Valores atualizados.', async () => {
      await banco.alterarValores(antigos, false);
      await banco.restaurarValores(itens);
    });
  } catch (x) {
    erro($('pErro'), porque(x));
  } finally {
    trocaBotoes(false);
  }
};

/* ===== Telas e tema ===== */

const tela = () => {
  const c = location.hash === '#cadastro';
  $('t-cadastro').hidden = !c;
  $('t-canhotos').hidden = c;
  $('n-cadastro').toggleAttribute('data-on', c);
  $('n-canhotos').toggleAttribute('data-on', !c);
  for (const [i, o] of [
    ['n-cadastro', c],
    ['n-canhotos', !c],
  ])
    o ? $(i).setAttribute('aria-current', 'page') : $(i).removeAttribute('aria-current');
  document.body.classList.toggle('cad', c);
};
addEventListener('hashchange', () => {
  tela();
  scrollTo(0, 0);
});
tela();
$('top').onclick = (e) => {
  const n = e.target.closest('button')?.dataset.n;
  if (n) {
    fil = 'pend';
    maxi = 100;
    sel.clear();
    $('busca').value = n;
    pinta();
    $('busca').scrollIntoView({ block: 'center' });
  }
};
{
  const R = document.documentElement,
    mq = matchMedia('(prefers-color-scheme:dark)');
  let esc_;
  try {
    esc_ = localStorage.getItem('tema');
  } catch {}
  const tema = () => {
    const d = (esc_ || (mq.matches ? 'dark' : 'light')) === 'dark';
    if (R.dataset.tema !== (d ? 'dark' : 'light')) R.dataset.tema = d ? 'dark' : 'light';
    $('tema').setAttribute('aria-checked', d);
    $('temaTxt').textContent = d ? 'Modo escuro' : 'Modo claro';
  };
  $('tema').onclick = () => {
    esc_ = R.dataset.tema === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('tema', esc_);
    } catch {}
    tema();
  };
  mq.addEventListener('change', tema);
  tema();
}

/* ===== Print da tela ===== */

{
  let lib,
    fonte,
    fazendo = false,
    blob = null,
    url = '';
  const carrega = () =>
    (lib ??= new Promise((ok, no) => {
      const e = document.createElement('script');
      e.src = 'lib/html-to-image.js';
      e.onload = ok;
      e.onerror = () => {
        lib = null;
        e.remove();
        no();
      };
      document.head.append(e);
    }));
  async function foto(menuPronto) {
    for (const i of document.querySelectorAll('input[type=checkbox]'))
      i.toggleAttribute('checked', i.checked);
    await carrega();
    fonte ??= await fetch('css/fonte.css')
      .then((r) => {
        if (!r.ok) throw 0;
        return r.text();
      })
      .catch(() => '');
    const W = document.documentElement.clientWidth,
      H = innerHeight,
      k = Math.max(2, Math.min(3, devicePixelRatio || 1)),
      c = document.createElement('canvas');
    c.width = W * k;
    c.height = H * k;
    const x = c.getContext('2d');
    x.scale(k, k);
    let topo;
    x.fillStyle = getComputedStyle(document.body).backgroundColor;
    x.fillRect(0, 0, W, H);
    for (const el of [document.querySelector('header'), document.querySelector('main'), $('sel')]) {
      const b = el.getBoundingClientRect();
      if (!b.width || b.bottom <= 0 || b.top >= H) continue;
      const o = {
        width: W,
        height: H,
        pixelRatio: k,
        skipAutoScale: true,
        fontEmbedCSS:
          fonte + 'input::placeholder{color:#7d89a6!important;-webkit-text-fill-color:#7d89a6!important}',
        style: {
          position: 'static',
          margin: '0',
          boxSizing: 'border-box',
          width: b.width + 'px',
          maxWidth: 'none',
          height: b.height + 'px',
          transformOrigin: '0 0',
          transform: `translate(${b.left}px,${b.top}px)`,
        },
      };
      await htmlToImage.toCanvas(el, o);
      const im = await htmlToImage.toCanvas(el, o);
      if (el.tagName === 'HEADER') {
        topo = im;
        menuPronto();
      } else {
        x.drawImage(im, 0, 0, W, H);
        if (el.tagName === 'MAIN') x.drawImage(topo, 0, 0, W, H);
      }
    }
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no()), 'image/png'));
  }
  $('print').onclick = async () => {
    const b = $('print'),
      t = b.lastElementChild;
    if (fazendo) return;
    fazendo = true;
    b.blur();
    try {
      blob = await foto(() => {
        b.disabled = true;
        t.textContent = 'Gerando…';
      });
      URL.revokeObjectURL(url);
      $('pImg').src = url = URL.createObjectURL(blob);
      erro($('pMsg'));
      $('dPrint').showModal();
    } catch {
      avisa('Não deu para gerar o print. Tente de novo.');
    } finally {
      fazendo = b.disabled = false;
      t.textContent = 'Tirar print';
    }
  };
  $('pCopia').onclick = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      erro($('pMsg'), 'Imagem copiada.');
    } catch {
      erro(
        $('pMsg'),
        'O navegador não permitiu copiar. Clique com o botão direito na imagem e escolha Copiar imagem.',
      );
    }
  };
  $('pBaixa').onclick = () => {
    const d = new Date(),
      hora = String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0'),
      a = document.createElement('a');
    a.href = url;
    a.download = `canhotos-${hoje()}-${hora}.png`;
    a.click();
    erro($('pMsg'), 'Imagem enviada para seus downloads.');
  };
}

/* ===== Dados do banco ===== */

const comDerivados = (r) => ({
  ...r,
  _v: valor(r, r.precos),
  _b: lim([r.fornecedor, r.carga, r.obs].join(' ')),
});

// Lê tudo de novo. Se várias leituras se cruzarem, vale a mais recente.
let leitura = 0;
async function carrega() {
  const minha = ++leitura;
  try {
    const [canhotos, valores] = await Promise.all([banco.canhotos(), banco.precos()]);
    if (minha !== leitura) return;
    regs = canhotos.map(comDerivados);
    precos = valores;
    pronto = true;
  } catch {
    if (minha !== leitura) return;
    trava();
    pinta();
    $('resumo').textContent = pronto
      ? 'Sem resposta do servidor. A lista pode estar desatualizada.'
      : 'Ainda não foi possível carregar os dados. Confira a conexão e recarregue a página.';
    return;
  }
  if (ed && !pega(ed.id) && !salvando) {
    sai();
    avisa('Este canhoto foi excluído por outra pessoa.');
  }
  trava();
  recalcula();
  pinta();
}

let esperaLeitura;
const carregaLogo = () => {
  clearTimeout(esperaLeitura);
  esperaLeitura = setTimeout(() => usuario && carrega(), 250);
};
document.addEventListener('visibilitychange', () => !document.hidden && carregaLogo());
addEventListener('online', carregaLogo);

/* ===== Login ===== */

let usuario, // indefinido até a primeira resposta do login; null = ninguém entrou
  paraDeOuvir = null;

function mostraLogin(aviso) {
  document.body.classList.add('fora');
  $('t-login').hidden = false;
  $('fLogin').hidden = false;
  $('semAcesso').hidden = true;
  erro($('lErro'), aviso);
}

// Tira da tela e da memória tudo o que veio do banco.
function limpaDados() {
  leitura++;
  paraDeOuvir?.();
  paraDeOuvir = null;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  $('casa').append($('form'));
  regs = [];
  precos = rascunho = desfazer = null;
  pronto = podeEscrever = podePrecos = false;
  sel.clear();
  linhas.clear();
  $('toast').hidden = $('sel').hidden = $('tab').hidden = true;
  $('corpo').textContent = $('top').textContent = $('lf').textContent = $('busca').value = '';
  $('top')._h = null;
  $('resumo').textContent = 'Carregando os canhotos…';
  novo();
}

async function entrou(id) {
  if (id === usuario) return;
  usuario = id;
  limpaDados();
  if (!id) return mostraLogin();
  let papel;
  try {
    papel = await banco.papel();
  } catch {
    if (usuario !== id) return;
    usuario = null;
    return mostraLogin('Não deu para conferir seu acesso. Recarregue a página.');
  }
  if (usuario !== id) return;
  if (!papel) {
    mostraLogin();
    $('fLogin').hidden = true;
    $('semAcesso').hidden = false;
    return;
  }
  podeEscrever = true;
  podePrecos = papel === 'admin';
  $('abrePrecos').hidden = !podePrecos;
  $('t-login').hidden = true;
  document.body.classList.remove('fora');
  modo();
  carrega();
  paraDeOuvir = banco.ouvir(carregaLogo);
}

$('fLogin').onsubmit = async (e) => {
  e.preventDefault();
  $('lEntrar').disabled = true;
  erro($('lErro'));
  try {
    await banco.entrar($('lEmail').value.trim(), $('lSenha').value);
    $('lSenha').value = '';
  } catch (x) {
    erro(
      $('lErro'),
      x?.code === 'invalid_credentials'
        ? 'E-mail ou senha incorretos.'
        : x?.status === 429
          ? 'Muitas tentativas seguidas. Espere um pouco e tente de novo.'
          : 'Não deu para entrar agora. Confira a conexão e tente de novo.',
    );
  } finally {
    $('lEntrar').disabled = false;
  }
};
$('sair').onclick = $('sair2').onclick = () => banco.sair();

novo();
if (banco) banco.aoMudarSessao(entrou);
else {
  mostraLogin('Falta preencher o endereço e a chave do Supabase no arquivo js/config.js.');
  $('lEntrar').disabled = true;
}
