/* Manda os alertas para o grupo do Telegram e recebe o "Estou vendo".

   node telegram.js configurar   pede o token e acha o grupo (uma vez só)
   node telegram.js              fica ligado mandando os alertas

   Não precisa instalar nada além do Node 18 ou mais novo.
   O token fica em dados/telegram.json, só nesta máquina, fora do git.
   Por enquanto as posições vêm do simulador e toda mensagem sai como TESTE. */
const fs = require("fs"), path = require("path"), readline = require("readline");
const Motor = require("./motor.js"), Simulador = require("./simulador.js"), { nome, trajeto, base, TIPOS } = require("./textos.js");
const { hm, dur, turno, nomeTurno, DIA } = Motor;

const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const dormir = ms => new Promise(r => setTimeout(r, ms));
/* Minutos corridos na hora de Brasília, seja qual for o fuso do computador. */
const relogio = () => Math.floor(Date.now() / 60000) - 180;
const semana = dia => (((dia + 4) % 7) + 7) % 7;   // 01/01/1970 foi quinta

const ler = (arq, padrao) => { try { return JSON.parse(fs.readFileSync(arq, "utf8")); } catch (e) { if (e.code === "ENOENT") return padrao; throw e; } };
function gravar(arq, obj) {   // grava ao lado e troca, para não perder tudo se faltar luz no meio
  fs.writeFileSync(arq + ".novo", JSON.stringify(obj), { mode: 0o600 });
  fs.renameSync(arq + ".novo", arq);
}

function criarApi(token, raiz = "https://api.telegram.org") {
  return async (metodo, dados = {}, espera = 20000) => {
    let r;
    try {
      r = await (await fetch(`${raiz}/bot${token}/${metodo}`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(dados), signal: AbortSignal.timeout(espera) })).json();
    } catch { throw Object.assign(new Error("sem conexão com o Telegram"), { codigo: 0 }); }   // o erro original pode trazer o token
    if (!r.ok) throw Object.assign(new Error(r.description || "erro do Telegram"), { codigo: r.error_code, extra: r.parameters || {} });
    return r.result;
  };
}

function textoAlerta(a, reg) {
  const v = a.viagem, l = [
    "TESTE, posição inventada",
    `<b>${TIPOS[a.tipo]}: ${dur(a.min)}${a.tipo === "cedo" ? " antes" : ""}</b>`,
    `<b>${esc(a.placa)}</b>, ${esc(base(a.linha))}, ${esc(trajeto(v.od))}`, esc(a.texto)];
  if (reg && reg.visto != null) l.push(`Visto por ${esc(reg.por)} às ${hm(reg.visto)}.`);
  if (a.fim != null) l.push(`<b>${a.perdido ? "Encerrado sem confirmação." : "Resolvido."}</b> ${esc(a.desfecho)}.`);
  return l.join("\n");
}
const BOTAO = { inline_keyboard: [[{ text: "Estou vendo", callback_data: "ver" }]] };

/* estado: { inicio, abertura, vivo, turno, offset, alertas: { chave: { msg, visto, por, fim, pendente } } } */
function criarRobo({ api, chat, fichas, estado, salvar, agora = relogio, tolerancias = {}, aoMudarChat = () => {}, log = console.log }) {
  const t0 = agora(), novo = estado.abertura == null || t0 - estado.abertura > 40 * DIA;
  if (novo) Object.assign(estado, { abertura: t0, inicio: Math.floor(t0 / DIA) - 3, alertas: {}, turno: null, vivo: null });
  const central = Motor.criarCentral(v => ({ ...Motor.PADRAO, ...tolerancias[base(v.linha)] }));
  const lista = fichas.map(f => ({ ...f, paradas: f.paradas.map(p => ({ ...p, n: nome(p.n) })) }));
  const dias = Array.from({ length: 50 }, (_, i) => ({ dia0: (estado.inicio + i) * DIA, semana: semana(estado.inicio + i) }));
  central.viagens.push(...Simulador.viagens(lista, dias, Motor.criarViagens, estado.abertura).filter(v => v.fim > t0 - 3 * DIA));

  const chaveDe = a => a.chave + "|" + a.abertoEm;
  let t = Math.min(...central.viagens.map(v => v.ini)) - 31, ocupado = false, paradoAte = 0;
  function passo() {
    t++;
    for (const v of central.viagens) {
      if (v.fimReal != null || t < v.ini - 30) continue;
      const p = v.onde(t);
      if (p !== undefined) central.observar(v, { t, ponto: p });
    }
    central.avaliar(t);
    // depois de religar, refaz o que os monitores já tinham marcado
    for (const a of central.abertos()) { const r = estado.alertas[chaveDe(a)]; if (r && r.visto != null && a.visto == null && t >= r.visto) central.ver(a, r.visto); }
  }
  while (t < t0) passo();

  async function sincronizar() {
    if (ocupado || Date.now() < paradoAte) return;
    ocupado = true;
    try {
      const alvo = agora(), antes = estado.vivo;
      while (t < alvo) passo();
      const abertos = central.abertos(), rodando = central.viagens.filter(v => v.fimReal == null && t >= v.ini && !(v.anterior && v.anterior.fimReal == null)).length;
      const resumo = `${rodando} viagens em andamento, ${abertos.length === 1 ? "1 alerta aberto" : abertos.length + " alertas abertos"}.`;
      const aviso = antes == null ? "Robô ligado." : alvo - antes > 10 ? `Voltei. Fiquei desligado das ${hm(antes)} às ${hm(alvo)}.`
        : estado.turno !== turno(alvo) ? `Turno da ${nomeTurno(alvo)}. Estou funcionando.` : null;
      if (aviso) await api("sendMessage", { chat_id: chat, text: `TESTE\n${aviso} ${resumo}`, disable_notification: antes != null && alvo - antes <= 10 });
      estado.turno = turno(alvo); estado.vivo = alvo; salvar();

      for (const a of abertos) {
        const k = chaveDe(a);
        if (estado.alertas[k]) continue;
        const m = await api("sendMessage", { chat_id: chat, text: textoAlerta(a), parse_mode: "HTML", reply_markup: BOTAO });
        estado.alertas[k] = { msg: m.message_id, visto: null, por: "", fim: null }; salvar();
        log(`${hm(alvo)} enviado: ${a.placa} ${TIPOS[a.tipo]}`);
      }
      // mensagem já enviada que mudou: alguém viu, ou o caso se resolveu
      for (const a of central.alertas) {
        const r = estado.alertas[chaveDe(a)];
        if (!r || r.fim != null || a.fim == null && !r.pendente) continue;
        await editar(a, r);
        r.pendente = false; if (a.fim != null) r.fim = a.fim; salvar();
      }
      for (const [k, r] of Object.entries(estado.alertas)) if (r.fim != null && t - r.fim > 4 * DIA) delete estado.alertas[k];
    } catch (e) { tratar(e); } finally { ocupado = false; }
  }
  async function editar(a, r) {
    try {
      await api("editMessageText", { chat_id: chat, message_id: r.msg, text: textoAlerta(a, r), parse_mode: "HTML",
        reply_markup: a.fim == null && r.visto == null ? BOTAO : { inline_keyboard: [] } });
    } catch (e) { if (e.codigo !== 400 || e.extra.migrate_to_chat_id) throw e; }   // mensagem apagada ou igual: segue
  }
  function tratar(e) {
    if (e.extra && e.extra.migrate_to_chat_id) { chat = e.extra.migrate_to_chat_id; aoMudarChat(chat); return; }
    const s = e.extra && e.extra.retry_after || (e.codigo === undefined ? 5 : 30);
    paradoAte = Date.now() + s * 1000;
    log(`${hm(agora())} ${dica(e)} Tento de novo em ${s} s.`);
  }

  async function receber(u) {
    estado.offset = u.update_id + 1;
    const c = u.callback_query;
    if (c && c.data === "ver") {
      const par = Object.entries(estado.alertas).find(([, r]) => c.message && r.msg === c.message.message_id);
      let resposta = "Esse alerta não está mais ativo.";
      if (c.message && c.message.chat.id === chat && par) {
        const [k, r] = par, a = central.alertas.find(a => chaveDe(a) === k);
        if (r.visto != null) resposta = `${r.por} já está vendo.`;
        else if (a && a.fim == null) {
          r.visto = agora(); r.por = c.from.first_name || "alguém"; r.pendente = true;
          central.ver(a, r.visto); resposta = "Marcado. O grupo vê que é contigo.";
        }
      }
      salvar();
      await api("answerCallbackQuery", { callback_query_id: c.id, text: resposta }).catch(() => {});
      await sincronizar();
    } else salvar();
  }
  return { sincronizar, receber, central };
}

function dica(e) {
  if (e.codigo === 401 || e.codigo === 404) return "O Telegram recusou o token. Rode a configuração de novo.";
  if (e.codigo === 403) return "O robô não está mais no grupo. Coloque ele de volta.";
  if (e.codigo === 409) return "O robô está aberto em outra janela ou computador. Deixe só um.";
  return "Problema: " + e.message + ".";
}

const PASTA = path.join(__dirname, "dados"), CONFIG = path.join(PASTA, "telegram.json"), ESTADO = path.join(PASTA, "telegram-estado.json");
const RAIZ = process.env.TELEGRAM_API;   // só os testes usam

async function configurar() {
  const rl = readline.createInterface({ input: process.stdin }), fila = [], quem = [];
  rl.on("line", l => quem.length ? quem.shift()(l.trim()) : fila.push(l.trim()));
  const perguntar = q => { process.stdout.write(q); return fila.length ? Promise.resolve(fila.shift()) : new Promise(r => quem.push(r)); };
  let api, eu, token;
  while (!eu) {
    token = await perguntar("Cole aqui o token que o BotFather te deu e aperte Enter:\n> ");
    api = criarApi(token, RAIZ);
    try { eu = await api("getMe"); } catch (e) { console.log(e.codigo ? "O Telegram não aceitou esse token. Confira e cole de novo." : "Sem conexão com o Telegram. Confira a internet e tente de novo."); }
  }
  console.log(`\nAchei o robô @${eu.username}.\nAgora coloque ele no grupo do monitoramento e escreva no grupo:  /ligar@${eu.username}\nEsperando...`);
  let offset, chat;
  const recusados = new Set();
  while (!chat) {
    let us = [];
    try { us = await api("getUpdates", { timeout: 25, offset, allowed_updates: ["message", "my_chat_member", "callback_query"] }, 40000); }
    catch (e) { console.log(dica(e)); await dormir(5000); }
    for (const u of us) {
      offset = u.update_id + 1;
      const c = (u.message || u.my_chat_member || {}).chat;
      if (chat || !c || !/group/.test(c.type) || recusados.has(c.id)) continue;
      if (/^s/i.test(await perguntar(`Achei o grupo "${c.title}". É esse? (s/n) `))) chat = c.id; else recusados.add(c.id);
    }
  }
  fs.mkdirSync(PASTA, { recursive: true });
  gravar(CONFIG, { token, chat });
  try { fs.unlinkSync(ESTADO); } catch {}
  await api("sendMessage", { chat_id: chat, text: "TESTE\nConfiguração pronta. Os alertas vão chegar neste grupo." });
  console.log("Pronto. Pode fechar e abrir o ligar.");
  rl.close();
}

async function ligar() {
  const cfg = ler(CONFIG), fichas = ler(path.join(PASTA, "fichas.json"));
  if (!cfg) { console.log("Falta configurar. Rode a configuração primeiro."); process.exitCode = 2; return; }
  if (!fichas) { console.log("Falta o arquivo dados/fichas.json."); process.exitCode = 2; return; }
  const estado = ler(ESTADO, {}), api = criarApi(cfg.token, RAIZ);
  console.log("Preparando...");
  const robo = criarRobo({ api, chat: cfg.chat, fichas, estado, salvar: () => gravar(ESTADO, estado), tolerancias: ler(path.join(PASTA, "tolerancias.json"), {}),
    aoMudarChat: chat => gravar(CONFIG, { ...cfg, chat }) });
  console.log("Ligado. Deixe esta janela aberta.");
  setInterval(robo.sincronizar, 5000); robo.sincronizar();
  for (;;) {
    try { for (const u of await api("getUpdates", { timeout: 25, offset: estado.offset, allowed_updates: ["message", "my_chat_member", "callback_query"] }, 40000)) await robo.receber(u); }
    catch (e) { console.log(dica(e)); await dormir(e.codigo === 409 ? 30000 : 10000); }
  }
}

module.exports = { criarRobo, criarApi, textoAlerta, semana, relogio };
if (require.main === module) (process.argv[2] === "configurar" ? configurar() : ligar()).catch(e => { console.log("Parou:", e.message); process.exitCode = 1; });
