/* Worker "superacao-analytics" · versão 2 (PROPOSTA: ainda não publicada).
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
      const q = (sql, ...extra) => env.DB.prepare(sql).bind(desde, ...extra).all();

      // Filtro opcional por cidades (o painel manda as cidades do bloco escolhido): ?cidades=Barueri,Campinas,...
      // Vale só para os rankings de cursos e vagas. Totais, origens e preparação continuam do portal inteiro.
      // Valores sempre por parâmetro (bind): o texto das cidades nunca entra no SQL.
      const cidadesFiltro = (url.searchParams.get('cidades') || '')
        .split(',').map((s) => s.trim().slice(0, 80)).filter(Boolean).slice(0, 60);
      const filtrando = cidadesFiltro.length > 0;
      const marcas = cidadesFiltro.map(() => '?').join(',');
      const andCidade = filtrando ? ` AND cidade IN (${marcas})` : '';
      const limite = filtrando ? 200 : 30;
      const qRank = (ev) => q(
        `SELECT item, fonte, COUNT(*) cliques FROM eventos
          WHERE ts >= ? AND ev = '${ev}'${andCidade}
          GROUP BY item, fonte ORDER BY cliques DESC LIMIT ${limite}`, ...cidadesFiltro);

      const [resumo, cidades, lacunas, cursos, vagas,
             origemC, origemV, prep, prepTotal, manual, semCidade] = await Promise.all([
        q(`SELECT ev, COUNT(*) total, COUNT(DISTINCT sid) sessoes
             FROM eventos WHERE ts >= ? GROUP BY ev ORDER BY total DESC`),
        q(`SELECT cidade, COUNT(*) buscas FROM eventos
            WHERE ts >= ? AND ev = 'selecionou_municipio' AND cidade IS NOT NULL
            GROUP BY cidade ORDER BY buscas DESC LIMIT 50`),
        q(`SELECT cidade, area, COUNT(*) vezes FROM eventos
            WHERE ts >= ? AND ev = 'busca_sem_resultado'
            GROUP BY cidade, area ORDER BY vezes DESC LIMIT 50`),
        qRank('clique_curso'),
        qRank('clique_vaga'),
        // ---- novos (totais completos, sem LIMIT: poucas linhas, uma por origem) ----
        q(`SELECT fonte, COUNT(*) cliques FROM eventos
            WHERE ts >= ? AND ev = 'clique_curso' AND (fonte IS NULL OR fonte <> 'preparacao')
            GROUP BY fonte`),
        q(`SELECT fonte, COUNT(*) cliques FROM eventos
            WHERE ts >= ? AND ev = 'clique_vaga'
            GROUP BY fonte`),
        q(`SELECT item, COUNT(*) cliques FROM eventos
            WHERE ts >= ? AND ev = 'clique_curso' AND fonte = 'preparacao'
            GROUP BY item ORDER BY cliques DESC LIMIT 20`),
        q(`SELECT COUNT(*) n FROM eventos
            WHERE ts >= ? AND ev = 'clique_curso' AND fonte = 'preparacao'`),
        q(`SELECT item, COUNT(*) cliques FROM eventos
            WHERE ts >= ? AND ev = 'clique_curso' AND fonte = 'manual'
            GROUP BY item ORDER BY cliques DESC LIMIT 500`),
        q(`SELECT ev, COUNT(*) n FROM eventos
            WHERE ts >= ? AND ev IN ('clique_curso', 'clique_vaga')
              AND (cidade IS NULL OR TRIM(cidade) = '')
              AND (ev = 'clique_vaga' OR fonte IS NULL OR fonte <> 'preparacao')
            GROUP BY ev`)
      ]);

      const semMun = { cursos: 0, vagas: 0 };
      for (const r of semCidade.results) { if (r.ev === 'clique_curso') semMun.cursos = r.n; else semMun.vagas = r.n; }

      return Response.json({
        versao: 2,
        dias,
        filtro_cidades: filtrando,
        resumo: resumo.results,
        cidades: cidades.results,
        lacunas: lacunas.results,
        cursos: cursos.results,
        vagas: vagas.results,
        origem_cursos: porOrigem(origemC.results, FONTES_CURSO),
        origem_vagas: porOrigem(origemV.results, FONTES_VAGA),
        preparacao: prep.results,
        preparacao_total: prepTotal.results[0] ? prepTotal.results[0].n : 0,
        manual_itens: manual.results,
        sem_municipio: semMun
      }, { headers: h });
    }

    return new Response('ok', { headers: h });
  }
};
