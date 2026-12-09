// Documento HTML completo dos e-mails ao cliente, com ajustes para celular.
//
// Os estilos inline são o padrão (funcionam em qualquer cliente). O <style>
// com media query refina telas pequenas onde é suportado (Gmail app, Apple
// Mail, Outlook iOS): o cartão ocupa a largura toda, margens menores, a
// coluna "Preço unitário" some e o botão vira largura total.

const MOBILE_CSS = `
  @media only screen and (max-width: 600px) {
    .mww-outer { padding: 0 !important; }
    .mww-card { width: 100% !important; border-radius: 0 !important; }
    .mww-pad { padding-left: 20px !important; padding-right: 20px !important; }
    .mww-title { font-size: 21px !important; }
    .mww-hide-sm { display: none !important; }
    .mww-step-label { font-size: 10px !important; }
    .mww-btn-table { width: 100% !important; }
    .mww-btn-table a { display: block !important; text-align: center !important; }
  }
`;

export function wrapEmail(body: string, preheader = ""): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="x-apple-disable-message-reformatting" />
<meta name="color-scheme" content="light" />
<meta name="supported-color-schemes" content="light" />
<title>Malatrasi WoodWorks</title>
<style>${MOBILE_CSS}</style>
</head>
<body style="margin:0;padding:0;background:#f1ece2;-webkit-text-size-adjust:100%;">
${
    preheader
      ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${preheader}</div>`
      : ""
  }
${body}
</body>
</html>`;
}
