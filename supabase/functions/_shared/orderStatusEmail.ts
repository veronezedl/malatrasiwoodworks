// Corpo do e-mail enviado ao cliente a cada mudança de status do pedido
// (notify-order-status), com o mesmo stepper do site. Separado do handler
// para poder ser pré-visualizado fora do Supabase.

import { renderEmailButton } from "./emailTemplate.ts";
import { wrapEmail } from "./emailLayout.ts";

// Rótulos curtos do stepper: cabem nas 5 colunas da tela do celular.
const STEP_LABELS: Record<string, string> = {
  pending: "Pendente",
  confirmed: "Confirmado",
  processing: "Produção",
  shipped: "Enviado",
  delivered: "Entregue",
};

export const STATUS_LABELS: Record<string, string> = {
  pending: "Pendente",
  confirmed: "Confirmado",
  processing: "Em produção",
  shipped: "Enviado",
  delivered: "Entregue",
  cancelled: "Cancelado",
  refunded: "Estornado",
};

export const STATUS_MESSAGES: Record<string, string> = {
  pending: "Recebemos seu pedido e estamos revisando.",
  confirmed: "Seu pedido foi confirmado e logo entrará em produção.",
  processing: "Seu pedido está sendo preparado.",
  shipped: "Seu pedido está a caminho!",
  delivered: "Seu pedido foi entregue. Obrigado por comprar na Malatrasi WoodWorks!",
  cancelled: "Seu pedido foi cancelado. Se houve pagamento, o estorno segue as regras do Mercado Pago. Em caso de dúvida, fale com a gente.",
  refunded:
    "O pagamento do seu pedido foi estornado. No Pix o valor volta na hora; no cartão, aparece na fatura conforme o prazo do seu banco (até 2 faturas). Em caso de dúvida, fale com a gente.",
};

// Mesmos 5 passos e mesma ordem que <OrderTracker> no site
// (src/components/customer/OrderTracker.tsx).
const TRACKER_STEPS = ["pending", "confirmed", "processing", "shipped", "delivered"];

const currencyFmt = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export interface OrderItemRow {
  product_id: string | null;
  product_name: string;
  unit_price: number;
  quantity: number;
  product: { image_url: string } | null;
}

// Réplica em tabelas (HTML de email) do stepper horizontal do app — círculo
// + linha conectora, com as mesmas 5 etapas e cores da marca.
function renderTracker(status: string): string {
  if (status === "cancelled" || status === "refunded") {
    return `
      <tr>
        <td style="padding:20px 0 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td style="background:#fdecee;border-radius:12px;padding:12px 16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:600;color:#b91c1c;">
                ${status === "refunded" ? "O pagamento deste pedido foi estornado." : "Este pedido foi cancelado."}
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
  }

  const currentIndex = TRACKER_STEPS.indexOf(status);
  const size = 28;
  const DONE = "#b28d3e";
  const TODO_LINE = "#ddd3c2";

  // Cada etapa ocupa 20% da largura: [linha][bolinha][linha] + rótulo.
  // A bolinha é uma div de tamanho fixo dentro da célula — se fosse a
  // própria célula, o Gmail do celular a espremia e ela virava uma pílula.
  // As linhas são células de largura percentual, então se ajustam à tela
  // sem deformar a bolinha.
  const line = (color: string) =>
    `<div style="height:2px;line-height:2px;font-size:1px;background:${color};">&nbsp;</div>`;

  const cells = TRACKER_STEPS.map((step, i) => {
    const done = i <= currentIndex;
    const isCurrent = i === currentIndex;
    const leftColor = i === 0 ? "transparent" : i <= currentIndex ? DONE : TODO_LINE;
    const rightColor =
      i === TRACKER_STEPS.length - 1 ? "transparent" : i < currentIndex ? DONE : TODO_LINE;
    const circleStyle = done
      ? `background:${DONE};color:#ffffff;border:2px solid ${DONE};`
      : `background:#ffffff;color:#8a7d6b;border:2px solid ${TODO_LINE};`;
    const ring = isCurrent ? "box-shadow:0 0 0 3px #efe3c8;" : "";
    const labelColor = done ? "#1f1710" : "#8a7d6b";

    return `
      <td width="20%" style="width:20%;text-align:center;vertical-align:top;padding:0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td width="50%" style="width:50%;padding:0;vertical-align:middle;">${line(leftColor)}</td>
            <td style="padding:0;vertical-align:middle;">
              <div style="width:${size}px;height:${size}px;min-width:${size}px;line-height:${size}px;border-radius:50%;${circleStyle}${ring}box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;text-align:center;mso-line-height-rule:exactly;">${done ? "&#10003;" : i + 1}</div>
            </td>
            <td width="50%" style="width:50%;padding:0;vertical-align:middle;">${line(rightColor)}</td>
          </tr>
        </table>
        <div class="mww-step-label" style="margin-top:8px;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:${isCurrent ? 700 : 600};line-height:1.3;white-space:nowrap;color:${labelColor};">
          ${STEP_LABELS[step] ?? STATUS_LABELS[step]}
        </div>
      </td>`;
  }).join("");

  return `
    <tr>
      <td style="padding:22px 0 4px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;">
          <tr>${cells}</tr>
        </table>
      </td>
    </tr>`;
}

function renderItems(items: OrderItemRow[]): string {
  return items
    .map((item) => {
      const imgHtml = item.product?.image_url
        ? `<img src="${item.product.image_url}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;border-radius:8px;object-fit:cover;" />`
        : `<div style="width:56px;height:56px;border-radius:8px;background:#f1ece2;"></div>`;

      return `
        <tr>
          <td width="56" style="width:56px;padding:12px 0;border-bottom:1px solid #eeeeee;vertical-align:middle;">${imgHtml}</td>
          <td style="padding:12px;border-bottom:1px solid #eeeeee;font-family:Arial,Helvetica,sans-serif;vertical-align:middle;">
            <div style="font-size:14px;line-height:1.35;color:#1f1710;">${item.product_name}</div>
            <div style="margin-top:2px;font-size:12px;color:#6b5f4f;">${item.quantity} × ${currencyFmt.format(item.unit_price)}</div>
          </td>
          <td style="padding:12px 0;border-bottom:1px solid #eeeeee;text-align:right;vertical-align:middle;white-space:nowrap;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;color:#1f1710;">
            ${currencyFmt.format(item.quantity * item.unit_price)}
          </td>
        </tr>`;
    })
    .join("");
}

export interface StatusEmailLinks {
  // Página do pedido (botão "Acompanhar pedido").
  orderUrl?: string | null;
  // Status "Enviado": link de rastreio da transportadora.
  trackingUrl?: string | null;
  // Status "Entregue": onde avaliar a compra.
  siteReviewUrl?: string | null;
  googleReviewUrl?: string | null;
}

function renderTrackingBlock(code?: string | null, url?: string | null): string {
  if (!code && !url) return "";
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
      <tr>
        <td style="border:1px solid #e8dfcd;border-radius:12px;padding:16px;font-family:Arial,Helvetica,sans-serif;">
          <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;color:#6b5f4f;">Rastreio da entrega</div>
          ${code ? `<div style="margin-top:6px;font-size:18px;font-weight:700;letter-spacing:0.06em;color:#1f1710;">${code}</div>` : ""}
          ${
            url
              ? `<div style="margin-top:10px;"><a href="${url}" target="_blank" style="font-size:14px;font-weight:700;color:#b28d3e;">Rastrear minha entrega &rarr;</a></div>`
              : `<div style="margin-top:6px;font-size:12px;color:#6b5f4f;">Use este código no site da transportadora.</div>`
          }
        </td>
      </tr>
    </table>`;
}

function renderReviewBlock(siteUrl?: string | null, googleUrl?: string | null): string {
  if (!siteUrl && !googleUrl) return "";
  const link = (url: string, label: string) =>
    `<a href="${url}" target="_blank" style="display:inline-block;margin:6px 6px 0 0;padding:10px 18px;border:2px solid #b28d3e;border-radius:8px;font-size:13px;font-weight:700;color:#1f1710;text-decoration:none;">${label}</a>`;
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
      <tr>
        <td style="background:#f1ece2;border-radius:12px;padding:18px 16px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
          <div style="font-size:17px;font-weight:700;color:#1f1710;">Como ficou sua peça?</div>
          <div style="margin-top:6px;font-size:13px;line-height:1.5;color:#6b5f4f;">
            Sua avaliação ajuda outros clientes e faz muita diferença para uma marcenaria artesanal.
            Leva menos de um minuto.
          </div>
          <div style="margin-top:8px;">
            ${siteUrl ? link(siteUrl, "&#9733; Avaliar no site") : ""}
            ${googleUrl ? link(googleUrl, "Avaliar no Google") : ""}
          </div>
        </td>
      </tr>
    </table>`;
}

// deno-lint-ignore no-explicit-any
export function renderOrderStatusEmailHtml(
  order: any,
  status: string,
  links: StatusEmailLinks = {},
): string {
  const statusLabel = STATUS_LABELS[status] ?? status;
  const statusMessage = STATUS_MESSAGES[status] ?? "";
  const extraBlock =
    status === "shipped"
      ? renderTrackingBlock(order.tracking_code, links.trackingUrl)
      : status === "delivered"
        ? renderReviewBlock(links.siteReviewUrl, links.googleReviewUrl)
        : "";
  return wrapEmail(`
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1ece2;">
              <tr>
                <td align="center" class="mww-outer" style="padding:24px 12px;">
                  <table role="presentation" class="mww-card" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:100%;background:#ffffff;border-radius:12px;">
                    <tr>
                      <td class="mww-pad" style="padding:28px 28px 24px;">
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                          <tr>
                            <td style="font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#b28d3e;">
                              Malatrasi WoodWorks
                            </td>
                            <td align="right" style="white-space:nowrap;">
                              <span style="display:inline-block;background:#f1ece2;color:#1f1710;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;padding:5px 12px;border-radius:999px;">
                                ${statusLabel}
                              </span>
                            </td>
                          </tr>
                        </table>

                        <div class="mww-title" style="margin-top:14px;font-family:Arial,Helvetica,sans-serif;font-size:24px;line-height:1.2;font-weight:700;color:#1f1710;white-space:nowrap;">
                          Pedido ${order.order_number}
                        </div>

                        <p style="margin:14px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f1710;">
                          Olá ${order.customer.full_name},
                        </p>
                        <p style="margin:4px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f1710;">
                          ${statusMessage}
                        </p>

                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                          ${renderTracker(status)}
                        </table>

                        ${extraBlock}

                        ${links.orderUrl ? renderEmailButton(links.orderUrl, "Acompanhar pedido") : ""}

                        <div style="margin-top:28px;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;color:#6b5f4f;">
                          Itens
                        </div>
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;">
                          ${renderItems((order.order_items ?? []) as OrderItemRow[])}
                        </table>

                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:4px;font-family:Arial,Helvetica,sans-serif;font-size:14px;">
                          <tr>
                            <td style="padding:10px 0 0;color:#6b5f4f;">Subtotal</td>
                            <td style="padding:10px 0 0;text-align:right;color:#6b5f4f;">${currencyFmt.format(order.subtotal)}</td>
                          </tr>
                          <tr>
                            <td style="padding:6px 0 0;color:#6b5f4f;">Entrega${order.shipping_method_name ? `<div style="font-size:12px;line-height:1.4;color:#8a7d6b;">${order.shipping_method_name}</div>` : ""}</td>
                            <td style="padding:6px 0 0;text-align:right;vertical-align:top;white-space:nowrap;color:#6b5f4f;">${currencyFmt.format(order.shipping_cost ?? 0)}</td>
                          </tr>
                          ${
                            Number(order.discount_amount ?? 0) > 0
                              ? `<tr>
                            <td style="padding:6px 0 0;color:#2f7d4f;">Desconto Pix${order.pix_discount_percent ? ` (${order.pix_discount_percent}%)` : ""}</td>
                            <td style="padding:6px 0 0;text-align:right;white-space:nowrap;color:#2f7d4f;">-${currencyFmt.format(Number(order.discount_amount))}</td>
                          </tr>`
                              : ""
                          }
                          <tr>
                            <td style="padding:10px 0 0;border-top:1px solid #eeeeee;font-weight:700;color:#1f1710;font-size:15px;">Total</td>
                            <td style="padding:10px 0 0;border-top:1px solid #eeeeee;text-align:right;font-weight:700;color:#1f1710;font-size:15px;">${currencyFmt.format(order.total)}</td>
                          </tr>
                        </table>

                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
                          <tr>
                            <td style="background:#f1ece2;border-radius:12px;padding:16px;font-family:Arial,Helvetica,sans-serif;">
                              <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;color:#6b5f4f;">
                                Endereço de entrega
                              </div>
                              <div style="margin-top:6px;font-size:13px;line-height:1.6;color:#1f1710;">
                                ${order.shipping_full_name}<br />
                                ${order.shipping_address_line1}${order.shipping_address_number ? `, ${order.shipping_address_number}` : ""}${order.shipping_address_line2 ? `, ${order.shipping_address_line2}` : ""}<br />
                                ${order.shipping_neighborhood ? `${order.shipping_neighborhood} · ` : ""}${order.shipping_postal_code} ${order.shipping_city}${order.shipping_region ? `, ${order.shipping_region}` : ""}<br />
                                ${order.shipping_country_code}
                              </div>
                            </td>
                          </tr>
                        </table>

                        <p style="margin:24px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b5f4f;text-align:center;">
                          Dúvidas sobre seu pedido? Responda este email e te ajudamos.<br />
                          Obrigado por comprar na Malatrasi WoodWorks.
                        </p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
`, `Pedido ${order.order_number} · ${statusLabel}`);
}
