# Modelos dos e-mails do Supabase Auth

Cole cada arquivo em **Supabase → Authentication → Emails** (aba *Templates*
ou *Security notifications*), trocando o assunto e o corpo da mensagem.

| Arquivo | Onde | Assunto |
|---|---|---|
| confirmation.html | Templates → Confirm signup | Ative sua conta na Malatrasi WoodWorks |
| recovery.html | Templates → Reset password | Redefinir sua senha · Malatrasi WoodWorks |
| invite.html | Templates → Invite user | Sua conta na Malatrasi WoodWorks está pronta |
| magic_link.html | Templates → Magic link | Seu link de acesso · Malatrasi WoodWorks |
| email_change.html | Templates → Change email address | Confirme seu novo e-mail · Malatrasi WoodWorks |
| reauthentication.html | Templates → Reauthentication | Seu código de confirmação · Malatrasi WoodWorks |
| password_changed.html | Security notifications → Password changed (ativar) | Sua senha foi alterada · Malatrasi WoodWorks |

Não altere `{{ .ConfirmationURL }}`, `{{ .Email }}`, `{{ .NewEmail }}` nem
`{{ .Token }}`: o Supabase troca esses trechos pelos valores de verdade.
