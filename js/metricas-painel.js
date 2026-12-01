/* =====================================================================
   PAINEL · métricas de uso (definições únicas)
   Os KPIs da Visão geral, os da aba "Uso do portal" e o texto do "Copiar resumo" leem as MESMAS funções daqui, para os
   números nunca divergirem.

   Definições:
   · Municípios consultados  = eventos "selecionou_municipio" (cada vez que alguém escolhe um município no portal).
                               "Municípios diferentes consultados" = quantos municípios aparecem nesses eventos.
   · Resultados visualizados = eventos "viu_resultados" (a pessoa viu a lista de cursos e vagas).
   · Buscas sem resultado    = eventos "busca_sem_resultado" (medida à parte; não entra nas duas de cima).
   · Cliques em cursos       = "clique_curso" SEM os cliques da preparação para o trabalho.
   · Preparação para o trabalho = "clique_curso" com fonte "preparacao" (os 4 passos). Nunca soma nos cliques em cursos.
   · Cliques em cursos e vagas = cliques em cursos (sem preparação) + cliques em vagas.
   A preparação sai de j.preparacao_total quando o servidor informa (exata, Worker v2); senão, da soma dos itens da lista
   "mais clicados" (valor mínimo, e a tela avisa).
   ===================================================================== */
(function(){
  'use strict';
  var fmt = function(n){ return (n || 0).toLocaleString('pt-BR'); };
  var PINS = ['clique_pin_vaga', 'clique_pin_escola', 'clique_pin_servico', 'clique_pin_computador'];
  var ehPrep = function(c){ return c.fonte === 'preparacao'; };
  var linhaEv = function(j, ev){ return ((j && j.resumo) || []).filter(function(x){ return x.ev === ev; })[0] || null; };
  var total = function(j, ev){ var r = linhaEv(j, ev); return r ? r.total : 0; };
  var sessoes = function(j, ev){ var r = linhaEv(j, ev); return r ? r.sessoes : 0; };
  var soma = function(lista, aceita){ return (lista || []).reduce(function(s, c){ return s + (aceita(c) ? (c.cliques || 0) : 0); }, 0); };

  /* resposta do /dash (período escolhido) → indicadores */
  function uso(j){
    j = j || {};
    /* os indicadores de uso são sempre do portal inteiro (mesmo com bloco escolhido): só os rankings seguem o bloco */
    var prepExata = j.preparacao_total != null;
    var prep = prepExata ? j.preparacao_total : soma(j.cursos, ehPrep);
    var cliquesCursos = Math.max(0, total(j, 'clique_curso') - prep);
    var cliquesVagas = total(j, 'clique_vaga');
    return {
      visitas: sessoes(j, 'visitou'),
      municipiosDiferentes: (j.cidades || []).length,
      consultasMunicipio: total(j, 'selecionou_municipio'),
      resultadosVisualizados: total(j, 'viu_resultados'),
      buscasSemResultado: total(j, 'busca_sem_resultado'),
      cliquesCursos: cliquesCursos,
      cliquesVagas: cliquesVagas,
      cliquesCursosEVagas: cliquesCursos + cliquesVagas,
      preparacao: prep,
      preparacaoExata: prepExata,
      pins: PINS.reduce(function(s, e){ return s + total(j, e); }, 0),
      origemExata: Array.isArray(j.origem_cursos) && Array.isArray(j.origem_vagas),   // o servidor mandou os totais por origem (Worker v2)
      semMunicipio: j.sem_municipio || null
    };
  }

  /* um retrato semanal de dados/uso-semanal.json → os mesmos indicadores, para as linhas do tempo */
  function semana(s){
    var ev = function(e){ return (s.eventos || {})[e] || 0; };
    var prep = s.preparacao_total != null ? s.preparacao_total : soma(s.cursos, ehPrep);
    return {
      sessoes: s.sessoes || 0,
      consultasMunicipio: ev('selecionou_municipio'),
      resultadosVisualizados: ev('viu_resultados'),
      cliquesCursos: Math.max(0, ev('clique_curso') - prep),
      cliquesVagas: ev('clique_vaga')
    };
  }

  /* texto do "Copiar resumo": os números vêm de uso(), os mesmos dos KPIs na tela */
  function textoResumo(j, dias, linhasExtras){
    var U = uso(j);
    var l = [
      'SuperAção SP · portal de cursos e vagas · últimos ' + dias + ' dias (' + new Date().toLocaleDateString('pt-BR') + ')',
      '',
      'Uso do portal (dados gerais do portal, todos os blocos): ' + fmt(U.visitas) + ' sessões; ' + fmt(U.municipiosDiferentes) + ' municípios consultados; ' +
        fmt(U.cliquesCursosEVagas) + ' cliques em cursos e vagas (' + fmt(U.cliquesCursos) + ' em cursos e ' + fmt(U.cliquesVagas) + ' em vagas); ' +
        fmt(U.preparacao) + ' cliques na preparação para o trabalho (não entram nos cliques em cursos).'
    ];
    if(!U.preparacaoExata) l.push('Preparação para o trabalho: valor mínimo, soma dos itens que aparecem entre os mais clicados do período.');
    l.push('');
    (linhasExtras || []).forEach(function(x){ l.push(x); });
    return l.join('\n');
  }

  window.PainelMetricas = { uso: uso, semana: semana, textoResumo: textoResumo, total: total, sessoes: sessoes };
})();
