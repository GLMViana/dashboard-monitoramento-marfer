const test = require("node:test"), eq = require("node:assert"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path");
const { spawn } = require("child_process");
const { criarRobo, criarApi, semana } = require("./telegram.js");
const DIA = 1440, SEG = 20444 * DIA;   // uma segunda-feira
const h = s => { const [a, b] = s.split(":"); return a * 60 + +b; };
const P = (id, c, p) => ({ id, n: "PONTO " + id.toUpperCase(), c: h(c), p: h(p) });
const FICHAS = Array.from({ length: 14 }, (_, i) => ({ linha: "LTR-RS-9" + i, uf: "RS", sentido: "AMBOS", od: "A X <B>", empresa: "X", dias: [0, 1, 2, 3, 4, 5, 6],
  placas: ["AAA0A" + String(i).padStart(2, "0")], trocas: [], paradas: [P("a", "06:00", "06:30"), P("b", "08:00", "08:20"), P("c", "11:00", "11:30"), P("d", "13:00", "13:20"), P("e", "18:00", "18:10")] }));

function montar(estado = {}, inicio = SEG + h("11:40"), falhar = () => null) {
  const rel = { t: inicio }, idas = []; let id = estado._id || 100;
  const api = async (m, d) => { const e = falhar(m, d); if (e) throw Object.assign(new Error("x"), { extra: {} }, e); idas.push({ m, ...d }); return { message_id: ++id }; };
  const novo = () => criarRobo({ api, chat: -5, fichas: FICHAS, estado, salvar: () => {}, agora: () => rel.t, log: () => {} });
  return { rel, idas, estado, novo, robo: novo() };
}
const alertas = l => l.filter(x => x.m === "sendMessage" && x.reply_markup);
const toque = (msg, nome = "Ana", chat = -5) => ({ update_id: 1, callback_query: { id: "q", data: "ver", from: { first_name: nome }, message: { message_id: msg, chat: { id: chat } } } });

test("dia da semana sai certo", () => { eq.equal(semana(0), 4); eq.equal(semana(20444), 1); });

test("abre com alertas, marcados como teste, e não repete", async () => {
  const r = montar(); await r.robo.sincronizar();
  const n = alertas(r.idas).length;
  eq.ok(n >= 1, "abriu com " + n); eq.match(r.idas[0].text, /Robô ligado/);
  for (const a of r.idas) eq.match(a.text, /^TESTE/);
  eq.match(alertas(r.idas)[0].text, /&lt;B&gt;/i);
  await r.robo.sincronizar(); eq.equal(alertas(r.idas).length, n);
});
test("religar não manda de novo e avisa que ficou fora", async () => {
  const r = montar(); await r.robo.sincronizar(); const n = r.idas.length;
  const outro = r.novo(); await outro.sincronizar(); eq.equal(r.idas.length, n);
  r.rel.t += 45; await r.novo().sincronizar();
  eq.match(r.idas.slice(n).find(x => !x.reply_markup).text, /Fiquei desligado das 11:40 às 12:25/);
});
test("estou vendo: marca quem foi, tira o botão e o segundo toque não troca", async () => {
  const r = montar(); await r.robo.sincronizar();
  const msg = r.estado.alertas[Object.keys(r.estado.alertas)[0]].msg;
  await r.robo.receber(toque(msg, "Ana <b>")); await r.robo.receber(toque(msg, "Beto"));
  const ed = r.idas.filter(x => x.m === "editMessageText");
  eq.equal(ed.length, 1); eq.match(ed[0].text, /Visto por Ana &lt;b&gt; às 11:40/); eq.deepEqual(ed[0].reply_markup, { inline_keyboard: [] });
  eq.match(r.idas.at(-1).text, /já está vendo/);
  const outro = r.novo(); eq.ok(outro.central.alertas.some(a => a.visto === r.rel.t));   // sobrevive a religar
});
test("toque vindo de outro grupo é ignorado", async () => {
  const r = montar(); await r.robo.sincronizar(); const reg = Object.values(r.estado.alertas)[0];
  await r.robo.receber(toque(reg.msg, "Zé", -99)); eq.equal(reg.visto, null);
});
test("quando resolve, edita a mensagem uma vez", async () => {
  const r = montar(); await r.robo.sincronizar();
  while (r.rel.t < SEG + h("22:00")) { r.rel.t += 5; await r.robo.sincronizar(); }
  const ed = r.idas.filter(x => x.m === "editMessageText"); eq.ok(ed.length >= 2);
  eq.equal(new Set(ed.map(x => x.message_id)).size, ed.length); for (const x of ed) eq.match(x.text, /Resolvido/);
});
test("avisa que está funcionando uma vez por turno", async () => {
  const r = montar(); await r.robo.sincronizar();
  while (r.rel.t < SEG + DIA + h("08:00")) { r.rel.t += 5; await r.robo.sincronizar(); }
  eq.deepEqual(r.idas.filter(x => /Estou funcionando/.test(x.text)).map(x => x.text.match(/Turno da (\S+)\./)[1]), ["tarde", "noite", "manhã"]);
});
test("queda da internet não perde nem duplica alerta", async () => {
  let fora = false; const r = montar({}, SEG + h("11:40"), () => fora && { codigo: 0 });
  await r.robo.sincronizar(); const n = alertas(r.idas).length; fora = true; r.rel.t += 3; await r.robo.sincronizar();
  fora = false; await r.novo().sincronizar(); const m = alertas(r.idas).length; await r.novo().sincronizar();
  eq.ok(m >= n); eq.equal(alertas(r.idas).length, m); eq.equal(m, Object.keys(r.estado.alertas).length);
});
test("erro de conexão não mostra o token", async () => {
  await eq.rejects(criarApi("SEGREDO", "http://127.0.0.1:1")("getMe"), e => !/SEGREDO/.test(e.stack + e.message));
});
test("programa inteiro: configura, liga e recebe o toque", { timeout: 40000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tg-")); fs.mkdirSync(dir + "/dados");
  for (const f of ["telegram.js", "motor.js", "simulador.js", "textos.js"]) fs.copyFileSync(path.join(__dirname, f), path.join(dir, f));
  fs.writeFileSync(dir + "/dados/fichas.json", JSON.stringify(FICHAS));
  const idas = [], fila = [{ update_id: 7, message: { chat: { id: -1, type: "group", title: "Outro" } } }, { update_id: 8, message: { chat: { id: -5, type: "supergroup", title: "Monitoramento" } } }];
  const srv = http.createServer((q, s) => { let b = ""; q.on("data", x => b += x).on("end", () => {
    const [, tk, m] = q.url.split("/"), d = JSON.parse(b || "{}"); idas.push({ m, ...d });
    const manda = (o, ms = 0) => setTimeout(() => s.end(JSON.stringify(o)), ms);
    if (tk !== "botCERTO") return manda({ ok: false, error_code: 401, description: "Unauthorized" });
    if (m === "getMe") return manda({ ok: true, result: { username: "robo_bot" } });
    if (m === "getUpdates") { const r = fila.filter(u => u.update_id >= (d.offset || 0)); return manda({ ok: true, result: r }, r.length ? 0 : 200); }
    manda({ ok: true, result: { message_id: idas.length } }); }); });
  await new Promise(r => srv.listen(0, r));
  const env = { ...process.env, TELEGRAM_API: "http://127.0.0.1:" + srv.address().port };
  const rodar = (args, entrada) => { const p = spawn(process.execPath, ["telegram.js", ...args], { cwd: dir, env }); p.saida = ""; p.stdout.on("data", x => p.saida += x); p.stderr.on("data", x => p.saida += x); if (entrada) p.stdin.end(entrada); return p; };
  let p = rodar(["configurar"], "ERRADO\nCERTO\nn\ns\n"); await new Promise(r => p.on("exit", r));
  eq.match(p.saida, /não aceitou esse token/); eq.deepEqual(JSON.parse(fs.readFileSync(dir + "/dados/telegram.json")), { token: "CERTO", chat: -5 });
  p = rodar([]);
  const ate = async f => { for (let i = 0; i < 150 && !f(); i++) await new Promise(r => setTimeout(r, 100)); eq.ok(f(), p.saida); };
  try { await ate(() => idas.some(x => /Robô ligado/.test(x.text))); await ate(() => idas.some(x => x.reply_markup && x.reply_markup.inline_keyboard.length));
    const msg = JSON.parse(fs.readFileSync(dir + "/dados/telegram-estado.json"));
    fila.push({ update_id: 9, callback_query: { id: "q", data: "ver", from: { first_name: "Ana" }, message: { message_id: Object.values(msg.alertas)[0].msg, chat: { id: -5 } } } });
    await ate(() => idas.some(x => x.m === "editMessageText" && /Visto por Ana/.test(x.text))); eq.ok(!p.saida.includes("CERTO")); }
  finally { p.kill(); srv.close(); srv.closeAllConnections(); }
});
