/* =====================================================================
   PAINEL · oferta ATUAL de cursos presenciais (dados/oferta-atual.json)
   O arquivo é gerado todo domingo por scripts/atualizar-historico.js, junto com o histórico. Ele traz, para cada curso
   presencial (origem + título), os municípios em que ele está sendo oferecido AGORA. Curso que saiu de um município não
   está aqui; o que já esteve em cada lugar continua em dados/historico-cursos.json (campo "municipios", acumulado).

   Regra de contagem: a unidade é município + título + origem.
   · Ofertas = soma, por município, dos cursos oferecidos nele (o mesmo curso em 3 municípios = 3 ofertas).
   · Cursos distintos = título + origem, contados uma vez, num conjunto de municípios (bloco, programa).
   Se o arquivo não existir (ainda não foi gerado), disponivel() é falso e as telas voltam à contagem pelo histórico
   acumulado, dizendo isso na tela.
   ===================================================================== */
(function(){
  'use strict';
  var estado = { dados: null, porMun: {}, porK: {}, promessa: null };

  function indexar(){
    estado.porMun = {}; estado.porK = {};
    if(!estado.dados) return;
    estado.dados.ofertas.forEach(function(o){
      estado.porK[o.k] = o;
      o.municipios.forEach(function(m){ (estado.porMun[m] = estado.porMun[m] || []).push(o); });
    });
  }
  function ler(){
    return fetch('dados/oferta-atual.json', { cache: 'no-cache' })
      .then(function(r){ return r.ok ? r.json() : null; })
      .catch(function(){ return null; })
      .then(function(j){
        estado.dados = (j && Array.isArray(j.ofertas)) ? j : null;
        indexar();
        try{ window.dispatchEvent(new CustomEvent('painel:oferta')); }catch(e){}
        return estado.dados;
      });
  }
  function carregar(){ if(!estado.promessa) estado.promessa = ler(); return estado.promessa; }
  function recarregar(){ estado.promessa = ler(); return estado.promessa; }

  function doMunicipio(m){ return estado.porMun[m] || []; }
  /* cursos distintos (origem + título) em qualquer um dos municípios da lista */
  function distintosEm(ms){
    var visto = {}, out = [];
    ms.forEach(function(m){ doMunicipio(m).forEach(function(o){ if(!visto[o.k]){ visto[o.k] = 1; out.push(o); } }); });
    return out;
  }
  /* ofertas (município + título + origem) nos municípios da lista */
  function totalOfertas(ms){ return ms.reduce(function(n, m){ return n + doMunicipio(m).length; }, 0); }

  window.PainelOferta = {
    carregar: carregar, recarregar: recarregar,
    disponivel: function(){ return !!estado.dados; },
    atualizado: function(){ return estado.dados ? estado.dados.atualizado : ''; },
    todos: function(){ return estado.dados ? estado.dados.ofertas : []; },
    porChave: function(k){ return estado.porK[k] || null; },
    doMunicipio: doMunicipio, distintosEm: distintosEm, totalOfertas: totalOfertas
  };
})();
