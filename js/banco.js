/* Conversa com o Supabase. O resto do site só usa as funções de window.banco. */

window.banco = (() => {
  const { supabaseUrl, supabaseKey } = window.CONFIG || {};
  if (!supabaseUrl || !supabaseKey) return null;

  const sb = window.supabase.createClient(supabaseUrl, supabaseKey);
  const Q = ['paletes', 'refeitos', 'batidas', 'strech'],
    PAGINA = 1000,
    BLOCO = 200;

  /* ----- Erros ----- */

  // O Supabase devolve o erro em vez de lançar; aqui ele vira exceção.
  async function ok(consulta) {
    const { data, error } = await consulta;
    if (error) throw error;
    return data;
  }

  // Quando a regra de acesso barra uma alteração, o banco não dá erro: só não altera nada.
  async function umaLinha(consulta) {
    const linhas = await ok(consulta.select('id'));
    if (!linhas.length) throw Object.assign(new Error('Nenhuma linha alterada'), { code: 'nada_alterado' });
  }

  /* ----- Formato do banco e formato da tela ----- */

  const COLUNAS =
    'id,data,fornecedor,carga,obs,pago_em,' + Q.join() + ',' + Q.map((q) => 'preco_' + q).join();

  const doBanco = (l) => ({
    id: String(l.id),
    data: l.data,
    fornecedor: l.fornecedor,
    carga: l.carga,
    obs: l.obs,
    pagoEm: l.pago_em || '',
    ...Object.fromEntries(Q.map((q) => [q, l[q]])),
    precos: Object.fromEntries(Q.map((q) => [q, Number(l['preco_' + q])])),
  });

  function paraBanco({ pagoEm, ...campos }) {
    if (pagoEm !== undefined) campos.pago_em = pagoEm || null;
    return campos;
  }

  const emBlocos = (ids) =>
    Array.from({ length: Math.ceil(ids.length / BLOCO) }, (_, i) => ids.slice(i * BLOCO, (i + 1) * BLOCO));

  const muda = (id, campos) => umaLinha(sb.from('canhotos').update(campos).eq('id', id));

  return {
    /* ----- Login ----- */

    entrar: (email, password) => ok(sb.auth.signInWithPassword({ email, password })),
    sair: () => sb.auth.signOut({ scope: 'local' }),
    // Avisa com o id do usuário, ou null sem login. O setTimeout é exigência da
    // biblioteca: consultar o banco dentro deste aviso pode travar a sessão.
    aoMudarSessao: (avisar) =>
      sb.auth.onAuthStateChange((_, sessao) => setTimeout(avisar, 0, sessao?.user.id ?? null)),
    papel: async () => (await ok(sb.from('perfis').select('papel').maybeSingle()))?.papel ?? null,

    /* ----- Leitura ----- */

    async canhotos() {
      const tudo = [];
      for (;;) {
        const ultimo = tudo.at(-1)?.id ?? 0;
        const parte = await ok(
          sb
            .from('canhotos')
            .select(COLUNAS)
            .is('excluido_em', null)
            .gt('id', ultimo)
            .order('id')
            .limit(PAGINA),
        );
        tudo.push(...parte);
        if (!parte.length) return tudo.map(doBanco);
      }
    },
    async precos() {
      const l = await ok(sb.from('precos').select(Q.join()).single());
      return Object.fromEntries(Q.map((q) => [q, Number(l[q])]));
    },
    fornecedores: (termo) => ok(sb.rpc('buscar_fornecedores', { termo })),

    // Chama aoMudar quando alguém grava algo e sempre que a conexão volta.
    ouvir(aoMudar) {
      const canal = sb.channel('canhotos');
      for (const table of ['canhotos', 'precos'])
        canal.on('postgres_changes', { event: '*', schema: 'public', table }, aoMudar);
      canal.subscribe((estado) => estado === 'SUBSCRIBED' && aoMudar());
      return () => sb.removeChannel(canal);
    },

    /* ----- Gravação ----- */

    // Os valores do dia são preenchidos pelo próprio banco.
    adicionar: (campos) => umaLinha(sb.from('canhotos').insert(paraBanco(campos))),
    alterar: (id, campos) => muda(id, paraBanco(campos)),
    excluir: (id) => muda(id, { excluido_em: new Date().toISOString() }),
    restaurar: (id) => muda(id, { excluido_em: null }),

    // Devolve os ids que mudaram. Quem já foi pago por outra pessoa fica de fora.
    async darBaixa(ids, data) {
      const feitos = [];
      try {
        for (const bloco of emBlocos(ids)) {
          const l = await ok(
            sb
              .from('canhotos')
              .update({ pago_em: data })
              .in('id', bloco)
              .is('pago_em', null)
              .is('excluido_em', null)
              .select('id'),
          );
          feitos.push(...l.map((x) => String(x.id)));
        }
        return { feitos, falha: null };
      } catch (falha) {
        return { feitos, falha };
      }
    },
    async desfazerBaixa(ids) {
      for (const bloco of emBlocos(ids))
        await ok(sb.from('canhotos').update({ pago_em: null }).in('id', bloco));
    },

    // Troca os valores e, se aplicar, também os dos pendentes. Devolve quantos mudaram.
    alterarValores: (novos, aplicar) =>
      ok(
        sb.rpc('alterar_valores', {
          ...Object.fromEntries(Q.map((q) => ['p_' + q, novos[q]])),
          p_aplicar: aplicar,
        }),
      ),
    // Volta os valores de canhotos específicos, agrupando os que tinham preços iguais.
    async restaurarValores(itens) {
      const grupos = new Map();
      for (const { id, precos } of itens) {
        const k = JSON.stringify(Q.map((q) => precos[q]));
        if (!grupos.has(k)) grupos.set(k, { precos, ids: [] });
        grupos.get(k).ids.push(id);
      }
      for (const { precos, ids } of grupos.values()) {
        const mudanca = Object.fromEntries(Q.map((q) => ['preco_' + q, precos[q]]));
        for (const bloco of emBlocos(ids)) await ok(sb.from('canhotos').update(mudanca).in('id', bloco));
      }
    },
  };
})();
