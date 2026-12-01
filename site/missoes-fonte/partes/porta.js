/* Porta da proposta do Programa Imigrar Missões (Studio Need).
 * A apresentação está cifrada (AES-GCM, chave tirada da senha por PBKDF2): sem a senha, o
 * conteúdo não existe na página, nem no código-fonte. Identificação + senha numa tela só.
 * Ao acertar: lead no CRM da Imigrar (/api/lead.php) e aviso pela medição da Studio Need. */
(function () {
  "use strict";
  var PAISES = /*PAISES*/[];
  var COFRE = /*COFRE*/{};
  var CHAVE = "imigrar-missoes-acesso", CHAVE_K = "imigrar-missoes-k";
  var acesso = document.getElementById("acesso");
  var form = document.getElementById("ac-form");
  var pessoa = null;
  function ler() { try { return JSON.parse(localStorage.getItem(CHAVE) || "null"); } catch (e) { return null; } }
  function gravar(k, v) { try { localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); } catch (e) {} }
  function so(d) { return String(d || "").replace(/\D/g, ""); }
  acesso.addEventListener("keydown", function (e) { e.stopPropagation(); });

  // ── Cofre ───────────────────────────────────────────────────────────────
  function b64(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function b64de(buf) { var s = "", a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function chaveDaSenha(senha) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveBits"])
      .then(function (base) { return crypto.subtle.deriveBits({ name: "PBKDF2", salt: b64(COFRE.sal), iterations: COFRE.voltas, hash: "SHA-256" }, base, 256); });
  }
  function abrirCofre(bits) {
    return crypto.subtle.importKey("raw", bits, "AES-GCM", false, ["decrypt"])
      .then(function (k) { return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(COFRE.iv) }, k, b64(COFRE.dados)); })
      .then(function (buf) { return new TextDecoder().decode(buf); });
  }
  function mostrar(html) {
    // A apresentação é um documento inteiro: ela substitui esta porta.
    document.open(); document.write(html); document.close();
  }

  // ── CNPJ ────────────────────────────────────────────────────────────────
  function mascaraCnpj(v) {
    var d = so(v).slice(0, 14), r = d.slice(0, 2);
    if (d.length > 2) r += "." + d.slice(2, 5);
    if (d.length > 5) r += "." + d.slice(5, 8);
    if (d.length > 8) r += "/" + d.slice(8, 12);
    if (d.length > 12) r += "-" + d.slice(12, 14);
    return r;
  }
  function cnpjValido(v) {
    var d = so(v);
    if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
    function dv(n) {
      var pesos = n === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2], s = 0;
      for (var i = 0; i < n; i++) s += +d[i] * pesos[i];
      var r = s % 11; return r < 2 ? 0 : 11 - r;
    }
    return dv(12) === +d[12] && dv(13) === +d[13];
  }

  // ── Telefone com país ───────────────────────────────────────────────────
  var pais = PAISES[0];
  var tel = form.querySelector(".ac-tel");
  var botaoDdi = tel.querySelector(".ac-ddi");
  var lista = tel.querySelector(".ac-lista");
  var busca = lista.querySelector("input");
  var caixaPaises = lista.querySelector(".ac-paises");
  var fone = document.getElementById("ac-fone");
  var foneCompleto = form.querySelector('input[name="telefone"]');
  var cursor = 0, achados = PAISES;

  function bandeira(iso) { return "https://flagcdn.com/w40/" + iso.toLowerCase() + ".png"; }
  function semAcento(s) { return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function mascarar(digitos, m) {
    if (!m) return digitos.replace(/(\d{3})(?=\d)/g, "$1 ");
    var out = "", i = 0;
    for (var k = 0; k < m.length && i < digitos.length; k++) out += m[k] === "0" ? digitos[i++] : m[k];
    return out + (i < digitos.length ? digitos.slice(i) : "");
  }
  function mascaraBr(d) { return mascarar(d, d.length > 10 ? "(00) 00000-0000" : "(00) 0000-0000"); }
  function aplicarPais(p) {
    pais = p;
    botaoDdi.querySelector("img").src = bandeira(p[0]);
    botaoDdi.querySelector(".ac-ddi-num").textContent = "+" + p[2];
    fone.placeholder = p[3] || "Número com DDD";
    formatarFone();
  }
  function formatarFone() {
    var d = so(fone.value).slice(0, pais[5]);
    fone.value = pais[0] === "BR" ? mascaraBr(d) : mascarar(d, pais[3]);
    foneCompleto.value = d ? "+" + pais[2] + d : "";
  }
  function desenharPaises() {
    caixaPaises.replaceChildren();
    achados.forEach(function (p, i) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "ac-pais" + (i === cursor ? " cursor" : "");
      b.setAttribute("role", "option");
      var img = document.createElement("img"); img.alt = ""; img.loading = "lazy"; img.src = bandeira(p[0]);
      var nome = document.createElement("span"); nome.textContent = p[1];
      var ddi = document.createElement("b"); ddi.textContent = "+" + p[2];
      b.append(img, nome, ddi);
      b.addEventListener("mousedown", function (e) { e.preventDefault(); escolherPais(p); });
      caixaPaises.appendChild(b);
    });
  }
  function abrirLista() {
    busca.value = ""; achados = PAISES; cursor = 0; desenharPaises();
    lista.hidden = false; botaoDdi.setAttribute("aria-expanded", "true"); busca.focus();
  }
  function fecharLista(voltar) {
    lista.hidden = true; botaoDdi.setAttribute("aria-expanded", "false");
    if (voltar) fone.focus();
  }
  function escolherPais(p) { aplicarPais(p); fecharLista(true); validarCampo(fone); }
  botaoDdi.addEventListener("click", function () { lista.hidden ? abrirLista() : fecharLista(true); });
  busca.addEventListener("input", function () {
    var q = semAcento(busca.value.trim()), qd = so(q);
    achados = PAISES.filter(function (p) { return semAcento(p[1]).indexOf(q) >= 0 || (qd && p[2].indexOf(qd) === 0); });
    cursor = 0; desenharPaises();
  });
  busca.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (!achados.length) return;
      cursor = (cursor + (e.key === "ArrowDown" ? 1 : -1) + achados.length) % achados.length;
      desenharPaises(); var c = caixaPaises.children[cursor]; if (c) c.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { e.preventDefault(); if (achados[cursor]) escolherPais(achados[cursor]); }
    else if (e.key === "Escape") { e.preventDefault(); fecharLista(true); }
  });
  lista.addEventListener("focusout", function (e) { if (!tel.contains(e.relatedTarget)) fecharLista(false); });
  fone.addEventListener("input", function () { formatarFone(); validarCampo(fone, true); });

  // ── Validação (setCustomValidity: a medição só grava envio válido) ───────
  var cnpj = document.getElementById("ac-cnpj");
  cnpj.addEventListener("input", function () { cnpj.value = mascaraCnpj(cnpj.value); validarCampo(cnpj, true); });

  function erroDe(el) {
    var v = el.value.trim();
    if (el === cnpj) return !v ? "Informe o CNPJ da instituição." : cnpjValido(v) ? "" : "CNPJ inválido. Confira os números.";
    if (el === fone) {
      var n = so(v).length;
      return !n ? "Informe o WhatsApp." : (n < pais[4] || n > pais[5]) ? "Número incompleto. Confira o DDD e os dígitos." : "";
    }
    if (el.type === "email") return !v ? "Informe o e-mail." : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? "" : "E-mail inválido.";
    if (el.required && v.length < (el.minLength > 0 ? el.minLength : 1)) return "Preencha este campo.";
    return "";
  }
  function validarCampo(el, silencioso) {
    var msg = erroDe(el);
    el.setCustomValidity(msg);
    var campo = el.closest(".ac-campo"), alvo = campo && campo.querySelector(".ac-msg");
    if (silencioso && campo && !campo.classList.contains("erro")) return !msg;
    if (campo) campo.classList.toggle("erro", !!msg);
    if (alvo) alvo.textContent = msg;
    return !msg;
  }
  var campos = [document.getElementById("ac-nome"), document.getElementById("ac-inst"), cnpj, fone, document.getElementById("ac-email")];
  campos.forEach(function (el) {
    el.addEventListener("blur", function () { if (el.value.trim()) validarCampo(el); });
    el.addEventListener("input", function () { el.setCustomValidity(erroDe(el)); });
    el.setCustomValidity(erroDe(el));
  });


  var senha = document.getElementById("ac-senha");
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var invalidos = campos.filter(function (el) { return !validarCampo(el); });
    var campoSenha = senha.closest(".ac-campo"), msgSenha = campoSenha.querySelector(".ac-msg");
    if (!senha.value) { campoSenha.classList.add("erro"); msgSenha.textContent = "Informe a senha que a Imigrar Brasil enviou."; invalidos.push(senha); }
    if (invalidos.length) { invalidos[0].focus(); return; }
    var botao = form.querySelector(".ac-botao"); botao.disabled = true;
    var rotulo = botao.firstChild.nodeValue; botao.firstChild.nodeValue = "Abrindo a proposta… ";
    var bitsGuardados;
    chaveDaSenha(senha.value).then(function (bits) { bitsGuardados = bits; return abrirCofre(bits); }).then(function (html) {
      var d = new FormData(form);
      pessoa = {
        nome: String(d.get("nome")).trim(), instituicao: String(d.get("instituicao")).trim(),
        cnpj: String(d.get("cnpj")).trim(), cargo: String(d.get("cargo") || "").trim(),
        telefone: String(d.get("telefone")), telefoneVisivel: "+" + pais[2] + " " + fone.value,
        email: String(d.get("email")).trim(), quando: new Date().toISOString()
      };
      gravar(CHAVE, pessoa); gravar(CHAVE_K, b64de(bitsGuardados));
      // Aviso pela medição: formulário próprio, só com a identificação (a senha nunca vai junto).
      var f = document.getElementById("entrada-form");
      ["nome", "instituicao", "cnpj", "cargo", "telefone", "email"].forEach(function (k) { f.elements[k].value = pessoa[k]; });
      if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      var corpoLead = {
        nome: pessoa.nome, telefone: pessoa.telefone, email: pessoa.email,
        mensagem: "Abriu a proposta do Programa Imigrar Missões.\nInstituição: " + pessoa.instituicao +
          "\nCNPJ: " + pessoa.cnpj + (pessoa.cargo ? "\nCargo: " + pessoa.cargo : ""),
        origem: "Orçamento Missões", pagina: location.pathname, website: String(d.get("website") || "") || undefined
      };
      // A proposta abre na hora; o lead segue para o CRM em paralelo (keepalive: o envio não
      // é cortado quando a página troca de conteúdo). Esperar o CRM atrasava a abertura em segundos.
      try { fetch("/api/lead.php", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpoLead), keepalive: true }).catch(function () {}); } catch (e) {}
      acesso.classList.add("saindo"); setTimeout(function () { mostrar(html); }, 180);
    }, function () {
      botao.disabled = false; botao.firstChild.nodeValue = rotulo;
      campoSenha.classList.add("erro"); msgSenha.textContent = "Senha incorreta. Confira com a Imigrar Brasil.";
      senha.select();
    });
  });
  senha.addEventListener("input", function () { var c = senha.closest(".ac-campo"); c.classList.remove("erro"); c.querySelector(".ac-msg").textContent = ""; });
  document.getElementById("entrada-form").addEventListener("submit", function (e) { e.preventDefault(); });
  // O formulário visível não vai para a medição: ele tem a senha. checkValidity falso faz o
  // sn-track ignorar este envio (o aviso sai pelo formulário de entrada, acima).
  form.setAttribute("data-sn-ignorar", "1");
  senha.setCustomValidity("conferir");

  // Começo: quem já entrou neste aparelho, com a senha atual, vai direto.
  aplicarPais(PAISES[0]);
  if (!window.crypto || !crypto.subtle) {
    document.querySelector(".ac-sub").textContent = "Este navegador não abre a proposta. Use uma versão atual do Chrome, Safari, Edge ou Firefox.";
  }
  var guardada = null; try { guardada = localStorage.getItem(CHAVE_K); } catch (e) {}
  if (guardada && ler()) {
    abrirCofre(b64(guardada)).then(mostrar, function () { try { localStorage.removeItem(CHAVE_K); } catch (e) {} acesso.hidden = false; });
  } else {
    acesso.hidden = false;
    setTimeout(function () { var n = document.getElementById("ac-nome"); if (n) n.focus({ preventScroll: true }); }, 350);
  }
})();
