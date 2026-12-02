#!/usr/bin/env node
/* Uso diário do portal: guarda, dia a dia, os números SOMADOS de uso em dados/uso-diario.json.

   É o arquivo que o painel vai ler (fase 4 do plano), em vez de consultar o banco a cada abertura.
   Para cada dia que falta, pede ao servidor de estatísticas a rota /export?dia=AAAA-MM-DD, que lê só
   as linhas daquele dia (horário de Brasília). Nada de e-mail, IP nem identificador de sessão: só contagens.

   Formato do arquivo (uma linha por dia, para o histórico do git ficar legível):
     itens: [[nome, origem], ...]            cursos e vagas clicados; os dias citam pela posição nesta lista
     dias:  [{ dia,
               resumo:  [[evento, total, sessoes], ...],
               cidades: [[municipio, evento, total, sessoes], ...],
               lacunas: [[municipio, area, vezes], ...],              busca sem resultado
               cliques: [["c"|"v", municipio, posicao_em_itens, cliques], ...] }]   c = curso, v = vaga

   Precisa da chave do painel: variável de ambiente PAINEL_CHAVE (no GitHub, Secret PAINEL_CHAVE).
   Uso:
     PAINEL_CHAVE=... node scripts/atualizar-uso-diario.js                     dias que faltam nos últimos 7
     PAINEL_CHAVE=... node scripts/atualizar-uso-diario.js --desde=2026-07-20  dias que faltam desde a data
     --refazer   busca de novo dias que já estão no arquivo
     --simular   não grava nada */
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
const ARQ = path.join(RAIZ, "dados", "uso-diario.json");
const API = process.env.USO_API || "https://superacao-analytics.beatrizgribas.workers.dev";   // o mesmo do painel
const CHAVE = process.env.PAINEL_CHAVE || "";
const args = process.argv.slice(2);
const SIMULAR = args.includes("--simular");
const REFAZER = args.includes("--refazer");
const DESDE = ((args.find(a => a.startsWith("--desde=")) || "").split("=")[1] || "").trim();
const DIA_MS = 864e5;
const PAUSA_MS = 300;
const EXPLICACAO = "Uso do portal por dia (horário de Brasília), só números somados: sem e-mail, IP ou identificador de sessão. " +
  "Gerado por scripts/atualizar-uso-diario.js a partir da rota /export do servidor de estatísticas. Não edite à mão.";

const saida = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };
const hojeBR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const somaDias = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * DIA_MS).toISOString().slice(0, 10);
const esperar = ms => new Promise(r => setTimeout(r, ms));

/* erro que deve parar a rodada inteira (chave errada, banco travado, servidor antigo) */
class Parar extends Error {}

async function exportar(dia) {
  const r = await fetch(`${API}/export?k=${encodeURIComponent(CHAVE)}&dia=${dia}`, { signal: AbortSignal.timeout(60000) });
  const corpo = await r.text();
  let j = null;
  try { j = JSON.parse(corpo); } catch { /* resposta que não é JSON */ }
  if (r.status === 401) throw new Parar("o servidor recusou a chave (PAINEL_CHAVE não confere)");
  if (r.status === 503) throw new Parar(`o servidor não consultou o banco (${(j && j.erro) || "503"}): ${(j && j.mensagem) || ""}`);
  if (r.ok && (!j || !Array.isArray(j.resumo))) throw new Parar("o servidor ainda não tem a rota /export (publique worker/index.js)");
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(j && (j.mensagem || j.erro)) || corpo.slice(0, 120)}`);
  return j;
}

function compactar(j, itens, indice) {
  const posicao = (item, fonte) => {
    const k = (item || "") + "\u0001" + (fonte || "");
    if (!indice.has(k)) { indice.set(k, itens.length); itens.push([item || "", fonte || ""]); }
    return indice.get(k);
  };
  const porNumero = (a, b) => b.at(-1) - a.at(-1);
  return {
    dia: j.dia,
    resumo: (j.resumo || []).map(r => [r.ev, r.total, r.sessoes]).sort((a, b) => b[1] - a[1]),
    cidades: (j.por_cidade || []).map(r => [r.cidade, r.ev, r.total, r.sessoes]).sort((a, b) => b[2] - a[2]),
    lacunas: (j.lacunas || []).map(r => [r.cidade, r.area, r.vezes]).sort(porNumero),
    cliques: (j.cliques || []).map(r => [r.ev === "clique_vaga" ? "v" : "c", r.cidade, posicao(r.item, r.fonte), r.cliques]).sort(porNumero)
  };
}

function ler() {
  if (!fs.existsSync(ARQ)) return { itens: [], dias: [] };
  const h = JSON.parse(fs.readFileSync(ARQ, "utf8"));
  return { itens: h.itens || [], dias: h.dias || [] };
}

function gravar(hist) {
  hist.dias.sort((a, b) => a.dia.localeCompare(b.dia));
  const lista = (xs) => xs.length ? "[\n" + xs.map(x => "  " + JSON.stringify(x)).join(",\n") + "\n ]" : "[]";
  const texto = "{\n" +
    ` "atualizado": ${JSON.stringify(hojeBR())},\n` +
    ` "explicacao": ${JSON.stringify(EXPLICACAO)},\n` +
    ` "itens": ${lista(hist.itens)},\n` +
    ` "dias": ${lista(hist.dias)}\n` +
    "}\n";
  if (!SIMULAR) {
    fs.mkdirSync(path.dirname(ARQ), { recursive: true });
    fs.writeFileSync(ARQ, texto, "utf8");
  }
  return texto.length;
}

async function main() {
  if (!CHAVE) {
    console.log("PAINEL_CHAVE não configurada: nada a fazer. No GitHub: Settings → Secrets → Actions → PAINEL_CHAVE.");
    saida("sem_chave", "true");
    return;
  }
  if (DESDE && !/^\d{4}-\d{2}-\d{2}$/.test(DESDE)) {
    console.error(`ERRO: --desde precisa ser AAAA-MM-DD (recebi "${DESDE}").`);
    process.exit(1);
  }

  const hist = ler();
  const indice = new Map(hist.itens.map((i, n) => [i[0] + "\u0001" + i[1], n]));
  const ontem = somaDias(hojeBR(), -1);
  const inicio = DESDE || somaDias(ontem, -6);
  const tem = new Set(hist.dias.map(d => d.dia));
  const alvo = [];
  for (let d = inicio; d <= ontem; d = somaDias(d, 1)) if (REFAZER || !tem.has(d)) alvo.push(d);

  if (!alvo.length) {
    console.log(`Nada a buscar: o arquivo já tem todos os dias de ${inicio} a ${ontem}.`);
    saida("novos", 0);
    return;
  }
  console.log(`Buscando ${alvo.length} dia(s), de ${alvo[0]} a ${alvo.at(-1)}…`);

  let feitos = 0, falhas = 0, parada = null;
  for (const dia of alvo) {
    try {
      const d = compactar(await exportar(dia), hist.itens, indice);
      hist.dias = hist.dias.filter(x => x.dia !== dia).concat([d]);
      feitos++;
      const eventos = d.resumo.reduce((s, r) => s + r[1], 0);
      const visitas = (d.resumo.find(r => r[0] === "visitou") || [])[2] || 0;
      console.log(`  ${dia}: ${eventos} eventos, ${visitas} visitas`);
    } catch (e) {
      console.error(`  ${dia}: ${e.message}`);
      if (e instanceof Parar) { parada = e; break; }
      falhas++;
    }
    await esperar(PAUSA_MS);
  }

  if (feitos) {
    const tam = gravar(hist);
    console.log(`Arquivo: ${hist.dias.length} dias, ${hist.itens.length} cursos e vagas, ${Math.round(tam / 1024)} KB.` +
      (SIMULAR ? " (simulação: nada gravado)" : ""));
  }
  saida("novos", feitos);
  if (parada) { console.error(`ERRO: parei antes do fim. ${parada.message}`); process.exit(1); }
  if (falhas) { console.error(`ERRO: ${falhas} dia(s) falharam; a próxima execução tenta de novo.`); process.exit(1); }
}

main().catch(e => { console.error("ERRO:", e.message); process.exit(1); });
