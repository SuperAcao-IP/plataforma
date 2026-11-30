/* Blocos do programa SuperAção SP: grupos de municípios acompanhados à parte.
   FONTE ÚNICA: o painel de acompanhamento (filtro "Bloco" e comparativo) e o resumo semanal leem este arquivo.
   Para mudar um bloco, edite só aqui. Os nomes dos municípios precisam ser iguais aos de dados/municipios.js. */
const BLOCOS = [
  { id: "piloto", nome: "Bloco Piloto", municipios: ["Barueri", "Cabreúva", "Campinas", "Embu das Artes", "Itaquaquecetuba", "Paulínia", "São Roque", "São Vicente"] },
  { id: "bloco2", nome: "Bloco 2", municipios: ["Carapicuíba", "Caieiras", "Cajamar", "Cotia", "Diadema", "Guarulhos", "Mauá", "Osasco", "Santana de Parnaíba", "Santo André", "São Bernardo do Campo", "Taboão da Serra"] },
  { id: "bloco3", nome: "Bloco 3", municipios: ["Americana", "Araras", "Cordeirópolis", "Elias Fausto", "Holambra", "Indaiatuba", "Iracemápolis", "Itatiba", "Itu", "Itupeva", "Jaguariúna", "Jarinu", "Jundiaí", "Limeira", "Louveira", "Mairinque", "Mogi Mirim", "Monte Mor", "Nova Odessa", "Pedreira", "Santa Bárbara d'Oeste", "Santa Gertrudes", "Santo Antônio de Posse", "Sumaré", "Valinhos", "Várzea Paulista", "Vinhedo"] }
];
