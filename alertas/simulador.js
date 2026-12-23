/* Posições inventadas para o protótipo. Quando houver rastreador de verdade,
   só este arquivo sai: o motor continua recebendo { t, ponto }. */
var Simulador = (() => {
  function semente(s) { let h = 1779033703; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 3432918353), h = h << 13 | h >>> 19;
    return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }

  /* Sorteia o que acontece com a viagem e devolve onde(t): id do ponto,
     null na estrada, undefined sem sinal. */
  function roteiro(v, cena) {
    const r = semente(v.id), n = v.paradas.length, estadias = [];
    const CASO = { naochegou: .7, cedo: .8, naosaiu: .9, semsinal: .97 };
    let caso = r(), alvo = Math.floor(r() * Math.max(1, n - 1));
    if (cena) { caso = CASO[cena.tipo]; alvo = cena.i - (cena.tipo === "naochegou" ? 1 : 0); }
    let atraso = 0, mudo = null;
    v.paradas.forEach((p, i) => {
      const jogo = () => Math.round((r() - .45) * 7);
      if (caso > .62 && caso < .76 && i === alvo + 1) atraso += cena ? cena.min : 22 + Math.round(r() * 35);
      const chega = i ? Math.max(estadias[i - 1].b + 3, p.c + atraso + jogo()) : p.c - 25;
      let sai = Math.max(chega + 4, p.p + atraso + Math.max(-3, jogo()));
      if (caso >= .76 && caso < .87 && i === alvo) sai = Math.max(chega + 3, p.p - (cena ? cena.min : 11 + Math.round(r() * 14)));
      if (caso >= .87 && caso < .95 && i === alvo) { const d = cena ? cena.min : 16 + Math.round(r() * 30); sai += d; atraso += d; }
      if (caso >= .95 && i === alvo) mudo = cena ? [cena.t - 21, cena.t + 40] : [sai + 12, sai + 75];
      if (atraso) atraso = Math.max(0, atraso - 6);   // vai recuperando na estrada
      estadias.push({ id: p.id, a: chega, b: sai });
    });
    return t => {
      if (mudo && t >= mudo[0] && t < mudo[1]) return undefined;
      for (const e of estadias) if (t >= e.a && t < e.b) return e.id;
      return null;
    };
  }
  /* Garante que a demonstração abra em t com um alerta de cada tipo:
     acha, para cada um, uma viagem que tenha parada na hora certa. */
  function encenar(vs, t) {
    const tem = { naochegou: (p, i) => i && p.volta == null && t - p.c >= 18 && t - p.c <= 50,
      naosaiu: p => t - p.p >= 12 && t - p.p <= 45,
      cedo: p => p.p - t >= -8 && p.p - t <= 10,
      semsinal: (p, i, v) => i < v.paradas.length - 1 && t - p.p > 35 && v.paradas[i + 1].c - t > 45 };
    const min = { naochegou: 75, naosaiu: 60, cedo: 17 }, usadas = new Set();
    for (const tipo of ["cedo", "naosaiu", "naochegou", "semsinal"])
      for (const v of vs) {
        const i = usadas.has(v) || v.placa === "sem placa" ? -1
          : v.paradas.findIndex((p, i) => (tipo === "naochegou" || i < v.paradas.length - 1) && tem[tipo](p, i, v));
        if (i >= 0) { usadas.add(v); v.onde = roteiro(v, { tipo, i, t, min: min[tipo] }); break; }
      }
  }
  /* Todas as viagens do período, com uma placa livre para cada uma. */
  function viagens(fichas, dias, criar, abertura) {
    const out = [];
    for (const { dia0, semana } of dias) for (const f of fichas) if (f.dias.includes(semana)) {
      // a mesma placa faz todas as viagens da ficha
      const vs = criar(f, dia0, ""), ini = vs[0].ini, fim = vs[vs.length - 1].fim;
      const ocupada = p => out.some(o => o.placa === p && o.ini < fim && ini < o.fim);
      const placa = f.placas.find(p => !ocupada(p)) || f.placas[0] || "sem placa";
      for (const v of vs) { v.placa = placa; v.onde = roteiro(v); out.push(v); }
    }
    if (abertura) encenar(out, abertura);
    return out;
  }
  return { viagens };
})();
if (typeof module !== "undefined") module.exports = Simulador;
