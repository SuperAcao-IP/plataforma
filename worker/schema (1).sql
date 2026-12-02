-- SuperAção SP · banco do servidor de estatísticas (D1 "superacao-analytics")
-- Comandos da versão 2 do Worker. Rode UM POR VEZ no console do D1.
-- Cloudflare: Storage & Databases → D1 → superacao-analytics → Console.
--
-- O banco já tem três índices na tabela eventos: idx_cidade, idx_ev_ts e idx_ts.
-- O Worker v2 usa o idx_ts (hora do evento) e o idx_ev_ts (evento + hora).

-- 1) Conferir as colunas de cada índice. Esperado: idx_ts → ts, e idx_ev_ts → ev e ts.
PRAGMA index_info(idx_ts);
PRAGMA index_info(idx_ev_ts);

-- 2) Tabela da trava de consumo: soma, por dia (UTC), as linhas lidas pelo Worker.
CREATE TABLE IF NOT EXISTS consumo (
  dia    TEXT PRIMARY KEY,
  linhas INTEGER NOT NULL DEFAULT 0
);

-- 3) Conferir a consulta que mais lia. Esperado na primeira linha: SEARCH eventos USING INDEX idx_ts (ts>?)
--    (sem o "INDEXED BY idx_ts", o banco responde "SCAN eventos USING ... idx_ev_ts", que lê a tabela inteira)
EXPLAIN QUERY PLAN SELECT ev, COUNT(*) total, COUNT(DISTINCT sid) sessoes FROM eventos INDEXED BY idx_ts WHERE ts >= 1764000000000 GROUP BY ev ORDER BY total DESC;

-- 4) Só se idx_eventos_ts tiver sido criado (1ª versão deste arquivo): é cópia do idx_ts e só gasta escrita.
DROP INDEX IF EXISTS idx_eventos_ts;
