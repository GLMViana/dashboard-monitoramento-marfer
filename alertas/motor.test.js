// node --test alertas/   (dados inventados)
const { test } = require("node:test"), eq = require("node:assert").strict;
const M = require("./motor.js");
const h = s => { const [a, b] = s.split(":"); return a * 60 + +b; };
const ficha = (ps, uf = "RS") => ({ linha: "LTR-XX-1", sentido: "IDA", uf, od: "A X C", empresa: "X",
  paradas: ps.map(([id, c, p]) => ({ id, n: "PONTO " + id, km: 1, c: h(c), p: h(p) })) });
const ABC = [["a", "10:00", "10:30"], ["b", "12:00", "12:20"], ["c", "14:00", "14:10"]];

/* roda minuto a minuto; onde(t) devolve o ponto, null (estrada) ou undefined (sem sinal) */
function rodar(f, ate, onde, aoPassar) {
  const c = M.criarCentral(), v = M.criarViagem(f, 0, "AAA0A00"); c.viagens.push(v);
  for (let t = v.ini - 5; t <= ate; t++) {
    const p = onde(t); if (p !== undefined) c.observar(v, { t, ponto: p });
    c.avaliar(t); aoPassar?.(c, t);
  }
  return { c, v, tipos: c.alertas.map(a => a.tipo) };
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
test("ficha de Mato Grosso já está no horário de Brasília, sem conversão", () =>
  eq.equal(M.montar(ficha(ABC, "MT"), 0)[0].c, h("10:00")));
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
