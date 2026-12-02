/* PDF do orçamento Imigrar Corporativo (B2B) — Studio Need, 01/12/2026.
 * Fica FORA da proposta cifrada: só desenha. Valores e textos chegam em `d`, lidos da proposta aberta.
 * Interface: window.imigrarPdfB2b(jspdf, d). */
(function () {
  "use strict";
  var NOITE = [14, 34, 55], NOITE2 = [10, 24, 40], TINTA = [21, 42, 62], SUAVE = [92, 106, 120], VERDE = [0, 150, 135],
    VERDE_CLARO = [127, 191, 182], AZUL = [35, 90, 155], PAPEL = [243, 242, 242], LINHA = [222, 219, 214], MENTA = [232, 245, 243], BRANCO = [255, 255, 255];
  var W = 210, H = 297, M = 16;
  function txt(s) { return String(s == null ? "" : s).replace(/[  ]/g, " ").replace(/[—–]/g, "-").replace(/→/g, "-").replace(/×/g, "x"); }

  window.imigrarPdfB2b = function (jspdf, d) {
    var doc = new jspdf.jsPDF({ unit: "mm", format: "a4" });
    var y = 0, cfg = d.cfg;
    function cor(c, f) { doc[f || "setTextColor"](c[0], c[1], c[2]); }
    function fonte(fam, est, tam) { doc.setFont(fam, est); doc.setFontSize(tam); }
    function caixa(x, yy, w, h, c, r) { cor(c, "setFillColor"); doc.roundedRect(x, yy, w, h, r || 3, r || 3, "F"); }
    function cabe(alt) { if (y + alt > H - 24) { doc.addPage(); y = 20; } }
    function rotulo(t, x, yy, c) { fonte("helvetica", "bold", 7.6); cor(c || VERDE); doc.text(txt(t).toUpperCase(), x, yy, { charSpace: 0.45 }); }
    function secao(t, alt) {
      cabe(16 + (alt || 0)); y += 3; rotulo(t, M, y);
      cor(LINHA, "setDrawColor"); doc.setLineWidth(0.3); doc.line(M, y + 2.6, W - M, y + 2.6); y += 9;
    }
    function paragrafo(t, tam, c) {
      fonte("times", "normal", tam || 9.4); cor(c || SUAVE);
      var ls = doc.splitTextToSize(txt(t), W - 2 * M); cabe(ls.length * 4.1 + 2); doc.text(ls, M, y); y += ls.length * 4.1 + 2;
    }

    // ── Topo ──
    cor(NOITE, "setFillColor"); doc.rect(0, 0, W, 64, "F");
    cor(NOITE2, "setFillColor"); doc.rect(0, 57, W, 7, "F");
    cor(VERDE, "setFillColor"); doc.rect(0, 64, W, 1.4, "F");
    if (d.logo) { try { doc.addImage(d.logo, "PNG", M, 11, 38, 10.6); } catch (e) {} }
    fonte("helvetica", "bold", 7.2); cor(VERDE_CLARO); doc.text("PROPOSTA COMERCIAL", W - M, 15, { align: "right" });
    fonte("helvetica", "normal", 7.6); cor([201, 211, 220]); doc.text(txt("Imigrar Corporativo · " + (cfg.ref || "")), W - M, 20, { align: "right" });
    fonte("times", "normal", 27); cor(BRANCO); doc.text("Orçamento do lote", M, 37);
    fonte("times", "italic", 13); cor(VERDE_CLARO);
    doc.text(doc.splitTextToSize(txt("Preparado para " + cfg.client), W - 2 * M)[0], M, 45.5);
    fonte("helvetica", "normal", 8); cor([201, 211, 220]);
    doc.text(doc.splitTextToSize(txt(cfg.project), W - 2 * M)[0], M, 51.5);
    fonte("helvetica", "normal", 7.6); cor([170, 184, 197]);
    doc.text(txt("Simulação em " + d.data + "  ·  Proposta emitida em " + cfg.date + "  ·  Validade: " + cfg.validity), M, 61.6);
    y = 73;

    // ── Empresa ──
    var linhasEmp = [["Empresa", d.pessoa.instituicao], ["CNPJ", d.pessoa.cnpj], ["Responsável", d.pessoa.nome + (d.pessoa.cargo ? " · " + d.pessoa.cargo : "")],
      ["E-mail", d.pessoa.email], ["WhatsApp", d.pessoa.telefoneVisivel || d.pessoa.telefone], ["Local de execução", cfg.site]];
    caixa(M, y, W - 2 * M, 39, PAPEL, 3);
    var colW = (W - 2 * M - 12) / 2;
    linhasEmp.forEach(function (l, i) {
      var cx = M + 6 + (i % 2) * colW, cy = y + 8 + Math.floor(i / 2) * 11.2;
      fonte("helvetica", "normal", 6.8); cor(SUAVE); doc.text(txt(l[0]).toUpperCase(), cx, cy, { charSpace: 0.3 });
      fonte("times", "normal", 11); cor(TINTA); doc.text(doc.splitTextToSize(txt(l[1] || "-"), colW - 4)[0], cx, cy + 4.6);
    });
    y += 46;

    // ── Destaques ──
    var gap = 4, cw = (W - 2 * M - 2 * gap) / 3, ch = 31;
    function cartao(x, rot, val, sub, escuro) {
      caixa(x, y, cw, ch, escuro ? NOITE : PAPEL, 3);
      if (escuro) { cor(VERDE, "setFillColor"); doc.rect(x, y + ch - 1.4, cw, 1.4, "F"); }
      rotulo(rot, x + 5, y + 7.5, escuro ? VERDE_CLARO : VERDE);
      var tam = escuro ? 17 : 19; fonte("times", "bold", tam); while (tam > 11 && doc.getTextWidth(txt(val)) > cw - 9) { tam -= 1; doc.setFontSize(tam); }
      cor(escuro ? BRANCO : TINTA); doc.text(txt(val), x + 5, y + 18);
      fonte("helvetica", "normal", 7); cor(escuro ? [190, 202, 213] : SUAVE); doc.text(doc.splitTextToSize(txt(sub), cw - 9), x + 5, y + 24);
    }
    cartao(M, "Profissionais", String(d.n), d.faixa);
    cartao(M + cw + gap, "Serviços", d.servicos, "Taxas: " + d.taxas.toLowerCase() + " · Contrato técnico: " + d.contrato.toLowerCase());
    cartao(M + 2 * (cw + gap), "Investimento do lote", d.total, "Economia de " + d.economia + " em relação à tabela individual", true);
    y += ch + 9;

    // ── Composição ──
    secao("Composição do investimento estimado");
    d.linhas.forEach(function (l) {
      cabe(8);
      fonte("times", "normal", 11); cor(SUAVE); doc.text(txt(l[0]), M, y);
      cor(TINTA); doc.text(txt(l[1]), W - M, y, { align: "right" });
      y += 3; cor(LINHA, "setDrawColor"); doc.setLineWidth(0.2); doc.line(M, y, W - M, y); y += 5;
    });
    cabe(12); caixa(M, y - 4, W - 2 * M, 11, MENTA, 2.5); y += 2.6;
    fonte("times", "bold", 12.5); cor(TINTA); doc.text("Investimento estimado do lote", M + 3, y);
    fonte("times", "bold", 13); doc.text(txt(d.total), W - M - 3, y, { align: "right" }); y += 12;

    // ── Tabela por volume ──
    var cols = [M + 4, M + 70, M + 94, M + 116, M + 148, W - M - 4];
    secao("Condições por volume · pacote integral por profissional", 10 + d.faixas.length * 7);
    caixa(M, y - 4.4, W - 2 * M, 7, NOITE, 1.5);
    fonte("helvetica", "bold", 6.8); cor(BRANCO);
    doc.text("PROFISSIONAIS", cols[0], y); doc.text("RESIDÊNCIA", cols[1], y, { align: "right" }); doc.text("REGISTRO", cols[2], y, { align: "right" });
    doc.text("DESC.", cols[3], y, { align: "right" }); doc.text("SEM TAXAS", cols[4], y, { align: "right" }); doc.text("COM TAXAS", cols[5], y, { align: "right" });
    y += 7.4;
    d.faixas.forEach(function (t, i) {
      if (t.on) { caixa(M, y - 4.6, W - 2 * M, 7, MENTA, 1.5); cor(VERDE, "setFillColor"); doc.rect(M, y - 4.6, 1.2, 7, "F"); }
      else if (i % 2) { cor([249, 248, 247], "setFillColor"); doc.rect(M, y - 4.6, W - 2 * M, 7, "F"); }
      fonte("times", t.on ? "bold" : "normal", 10.3); cor(TINTA);
      doc.text(txt(t.range), cols[0], y);
      if (t.on) { fonte("helvetica", "bold", 6.2); cor(VERDE); doc.text("SEU LOTE", cols[0] + 24, y - 0.3); fonte("times", "bold", 10.3); cor(TINTA); }
      doc.text(txt(t.res), cols[1], y, { align: "right" }); doc.text(txt(t.reg), cols[2], y, { align: "right" });
      doc.text(txt(t.disc), cols[3], y, { align: "right" }); doc.text(txt(t.net), cols[4], y, { align: "right" }); doc.text(txt(t.gross), cols[5], y, { align: "right" });
      y += 7;
    });
    y += 2;
    paragrafo("Taxas quando aplicáveis. Aplicação por lote efetivamente contratado ou compromisso formal de volume mínimo.", 8.6);

    // ── Valores individuais ──
    secao("Valores individuais por modalidade (1 a 4 profissionais)", 10 + d.unitarios.length * 9);
    d.unitarios.forEach(function (u, i) {
      cabe(10);
      fonte("times", i === d.unitarios.length - 1 ? "bold" : "normal", 10.5); cor(TINTA); doc.text(txt(u.name), M, y);
      doc.text(txt(u.net), W - M - 34, y, { align: "right" }); doc.text(txt(u.gross), W - M, y, { align: "right" });
      fonte("helvetica", "normal", 7); cor(SUAVE); doc.text(txt(u.sub), M, y + 3.6);
      y += 5.4; cor(LINHA, "setDrawColor"); doc.setLineWidth(0.2); doc.line(M, y, W - M, y); y += 4.4;
    });
    fonte("helvetica", "normal", 6.8); cor(SUAVE); doc.text("Colunas: sem taxas  ·  com taxas", W - M, y, { align: "right" }); y += 4;

    // ── Prazos ──
    secao("Prazos estimados · cenário " + d.cenario.toLowerCase(), 10 + d.etapas.length * 6.6);
    d.etapas.forEach(function (e) {
      cabe(7);
      fonte("helvetica", "bold", 6.8); cor(AZUL); doc.text(txt(e[0]).toUpperCase(), M, y);
      fonte("times", "normal", 10.3); cor(TINTA); doc.text(txt(e[1]), M + 24, y);
      doc.text(txt(e[2]), W - M, y, { align: "right" }); y += 6.6;
    });
    paragrafo(d.textos.prazos, 8.6);

    // ── Taxas, tributos, condições ──
    secao("Taxas governamentais e tributos", 26);
    d.textos.taxas.forEach(function (t, i) {
      cabe(7); var ult = i === d.textos.taxas.length - 1;
      fonte("times", ult ? "bold" : "normal", 10.3); cor(TINTA); doc.text(txt(t[0]), M, y);
      if (t[1]) { fonte("helvetica", "normal", 7); cor(SUAVE); doc.text("Código " + t[1], M + 128, y, { align: "right" }); }
      fonte("times", ult ? "bold" : "normal", 10.3); cor(TINTA); doc.text(txt(t[2]), W - M, y, { align: "right" });
      y += 2.6; cor(LINHA, "setDrawColor"); doc.line(M, y, W - M, y); y += 4.4;
    });
    paragrafo(d.textos.notaTaxas, 8.8); paragrafo(d.textos.tributos, 8.8);

    secao("Condições comerciais", 30);
    d.textos.condicoes.forEach(function (c) {
      fonte("times", "normal", 9.8); var ls = doc.splitTextToSize(txt(c[1]), W - 2 * M - 34); cabe(ls.length * 4.3 + 3);
      fonte("helvetica", "bold", 7.4); cor(VERDE); doc.text(txt(c[0]).toUpperCase(), M, y);
      fonte("times", "normal", 9.8); cor(TINTA); doc.text(ls, M + 34, y); y += ls.length * 4.3 + 2.6;
    });
    if (d.cancelamento && d.cancelamento.etapa) {
      paragrafo("Cancelamento (exemplo do lote simulado): " + d.cancelamento.etapa.toLowerCase() + ", " + d.cancelamento.pct + " sobre os " + d.cancelamento.base + " = " + d.cancelamento.valor + ".", 8.8);
    }

    // ── Próximos passos ──
    var passos = [["Análise", "A empresa analisa este orçamento e define o lote."],
      ["Aprovação", "Envie a aprovação à Imigrar Brasil: " + d.contato.email + " ou WhatsApp " + d.contato.whatsapp + "."],
      ["Contrato", "A Imigrar Brasil envia o contrato e inicia a preparação documental."]];
    cabe(48); y += 4;
    caixa(M, y, W - 2 * M, 40, NOITE, 3); rotulo("Próximos passos", M + 6, y + 8, VERDE_CLARO);
    var pw = (W - 2 * M - 12 - 10) / 3;
    passos.forEach(function (p, i) {
      var x = M + 6 + i * (pw + 5);
      cor(VERDE, "setFillColor"); doc.circle(x + 3.2, y + 16.5, 3.2, "F");
      fonte("helvetica", "bold", 8); cor(BRANCO); doc.text(String(i + 1), x + 3.2, y + 17.6, { align: "center" });
      fonte("times", "bold", 11.5); doc.text(txt(p[0]), x + 9, y + 17.8);
      fonte("helvetica", "normal", 7.4); cor([201, 211, 220]); doc.text(doc.splitTextToSize(txt(p[1]), pw), x, y + 25);
    });

    // ── Rodapé ──
    var paginas = doc.getNumberOfPages();
    for (var i = 1; i <= paginas; i++) {
      doc.setPage(i);
      cor(LINHA, "setDrawColor"); doc.setLineWidth(0.3); doc.line(M, H - 14, W - M, H - 14);
      fonte("helvetica", "bold", 7); cor(TINTA); doc.text("IMIGRAR BRASIL", M, H - 9.4);
      fonte("helvetica", "normal", 7); cor(SUAVE);
      doc.text(txt(d.contato.site + "  ·  " + d.contato.email + "  ·  " + d.contato.whatsapp), M + 25, H - 9.4);
      doc.text(i + " / " + paginas, W - M, H - 9.4, { align: "right" });
      fonte("helvetica", "normal", 6.4); cor([150, 160, 170]);
      doc.text(txt("Proposta " + (cfg.ref || "") + " · " + cfg.client + " · valores calculados a partir da simulação feita pela empresa."), M, H - 5.6);
    }
    doc.save(d.arquivo);
  };
})();
