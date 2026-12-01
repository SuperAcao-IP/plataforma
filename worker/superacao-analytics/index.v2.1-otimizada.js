/* Worker "superacao-analytics" · versão 2.1 OTIMIZADA (PROPOSTA: ainda não publicada).
   Mesma resposta da versão 2 (index.js), mas lendo a tabela `eventos` só 2 vezes por chamada ao /dash (a v2 lê 11 vezes, a v1 lê 5).
   Veja o README (seção "Custo no D1") e o teste de equivalência comparar-versoes.js.

   (texto da v2 abaixo)
   Worker "superacao-analytics" · versão 2
   Diferença para a versão em produção (index.v1-producao.js): só o /dash cresceu, de forma retrocompatível.
   Todos os campos antigos continuam iguais; a resposta ganha campos novos que o painel usa quando existem:
     versao: 2
     origem_cursos   [{fonte, cliques}]   TODOS os cliques em curso do período, por origem (sem a preparação para o trabalho)
     origem_vagas    [{fonte, cliques}]   TODOS os cliques em vaga do período, por origem
     preparacao      [{item, cliques}]    os 4 passos da preparação (todos os cliques)
     preparacao_total                      soma da preparação
     manual_itens    [{item, cliques}]    cliques em cursos de origem "manual", por curso (até 500), para o painel
                                           reclassificar os cliques antigos pela origem verdadeira
     sem_municipio   {cursos, vagas}      cliques sem município identificado (não entram em nenhum bloco)
     filtro_cidades  true|false           true quando ?cidades= foi aplicado aos rankings
   Parâmetro novo (opcional): ?cidades=A,B,C  → os rankings "cursos" e "vagas" passam a contar só os cliques feitos com
   uma dessas cidades escolhidas (as do bloco). Os totais, as origens e a preparação continuam do portal inteiro.
   Cliques sem cidade nunca são atribuídos a nenhuma cidade. Rankings: 30 itens (sem filtro) ou 200 (com filtro). */

const ORIGENS = new Set(['https://superacao-ip.github.io']);

const EVENTOS = new Set([
  'visitou', 'selecionou_municipio', 'abriu_mapa', 'selecionou_area',
  'viu_resultados', 'busca_sem_resultado', 'clique_curso', 'clique_vaga',
  'viu_aviso_senac', 'prosseguiu_curso_pago', 'clique_whatsapp', 'cadastro_manual',
  // novos
  'clique_pin_vaga', 'clique_pin_escola', 'clique_pin_servico', 'clique_pin_computador',
  'cadastro_curso', 'cadastro_vaga'
]);

/* origens que o js/analytics.js envia; qualquer outro valor vira "nao_identificada" nos totais por origem */
const FONTES_CURSO = new Set(['evg', 'sebrae', 'bradesco', 'trampolim', 'senac', 'senai', 'ifmg', 'mundi', 'aprendamais', 'spme', 'manual']);
const FONTES_VAGA = new Set(['robo', 'trampolim', 'spme', 'planilha', 'manual']);

const cors = (origin) => ({
  'Access-Control-Allow-Origin': ORIGENS.has(origin) ? origin : 'https://superacao-ip.github.io',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
});

const txt = (v, max) =>
  (typeof v === 'string' && v.trim()) ? v.trim().slice(0, max) : null;

/* junta linhas {fonte, cliques} na lista de origens conhecidas; o resto soma em "nao_identificada" */
function porOrigem(linhas, conhecidas) {
  const m = {};
  for (const l of linhas) {
    const f = conhecidas.has(l.fonte) ? l.fonte : 'nao_identificada';
    m[f] = (m[f] || 0) + (l.cliques || 0);
  }
  return Object.entries(m).map(([fonte, cliques]) => ({ fonte, cliques })).sort((a, b) => b.cliques - a.cliques);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const h = cors(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: h });
    }

    if (url.pathname === '/ev' && request.method === 'POST') {
      if (!ORIGENS.has(origin)) {
        return new Response('origem nao permitida', { status: 403, headers: h });
      }

      const bruto = await request.text();
      if (bruto.length > 2000) {
        return new Response('payload grande demais', { status: 413, headers: h });
      }

      let d;
      try { d = JSON.parse(bruto); }
      catch { return new Response('json invalido', { status: 400, headers: h }); }

      const ev = txt(d.ev, 40);
      if (!ev || !EVENTOS.has(ev)) {
        return new Response('evento invalido', { status: 400, headers: h });
      }

      await env.DB.prepare(
        `INSERT INTO eventos
           (ts, ev, cidade, area, fonte, item, n, sid, dispositivo, uf_ip, cidade_ip)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        Date.now(),
        ev,
        txt(d.cidade, 80),
        txt(d.area, 80),
        txt(d.fonte, 30),
        txt(d.item, 200),
        Number.isFinite(d.n) ? Math.trunc(d.n) : null,
        txt(d.sid, 40),
        txt(d.dispositivo, 20),
        request.cf?.regionCode ?? null,
        request.cf?.city ?? null
      ).run();

      return new Response(null, { status: 204, headers: h });
    }

    if (url.pathname === '/dash' && request.method === 'GET') {
      if (url.searchParams.get('k') !== env.PAINEL_CHAVE) {
        return new Response('nao autorizado', { status: 401, headers: h });
      }
      const dias = Math.min(parseInt(url.searchParams.get('dias') || '30', 10) || 30, 365);
      const desde = Date.now() - dias * 86400000;
      const q = (sql) => env.DB.prepare(sql).bind(desde).all();

      // Filtro opcional por cidades (o painel manda as cidades do bloco escolhido): ?cidades=Barueri,Campinas,...
      // Vale só para os rankings de cursos e vagas. Totais, origens e preparação continuam do portal inteiro.
      const cidadesFiltro = new Set(
        (url.searchParams.get('cidades') || '').split(',').map((s) => s.trim().slice(0, 80)).filter(Boolean).slice(0, 60));
      const filtrando = cidadesFiltro.size > 0;
      const limite = filtrando ? 200 : 30;

      // SÓ 2 LEITURAS DA TABELA (a v2 fazia 11): os totais por evento e UM agrupamento de tudo o que o painel precisa;
      // o resto é somado aqui, em JavaScript. O texto das cidades nunca entra no SQL.
      const [resumo, grupos] = await Promise.all([
        q(`SELECT ev, COUNT(*) total, COUNT(DISTINCT sid) sessoes
             FROM eventos WHERE ts >= ? GROUP BY ev ORDER BY total DESC`),
        q(`SELECT ev, cidade, fonte, item,
                  CASE WHEN ev = 'busca_sem_resultado' THEN area END area,
                  COUNT(*) n
             FROM eventos
            WHERE ts >= ? AND ev IN ('selecionou_municipio', 'busca_sem_resultado', 'clique_curso', 'clique_vaga')
            GROUP BY ev, cidade, fonte, item, CASE WHEN ev = 'busca_sem_resultado' THEN area END`)
      ]);

      const G = grupos.results;
      const semCidade = (c) => c == null || String(c).replace(/^ +| +$/g, '') === '';
      const ordena = (a, campo) => a.sort((x, y) => y[campo] - x[campo]);
      const somaPor = (linhas, chave, valor) => {            // soma n por chave (Map preserva a ordem de chegada)
        const m = new Map();
        for (const l of linhas) { const k = chave(l); const v = m.get(k); if (v) v.cliques += l.n; else m.set(k, { ...valor(l), cliques: l.n }); }
        return [...m.values()];
      };
      const doEv = (ev) => G.filter((g) => g.ev === ev);

      const cidades = ordena(somaPor(doEv('selecionou_municipio').filter((g) => g.cidade !== null),
        (g) => g.cidade, (g) => ({ cidade: g.cidade })), 'cliques').slice(0, 50).map((c) => ({ cidade: c.cidade, buscas: c.cliques }));
      const lacunas = ordena(somaPor(doEv('busca_sem_resultado'),
        (g) => JSON.stringify([g.cidade, g.area]), (g) => ({ cidade: g.cidade, area: g.area })), 'cliques').slice(0, 50).map((c) => ({ cidade: c.cidade, area: c.area, vezes: c.cliques }));

      const cursosEv = doEv('clique_curso'), vagasEv = doEv('clique_vaga');
      const noBloco = (g) => !filtrando || cidadesFiltro.has(g.cidade);
      const rank = (linhas) => ordena(somaPor(linhas.filter(noBloco), (g) => JSON.stringify([g.item, g.fonte]),
        (g) => ({ item: g.item, fonte: g.fonte })), 'cliques').slice(0, limite);
      const cursos = rank(cursosEv), vagas = rank(vagasEv);

      const semPrep = cursosEv.filter((g) => g.fonte === null || g.fonte !== 'preparacao');
      const prepEv = cursosEv.filter((g) => g.fonte === 'preparacao');
      const origemC = somaPor(semPrep, (g) => g.fonte, (g) => ({ fonte: g.fonte }));
      const origemV = somaPor(vagasEv, (g) => g.fonte, (g) => ({ fonte: g.fonte }));
      const prep = ordena(somaPor(prepEv, (g) => g.item, (g) => ({ item: g.item })), 'cliques').slice(0, 20);
      const manual = ordena(somaPor(cursosEv.filter((g) => g.fonte === 'manual'), (g) => g.item, (g) => ({ item: g.item })), 'cliques').slice(0, 500);
      const semMun = {
        cursos: semPrep.filter((g) => semCidade(g.cidade)).reduce((s, g) => s + g.n, 0),
        vagas: vagasEv.filter((g) => semCidade(g.cidade)).reduce((s, g) => s + g.n, 0)
      };

      return Response.json({
        versao: 2,
        dias,
        filtro_cidades: filtrando,
        resumo: resumo.results,
        cidades,
        lacunas,
        cursos,
        vagas,
        origem_cursos: porOrigem(origemC, FONTES_CURSO),
        origem_vagas: porOrigem(origemV, FONTES_VAGA),
        preparacao: prep,
        preparacao_total: prepEv.reduce((s, g) => s + g.n, 0),
        manual_itens: manual,
        sem_municipio: semMun
      }, { headers: h });
    }

    return new Response('ok', { headers: h });
  }
};
