// Dispara notify-order-status a partir de outra função (pedido criado,
// webhook do Mercado Pago) sem atrasar a resposta — mas mantendo a função
// viva até o envio terminar. Sem o EdgeRuntime.waitUntil o Supabase pode
// encerrar a função logo depois da resposta e o e-mail nunca sai.

type EdgeRuntimeLike = { waitUntil?: (promise: Promise<unknown>) => void };

export function runInBackground(promise: Promise<unknown>) {
  const runtime = (globalThis as { EdgeRuntime?: EdgeRuntimeLike }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(promise);
}

export function notifyOrderStatusInBackground(body: {
  orderId: string;
  status: string;
  isNewOrder?: boolean;
  awaitingPayment?: boolean;
  paymentApproved?: boolean;
}) {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const promise = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-order-status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  })
    .then(async (res) => {
      const text = await res.text();
      if (!res.ok || text.includes("emailErrors")) {
        console.error(`notify-order-status (${body.status}) respondeu ${res.status}: ${text}`);
      }
    })
    .catch((err) => console.error("Falha ao chamar notify-order-status:", err));
  runInBackground(promise);
  return promise;
}
