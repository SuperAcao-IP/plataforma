# Pedido de ajuste no Worker de estatísticas

O painel (aba "Uso do portal" e "Visão geral") já está pronto para mostrar **vagas mais procuradas**, **áreas mais clicadas em vagas** e **cliques em vagas por origem**. Falta o servidor de estatísticas (Worker da Cloudflare, `superacao-analytics`) devolver uma lista nova no `/dash`.

## O que o `/dash` devolve hoje
`resumo` (por evento), `cidades`, `lacunas` e `cursos` (`item`, `fonte`, `cliques`, só de `clique_curso`).

## O que falta
Uma lista `vagas`, igual à de `cursos`, mas para o evento `clique_vaga`:

```json
"vagas": [ { "item": "Atendente de Farmácia", "fonte": "robo", "cliques": 8 } ]
```

Em SQL (ajuste os nomes da tabela e das colunas aos do Worker):

```sql
SELECT item, fonte, COUNT(*) AS cliques
FROM eventos            -- nome da tabela do Worker
WHERE ev = 'clique_vaga' AND ts >= :inicio
GROUP BY item, fonte
ORDER BY cliques DESC
LIMIT 30;
```

`fonte` das vagas, enviada pelo `js/analytics.js`: `robo` (Gupy, Catho, InfoJobs, vagas.com), `trampolim`, `spme` (Emprega Brasil) ou `planilha`.

## Eventos novos (já enviados pelo portal)
`clique_pin_vaga`, `clique_pin_escola`, `clique_pin_servico`, `clique_pin_computador`, `cadastro_curso`, `cadastro_vaga`.
Entram sozinhos no `resumo` **se o Worker aceita qualquer nome de evento**. Se ele tiver uma lista de eventos permitidos, inclua estes seis.

## Como conferir
Abra o portal, clique num pin do mapa e, depois, veja a linha correspondente em "O caminho até a oportunidade" (aba Uso do portal).

---

# Pedido 2: ranking de cursos e vagas clicados POR BLOCO (cidades)

**Para quê:** o painel já tem o seletor de bloco (Piloto, Bloco 2, Bloco 3). Hoje o ranking de cursos e vagas mais clicados é sempre do portal todo, porque o `/dash` não filtra por cidade. O painel já manda `&cidades=Barueri,Campinas,...` quando há um bloco escolhido e avisa na tela enquanto o servidor ainda não responde ao filtro.

**O que mudar no `/dash`** (só as duas consultas de ranking; `resumo`, `cidades` e `lacunas` continuam iguais):

1. Ler a lista: `const cidades = (url.searchParams.get('cidades') || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 60);`
2. Se houver cidades, acrescentar `AND cidade IN (?,?,...)` (um `?` por cidade) às duas consultas `clique_curso` e `clique_vaga`, e passar as cidades no `bind` depois do `desde`.
3. Quando filtrar, usar `LIMIT 200` em vez de `LIMIT 30` (sem filtro pode ficar 30, ou também 200).
4. Devolver `filtro_cidades: true` quando o filtro foi aplicado (o painel usa isso para tirar o aviso).

Exemplo das duas consultas:

```js
const marcas = cidades.map(() => '?').join(',');
const filtro = cidades.length ? ` AND cidade IN (${marcas})` : '';
const lim = cidades.length ? 200 : 30;
const qc = (ev) => env.DB.prepare(
  `SELECT item, fonte, COUNT(*) cliques FROM eventos
    WHERE ts >= ? AND ev = '${ev}'${filtro}
    GROUP BY item, fonte ORDER BY cliques DESC LIMIT ${lim}`
).bind(desde, ...cidades).all();
// ... cursos: qc('clique_curso'), vagas: qc('clique_vaga')
// ... na resposta: filtro_cidades: cidades.length > 0
```

**Observações:**
- O nome da cidade gravado no clique é o do município escolhido no portal naquele momento (`cidadeAtual`), o mesmo nome de `dados/municipios.js`. Cliques sem cidade ficam fora do filtro.
- A cópia local do Worker em `worker-superacao/` é mais antiga que a versão publicada (não tem os endpoints de login). Aplique a mudança sobre a versão que está na Cloudflare, não sobre essa cópia.
- Depois de publicar, abrir o painel, escolher um bloco e conferir que o aviso "o servidor ainda não filtra por bloco" sumiu.
