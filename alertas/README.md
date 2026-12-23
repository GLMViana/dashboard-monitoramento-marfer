# Alertas de horário (protótipo)

Compara o horário previsto nas fichas técnicas com a posição de cada placa e avisa o monitoramento.
Por enquanto as posições são simuladas.

- `extrair_fichas.py`: lê os PDFs e gera a base de horários, conferindo cada ficha com o total do próprio PDF
- `extrair_escala.py`: lê a planilha de escalas e guarda só as janelas de direção, sem nome de motorista
- `motor.js`: regras dos alertas (`node --test motor.test.js`)
- `telegram.js`: manda os alertas para o grupo e recebe o "Estou vendo" (`node --test telegram.test.js`)
- `textos.js`: nomes usados na tela e no Telegram
- `windows/`: atalhos e instruções para o computador que fica ligado
- `simulador.js`: posições inventadas, sai quando houver rastreador
- `painel.modelo.html` e `montar.py`: a tela, montada num arquivo só

```
python3 -I extrair_escala.py ESCALAS.xlsx dados/escala.json
python3 extrair_fichas.py PASTA_DOS_PDFS dados/fichas.json dados/placas.csv dados/escala.json
python3 montar.py dados/fichas.json dados/painel.html
```

O token do robô fica só em `dados/telegram.json`, na máquina que roda o programa.

Parada repetida na ficha é caminhão parado. Em Porto Alegre ela encerra a viagem, troca o motorista e começa outra,
a não ser que a escala mostre um motorista só na ficha toda;
nos outros pontos é descanso dentro da mesma viagem. As demais trocas de motorista vêm da escala.

A pasta `dados/` fica fora do git de propósito: tem rota, horário e placa reais, e este repositório é público.
