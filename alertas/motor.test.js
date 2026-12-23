// node --test alertas/   (dados inventados)
const { test } = require("node:test"), eq = require("node:assert").strict;
const M = require("./motor.js");
const h = s => { const [a, b] = s.split(":"); return a * 60 + +b; };
const ficha = (ps, uf = "RS") => ({ linha: "LTR-XX-1", sentido: "IDA", uf, od: "A X C", empresa: "X",
  paradas: ps.map(([id, c, p]) => ({ id, n: "PONTO " + id, km: 1, c: h(c), p: h(p) })) });
const ABC = [["a", "10:00", "10:30"], ["b", "12:00", "12:20"], ["c", "14:00", "14:10"]];

/* roda minuto a minuto; onde(t) devolve o ponto, null (estrada) ou undefined (sem sinal) */
function rodar(f, ate, onde, aoPassar) {
  const c = M.criarCentral(), vs = M.criarViagens(f, 0, "AAA0A00"), v = vs[0]; c.viagens.push(...vs);
  for (let t = v.ini - 5; t <= ate; t++) {
    const p = onde(t); if (p !== undefined) for (const x of vs) if (t >= x.ini - 30) c.observar(x, { t, ponto: p });
    c.avaliar(t); aoPassar?.(c, t);
  }
  return { c, v, vs, tipos: c.alertas.map(a => a.tipo) };
}
const agenda = ts => t => { for (const [id, a, b] of ts) if (t >= h(a) && t < h(b)) return id; return null; };

test("no horário não gera alerta", () => {
  const r = rodar(ficha(ABC), h("14:30"), agenda([["a", "09:50", "10:30"], ["b", "12:03", "12:22"], ["c", "13:58", "14:10"]]));
  eq.deepEqual(r.tipos, []); eq.equal(r.v.fimReal, h("13:58"));
});
test("saída adiantada: dentro da tolerância não avisa, fora avisa", () => {
  eq.deepEqual(rodar(ficha(ABC), h("11:00"), agenda([["a", "09:50", "10:25"]])).tipos, []);
  const r = rodar(ficha(ABC), h("11:00"), agenda([["a", "09:50", "10:18"]]));
  eq.deepEqual(r.tipos, ["cedo"]); eq.equal(r.c.alertas[0].min, 12);
});
test("não saiu: abre depois de 10 min e fecha quando sai", () => {
  const r = rodar(ficha(ABC), h("11:00"), agenda([["a", "09:50", "10:50"]]));
  eq.deepEqual(r.tipos, ["naosaiu"]);
  eq.equal(r.c.alertas[0].abertoEm, h("10:41")); eq.equal(r.c.alertas[0].fim, h("10:50"));
});
test("não chegou, e o mesmo atraso não avisa de novo na parada seguinte", () => {
  const r = rodar(ficha(ABC), h("14:40"), agenda([["a", "09:50", "10:30"], ["b", "12:30", "12:50"], ["c", "14:30", "14:50"]]));
  eq.deepEqual(r.tipos, ["naochegou"]);
});
test("atraso que cresce avisa de novo", () => {
  const r = rodar(ficha(ABC), h("15:10"), agenda([["a", "09:50", "10:30"], ["b", "12:30", "12:50"], ["c", "15:00", "15:10"]]));
  eq.deepEqual(r.tipos, ["naochegou", "naochegou"]);
});
test("não se apresentou no primeiro ponto", () => {
  const r = rodar(ficha(ABC), h("10:20"), () => null);
  eq.deepEqual(r.tipos, ["naochegou"]); eq.match(r.c.alertas[0].texto, /não se apresentou/);
});
test("sem sinal vira um alerta só, sem acusar atraso", () => {
  const r = rodar(ficha(ABC), h("13:00"), t => t < h("11:00") ? agenda([["a", "09:50", "10:30"]])(t) : undefined);
  eq.deepEqual(r.tipos, ["semsinal"]);
});
test("descanso com ponto repetido: pode sair e voltar, mas cobra a volta", () => {
  const f = ficha([["a", "10:00", "10:30"], ["b", "12:00", "12:20"], ["b", "15:00", "15:20"], ["c", "17:00", "17:10"]]);
  const ok = agenda([["a", "09:50", "10:30"], ["b", "12:00", "12:30"], ["b", "14:55", "15:20"], ["c", "17:00", "17:10"]]);
  eq.deepEqual(rodar(f, h("17:20"), ok).tipos, []);
  eq.deepEqual(rodar(f, h("15:30"), agenda([["a", "09:50", "10:30"], ["b", "12:00", "12:30"]])).tipos, ["naochegou"]);
});
test("viagem que vira o dia", () => {
  const p = M.montar(ficha([["a", "23:30", "23:50"], ["b", "01:50", "02:10"]]), 0);
  eq.deepEqual([p[0].p, p[1].c], [h("23:50"), 1440 + h("01:50")]);
  const q = M.montar(ficha([["a", "23:40", "00:10"], ["b", "02:00", "02:10"]]), 1440);
  eq.deepEqual([q[0].c, q[0].p, q[1].c], [h("23:40"), 1440 + 10, 1440 + 120]);
});
test("parada pulada não trava a viagem", () => {
  const r = rodar(ficha(ABC), h("14:20"), agenda([["a", "09:50", "10:30"], ["c", "14:00", "14:20"]]));
  eq.equal(r.v.fimReal, h("14:00")); eq.equal(r.v.real[1].pulou, true);
});
test("encerrar pelo monitor guarda o motivo; atraso visto não reabre", () => {
  let feito = false;
  const r = rodar(ficha(ABC), h("12:28"), agenda([["a", "09:50", "10:30"]]), (c, t) => {
    if (!feito && c.abertos()[0]) { feito = true; const a = c.abertos()[0]; c.ver(a, t); c.encerrar(a, t, "Trânsito"); }
  });
  eq.deepEqual(r.tipos, ["naochegou"]); eq.equal(r.c.alertas[0].motivo, "Trânsito");
});
test("turnos trocam às 7h, 15h e 23h", () =>
  eq.deepEqual(["06:59", "07:00", "15:00", "23:00"].map(x => M.nomeTurno(h(x))), ["noite", "manhã", "tarde", "noite"]));

/* mesma forma da linha que vai e volta duas vezes, com parada na base no meio */
const bate = () => { const f = ficha([["a", "01:00", "01:10"], ["b", "04:00", "05:00"], ["a", "08:00", "08:20"],
  ["a", "11:00", "11:20"], ["b", "15:00", "16:00"], ["b", "17:00", "17:20"], ["a", "21:00", "21:20"]]);
  f.paradas.forEach(p => { if (p.id === "a") p.n = "CTCE PORTO ALEGRE"; }); return f; };
test("parada na base divide a ficha em duas viagens", () => {
  const [x, y, z] = M.criarViagens(bate(), 0, "AAA0A00");
  eq.equal(z, undefined);
  eq.deepEqual([x.paradas[0].p, x.fim, y.paradas[0].p, y.fim].map(M.hm), ["01:10", "08:00", "11:20", "21:00"]);
  eq.equal(x.proxima, y); eq.equal(y.paradas[1].volta, h("17:00"));   // descanso fora da base continua junto
});
test("parado na base entre as viagens não gera alerta", () => {
  const r = rodar(bate(), h("21:10"), agenda([["a", "01:00", "01:10"], ["b", "04:00", "05:00"], ["a", "08:00", "11:20"], ["b", "15:00", "17:20"], ["a", "21:00", "21:30"]]));
  eq.deepEqual(r.tipos, []); eq.deepEqual(r.vs.map(v => M.hm(v.fimReal)), ["08:00", "21:00"]);
});
test("volta atrasada avisa da próxima saída e não duplica alerta", () => {
  const r = rodar(bate(), h("11:18"), agenda([["a", "01:00", "01:10"], ["b", "04:00", "05:00"], ["a", "11:15", "11:20"]]));
  eq.deepEqual(r.tipos, ["naochegou"]); eq.match(r.c.alertas[0].texto, /sai de novo às 11:20, com outro motorista/);
});
test("troca de motorista em parada e na estrada", () => {
  const f = ficha(ABC); f.trocas = [h("11:10"), h("12:10")];
  const [v] = M.criarViagens(f, 0, "AAA0A00");
  eq.deepEqual(v.trocas, [{ t: h("11:10"), ponto: null }, { t: h("12:10"), ponto: "PONTO b" }]);
});
test("com um motorista só na escala, a parada na base é descanso", () => {
  const f = bate(); f.direto = true;
  const vs = M.criarViagens(f, 0, "AAA0A00");
  eq.equal(vs.length, 1); eq.equal(M.hm(vs[0].fim), "21:00"); eq.equal(vs[0].paradas[2].volta, h("11:00"));
});
test("troca meia hora depois da saída da ficha conta na parada longa", () => {
  const f = bate(); f.trocas = [h("17:50")];
  const v = M.criarViagens(f, 0, "AAA0A00")[1];
  eq.deepEqual(v.trocas, [{ t: h("17:50"), ponto: "PONTO b" }]); eq.equal(v.paradas[1].troca, true);
});
test("ficha de MT soma 1 hora, inclusive na virada do dia e na troca de motorista", () => {
  const f = ficha([["a", "23:00", "23:30"], ["b", "02:00", "02:20"], ["c", "05:00", "05:10"]]);
  f.trocas = [24 * 60 + h("02:10")];
  const [rs] = M.criarViagens({ ...f, linha: "LTR-RS-1" }, 0, "AAA0A00"), [mt] = M.criarViagens({ ...f, linha: "LTR-MT-1" }, 0, "AAA0A00");
  eq.equal(M.hm(mt.paradas[0].p), "00:30"); eq.equal(M.hm(mt.fim), "06:00"); eq.equal(M.hm(mt.trocas[0].t), "03:10");
  eq.deepEqual(mt.paradas.map((p, i) => p.p - rs.paradas[i].p), [60, 60, 60]); eq.equal(mt.trocas[0].ponto, "PONTO b");
});
test("sinal some na última chegada: avisa com ressalva, encerra em 6h e libera a próxima viagem", () => {
  const onde = agenda([["a", "01:00", "01:10"], ["b", "04:00", "05:00"], ["b", "19:00", "19:20"]]);
  const r = rodar(bate(), h("21:10"), t => t >= h("07:40") && t < h("08:40") ? undefined : onde(t));
  const a = r.c.alertas.find(a => a.tipo === "naochegou");
  eq.match(a.texto, /sem posição das 07:39 às 08:40, então ele pode ter passado/);
  eq.equal(a.perdido, true); eq.equal(M.hm(a.fim), "14:01"); eq.equal(r.vs[0].perdida, true);
  eq.notEqual(r.vs[1].ultimo, null);
});
