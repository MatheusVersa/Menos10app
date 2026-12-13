# Orçamento — controle do orçamento familiar

App web (PWA, funciona no celular e sem internet) feito a partir da planilha
"Orçamento Familiar 2026 e 2027". Mesma estrutura: grupos (Receitas, Compromissos
e Rotina, Variáveis/Família, Cartões, Moradia), uma linha por despesa, um valor
por mês, totais, saldo do mês e saldo acumulado.

- **Mês**: o mês atual como uma coluna da planilha; toque no valor para mudar,
  marque ✓ quando pagar. Linhas fixas já sugerem aplicar o valor nos meses seguintes.
- **Planilha**: a grade completa (azul = editável, verde = cálculo).
- **Painel**: o "Painel 2027" — totais do ano, saldo sem extras, gráficos,
  empréstimos e quando acabam.
- **Ajustes**: importar a planilha .xlsx, exportar de volta para Excel (com
  fórmulas), backup, reserva, meses.

Nenhum dado pessoal fica no código: os valores entram pela importação da planilha
e ficam guardados no aparelho (localStorage).

Rodar localmente: `python3 -m http.server` nesta pasta e abrir `http://localhost:8000`.

Biblioteca usada: SheetJS 0.18.5 (`vendor/xlsx.mini.min.js`, licença Apache-2.0).
