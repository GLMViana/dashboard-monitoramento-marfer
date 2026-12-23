/* Motor de alertas de horário. Não sabe nada de tela nem de rastreador:
   recebe a ficha, recebe observações (em que ponto a placa está agora) e
   devolve alertas. Tempo sempre em minutos, no horário de Brasília. As fichas
   já vêm nesse horário em todos os estados, Mato Grosso incluído. */
var Motor = (() => {
  const DIA = 1440;
  const LIMITE = 360;   // minutos depois do fim previsto em que a viagem deixa de ser acompanhada
  const PADRAO = { cedo: 5, saida: 10, chegada: 15, sinal: 15 };
  const TURNOS = [["manhã", 420, 900], ["tarde", 900, 1380], ["noite", 1380, 1860]];

  const hm = t => {
    t = ((Math.round(t) % DIA) + DIA) % DIA;
    return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
  };
  const dur = m => { m = Math.round(m); return m < 60 ? m + " min" : Math.floor(m / 60) + "h" + (m % 60 ? String(m % 60).padStart(2, "0") : ""); };
  // índice corrido do turno: muda a cada troca (7h, 15h, 23h)
  const turno = t => Math.floor((t - 420) / 480);
  const nomeTurno = t => TURNOS[((turno(t) % 3) + 3) % 3][0];

  /* Parada repetida na ficha quer dizer que o caminhão ficou parado ali.
     Em Porto Alegre a viagem acaba, troca o motorista e começa outra, a não
     ser que a escala mostre um motorista só na ficha toda (ficha.direto).
     Nos demais pontos é descanso no meio da mesma viagem: o caminhão pode
     sair e voltar, então vale a hora de voltar e a saída final. */
  const BASE = /^CTCE PORTO ALEGRE$/i;

  /* Põe as paradas em tempo corrido, contando a virada do dia. */
  function montar(ficha, dia0) {
    const out = [];
    // o dia da ficha é o da partida: chegada 23:40 com saída 00:10 começa na véspera
    let ant = ficha.paradas[0].c, base = dia0 - (ficha.paradas[0].p < ant ? DIA : 0);
    const corrido = h => { if (h < ant) base += DIA; ant = h; return base + h; };
    for (const p of ficha.paradas) {
      const c = corrido(p.c), s = corrido(p.p), u = out[out.length - 1];
      const repete = u && u.id === p.id;
      if (repete && (ficha.direto || !BASE.test(p.n))) { u.volta = c; u.p = s; }
      else out.push({ id: p.id, n: p.n, c, p: s, volta: null, nova: !!repete, troca: false });
    }
    return out;
  }

  /* A ficha de MT vem na hora de lá, 1 hora a menos que Brasília. Daqui em
     diante tudo corre na hora de Brasília, que é a do monitoramento. */
  const fuso = linha => /^LTR-MT-/.test(linha) ? 60 : 0;

  /* Uma ficha vira uma ou mais viagens, ligadas entre si por anterior e proxima. */
  function criarViagens(ficha, dia0, placa) {
    dia0 += fuso(ficha.linha);
    const grupos = [];
    for (const p of montar(ficha, dia0)) p.nova || !grupos.length ? grupos.push([p]) : grupos[grupos.length - 1].push(p);
    const vs = grupos.map((g, k) => criarViagem(ficha, dia0, placa, g, k, grupos.length));
    vs.forEach((v, k) => { v.anterior = vs[k - 1] || null; v.proxima = vs[k + 1] || null; });
    return vs;
  }
  function criarViagem(ficha, dia0, placa, paradas, parte, partes) {
    // trocas de motorista dentro desta viagem, em parada ou na estrada
    const fim = paradas[paradas.length - 1], trocas = [];
    for (const m of ficha.trocas || []) {
      const t = dia0 + m, folga = p => p.volta != null ? 35 : 10,
        // ficha e escala divergem até meia hora na parada longa
        p = paradas.find((p, i) => i && t >= p.c - folga(p) && t <= p.p + folga(p));
      if (p) p.troca = true;
      if (t > paradas[0].p + 10 && t < fim.c - 10) trocas.push({ t, ponto: p ? p.n : null });
    }
    return {
      id: ficha.linha + "/" + ficha.sentido + "/" + dia0 + "/" + parte, parte: parte + 1, partes, trocas, anterior: null, proxima: null, placa, linha: ficha.linha, sentido: ficha.sentido,
      od: ficha.od, uf: ficha.uf, empresa: ficha.empresa, paradas, ini: paradas[0].c, fim: paradas[paradas.length - 1].c,
      i: 0, dentro: false, descanso: false, fimReal: null, ultimo: null, buraco: null, perdida: false, avisado: 0,
      real: paradas.map(() => ({ c: null, p: null, pulou: false }))
    };
  }

  function criarCentral(tolerancia = () => PADRAO) {
    const viagens = [], alertas = [], abertos = new Map();

    function abrir(v, tipo, t, alvo, min, texto) {
      const chave = v.id + "|" + tipo + "|" + v.i;
      let a = abertos.get(chave);
      if (!a) {
        a = { id: alertas.length + 1, chave, tipo, viagem: v, placa: v.placa, linha: v.linha, parada: v.i,
              ponto: v.paradas[v.i].n, previsto: alvo, abertoEm: t, visto: null, motivo: "", fim: null, desfecho: "" };
        alertas.push(a); abertos.set(chave, a);
      }
      a.min = min; a.texto = texto;
      return a;
    }
    function fechar(a, t, desfecho) { a.fim = t; a.desfecho = desfecho; abertos.delete(a.chave); }
    const fecharTipo = (v, tipos, t, desfecho) => {
      for (const a of [...abertos.values()]) if (a.viagem === v && tipos.includes(a.tipo)) fechar(a, t, desfecho);
    };

    /* obs: { t, ponto } com ponto = id do local onde a placa está, ou null na
       estrada. Sem posição do rastreador, simplesmente não chame. */
    function observar(v, { t, ponto }) {
      if (v.fimReal != null || v.anterior && v.anterior.fimReal == null) return;
      if (v.ultimo != null && t - v.ultimo > tolerancia(v).sinal) v.buraco = [v.ultimo, t];
      v.ultimo = t;
      const n = v.paradas.length;
      if (v.dentro && ponto !== v.paradas[v.i].id) {
        const p = v.paradas[v.i];
        if (p.volta != null && t < p.volta) { v.dentro = false; v.descanso = true; }
        else {
          const cedo = p.p - t, tol = tolerancia(v);
          v.real[v.i].p = t;
          fecharTipo(v, ["naosaiu"], t, "Saiu às " + hm(t));
          if (cedo > tol.cedo)
            abrir(v, "cedo", t, p.p, cedo, `Saiu de ${p.n} às ${hm(t)}. O previsto era ${hm(p.p)}.`);
          v.dentro = false; v.descanso = false; v.i++;
        }
      }
      if (!v.dentro && ponto != null) {
        // aceita pular até 2 paradas: rastreador que falhou ou ponto não atendido
        let j = v.i;
        while (j < n && j <= v.i + 2 && v.paradas[j].id !== ponto) j++;
        if (j >= n || v.paradas[j].id !== ponto) return;
        if (j > v.i) {
          for (let k = v.i; k < j; k++) v.real[k].pulou = true;
          fecharTipo(v, ["naochegou"], t, "Passou direto e chegou em " + v.paradas[j].n);
          v.i = j;
        }
        const p = v.paradas[j], alvo = v.descanso ? p.volta : p.c;
        if (v.real[j].c == null) v.real[j].c = t;
        v.dentro = true;
        const atraso = t - alvo;
        v.avisado = atraso > tolerancia(v).chegada ? Math.max(v.avisado, atraso) : 0;
        fecharTipo(v, ["naochegou"], t, `Chegou às ${hm(t)}, ${dur(Math.max(0, atraso))} depois`);
        fecharTipo(v, ["cedo"], t, `Já chegou em ${p.n}`);
        if (j === n - 1) { v.fimReal = t; fecharTipo(v, ["semsinal", "naosaiu"], t, "Viagem concluída"); }
      }
    }

    function avaliar(v, t) {
      if (v.fimReal != null || t < v.ini) return;
      // a placa ainda não voltou da viagem anterior: o alerta de lá já está valendo
      if (v.anterior && v.anterior.fimReal == null) return;
      // chegada que o rastreador não registrou não pode ficar cobrando para sempre nem travar a próxima viagem
      if (t > v.fim + LIMITE) {
        v.fimReal = t; v.perdida = true;
        for (const a of [...abertos.values()]) if (a.viagem === v) { a.perdido = true; fechar(a, t, `${dur(LIMITE)} depois do previsto e sem confirmação de chegada`); }
        return;
      }
      const tol = tolerancia(v), p = v.paradas[v.i], mudo = t - (v.ultimo ?? Math.max(v.ini, v.anterior ? v.anterior.fimReal : 0));
      if (mudo > tol.sinal) {
        const onde = v.dentro ? "Estava em " + p.n : v.i ? `Estava entre ${v.paradas[v.i - 1].n} e ${p.n}` : "Devia estar em " + p.n;
        abrir(v, "semsinal", t, null, mudo, `Rastreador sem posição desde ${hm(t - mudo)}. ${onde}.`);
        return;  // sem posição não dá pra afirmar atraso
      }
      fecharTipo(v, ["semsinal"], t, "Sinal voltou às " + hm(t));
      /* "avisado" é o atraso que o monitor já conhece. Só avisa de novo na
         parada seguinte se o atraso crescer além dele. */
      if (v.dentro) {
        const m = t - p.p;
        if (m > tol.saida + v.avisado || abertos.has(v.id + "|naosaiu|" + v.i))
          abrir(v, "naosaiu", t, p.p, m, `Devia ter saído de ${p.n} às ${hm(p.p)} e continua no local.`);
      } else {
        const alvo = v.descanso ? p.volta : p.c, m = t - alvo;
        if (m > tol.chegada + v.avisado || abertos.has(v.id + "|naochegou|" + v.i))
          abrir(v, "naochegou", t, alvo, m, v.i || v.descanso
            ? `Devia ter chegado em ${p.n} às ${hm(alvo)} e ainda não chegou.` + falha(v, alvo) + seguinte(v, p)
            : `Ainda não se apresentou em ${p.n}. Devia estar lá às ${hm(alvo)}.`);
      }
    }

    // o sinal sumiu bem na hora prevista: avisa, mas sem afirmar que o caminhão não passou
    const falha = (v, alvo) => v.buraco && v.buraco[1] > alvo - 30 && v.buraco[0] < alvo + 60
      ? ` O rastreador ficou sem posição das ${hm(v.buraco[0])} às ${hm(v.buraco[1])}, então ele pode ter passado por lá.` : "";

    const seguinte = (v, p) => p === v.paradas[v.paradas.length - 1] && v.proxima
      ? ` A placa sai de novo às ${hm(v.proxima.paradas[0].p)}, com outro motorista.`
      : p.troca ? " Tem troca de motorista ali." : "";

    /* Quanto a viagem está fora do previsto agora, em minutos (+ atraso). */
    function desvio(v, t) {
      if (v.fimReal != null) return v.fimReal - v.fim;
      const p = v.paradas[v.i];
      if (v.dentro) return Math.max(0, t - p.p);  // parado antes da hora de sair não é atraso
      const alvo = v.descanso ? p.volta : p.c;
      if (t > alvo) return t - alvo;
      return v.i && v.real[v.i - 1].p != null ? v.real[v.i - 1].p - v.paradas[v.i - 1].p : 0;
    }

    return {
      viagens, alertas, observar, desvio,
      abertos: () => [...abertos.values()],
      avaliar: t => viagens.forEach(v => avaliar(v, t)),
      ver(a, t) { a.visto = a.visto ?? t; if (a.tipo === "naosaiu" || a.tipo === "naochegou") a.viagem.avisado = Math.max(a.viagem.avisado, a.min); },
      encerrar(a, t, motivo) { a.motivo = motivo; fechar(a, t, "Encerrado pelo monitor"); }
    };
  }
  return { criarCentral, criarViagens, montar, fuso, hm, dur, turno, nomeTurno, PADRAO, DIA };
})();
if (typeof module !== "undefined") module.exports = Motor;
