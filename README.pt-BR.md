# swapi-ia — o modelo consulta, não lembra

**Um LLM rodando dentro da sua aba que responde sobre Star Wars com dado real em
vez de memória — o código consulta o fato, o modelo só escreve a frase em volta.**

🇺🇸 [Read this in English](./README.md)

[![Demonstração](https://img.shields.io/badge/demo-GitHub%20Pages-a9f47b?style=flat-square)](https://claudneysessa.github.io/swapi-ia/)
[![WebLLM](https://img.shields.io/badge/WebLLM-0.2.84-3b82f6?style=flat-square)](https://github.com/mlc-ai/web-llm)
[![Dados: SWAPI](https://img.shields.io/badge/dados-SWAPI-f7c948?style=flat-square)](https://swapi.info)
[![Sem build](https://img.shields.io/badge/build-nenhum-999?style=flat-square)](#rodar-localmente)
[![Licença: MIT](https://img.shields.io/badge/licença-MIT-999?style=flat-square)](./LICENSE)

**Demonstração:** https://claudneysessa.github.io/swapi-ia/

> **Escopo.** É um projeto de estudo, não uma enciclopédia de Star Wars. Ele
> responde o que a SWAPI guarda de fato — atributos e vínculos diretos entre
> registros — e recusa, em voz alta, todo o resto.

![Tela de abertura do swapi-ia: o painel lateral com o que se pode perguntar e o que a base não sabe, e o card explicando que o código consulta a SWAPI enquanto o modelo só escreve a frase, com seletor de modelo e um único botão Iniciar](./docs/images/swapi-ia-overview.png)

A abertura declara o contrato antes de baixar qualquer coisa: o que o app faz com
o dado, quanto ele vai buscar e — no painel lateral — a lista exata de perguntas
que ele recusa. O painel não é enfeite: é o contrato do roteador, escrito.

### Depois a conversa, com o modelo na sua GPU

![Animação de uma pergunta sobre o Han Solo sendo digitada e o modelo transmitindo a resposta palavra por palavra dentro do navegador](./docs/images/demo.gif)

Saída real do Qwen2.5-0.5B rodando local, sem edição, começando depois que os
pesos terminaram de baixar. Olhe o que ele acerta e o que não: o filme vem do
registro, e *"protagonista principal"* e *"soldado de guerra"* não vêm — é um 0.5B
enfeitando frase. E é exatamente por isso que os valores exatos são renderizados
pelo código e nunca recitados pelo modelo: peça a `ficha` e cada número na tela
sai direto do JSON.

## A inversão, em um parágrafo

O Qwen2.5-0.5B não sabe Star Wars com precisão. Pergunte a altura do Luke a um
modelo de 500 MB e ele responde com um número plausível e errado, com toda a
confiança do mundo. Aqui ele não responde de memória: o código consulta a
[SWAPI](https://swapi.info), monta a ficha, e o modelo só escreve a frase em
volta. **O modelo deixa de ser a fonte do fato e vira o tradutor.**

Contraponto direto ao
[**IA de Bolso**](https://github.com/claudneysessa/pocket-browser-ai): mesmo
modelo, mesmos parâmetros, mesma base estática sem build. Lá o modelo é uma caixa
fechada sem rede. Aqui ele ganha uma ferramenta.

## O fluxo

```
pergunta
   ↓
[router.js]  casa recurso + campo?  ──não──→  "a API não tem isso; ela tem X"
   ↓ sim                                       (o modelo nem roda)
[swapi.js]   consulta em memória + junções + poda por campo
   ↓
[ficha]      valores exatos, renderizados pelo código (a pedido)
   ↓
[app.js]     prompt restritivo → WebLLM/Qwen → frase de ligação
```

As regras rodam **antes** do modelo. Ele nunca escolhe recurso, nunca planeja
consulta, nunca recita número. Roda uma vez, no fim, só para escrever.

---

## 1. A camada de dados — [`swapi.js`](swapi.js)

### O que a API é, na prática

Levantado dos payloads reais, não da documentação:

| | |
|---|---|
| Base | `https://swapi.info/api` |
| Autenticação | nenhuma |
| Métodos | só `GET` |
| CORS | `Access-Control-Allow-Origin: *` — **chamada direta do browser, sem proxy** |
| Recursos | 6 · **260 registros** no total |
| Busca | **não existe** — `?search=` é ignorado, devolve a lista inteira |
| Paginação | não existe — cada lista vem completa |
| Imagens | **nenhuma** — 56 chaves distintas nos 260 registros, zero de mídia |

O CORS liberado é o que torna o projeto possível sem servidor. A ausência de
busca é o que obriga o casamento de nome a ser local.

### Estratégia: baixar tudo, uma vez

Como não há busca nem paginação e a maior lista tem 45 KB, buscar sob demanda
seria pior em todos os aspectos. O cliente faz **seis GETs em paralelo na
inicialização** e nunca mais toca na rede:

```js
await Promise.all(RECURSOS.map(async (recurso) => {
  const dados = await (await fetch(`${BASE}/${recurso}`)).json();
  this.#porRecurso.set(recurso, dados);
  for (const item of dados) this.#porUrl.set(item.url, { recurso, item });
}));
```

Depois disso monta dois índices:

- **`#porUrl`** — `url → { recurso, registro }`. É o que resolve os vínculos.
- **`#indiceNomes`** — nome normalizado → registro, **ordenado do nome mais longo
  para o mais curto**. Sem essa ordenação, `"Luke"` casaria antes de
  `"Luke Skywalker"` e `"Darth"` atropelaria `"Darth Vader"`.

A normalização tira acento e pontuação, então `C-3PO` e `c3po` caem no mesmo
lugar e `Padmé` casa mesmo digitado sem acento.

### Os vínculos são URLs, e a junção é local

Nenhum campo de relação traz dado embutido — todos trazem URL:

```json
"homeworld": "https://swapi.info/api/planets/1",
"vehicles":  ["https://swapi.info/api/vehicles/14", ".../vehicles/30"]
```

Com tudo em memória, seguir esses links **não custa requisição**: é lookup no
`Map`. Vale também para o sentido inverso — os 10 `residents` de Tatooine viram
10 nomes com zero rede.

O grafo é bidirecional em quase tudo, o que faz quase toda pergunta legítima
caber em um salto:

```
people    → homeworld (1:1) · films · vehicles · starships · species
planets   → residents · films
films     → characters · planets · starships · vehicles · species
species   → homeworld (1:1) · people · films
vehicles  → pilots · films
starships → pilots · films
```

### Campos por recurso

| recurso | n | escalares |
|---|---|---|
| people | 82 | name, height, mass, hair/skin/eye_color, birth_year, gender |
| planets | 60 | name, rotation/orbital_period, diameter, climate, gravity, terrain, surface_water, population |
| films | 6 | title, episode_id, opening_crawl, director, producer, release_date |
| species | 37 | name, classification, designation, average_height/lifespan, language, cores |
| vehicles | 39 | name, model, manufacturer, cost, length, speed, crew, passengers, cargo, consumables, class |
| starships | 36 | idem + hyperdrive_rating, MGLT |

Um único objeto `ESQUEMA` descreve cada recurso uma vez — que campos viram linha
da ficha e que campos são vínculos. É a única fonte do "o que existe", e o
roteador lê dali em vez de de uma segunda lista que poderia divergir.

### Normalização e tradução, na mesma operação

A base tem inconsistências reais: `blond` e `blonde`, `desert` e `deserts`,
`mammal` e `mammals`, e `artic` escrito sem o "c". Os dicionários de tradução
para pt-BR colapsam essas duplicatas de graça.

A formatação também é local: `172` → `1,72 m`, `10465` → `10.465 km`,
`19BBY` → `19 ABY`, `1977-05-25` → `25/05/1977`. Alguns números vêm com vírgula
de milhar (`"1,358"`), que `Number()` transformaria em `NaN`.

### Ausência tem dois significados

```js
const VAZIO = new Set(["unknown", "n/a", "none", "", "unknown/unknown"]);
```

Array vazio é **"não se aplica"**, não "desconhecido" — o Luke tem
`species: []` porque humano é a ausência de espécie na base. Na ficha, a linha
simplesmente não é desenhada, e o campo nunca chega ao modelo. O que ele não vê,
ele não inventa.

---

## 2. O roteador — [`router.js`](router.js)

É o coração do projeto: define o que o app sabe **e o que admite não saber**.
Ele nunca devolve "talvez" — sempre uma decisão explícita.

### Ordem das checagens

**1. A relação pedida existe na base?** Vem antes de tudo. "Quem passou por
Tatooine" casa o nome Tatooine, e sem essa checagem o app devolveria a ficha do
planeta como se fosse resposta. São 8 padrões de recusa, cada um com explicação
própria — "não sei" genérico não ajuda ninguém:

| padrão | por quê |
|---|---|
| passou / esteve / visitou | a SWAPI guarda planeta natal, não deslocamento |
| matou / morreu / derrotou | não há registro de mortes ou batalhas |
| pai / irmão / família | não existe campo de parentesco |
| Jedi / Sith / aliado / lado | não existe campo de afiliação |
| mestre / aprendiz | não são campos da SWAPI |
| personalidade / sente / gosta | é catálogo técnico, não enciclopédia |
| mais forte / venceria / duelo | nada sobre combate ou desempenho |
| enredo / o que acontece | só ficha do filme |

**2. Algum registro é citado?** Nome completo primeiro (índice ordenado do mais
longo), depois token isolado. `"quem é o luke"` não contém `"lukeskywalker"`, daí
a segunda passada. Tokens ambíguos entram num stoplist:

```js
const TOKENS_AMBIGUOS = new Set(["solo", "boba", "base", "ray", "rey", "the", "dos", "das"]);
```

Sem isso, *"qual o **solo** de Tatooine"* casaria com Han **Solo**.

Se o token bate em vários registros — `"skywalker"` acha Luke, Anakin e Shmi —
ele **pergunta qual**, em vez de escolher.

**3. Continuação.** Se ninguém foi nomeado mas a pergunta usa pronome
(`ele`, `dela`, `lá`, `esse`), reaproveita o registro anterior. Sem isso a
conversa morre no roteador: *"e de onde ele vem?"* não tem nome nenhum.

**4. Listagem.** Recurso no plural sem nome citado devolve a lista em chips.

### Poda por campo — a peça que mais melhorou a resposta

`FOCOS` mapeia a pergunta para os rótulos da ficha. Entregar o registro inteiro
obriga o modelo a escolher, e escolher é o que um 0.5B faz pior — ele mistura
linhas e inventa ligação entre elas.

Na pergunta *"quem é o Luke, de onde ele vem e que veículo ele controla"*:

```
antes — 332 caracteres, 12 linhas    depois — 128 caracteres, 4 linhas
Luke Skywalker (Personagem)          Luke Skywalker (Personagem)
- Altura: 1,72 m                     - Planeta: Tatooine
- Massa: 77 kg                       - Veículos: Snowspeeder, Speeder Bike
- Nascimento: 19 ABY                 - Naves: X-wing, Imperial shuttle
- Gênero / Olhos / Cabelo / Pele
- Planeta / Veículos / Naves / Filmes
```

Dois focos casaram na mesma frase — "de onde vem" e "o que pilota" —, então
planeta e veículos vieram juntos. Se um foco não achar nada na ficha, o resumo
volta a entregar tudo: melhor o modelo escolher do que responder sem dado.

---

## 3. A integração com o modelo — [`app.js`](app.js)

### Onde o modelo entra

O WebLLM compila o modelo para WebGPU e expõe uma API compatível com a da
OpenAI. Ele **não tem acesso a rede nenhum** — quem chama a API é o JavaScript.
O modelo recebe texto e devolve texto.

```js
const stream = await engine.chat.completions.create({
  messages: [
    { role: "system", content: SYSTEM_PROMPT },
    ...historico.slice(-MEMORIA),
    { role: "user", content: `Dados:\n${contexto}\n\nPergunta: ${pergunta}` },
  ],
  stream: true,
  temperature: 0.2,
  max_tokens: 220,
});
```

### Por que não function calling

O caminho "óbvio" seria dar `tools` ao modelo e deixá-lo escolher a consulta.
Dois motivos para não: no WebLLM isso é marcado como **WIP**, e um 0.5B não
escolhe ferramenta de forma confiável. Com o roteador determinístico o modelo
roda **uma vez só**, e some justamente a etapa em que ele era o elo fraco.

### O prompt

```
Você lê fichas da SWAPI e responde em português do Brasil.
Use apenas os dados fornecidos. Não acrescente nada que não esteja neles —
nem de memória, nem de dedução.
As mensagens anteriores servem para entender a pergunta, nunca como fonte de fato.
Se um dado não estiver ali, diga que não tem essa informação.
Nunca repita a pergunta: comece já pela resposta.
Responda em 1 a 3 frases, direto, sem listar URLs.
```

**Temperatura em 0.2**, não 0.7. O valor herdado do projeto irmão servia para
conversa criativa; aqui a tarefa é reescrever um dado que já existe, e
criatividade só produz desvio e repetição da pergunta.

### Contexto de conversa, em dois níveis separados

| nível | o que guarda | por quê |
|---|---|---|
| **Roteador** | o último registro citado | resolve `ele`/`dela`/`lá` |
| **Modelo** | até 3 trocas, **só o texto** | dá continuidade sem risco |

A distinção é o que torna isso seguro: o que volta ao modelo é a **frase já
escrita**, nunca a ficha. A pergunta é guardada limpa, sem o bloco `Dados:` —
então o JSON de agora não reaparece no próximo turno. Duas tabelas de campos no
contexto de um 0.5B e ele passa a atribuir a altura de um registro ao outro.

### A lição mais cara do projeto

Tentei ensinar o formato com um exemplo *few-shot* — uma troca falsa usando
dados do planeta Hoth. O resultado, numa pergunta sobre o Luke:

> "O Luke é o personagem principal do filme A New Hope, de 1982. Ele nasceu em
> Tatooine, um planeta no sistema de **Hoth**."

O modelo puxou o Hoth do exemplo e inventou o ano. **Um exemplo de formato não é
contexto neutro** — para um modelo pequeno, tudo que está na janela é fato
disponível. O exemplo foi removido e a poda por campo resolveu o problema
atacando a causa: menos linhas no contexto, menos coisa para costurar errado.

### A ficha é do código, não do modelo

Os valores saem do JSON direto para o DOM. **1,72 m é 1,72 m, sempre.** O modelo
nunca precisa recitar um valor e portanto nunca erra um valor — sobra para ele
só a frase de ligação.

O card aparece **a pedido** ("mostra a ficha do Luke", "ficha do Vader"). Sem
pedido, a resposta vem em texto — o dado é consultado do mesmo jeito. Nas
recusas não há card: a ausência dele é o sinal visual de que a API não tem
aquilo, e vem acompanhada de um chip oferecendo o que existe.

---

## Interface

- **Marca fixa** no topo; a fonte display aparece só em "Star Wars"
- **Painel lateral** de altura inteira com o contrato do roteador em duas abas:
  como perguntar, e onde a base termina
- **Chat** centralizado, 80% da área restante com teto de 840 px
- **Rolagem só no corpo** — campo de pergunta, marca e rodapé ficam parados
- Chips navegam pelo grafo: Tatooine no card do Luke abre o card de Tatooine
- A confirmação é um `<dialog>` com o tema do app; o `window.confirm` nativo não
  aceita estilo e quebra a identidade da tela

As alturas da marca e do rodapé são **medidas por `ResizeObserver`**, não
constantes. Um valor chutado quebrava assim que o rodapé passava para duas
linhas, cortando o botão de enviar.

## Modelos

Seletor na abertura com a VRAM extraída do próprio bundle do WebLLM 0.2.84:

| modelo | VRAM |
|---|---|
| Gemma 3 1B | 711 MB |
| Llama 3.2 1B | 879 MB |
| Qwen2.5 0.5B *(padrão)* | 945 MB |
| Qwen2.5 1.5B | 1.630 MB |
| Gemma 2 2B | 1.895 MB |
| Llama 3.2 3B | 2.264 MB |

Qwen3 e Qwen3.5 ficaram de fora de propósito: têm modo de raciocínio e podem
emitir bloco de "pensamento" antes da resposta — lixo numa bolha de 3 frases.

A escolha é gravada em `localStorage` e o modelo em cache **carrega sozinho** no
F5. O cache é **por origem**: trocar de porta ou usar `127.0.0.1` faz baixar tudo
de novo.

## Rodar localmente

Precisa de servidor estático — o Chrome bloqueia módulos ES carregados por
`file://`, então abrir o `index.html` com dois cliques não funciona.

```bash
git clone https://github.com/claudneysessa/swapi-ia.git
cd swapi-ia
npx serve .          # ou: python -m http.server 8000
```

Abra o endereço impresso no **Chrome ou Edge desktop, com WebGPU**. O primeiro
início baixa os pesos uma vez; os seguintes leem do cache do navegador. Internet
é necessária na primeira vez para os pesos, e em toda execução para as seis
requisições da SWAPI.

## Requisitos e limites

- **WebGPU é obrigatório.** Chrome ou Edge recentes no desktop. A tela de
  abertura avisa em vez de falhar em silêncio.
- **O primeiro carregamento é download real.** De 711 MB a 2,3 GB conforme o
  modelo escolhido. A barra reporta bytes de verdade.
- **O roteador é de padrões.** Pergunta fora do vocabulário previsto cai em
  "não achei esse registro" mesmo quando o dado existe.
- **A frase de ligação continua sendo escrita por um 0.5B.** Os valores estão
  seguros porque o código os renderiza; a prosa em volta ainda pode enfeitar, como
  a animação acima mostra. A garantia é sobre o fato, não sobre contenção
  literária — e pedir a `ficha` é o que põe os valores conferidos na tela ao lado
  da frase.
- **Sem imagem.** A SWAPI é texto puro. Fontes externas que ofereciam retrato por
  id são frágeis — o `starwars-visualguide` responde 403 hoje, e o `akabab` tem
  ids que **não batem** com os da SWAPI (só 16 de 87 coincidem).
- **Sem relação inferida.** Não existe "quem passou por Tatooine". Os dois
  caminhos possíveis falham: `residents` dá 10 nomes e perde o Han Solo;
  cruzar por filmes dá 79 de 82 pessoas, porque Tatooine aparece em 5 dos 6
  filmes. O app diz que não sabe.
- **Sem testes e sem CI.** Sem build para quebrar e sem regra de servidor para
  proteger, um pipeline seria cerimônia — a mesma escolha do projeto irmão. Aqui
  verificar é abrir a página. Só o `pages.yml` roda, e ele apenas publica.

## Privacidade

- Não usa câmera, microfone, localização nem upload.
- A inferência roda na sua GPU. **Nenhuma pergunta e nenhuma resposta sai do
  dispositivo.**
- Três destinos de rede, todos públicos e só de leitura: `swapi.info` para as
  seis listas, `esm.run` para a biblioteca WebLLM em versão fixa, e o repositório
  de modelos da MLC para os pesos.
- Os pesos e o id do modelo escolhido ficam no armazenamento do próprio navegador
  (Cache Storage e `localStorage`) e saem pelo botão **Remover do cache**.

## Roadmap

Entregue:

- [x] Seis recursos da SWAPI em memória, com junções reversas
- [x] Roteador determinístico com 8 padrões de recusa explicados
- [x] Poda por campo guiada pela pergunta
- [x] Ficha renderizada pelo código, com navegação do grafo por chips
- [x] Seletor de modelos com detecção de cache e escolha persistida

Próximos passos possíveis, em ordem de custo:

- [ ] Ampliar o vocabulário do roteador a partir das perguntas que caíram em
      "não achei esse registro" — a medida honesta de cobertura
- [ ] Comparar as respostas dos seis modelos oferecidos no mesmo conjunto de
      perguntas
- [ ] Levar a inferência para um Web Worker, para a interface não travar durante
      a geração
- [ ] Oferecer resposta em inglês, o que é quase só um segundo dicionário de
      rótulos
- [ ] Medir e exibir tokens por segundo reais por dispositivo

## Créditos

- [SWAPI](https://swapi.info) — a fonte dos dados de Star Wars, lida direto do
  navegador.
- [WebLLM / MLC AI](https://github.com/mlc-ai/web-llm) — o runtime que compila e
  executa o modelo no navegador.
- [Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct) —
  modelo do time Qwen, da Alibaba Cloud, quantizado pela MLC AI. Gemma e Llama no
  seletor pertencem a Google e Meta, respectivamente.
- **SF Distant Galaxy**, da [ShyFonts](http://www.shyfonts.com/) — fonte display
  usada só na marca "Star Wars". Freeware; o pacote completo e sua documentação
  original são redistribuídos em [`fonts/`](fonts/) como os termos exigem.

Código da aplicação, roteador, interface e documentação de
**Claudney Sarti Sessa**, no curso de pós-graduação *Engenharia de Software com
IA Aplicada*. Os modelos não são meus — a contribuição aqui é de engenharia:
tornar um modelo pequeno confiável tirando dele a responsabilidade pelo fato.

## Marcas

Projeto de fã, não oficial, sem vínculo com a Lucasfilm Ltd. ou a The Walt Disney
Company e sem endosso delas. *Star Wars* e todos os nomes, logotipos e insígnias
relacionados são marcas de seus respectivos titulares.

## Licença

[MIT](./LICENSE) — vale para o código da aplicação e para esta documentação.
**Não** vale para os dados da SWAPI, os pesos dos modelos, a biblioteca WebLLM
nem o pacote em `fonts/`, cada um sob os termos de seu próprio autor.
