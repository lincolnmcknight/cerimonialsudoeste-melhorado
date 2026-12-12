import process from "node:process";
import { ApiError, GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { ITENS_COMUNS } from "./programacao";

// Só roda no servidor (.server.ts): a chave da API nunca vai para o navegador.

/**
 * Modelos do Gemini com cota gratuita, em ordem de preferência. Se o primeiro
 * não estiver disponível (modelo retirado ou cota do dia esgotada), tenta o
 * próximo. Dá para trocar sem mexer no código com a variável GEMINI_MODEL.
 */
const MODELOS_PADRAO = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"];

const textoOuNulo = { type: ["string", "null"] };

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
};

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

function modelos(): string[] {
  const escolhido = process.env.GEMINI_MODEL?.trim();
  return escolhido ? [escolhido, ...MODELOS_PADRAO.filter((m) => m !== escolhido)] : MODELOS_PADRAO;
}

export async function lerPrintComIA(args: {
  imagemBase64: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  hoje: string;
}): Promise<LeituraPrint> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new ErroLeitura("A leitura de prints não está configurada no servidor (falta a variável GEMINI_API_KEY).");
  }
  const ai = new GoogleGenAI({ apiKey });

  let texto: string | undefined;
  let ultimoErro: unknown;
  for (const model of modelos()) {
    try {
      const r = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: args.mediaType, data: args.imagemBase64 } },
              { text: `Data de referência (hoje): ${args.hoje}. Transcreva esta programação.` },
            ],
          },
        ],
        config: {
          systemInstruction: SISTEMA,
          responseMimeType: "application/json",
          responseJsonSchema: SCHEMA,
          temperature: 0,
        },
      });
      texto = r.text;
      ultimoErro = undefined;
      break;
    } catch (err) {
      ultimoErro = err;
      // Modelo inexistente/retirado (404) ou cota do modelo esgotada (429): tenta o próximo.
      if (err instanceof ApiError && (err.status === 404 || err.status === 429 || err.status === 503)) {
        console.error("[ler-print]", model, err.status, err.message);
        continue;
      }
      break;
    }
  }

  if (ultimoErro) {
    const err = ultimoErro;
    if (err instanceof ApiError) {
      console.error("[ler-print]", err.status, err.message);
      if (err.status === 400 && /api key/i.test(err.message)) {
        throw new ErroLeitura("A chave do Gemini configurada no servidor é inválida.");
      }
      if (err.status === 401 || err.status === 403) {
        throw new ErroLeitura("A chave do Gemini configurada no servidor é inválida ou não tem permissão.");
      }
      if (err.status === 429) {
        throw new ErroLeitura("A cota gratuita do Gemini de hoje acabou. Tente de novo mais tarde ou amanhã.");
      }
      if (err.status === 400) {
        throw new ErroLeitura(`A IA recusou o pedido: ${err.message.slice(0, 200)}`);
      }
      throw new ErroLeitura("O serviço de IA está indisponível agora. Tente de novo em instantes.");
    }
    throw err;
  }

  if (!texto) {
    throw new ErroLeitura("A IA não conseguiu ler esta imagem. Tente outro print.");
  }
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
