"""Lê as fichas técnicas (PDF) e gera a base de horários.

Uso: python3 extrair_fichas.py PASTA_DOS_PDFS SAIDA.json [PLACAS.csv [ESCALA.json]]
PLACAS.csv: colunas linha;sentido;placas (placas separadas por /)
ESCALA.json: saída do extrair_escala.py, para marcar as trocas de motorista
Precisa do pdftotext (poppler-utils).

Cada ficha é conferida: a duração calculada pelas paradas tem que bater com
a linha "Totais" do próprio PDF. O que não bater sai na lista de avisos.
"""
import csv, json, pathlib, re, subprocess, sys

# As fichas novas vêm sem acento nas paradas. Palavra fora da lista fica como está.
ACENTOS = {re.sub(r"[ÁÂÃ]", "A", re.sub(r"[ÉÊ]", "E", re.sub("Í", "I", re.sub(
    r"[ÓÔÕ]", "O", re.sub("Ú", "U", w.replace("Ç", "C")))))): w for w in """
ANTÔNIO GONÇALVES BAIANÓPOLIS BALNEÁRIO CANDELÁRIA GUIMARÃES CRISTÓPOLIS FILADÉLFIA GUAPORÉ
ILÓPOLIS JUÍNA MAÇAMBARÁ MUÇUM BRÉSCIA NÚCLEO PARAÍSO POÇO POXORÉU SÃO VITÓRIA TEUTÔNIA CORRÊA
WESTFÁLIA SEBASTIÃO TAQUARI BAGÉ GARÇAS CAPÃO CONCÓRDIA JOAÇABA LUÍS MAGALHÃES OSÓRIO TANGARÁ
TRAMANDAÍ UNIÃO CUIABÁ FLORIANÓPOLIS""".split()}


def acentuar(s):
    return re.sub(r"\w+", lambda m: ACENTOS.get(m[0], m[0]), s)


DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab"]
PARADA = re.compile(
    r"^\s*(\d+)\s+(\d{3,})\s+(.+?)\s{2,}(?:([\d.]+)\s+)?(\d\d:\d\d)\s+(\d\d:\d\d)\s+\d\d:\d\d")


def minutos(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def duracao(paradas):
    """Minutos entre a primeira chegada e a última saída, contando a virada do dia."""
    total, anterior = 0, paradas[0]["c"]
    for p in paradas:
        for t in (p["c"], p["p"]):
            total += (t - anterior) % 1440
            anterior = t
    return total


def dias_de_operacao(pdf):
    """Casa cada X do quadro Frequência com o dia pela posição na página."""
    xml = subprocess.run(["pdftotext", "-bbox", "-l", "1", str(pdf), "-"],
                         capture_output=True, text=True, check=True).stdout
    pal = [((float(a) + float(c)) / 2, float(b), t) for a, b, c, t in re.findall(
        r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<', xml)]
    y = next(b for _, b, t in pal if t == "Dom")
    cab = {t: x for x, b, t in pal if t in DIAS and abs(b - y) < 2}
    return {DIAS.index(min(cab, key=lambda d: abs(cab[d] - x)))
            for x, b, t in pal if t == "X" and 0 < b - y < 20 and x > cab["Dom"] - 9}


def ler(pdf):
    txt = subprocess.run(["pdftotext", "-layout", str(pdf), "-"],
                         capture_output=True, text=True, check=True).stdout
    linhas = txt.split("\n")
    num, linha = re.search(r"FICHA T.CNICA - (\d+)\s*/\s*(\S+)", txt).groups()

    i = next(k for k, l in enumerate(linhas) if "Dom Seg Ter" in l)
    freq = dias_de_operacao(pdf)

    j = next(k for k, l in enumerate(linhas) if "Atividade Principal" in l)
    sentido = linhas[j + 1].split()[-1]
    # origem e destino ficam na coluna do cabeçalho
    od = linhas[i + 1][linhas[i].index("Origem / Destino") - 3:]
    od = re.split(r"\s{2,}", od.strip())[0]

    paradas = [dict(id=m[2], n=acentuar(m[3].strip()), km=int((m[4] or "0").replace(".", "")), c=minutos(m[5]), p=minutos(m[6]))
               for m in map(PARADA.match, linhas) if m]
    avisos = []
    tot = re.search(r"Totais:\s+[\d.]+\s+(\d+:\d\d)\s+(\d+:\d\d)\s+(\d+:\d\d)\s+(\d+:\d\d)", txt)
    if not paradas:
        avisos.append("sem paradas")
    elif not tot:
        avisos.append("sem linha de totais para conferir")
    elif sum(map(minutos, tot.groups())) != duracao(paradas):
        avisos.append(f"duração calculada {duracao(paradas)} min, "
                      f"totais do PDF {sum(map(minutos, tot.groups()))} min")
    if not freq:
        avisos.append("sem dia de operação")
    return dict(ficha=num, linha=linha, uf=linha.split("-")[1], sentido=sentido, od=acentuar(re.sub(r"(?<=[A-ZÁ])X(?=(SINOP|CUIAB))", " X ", od)),
                empresa="Rododias" if "RODODIAS" in txt else "Marfer",
                dias=sorted(freq), paradas=paradas), avisos


def trocas(ficha, dias):
    """Segue a sequência de motoristas da escala ao longo da ficha.

    Devolve os minutos (a partir da 0h do dia da ficha) em que outro assume.
    Quando a escala muda conforme o dia, prefere o dia em que alguém
    assume na hora da partida e, entre esses, a sequência mais completa.
    """
    ini = ficha["paradas"][0]["p"]
    fim = ini + duracao(ficha["paradas"])
    achadas = []
    for janelas in dias:
        # quem está dirigindo na partida: a janela que começa mais perto dela, ou a que a contém
        cont = [((ini - i + 35) % 1440, q, i, f) for q, i, f in janelas if (ini - i + 35) % 1440 < (f - i) % 1440 + 35]
        if not cont:
            continue
        folga, quem, i, f = min(cont)
        t, out = ini + 35 - folga + (f - i) % 1440, []
        while t < fim - 30:
            # assume alguém diferente, em até 6 horas
            prox = [((i - t) % 1440, q, i, f) for q, i, f in janelas if q != quem and (i - t) % 1440 <= 360]
            if not prox:
                break
            espera, quem, i, f = min(prox)
            t += espera
            if t < fim - 30:
                out.append(t)
            t += (f - i) % 1440
        achadas.append((folga <= 70, len(out), out))
    return max(achadas, default=(0, 0, []))[2]


def um_motorista(ficha, dias):
    """Verdadeiro quando, na escala, uma janela só cobre a ficha da partida à última chegada."""
    ini = ficha["paradas"][0]["p"]
    ult = ficha["paradas"][-1]
    fim = duracao(ficha["paradas"]) - (ult["p"] - ult["c"]) % 1440
    return any((ini - i + 35) % 1440 <= 70 and (f - ini) % 1440 >= fim for j in dias for _, i, f in j)


def main():
    pasta, saida = sys.argv[1:3]
    placas = {}
    if len(sys.argv) > 3:
        for r in csv.DictReader(open(sys.argv[3], encoding="utf8"), delimiter=";"):
            placas[r["linha"], r["sentido"]] = [p.strip() for p in r["placas"].split("/")]
    escala = json.load(open(sys.argv[4])) if len(sys.argv) > 4 else {}
    fichas = []
    for pdf in sorted(pathlib.Path(pasta).rglob("*.pdf")):
        f, avisos = ler(pdf)
        f["placas"] = placas.get((f["linha"], f["sentido"]), [])
        if placas and not f["placas"]:
            avisos.append(f"sem placa para {f['linha']} {f['sentido']}")
        uf, num = f["linha"].split("-")[1:3]
        f["trocas"] = trocas(f, escala.get(f"{uf} {num}|{f['sentido']}", [])) if f["paradas"] else []
        f["direto"] = bool(f["paradas"]) and um_motorista(f, escala.get(f"{uf} {num}|{f['sentido']}", []))
        fichas.append(f)
        for a in avisos:
            print(f"AVISO {pdf.name}: {a}")
    json.dump(fichas, open(saida, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(len(fichas), "fichas,", sum(len(f["paradas"]) for f in fichas), "paradas")


if __name__ == "__main__":
    main()
