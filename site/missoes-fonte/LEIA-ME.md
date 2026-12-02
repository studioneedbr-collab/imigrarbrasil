# /missoes — proposta do Programa Imigrar Missões

Página exclusiva, fora do Google (`noindex`, fora do sitemap e do robots.txt). Arquivos no ar:
`public/missoes/index.html`, `public/missoes/pdf.js` (desenho do PDF, fora da parte cifrada) e `public/missoes/jspdf.min.js` (jsPDF 4.2.1, servido daqui para o PDF não
depender de outro servidor).

**Com senha (01/12/2026).** A apresentação vai cifrada (AES-GCM, chave por PBKDF2 a partir da senha) dentro
da porta: sem a senha, o conteúdo não existe na página nem no código-fonte. A senha não fica guardada em lugar
nenhum; para trocar, montar de novo (abaixo) e subir os dois arquivos. Quem já entrou com a senha antiga
volta a ver a porta.

- `original/autor.html`: a apresentação feita pelo Walter no Claude (11 slides e simulador). Texto e valores mudam aqui.
- `partes/porta.*`: identificação (nome, instituição, CNPJ validado, cargo, WhatsApp com DDI, e-mail) + senha.
- `partes/interno.*`: botão "Gerar PDF do orçamento", logo na barra e aviso de celular em pé.
- `partes/movel.*`: versão de celular e telas baixas (até 820 px de largura ou 500 px de altura), em rolagem
  vertical, com o mesmo texto e o mesmo simulador da apresentação (o PDF sai igual).
- Montar (sem senha desde 01/12; a chave é sorteada e vai na porta): `cd missoes-fonte && python3 -I montar.py . ../public/missoes`

Avisos: ao entrar, lead no CRM (`/api/lead.php`, origem "Orçamento Missões") e formulário `orcamento-missoes`
na medição da Studio Need; ao gerar o PDF, formulário `orcamento-missoes-pdf` com a simulação. A senha nunca vai junto.

**O que exige a senha e o que não exige.** Mudar a apresentação (`original/`, `partes/interno.*`, `partes/movel.*`)
exige montar com a senha. Mudar a tela de entrada (`partes/porta.*`) ou o visual do PDF (`partes/pdf.js`) não:
`MISSOES_REUSAR=../public/missoes/index.html python3 -I montar.py . <pasta-nova>` reaproveita a apresentação cifrada
que está no ar; o `pdf.js` é copiado como está.
