/* Worker "superacao-analytics" · versão 1, a que está em PRODUÇÃO (copiada em 01/12/2026 do código colado pela equipe).
   Guardada aqui só para comparação e para voltar atrás. Não é usada pelo painel nem publicada a partir daqui. */
const ORIGENS = new Set(['https://superacao-ip.github.io']);

const EVENTOS = new Set([
  'visitou', 'selecionou_municipio', 'abriu_mapa', 'selecionou_area',
  'viu_resultados', 'busca_sem_resultado', 'clique_curso', 'clique_vaga',
  'viu_aviso_senac', 'prosseguiu_curso_pago', 'clique_whatsapp', 'cadastro_manual',
  // novos
  'clique_pin_vaga', 'clique_pin_escola', 'clique_pin_servico', 'clique_pin_computador',
  'cadastro_curso', 'cadastro_vaga'
]);

const cors = (origin) => ({
  'Access-Control-Allow-Origin': ORIGENS.has(origin) ? origin : 'https://superacao-ip.github.io',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
});

const txt = (v, max) =>
  (typeof v === 'string' && v.trim()) ? v.trim().slice(0, max) : null;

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

      const [resumo, cidades, lacunas, cursos, vagas] = await Promise.all([
        q(`SELECT ev, COUNT(*) total, COUNT(DISTINCT sid) sessoes
             FROM eventos WHERE ts >= ? GROUP BY ev ORDER BY total DESC`),
        q(`SELECT cidade, COUNT(*) buscas FROM eventos
            WHERE ts >= ? AND ev = 'selecionou_municipio' AND cidade IS NOT NULL
            GROUP BY cidade ORDER BY buscas DESC LIMIT 50`),
        q(`SELECT cidade, area, COUNT(*) vezes FROM eventos
            WHERE ts >= ? AND ev = 'busca_sem_resultado'
            GROUP BY cidade, area ORDER BY vezes DESC LIMIT 50`),
        q(`SELECT item, fonte, COUNT(*) cliques FROM eventos
            WHERE ts >= ? AND ev = 'clique_curso'
            GROUP BY item, fonte ORDER BY cliques DESC LIMIT 30`),
        q(`SELECT item, fonte, COUNT(*) cliques FROM eventos
            WHERE ts >= ? AND ev = 'clique_vaga'
            GROUP BY item, fonte ORDER BY cliques DESC LIMIT 30`)
      ]);

      return Response.json({
        dias,
        resumo: resumo.results,
        cidades: cidades.results,
        lacunas: lacunas.results,
        cursos: cursos.results,
        vagas: vagas.results
      }, { headers: h });
    }

    return new Response('ok', { headers: h });
  }
};
