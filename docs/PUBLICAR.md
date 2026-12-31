# Publicar un release

**Estado: construido, sin activar.** Hasta que la variable `PUBLICACION_ACTIVA` diga "si" rige "SQL en PROD" de AGENTS.md.

## Cómo funciona

Tano autoriza el release. Se mergea a `main` y se inicia **Actions → Publicar** (`.github/workflows/publicar.yml`). Si un paso falla, los que siguen no corren y se abre un aviso.

| Paso | Qué hace |
|---|---|
| Respaldo | Copia la base y prueba recuperarla |
| Migraciones | Aplica las que faltan en una sola transacción y las registra. Frena si el registro no coincide con el repo |
| App | Avanza la rama `produccion`, de la que publica Vercel, y espera la versión nueva |
| Control | El mismo control de todos los días |

- **La clave de escritura vive solo en ese workflow**, en el environment `produccion-escritura`, que solo admite `main`.
- **No reintenta.** Si se corta la conexión al confirmar, la corrida siguiente lee el registro y sigue desde lo que haya.
- **Volver atrás:** un commit nuevo que deshaga el cambio, y publicar de nuevo. La base no vuelve atrás sola: una migración se corrige con otra.
- **Corregir o borrar datos** no va por acá: necesita su propia decisión.

## Activarlo, una sola vez

1. Crear el environment `produccion-escritura` (solo `main`) con `ESCRITURA_DB_HOST`, `ESCRITURA_DB_USUARIO` y `ESCRITURA_DB_CLAVE`. Supabase no deja que otro usuario actúe como `postgres`, así que la clave es la principal de la base.
2. Crear la rama `produccion` en el commit publicado y elegirla en Vercel como rama de producción.
3. Poner `PUBLICACION_ACTIVA` en "si" y publicar un release chico.
4. Retirar de las máquinas y de los secretos generales toda otra credencial que pueda escribir en la base de producción, y pasar AGENTS.md a "solo publicar.yml".

## Pasar el repo a privado

Con el plan gratis, GitHub no aplica environments ni protección de ramas en repos privados, y al cambiar la visibilidad **ignora los que ya están**. Se perdería lo que limita las claves a `main` y lo que exige el CI en verde. Por eso el orden es: primero GitHub Pro, después privado.

| | Público, hoy | Privado con GitHub Pro |
|---|---|---|
| Código e historial | Los ve cualquiera | Solo quien se invite. Lo que alguien ya copió no se recupera |
| Environments y ramas protegidas | Sí | Sí |
| Actions | Gratis | Incluye USD 18 por mes; después, USD 0,006 por minuto de Linux |

- **Uso medido:** unos 280 minutos por día en los dos días más intensos (30 y 31/12/2026), y unos 90 por mes de respaldo y control. Lo incluido alcanza para unos 3.000 minutos. Con 20 días así de intensos serían cerca de USD 16 extra por mes.
- **Sin medio de pago cargado**, al llegar al límite GitHub corta Actions: también el respaldo diario. Hay que cargarlo, con un tope.
- **El precio de Pro** se confirma en la pantalla de pago: la página de precios que consultamos no lo muestra.

Fuentes: documentación de GitHub sobre [environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments), [planes](https://docs.github.com/en/get-started/learning-about-github/githubs-plans) y [cobro de Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions), leídas el 31/12/2026.
