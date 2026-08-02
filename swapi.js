// Cliente da SWAPI. Baixa as seis listas uma vez e nunca mais toca na rede:
// são 260 registros, a maior lista com 45 KB. Depois disso tudo é memória,
// inclusive as junções reversas, que na API só existem como URL.

const BASE = "https://swapi.info/api";
const RECURSOS = [
  "people",
  "planets",
  "films",
  "species",
  "vehicles",
  "starships",
];

// A API não tem busca (`?search=` é ignorado) e mistura grafias: `blond` e
// `blonde`, `desert` e `deserts`, `mammal` e `mammals`, `artic` sem o "c".
// Traduzir e normalizar é a mesma operação.
const CORES = {
  auburn: "ruivo",
  black: "preto",
  blond: "loiro",
  blonde: "loiro",
  blue: "azul",
  "blue-gray": "azul-acinzentado",
  brown: "castanho",
  "brown mottle": "castanho manchado",
  dark: "escura",
  fair: "clara",
  gold: "dourada",
  green: "verde",
  "green-tan": "verde-amarelada",
  "mottled green": "verde manchada",
  grey: "cinza",
  hazel: "mel",
  light: "clara",
  metal: "metálica",
  orange: "laranja",
  pale: "pálida",
  pink: "rosa",
  red: "vermelho",
  silver: "prateada",
  tan: "bronzeada",
  white: "branco",
  yellow: "amarelo",
};

const GENERO = {
  male: "masculino",
  female: "feminino",
  hermaphrodite: "hermafrodita",
};

const CLIMA = {
  arid: "árido",
  artic: "ártico",
  subartic: "subártico",
  "artificial temperate": "temperado artificial",
  frigid: "glacial",
  frozen: "congelado",
  hot: "quente",
  humid: "úmido",
  moist: "úmido",
  murky: "turvo",
  polluted: "poluído",
  rocky: "rochoso",
  superheated: "superaquecido",
  temperate: "temperado",
  tropical: "tropical",
  windy: "ventoso",
};

const TERRENO = {
  "acid pools": "poças de ácido",
  "airless asteroid": "asteroide sem atmosfera",
  ash: "cinzas",
  barren: "estéril",
  bogs: "pântanos",
  canyons: "cânions",
  caves: "cavernas",
  cities: "cidades",
  cityscape: "área urbana",
  cliffs: "penhascos",
  desert: "deserto",
  deserts: "deserto",
  "rocky deserts": "desertos rochosos",
  fields: "campos",
  forests: "florestas",
  "fungus forests": "florestas de fungos",
  "gas giant": "gigante gasoso",
  glaciers: "geleiras",
  grass: "campo aberto",
  grasslands: "pradarias",
  "grassy hills": "colinas gramadas",
  hills: "colinas",
  "ice canyons": "cânions de gelo",
  "ice caves": "cavernas de gelo",
  islands: "ilhas",
  "rocky islands": "ilhas rochosas",
  jungle: "selva",
  jungles: "selvas",
  lakes: "lagos",
  "lava rivers": "rios de lava",
  mesas: "mesas",
  mountain: "montanha",
  "mountain ranges": "cadeias de montanhas",
  mountains: "montanhas",
  ocean: "oceano",
  oceans: "oceanos",
  plains: "planícies",
  plateaus: "platôs",
  rainforests: "florestas tropicais",
  reefs: "recifes",
  rivers: "rios",
  rock: "rocha",
  "rock arches": "arcos de rocha",
  rocky: "rochoso",
  "rocky canyons": "cânions rochosos",
  savanna: "savana",
  savannah: "savana",
  savannahs: "savanas",
  savannas: "savanas",
  scrublands: "matagais",
  seas: "mares",
  sinkholes: "dolinas",
  swamp: "pântano",
  swamps: "pântanos",
  "toxic cloudsea": "mar de nuvens tóxicas",
  tundra: "tundra",
  urban: "urbano",
  valleys: "vales",
  verdant: "verdejante",
  vines: "vinhas",
  volcanoes: "vulcões",
};

const CLASSIFICACAO = {
  amphibian: "anfíbio",
  artificial: "artificial",
  gastropod: "gastrópode",
  insectoid: "insetoide",
  mammal: "mamífero",
  mammals: "mamífero",
  reptile: "réptil",
  reptilian: "reptiliano",
  sentient: "senciente",
};

const ROMANOS = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

// "unknown", "n/a" e "none" não são valores: são ausência. A ficha não desenha
// a linha, e o modelo nunca vê o campo — assim ele não tem o que inventar.
const VAZIO = new Set(["unknown", "n/a", "none", "", "unknown/unknown"]);

function ausente(valor) {
  return valor == null || VAZIO.has(String(valor).trim().toLowerCase());
}

// Traduz uma lista separada por vírgula, item a item, preservando o que não
// estiver no dicionário em vez de esconder o valor original.
function traduzirLista(valor, dicionario) {
  return String(valor)
    .split(",")
    .map((parte) => {
      const chave = parte.trim().toLowerCase();
      return dicionario[chave] ?? parte.trim();
    })
    .join(", ");
}

// Alguns números vêm com vírgula de milhar ("1,358"). Number() devolveria NaN.
function numero(valor) {
  const limpo = String(valor).replace(/,/g, "");
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

function decimal(valor, casas = 0) {
  const n = numero(valor);
  if (n === null) return null;
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}

// 19BBY é "antes da Batalha de Yavin"; em português, ABY. O sufixo ABY da API
// ("depois") vira DBY, senão a sigla colidiria.
function ano(valor) {
  const texto = String(valor).trim().toUpperCase();
  const m = texto.match(/^([\d.]+)\s*(BBY|ABY)$/);
  if (!m) return { valor: texto, unidade: null };
  const n = decimal(m[1], m[1].includes(".") ? 1 : 0);
  return { valor: n ?? m[1], unidade: m[2] === "BBY" ? "ABY" : "DBY" };
}

function data(valor) {
  const m = String(valor).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(valor);
}

// Descreve cada recurso uma vez: como se chama, que campos viram linha da ficha
// e que campos são vínculos. É a única fonte do "o que existe" — o roteador lê
// daqui, e não de uma segunda lista que poderia divergir.
const ESQUEMA = {
  people: {
    tipo: "Personagem",
    artigo: "o personagem",
    rotulo: "name",
    campos: [
      {
        chave: "height",
        rotulo: "Altura",
        formato: (v) => ({ valor: decimal(numero(v) / 100, 2), unidade: "m" }),
      },
      {
        chave: "mass",
        rotulo: "Massa",
        formato: (v) => ({ valor: decimal(v), unidade: "kg" }),
      },
      { chave: "birth_year", rotulo: "Nascimento", formato: ano },
      {
        chave: "gender",
        rotulo: "Gênero",
        formato: (v) => ({ valor: GENERO[v.toLowerCase()] ?? v }),
      },
      {
        chave: "eye_color",
        rotulo: "Olhos",
        formato: (v) => ({ valor: traduzirLista(v, CORES) }),
      },
      {
        chave: "hair_color",
        rotulo: "Cabelo",
        formato: (v) => ({ valor: traduzirLista(v, CORES) }),
      },
      {
        chave: "skin_color",
        rotulo: "Pele",
        formato: (v) => ({ valor: traduzirLista(v, CORES) }),
      },
    ],
    vinculos: [
      { chave: "homeworld", rotulo: "Planeta" },
      { chave: "species", rotulo: "Espécie" },
      { chave: "vehicles", rotulo: "Veículos" },
      { chave: "starships", rotulo: "Naves" },
      { chave: "films", rotulo: "Filmes" },
    ],
  },

  planets: {
    tipo: "Planeta",
    artigo: "o planeta",
    rotulo: "name",
    campos: [
      {
        chave: "climate",
        rotulo: "Clima",
        formato: (v) => ({ valor: traduzirLista(v, CLIMA) }),
      },
      {
        chave: "terrain",
        rotulo: "Terreno",
        formato: (v) => ({ valor: traduzirLista(v, TERRENO) }),
      },
      {
        chave: "diameter",
        rotulo: "Diâmetro",
        formato: (v) => ({ valor: decimal(v), unidade: "km" }),
      },
      {
        chave: "gravity",
        rotulo: "Gravidade",
        formato: (v) => ({ valor: String(v).replace(/standard/i, "padrão") }),
      },
      {
        chave: "population",
        rotulo: "População",
        formato: (v) => ({ valor: decimal(v) }),
      },
      {
        chave: "surface_water",
        rotulo: "Água",
        formato: (v) => ({ valor: decimal(v), unidade: "%" }),
      },
      {
        chave: "rotation_period",
        rotulo: "Dia",
        formato: (v) => ({ valor: decimal(v), unidade: "h" }),
      },
      {
        chave: "orbital_period",
        rotulo: "Ano",
        formato: (v) => ({ valor: decimal(v), unidade: "dias" }),
      },
    ],
    vinculos: [
      { chave: "residents", rotulo: "Moradores" },
      { chave: "films", rotulo: "Filmes" },
    ],
  },

  films: {
    tipo: "Filme",
    artigo: "o filme",
    rotulo: "title",
    subtitulo: (r) => `Episódio ${ROMANOS[r.episode_id] ?? r.episode_id}`,
    campos: [
      { chave: "director", rotulo: "Direção", formato: (v) => ({ valor: v }) },
      { chave: "producer", rotulo: "Produção", formato: (v) => ({ valor: v }) },
      {
        chave: "release_date",
        rotulo: "Estreia",
        formato: (v) => ({ valor: data(v) }),
      },
    ],
    vinculos: [
      { chave: "characters", rotulo: "Personagens" },
      { chave: "planets", rotulo: "Planetas" },
      { chave: "starships", rotulo: "Naves" },
      { chave: "vehicles", rotulo: "Veículos" },
      { chave: "species", rotulo: "Espécies" },
    ],
  },

  species: {
    tipo: "Espécie",
    artigo: "a espécie",
    rotulo: "name",
    campos: [
      {
        chave: "classification",
        rotulo: "Classificação",
        formato: (v) => ({ valor: traduzirLista(v, CLASSIFICACAO) }),
      },
      {
        chave: "designation",
        rotulo: "Designação",
        formato: (v) => ({ valor: traduzirLista(v, CLASSIFICACAO) }),
      },
      {
        chave: "average_height",
        rotulo: "Altura média",
        formato: (v) => ({ valor: decimal(numero(v) / 100, 2), unidade: "m" }),
      },
      {
        chave: "average_lifespan",
        rotulo: "Longevidade",
        formato: (v) => ({ valor: decimal(v), unidade: "anos" }),
      },
      { chave: "language", rotulo: "Idioma", formato: (v) => ({ valor: v }) },
      {
        chave: "eye_colors",
        rotulo: "Olhos",
        formato: (v) => ({ valor: traduzirLista(v, CORES) }),
      },
      {
        chave: "hair_colors",
        rotulo: "Cabelo",
        formato: (v) => ({ valor: traduzirLista(v, CORES) }),
      },
      {
        chave: "skin_colors",
        rotulo: "Pele",
        formato: (v) => ({ valor: traduzirLista(v, CORES) }),
      },
    ],
    vinculos: [
      { chave: "homeworld", rotulo: "Planeta" },
      { chave: "people", rotulo: "Membros" },
      { chave: "films", rotulo: "Filmes" },
    ],
  },

  vehicles: {
    tipo: "Veículo",
    artigo: "o veículo",
    rotulo: "name",
    campos: veiculoCampos(),
    vinculos: [
      { chave: "pilots", rotulo: "Pilotos" },
      { chave: "films", rotulo: "Filmes" },
    ],
  },

  starships: {
    tipo: "Nave estelar",
    artigo: "a nave",
    rotulo: "name",
    campos: [
      ...veiculoCampos(),
      {
        chave: "hyperdrive_rating",
        rotulo: "Hyperdrive",
        formato: (v) => ({ valor: decimal(v, 1) }),
      },
      { chave: "MGLT", rotulo: "MGLT", formato: (v) => ({ valor: decimal(v) }) },
    ],
    vinculos: [
      { chave: "pilots", rotulo: "Pilotos" },
      { chave: "films", rotulo: "Filmes" },
    ],
  },
};

// Veículo e nave compartilham quase toda a ficha técnica.
function veiculoCampos() {
  return [
    { chave: "model", rotulo: "Modelo", formato: (v) => ({ valor: v }) },
    { chave: "manufacturer", rotulo: "Fabricante", formato: (v) => ({ valor: v }) },
    {
      chave: "vehicle_class",
      rotulo: "Classe",
      formato: (v) => ({ valor: v }),
    },
    {
      chave: "starship_class",
      rotulo: "Classe",
      formato: (v) => ({ valor: v }),
    },
    {
      chave: "length",
      rotulo: "Comprimento",
      formato: (v) => ({ valor: decimal(v, 1), unidade: "m" }),
    },
    {
      chave: "max_atmosphering_speed",
      rotulo: "Velocidade",
      formato: (v) => ({ valor: decimal(v), unidade: "km/h" }),
    },
    { chave: "crew", rotulo: "Tripulação", formato: (v) => ({ valor: v }) },
    { chave: "passengers", rotulo: "Passageiros", formato: (v) => ({ valor: v }) },
    {
      chave: "cargo_capacity",
      rotulo: "Carga",
      formato: (v) => ({ valor: decimal(v), unidade: "kg" }),
    },
    { chave: "consumables", rotulo: "Autonomia", formato: (v) => ({ valor: v }) },
    {
      chave: "cost_in_credits",
      rotulo: "Custo",
      formato: (v) => ({ valor: decimal(v), unidade: "créditos" }),
    },
  ];
}

// Chave de comparação: sem acento, sem pontuação, minúscula. "C-3PO" e "c3po"
// caem no mesmo lugar, e "Padmé" casa mesmo digitado sem o acento.
export function normalizar(texto) {
  return String(texto)
    .normalize("NFD")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

export class Swapi {
  #porUrl = new Map();
  #porRecurso = new Map();
  #indiceNomes = [];

  get recursos() {
    return RECURSOS;
  }

  get indice() {
    return this.#indiceNomes;
  }

  lista(recurso) {
    return this.#porRecurso.get(recurso) ?? [];
  }

  registro(url) {
    return this.#porUrl.get(url) ?? null;
  }

  // Uma passada só: seis GETs em paralelo, depois um índice de nomes que serve
  // tanto para o roteador quanto para as junções reversas.
  async carregar(aoProgredir) {
    let prontos = 0;
    await Promise.all(
      RECURSOS.map(async (recurso) => {
        const resposta = await fetch(`${BASE}/${recurso}`);
        if (!resposta.ok) {
          throw new Error(`SWAPI respondeu ${resposta.status} em /${recurso}`);
        }
        const dados = await resposta.json();
        this.#porRecurso.set(recurso, dados);
        for (const item of dados) {
          this.#porUrl.set(item.url, { recurso, item });
        }
        prontos += 1;
        aoProgredir?.(prontos / RECURSOS.length, recurso);
      }),
    );

    for (const [url, { recurso, item }] of this.#porUrl) {
      const nome = item[ESQUEMA[recurso].rotulo];
      this.#indiceNomes.push({ url, recurso, nome, chave: normalizar(nome) });
    }
    // Nome mais longo primeiro: "Luke Skywalker" ganha de "Luke" quando os dois
    // casariam, e "Darth Vader" não é atropelado por um "Darth" mais curto.
    this.#indiceNomes.sort((a, b) => b.chave.length - a.chave.length);
  }

  nomeDe(url) {
    const alvo = this.registro(url);
    if (!alvo) return null;
    return alvo.item[ESQUEMA[alvo.recurso].rotulo];
  }

  // Monta a ficha: linhas de dado já formatadas e vínculos já resolvidos em
  // nome. Campos ausentes somem aqui, antes de chegarem à tela ou ao prompt.
  ficha(url) {
    const alvo = this.registro(url);
    if (!alvo) return null;
    const { recurso, item } = alvo;
    const esquema = ESQUEMA[recurso];

    const dados = [];
    for (const campo of esquema.campos) {
      const bruto = item[campo.chave];
      if (ausente(bruto)) continue;
      const { valor, unidade } = campo.formato(bruto);
      if (ausente(valor)) continue;
      dados.push({ rotulo: campo.rotulo, valor, unidade: unidade ?? null });
    }

    const vinculos = [];
    for (const vinculo of esquema.vinculos) {
      const bruto = item[vinculo.chave];
      const urls = Array.isArray(bruto) ? bruto : bruto ? [bruto] : [];
      const itens = urls
        .map((u) => ({ url: u, nome: this.nomeDe(u) }))
        .filter((i) => i.nome);
      if (!itens.length) continue;
      vinculos.push({ rotulo: vinculo.rotulo, itens });
    }

    return {
      url,
      recurso,
      tipo: esquema.tipo,
      artigo: esquema.artigo,
      nome: item[esquema.rotulo],
      subtitulo: esquema.subtitulo?.(item) ?? null,
      dados,
      vinculos,
    };
  }

  // Texto curto entregue ao modelo. É a poda: sem URL, sem campo vazio, sem os
  // 10 moradores de Tatooine em forma de link afogando um contexto de 0.5B.
  // Com `focos`, entrega só os rótulos pedidos — quanto menos linhas o modelo
  // recebe, menos ele tem para confundir ou inventar ligação entre elas.
  resumo(ficha, focos = [], limiteVinculos = 4) {
    const querer = (rotulo) => !focos.length || focos.includes(rotulo);

    const dados = ficha.dados.filter((d) => querer(d.rotulo));
    const vinculos = ficha.vinculos.filter((v) => querer(v.rotulo));

    // Foco que não achou nada na ficha volta atrás e entrega tudo: melhor o
    // modelo escolher do que responder sem dado nenhum.
    const vazio = focos.length && !dados.length && !vinculos.length;
    const usarDados = vazio ? ficha.dados : dados;
    const usarVinculos = vazio ? ficha.vinculos : vinculos;

    const linhas = [
      `${ficha.nome} (${ficha.tipo}${ficha.subtitulo ? `, ${ficha.subtitulo}` : ""})`,
    ];
    for (const d of usarDados) {
      linhas.push(`- ${d.rotulo}: ${d.valor}${d.unidade ? ` ${d.unidade}` : ""}`);
    }
    for (const v of usarVinculos) {
      const nomes = v.itens.slice(0, limiteVinculos).map((i) => i.nome);
      const resto = v.itens.length - nomes.length;
      linhas.push(
        `- ${v.rotulo}: ${nomes.join(", ")}${resto > 0 ? ` e mais ${resto}` : ""}`,
      );
    }
    return linhas.join("\n");
  }
}

export { ESQUEMA };
