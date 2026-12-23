"""Lê a planilha de escalas e guarda as janelas de direção de cada linha.

Uso: python3 -I extrair_escala.py ESCALAS.xlsx dados/escala.json
Motorista vira número (0, 1, 2): nome nenhum sai daqui. Precisa do openpyxl.
"""
import json, re, sys
import openpyxl

UF = {"MATO GROSSO": "MT", "BAHIA": "BA", "SANTA CATARINA": "SC", "RIO GRANDE DO SUL": "RS", "PARANA": "PR", "PARANÁ": "PR"}


def main():
    res, chave = {}, None
    for ws in openpyxl.load_workbook(sys.argv[1], data_only=True):
        for r in ws.iter_rows(values_only=True):
            m = re.match(r"LTR\s*(\d+)\s*(IDA|VOLTA)?", str(r[0] or "").strip())
            if m:
                chave = f"{UF[ws.title.strip().upper()]} {m[1]}|{m[2] or 'AMBOS'}"
                res[chave] = {}
                continue
            for col, cel in enumerate(r[1:] if chave else []):
                nome = str(cel or "").split("(")[0].strip()
                for g in re.findall(r"\(\s*(\d+):(\d+)\s*-\s*(\d+):(\d+)\s*\)", str(cel or "")):
                    a, b, c, d = map(int, g)
                    res[chave].setdefault(col, []).append([nome, (a * 60 + b) % 1440, (c * 60 + d) % 1440])
        chave = None
    fora = {}
    for k, dias in res.items():
        unicos = []
        for j in dias.values():
            ids = list(dict.fromkeys(n for n, _, _ in j))
            j = sorted([ids.index(n), i, f] for n, i, f in j)
            if j not in unicos:
                unicos.append(j)
        fora[k] = unicos
    json.dump(fora, open(sys.argv[2], "w"))
    print(len(fora), "linhas,", sum(1 for v in fora.values() if v), "com horário de motorista")


if __name__ == "__main__":
    main()
