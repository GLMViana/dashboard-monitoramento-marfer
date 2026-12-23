"""Junta modelo, motor, simulador e base de horários num HTML só.

Uso: python3 montar.py dados/fichas.json dados/painel.html
A saída tem horários e placas reais: não publique num repositório aberto.
"""
import json, pathlib, re, sys

aqui = pathlib.Path(__file__).parent
fichas = json.load(open(sys.argv[1], encoding="utf8"))
for f in fichas:  # a tela não usa estes campos, então eles não vão junto
    del f["ficha"]
    for p in f["paradas"]:
        del p["km"]
logo = re.search(r'class="logo-chip"><img src="(data:[^"]+)"', (aqui.parent / "index.html").read_text("utf8"))[1]
html = (aqui / "painel.modelo.html").read_text("utf8")
for chave, valor in {
    "@@LOGO@@": logo,
    "@@MOTOR@@": (aqui / "motor.js").read_text("utf8"),
    "@@TEXTOS@@": (aqui / "textos.js").read_text("utf8"),
    "@@SIMULADOR@@": (aqui / "simulador.js").read_text("utf8"),
    "@@FICHAS@@": json.dumps(fichas, ensure_ascii=False).replace("<", "\\u003c"),
}.items():
    html = html.replace(chave, valor)
pathlib.Path(sys.argv[2]).write_text(html, "utf8")
print(sys.argv[2], len(html) // 1024, "KB")
