# Orçamento — controle do orçamento familiar

App web (PWA, funciona no celular e sem internet) feito a partir da planilha
"Orçamento Familiar 2026 e 2027". Mesma estrutura: grupos (Receitas, Compromissos
e Rotina, Variáveis/Família, Cartões, Moradia), uma linha por despesa, um valor
por mês, totais, saldo do mês e saldo acumulado.

- **Mês**: quanto sobra ou falta no mês, contas pagas e as linhas de cada grupo;
  toque no valor para mudar, marque o círculo quando pagar.
- **Ano**: um cartão por mês (entra, sai, saldo e acumulado).
- **Painel**: o "Painel 2027" — totais do ano, saldo sem extras, gráficos,
  empréstimos e quando acabam.
- **Ajustes**: importar a planilha .xlsx, exportar de volta para Excel (com
  fórmulas), backup, reserva, meses.

Conta e sincronização: Firebase (o mesmo projeto do Menos 10). Cada família tem
um documento `orc/{código}`; o link de convite (`?f=código`) coloca a outra pessoa
no mesmo orçamento. As regras estão em `../firestore.rules` e precisam ser
publicadas no console do Firebase.

A planilha oficial vai embutida em `seed.js` **criptografada** (AES-GCM com
PBKDF2): o repositório é público, então os valores só abrem com a senha.

Rodar localmente: `python3 -m http.server` na raiz do repositório e abrir `http://localhost:8000/orcamento/`.

Biblioteca usada: SheetJS 0.18.5 (`vendor/xlsx.mini.min.js`, licença Apache-2.0).
