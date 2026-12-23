/* Nomes como o monitor lê, usados na tela e no Telegram. */
var Textos = (() => {
  const SIGLA=/^(ctce|cdd|ac|agf|agc|cel|cte|cee|cto|ce|sc|rs|ba|mt|pr|pae|lem|smv|saj|br)$/i, MIN=/^(de|da|do|das|dos|e|x)$/i;
  const nome=s=>s.replace(/[^\s\/]+/g,w=>SIGLA.test(w)?w.toUpperCase():MIN.test(w)?w.toLowerCase():w[0].toUpperCase()+w.slice(1).toLowerCase());
  const trajeto=s=>nome(s.replace(/\bPAE\b/g,"Porto Alegre").replace(/\bSTA /g,"Santa ").replace(/Cruz Sul/i,"Cruz do Sul")).replace(/\s*(\/| x )\s*/g," → ");
  const base=l=>l.split("-").slice(1,3).join(" ");       // LTR-RS-91990-A8 vira RS 91990
  const TIPOS={cedo:"Saiu antes da hora",naosaiu:"Não saiu",naochegou:"Não chegou",semsinal:"Sem sinal"};
  return { nome, trajeto, base, TIPOS };
})();
if (typeof module !== "undefined") module.exports = Textos;
