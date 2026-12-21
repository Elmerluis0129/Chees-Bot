# CheesBot

Mesa de ajedrez para jugar, analizar partidas y practicar mates.

Desarrollado por: Ing. Elmer Saint-Hilaire

## Uso local

```bash
npm install
npm start
```

La interfaz queda en `http://127.0.0.1:3780`.

En local, el motor usa el ejecutable de Stockfish configurado en `server.js`. En la versión publicada, el motor corre en el navegador.

## Supabase

Copia `.env.example` a `.env` y coloca la URL y la clave pública del proyecto. Luego aplica `supabase/schema.sql` y `supabase/security.sql`.

Deja desactivado el inicio de sesión anónimo en Authentication > Providers. El invitado no abre una sesión anónima. Sin cuenta, las partidas y los ajustes se guardan solo en el navegador. Con una cuenta de correo o de Google, se guardan en la base de datos y solo esa cuenta puede leerlos o cambiarlos.

Sin esas variables, las partidas se guardan en el equipo o en el navegador.

## Acceso con Google

La página puede iniciar el acceso con Google, pero no cambia el texto de la pantalla de consentimiento. Hoy esa pantalla muestra el host del proyecto de Supabase (`….supabase.co`) porque el cliente OAuth redirige a ese host y Google todavía no muestra el nombre CheesBot.

Eso no se corrige solo con el código de esta página. Hace falta un dominio propio. No uses un dominio inventado: tiene que ser uno que el responsable controle.

Lo tiene que hacer Elmer L. Saint-Hilare Rojo, responsable de CheesBot:

1. Registrar o usar un dominio propio y conectarlo al proyecto en Vercel.
2. En Google Cloud, en la pantalla de consentimiento de OAuth, poner el nombre de la aplicación CheesBot, la página de inicio, la política de privacidad y el dominio autorizado. La privacidad publicada está en `/privacidad`.
3. Pedir la verificación de marca de Google para ese dominio. Mientras Google no la apruebe, o si el dominio no está verificado, la pantalla puede seguir mostrando el host de Supabase.
4. En Supabase, actualizar la URL del sitio y las URL de redirección al dominio propio, y el origen autorizado del cliente de Google.
5. Si después de la verificación Google sigue mostrando el host `….supabase.co`, configurar un dominio propio de autenticación en Supabase y actualizar el cliente OAuth de Google para que use ese dominio.

Hasta que esos pasos estén hechos, el botón «Continuar con Google» puede seguir abriendo una pantalla que nombra el proyecto de Supabase.

## Publicación

```bash
npm run build
```

El sitio estático se genera en `public/`.
