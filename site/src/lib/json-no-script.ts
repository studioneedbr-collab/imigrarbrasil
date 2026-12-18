/**
 * JSON PARA DENTRO DE <script> (JSON-LD e o índice do blog).
 *
 * `JSON.stringify` não sabe que o resultado vai morar dentro de uma tag <script>. Um
 * título de post com `</script><script>alert(1)</script>` fechava a tag do JSON-LD no
 * meio e abria outra, com código — e título, descrição e palavras-chave vêm do painel.
 * Trocar todo `<` por `<` mantém o JSON idêntico para quem o lê (o Google, o
 * JSON.parse do blog) e tira do HTML qualquer `</script>` ou `<!--`. U+2028 e U+2029 vão
 * junto: são quebra de linha para JavaScript antigo, e não para JSON.
 */
export function jsonNoScript(valor: unknown): string {
  return JSON.stringify(valor)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
