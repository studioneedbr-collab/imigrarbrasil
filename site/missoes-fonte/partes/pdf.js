/* PDF do orçamento do Programa Imigrar Missões (Studio Need, 01/12/2026).
 * Fica FORA da apresentação cifrada: só desenha. Valores e textos da proposta chegam em `d`,
 * lidos da apresentação já aberta (simulador e versão de celular). Mudar o visual do PDF aqui
 * não exige montar a página com a senha. Interface: window.imigrarPdf(jspdf, d) → resumo. */
(function () {
  "use strict";
  var NOITE = [14, 34, 55], NOITE2 = [10, 24, 40], TINTA = [21, 42, 62], SUAVE = [92, 106, 120], VERDE = [0, 150, 135],
    VERDE_CLARO = [127, 191, 182], PAPEL = [243, 242, 242], LINHA = [222, 219, 214], MENTA = [232, 245, 243], BRANCO = [255, 255, 255];
  var W = 210, H = 297, M = 16;

  function txt(s) { return String(s == null ? "" : s).replace(/[  ]/g, " ").replace(/[—–]/g, "-").replace(/→/g, "-"); }
  function brl(v) { return txt(Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })); }

  window.imigrarPdf = function (jspdf, d) {
    var doc = new jspdf.jsPDF({ unit: "mm", format: "a4" });
    var y = 0;
    function cor(c, f) { doc[f || "setTextColor"](c[0], c[1], c[2]); }
    function fonte(fam, est, tam) { doc.setFont(fam, est); doc.setFontSize(tam); }
    function caixa(x, yy, w, h, c, r) { cor(c, "setFillColor"); doc.roundedRect(x, yy, w, h, r || 3, r || 3, "F"); }
    function cabe(alt) { if (y + alt > H - 24) { doc.addPage(); y = 20; } }
    function rotulo(t, x, yy, c) { fonte("helvetica", "bold", 7.6); cor(c || VERDE); doc.text(txt(t).toUpperCase(), x, yy, { charSpace: 0.45 }); }
    function secao(t) {
      cabe(16); y += 3; rotulo(t, M, y);
      cor(LINHA, "setDrawColor"); doc.setLineWidth(0.3); doc.line(M, y + 2.6, W - M, y + 2.6); y += 9;
    }

    var n = d.n, integ = d.integrada, porPessoa = d.assessoria, TAX = d.taxa, custom = d.personalizada;
    var totalAss = n * porPessoa, totalTax = integ ? n * TAX : 0, total = totalAss + totalTax;
    var porPessoaTotal = porPessoa + (integ ? TAX : 0);
    var economia = n * (d.referencia - porPessoa);

    // ── Topo ──
    cor(NOITE, "setFillColor"); doc.rect(0, 0, W, 60, "F");
    cor(NOITE2, "setFillColor"); doc.rect(0, 53, W, 7, "F");
    cor(VERDE, "setFillColor"); doc.rect(0, 60, W, 1.4, "F");
    if (d.logo) { try { doc.addImage(d.logo, "PNG", M, 11, 38, 10.6); } catch (e) {} }
    else { fonte("helvetica", "bold", 13); cor(BRANCO); doc.text("IMIGRAR BRASIL", M, 21); }
    fonte("helvetica", "bold", 7.2); cor(VERDE_CLARO);
    doc.text("PROPOSTA COMERCIAL", W - M, 15, { align: "right" });
    fonte("helvetica", "normal", 7.6); cor([201, 211, 220]);
    doc.text("Programa Imigrar Missões", W - M, 20, { align: "right" });
    fonte("times", "normal", 27); cor(BRANCO);
    doc.text("Orçamento institucional", M, 37);
    fonte("times", "italic", 13); cor(VERDE_CLARO);
    var para = doc.splitTextToSize(txt("Preparado para " + d.pessoa.instituicao), W - 2 * M);
    doc.text(para[0], M, 45.5);
    fonte("helvetica", "normal", 7.8); cor([170, 184, 197]);
    doc.text(txt("Simulação feita em " + d.data + "  ·  Assessoria Migratória Especializada para Instituições Religiosas"), M, 57.6);
    y = 70;

    // ── Instituição ──
    var linhasInst = [
      ["Instituição", d.pessoa.instituicao], ["CNPJ", d.pessoa.cnpj],
      ["Responsável", d.pessoa.nome + (d.pessoa.cargo ? " · " + d.pessoa.cargo : "")],
      ["E-mail", d.pessoa.email], ["WhatsApp", d.pessoa.telefoneVisivel || d.pessoa.telefone], ["Data", d.data]
    ];
    caixa(M, y, W - 2 * M, 39, PAPEL, 3);
    var colW = (W - 2 * M - 12) / 2;
    linhasInst.forEach(function (l, i) {
      var cx = M + 6 + (i % 2) * (colW + 0), cy = y + 8 + Math.floor(i / 2) * 11.2;
      fonte("helvetica", "normal", 6.8); cor(SUAVE); doc.text(txt(l[0]).toUpperCase(), cx, cy, { charSpace: 0.3 });
      fonte("times", "normal", 11); cor(TINTA);
      doc.text(doc.splitTextToSize(txt(l[1] || "-"), colW - 4)[0], cx, cy + 4.6);
    });
    y += 46;

    // ── Destaques ──
    var gap = 4, cw = (W - 2 * M - 2 * gap) / 3, ch = 31;
    function cartao(x, rot, val, sub, escuro) {
      caixa(x, y, cw, ch, escuro ? NOITE : PAPEL, 3);
      if (escuro) { cor(VERDE, "setFillColor"); doc.rect(x, y + ch - 1.4, cw, 1.4, "F"); }
      rotulo(rot, x + 5, y + 7.5, escuro ? VERDE_CLARO : VERDE);
      fonte("times", "bold", escuro ? 18 : 19); cor(escuro ? BRANCO : TINTA); doc.text(txt(val), x + 5, y + 18);
      fonte("helvetica", "normal", 7); cor(escuro ? [190, 202, 213] : SUAVE);
      doc.text(doc.splitTextToSize(txt(sub), cw - 9), x + 5, y + 24);
    }
    cartao(M, "Processos por mês", String(n), custom ? "Acima de 50: proposta personalizada" : d.faixa + " · desconto de " + d.desconto);
    cartao(M + cw + gap, integ ? "Orçamento por pessoa" : "Assessoria por pessoa", brl(porPessoaTotal),
      integ ? "Assessoria " + brl(porPessoa) + " + taxas " + brl(TAX) : "Taxas governamentais pagas à parte");
    cartao(M + 2 * (cw + gap), "Investimento mensal", brl(total), "Economia institucional de " + brl(economia) + " por mês", true);
    y += ch + 9;
    if (custom) {
      caixa(M, y - 3, W - 2 * M, 14, MENTA, 3);
      fonte("times", "normal", 9.6); cor(TINTA);
      doc.text(doc.splitTextToSize(txt(d.textos.personalizada || "").replace(/: P/, ": p"), W - 2 * M - 10), M + 5, y + 2.4);
      y += 16;
    }

    // ── Composição ──
    secao("Composição do investimento mensal");
    function linhaConta(a, b, c, forte) {
      cabe(9);
      fonte("times", forte ? "bold" : "normal", forte ? 12.5 : 11); cor(forte ? TINTA : SUAVE); doc.text(txt(a), M, y);
      fonte("times", "normal", 10); cor(SUAVE); if (b) doc.text(txt(b), M + 104, y, { align: "right" });
      fonte("times", forte ? "bold" : "normal", forte ? 13 : 11); cor(TINTA); doc.text(txt(c), W - M, y, { align: "right" });
      y += 3; cor(LINHA, "setDrawColor"); doc.setLineWidth(0.2); if (!forte) doc.line(M, y, W - M, y); y += 5;
    }
    linhaConta("Assessoria migratória", n + " × " + brl(porPessoa), brl(totalAss));
    linhaConta("Taxas governamentais", integ ? n + " × " + brl(TAX) : "", integ ? brl(totalTax) : "Pagas separadamente");
    linhaConta("Modalidade", "", integ ? "Assessoria integrada" : "Assessoria individualizada");
    cabe(12);
    caixa(M, y - 4, W - 2 * M, 11, MENTA, 2.5);
    y += 2.6; linhaConta("Investimento mensal estimado", "", brl(total), true); y += 3;

    // ── Condições ──
    if (d.textos.condicoes.length) {
      secao("Condições");
      d.textos.condicoes.forEach(function (c) {
        fonte("times", "normal", 10.5); var ls = doc.splitTextToSize(txt(c), W - 2 * M - 6); cabe(ls.length * 4.6 + 2);
        cor(VERDE, "setFillColor"); doc.circle(M + 1.3, y - 1.3, 1, "F"); cor(TINTA);
        doc.text(ls, M + 5, y); y += ls.length * 4.6 + 1.8;
      });
      y += 4;
    }

    // ── Tabela ──
    cabe(16 + 14 + 7.4 + d.faixas.length * 7);
    secao("Tabela progressiva");
    fonte("times", "normal", 10); cor(SUAVE);
    var intro = doc.splitTextToSize(txt("Investimento individual de referência: " + brl(d.referencia) +
      " por processo, com valores progressivamente reduzidos de acordo com o volume mensal de processos contratados."), W - 2 * M);
    doc.text(intro, M, y); y += intro.length * 4.4 + 3;
    caixa(M, y - 4.4, W - 2 * M, 7, NOITE, 1.5);
    fonte("helvetica", "bold", 7); cor(BRANCO);
    doc.text("PROCESSOS MENSAIS", M + 4, y, { charSpace: 0.3 }); doc.text("DESCONTO", M + 104, y, { align: "right" });
    doc.text("VALOR POR PESSOA", W - M - 4, y, { align: "right" }); y += 7.4;
    d.faixas.forEach(function (t, i) {
      cabe(7);
      if (t.on) { caixa(M, y - 4.6, W - 2 * M, 7, MENTA, 1.5); cor(VERDE, "setFillColor"); doc.rect(M, y - 4.6, 1.2, 7, "F"); }
      else if (i % 2) { cor([249, 248, 247], "setFillColor"); doc.rect(M, y - 4.6, W - 2 * M, 7, "F"); }
      fonte("times", t.on ? "bold" : "normal", 10.5); cor(TINTA);
      doc.text(txt(t.range + (/^Acima/.test(t.range) ? "" : " processos")), M + 4, y);
      if (t.on) { fonte("helvetica", "bold", 6.4); cor(VERDE); doc.text("SUA FAIXA", M + 48, y - 0.3, { charSpace: 0.3 }); fonte("times", "bold", 10.5); cor(TINTA); }
      doc.text(txt(t.disc), M + 104, y, { align: "right" });
      doc.text(txt(t.price), W - M - 4, y, { align: "right" });
      y += 7;
    });
    y += 3;

    // ── Taxas e despesas ──
    secao("Taxas governamentais de referência");
    d.textos.taxas.forEach(function (t, i) {
      cabe(7); var ultimo = i === d.textos.taxas.length - 1;
      fonte("times", ultimo ? "bold" : "normal", 10.5); cor(TINTA); doc.text(txt(t[0]), M, y);
      doc.text(txt(t[1]), W - M, y, { align: "right" }); y += 2.6;
      cor(LINHA, "setDrawColor"); doc.setLineWidth(0.2); doc.line(M, y, W - M, y); y += 4.6;
    });
    y += 1;
    d.textos.notas.forEach(function (p) {
      fonte("times", "normal", 9.2); cor(SUAVE);
      var ls = doc.splitTextToSize(txt(p), W - 2 * M); cabe(ls.length * 4 + 2); doc.text(ls, M, y); y += ls.length * 4 + 2;
    });

    // ── Próximos passos ──
    var passos = [
      ["Análise", "A equipe da instituição analisa este orçamento."],
      ["Aprovação", "A instituição envia a aprovação à Imigrar Brasil: " + d.contato.email + " ou WhatsApp " + d.contato.whatsapp + "."],
      ["Contrato", "A Imigrar Brasil envia o contrato para assinatura e inicia o diagnóstico migratório."]
    ];
    cabe(48); y += 4;
    var alt = 40;
    caixa(M, y, W - 2 * M, alt, NOITE, 3);
    rotulo("Próximos passos", M + 6, y + 8, VERDE_CLARO);
    var pw = (W - 2 * M - 12 - 2 * 5) / 3;
    passos.forEach(function (p, i) {
      var x = M + 6 + i * (pw + 5);
      cor(VERDE, "setFillColor"); doc.circle(x + 3.2, y + 16.5, 3.2, "F");
      fonte("helvetica", "bold", 8); cor(BRANCO); doc.text(String(i + 1), x + 3.2, y + 17.6, { align: "center" });
      fonte("times", "bold", 11.5); doc.text(txt(p[0]), x + 9, y + 17.8);
      fonte("helvetica", "normal", 7.4); cor([201, 211, 220]);
      doc.text(doc.splitTextToSize(txt(p[1]), pw), x, y + 25);
    });
    y += alt + 6;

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
      doc.text("Valores calculados a partir da simulação feita pela instituição na proposta do Programa Imigrar Missões.", M, H - 5.6);
    }
    doc.save(d.arquivo);
    return { n: n, integ: integ, porPessoa: porPessoaTotal, total: total };
  };
})();
