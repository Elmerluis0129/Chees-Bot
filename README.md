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

Copia `.env.example` a `.env` y coloca la URL y la clave pública del proyecto. Luego aplica `supabase/schema.sql` y activa el inicio de sesión anónimo.

Sin esas variables, las partidas se guardan en el equipo o en el navegador.

## Publicación

```bash
npm run build
```

El sitio estático se genera en `public/`.
