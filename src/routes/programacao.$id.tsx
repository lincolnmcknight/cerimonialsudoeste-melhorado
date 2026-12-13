import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { MonitorUp, Pencil, Printer, Share2, User2, Film } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  addMinutes,
  dataLonga,
  duracaoTexto,
  fmtTime,
  itemAcontecendo,
  relogioBrasilia,
  tipoLabel,
} from "@/lib/programacao";
import { useNow } from "@/hooks/use-now";
import { useAoVivo } from "@/lib/ao-vivo";
import { cn } from "@/lib/utils";
import { enviarParaLouvorJA, INSTALADOR_LOUVORJA } from "@/lib/louvorja-export";
import { useAuth } from "@/hooks/use-auth";
import { BotaoCabecalho, Cabecalho, linkCabecalho } from "@/components/marca";

export const Route = createFileRoute("/programacao/$id")({
  component: Page,
  errorComponent: ({ error }) => (
    <div className="p-8 text-center text-muted-foreground">Não foi possível carregar: {error instanceof Error ? error.message : String(error)}</div>
  ),
});

function Page() {
  const { id } = Route.useParams();
  const { canExport, isStaff, loading: authLoading } = useAuth();

  const { data: prog, isLoading } = useQuery({
    queryKey: ["prog-publica", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("programacoes")
        .select("id,titulo,data,tipo,horario_inicio,pregador,tema,status,updated_at")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: itens } = useQuery({
    queryKey: ["itens", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("programacao_itens")
        .select("*")
        .eq("programacao_id", id)
        .order("ordem");
      if (error) throw error;
      return data ?? [];
    },
    // Reserva: se o aviso instantâneo falhar, no dia do culto recarrega a cada 60 s.
    refetchInterval: () => (prog && prog.data === relogioBrasilia().data ? 60_000 : false),
  });
  // Aviso instantâneo: a cerimonialista marcou um item, recarrega na hora.
  const queryClient = useQueryClient();
  useAoVivo((programacaoId) => {
    if (programacaoId === id) queryClient.invalidateQueries({ queryKey: ["itens", id] });
  });
  // Relógio curto para o destaque sumir assim que o tempo do item acaba.
  const now = useNow(2_000);

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-background">
        <Cabecalho voltar={{ to: "/" }}>
          <div className="h-24" />
        </Cabecalho>
        <div className="max-w-2xl mx-auto px-5 mt-6 space-y-3" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!prog) {
    return (
      <div className="min-h-dvh bg-background">
        <Cabecalho voltar={{ to: "/" }}>
          <h1 className="font-display text-4xl">Programação não encontrada</h1>
          <p className="text-white/70 mt-2">Ela pode ter sido removida ou ainda não foi publicada.</p>
        </Cabecalho>
      </div>
    );
  }

  const visiveis = (itens ?? []).filter((i) => i.visivel_publico);
  const ultimo = visiveis[visiveis.length - 1];
  const fim = ultimo?.horario_estimado ? addMinutes(ultimo.horario_estimado, ultimo.duracao_minutos) : null;
  // Item marcado pela cerimonialista com "Começou agora" (só se ele for visível ao público).
  const marcado = itemAcontecendo(itens ?? [], prog.data, now);
  const atual = marcado?.visivel_publico ? marcado : null;

  async function compartilhar() {
    if (!prog) return;
    const url = window.location.href;
    const texto = `${prog.titulo} — ${dataLonga(prog.data)}, às ${fmtTime(prog.horario_inicio)}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: prog.titulo, text: texto, url });
        return;
      } catch {
        /* usuário cancelou */
        return;
      }
    }
    await navigator.clipboard.writeText(`${texto}\n${url}`);
    toast.success("Link copiado");
  }

  function enviarLouvorJA() {
    if (!prog) return;
    try {
      enviarParaLouvorJA(prog.id);
      toast.info("Abrindo o Preparar culto no PC…", {
        description: "Se nada abrir, instale o Preparar culto neste PC (link logo abaixo do botão).",
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível abrir o LouvorJA.");
    }
  }

  return (
    <div className="min-h-dvh bg-background pb-24">
      <Cabecalho
        voltar={{ to: "/" }}
        acoes={
          <>
            {!authLoading && isStaff && (
              <Link to="/admin/$id" params={{ id: prog.id }} className={linkCabecalho}>
                <Pencil className="w-4 h-4" /> <span className="hidden sm:inline">Editar</span>
              </Link>
            )}
            <BotaoCabecalho onClick={() => window.print()} aria-label="Imprimir" className="hidden sm:inline-flex">
              <Printer className="w-4 h-4" />
            </BotaoCabecalho>
            <BotaoCabecalho onClick={compartilhar}>
              <Share2 className="w-4 h-4" /> Compartilhar
            </BotaoCabecalho>
          </>
        }
      >
        <p className="text-sm text-white/65 flex flex-wrap gap-x-3">
          <span>{dataLonga(prog.data)}</span>
          <span className="text-white/45">{tipoLabel(prog.tipo)}</span>
        </p>
        <h1 className="font-display text-[2.6rem] sm:text-5xl leading-[1.05] mt-1.5">{prog.titulo}</h1>
        {prog.tema && <p className="font-display italic text-xl text-white/85 mt-3">“{prog.tema}”</p>}
        <dl className="mt-6 grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <dt className="text-white/55">Início</dt>
            <dd className="font-display text-2xl tabular">{fmtTime(prog.horario_inicio)}</dd>
          </div>
          {fim && (
            <div>
              <dt className="text-white/55">Término previsto</dt>
              <dd className="font-display text-2xl tabular">{fim}</dd>
            </div>
          )}
          {prog.pregador && (
            <div className="col-span-2 sm:col-span-1">
              <dt className="text-white/55">Pregação</dt>
              <dd className="text-base mt-1">{prog.pregador}</dd>
            </div>
          )}
        </dl>
      </Cabecalho>

      <main className="max-w-2xl mx-auto px-5 mt-8">
        {!authLoading && canExport && prog.status === "publicado" && (
          <div className="no-print mb-6">
            <button
              type="button"
              onClick={enviarLouvorJA}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium hover:bg-muted transition"
            >
              <MonitorUp className="w-4 h-4" />
              Enviar para o LouvorJA
            </button>
            <p className="mt-2 text-xs text-muted-foreground text-center">
              Monta a liturgia de {dataLonga(prog.data)} no LouvorJA do PC da projeção.{" "}
              <a href={INSTALADOR_LOUVORJA} download className="underline underline-offset-2 hover:text-foreground">
                Instalar no PC da projeção
              </a>
            </p>
          </div>
        )}

        {visiveis.length === 0 ? (
          <div className="bg-card border border-border rounded-2xl p-8 text-center text-muted-foreground">
            A ordem do culto será publicada em breve.
          </div>
        ) : (
          <>
            <h2 className="font-display text-2xl mb-4">Ordem do culto</h2>
            {atual && (
              <a
                href={`#item-${atual.id}`}
                className="no-print mb-5 flex items-center gap-3 rounded-xl bg-noite text-white px-4 py-3"
              >
                <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden>
                  <span className="absolute inline-flex h-full w-full rounded-full bg-[#ff6b8b] opacity-75 animate-ping" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#ff6b8b]" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs uppercase tracking-wide text-white/60">Acontecendo agora</span>
                  <span className="block font-medium truncate">{atual.atividade}</span>
                </span>
                <span className="ml-auto text-sm text-white/60 tabular shrink-0">desde {fmtTime(atual.horario_real)}</span>
              </a>
            )}
            <ol className="relative">
              <div className="absolute left-[4.5625rem] top-3 bottom-3 w-0.5 trilho rounded" aria-hidden />
              {visiveis.map((it) => {
                const agora = atual?.id === it.id;
                return (
                  <li
                    key={it.id}
                    id={`item-${it.id}`}
                    className="relative grid grid-cols-[3.75rem_1.75rem_1fr] items-start scroll-mt-24"
                  >
                    <div className="pt-3.5 text-right font-display text-xl leading-none tabular text-noite">
                      {fmtTime(it.horario_estimado)}
                    </div>
                    <div className="flex justify-center pt-4">
                      <span
                        className={cn(
                          "w-3 h-3 rounded-full marco relative z-[1]",
                          agora && "ring-4 ring-[#ff6b8b]/30 bg-[#ff6b8b]",
                        )}
                      />
                    </div>
                    <div
                      className={cn(
                        "mb-2.5 rounded-xl px-4 py-3 bg-card border border-border",
                        agora && "border-[#ff6b8b]/60 ring-2 ring-[#ff6b8b]/25 shadow-sm",
                      )}
                    >
                      {agora && (
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#c2365b] mb-1">
                          Acontecendo agora
                        </div>
                      )}
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="font-medium leading-snug">{it.atividade}</div>
                        <div className="text-xs text-muted-foreground shrink-0 tabular">
                          {duracaoTexto(it.duracao_minutos)}
                        </div>
                      </div>
                      {(it.responsavel || it.midia) && (
                        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-sm text-muted-foreground">
                          {it.responsavel && (
                            <span className="inline-flex items-center gap-1.5">
                              <User2 className="w-3.5 h-3.5" /> {it.responsavel}
                            </span>
                          )}
                          {it.midia && (
                            <span className="inline-flex items-center gap-1.5">
                              <Film className="w-3.5 h-3.5" /> {it.midia}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}

        <p className="text-xs text-muted-foreground mt-6 text-center">
          Atualizada {formatDistanceToNow(parseISO(prog.updated_at), { locale: ptBR, addSuffix: true })}. Os
          horários são estimados.
        </p>
      </main>
    </div>
  );
}
