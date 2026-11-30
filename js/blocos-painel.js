/* Seletor de BLOCO do painel de acompanhamento (Bloco Piloto, Bloco 2, Bloco 3), compartilhado por todas as abas.
   A lista de blocos vem de dados/blocos.js. A escolha fica na aba do navegador (sessionStorage) e, quando muda, avisa as abas
   com o evento "painel:bloco". Cada aba lê window.PainelBloco.municipios(): lista de municípios do bloco, ou null para "todos". */
(function(){
  var CHAVE = 'sa_bloco';
  function lista(){ return (typeof BLOCOS !== 'undefined' && BLOCOS) ? BLOCOS : []; }
  function atual(){ try{ return sessionStorage.getItem(CHAVE) || ''; }catch(_){ return ''; } }
  function achar(id){ return lista().filter(function(b){ return b.id === id; })[0] || null; }
  function municipios(){ var b = achar(atual()); return b ? b.municipios : null; }
  function nome(){ var b = achar(atual()); return b ? b.nome : ''; }
  function definir(id){
    try{ if(id) sessionStorage.setItem(CHAVE, id); else sessionStorage.removeItem(CHAVE); }catch(_){}
    window.dispatchEvent(new CustomEvent('painel:bloco', { detail: { id: id } }));
  }
  window.PainelBloco = { lista: lista, atual: atual, municipios: municipios, nome: nome, definir: definir };

  /* o seletor fica numa barra PRÓPRIA, logo acima das abas: o bloco de controles do período (#controlesUso) some fora de
     "Visão geral" e "Uso do portal", e o filtro continuava valendo nas outras abas sem aparecer em lugar nenhum */
  function montarSeletor(){
    if(document.getElementById('seletorBloco') || !lista().length) return;
    var abas = document.querySelector('.abas');
    var alvo = abas ? abas.parentNode : document.getElementById('controlesUso');
    if(!alvo) return;
    var rot = document.createElement('label');
    rot.className = 'seletor-bloco';
    rot.style.cssText = 'display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:.95rem';
    rot.innerHTML = 'Bloco <select id="seletorBloco" class="campo-sel" aria-label="Filtrar todas as abas do painel por bloco"><option value="">Todos os blocos</option>' +
      lista().map(function(b){ return '<option value="' + b.id + '">' + b.nome + ' (' + b.municipios.length + ')</option>'; }).join('') + '</select>';
    var barra = document.createElement('div');
    barra.id = 'barraBloco';
    barra.className = 'no-print';
    barra.style.cssText = 'display:flex;justify-content:flex-end;align-items:center;gap:10px;padding:8px 0 6px;flex-wrap:wrap';
    var dica = document.createElement('span');
    dica.className = 'status';
    dica.id = 'blocoDica';
    barra.appendChild(dica);
    barra.appendChild(rot);
    if(abas) alvo.insertBefore(barra, abas); else alvo.appendChild(barra);
    var sel = document.getElementById('seletorBloco');
    sel.value = atual();
    function dizer(){ dica.textContent = atual() ? 'Filtrando todas as abas: ' + nome() : 'Vale para todas as abas'; }
    dizer();
    sel.addEventListener('change', function(){ definir(sel.value); dizer(); });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarSeletor); else montarSeletor();
})();
