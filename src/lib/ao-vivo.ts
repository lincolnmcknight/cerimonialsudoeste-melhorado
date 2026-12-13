import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Aviso instantâneo ao público quando a cerimonialista marca (ou desmarca) o início de um item.
 * Usa o Broadcast do Supabase Realtime: não grava nada e não exige mudança no banco. Quem está
 * com a programação ou a tela inicial aberta recebe o aviso e recarrega os itens na hora.
 */
const CANAL = "programacao-ao-vivo";
const EVENTO = "item-marcado";

/** Avisa quem está assistindo que os itens dessa programação mudaram. Falha em silêncio. */
export async function avisarPublico(programacaoId: string) {
  const ch = supabase.channel(CANAL);
  try {
    await ch.httpSend(EVENTO, { programacao_id: programacaoId });
  } catch (err) {
    console.warn("[ao-vivo] não foi possível avisar o público", err);
  } finally {
    supabase.removeChannel(ch);
  }
}

/** Chama `aoMudar(programacaoId)` sempre que a cerimonialista marcar um item. */
export function useAoVivo(aoMudar: (programacaoId: string) => void) {
  const ref = useRef(aoMudar);
  ref.current = aoMudar;
  useEffect(() => {
    const ch = supabase
      .channel(CANAL)
      .on("broadcast", { event: EVENTO }, ({ payload }) => {
        const id = (payload as { programacao_id?: string } | undefined)?.programacao_id;
        if (id) ref.current(id);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, []);
}
