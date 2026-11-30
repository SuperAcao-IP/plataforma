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

  /* o seletor entra no cabeçalho, ao lado do período */
  function montarSeletor(){
    var alvo = document.getElementById('controlesUso');
    if(!alvo || document.getElementById('seletorBloco') || !lista().length) return;
    var rot = document.createElement('label');
    rot.className = 'seletor-bloco';
    rot.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:.92rem';
    rot.innerHTML = 'Bloco <select id="seletorBloco" class="campo-sel" aria-label="Filtrar o painel por bloco"><option value="">Todos os blocos</option>' +
      lista().map(function(b){ return '<option value="' + b.id + '">' + b.nome + ' (' + b.municipios.length + ')</option>'; }).join('') + '</select>';
    alvo.insertBefore(rot, alvo.firstChild);
    var sel = document.getElementById('seletorBloco');
    sel.value = atual();
    sel.addEventListener('change', function(){ definir(sel.value); });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarSeletor); else montarSeletor();
})();
