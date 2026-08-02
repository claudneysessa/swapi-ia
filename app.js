// swapi-ia — o modelo não é a fonte do fato, é o tradutor.
// O roteador decide, o cliente consulta, a ficha mostra o valor exato, e o
// modelo entra só no fim para escrever a frase de ligação.
import {
  CreateMLCEngine,
  hasModelInCache,
  deleteModelAllInfoInCache,
} from "https://esm.run/@mlc-ai/web-llm@0.2.84";

import { Swapi } from "./swapi.js";
import { Router } from "./router.js";

// Candidatos para comparar. VRAM extraída do próprio bundle do WebLLM 0.2.84.
// Fora da lista de propósito: Qwen3 e Qwen3.5 têm modo de raciocínio e podem
// emitir bloco de "pensamento" antes da resposta — lixo numa bolha de 3 frases.
const MODELOS = [
  { id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", nome: "Qwen2.5 0.5B", mb: 945 },
  { id: "gemma3-1b-it-q4f16_1-MLC", nome: "Gemma 3 1B", mb: 711 },
  { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", nome: "Llama 3.2 1B", mb: 879 },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", nome: "Qwen2.5 1.5B", mb: 1630 },
  { id: "gemma-2-2b-it-q4f16_1-MLC", nome: "Gemma 2 2B", mb: 1895 },
  { id: "Llama-3.2-3B-Instruct-q4f16_1-MLC", nome: "Llama 3.2 3B", mb: 2264 },
];

// A escolha sobrevive ao F5. Sem isto o seletor volta ao primeiro da lista e
// consulta o cache do modelo errado — o que parece cache perdido, mas é só a
// pergunta errada sendo feita.
const CHAVE_MODELO = "swapi-ia:modelo";

function modeloSalvo() {
  try {
    const salvo = localStorage.getItem(CHAVE_MODELO);
    return MODELOS.some((m) => m.id === salvo) ? salvo : null;
  } catch {
    return null;
  }
}

let MODEL_ID = modeloSalvo() ?? MODELOS[0].id;

function modeloAtual() {
  return MODELOS.find((m) => m.id === MODEL_ID) ?? MODELOS[0];
}
// 0.7 é temperatura de conversa criativa. Aqui a tarefa é reescrever um dado
// que já existe — criatividade só produz desvio e repetição da pergunta.
const TEMPERATURE = 0.2;
const MAX_TOKENS = 220;

// Cinco linhas, cada uma travando uma falha observada em modelo pequeno:
// inventar de memória, deduzir o que não foi dado, despejar link e se alongar
// até o corte do max_tokens.
const SYSTEM_PROMPT = [
  "Você lê fichas da SWAPI e responde em português do Brasil.",
  "Use apenas os dados fornecidos. Não acrescente nada que não esteja neles —",
  "nem de memória, nem de dedução.",
  "As mensagens anteriores servem para entender a pergunta, nunca como fonte de fato.",
  "Se um dado não estiver ali, diga que não tem essa informação.",
  "Nunca repita a pergunta: comece já pela resposta.",
  "Responda em 1 a 3 frases, direto, sem listar URLs.",
].join(" ");

// Sem exemplo de formato aqui, e por um motivo caro: uma troca falsa com dados
// do Hoth fez o modelo responder "Tatooine, um planeta no sistema de Hoth".
// Qualquer fato colocado no contexto vira fato disponível para ele. O contexto
// carrega só o registro perguntado.

// Quantas mensagens do diálogo voltam ao modelo. Três trocas: o bastante para
// "e a altura dele?" fazer sentido, sem encher o contexto curto do 0.5B.
const MEMORIA = 6;

const CHIPS_VISIVEIS = 6;

const el = {
  welcome: document.getElementById("welcome"),
  chat: document.getElementById("chat"),
  start: document.getElementById("start"),
  status: document.getElementById("status"),
  progress: document.getElementById("progress"),
  progressBar: document.getElementById("progress-bar"),
  remove: document.getElementById("remove"),
  modelo: document.getElementById("modelo"),
  modal: document.getElementById("modal"),
  modalTitulo: document.getElementById("modal-titulo"),
  modalTexto: document.getElementById("modal-texto"),
  modalSim: document.getElementById("modal-sim"),
  modalNao: document.getElementById("modal-nao"),
  barModelo: document.getElementById("bar-modelo"),
  log: document.getElementById("log"),
  composer: document.getElementById("composer"),
  input: document.getElementById("input"),
  send: document.getElementById("send"),
};

let engine = null;
let generating = false;
const swapi = new Swapi();
let router = null;
// Único estado entre perguntas: de quem se falou por último. O modelo continua
// sem memória — juntar duas fichas no contexto de um 0.5B faz ele trocar os
// valores de uma pelos da outra.
// Carrega sozinho quando o modelo já está em cache. Só desliga depois de
// remover do cache, senão a tela de escolha se fecharia sozinha ao aparecer.
let autoIniciar = true;
let ultimos = [];
// O diálogo, só como texto. Nenhuma ficha antiga volta ao modelo em forma de
// tabela de campos — é isso que o impede de trocar os valores de um registro
// pelos de outro. O dado bruto que entra é sempre só o da pergunta atual.
let historico = [];

// Confirmação com o tema do app. `showModal` já entrega foco preso e Esc.
function confirmar(titulo, texto, rotuloSim = "Remover") {
  el.modalTitulo.textContent = titulo;
  el.modalTexto.textContent = texto;
  el.modalSim.textContent = rotuloSim;
  el.modal.showModal();
  return new Promise((resolve) => {
    const fechar = (valor) => {
      el.modal.close();
      resolve(valor);
    };
    el.modalSim.onclick = () => fechar(true);
    el.modalNao.onclick = () => fechar(false);
    // Esc dispara `cancel` antes de `close`: trata como "não".
    el.modal.oncancel = () => resolve(false);
  });
}

function showView(name) {
  el.welcome.hidden = name !== "welcome";
  el.chat.hidden = name !== "chat";
  // O painel lateral lê isto para apagar os exemplos enquanto não há modelo.
  document.body.dataset.view = name;
}

function setStatus(message, { busy = false, blocked = false } = {}) {
  el.status.textContent = message;
  el.start.disabled = busy || blocked;
  el.start.textContent = busy ? "Preparando…" : "Iniciar";
}

function setProgress(fraction) {
  el.progress.hidden = false;
  el.progressBar.style.width = `${Math.round(fraction * 100)}%`;
}

function rolar() {
  el.log.scrollTop = el.log.scrollHeight;
}

function addBubble(role, text = "") {
  document.getElementById("empty")?.remove();
  const bubble = document.createElement("article");
  bubble.className = `bubble ${role}`;
  bubble.textContent = text;
  el.log.append(bubble);
  rolar();
  return bubble;
}

// ---------- Ficha ----------
// Montada pelo código, a partir do JSON. O modelo nunca recita um valor, então
// nunca erra um valor.

function criarChip(nome, url) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip";
  chip.textContent = nome;
  if (url) chip.addEventListener("click", () => consultar(url));
  return chip;
}

function renderFicha(ficha) {
  const artigo = document.createElement("article");
  artigo.className = "ficha";
  artigo.dataset.recurso = ficha.recurso;

  // A carta começa no nome. O tipo vem abaixo dele, discreto.
  const topo = document.createElement("header");
  topo.className = "ficha-topo";
  const nome = document.createElement("h3");
  nome.className = "ficha-nome";
  nome.textContent = ficha.nome;
  const tipo = document.createElement("p");
  tipo.className = "ficha-tipo";
  tipo.textContent = ficha.subtitulo
    ? `${ficha.tipo} · ${ficha.subtitulo}`
    : ficha.tipo;
  topo.append(nome, tipo);
  artigo.append(topo);

  if (ficha.dados.length) {
    const dl = document.createElement("dl");
    dl.className = "ficha-dados";
    for (const dado of ficha.dados) {
      const dt = document.createElement("dt");
      dt.textContent = dado.rotulo;
      const dd = document.createElement("dd");
      dd.textContent = dado.valor;
      if (dado.unidade) {
        const un = document.createElement("span");
        un.className = "unidade";
        un.textContent = dado.unidade;
        dd.append(un);
      }
      dl.append(dt, dd);
    }
    artigo.append(dl);
  }

  if (ficha.vinculos.length) {
    const caixa = document.createElement("div");
    caixa.className = "ficha-vinculos";
    for (const vinculo of ficha.vinculos) {
      const grupo = document.createElement("div");
      grupo.className = "vinculo-grupo";
      const rotulo = document.createElement("span");
      rotulo.className = "vinculo-rotulo";
      rotulo.textContent = vinculo.rotulo;
      grupo.append(rotulo);

      const visiveis = vinculo.itens.slice(0, CHIPS_VISIVEIS);
      for (const item of visiveis) grupo.append(criarChip(item.nome, item.url));

      const resto = vinculo.itens.slice(CHIPS_VISIVEIS);
      if (resto.length) {
        const mais = criarChip(`+${resto.length}`, null);
        mais.classList.add("contagem");
        mais.addEventListener("click", () => {
          mais.remove();
          for (const item of resto) grupo.append(criarChip(item.nome, item.url));
          rolar();
        });
        grupo.append(mais);
      }
      caixa.append(grupo);
    }
    artigo.append(caixa);
  }

  el.log.append(artigo);
  rolar();
  return artigo;
}

function renderSemDado(texto, atalhos = []) {
  document.getElementById("empty")?.remove();
  const bloco = document.createElement("div");
  bloco.className = "sem-dado";
  const p = document.createElement("p");
  p.className = "opcoes-titulo";
  p.textContent = texto;
  bloco.append(p);
  if (atalhos.length) {
    const linha = document.createElement("div");
    linha.className = "vinculo-grupo";
    for (const a of atalhos) linha.append(criarChip(a.nome, a.url));
    bloco.append(linha);
    bloco.classList.add("opcoes");
  }
  el.log.append(bloco);
  rolar();
  return bloco;
}

function renderOpcoes(titulo, opcoes) {
  const bloco = document.createElement("div");
  bloco.className = "sem-dado opcoes";
  const p = document.createElement("p");
  p.className = "opcoes-titulo";
  p.textContent = titulo;
  bloco.append(p);
  const linha = document.createElement("div");
  linha.className = "vinculo-grupo";
  for (const opcao of opcoes) linha.append(criarChip(opcao.nome, opcao.url));
  bloco.append(linha);
  el.log.append(bloco);
  rolar();
  return bloco;
}

// ---------- Modelo ----------

async function redigir(pergunta, contexto) {
  const bubble = addBubble("assistant");
  bubble.dataset.pending = "true";
  try {
    const stream = await engine.chat.completions.create({
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...historico.slice(-MEMORIA),
        { role: "user", content: `Dados:\n${contexto}\n\nPergunta: ${pergunta}` },
      ],
      stream: true,
      temperature: TEMPERATURE,
      max_tokens: MAX_TOKENS,
    });
    let resposta = "";
    for await (const chunk of stream) {
      resposta += chunk.choices[0]?.delta?.content ?? "";
      bubble.textContent = resposta;
      rolar();
    }

    // Guarda a pergunta limpa, sem o bloco de dados: assim o JSON de agora não
    // volta como contexto na próxima. Só a frase sobrevive.
    if (resposta.trim()) {
      historico.push(
        { role: "user", content: pergunta },
        { role: "assistant", content: resposta.trim() },
      );
    }
  } catch (error) {
    bubble.classList.add("failed");
    bubble.textContent =
      error instanceof Error ? `Falhou: ${error.message}` : "Falhou ao responder.";
  } finally {
    delete bubble.dataset.pending;
  }
}

// ---------- Fluxo ----------

// Clique num chip: mesma coisa que perguntar sobre aquele registro.
async function consultar(url) {
  if (generating) return;
  const ficha = swapi.ficha(url);
  if (!ficha) return;
  generating = true;
  el.send.disabled = true;
  try {
    addBubble("user", ficha.nome);
    renderFicha(ficha);
    ultimos = [ficha.url];
    await redigir(`Fale sobre ${ficha.nome}.`, swapi.resumo(ficha));
  } finally {
    generating = false;
    el.send.disabled = false;
    el.input.focus();
  }
}

async function responder(pergunta) {
  const decisao = router.decidir(pergunta, ultimos);

  if (decisao.tipo === "fichas") {
    const fichas = decisao.urls.map((u) => swapi.ficha(u)).filter(Boolean);
    // O card só aparece a pedido. Sem pedido a resposta é a frase — o dado é
    // consultado do mesmo jeito, só não vira tabela na tela.
    if (decisao.mostrarCard) {
      for (const ficha of fichas) renderFicha(ficha);
    }
    ultimos = fichas.map((f) => f.url);
    const contexto = fichas
      .map((f) => swapi.resumo(f, decisao.focos))
      .join("\n\n");
    await redigir(pergunta, contexto);
    return;
  }

  if (decisao.tipo === "ambiguo") {
    renderOpcoes("Qual deles?", decisao.opcoes);
    return;
  }

  if (decisao.tipo === "lista") {
    renderOpcoes(`${decisao.total} no total:`, decisao.itens.slice(0, 24));
    return;
  }

  if (decisao.tipo === "sem-dado") {
    // O modelo não roda: não há dado para ele traduzir, e sem dado ele inventa.
    const texto = `Não tenho esse dado — ${decisao.motivo}. Posso mostrar ${decisao.alternativa}.`;
    // Em vez de despejar o card, oferece o atalho: pedir é o gesto que o abre.
    const atalhos = (decisao.urls ?? [])
      .map((u) => swapi.ficha(u))
      .filter(Boolean)
      .map((f) => ({ nome: `ficha de ${f.nome}`, url: f.url }));
    renderSemDado(texto, atalhos);
    // Entra no diálogo mesmo sem o modelo ter escrito: senão um "por quê?"
    // logo depois cairia no vazio.
    historico.push(
      { role: "user", content: pergunta },
      { role: "assistant", content: texto },
    );
    return;
  }

  renderSemDado(
    "Não achei esse registro. Pergunte por um personagem, planeta, filme, espécie, veículo ou nave — pelo nome.",
  );
}

async function send(event) {
  event.preventDefault();
  const pergunta = el.input.value.trim();
  if (!pergunta || generating || !engine) return;

  generating = true;
  el.send.disabled = true;
  el.input.value = "";
  addBubble("user", pergunta);

  try {
    await responder(pergunta);
  } finally {
    generating = false;
    el.send.disabled = false;
    el.input.focus();
  }
}

// ---------- Início ----------

// Monta o seletor e avisa, por modelo, se ele já está no cache — assim dá para
// comparar dois sem redescobrir na marra qual vai custar download.
function montarSeletor() {
  for (const m of MODELOS) {
    const opcao = document.createElement("option");
    opcao.value = m.id;
    opcao.textContent = `${m.nome} · ${(m.mb / 1024).toFixed(1)} GB`;
    el.modelo.append(opcao);
  }
  el.modelo.value = MODEL_ID;
  el.modelo.addEventListener("change", () => {
    MODEL_ID = el.modelo.value;
    try {
      localStorage.setItem(CHAVE_MODELO, MODEL_ID);
    } catch {
      /* modo anônimo ou storage bloqueado: só não lembra, não quebra */
    }
    check();
  });
}

// Sem isto o Chrome pode despejar o cache sob pressão de disco, e aí o download
// de 2 GB volta do nada. Em localhost costuma ser concedido sem prompt.
async function pedirPersistencia() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* sem suporte: segue sem garantia */
  }
}

async function check() {
  if (!("gpu" in navigator)) {
    setStatus(
      "Este navegador não expõe WebGPU. Use Chrome ou Edge recentes no desktop.",
      { blocked: true },
    );
    return;
  }
  try {
    const cached = await hasModelInCache(MODEL_ID);
    if (cached && autoIniciar) {
      // Já está no disco: não faz sentido pedir "Iniciar" a cada F5.
      setStatus(`${modeloAtual().nome} está no cache. Carregando…`, { busy: true });
      start();
      return;
    }
    setStatus(
      cached
        ? `${modeloAtual().nome} já está no cache deste navegador. Iniciar é rápido.`
        : `${modeloAtual().nome} ainda não foi baixado — cerca de ${(modeloAtual().mb / 1024).toFixed(1)} GB, uma vez só.`,
    );
  } catch {
    setStatus("Não foi possível checar o cache. Você ainda pode tentar.");
  }
}


async function start() {
  setStatus("Preparando…", { busy: true });
  try {
    // Os dados primeiro: são 260 registros e algumas centenas de KB, muito mais
    // rápidos que os pesos. Sem eles o roteador não existe.
    el.status.textContent = "Baixando os dados da SWAPI…";
    await swapi.carregar((fracao) => setProgress(fracao * 0.1));
    router = new Router(swapi);

    engine = await CreateMLCEngine(MODEL_ID, {
      initProgressCallback: ({ progress, text }) => {
        setProgress(0.1 + progress * 0.9);
        el.status.textContent = text || "Preparando o modelo…";
      },
    });
    setProgress(1);
    el.barModelo.textContent = modeloAtual().nome;
    showView("chat");
    el.input.focus();
  } catch (error) {
    el.progress.hidden = true;
    setStatus(
      error instanceof Error ? error.message : "Falha ao carregar o modelo.",
    );
  }
}

async function remove() {
  const ok = await confirmar(
    `Remover ${modeloAtual().nome}?`,
    "Os pesos saem do cache deste navegador e a conversa atual é apagada. Baixar de novo leva o mesmo tempo da primeira vez.",
  );
  if (!ok) return;
  // Fica na abertura em vez de recarregar sozinho: quem apagou quer escolher.
  autoIniciar = false;
  await engine?.unload();
  engine = null;
  await deleteModelAllInfoInCache(MODEL_ID);

  ultimos = [];
  historico = [];
  el.log.replaceChildren();
  const empty = document.createElement("p");
  empty.className = "empty";
  empty.id = "empty";
  empty.textContent = "Modelo pronto. Faça a primeira pergunta.";
  el.log.append(empty);

  el.progress.hidden = true;
  el.progressBar.style.width = "0%";
  showView("welcome");
  setStatus("Modelo removido. Baixe novamente quando quiser.");
}

// A marca e o rodapé são fixos, e o corpo reserva espaço para eles por variável
// CSS. Chutar essa altura quebra assim que o texto do rodapé passa para duas
// linhas — então mede de verdade, e remede quando a janela muda.
function medirBordas() {
  const raiz = document.documentElement.style;
  const marca = document.querySelector(".marca");
  const rodape = document.querySelector(".foot");
  raiz.setProperty("--topo", `${Math.ceil(marca.offsetHeight)}px`);
  raiz.setProperty("--rodape", `${Math.ceil(rodape.offsetHeight)}px`);
}

const observador = new ResizeObserver(medirBordas);
observador.observe(document.querySelector(".marca"));
observador.observe(document.querySelector(".foot"));
window.addEventListener("resize", medirBordas);
medirBordas();

// Abas do painel: uma classe no container decide quais blocos aparecem.
const painel = document.querySelector(".painel");
for (const aba of document.querySelectorAll(".aba")) {
  aba.addEventListener("click", () => {
    for (const outra of document.querySelectorAll(".aba")) {
      outra.setAttribute("aria-selected", String(outra === aba));
    }
    painel.dataset.ativa = aba.dataset.aba;
  });
}

// Cada exemplo do painel é a mesma coisa que digitar a pergunta.
for (const botao of document.querySelectorAll("[data-pergunta]")) {
  botao.addEventListener("click", () => {
    if (!engine || generating) return;
    el.input.value = botao.dataset.pergunta;
    el.composer.requestSubmit();
  });
}

el.start.addEventListener("click", () => {
  autoIniciar = true;
  start();
});
el.remove.addEventListener("click", remove);
el.composer.addEventListener("submit", send);
el.input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    el.composer.requestSubmit();
  }
});

// Estado inicial explícito: o painel já aparece, mas com os exemplos apagados
// enquanto não há modelo para responder.
showView("welcome");
montarSeletor();
pedirPersistencia();
check();
