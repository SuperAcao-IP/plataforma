/* =====================================================================
   PAINEL · aba "Visão geral" (gráficos e números) e "Vazios do catálogo" automático
   Fontes:
   - uso do período: o mesmo /dash da aba "Uso do portal" (o painel avisa com o evento 'painel:uso');
   - dados/uso-semanal.json      linha do tempo do uso (robô semanal; precisa do Secret PAINEL_CHAVE);
   - dados/historico-cursos.json e dados/historico-vagas.json   cursos e vagas por semana e por município;
   - dados/cobertura.json         cursos presenciais por município × área (Vazios automático);
   - dados/municipios.js          os municípios do programa e o centro de cada um (mapa).
   Gráficos em SVG/HTML simples, uma cor de dado (azul), cinza para "sem dado", âmbar só para aviso.
   ===================================================================== */
(function(){
  'use strict';
  var $ = function(id){ return document.getElementById(id); };
  var esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); };
  /* dica (tooltip): só TEXTO, uma linha por item; a primeira linha sai em negrito. O tooltip monta os elementos com
     textContent, então nenhum texto vindo dos dados (nomes de curso, cidades) vira HTML. */
  var SEP_DICA = '␞';   // separador de linhas da dica (caractere que não aparece em nomes)
  var dicaTxt = function(linhas){ return esc(linhas.filter(function(x){ return x !== '' && x != null; }).join(SEP_DICA)); };
  var fmt = function(n){ return (n || 0).toLocaleString('pt-BR'); };
  var norm = function(s){ return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase(); };
  var dataBR = function(iso){ return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : ''; };
  var diaMes = function(iso){ return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; };
  var COR = '#0C63AA', COR_SUAVE = '#cfe4f5', CINZA = '#B7C0CB', AMBAR = '#C26A0B';
  /* paleta FGV: azuis do programa + verde, âmbar e roxo de apoio (sempre com rótulo e número, nunca só a cor) */
  var PALETA = ['#0C63AA', '#EB6834', '#1BAF7A', '#EDA100', '#6250D6'];   // azul FGV, laranja, verde-água, amarelo, violeta (validada: scripts/validate_palette.js)
  var COR_OUTRAS = '#B7C0CB';
  var FONTES_CURSO = { trampolim:'Trampolim SP', sebrae:'Sebrae SP', evg:'Escola Virtual de Governo', bradesco:'Fund. Bradesco', senac:'Senac', senai:'Senai',
                       ifmg:'+IFMG', mundi:'Mundi · IFSul', aprendamais:'Aprenda Mais · MEC', manual:'Planilha de cursos', spme:'Emprega Brasil' };
  var FONTES_VAGA = { trampolim:'Trampolim SP', robo:'Robô de vagas', planilha:'Planilha de vagas', manual:'Planilha de vagas', spme:'Emprega Brasil (SINE)' };

  var TODOS_MUNICIPIOS = (typeof CENTROS_MUNICIPIOS !== 'undefined') ? Object.keys(CENTROS_MUNICIPIOS).sort(function(a, b){ return a.localeCompare(b, 'pt-BR'); }) : [];
  /* MUNICIPIOS = os municípios do bloco escolhido no alto do painel (ou todos): todas as tabelas, o mapa e os totais desta aba usam esta lista */
  var MUNICIPIOS = TODOS_MUNICIPIOS.slice();
  function aplicarBloco(){
    var B = window.PainelBloco && PainelBloco.municipios();
    MUNICIPIOS = B ? TODOS_MUNICIPIOS.filter(function(m){ return B.indexOf(m) !== -1; }) : TODOS_MUNICIPIOS.slice();
  }
  var estado = { uso: null, dias: 30, semanal: undefined, cursos: undefined, vagas: undefined, cobertura: undefined, mapa: null, munFiltro: '' };

  /* ---------- carregamento dos arquivos (uma vez) ---------- */
  function json(arq){
    /* cache: 'no-cache' = o navegador pergunta ao servidor se mudou (resposta 304 não baixa o arquivo de novo) */
    return fetch(arq, { cache: 'no-cache' }).then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).catch(function(){ return null; });
  }
  var promessaArquivos = null;
  function carregarArquivos(){
    if(!promessaArquivos){
      promessaArquivos = Promise.all([json('dados/uso-semanal.json'), json('dados/historico-cursos.json'), json('dados/historico-vagas.json'), json('dados/cobertura.json'),
                                      window.PainelOferta ? PainelOferta.carregar() : null])
        .then(function(r){ estado.semanal = r[0]; estado.cursos = r[1]; estado.vagas = r[2]; estado.cobertura = r[3]; });
    }
    return promessaArquivos;
  }

  /* ---------- tooltip único (hover em qualquer elemento com data-dica) ---------- */
  var dica = document.createElement('div');
  dica.className = 'vg-dica oculto';
  document.addEventListener('DOMContentLoaded', function(){ document.body.appendChild(dica); });
  document.addEventListener('mouseover', function(e){
    var el = e.target.closest && e.target.closest('[data-dica]');
    if(!el){ dica.classList.add('oculto'); return; }
    dica.textContent = '';
    el.getAttribute('data-dica').split(SEP_DICA).forEach(function(t, i){
      var linha = document.createElement(i ? 'div' : 'b'); linha.textContent = t; dica.appendChild(linha);
    });
    dica.classList.remove('oculto');
  });
  document.addEventListener('mousemove', function(e){
    if(dica.classList.contains('oculto')) return;
    var x = Math.min(e.clientX + 14, window.innerWidth - dica.offsetWidth - 8);
    dica.style.left = x + 'px'; dica.style.top = (e.clientY + 14) + 'px';
  });

  /* ---------- peças de gráfico ---------- */
  /* barras horizontais ordenadas: [{rotulo, valor, nota}] */
  function barras(itens, opts){
    opts = opts || {};
    if(!itens.length) return '<p class="vazio">' + esc(opts.vazio || 'Sem dados no período.') + '</p>';
    var max = Math.max.apply(null, itens.map(function(i){ return i.valor; })) || 1;
    return '<div class="vg-barras">' + itens.map(function(i){
      var p = Math.max(1.5, (i.valor / max) * 100);
      return '<div class="vg-barra" data-dica="' + dicaTxt([i.rotulo, fmt(i.valor) + ' ' + (opts.unidade || ''), i.nota]) + '">' +
        '<span class="vg-rot">' + esc(i.rotulo) + '</span>' +
        '<span class="vg-trilho"><span class="vg-preenche" style="width:' + p + '%;background:' + (i.cor || COR) + '"></span></span>' +
        '<span class="vg-val num">' + fmt(i.valor) + '</span></div>';
    }).join('') + '</div>';
  }

  /* linha no tempo (uma série): pontos [{x:'2026-11-23', y:12, aproximado:bool}] */
  function linha(pontos, opts){
    opts = opts || {};
    if(pontos.length < 2) return '<p class="vazio">' + esc(opts.vazio || 'Ainda não há semanas suficientes para a linha do tempo.') + '</p>';
    var W = 520, H = 170, E = 44, D = 10, T = 12, B = 26;
    var max = Math.max.apply(null, pontos.map(function(p){ return p.y; })); if(!max) max = 1;
    var passo = Math.pow(10, Math.floor(Math.log10(max))); var topo = Math.ceil(max / passo) * passo; if(topo / passo > 5 && passo >= 1) topo = Math.ceil(max / (passo * 2)) * passo * 2;
    var X = function(i){ return E + (i / (pontos.length - 1)) * (W - E - D); };
    var Y = function(v){ return T + (1 - v / topo) * (H - T - B); };
    var grade = [0, topo / 2, topo].map(function(v){
      return '<line x1="' + E + '" x2="' + (W - D) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#E3E8EF" stroke-width="1"/>' +
             '<text x="' + (E - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end" class="vg-eixo">' + fmt(Math.round(v)) + '</text>';
    }).join('');
    var d = pontos.map(function(p, i){ return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.y).toFixed(1); }).join(' ');
    var rotulosX = [0, Math.floor((pontos.length - 1) / 2), pontos.length - 1].filter(function(v, i, a){ return a.indexOf(v) === i; })
      .map(function(i){ return '<text x="' + X(i) + '" y="' + (H - 8) + '" text-anchor="' + (i === 0 ? 'start' : i === pontos.length - 1 ? 'end' : 'middle') + '" class="vg-eixo">' + diaMes(pontos[i].x) + '</text>'; }).join('');
    var ult = pontos[pontos.length - 1];
    var alvos = pontos.map(function(p, i){
      var x0 = i === 0 ? E : (X(i - 1) + X(i)) / 2, x1 = i === pontos.length - 1 ? W - D : (X(i) + X(i + 1)) / 2;
      return '<g class="vg-alvo" data-dica="' + dicaTxt(['Semana até ' + dataBR(p.x), fmt(p.y) + ' ' + (opts.unidade || ''), p.aproximado ? 'valor reconstruído (aproximado)' : '']) + '">' +
        '<rect x="' + x0 + '" y="' + T + '" width="' + Math.max(1, x1 - x0) + '" height="' + (H - T - B) + '" fill="transparent"/>' +
        '<line class="vg-mira" x1="' + X(i) + '" x2="' + X(i) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#9AA7B6" stroke-width="1"/>' +
        '<circle class="vg-ponto" cx="' + X(i) + '" cy="' + Y(p.y) + '" r="4.5" fill="' + (p.aproximado ? '#fff' : COR) + '" stroke="' + COR + '" stroke-width="2"/></g>';
    }).join('');
    return '<svg class="vg-linha" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opts.titulo || 'linha do tempo') + '">' + grade +
      '<path d="' + d + '" fill="none" stroke="' + COR + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<circle cx="' + X(pontos.length - 1) + '" cy="' + Y(ult.y) + '" r="4" fill="' + COR + '" stroke="#fff" stroke-width="2"/>' +
      '<text x="' + (X(pontos.length - 1) - 8) + '" y="' + (Y(ult.y) - 9) + '" text-anchor="end" class="vg-fim">' + fmt(ult.y) + '</text>' +
      rotulosX + alvos + '</svg>';
  }
  /* rosca: [{rotulo, valor}] -> círculo com o total no centro e legenda com número e % */
  function rosca(itens, opts){
    opts = opts || {};
    itens = itens.filter(function(i){ return i.valor > 0; });
    if(itens.length > PALETA.length + 1){   // 5 cores + "Outras"
      var resto = itens.slice(PALETA.length), soma = resto.reduce(function(s, i){ return s + i.valor; }, 0);
      itens = itens.slice(0, PALETA.length).concat([{ rotulo: 'Outras (' + resto.length + ')', valor: soma, outras: true }]);
    }
    var cor = function(i, k){ return i.outras ? COR_OUTRAS : PALETA[k % PALETA.length]; };
    var total = itens.reduce(function(s, i){ return s + i.valor; }, 0);
    if(!total) return '<p class="vazio">' + esc(opts.vazio || 'Sem dados no período.') + '</p>';
    var R = 44, C = 2 * Math.PI * R, acum = 0;
    var arcos = itens.map(function(i, k){
      var len = i.valor / total * C, gap = itens.length > 1 ? 2 : 0, desenho = Math.max(0.6, len - gap);   // 2px de respiro entre as fatias
      var s = '<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="' + cor(i, k) + '" stroke-width="22" stroke-dasharray="' + desenho.toFixed(2) + ' ' + (C - desenho).toFixed(2) +
        '" stroke-dashoffset="' + (-(acum + gap / 2)).toFixed(2) + '" transform="rotate(-90 60 60)" data-dica="' + dicaTxt([i.rotulo, fmt(i.valor) + ' ' + (opts.unidade || '') + ' (' + Math.round(i.valor / total * 100) + '%)']) + '"/>';
      acum += len; return s;
    }).join('');
    var legenda = itens.map(function(i, k){
      return '<li><i style="background:' + cor(i, k) + '"></i><span class="r-rot">' + esc(i.rotulo) + '</span><b class="num">' + fmt(i.valor) +
        '</b><span class="r-pct">' + Math.round(i.valor / total * 100) + '%</span></li>';
    }).join('');
    return '<div class="vg-rosca"><svg viewBox="0 0 120 120" role="img" aria-label="' + esc(opts.titulo || 'gráfico de rosca') + '">' + arcos +
      '<text x="60" y="58" text-anchor="middle" class="r-total">' + fmt(total) + '</text><text x="60" y="73" text-anchor="middle" class="r-un">' + esc(opts.unidade || '') + '</text></svg>' +
      '<ul class="r-legenda">' + legenda + '</ul></div>';
  }
  /* origem do curso clicado. Cliques antigos de Senai, IFMG, Mundi e Aprenda Mais caíam em "manual" (planilha); o nome do
     curso é procurado no histórico para devolver a origem verdadeira. O que não for achado fica como planilha de cursos. */
  var INDICE_CURSOS = null;
  function origemCurso(item, fonte){
    if(fonte && fonte !== 'manual') return FONTES_CURSO[fonte] || fonte;
    if(!INDICE_CURSOS && estado.cursos){
      INDICE_CURSOS = {};
      (estado.cursos.cursos || []).forEach(function(c){ var k = norm(c.curso); if(k && !INDICE_CURSOS[k]) INDICE_CURSOS[k] = c.fonte; });
    }
    var f = INDICE_CURSOS && INDICE_CURSOS[norm(item)];
    return (f && f !== 'Cadastro do programa') ? f : FONTES_CURSO.manual;
  }
  var SELO_GERAL = 'Dados gerais do portal (todos os blocos)';
  /* geral = true: indicador de uso do portal inteiro; com um bloco escolhido ele leva o selo, para não parecer do bloco */
  function kpi(rotulo, valor, nota, cor, geral){
    return '<div class="kpi"><p class="rotulo">' + esc(rotulo) + '</p><p class="valor num"' + (cor ? ' style="color:' + cor + '"' : '') + '>' + valor + '</p>' +
           (nota ? '<p class="nota">' + nota + '</p>' : '') + (geral ? '<p class="selo-geral">' + SELO_GERAL + '</p>' : '') + '</div>';
  }
  /* o que entra no escopo do bloco escolhido: cursos = os do bloco mais os online (valem para todos); vagas = as do bloco */
  function noBlocoCurso(c){
    var B = window.PainelBloco && PainelBloco.municipios();
    return !B || c.municipios.indexOf('Online') >= 0 || c.municipios.some(function(m){ return B.indexOf(m) !== -1; });
  }
  /* Cursos no portal (bloco ou todos): presenciais pela OFERTA ATUAL (cursos distintos = título + origem) + online (valem para todos).
     Sem o arquivo de oferta atual, cai para o histórico acumulado e a tela avisa. */
  function contarCursosEscopo(cursosNoAr){
    var oferta = !!(window.PainelOferta && PainelOferta.disponivel());
    var B = window.PainelBloco && PainelBloco.municipios();
    var onl = cursosNoAr.filter(function(c){ return c.classe === 'online' && noBlocoCurso(c); }).length;
    var pres = oferta ? (B ? PainelOferta.distintosEm(B).length : PainelOferta.todos().length)
                      : cursosNoAr.filter(function(c){ return c.classe === 'presencial' && noBlocoCurso(c); }).length;
    var viz = (oferta && !B) ? PainelOferta.todos().filter(function(o){ return !o.municipios.some(function(m){ return TODOS_MUNICIPIOS.indexOf(m) !== -1; }); }).length : 0;
    return { total: onl + pres, pres: pres, onl: onl, viz: viz, oferta: oferta };
  }
  function noBlocoVaga(v){
    var B = window.PainelBloco && PainelBloco.municipios();
    return !B || (v.municipios || []).some(function(m){ return B.indexOf(m) !== -1; });
  }

  /* ---------- contas a partir dos arquivos ---------- */
  function presentes(hist, campo){
    if(!hist) return [];
    var ult = hist.semanas.length - 1;
    return (hist[campo] || []).filter(function(c){ return c.p && c.p.indexOf(ult) >= 0; });
  }
  function porSemana(hist, campo, filtro){
    if(!hist) return [];
    var n = hist.semanas.map(function(){ return 0; });
    (hist[campo] || []).forEach(function(c){ if(filtro && !filtro(c)) return; (c.p || []).forEach(function(i){ n[i]++; }); });
    return hist.semanas.map(function(s, i){ return { x: s, y: n[i] }; });
  }
  function ultimaBusca(mun){
    var s = estado.semanal && estado.semanal.semanas || [];
    for(var i = s.length - 1; i >= 0; i--){ if((s[i].cidades || {})[mun]) return s[i].fim; }
    return '';
  }
  function municipiosComVazio(){
    var c = estado.cobertura, out = {};
    if(!c) return out;
    MUNICIPIOS.forEach(function(m){
      var linha = c.municipios[m] || {};
      out[m] = c.areas.filter(function(a){ return !(linha[a] && linha[a][0]); }).length;
    });
    return out;
  }

  /* ---------- Visão geral ---------- */
  function desenhar(){
    var alvo = $('aba-visao');
    if(!alvo) return;
    aplicarBloco();
    var j = estado.uso, dias = estado.dias;
    var buscasCidade = {};
    (j && j.cidades || []).forEach(function(c){ buscasCidade[c.cidade] = (buscasCidade[c.cidade] || 0) + (c.buscas || 0); });
    var alcancados = MUNICIPIOS.filter(function(m){ return buscasCidade[m]; });
    var semBusca = MUNICIPIOS.filter(function(m){ return !buscasCidade[m]; });
    var tot = function(ev){ var r = (j && j.resumo || []).filter(function(x){ return x.ev === ev; })[0]; return r ? r.total : 0; };
    var ses = function(ev){ var r = (j && j.resumo || []).filter(function(x){ return x.ev === ev; })[0]; return r ? r.sessoes : 0; };
    var U = window.PainelMetricas.uso(j || {});   // definições únicas (js/metricas-painel.js): as mesmas do Copiar resumo
    var cliquesPrep = U.preparacao;
    /* com um bloco escolhido: se o servidor já filtra por cidades (j.filtro_cidades), os cliques saem das listas filtradas;
       senão os totais de cliques e visitas são do portal todo e a tela avisa */
    var comBloco = !!(window.PainelBloco && PainelBloco.municipios());
    var servidorFiltra = !!(j && j.filtro_cidades === true);
    var somaLista = function(l, semPrep){ return (l || []).reduce(function(s, c){ return s + ((semPrep && c.fonte === 'preparacao') ? 0 : (c.cliques || 0)); }, 0); };
    var cliquesCursos = U.cliquesCursos;
    var cliquesVagasTot = U.cliquesVagas;
    var portalTodo = comBloco ? ' · portal todo' : '';
    var seloUso = comBloco;   // com bloco escolhido, os indicadores de uso (portal inteiro) levam o selo
    var cursosNoAr = presentes(estado.cursos, 'cursos'), vagasNoAr = presentes(estado.vagas, 'vagas');
    var cc = contarCursosEscopo(cursosNoAr), vagasEscopo = vagasNoAr.filter(noBlocoVaga);
    var datasDiferem = !!(cc.oferta && estado.cursos && PainelOferta.atualizado() !== estado.cursos.atualizado);
    var avisoDatas = datasDiferem ? ' · ATENÇÃO: a oferta atual é de ' + dataBR(PainelOferta.atualizado()) + ' e o histórico é de ' + dataBR(estado.cursos.atualizado) + ' (coletas diferentes: os números podem não bater até o próximo retrato)' : '';
    var notaCursos = !estado.cursos ? 'histórico não carregou'
      : !cc.oferta ? 'retrato de ' + dataBR(estado.cursos.atualizado) + ' · contagem pelo histórico acumulado (a oferta atual por município ainda não foi gerada)'
      : 'oferta de ' + dataBR(PainelOferta.atualizado()) + ': ' + fmt(cc.pres) + ' presenciais + ' + fmt(cc.onl) + ' online' +
        (comBloco ? ' · ' + PainelBloco.nome() + ' (os online valem para todos os blocos)' : (cc.viz ? ', inclui ' + fmt(cc.viz) + ' presenciais em municípios vizinhos, fora dos blocos' : '')) + avisoDatas;
    var vazios = municipiosComVazio();
    var semPresencial = Object.keys(vazios).filter(function(m){ return estado.cobertura && vazios[m] === estado.cobertura.areas.length; });

    $('vgPeriodo').textContent = (j ? 'Uso dos últimos ' + dias + ' dias' : 'Uso do portal ainda carregando (ou indisponível: veja a aba Uso do portal)') +
      (estado.cursos ? ' · cursos e vagas do retrato de ' + dataBR(estado.cursos.atualizado) : '') + (window.PainelBloco && PainelBloco.nome() ? ' · ' + PainelBloco.nome() : '');
    $('vgKpis').innerHTML =
      kpi('Visitas ao portal', j ? fmt(U.visitas) : '–', 'sessões; a mesma pessoa pode voltar', '', seloUso) +
      kpi(comBloco ? 'Municípios do bloco que consultaram' : 'Municípios que consultaram', j ? fmt(alcancados.length) + ' <small>de ' + MUNICIPIOS.length + '</small>' : '–', 'consultaram o portal no período' + (comBloco ? ' · ' + PainelBloco.nome() : '')) +
      kpi('Cliques em cursos e vagas', j ? fmt(cliquesCursos + cliquesVagasTot) : '–', j ? fmt(cliquesCursos) + ' em cursos · ' + fmt(cliquesVagasTot) + ' em vagas' : 'encaminhamentos gerados', '', seloUso) +
      kpi('Preparação para o trabalho', j ? fmt(cliquesPrep) : '–', j ? 'cliques nos 4 passos' + (U.preparacaoExata ? '' : ' · mínimo: só os itens mais clicados') : '', '', seloUso) +
      kpi('Cursos no portal', estado.cursos ? fmt(cc.total) : '–', notaCursos) +
      kpi('Vagas no portal', estado.vagas ? fmt(vagasEscopo.length) : '–', estado.vagas ? 'no retrato de ' + dataBR(estado.vagas.atualizado) + (comBloco ? ' · ' + PainelBloco.nome() : '') : 'o histórico de vagas começa no próximo retrato') +
      kpi('Municípios sem curso presencial', estado.cobertura ? fmt(semPresencial.length) : '–', estado.cobertura ? 'em nenhuma área, na própria cidade' : '') +
      kpi('Semanas de histórico', estado.cursos ? fmt(estado.cursos.semanas.length) : '–', estado.cursos ? 'desde ' + dataBR(estado.cursos.semanas[0]) : '');

    /* municípios sem consulta */
    $('vgSemBusca').innerHTML = !j ? '<p class="vazio">Carregando o uso do período…</p>' : !semBusca.length
      ? '<p class="vazio">Todos os ' + MUNICIPIOS.length + ' municípios do programa foram consultados nos últimos ' + dias + ' dias.</p>'
      : '<p class="sub" style="margin:0 0 10px">' + semBusca.length + ' de ' + MUNICIPIOS.length + ' municípios do programa não foram consultados nenhuma vez nos últimos ' + dias + ' dias' +
        (estado.semanal ? ' (entre parênteses, a última semana em que alguém os consultou):' : ':') + '</p><div class="vg-chips">' +
        semBusca.map(function(m){ var u = ultimaBusca(m); return '<span class="vg-chip">' + esc(m) + (estado.semanal ? ' <small>(' + (u ? dataBR(u) : 'nunca') + ')</small>' : '') + '</span>'; }).join('') + '</div>';

    /* barras */
    var topCidades = Object.keys(buscasCidade).filter(function(c){ return MUNICIPIOS.indexOf(c) !== -1; }).map(function(c){ return { rotulo: c, valor: buscasCidade[c] }; }).sort(function(a, b){ return b.valor - a.valor; }).slice(0, 15);
    $('vgCidades').innerHTML = barras(topCidades, { unidade: 'consultas', vazio: 'Nenhuma consulta a municípios no período.' });
    var ordenar = function(m){ return Object.keys(m).map(function(f){ return { rotulo: f, valor: m[f] }; }).sort(function(a, b){ return b.valor - a.valor; }); };
    /* Worker v2: TODOS os cliques do período por origem (a soma de cada rosca é o KPI). Cliques antigos de origem "manual" são
       reclassificados pelo nome do curso, como antes, mas agora sobre o total, sem amostra. */
    var porOrigemTotais = function(linhas, nomes, manualItens){
      var m = {};
      (linhas || []).forEach(function(l){
        if(l.fonte === 'manual' && manualItens){
          var resto = l.cliques;
          manualItens.forEach(function(it){ var nome = nomes === FONTES_CURSO ? origemCurso(it.item, 'manual') : nomes.manual; m[nome] = (m[nome] || 0) + it.cliques; resto -= it.cliques; });
          if(resto > 0) m[nomes.manual] = (m[nomes.manual] || 0) + resto;
          return;
        }
        var nome = l.fonte === 'nao_identificada' ? 'Origem não identificada' : (nomes[l.fonte] || l.fonte || 'Sem origem');
        m[nome] = (m[nome] || 0) + (l.cliques || 0);
      });
      return ordenar(m);
    };
    /* servidor atual (v1): só os itens "mais clicados"; a rosca vira AMOSTRA e a tela diz quanto ela cobre */
    var porOrigemAmostra = function(lista, nomes, semPrep){
      var m = {};
      (lista || []).forEach(function(c){ if(semPrep && c.fonte === 'preparacao') return; var f = (nomes === FONTES_CURSO ? origemCurso(c.item, c.fonte) : (nomes[c.fonte] || c.fonte || 'Sem origem')); m[f] = (m[f] || 0) + (c.cliques || 0); });
      return ordenar(m);
    };
    var somaV = function(a){ return a.reduce(function(s, x){ return s + x.valor; }, 0); };
    var pct = function(a, b){ return b ? Math.round(a / b * 100) : 0; };
    var linhasC, linhasV, nota;
    if(U.origemExata){
      linhasC = porOrigemTotais(j.origem_cursos, FONTES_CURSO, j.manual_itens);
      linhasV = porOrigemTotais(j.origem_vagas, FONTES_VAGA, null);
      nota = ' Todos os cliques do período, por origem: a soma de cada rosca é igual ao número do KPI.' + (comBloco ? ' ' + SELO_GERAL + '.' : '');
    }else{
      linhasC = porOrigemAmostra(j && j.cursos, FONTES_CURSO, true);
      linhasV = (j && j.vagas) ? porOrigemAmostra(j.vagas, FONTES_VAGA, false) : null;
      nota = ' AMOSTRA: as roscas somam só os itens mais clicados que o servidor devolve (cursos: ' + fmt(somaV(linhasC)) + ' de ' + fmt(cliquesCursos) + ' cliques, ' + pct(somaV(linhasC), cliquesCursos) + '%' +
        (linhasV ? '; vagas: ' + fmt(somaV(linhasV)) + ' de ' + fmt(cliquesVagasTot) + ', ' + pct(somaV(linhasV), cliquesVagasTot) + '%' : '') + '). A distribuição completa depende do Worker novo.' + (comBloco ? ' ' + SELO_GERAL + '.' : '');
    }
    if($('vgOrigemNota')) $('vgOrigemNota').textContent = j ? nota : '';
    $('vgFontesCursos').innerHTML = rosca(linhasC, { unidade: 'cliques', titulo: 'Cliques em cursos por origem' + (U.origemExata ? '' : ' (amostra)') + portalTodo, vazio: 'Nenhum clique em curso no período.' });
    $('vgFontesVagas').innerHTML = linhasV
      ? rosca(linhasV, { unidade: 'cliques', titulo: 'Cliques em vagas por origem' + (U.origemExata ? '' : ' (amostra)') + portalTodo, vazio: 'Nenhum clique em vaga no período.' })
      : '<p class="vazio">A origem de cada vaga clicada ainda não chega do servidor de estatísticas (veja docs/PEDIDO-WORKER.md). Total de cliques em vagas no período: <b>' + fmt(tot('clique_vaga')) + '</b>.</p>';

    /* linhas do tempo */
    var sem = estado.semanal && estado.semanal.semanas || [];
    /* aproximado só vale para as SESSÕES das semanas reconstruídas; eventos e cliques dessas semanas são totais exatos */
    var serie = function(f, comAprox){ return sem.map(function(s){ return { x: s.fim, y: f(window.PainelMetricas.semana(s)), aproximado: !!(comAprox && s.aproximado) }; }); };
    var vazioUso = estado.semanal === null ? 'A linha do tempo do uso começa quando o Secret PAINEL_CHAVE for cadastrado no GitHub (veja o README).' : undefined;
    $('vgTempoSessoes').innerHTML = linha(serie(function(m){ return m.sessoes; }, true), { unidade: 'sessões', titulo: 'Sessões por semana', vazio: vazioUso });
    $('vgTempoBuscas').innerHTML = linha(serie(function(m){ return m.resultadosVisualizados; }), { unidade: 'resultados visualizados', titulo: 'Resultados visualizados por semana', vazio: vazioUso });
    $('vgTempoCliquesCursos').innerHTML = linha(serie(function(m){ return m.cliquesCursos; }), { unidade: 'cliques em cursos', titulo: 'Cliques em cursos por semana', vazio: vazioUso });
    $('vgTempoCliquesVagas').innerHTML = linha(serie(function(m){ return m.cliquesVagas; }), { unidade: 'cliques em vagas', titulo: 'Cliques em vagas por semana', vazio: vazioUso });
    $('vgTempoCursos').innerHTML = linha(porSemana(estado.cursos, 'cursos'), { unidade: 'cursos', titulo: 'Cursos no portal por semana' });
    $('vgTempoVagas').innerHTML = linha(porSemana(estado.vagas, 'vagas', noBlocoVaga), { unidade: 'vagas', titulo: 'Vagas no portal por semana', vazio: 'O histórico de vagas começou agora: a linha aparece a partir da segunda semana.' });
    /* abrangência de cada gráfico, escrita na tela */
    var nSem = sem.length, aprox = sem.filter(function(s){ return s.aproximado; }).length;
    var subUso = $('vgUsoSemSub');
    if(subUso) subUso.textContent = nSem ? 'Cada ponto é uma semana (as últimas ' + nSem + ', até ' + dataBR(sem[nSem - 1].fim) + '). ' + SELO_GERAL + '; estes gráficos não mudam com o período nem com o bloco escolhidos. ' +
      'Resultados e cliques são totais exatos de cada semana. ' + (aprox ? 'Só as sessões de ' + aprox + ' semanas foram reconstruídas e são aproximadas (pontos vazados no gráfico de sessões).' : 'Nenhuma semana é aproximada.') : '';
    var nomeBlC = (window.PainelBloco && PainelBloco.nome()) ? ' ' + SELO_GERAL + ': o histórico semanal não guarda a oferta por município, então este gráfico não separa por bloco.' : '';
    var nomeBlV = (window.PainelBloco && PainelBloco.nome()) ? ' · ' + PainelBloco.nome() : '';
    var sc = $('vgTempoCursosSub'); if(sc) sc.textContent = 'Todos os cursos, de todas as origens, em cada retrato semanal (desde ' + (estado.cursos ? dataBR(estado.cursos.semanas[0]) : '') + ').' + nomeBlC;
    var sv = $('vgTempoVagasSub'); if(sv) sv.textContent = 'Trampolim SP, planilha da equipe e robô de vagas, em cada retrato semanal' + nomeBlV + '.';

    desenharBlocos(buscasCidade, cursosNoAr, vagasNoAr);
    desenharTabelaMunicipios(cursosNoAr, vagasNoAr, buscasCidade);
    desenharMapa(buscasCidade, vazios);
  }

  /* cursos e vagas por município, hoje. "Todos": uma linha por município. Um município escolhido: o detalhe por área. */
  var linhasMun = [], linhasArea = [];
  function desenharTabelaMunicipios(cursosNoAr, vagasNoAr, buscasCidade){
    var sel = $('vgFiltroMun');
    var chaveOps = window.PainelBloco ? PainelBloco.atual() : '';   // a lista de municípios muda com o bloco
    if(sel && (sel.options.length <= 1 || sel.dataset.bloco !== chaveOps)){
      sel.innerHTML = '<option value="">Todos os municípios</option>' + MUNICIPIOS.map(function(m){ return '<option>' + esc(m) + '</option>'; }).join('');
      sel.dataset.bloco = chaveOps;
      if(estado.munFiltro && MUNICIPIOS.indexOf(estado.munFiltro) === -1) estado.munFiltro = '';
    }
    if(sel) sel.value = estado.munFiltro;
    var temOnline = function(c){ return c.municipios.indexOf('Online') >= 0; };
    var onlineTodos = cursosNoAr.filter(function(c){ return c.classe === 'online' && temOnline(c); });
    var doMun = function(lista, m){ return lista.filter(function(x){ return x.municipios.indexOf(m) >= 0; }); };
    var presDe = function(m){
      if(window.PainelOferta && PainelOferta.disponivel()) return PainelOferta.doMunicipio(m).map(function(o){ return { curso: o.curso, fonte: o.fonte, area: o.area, classe: 'presencial', municipios: o.municipios }; });
      return cursosNoAr.filter(function(c){ return c.classe === 'presencial' && c.municipios.indexOf(m) >= 0; });
    };
    var onlDe = function(m){ return onlineTodos.concat(cursosNoAr.filter(function(c){ return c.classe === 'online' && !temOnline(c) && c.municipios.indexOf(m) >= 0; })); };
    linhasMun = MUNICIPIOS.map(function(m){
      return { m: m, pres: presDe(m).length, onl: onlDe(m).length, vag: doMun(vagasNoAr, m).length, buscas: buscasCidade[m] || 0 };
    });
    var m = estado.munFiltro;
    if(!m){
      $('vgTabelaMun').innerHTML = '<thead><tr><th>Município</th><th class="direita" title="Cursos presenciais oferecidos hoje no município (município + título + origem)">Cursos presenciais (hoje)</th><th class="direita">Cursos online</th><th class="direita">Vagas</th>' +
        '<th class="direita">Consultas (' + estado.dias + ' dias)</th></tr></thead><tbody>' +
        linhasMun.map(function(l){
          return '<tr><td>' + esc(l.m) + '</td><td class="direita num">' + fmt(l.pres) + '</td><td class="direita num">' + fmt(l.onl) + '</td><td class="direita num">' + (estado.vagas ? fmt(l.vag) : '–') + '</td>' +
            '<td class="direita num">' + (estado.uso ? fmt(l.buscas) : '–') + '</td></tr>';
        }).join('') + '</tbody>';
      linhasArea = [];
      return;
    }
    var pr = presDe(m), on = onlDe(m), vg = doMun(vagasNoAr, m);
    var conta = function(lista, a){ return lista.filter(function(x){ return (x.area || 'Outros') === a; }).length; };
    var nomes = estado.cobertura ? estado.cobertura.areas.slice() : [];
    [pr, on, vg].forEach(function(l){ l.forEach(function(x){ var a = x.area || 'Outros'; if(nomes.indexOf(a) < 0) nomes.push(a); }); });
    linhasArea = nomes.map(function(a){ return { a: a, pres: conta(pr, a), onl: conta(on, a), vag: conta(vg, a) }; });
    var zero = function(n){ return n ? fmt(n) : '<span class="zero-suave">0</span>'; };
    $('vgTabelaMun').innerHTML = '<thead><tr><th>Área (' + esc(m) + ')</th><th class="direita">Cursos presenciais</th><th class="direita">Cursos online</th><th class="direita">Vagas</th></tr></thead><tbody>' +
      linhasArea.map(function(l){
        return '<tr><td>' + esc(l.a) + '</td><td class="direita num">' + zero(l.pres) + '</td><td class="direita num">' + zero(l.onl) + '</td><td class="direita num">' + (estado.vagas ? zero(l.vag) : '–') + '</td></tr>';
      }).join('') + '<tr class="total"><td>Total</td><td class="direita num">' + fmt(pr.length) + '</td><td class="direita num">' + fmt(on.length) + '</td><td class="direita num">' + (estado.vagas ? fmt(vg.length) : '–') + '</td></tr></tbody>';
  }

  /* ---------- Comparativo dos blocos (os três lado a lado; não muda com o filtro de bloco) ---------- */
  function desenharBlocos(buscasCidade, cursosNoAr, vagasNoAr){
    var t = $('vgBlocos'); if(!t) return;
    var blocos = (window.PainelBloco && PainelBloco.lista()) || [];
    if(!blocos.length){ t.innerHTML = ''; return; }
    var nA = estado.cobertura ? estado.cobertura.areas.length : 0;
    var noBloco = function(x, ms){ return (x.municipios || []).some(function(m){ return ms.indexOf(m) !== -1; }); };
    var onlineTodos = cursosNoAr.filter(function(c){ return c.classe === 'online' && (c.municipios || []).indexOf('Online') >= 0; }).length;
    /* ofertas = município + título + origem (soma por município); distintos = título + origem, uma vez só no conjunto */
    var oferta = !!(window.PainelOferta && PainelOferta.disponivel());
    var linhaDe = function(nome, ms){
      return { nome: nome, n: ms.length,
        alc: ms.filter(function(m){ return buscasCidade[m]; }).length,
        bus: ms.reduce(function(s, m){ return s + (buscasCidade[m] || 0); }, 0),
        of: oferta ? PainelOferta.totalOfertas(ms) : null,
        dist: oferta ? PainelOferta.distintosEm(ms).length : cursosNoAr.filter(function(c){ return c.classe === 'presencial' && noBloco(c, ms); }).length,
        vag: vagasNoAr.filter(function(v){ return noBloco(v, ms); }).length,
        sem: nA ? ms.filter(function(m){ var linha = estado.cobertura.municipios[m] || {}; return estado.cobertura.areas.every(function(ar){ return !(linha[ar] && linha[ar][0]); }); }).length : null };
    };
    var msDe = function(b){ return b.municipios.filter(function(m){ return TODOS_MUNICIPIOS.indexOf(m) !== -1; }); };
    var linhas = blocos.map(function(b){ return linhaDe(b.nome, msDe(b)); });
    var ms47 = blocos.reduce(function(a, b){ return a.concat(msDe(b)); }, []);
    var programa = linhaDe('Programa (3 blocos)', ms47);
    programa.total = true;
    var somaDist = linhas.reduce(function(s, l){ return s + l.dist; }, 0);
    t.innerHTML = '<thead><tr><th>Bloco</th><th class="direita">Municípios</th><th class="direita">Com consulta (' + estado.dias + ' dias)</th><th class="direita">Consultas</th>' +
      '<th class="direita" title="Ofertas hoje: município + título + origem. Um curso em 3 municípios = 3 ofertas.">Ofertas presenciais (hoje)</th>' +
      '<th class="direita" title="Cursos distintos hoje: título + origem, contados uma vez no bloco.">Cursos presenciais distintos (hoje)</th><th class="direita">Vagas</th><th class="direita">Sem curso presencial</th></tr></thead><tbody>' +
      linhas.concat([programa]).map(function(l){
        return '<tr' + (l.total ? ' class="total"' : '') + '><td>' + (l.total ? '<b>' + esc(l.nome) + '</b>' : esc(l.nome)) + '</td><td class="direita num">' + fmt(l.n) + '</td><td class="direita num">' + (estado.uso ? fmt(l.alc) + ' <small>de ' + fmt(l.n) + '</small>' : '–') + '</td>' +
          '<td class="direita num">' + (estado.uso ? fmt(l.bus) : '–') + '</td><td class="direita num">' + (l.of == null ? '–' : fmt(l.of)) + '</td><td class="direita num">' + fmt(l.dist) + '</td><td class="direita num">' + (estado.vagas ? fmt(l.vag) : '–') + '</td>' +
          '<td class="direita num">' + (l.sem == null ? '–' : (l.sem ? '<b style="color:' + AMBAR + '">' + fmt(l.sem) + '</b>' : '0')) + '</td></tr>';
      }).join('') + '</tbody>';
    var nota = $('vgBlocosNota');
    var datasDifComp = oferta && estado.cursos && PainelOferta.atualizado() !== estado.cursos.atualizado;
    if(nota) nota.textContent = (oferta ? 'Oferta de ' + dataBR(PainelOferta.atualizado()) + (datasDifComp ? ' (o histórico é de ' + dataBR(estado.cursos.atualizado) + ': coletas diferentes)' : '') + '. Oferta presencial = município + título + origem: o mesmo curso em 3 municípios conta 3 ofertas. Cursos distintos = título + origem, contados uma vez. ' +
        'Um curso oferecido em municípios de mais de um bloco entra nos distintos de cada bloco: a soma dos distintos dos blocos (' + fmt(somaDist) + ') pode ser maior que os distintos do programa (' + fmt(programa.dist) + '), e a linha "Programa" conta cada curso uma vez. '
        : 'A oferta atual por município ainda não foi gerada: as colunas de cursos usam o histórico acumulado (cursos que já passaram por municípios do bloco) e a coluna de ofertas fica vazia até o próximo retrato semanal. ') +
      'Os ' + fmt(onlineTodos) + ' cursos online valem para todos os blocos e não entram nas colunas de presenciais. "Sem curso presencial" = municípios sem nenhum curso presencial na própria cidade.';
  }

  /* mapa: bolha = buscas no período; cinza = ninguém buscou; contorno âmbar = nenhum curso presencial na cidade */
  function desenharMapa(buscasCidade, vazios){
    var el = $('vgMapa');
    if(!el || typeof L === 'undefined' || typeof CENTROS_MUNICIPIOS === 'undefined') return;
    if(!estado.mapa){
      estado.mapa = L.map(el, { scrollWheelZoom: false, attributionControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap', maxZoom: 12 }).addTo(estado.mapa);
      estado.camada = L.layerGroup().addTo(estado.mapa);
      var pts = MUNICIPIOS.map(function(m){ return [CENTROS_MUNICIPIOS[m].lat, CENTROS_MUNICIPIOS[m].lon]; });
      estado.mapa.fitBounds(pts, { padding: [18, 18] });
    }
    estado.camada.clearLayers();
    if(MUNICIPIOS.length) estado.mapa.fitBounds(MUNICIPIOS.map(function(m){ return [CENTROS_MUNICIPIOS[m].lat, CENTROS_MUNICIPIOS[m].lon]; }), { padding: [18, 18], maxZoom: 11 });
    var max = Math.max.apply(null, MUNICIPIOS.map(function(m){ return buscasCidade[m] || 0; })) || 1;
    var nAreas = estado.cobertura ? estado.cobertura.areas.length : 0;
    MUNICIPIOS.forEach(function(m){
      var b = buscasCidade[m] || 0, v = vazios[m] || 0, semNenhum = nAreas && v === nAreas;
      var raio = b ? 6 + Math.sqrt(b / max) * 16 : 6;
      L.circleMarker([CENTROS_MUNICIPIOS[m].lat, CENTROS_MUNICIPIOS[m].lon], {
        radius: raio, weight: semNenhum ? 3 : 2, color: semNenhum ? AMBAR : '#ffffff', fillColor: b ? COR : CINZA, fillOpacity: b ? 0.75 : 0.9
      }).bindTooltip('<b>' + esc(m) + '</b><br>' + (estado.uso ? fmt(b) + ' consultas em ' + estado.dias + ' dias' : '') +
        (semNenhum ? '<br>nenhum curso presencial na cidade' : ''), { direction: 'top' }).addTo(estado.camada);
    });
    setTimeout(function(){ estado.mapa.invalidateSize(); }, 50);
  }

  function baixarCSV(nome, linhas, observacao){
    var d = new Date();
    linhas = ['"' + (observacao ? observacao + '  ·  ' : '') + 'baixado em ' + d.toLocaleDateString('pt-BR') + '"'].concat(linhas);
    var blob = new Blob(['﻿' + linhas.join('\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome + '-' + d.toISOString().slice(0, 10) + '.csv'; a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1000);
  }
  var campo = function(v){ return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };

  /* ---------- Vazios do catálogo: retrato automático da semana ---------- */
  function desenharCobertura(){
    var alvo = $('cobAuto');
    if(!alvo) return;
    aplicarBloco();
    var c = estado.cobertura;
    if(!c){ alvo.innerHTML = '<p class="vazio">O retrato automático ainda não foi gerado (ele sai todo domingo, no robô "Histórico de cursos"). Use a varredura ao vivo abaixo.</p>'; return; }
    var semNada = [], poucas = {};
    MUNICIPIOS.forEach(function(m){
      var l = c.municipios[m] || {}, vazias = 0;
      c.areas.forEach(function(a){ var v = l[a] || [0, 0]; if(!v[0]) vazias++; });
      poucas[m] = vazias;
      if(vazias === c.areas.length) semNada.push(m);
    });
    $('cobKpis').innerHTML =
      kpi('Municípios do programa', fmt(MUNICIPIOS.length), 'no retrato de ' + dataBR(c.atualizado)) +
      kpi('Sem nenhum curso presencial', fmt(semNada.length), 'em nenhuma área, na própria cidade', semNada.length ? AMBAR : '') +
      kpi('Com curso presencial', fmt(MUNICIPIOS.length - semNada.length), 'em pelo menos uma área');
    $('cobSemNada').innerHTML = semNada.length
      ? '<div class="vg-chips">' + semNada.map(function(m){ return '<span class="vg-chip">' + esc(m) + '</span>'; }).join('') + '</div>'
      : '<p class="vazio">Todos os municípios têm pelo menos um curso presencial.</p>';
    $('cobData').textContent = 'Retrato automático de ' + dataBR(c.atualizado) + ' (atualiza todo domingo).';
    var html = '<thead><tr><th>Município</th>' + c.areas.map(function(a){ return '<th title="' + esc(a) + '">' + esc(a.length > 16 ? a.slice(0, 15) + '…' : a) + '</th>'; }).join('') + '<th title="Áreas sem curso presencial na cidade">Áreas sem presencial</th></tr></thead><tbody>';
    MUNICIPIOS.forEach(function(m){
      var l = c.municipios[m] || {};
      html += '<tr><td>' + esc(m) + '</td>' + c.areas.map(function(a){
        var v = l[a] || [0, 0];
        var t = m + ' · ' + a;
        if(v[0]) return '<td class="tem" data-dica="' + dicaTxt([t, v[0] + ' curso(s) presencial(is) na cidade', v[1] ? '+ ' + v[1] + ' nas cidades vizinhas' : '']) + '">' + v[0] + '</td>';
        if(v[1]) return '<td class="vg-viz" data-dica="' + dicaTxt([t, 'nenhum na cidade; ' + v[1] + ' nas cidades vizinhas']) + '">0 <small>+' + v[1] + '</small></td>';
        return '<td class="zero" data-dica="' + dicaTxt([t, 'nenhum curso presencial, nem nas cidades vizinhas']) + '">0</td>';
      }).join('') + '<td class="' + (poucas[m] === c.areas.length ? 'zero' : '') + '"><b>' + poucas[m] + '</b> de ' + c.areas.length + '</td></tr>';
    });
    $('cobTabela').innerHTML = html + '</tbody>';
  }
  function csvCobertura(soVazios){
    var c = estado.cobertura; if(!c) return;
    aplicarBloco();
    var l = [];
    if(soVazios){
      l.push('Municipio;Area;Cursos nas cidades vizinhas');
      MUNICIPIOS.forEach(function(m){ c.areas.forEach(function(a){ var v = (c.municipios[m] || {})[a] || [0, 0]; if(!v[0]) l.push([m, a, v[1]].map(campo).join(';')); }); });
      baixarCSV('superacao-vazios-presencial-automatico', l, 'retrato de ' + dataBR(c.atualizado));
    }else{
      l.push(['Municipio'].concat(c.areas).map(campo).join(';'));
      MUNICIPIOS.forEach(function(m){ l.push([m].concat(c.areas.map(function(a){ var v = (c.municipios[m] || {})[a]; return v ? v[0] : 0; })).map(campo).join(';')); });
      baixarCSV('superacao-matriz-presencial-automatica', l, 'cursos presenciais na própria cidade · retrato de ' + dataBR(c.atualizado));
    }
  }

  /* ---------- ligações ---------- */
  function falhou(onde){ return function(e){ console.error('[painel] ' + onde + ':', e); var el = $(onde === 'vazios' ? 'cobData' : 'vgPeriodo'); if(el) el.textContent = 'Não consegui montar esta parte (' + (e && e.message) + '). Recarregue a página.'; }; }
  function abrirVisao(){ carregarArquivos().then(desenhar).catch(falhou('visão geral')); }
  function abrirVazios(){ carregarArquivos().then(desenharCobertura).catch(falhou('vazios')); }
  window.addEventListener('painel:uso', function(e){
    estado.uso = e.detail.j; estado.dias = e.detail.dias;
    carregarArquivos().then(desenhar).catch(falhou('visão geral'));
  });
  document.addEventListener('DOMContentLoaded', function(){
    var b = $('vgImprimir'); if(b) b.addEventListener('click', function(){ window.print(); });
    var t = $('vgCsvMun'); if(t) t.addEventListener('click', function(){
      if(estado.munFiltro){
        baixarCSV('superacao-' + norm(estado.munFiltro).replace(/[^a-z0-9]+/g, '-'), ['Area;Cursos presenciais;Cursos online;Vagas'].concat(linhasArea.map(function(l){ return [l.a, l.pres, l.onl, l.vag].map(campo).join(';'); })), estado.munFiltro + ' · cursos e vagas do último retrato');
        return;
      }
      baixarCSV('superacao-municipios', ['Municipio;Cursos presenciais;Cursos online;Vagas;Consultas no periodo']
        .concat(linhasMun.map(function(l){ return [l.m, l.pres, l.onl, l.vag, l.buscas].map(campo).join(';'); })), 'cursos e vagas do último retrato; consultas a municípios dos últimos ' + estado.dias + ' dias');
    });
    var fm = $('vgFiltroMun'); if(fm) fm.addEventListener('change', function(){ estado.munFiltro = fm.value; desenhar(); });
    var c1 = $('cobCsvMatriz'); if(c1) c1.addEventListener('click', function(){ csvCobertura(false); });
    var c2 = $('cobCsvVazios'); if(c2) c2.addEventListener('click', function(){ csvCobertura(true); });
  });

  /* texto para o "Copiar resumo" da aba Uso */
  function linhasResumo(){
    var j = estado.uso; if(!j) return [];
    aplicarBloco();
    var buscados = {}; (j.cidades || []).forEach(function(c){ buscados[c.cidade] = 1; });
    var sem = MUNICIPIOS.filter(function(m){ return !buscados[m]; });
    var out = [];
    out.push(sem.length ? 'Municípios sem nenhuma consulta no período (' + sem.length + '): ' + sem.join(', ') + '.' : 'Todos os municípios do programa foram consultados no período.');
    var nomeB = (window.PainelBloco && PainelBloco.nome()) ? ' · ' + PainelBloco.nome() : '';
    if(estado.cursos){ var cr = contarCursosEscopo(presentes(estado.cursos, 'cursos')); out.push('Cursos no portal (' + (cr.oferta ? 'oferta de ' + dataBR(PainelOferta.atualizado()) : 'retrato de ' + dataBR(estado.cursos.atualizado) + ', histórico acumulado') + nomeB + '): ' + fmt(cr.total) + (cr.oferta ? ' (' + fmt(cr.pres) + ' presenciais + ' + fmt(cr.onl) + ' online)' : '') + '.'); }
    if(estado.vagas) out.push('Vagas no portal (retrato de ' + dataBR(estado.vagas.atualizado) + nomeB + '): ' + fmt(presentes(estado.vagas, 'vagas').filter(noBlocoVaga).length) + '.');
    if(estado.cobertura){
      var v = municipiosComVazio(), nA = estado.cobertura.areas.length;
      var semNada = Object.keys(v).filter(function(m){ return v[m] === nA; });
      out.push('Municípios sem nenhum curso presencial na própria cidade: ' + (semNada.length ? semNada.join(', ') : 'nenhum') + '.');
    }
    return out;
  }

  window.addEventListener('painel:bloco', function(){
    if($('aba-visao')) carregarArquivos().then(desenhar).catch(falhou('visão geral'));
    if($('cobAuto')) carregarArquivos().then(desenharCobertura).catch(falhou('vazios'));
  });

  /* botão Atualizar: relê os arquivos de dados e redesenha o que já está montado; os filtros ficam como estão */
  function recarregar(){
    if(window.PainelOferta) PainelOferta.recarregar();
    promessaArquivos = null; INDICE_CURSOS = null;
    return carregarArquivos().then(function(){
      if($('aba-visao')) desenhar();
      if($('cobAuto') && $('cobAuto').innerHTML) desenharCobertura();
    }).catch(falhou('visão geral'));
  }
  window.VisaoGeral = { recarregar: recarregar, abrir: abrirVisao, abrirVazios: abrirVazios, linhasResumo: linhasResumo, carregarArquivos: carregarArquivos,
                        origemCurso: origemCurso, historicos: function(){ return { cursos: estado.cursos, vagas: estado.vagas }; } };
})();
