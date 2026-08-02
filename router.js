// O roteador decide antes do modelo. Ele nunca chuta: ou casa a pergunta com um
// registro e um campo que existem de fato, ou devolve "não tenho esse dado" e o
// modelo sequer roda. É aqui que mora a honestidade do app.

import { normalizar } from "./swapi.js";

// Relações que a SWAPI simplesmente não guarda. Cada uma tem uma explicação
// própria porque "não sei" genérico não ajuda ninguém: o valor está em dizer
// onde acaba a base e o que existe no lugar.
const IMPOSSIVEIS = [
  {
    padrao:
      /\b(passou|passa|passaram|esteve|estiveram|visit|foi para|foram para|estiveram em|apareceu em|pisou)\b/,
    motivo:
      "a SWAPI não registra por onde alguém passou — ela guarda o planeta natal, não deslocamentos",
    alternativa: "quem é de um planeta",
  },
  {
    padrao: /\b(matou|mataram|morreu|morreram|morte|assassin|derrotou|venceu)\b/,
    motivo: "não há registro de mortes, batalhas ou desfechos na SWAPI",
    alternativa: "os dados de ficha de um personagem",
  },
  {
    padrao:
      /\b(pai|mae|mãe|filho|filha|irmao|irmã|irmao|irma|familia|família|casou|esposa|marido|parente|filhos)\b/,
    motivo:
      "a SWAPI não tem laços de parentesco — nenhum campo liga uma pessoa a outra por família",
    alternativa: "a ficha de cada personagem separadamente",
  },
  {
    padrao:
      /\b(amigo|amiga|aliado|aliada|inimigo|inimiga|rival|alianca|aliança|afiliac|afiliaç|lado|imperio|império|rebeld|jedi|sith)\b/,
    motivo:
      "não existe campo de afiliação, lado ou ordem — a SWAPI não diz quem é Jedi, Sith, rebelde ou imperial",
    alternativa: "a ficha de um personagem, nave ou planeta",
  },
  {
    padrao: /\b(mestre|aprendiz|padawan|treinou|discipulo|discípulo)\b/,
    motivo: "mestre e aprendiz não são campos da SWAPI",
    alternativa: "a ficha de um personagem",
  },
  {
    padrao:
      /\b(personalidade|carater|caráter|sente|pensa|gosta|odeia|medo|sonho|motivac|motivaç)\b/,
    motivo:
      "a SWAPI é um catálogo de fichas técnicas: não descreve personalidade nem motivação",
    alternativa: "os atributos físicos e técnicos registrados",
  },
  {
    padrao:
      /\b(mais forte|mais poderoso|ganharia|venceria|melhor piloto|duelo|lutou|luta|batalha)\b/,
    motivo:
      "a SWAPI não tem nada sobre combate, força ou desempenho — só ficha técnica",
    alternativa: "comparar dois registros pelos números que existem",
  },
  {
    padrao: /\b(enredo|historia da|história da|o que acontece|resumo do filme|final)\b/,
    motivo: "a SWAPI não guarda enredo, só ficha do filme",
    alternativa: "direção, produção, estreia e o elenco do filme",
  },
];

// Palavras que a pergunta usa como recurso, para listagens e para desempatar.
const RECURSO_POR_PALAVRA = [
  { padrao: /\b(filmes|filme|episodios|episódios|episodio|episódio)\b/, recurso: "films" },
  { padrao: /\b(planetas|planeta|mundos|mundo)\b/, recurso: "planets" },
  { padrao: /\b(naves|nave|espaconaves|espaçonaves|starship)\b/, recurso: "starships" },
  { padrao: /\b(veiculos|veículos|veiculo|veículo)\b/, recurso: "vehicles" },
  { padrao: /\b(especies|espécies|especie|espécie|raca|raça|racas|raças)\b/, recurso: "species" },
  { padrao: /\b(personagens|personagem|pessoas|pessoa|gente)\b/, recurso: "people" },
];

// Que campo a pergunta quer. Entregar a ficha inteira obriga o modelo a
// escolher, e escolher é o que um 0.5B faz pior — ele mistura linhas e inventa
// ligação entre elas. Podado, sobra quase nada para ele errar.
// Os rótulos são os mesmos de ESQUEMA, em swapi.js.
const FOCOS = [
  { padrao: /\b(de onde|planeta natal|natal|origem|vem de|nasceu onde|de que planeta)\b/, rotulos: ["Planeta"] },
  { padrao: /\b(veiculo|veiculos|pilota|controla|dirige|conduz)\b/, rotulos: ["Veículos", "Naves"] },
  { padrao: /\b(nave|naves|espaconave|starship)\b/, rotulos: ["Naves"] },
  { padrao: /\b(altura|alto|alta|tamanho|mede)\b/, rotulos: ["Altura", "Diâmetro", "Comprimento", "Altura média"] },
  { padrao: /\b(peso|massa|pesa)\b/, rotulos: ["Massa"] },
  { padrao: /\b(nasceu|nascimento|idade|quando nasceu)\b/, rotulos: ["Nascimento"] },
  { padrao: /\b(olho|olhos)\b/, rotulos: ["Olhos"] },
  { padrao: /\b(cabelo|cabelos)\b/, rotulos: ["Cabelo"] },
  { padrao: /\b(pele)\b/, rotulos: ["Pele"] },
  { padrao: /\b(genero|sexo)\b/, rotulos: ["Gênero"] },
  { padrao: /\b(clima|tempo|temperatura|frio|quente)\b/, rotulos: ["Clima"] },
  { padrao: /\b(terreno|relevo|paisagem|superficie)\b/, rotulos: ["Terreno"] },
  { padrao: /\b(populacao|habitantes|mora|moram|quantas pessoas)\b/, rotulos: ["População", "Moradores"] },
  { padrao: /\b(gravidade)\b/, rotulos: ["Gravidade"] },
  { padrao: /\b(agua)\b/, rotulos: ["Água"] },
  { padrao: /\b(filme|filmes|aparece|apareceu|episodio)\b/, rotulos: ["Filmes"] },
  { padrao: /\b(diretor|direcao|dirigiu)\b/, rotulos: ["Direção"] },
  { padrao: /\b(estreia|estreou|lancamento|quando saiu)\b/, rotulos: ["Estreia"] },
  { padrao: /\b(fabricante|fabricado|quem fez)\b/, rotulos: ["Fabricante"] },
  { padrao: /\b(modelo)\b/, rotulos: ["Modelo"] },
  { padrao: /\b(classe|tipo de nave)\b/, rotulos: ["Classe"] },
  { padrao: /\b(velocidade|rapid|veloz)\b/, rotulos: ["Velocidade"] },
  { padrao: /\b(tripulacao|tripulantes|pilotos|piloto)\b/, rotulos: ["Tripulação", "Pilotos"] },
  { padrao: /\b(custo|preco|vale|custa)\b/, rotulos: ["Custo"] },
  { padrao: /\b(carga)\b/, rotulos: ["Carga"] },
  { padrao: /\b(especie|raca)\b/, rotulos: ["Espécie"] },
  { padrao: /\b(idioma|lingua|fala)\b/, rotulos: ["Idioma"] },
];

const PLURAL = /\b(quais|quantos|quantas|liste|lista|todos|todas|me mostra|mostre)\b/;

// O card é resposta a pedido, não padrão: só aparece quando a pergunta pede a
// ficha. Nas demais, a resposta é a frase — o dado continua sendo consultado.
const PEDE_FICHA =
  /\b(ficha|fichas|card|cards|detalhes|detalhe|atributos|tabela|especificac|especificaç|dados (de|do|da)|tudo sobre|completa|completo)\b/;

// Pergunta que se apoia na anterior em vez de nomear o registro: "e de onde ele
// vem?". Sem isto a conversa morre aqui, antes mesmo de o modelo rodar.
const ANAFORA =
  /\b(ele|ela|dele|dela|nele|nela|esse|essa|este|esta|isso|isto|lá|la|ali|dai|daí|mesmo|mesma)\b/;

// Tokens curtos que colidem com português comum. "solo" de Han Solo casaria com
// "o solo de Tatooine"; "boba" de Boba Fett casaria com qualquer adjetivo.
const TOKENS_AMBIGUOS = new Set(["solo", "boba", "base", "ray", "rey", "the", "dos", "das"]);

// Tira acento e pontuação mas preserva os espaços, para o teste de palavra
// inteira dos padrões acima. `normalizar` do swapi.js colapsa tudo e serve para
// comparar nomes, não para casar expressão.
function limpar(texto) {
  return String(texto)
    .normalize("NFD")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

export class Router {
  #swapi;
  #porToken = new Map();

  constructor(swapi) {
    this.#swapi = swapi;
    for (const entrada of swapi.indice) {
      for (const bruto of String(entrada.nome).split(/[^\p{L}\p{N}]+/u)) {
        const token = normalizar(bruto);
        if (token.length < 3 || TOKENS_AMBIGUOS.has(token)) continue;
        if (!this.#porToken.has(token)) this.#porToken.set(token, []);
        this.#porToken.get(token).push(entrada);
      }
    }
  }

  // Nome completo primeiro. O índice já vem ordenado do mais longo para o mais
  // curto, então "Luke Skywalker" ganha de "Luke" e "Darth Vader" não é
  // atropelado por um casamento parcial.
  #porNomeCompleto(pergunta) {
    const colapsada = normalizar(pergunta);
    const achados = [];
    for (const entrada of this.#swapi.indice) {
      if (entrada.chave.length < 3) continue;
      if (!colapsada.includes(entrada.chave)) continue;
      if (achados.some((a) => a.chave.includes(entrada.chave))) continue;
      achados.push(entrada);
      if (achados.length === 3) break;
    }
    return achados;
  }

  // Só se o nome completo falhar: "quem é o luke" não contém "lukeskywalker".
  #porToken_(pergunta, recursoPreferido) {
    const palavras = limpar(pergunta).split(" ");
    const candidatos = new Map();
    for (const palavra of palavras) {
      const token = normalizar(palavra);
      for (const entrada of this.#porToken.get(token) ?? []) {
        candidatos.set(entrada.url, entrada);
      }
    }
    let lista = [...candidatos.values()];
    if (recursoPreferido) {
      const filtrado = lista.filter((e) => e.recurso === recursoPreferido);
      if (filtrado.length) lista = filtrado;
    }
    return lista;
  }

  #recursoDaPergunta(pergunta) {
    const limpa = limpar(pergunta);
    for (const { padrao, recurso } of RECURSO_POR_PALAVRA) {
      if (padrao.test(limpa)) return recurso;
    }
    return null;
  }

  // Devolve sempre uma decisão explícita. Nunca `undefined`, nunca "talvez".
  // `anteriores` são as URLs da última resposta: só entram em jogo quando a
  // pergunta usa pronome e não nomeia ninguém.
  decidir(pergunta, anteriores = []) {
    const limpa = limpar(pergunta);
    if (!limpa) return { tipo: "nenhum" };

    const recurso = this.#recursoDaPergunta(pergunta);

    // 1. A relação pedida existe na base? Isso vem antes de tudo: perguntar
    //    "quem passou por Tatooine" casa o nome Tatooine, e sem esta checagem o
    //    app responderia com a ficha do planeta como se fosse a resposta.
    for (const impossivel of IMPOSSIVEIS) {
      if (!impossivel.padrao.test(limpa)) continue;
      const alvos = this.#porNomeCompleto(pergunta);
      const urls = alvos.length
        ? alvos.slice(0, 1).map((a) => a.url)
        : anteriores.slice(0, 1);
      return {
        tipo: "sem-dado",
        motivo: impossivel.motivo,
        alternativa: impossivel.alternativa,
        urls,
      };
    }

    // 2. Algum registro é citado pelo nome?
    let alvos = this.#porNomeCompleto(pergunta);

    if (!alvos.length) {
      const porToken = this.#porToken_(pergunta, recurso);
      if (porToken.length === 1) {
        alvos = porToken;
      } else if (porToken.length > 1) {
        // Vários "Skywalker". Perguntar é mais honesto que escolher um.
        return {
          tipo: "ambiguo",
          opcoes: porToken.slice(0, 8).map((e) => ({ nome: e.nome, url: e.url })),
        };
      }
    }

    const pedeFicha = PEDE_FICHA.test(limpa);

    // Une os focos de todos os padrões que casaram: "de onde vem e o que
    // pilota" quer planeta e veículos, não um ou outro.
    const focos = [
      ...new Set(FOCOS.filter((f) => f.padrao.test(limpa)).flatMap((f) => f.rotulos)),
    ];

    if (alvos.length) {
      return {
        tipo: "fichas",
        urls: alvos.map((a) => a.url),
        mostrarCard: pedeFicha,
        focos,
      };
    }

    // 2b. Ninguém foi nomeado, mas a pergunta aponta para a anterior:
    //     "e de onde ele vem?" logo depois de "quem é o Luke".
    if (anteriores.length && ANAFORA.test(limpa)) {
      return {
        tipo: "fichas",
        urls: anteriores,
        continuacao: true,
        mostrarCard: pedeFicha,
        focos,
      };
    }

    // 3. Sem nome, mas pedindo uma listagem de um recurso.
    if (recurso && PLURAL.test(limpa)) {
      const lista = this.#swapi.lista(recurso);
      return {
        tipo: "lista",
        recurso,
        total: lista.length,
        itens: this.#swapi.indice
          .filter((e) => e.recurso === recurso)
          .map((e) => ({ nome: e.nome, url: e.url }))
          .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
      };
    }

    return { tipo: "nenhum" };
  }
}
