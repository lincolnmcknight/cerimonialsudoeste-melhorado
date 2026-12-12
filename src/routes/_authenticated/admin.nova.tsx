import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ImageUp, Loader2, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { TIPOS_CULTO, dataLonga, recalcularHorarios, tipoInfo, todayISO, type TipoCulto } from "@/lib/programacao";
import { lerPrintProgramacao } from "@/lib/api/ler-print.functions";
import { useAuth } from "@/hooks/use-auth";
import { Cabecalho, Campo, botaoPrimario, botaoSecundario, inputCls } from "@/components/marca";
import { ClearableInput } from "@/components/ClearableInput";
import { RevisaoItens, novaChave, type ItemRascunho } from "@/components/RevisaoItens";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/nova")({
  head: () => ({ meta: [{ title: "Nova programação — Cerimonial Sudoeste" }] }),
  component: Nova,
});

type Etapa = "form" | "lendo" | "revisao";

/**
 * Reduz a imagem no navegador antes de enviar: prints de celular passam de
 * 4 MB e o servidor não precisa de mais que ~2000 px para ler o texto.
 */
async function prepararImagem(file: File): Promise<{ base64: string; mediaType: "image/jpeg"; url: string }> {
  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("Não consegui abrir esta imagem. Envie um print em JPG ou PNG."));
    i.src = url;
  });
  const MAX = 2000;
  const escala = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * escala);
  canvas.height = Math.round(img.naturalHeight * escala);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Seu navegador não conseguiu preparar a imagem.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  return { base64: dataUrl.slice(dataUrl.indexOf(",") + 1), mediaType: "image/jpeg", url };
}

/** Escolhe o tipo de culto pelo título lido no print (ou mantém o atual). */
function tipoPeloTitulo(titulo: string | null, atual: TipoCulto): TipoCulto {
  const t = (titulo ?? "").toLowerCase();
  if (/\bja\b|jovens/.test(t)) return "culto_ja";
  if (/semana de ora/.test(t)) return "semana_oracao";
  if (/quarta/.test(t)) return "quarta_feira";
  if (/domingo/.test(t)) return "domingo";
  if (/s[áa]bado|divino/.test(t)) return "sabado_manha";
  return atual;
}

function Nova() {
  const navigate = useNavigate();
  const { canCreate } = useAuth();
  const [tituloEditado, setTituloEditado] = useState(false);
  const [form, setForm] = useState({
    titulo: "Culto de Sábado",
    data: todayISO(),
    tipo: "sabado_manha" as TipoCulto,
    pregador: "",
    tema: "",
    horario_inicio: "09:00",
  });
  const [loading, setLoading] = useState(false);
  const [etapa, setEtapa] = useState<Etapa>("form");
  const [itens, setItens] = useState<ItemRascunho[]>([]);
  const [printUrl, setPrintUrl] = useState<string | null>(null);
  const [verPrint, setVerPrint] = useState(false);
  const arquivoRef = useRef<HTMLInputElement>(null);

  function escolherTipo(tipo: TipoCulto) {
    const info = tipoInfo(tipo);
    setForm((f) => ({
      ...f,
      tipo,
      horario_inicio: etapa === "revisao" ? f.horario_inicio : (info?.inicio ?? f.horario_inicio),
      titulo: tituloEditado ? f.titulo : (info?.titulo ?? f.titulo),
    }));
  }

  async function lerPrint(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("Envie uma imagem (print ou foto da programação).");
      return;
    }
    setEtapa("lendo");
    try {
      const { base64, mediaType, url } = await prepararImagem(file);
      if (printUrl) URL.revokeObjectURL(printUrl);
      setPrintUrl(url);
      const r = await lerPrintProgramacao({ data: { imagemBase64: base64, mediaType, hoje: todayISO() } });
      if (!r.eh_programacao || r.itens.length === 0) {
        toast.error("Não encontrei uma programação nesta imagem.", {
          description: "Confira se o print mostra a ordem do culto e tente de novo.",
        });
        setEtapa("form");
        return;
      }
      const tipo = tipoPeloTitulo(r.titulo, form.tipo);
      setForm((f) => ({
        titulo: r.titulo?.trim() || tipoInfo(tipo)?.titulo || f.titulo,
        data: r.data ?? f.data,
        tipo,
        horario_inicio: r.horario_inicio ?? tipoInfo(tipo)?.inicio ?? f.horario_inicio,
        pregador: r.pregador?.trim() ?? f.pregador,
        tema: r.tema?.trim() ?? f.tema,
      }));
      setTituloEditado(true);
      setItens(
        r.itens.map((i) => ({
          chave: novaChave(),
          atividade: i.atividade,
          responsavel: i.responsavel ?? "",
          midia: i.midia ?? "",
          duracao_minutos: i.duracao_minutos,
          estimada: i.duracao_estimada,
        })),
      );
      setEtapa("revisao");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível ler o print.");
      setEtapa("form");
    } finally {
      if (arquivoRef.current) arquivoRef.current.value = "";
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const daRevisao = etapa === "revisao";
    if (daRevisao) {
      if (itens.length === 0) return toast.error("A programação precisa de pelo menos um item.");
      if (itens.some((i) => !i.atividade.trim())) return toast.error("Há um item sem nome de atividade.");
    }
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from("programacoes")
      .insert({
        ...form,
        titulo: form.titulo.trim(),
        pregador: form.pregador.trim() || null,
        tema: form.tema.trim() || null,
        criado_por: userData.user?.id,
        status: "rascunho",
      })
      .select()
      .single();
    if (error) {
      setLoading(false);
      toast.error(error.message);
      return;
    }
    if (daRevisao) {
      const linhas = recalcularHorarios(
        itens.map((i, idx) => ({
          programacao_id: data.id,
          ordem: idx,
          atividade: i.atividade.trim(),
          responsavel: i.responsavel.trim() || null,
          midia: i.midia.trim() || null,
          duracao_minutos: Math.max(1, Math.round(Number(i.duracao_minutos) || 1)),
          visivel_publico: true,
        })),
        form.horario_inicio,
      );
      const { error: erroItens } = await supabase.from("programacao_itens").insert(linhas);
      if (erroItens) {
        // Não deixa uma programação pela metade.
        await supabase.from("programacoes").delete().eq("id", data.id);
        setLoading(false);
        toast.error(`Não foi possível salvar os itens: ${erroItens.message}`);
        return;
      }
      toast.success(`Programação criada com ${linhas.length} itens. Ela está como rascunho.`);
    }
    setLoading(false);
    navigate({ to: "/admin/$id", params: { id: data.id } });
  }

  return (
    <div className="min-h-dvh bg-background pb-24">
      <Cabecalho voltar={{ to: "/admin", label: "Programações" }}>
        <h1 className="font-display text-5xl leading-none">
          {etapa === "revisao" ? "Confira o que a IA leu" : "Nova programação"}
        </h1>
        <p className="text-white/70 mt-3">
          {etapa === "revisao"
            ? "Corrija o que for preciso antes de salvar. Nada foi salvo ainda."
            : "Preencha o básico agora. A ordem do culto você monta na próxima tela."}
        </p>
      </Cabecalho>

      <main className="max-w-2xl mx-auto px-5 mt-6">
        <input
          ref={arquivoRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) lerPrint(f);
          }}
        />

        {etapa === "form" && canCreate && (
          <button
            type="button"
            onClick={() => arquivoRef.current?.click()}
            className="w-full mb-4 rounded-2xl border-2 border-dashed border-anil/40 bg-card px-5 py-4 text-left hover:border-anil transition flex items-center gap-4"
          >
            <span className="w-11 h-11 rounded-xl bg-anil/10 text-anil flex items-center justify-center shrink-0">
              <ImageUp className="w-5 h-5" />
            </span>
            <span>
              <span className="block font-medium">Criar a partir de um print</span>
              <span className="block text-sm text-muted-foreground">
                Envie a imagem da programação. A IA lê os itens e você confere antes de salvar.
              </span>
            </span>
          </button>
        )}

        {etapa === "lendo" && (
          <div className="mb-4 rounded-2xl border border-border bg-card px-5 py-8 text-center" role="status">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-anil" />
            <p className="font-medium mt-3">Lendo a programação…</p>
            <p className="text-sm text-muted-foreground mt-1">Isso leva de 15 a 60 segundos.</p>
          </div>
        )}

        {etapa !== "lendo" && (
          <form onSubmit={save} className="space-y-4">
            {etapa === "revisao" && printUrl && (
              <div className="rounded-2xl border border-border bg-card px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground inline-flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-anil" /> Lido pela IA a partir do print
                  </span>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setVerPrint((v) => !v)} className="text-sm underline">
                      {verPrint ? "Esconder print" : "Ver print"}
                    </button>
                    <button type="button" onClick={() => arquivoRef.current?.click()} className="text-sm underline">
                      Outro print
                    </button>
                  </div>
                </div>
                {verPrint && (
                  <img src={printUrl} alt="Print enviado" className="mt-3 w-full rounded-lg border border-border" />
                )}
              </div>
            )}

            <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 space-y-5">
              <fieldset>
                <legend className="text-sm font-medium text-foreground/80 mb-2">Tipo de culto</legend>
                <div className="flex flex-wrap gap-2">
                  {TIPOS_CULTO.map((t) => (
                    <button
                      type="button"
                      key={t.value}
                      onClick={() => escolherTipo(t.value)}
                      aria-pressed={form.tipo === t.value}
                      className={cn(
                        "px-3.5 py-2 rounded-full border text-sm transition",
                        form.tipo === t.value
                          ? "bg-noite border-noite text-white"
                          : "bg-background border-border text-foreground/80 hover:border-foreground/30",
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </fieldset>

              <Campo label="Título">
                <ClearableInput
                  required
                  value={form.titulo}
                  onChange={(e) => {
                    setTituloEditado(true);
                    setForm({ ...form, titulo: e.target.value });
                  }}
                  className={inputCls}
                  placeholder="Ex.: Culto de Sábado"
                />
              </Campo>

              <div className="grid grid-cols-2 gap-3">
                <Campo label="Data" dica={form.data ? dataLonga(form.data) : undefined}>
                  <input
                    required
                    type="date"
                    value={form.data}
                    onChange={(e) => setForm({ ...form, data: e.target.value })}
                    className={inputCls}
                  />
                </Campo>
                <Campo label="Início">
                  <input
                    required
                    type="time"
                    value={form.horario_inicio}
                    onChange={(e) => setForm({ ...form, horario_inicio: e.target.value })}
                    className={inputCls}
                  />
                </Campo>
              </div>

              <Campo label="Pregador" dica="Opcional">
                <ClearableInput
                  value={form.pregador}
                  onChange={(e) => setForm({ ...form, pregador: e.target.value })}
                  className={inputCls}
                />
              </Campo>
              <Campo label="Tema" dica="Opcional">
                <ClearableInput
                  value={form.tema}
                  onChange={(e) => setForm({ ...form, tema: e.target.value })}
                  className={inputCls}
                />
              </Campo>
            </div>

            {etapa === "revisao" && (
              <RevisaoItens itens={itens} setItens={setItens} horarioInicio={form.horario_inicio} />
            )}

            <div className={cn(etapa === "revisao" && "flex flex-col-reverse sm:flex-row gap-2")}>
              {etapa === "revisao" && (
                <button
                  type="button"
                  onClick={() => {
                    setEtapa("form");
                    setItens([]);
                  }}
                  className={cn(botaoSecundario, "sm:w-auto py-3.5")}
                >
                  <X className="w-4 h-4" /> Descartar leitura
                </button>
              )}
              <button disabled={loading} className={cn(botaoPrimario, "w-full py-3.5 flex-1")}>
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {etapa === "revisao" ? "Criar programação" : "Criar e montar a ordem do culto"}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
