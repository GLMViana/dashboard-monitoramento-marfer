# Alertas de horário (protótipo)

Compara o horário previsto nas fichas técnicas com a posição de cada placa e avisa o monitoramento.
Por enquanto as posições são simuladas.

- `extrair_fichas.py`: lê os PDFs e gera a base de horários, conferindo cada ficha com o total do próprio PDF
- `motor.js`: regras dos alertas (`node --test motor.test.js`)
- `simulador.js`: posições inventadas, sai quando houver rastreador
- `painel.modelo.html` e `montar.py`: a tela, montada num arquivo só

```
python3 extrair_fichas.py PASTA_DOS_PDFS dados/fichas.json dados/placas.csv
python3 montar.py dados/fichas.json dados/painel.html
```

A pasta `dados/` fica fora do git de propósito: tem rota, horário e placa reais, e este repositório é público.
