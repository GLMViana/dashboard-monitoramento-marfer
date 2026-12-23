# Alertas de horário (protótipo)

Compara o horário previsto nas fichas técnicas com a posição de cada placa e avisa o monitoramento.
Por enquanto as posições são simuladas.

- `extrair_fichas.py`: lê os PDFs e gera a base de horários, conferindo cada ficha com o total do próprio PDF
- `extrair_escala.py`: lê a planilha de escalas e guarda só as janelas de direção, sem nome de motorista
- `motor.js`: regras dos alertas (`node --test motor.test.js`)
- `simulador.js`: posições inventadas, sai quando houver rastreador
- `painel.modelo.html` e `montar.py`: a tela, montada num arquivo só

```
python3 -I extrair_escala.py ESCALAS.xlsx dados/escala.json
python3 extrair_fichas.py PASTA_DOS_PDFS dados/fichas.json dados/placas.csv dados/escala.json
python3 montar.py dados/fichas.json dados/painel.html
```

Parada repetida na ficha é caminhão parado. Em Porto Alegre ela encerra a viagem, troca o motorista e começa outra,
a não ser que a escala mostre um motorista só na ficha toda;
nos outros pontos é descanso dentro da mesma viagem. As demais trocas de motorista vêm da escala.

A pasta `dados/` fica fora do git de propósito: tem rota, horário e placa reais, e este repositório é público.
