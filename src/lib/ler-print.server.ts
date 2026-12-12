import process from "node:process";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { ITENS_COMUNS } from "./programacao";

// Só roda no servidor (.server.ts): a chave da API nunca vai para o navegador.

export const MODELO_PRINT = "claude-opus-5-5";

const textoOuNulo = { anyOf: [{ type: "string" }, { type: "null" }] };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["eh_programacao", "titulo", "data", "horario_inicio", "pregador", "tema", "itens"],
  properties: {
    eh_programacao: { type: "boolean" },
    titulo: textoOuNulo,
    data: textoOuNulo,
    horario_inicio: textoOuNulo,
    pregador: textoOuNulo,
    tema: textoOuNulo,
    itens: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["atividade", "responsavel", "midia", "duracao_minutos", "duracao_estimada"],
        properties: {
          atividade: { type: "string" },
          responsavel: textoOuNulo,
          midia: textoOuNulo,
          duracao_minutos: { type: "integer" },
          duracao_estimada: { type: "boolean" },
        },
      },
    },
  },
} as const;

const hhmm = z
  .string()
  .regex(/^\d{1,2}:\d{2}$/)
  .transform((s) => s.padStart(5, "0"));

export const LeituraSchema = z.object({
  eh_programacao: z.boolean(),
  titulo: z.string().nullable(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().catch(null),
  horario_inicio: hhmm.nullable().catch(null),
  pregador: z.string().nullable(),
  tema: z.string().nullable(),
  itens: z.array(
    z.object({
      atividade: z.string(),
      responsavel: z.string().nullable(),
      midia: z.string().nullable(),
      duracao_minutos: z.number().int(),
      duracao_estimada: z.boolean(),
    }),
  ),
});

export type LeituraPrint = z.infer<typeof LeituraSchema>;

const SISTEMA = `Você lê imagens (prints, fotos, PDFs fotografados) da programação de um culto da Igreja Adventista do Sétimo Dia e transcreve a ordem do culto para um sistema de cerimonial.

Para cada item da programação, na ordem em que aparece:
- atividade: o nome do momento, como está escrito (ex.: "Hino de abertura", "Oração", "Louvor especial", "Sermão"). Corrija só erros óbvios de digitação; não invente itens.
- responsavel: quem conduz (pessoa, grupo, ministério ou departamento). null se não aparecer.
- midia: o que a equipe de projeção ou som precisa: hino com número e nome (ex.: "Hino 32 - Brilha, Jesus"), música, vídeo, slide, playback. null se não aparecer.
- duracao_minutos: a duração em minutos inteiros (mínimo 1).
  - Se o print traz a duração, use-a e marque duracao_estimada = false.
  - Se o print traz só os horários de início, calcule a duração pela diferença até o horário do item seguinte e marque duracao_estimada = false. O último item, sem horário seguinte, segue a regra abaixo.
  - Se o print não traz tempo, decida uma duração razoável para um culto adventista e marque duracao_estimada = true. Referências comuns: ${ITENS_COMUNS.map((i) => `${i.atividade} ${i.duracao} min`).join("; ")}. Um sermão costuma ter de 30 a 45 min; Escola Sabatina, cerca de 45 a 60 min no total.

Dados gerais (use null quando não estiverem no print; não invente):
- titulo: o nome do culto ou evento (ex.: "Culto de Sábado", "Culto JA").
- data: no formato AAAA-MM-DD. Se o print tiver dia e mês mas não o ano, use o ano da data de referência informada pelo usuário.
- horario_inicio: o horário de início do culto, no formato HH:MM (24 h). Se não estiver escrito, mas o primeiro item tiver horário, use o do primeiro item.
- pregador e tema: se aparecerem.

eh_programacao: false se a imagem claramente não é uma programação de culto ou evento (nesse caso, itens vazio).

Escreva tudo em português do Brasil, sem emojis.`;

export class ErroLeitura extends Error {}

export async function lerPrintComClaude(args: {
  imagemBase64: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  hoje: string;
}): Promise<LeituraPrint> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new ErroLeitura(
      "A leitura de prints não está configurada no servidor (falta a variável ANTHROPIC_API_KEY).",
    );
  }
  const client = new Anthropic({ apiKey });

  let msg: Anthropic.Beta.BetaMessage;
  try {
    msg = await client.beta.messages
      .stream({
        model: MODELO_PRINT,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: {
          effort: "medium",
          format: { type: "json_schema", schema: SCHEMA as unknown as Record<string, unknown> },
        },
        system: SISTEMA,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: args.mediaType, data: args.imagemBase64 } },
              { type: "text", text: `Data de referência (hoje): ${args.hoje}. Transcreva esta programação.` },
            ],
          },
        ],
      })
      .finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      throw new ErroLeitura("A chave da API da Anthropic configurada no servidor é inválida.");
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new ErroLeitura("Muitas leituras ao mesmo tempo. Espere um minuto e tente de novo.");
    }
    if (err instanceof Anthropic.PermissionDeniedError) {
      console.error("[ler-print]", err.status, err.message);
      throw new ErroLeitura("A chave da Anthropic não tem permissão para usar este modelo. Confira a conta no Console.");
    }
    if (err instanceof Anthropic.BadRequestError) {
      console.error("[ler-print]", err.status, err.message);
      if (/credit balance|billing|purchase credits/i.test(err.message)) {
        throw new ErroLeitura(
          "A conta da Anthropic está sem crédito. Adicione saldo em platform.claude.com (Billing) e tente de novo.",
        );
      }
      if (/image/i.test(err.message)) {
        throw new ErroLeitura("A IA não aceitou esta imagem. Tente outro print.");
      }
      throw new ErroLeitura(`A IA recusou o pedido: ${err.message.slice(0, 200)}`);
    }
    if (err instanceof Anthropic.APIError) {
      console.error("[ler-print]", err.status, err.message);
      throw new ErroLeitura("O serviço de IA está indisponível agora. Tente de novo em instantes.");
    }
    throw err;
  }

  if (msg.stop_reason === "refusal") {
    throw new ErroLeitura("A IA não conseguiu ler esta imagem. Tente outro print.");
  }
  if (msg.stop_reason === "max_tokens") {
    throw new ErroLeitura("A programação é longa demais para ler de uma vez. Tente cortar o print em partes.");
  }
  const texto = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let json: unknown;
  try {
    json = JSON.parse(texto);
  } catch {
    throw new ErroLeitura("A resposta da IA veio incompleta. Tente de novo.");
  }
  const parsed = LeituraSchema.safeParse(json);
  if (!parsed.success) {
    console.error("[ler-print] resposta fora do formato", parsed.error.message);
    throw new ErroLeitura("A resposta da IA veio num formato inesperado. Tente de novo.");
  }
  const leitura = parsed.data;
  leitura.itens = leitura.itens
    .map((i) => ({
      ...i,
      atividade: i.atividade.trim(),
      responsavel: i.responsavel?.trim() || null,
      midia: i.midia?.trim() || null,
      duracao_minutos: Math.min(240, Math.max(1, Math.round(i.duracao_minutos))),
    }))
    .filter((i) => i.atividade);
  return leitura;
}
