import sanitizeHtml from "sanitize-html";

/**
 * O HTML QUE O PAINEL ACEITA NO CONTEÚDO DO SITE.
 *
 * Quem edita é a equipe, mas o HTML vai para um site público: um <script> colado por
 * engano — ou de um texto copiado de outro lugar — rodaria para todo visitante.
 *
 * ANTES ERA REGEX, e regex não lê HTML. Passavam `<svg/onload=alert(1)>` (o `/` no lugar
 * do espaço escapava do padrão de atributo de evento), `href=javascript:alert(1)` sem
 * aspas, e `<iframe src="https://www.youtube.com/..." srcdoc="<script>...">`, que entrava
 * pela porta do vídeo e trazia a página inteira dentro. Agora é um parser de verdade
 * (sanitize-html, sobre htmlparser2) com LISTA DO QUE PODE — tag e atributo fora dela
 * somem, em vez de uma lista do que não pode, que é sempre uma lista incompleta.
 *
 * A lista saiu do conteúdo real do site (os 50 posts, 30 serviços e as páginas fixas
 * migradas do WordPress) e do que o editor do painel produz. Fica em arquivo próprio, e
 * não em lib/site/conteudo.ts, porque aquele arquivo é importado pelos formulários do
 * painel no navegador — e o parser não tem o que fazer lá.
 */

const TAGS = [
  "h2", "h3", "h4", "h5", "h6",
  "p", "br", "hr", "blockquote", "pre", "code",
  "strong", "b", "em", "i", "u", "s", "sub", "sup", "small", "mark", "abbr",
  "ul", "ol", "li", "dl", "dt", "dd",
  "a", "img", "figure", "figcaption",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption",
  "nav", "footer", "section", "div", "span",
  "iframe",
];

/** Vídeo embutido só destes endereços. Qualquer outro iframe some. */
const HOSTS_DE_VIDEO = ["www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com", "player.vimeo.com"];

const OPCOES: sanitizeHtml.IOptions = {
  allowedTags: TAGS,
  allowedAttributes: {
    a: ["href", "target", "rel", "title", "numero", "tipo"],
    img: ["src", "alt", "width", "height", "loading", "decoding", "title"],
    ol: ["start", "type"],
    th: ["colspan", "rowspan", "scope"],
    td: ["colspan", "rowspan"],
    abbr: ["title"],
    iframe: ["src", "width", "height", "title", "allow", "allowfullscreen", "frameborder", "loading"],
  },
  // SÓ ESTES ESQUEMAS em href/src. javascript:, vbscript: e data: ficam de fora — data:
  // inclusive em imagem, porque `data:image/svg+xml` carrega script.
  allowedSchemes: ["https", "http", "mailto", "tel"],
  allowedSchemesByTag: { img: ["https", "http"], iframe: ["https"] },
  allowedSchemesAppliedToAttributes: ["href", "src", "cite"],
  allowProtocolRelative: false,
  allowedIframeHostnames: HOSTS_DE_VIDEO,
  // O conteúdo de <script>, <style> e companhia some junto com a tag — não vira texto
  // solto no meio do artigo.
  nonTextTags: ["script", "style", "textarea", "option", "noscript", "title", "template", "svg", "math", "object", "embed"],
  disallowedTagsMode: "discard",
  // O iframe de outro host perde o `src`, mas a tag ficaria — vazia, ocupando espaço na
  // página. Sem endereço aprovado, ele sai inteiro.
  exclusiveFilter: (frame) => frame.tag === "iframe" && !frame.attribs.src,
  transformTags: {
    // Link que abre outra aba sem `noopener` dá à página aberta o controle desta.
    a: (tagName, attribs) => {
      if (attribs.target === "_blank") {
        const rel = new Set((attribs.rel ?? "").split(/\s+/).filter(Boolean));
        rel.add("noopener");
        return { tagName, attribs: { ...attribs, rel: [...rel].join(" ") } };
      }
      return { tagName, attribs };
    },
  },
};

export function limparHtmlDoSite(html: string): string {
  return sanitizeHtml(html ?? "", OPCOES).trim();
}
