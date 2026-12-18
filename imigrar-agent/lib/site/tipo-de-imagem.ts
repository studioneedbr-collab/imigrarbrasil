/**
 * O TIPO DA IMAGEM PELOS BYTES, e não pelo que o navegador declarou.
 *
 * `File.type` é o que o cliente diz que mandou — qualquer um que chame a rota sem o
 * navegador escreve "image/png" num HTML, num SVG com script ou num executável. O bucket
 * `site` é público, e o arquivo ficaria servido pelo domínio do Supabase com o tipo que
 * nós mesmos gravamos. Os primeiros bytes de JPEG, PNG e WebP são fixos; se não batem,
 * não é imagem que o site aceite.
 */
export type TipoDeImagem = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" };

export function tipoPelosBytes(b: Uint8Array): TipoDeImagem | null {
  const comeca = (assinatura: number[], desde = 0) =>
    b.length >= desde + assinatura.length && assinatura.every((v, i) => b[desde + i] === v);

  if (comeca([0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  if (comeca([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png" };
  // "RIFF" + 4 bytes de tamanho + "WEBP"
  if (comeca([0x52, 0x49, 0x46, 0x46]) && comeca([0x57, 0x45, 0x42, 0x50], 8)) return { mime: "image/webp", ext: "webp" };
  return null;
}
