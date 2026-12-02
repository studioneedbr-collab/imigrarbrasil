# /corporativo (antigo /b2b) — proposta Imigrar Corporativo (B2B)

Mesma montagem de `../missoes-fonte` (ver o LEIA-ME de lá): porta com identificação (empresa) + senha, proposta
cifrada, PDF do lote simulado (`partes/pdf.js`, fora da parte cifrada), versão de celular em etapas e
"Proposta completa" (as 14 folhas pela impressão do navegador, já preparada no original).

- `original/autor.html`: a proposta do Walter (Claude), **específica de um cliente**: o bloco `CFG` no começo do
  script (cliente, obra, local, data, validade, referência) é o que muda de um cliente para outro.
- Avisos: CRM com origem "Orçamento B2B"; medição nos formulários `orcamento-b2b` e `orcamento-b2b-pdf`.
- Montar (sem senha desde 01/12; a chave é sorteada e vai na porta): `cd b2b-fonte && python3 -I montar.py . ../public/corporativo`
- Arquivos no ar: `public/corporativo/` (index.html, pdf.js, jspdf.min.js, assets/); `public/b2b/index.html` só redireciona para /corporativo/.
