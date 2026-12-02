/* ==========================================================================
   SuperAção SP · servidor de estatísticas (Cloudflare Worker "superacao-analytics")
   Versão 2 · dezembro de 2026
   --------------------------------------------------------------------------
   Rotas
     POST /ev                               grava um evento do portal (só aceita a origem do portal)
     GET  /dash?k=CHAVE&dias=N              totais dos últimos N dias (máximo 90); usado pelo painel até a fase 4
     GET  /export?k=CHAVE&dia=AAAA-MM-DD    números SOMADOS de um dia já terminado (horário de Brasília);
                                            usado pelo robô diário (scripts/atualizar-uso-diario.js)
     GET  /saude?k=CHAVE                    linhas lidas hoje pelo Worker e a trava de consumo

   O que mudou em relação à versão 1
     - erro do banco responde 503, com CORS e o motivo (antes o navegador só via "Failed to fetch");
     - /ev aceita a hora original do evento (campo t, até 7 dias atrás), para a fila de reenvio do portal;
     - trava de consumo: passando de LIMITE_PREVENTIVO linhas lidas no dia, /dash e /export param e /ev continua;
     - /dash limitado a 90 dias e com chave para desligar (fase 4 do plano);
     - rotas novas /export e /saude.

   Precisa no banco (worker/schema.sql): os índices idx_ts (ts) e idx_ev_ts (ev, ts), que já existiam,
   e a tabela consumo. As consultas que agrupam por evento usam "INDEXED BY idx_ts" de propósito: sem isso o
   banco escolhe percorrer o índice idx_ev_ts inteiro, o que equivale a ler a tabela toda a cada chamada.
   Se um dia o idx_ts for apagado, essas consultas passam a dar erro 503 até ele ser recriado.
   Usa as mesmas configurações da versão 1: o banco ligado como DB e o segredo PAINEL_CHAVE.
   ========================================================================== */

const ORIGENS = new Set(['https://superacao-ip.github.io']);

const EVENTOS = new Set([
  'visitou', 'selecionou_municipio', 'abriu_mapa', 'selecionou_area',
  'viu_resultados', 'busca_sem_resultado', 'clique_curso', 'clique_vaga',
  'viu_aviso_senac', 'prosseguiu_curso_pago', 'clique_whatsapp', 'cadastro_manual',
  'clique_pin_vaga', 'clique_pin_escola', 'clique_pin_servico', 'clique_pin_computador',
  'cadastro_curso', 'cadastro_vaga'
]);

/* ====================== AJUSTE AQUI ====================== */
const LIMITE_PREVENTIVO = 3000000;   // linhas lidas por dia (UTC). O limite gratuito do D1 é 5 milhões.
const DASH_MAX_DIAS = 90;            // período máximo do /dash
const DASH_DESLIGADO = false;        // fase 4: mude para true quando o painel passar a ler dados/uso-diario.json
/* ========================================================= */

const DIA_MS = 86400000;
const FUSO_MS = 3 * 3600000;         // Brasília = UTC-3 (sem horário de verão desde 2019)

const cors = (origin) => ({
  'Access-Control-Allow-Origin': ORIGENS.has(origin) ? origin : 'https://superacao-ip.github.io',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
});

const txt = (v, max) =>
  (typeof v === 'string' && v.trim()) ? v.trim().slice(0, max) : null;

const json = (obj, status, h) => new Response(JSON.stringify(obj), {
  status,
  headers: { ...h, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

/* ---------- erros do banco: sempre com CORS e com o motivo ---------- */
function erroBanco(e, h) {
  const msg = String((e && e.message) || e || '');
  console.log('erro do banco:', msg);
  const limite = /exceeded|daily row (read|write) limit/i.test(msg);
  return json({
    erro: limite ? 'limite_diario' : 'banco_indisponivel',
    mensagem: limite
      ? 'O banco atingiu o limite diário do plano gratuito. Volta à meia-noite UTC (21h em Brasília).'
      : 'O banco não respondeu. Tente de novo em alguns minutos.'
  }, 503, h);
}

/* ---------- trava de consumo ----------
   Toda leitura do D1 informa quantas linhas leu (meta.rows_read). O Worker soma esse número por dia na
   tabela "consumo". O dia é o de UTC porque o limite do D1 zera à meia-noite UTC. Se a tabela não existir,
   a trava fica desligada (avisa no log) em vez de derrubar o painel. */
const diaUTC = () => new Date().toISOString().slice(0, 10);

async function consumoHoje(env) {
  try {
    const r = await env.DB.prepare('SELECT linhas FROM consumo WHERE dia = ?').bind(diaUTC()).first();
    return r ? r.linhas : 0;
  } catch (e) {
    console.log('não consegui ler a trava de consumo (se faltar a tabela consumo, rode worker/schema.sql):', e.message);
    return 0;
  }
}

async function somarConsumo(env, resultados) {
  const linhas = resultados.reduce((s, r) => s + ((r && r.meta && r.meta.rows_read) || 0), 0);
  if (!linhas) return;
  try {
    await env.DB.prepare(
      `INSERT INTO consumo (dia, linhas) VALUES (?, ?)
       ON CONFLICT(dia) DO UPDATE SET linhas = linhas + excluded.linhas`
    ).bind(diaUTC(), linhas).run();
  } catch (e) {
    console.log('não consegui somar o consumo:', e.message);
  }
}

const travado = (h, linhas) => json({
  erro: 'limite_preventivo',
  mensagem: 'O Worker já leu ' + linhas + ' linhas hoje e parou as consultas para não esgotar o banco. ' +
            'A gravação de eventos continua. Volta à meia-noite UTC (21h em Brasília).'
}, 503, h);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const h = cors(origin);
    const autorizado = () => url.searchParams.get('k') === env.PAINEL_CHAVE;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: h });
    }

    /* ================= /ev · grava um evento do portal ================= */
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

      /* hora do evento: a que o navegador mandou (evento reenviado da fila), se estiver nos últimos 7 dias;
         senão, a hora de chegada */
      const agora = Date.now();
      const t = Number(d.t);
      const ts = (Number.isFinite(t) && t >= agora - 7 * DIA_MS && t <= agora + 60000)
        ? Math.trunc(Math.min(t, agora)) : agora;

      try {
        await env.DB.prepare(
          `INSERT INTO eventos
             (ts, ev, cidade, area, fonte, item, n, sid, dispositivo, uf_ip, cidade_ip)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(
          ts,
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
      } catch (e) {
        return erroBanco(e, h);   // 503: o portal guarda o evento e reenvia depois
      }

      return new Response(null, { status: 204, headers: h });
    }

    /* ================= /dash · totais de um período (até a fase 4) ================= */
    if (url.pathname === '/dash' && request.method === 'GET') {
      if (!autorizado()) {
        return new Response('nao autorizado', { status: 401, headers: h });
      }
      if (DASH_DESLIGADO) {
        return json({
          erro: 'desligado',
          mensagem: 'O painel agora lê dados/uso-diario.json. Esta rota foi desligada para poupar o banco.'
        }, 410, h);
      }
      const dias = Math.min(parseInt(url.searchParams.get('dias') || '30', 10) || 30, DASH_MAX_DIAS);
      const desde = Date.now() - dias * DIA_MS;

      try {
        const ja = await consumoHoje(env);
        if (ja >= LIMITE_PREVENTIVO) return travado(h, ja);

        const q = (sql) => env.DB.prepare(sql).bind(desde).all();
        const [resumo, cidades, lacunas, cursos, vagas] = await Promise.all([
          // INDEXED BY: sem ele o banco percorre o índice idx_ev_ts inteiro (a tabela toda) nesta consulta
          q(`SELECT ev, COUNT(*) total, COUNT(DISTINCT sid) sessoes
               FROM eventos INDEXED BY idx_ts WHERE ts >= ? GROUP BY ev ORDER BY total DESC`),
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
        await somarConsumo(env, [resumo, cidades, lacunas, cursos, vagas]);

        return json({
          dias,
          resumo: resumo.results,
          cidades: cidades.results,
          lacunas: lacunas.results,
          cursos: cursos.results,
          vagas: vagas.results
        }, 200, h);
      } catch (e) {
        return erroBanco(e, h);
      }
    }

    /* ================= /export · um dia somado, para o robô diário ================= */
    if (url.pathname === '/export' && request.method === 'GET') {
      if (!autorizado()) {
        return new Response('nao autorizado', { status: 401, headers: h });
      }
      const dia = url.searchParams.get('dia') || '';
      const zero = /^\d{4}-\d{2}-\d{2}$/.test(dia) ? Date.parse(dia + 'T00:00:00Z') : NaN;
      if (!Number.isFinite(zero)) {
        return json({ erro: 'dia_invalido', mensagem: 'Use dia=AAAA-MM-DD.' }, 400, h);
      }
      const inicio = zero + FUSO_MS;           // 00h em Brasília = 03h UTC
      const fim = inicio + DIA_MS;
      if (fim > Date.now()) {
        return json({ erro: 'dia_incompleto', mensagem: 'Só exporta dias que já terminaram (horário de Brasília).' }, 400, h);
      }

      try {
        const ja = await consumoHoje(env);
        if (ja >= LIMITE_PREVENTIVO) return travado(h, ja);

        const p = (sql) => env.DB.prepare(sql).bind(inicio, fim);
        const res = await env.DB.batch([
          p(`SELECT ev, COUNT(*) total, COUNT(DISTINCT sid) sessoes
               FROM eventos INDEXED BY idx_ts WHERE ts >= ? AND ts < ?
              GROUP BY ev`),
          p(`SELECT ev, cidade, COUNT(*) total, COUNT(DISTINCT sid) sessoes
               FROM eventos INDEXED BY idx_ts WHERE ts >= ? AND ts < ? AND cidade IS NOT NULL
              GROUP BY ev, cidade`),
          p(`SELECT cidade, area, COUNT(*) vezes
               FROM eventos WHERE ts >= ? AND ts < ? AND ev = 'busca_sem_resultado'
              GROUP BY cidade, area`),
          p(`SELECT ev, cidade, item, fonte, COUNT(*) cliques
               FROM eventos WHERE ts >= ? AND ts < ? AND ev IN ('clique_curso', 'clique_vaga')
              GROUP BY ev, cidade, item, fonte`)
        ]);
        await somarConsumo(env, res);

        /* só números somados: sem identificador de sessão, dispositivo nem cidade/estado estimados pelo IP */
        return json({
          dia,
          resumo: res[0].results,
          por_cidade: res[1].results,
          lacunas: res[2].results,
          cliques: res[3].results
        }, 200, h);
      } catch (e) {
        return erroBanco(e, h);
      }
    }

    /* ================= /saude · consumo do dia ================= */
    if (url.pathname === '/saude' && request.method === 'GET') {
      if (!autorizado()) {
        return new Response('nao autorizado', { status: 401, headers: h });
      }
      const linhas = await consumoHoje(env);
      return json({
        dia_utc: diaUTC(),
        linhas_lidas_hoje: linhas,
        limite_preventivo: LIMITE_PREVENTIVO,
        consultas_paradas: linhas >= LIMITE_PREVENTIVO,
        dash_desligado: DASH_DESLIGADO
      }, 200, h);
    }

    return new Response('ok', { headers: h });
  }
};
