"""Monta public/missoes/: porta (identificação + senha) e a apresentação cifrada dentro dela.
Uso: python3 -I montar.py <pasta-fonte> <pasta-saida>   (a senha é pedida pelo cifrar.mjs)"""
import sys, os, json, subprocess, shutil, tempfile, getpass

base, saida = sys.argv[1], sys.argv[2]
ler = lambda *p: open(os.path.join(base, *p), encoding="utf-8").read()
s = ler("original", "autor.html")
css = ler("partes", "acesso.css")
paises = ler("paises.json")
SN = '<script defer src="https://app.studioneed.com.br/sn-track.js" data-sn-key="snk_otITHbs1z8VjDJ9thF5NL1Ut3gocSIKt"></script>'
CABECA = ('<meta name="robots" content="noindex, nofollow, noarchive">\n'
          '<meta name="referrer" content="strict-origin-when-cross-origin">\n'
          '<meta name="theme-color" content="#0A1828">\n'
          '<link rel="icon" href="/favicon.png" type="image/png">')


def troca(texto, velho, novo):
    assert texto.count(velho) == 1, (velho[:60], texto.count(velho))
    return texto.replace(velho, novo)


# ── A apresentação (vai cifrada) ──
s = troca(s, "<head><!-- frame-runtime --><!-- /frame-runtime -->", "<head>")
s = troca(s, '<meta name="viewport" content="width=device-width, initial-scale=1">',
          '<meta name="viewport" content="width=device-width, initial-scale=1">\n' + CABECA)
s = troca(s, "</style>\n</head>", "</style>\n<style>\n" + css + ler("partes", "movel.css") + "</style>\n</head>")
s = troca(s, '<nav id="bar" aria-label="Navegação da apresentação">',
          '<nav id="bar" aria-label="Navegação da apresentação">\n  <a class="bar-logo" href="/" target="_blank" rel="noopener" aria-label="Site da Imigrar Brasil"><img src="/marca/logotipo-branco-640.png" alt="Imigrar Brasil" width="118" height="33"></a>')
s = troca(s, '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg></button>\n</nav>',
          '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg></button>\n'
          '  <button type="button" id="pdf" aria-label="Gerar PDF do orçamento"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/><path d="M12 11v6M9.5 14.5 12 17l2.5-2.5"/></svg><span class="rot">Gerar PDF do orçamento</span></button>\n</nav>')
s = troca(s, "<body>\n", "<body>\n" + ler("partes", "interno.html") + ler("partes", "movel.html"))
s = troca(s, "paint(true);\nconst m=String(location.hash)",
          "window.imDeck={state:()=>Object.assign({},comp.state),vals:()=>comp.renderVals(),go:(i)=>go(i),set:(o)=>comp.setState(o)};\npaint(true);\nconst m=String(location.hash)")
s = troca(s, "</body>", "<script>\n" + ler("partes", "interno.js") + "</script>\n<script>\n" + ler("partes", "movel.js") + "</script>\n" + SN + "\n</body>")

tmp = tempfile.mkdtemp()
with open(os.path.join(tmp, "a.html"), "w", encoding="utf-8") as f:
    f.write(s)
# MISSOES_REUSAR=<index.html no ar>: troca só a porta e mantém a apresentação já cifrada (sem pedir a
# senha). Serve para mudar a tela de entrada; mudança na apresentação exige montar com a senha.
reusar = os.environ.get("MISSOES_REUSAR")
# A senha é pedida aqui (sem aparecer na tela) e passa ao cifrar.mjs só pelo ambiente deste processo.
senha = os.environ.get("MISSOES_SENHA")
if not senha and not reusar:
    senha = getpass.getpass("Senha da página /missoes: ")
    if senha != getpass.getpass("Repita a senha: "):
        sys.exit("As senhas não conferem. Nada foi alterado.")
    if len(senha) < 6:
        sys.exit("Use pelo menos 6 caracteres. Nada foi alterado.")
node = None if reusar else shutil.which("node") or next((c for c in ["/opt/homebrew/opt/node@24/bin/node", "/opt/homebrew/bin/node", "/usr/local/bin/node"] if os.path.exists(c)), None)
if not node and not reusar:
    sys.exit("Não achei o node neste Mac. Nada foi alterado.")
if reusar:
    import re
    antigo = open(reusar, encoding="utf-8").read()
    achado = re.search(r'var COFRE = (\{"sal".*?\});', antigo)
    if not achado:
        sys.exit("Não achei a apresentação cifrada em " + reusar)
    with open(os.path.join(tmp, "c.json"), "w") as f:
        f.write(achado.group(1))
else:
  subprocess.run([node, os.path.join(base, "cifrar.mjs"), os.path.join(tmp, "a.html"), os.path.join(tmp, "c.json")], check=True,
               env=dict(os.environ, MISSOES_SENHA=senha))
cofre = open(os.path.join(tmp, "c.json")).read()
shutil.rmtree(tmp)

# ── A porta ──
js = ler("partes", "porta.js").replace("/*PAISES*/[]", paises).replace("/*COFRE*/{}", cofre)
porta = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{CABECA}
<title>Imigrar Missões — Proposta exclusiva</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;1,400&family=Lora:ital,wght@0,400;0,500;0,600;1,400&display=swap" rel="stylesheet">
<style>
:root{{--font-heading:"Cormorant Garamond",Georgia,serif;--font-body:"Lora",Georgia,serif;color-scheme:dark;}}
html,body{{margin:0;height:100%;}}
{css}</style>
</head>
<body class="porta">
{ler("partes", "porta.html")}<script>
{js}</script>
{SN}
</body>
</html>
"""
os.makedirs(saida, exist_ok=True)
open(os.path.join(saida, "index.html"), "w", encoding="utf-8").write(porta)
shutil.copy(os.path.join(base, "jspdf.min.js"), os.path.join(saida, "jspdf.min.js"))
shutil.copy(os.path.join(base, "partes", "pdf.js"), os.path.join(saida, "pdf.js"))
print("Pronto: página montada em", os.path.abspath(os.path.join(saida, "index.html")))
