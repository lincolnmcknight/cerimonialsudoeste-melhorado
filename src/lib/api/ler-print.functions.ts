import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ErroLeitura, lerPrintComClaude } from "../ler-print.server";

/**
 * Lê o print de uma programação com IA (Claude, com visão) e devolve os dados
 * para a cerimonialista revisar. Não grava nada: quem salva é a tela de revisão.
 * Só cerimonialista e admin podem usar (cada leitura custa centavos na API).
 */
export const lerPrintProgramacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      imagemBase64: z
        .string()
        .min(100)
        .max(4_000_000, "Imagem grande demais"),
      mediaType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
      hoje: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
  )
  .handler(async ({ data, context }) => {
    const { data: papeis, error } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    const pode = (papeis ?? []).some((p) => p.role === "admin" || p.role === "cerimonialista");
    if (!pode) throw new Error("Só a cerimonialista ou um administrador pode criar programação a partir de print.");

    try {
      return await lerPrintComClaude(data);
    } catch (err) {
      if (err instanceof ErroLeitura) throw new Error(err.message);
      console.error("[ler-print]", err);
      throw new Error("Não foi possível ler o print agora. Tente de novo.");
    }
  });
