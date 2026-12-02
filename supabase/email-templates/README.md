# Plantillas de mails de Supabase Auth

Supabase → Authentication → Emails → Templates. Pegar Asunto y Cuerpo (HTML) de cada una.

- confirmar-cuenta.html → asunto: «Confirmá tu cuenta de HakkiraApp»
- recuperar-clave.html → asunto: «Cambiá tu contraseña de HakkiraApp»
- cambio-email.html → asunto: «Confirmá tu nuevo email en HakkiraApp»

El botón de cada plantilla apunta a nuestro dominio (no a `{{ .ConfirmationURL }}`, que es de supabase.co y empeora la entrega en Gmail). `app/auth/callback` valida el `token_hash` con verifyOtp:

- confirmar cuenta → `https://hakkiraapp.com.ar/auth/callback?token_hash={{ .TokenHash }}&type=email&next=/app`
- recuperar contraseña → `...&type=recovery&next=/nueva-clave`
- cambio de email → `...&type=email_change&next=/app`
