import * as React from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, Lock } from "lucide-react";
import {
  getMyQuoteRequest,
  updateMyQuoteRequest,
  uploadQuoteReferenceImage,
} from "@/lib/api/quotes";
import { listActiveHandleModels } from "@/lib/api/handleModels";
import { PRODUCT_TYPES, calculateEstimate } from "@/lib/pricing";
import { quoteCode } from "@/lib/quoteCode";
import { useToast } from "@/hooks/use-toast";
import { useSeo } from "@/hooks/use-seo";
import {
  QUOTE_STATUS_LABELS,
  type DbHandleModel,
  type DbQuoteRequest,
} from "@/types/database";
import type { CuentaContext } from "@/components/customer/CuentaLayout";
import { QuoteSizeSimulator } from "@/components/QuoteSizeSimulator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const dateTimeFmt = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});

const toStr = (n: number | null) => (n == null ? "" : String(n));

export function CuentaOrcamentoDetail() {
  const { id } = useParams<{ id: string }>();
  const { customer } = useOutletContext<CuentaContext>();
  const { showToast } = useToast();
  const navigate = useNavigate();
  useSeo(
    "Detalhes do orçamento · Malatrasi WoodWorks",
    "Consulte e ajuste o seu pedido de orçamento.",
  );

  const [quote, setQuote] = React.useState<DbQuoteRequest | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [handleModels, setHandleModels] = React.useState<DbHandleModel[]>([]);

  const [description, setDescription] = React.useState("");
  const [woodType, setWoodType] = React.useState("");
  const [productType, setProductType] = React.useState(PRODUCT_TYPES[0].value);
  const [widthCm, setWidthCm] = React.useState("");
  const [lengthCm, setLengthCm] = React.useState("");
  const [heightCm, setHeightCm] = React.useState("");
  const [handleModelId, setHandleModelId] = React.useState("");
  const [referenceFile, setReferenceFile] = React.useState<File | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  function fillForm(q: DbQuoteRequest) {
    setDescription(q.description);
    setWoodType(q.wood_type ?? "");
    setProductType(q.product_type ?? PRODUCT_TYPES[0].value);
    setWidthCm(toStr(q.width_cm));
    setLengthCm(toStr(q.length_cm));
    setHeightCm(toStr(q.height_cm));
    setHandleModelId(q.handle_model_id ?? "");
    setReferenceFile(null);
  }

  React.useEffect(() => {
    if (!id) return;
    setLoading(true);
    getMyQuoteRequest(id)
      .then((q) => {
        setQuote(q);
        if (q) fillForm(q);
      })
      .catch(() => setQuote(null))
      .finally(() => setLoading(false));
  }, [id]);

  React.useEffect(() => {
    listActiveHandleModels()
      .then(setHandleModels)
      .catch(() => setHandleModels([]));
  }, []);

  const selectedHandleModel = handleModels.find((m) => m.id === handleModelId) ?? null;
  const estimate = calculateEstimate({
    productType,
    widthCm: Number(widthCm),
    lengthCm: Number(lengthCm),
    heightCm: heightCm ? Number(heightCm) : null,
    handleSurcharge: selectedHandleModel?.price_surcharge ?? 0,
  });

  if (loading) return <p className="text-sm text-text-muted">Carregando...</p>;

  if (!quote) {
    return (
      <div>
        <Link
          to="/conta/orcamentos"
          className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-primary"
        >
          <ArrowLeft className="size-4" /> Meus orçamentos
        </Link>
        <p className="mt-4 text-sm text-text-muted">Orçamento não encontrado.</p>
      </div>
    );
  }

  // Só dá para alterar enquanto o status ainda é "Novo" (o banco também
  // garante isso — migração 0021).
  const editable = quote.status === "novo";
  const handleName =
    handleModels.find((m) => m.id === quote.handle_model_id)?.name ?? null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!quote) return;
    setFormError(null);
    if (!description.trim()) {
      setFormError("Descreva a peça que você deseja.");
      return;
    }
    setSaving(true);
    try {
      let referenceImageUrl = quote.reference_image_url;
      if (referenceFile && customer.auth_user_id) {
        referenceImageUrl = await uploadQuoteReferenceImage(
          customer.auth_user_id,
          referenceFile,
        );
      }
      const dimensionsSummary =
        widthCm && lengthCm
          ? `${widthCm} x ${lengthCm}${heightCm ? ` x ${heightCm}` : ""} cm${
              selectedHandleModel ? ` · ${selectedHandleModel.name}` : ""
            }`
          : null;
      await updateMyQuoteRequest(quote.id, {
        description: description.trim(),
        woodType: woodType.trim() || null,
        dimensions: dimensionsSummary,
        referenceImageUrl,
        productType,
        widthCm: widthCm ? Number(widthCm) : null,
        lengthCm: lengthCm ? Number(lengthCm) : null,
        heightCm: heightCm ? Number(heightCm) : null,
        handleModelId: handleModelId || null,
        estimatedPrice: estimate?.estimatedPrice ?? null,
      });
      showToast("Orçamento atualizado");
      navigate("/conta/orcamentos");
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Não foi possível salvar as alterações.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <Link
        to="/conta/orcamentos"
        className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-primary"
      >
        <ArrowLeft className="size-4" /> Meus orçamentos
      </Link>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-2xl font-bold text-primary">
          Orçamento {quoteCode(quote.id)}
        </h1>
        <Badge variant={editable ? "default" : "accent"}>
          {QUOTE_STATUS_LABELS[quote.status]}
        </Badge>
      </div>
      <p className="mt-1 text-xs text-text-muted">
        Enviado em {dateTimeFmt.format(new Date(quote.created_at))}
      </p>

      {quote.quoted_price != null && (
        <p className="mt-4 rounded-brand bg-bg-muted p-3 text-sm font-semibold text-primary">
          Valor do orçamento: {currency.format(quote.quoted_price)}
        </p>
      )}
      {quote.admin_notes && (
        <p className="mt-3 rounded-brand bg-bg-muted p-3 text-sm text-text-muted">
          {quote.admin_notes}
        </p>
      )}

      {editable ? (
        <form
          onSubmit={handleSave}
          noValidate
          className="mt-5 rounded-brand border border-black/10 bg-white p-5"
        >
          <p className="text-sm text-text-muted">
            Você pode ajustar as informações enquanto o pedido estiver como{" "}
            <strong className="text-primary">Novo</strong>. Quando começarmos a
            analisar, ele fica travado.
          </p>
          {formError && (
            <div className="mt-4 rounded-brand bg-accent/10 px-4 py-3 text-sm font-medium text-accent">
              {formError}
            </div>
          )}

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="edit-quote-type">Tipo de produto</Label>
              <Select
                id="edit-quote-type"
                value={productType}
                onChange={(e) => setProductType(e.target.value)}
              >
                {PRODUCT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-quote-width">Largura (cm)</Label>
              <Input
                id="edit-quote-width"
                type="number"
                min="0"
                step="0.5"
                value={widthCm}
                onChange={(e) => setWidthCm(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-quote-length">Comprimento (cm)</Label>
              <Input
                id="edit-quote-length"
                type="number"
                min="0"
                step="0.5"
                value={lengthCm}
                onChange={(e) => setLengthCm(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-quote-height">Altura / espessura (cm, opcional)</Label>
              <Input
                id="edit-quote-height"
                type="number"
                min="0"
                step="0.5"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-quote-handle">Modelo de cabo / alça</Label>
              <Select
                id="edit-quote-handle"
                value={handleModelId}
                onChange={(e) => setHandleModelId(e.target.value)}
              >
                <option value="">Sem cabo/alça</option>
                {quote.handle_model_id &&
                  !handleModels.some((m) => m.id === quote.handle_model_id) && (
                    <option value={quote.handle_model_id}>Modelo escolhido antes</option>
                  )}
                {handleModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.price_surcharge > 0 ? ` (+${currency.format(m.price_surcharge)})` : ""}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <QuoteSizeSimulator
              widthCm={Number(widthCm)}
              lengthCm={Number(lengthCm)}
              heightCm={heightCm ? Number(heightCm) : null}
              handleModelName={selectedHandleModel?.name ?? null}
            />
            <div className="rounded-brand bg-bg-muted p-4">
              {estimate ? (
                <>
                  <p className="text-xs uppercase tracking-widest2 text-text-muted">
                    Área: {estimate.areaM2.toFixed(2)} m²
                  </p>
                  <p className="mt-1 font-heading text-2xl font-semibold text-primary">
                    {currency.format(estimate.estimatedPrice)}
                  </p>
                  <p className="mt-1 text-xs text-text-muted">
                    Valor estimado — confirmamos o preço final ao analisar.
                  </p>
                </>
              ) : (
                <p className="text-sm text-text-muted">
                  Preencha largura e comprimento para ver uma estimativa.
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-1.5">
            <Label htmlFor="edit-quote-description">Descreva a peça desejada</Label>
            <Textarea
              id="edit-quote-description"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-quote-wood">Madeira desejada (opcional)</Label>
              <Input
                id="edit-quote-wood"
                placeholder="Ex: Freijó, Cumaru, Pinus..."
                value={woodType}
                onChange={(e) => setWoodType(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-quote-reference">
                {quote.reference_image_url
                  ? "Trocar imagem de referência"
                  : "Imagem de referência (opcional)"}
              </Label>
              <Input
                id="edit-quote-reference"
                type="file"
                accept="image/*"
                onChange={(e) => setReferenceFile(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>
          {quote.reference_image_url && (
            <img
              src={quote.reference_image_url}
              alt="Imagem de referência"
              className="mt-3 max-h-48 rounded-brand border border-black/10 object-contain"
            />
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <Button type="submit" variant="accent" disabled={saving}>
              {saving ? "Salvando..." : "Salvar alterações"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => {
                fillForm(quote);
                setFormError(null);
              }}
            >
              Desfazer
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-5 rounded-brand border border-black/10 bg-white p-5 text-sm">
          <p className="flex items-start gap-2 rounded-brand bg-bg-muted p-3 text-text-muted">
            <Lock className="mt-0.5 size-4 shrink-0" />
            Este pedido já está em andamento e não pode mais ser alterado. Se
            precisar mudar algo, fale com a gente pelo Suporte.
          </p>
          <dl className="mt-4 space-y-3">
            <div>
              <dt className="text-xs uppercase tracking-widest2 text-text-muted">Peça</dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-primary">{quote.description}</dd>
            </div>
            {quote.product_type && (
              <div>
                <dt className="text-xs uppercase tracking-widest2 text-text-muted">Tipo</dt>
                <dd className="mt-0.5 text-primary">
                  {PRODUCT_TYPES.find((t) => t.value === quote.product_type)?.label ??
                    quote.product_type}
                </dd>
              </div>
            )}
            {quote.dimensions && (
              <div>
                <dt className="text-xs uppercase tracking-widest2 text-text-muted">Medidas</dt>
                <dd className="mt-0.5 text-primary">{quote.dimensions}</dd>
              </div>
            )}
            {handleName && (
              <div>
                <dt className="text-xs uppercase tracking-widest2 text-text-muted">
                  Cabo / alça
                </dt>
                <dd className="mt-0.5 text-primary">{handleName}</dd>
              </div>
            )}
            {quote.wood_type && (
              <div>
                <dt className="text-xs uppercase tracking-widest2 text-text-muted">Madeira</dt>
                <dd className="mt-0.5 text-primary">{quote.wood_type}</dd>
              </div>
            )}
            {quote.estimated_price != null && (
              <div>
                <dt className="text-xs uppercase tracking-widest2 text-text-muted">
                  Estimativa inicial
                </dt>
                <dd className="mt-0.5 text-primary">{currency.format(quote.estimated_price)}</dd>
              </div>
            )}
          </dl>
          {quote.reference_image_url && (
            <img
              src={quote.reference_image_url}
              alt="Imagem de referência"
              className="mt-4 max-h-48 rounded-brand border border-black/10 object-contain"
            />
          )}
        </div>
      )}
    </div>
  );
}
