// ESTÁ CONECTADO? — a pergunta que decide se o negócio está captando ou parado.
//
// A lógica morava dentro da rota /api/integrations/dapi/status. Saiu para cá porque
// agora tem dois consumidores: aquela tela e o alarme de operação parada, que roda no
// servidor em toda página do painel.

import { estadoDaSessao, getDapiConfig } from "@/lib/whatsapp/config";
import { formatarTelefone } from "@/lib/whatsapp/telefone";

export interface StatusWhatsapp {
  configurado: boolean;
  conectado: boolean;
  detalhe: string;
  /** O número pareado, já formatado. Só vem quando pedido e conectado. */
  telefone?: string;
}

// QUAL NÚMERO ESTÁ PAREADO. "Conectado" sozinho não diz se é o WhatsApp da Imigrar ou o
// de teste — e trocar de instância sem perceber é o erro que custa caro aqui. A D-API
// devolve o número na mesma consulta da sessão; `comTelefone` só decide se ele aparece.
export async function statusDoWhatsapp(opcoes: { comTelefone?: boolean } = {}): Promise<StatusWhatsapp> {
  const config = await getDapiConfig();
  if (!config.configured) {
    return {
      configurado: false,
      conectado: false,
      detalhe: "A D-API ainda não foi configurada — nenhuma mensagem entra nem sai.",
    };
  }

  try {
    const estado = await estadoDaSessao(config);
    const telefone =
      estado.conectada && opcoes.comTelefone && estado.telefone ? formatarTelefone(estado.telefone) : undefined;
    return {
      configurado: true,
      conectado: estado.conectada,
      detalhe: estado.conectada
        ? telefone
          ? `WhatsApp conectado no número ${telefone}.`
          : "WhatsApp conectado."
        : (estado.erro ?? "WhatsApp desconectado — pareie de novo no painel da D-API."),
      telefone,
    };
  } catch (err) {
    console.error("[whatsapp/status]", err instanceof Error ? err.message : err);
    return {
      configurado: true,
      conectado: false,
      detalhe: "Não foi possível falar com a D-API para conferir a conexão.",
    };
  }
}
