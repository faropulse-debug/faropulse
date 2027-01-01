# Publicar un release

**Estado: construido, sin activar.** Hasta que la variable `PUBLICACION_ACTIVA` diga "si" rige "SQL en PROD" de AGENTS.md.

## Cómo funciona

Tano autoriza el release. Se mergea a `main` y se inicia **Actions → Publicar** (`.github/workflows/publicar.yml`). Si un paso falla, los que siguen no corren y se abre un aviso.

| Paso | Qué hace |
|---|---|
| Respaldo | Copia la base y prueba recuperarla |
| Migraciones | Aplica las que faltan en una sola transacción y las registra. Frena si el registro no coincide con el repo |
| App | Deja en la rama `produccion`, de la que publica Vercel, un commit con el contenido de `main`, y espera esa versión |
| Control | El mismo control de todos los días |

- **La clave de escritura vive solo en ese workflow**, en el environment `produccion-escritura`, que solo admite `main`. GitHub no limita un environment a un archivo: lo aseguran `tests/publicar-exclusivo.test.ts` y la revisión obligatoria del paso 1.
- **Si algo falla, se publica de nuevo.** Lo ya aplicado no se repite, y la app se vuelve a desplegar aunque el contenido sea el mismo.
- **La base no reintenta sola.** Si se corta la conexión al confirmar, la corrida siguiente lee el registro y sigue desde lo que haya.
- **Volver atrás:** un commit nuevo que deshaga el cambio, y publicar de nuevo. La base no vuelve atrás sola: una migración se corrige con otra.
- **Corregir o borrar datos** no va por acá: necesita su propia decisión.

## Activarlo, una sola vez

No se activa si falta alguno, y en este orden:

1. Los agentes usan una cuenta de GitHub propia, sin permisos de administración, y `main` exige que Tano apruebe todo cambio en `.github/`, `publicacion/` y `scripts/` (CODEOWNERS).
2. Crear el environment `produccion-escritura` (solo `main`) con `ESCRITURA_DB_HOST`, `ESCRITURA_DB_USUARIO`, `ESCRITURA_DB_CLAVE` y `PUBLICAR_LLAVE`. Supabase no deja que otro usuario actúe como `postgres`, así que la clave es la principal de la base. La llave es una deploy key con escritura, la única del repo.
3. Crear la rama `produccion` en el commit publicado y, **antes de elegirla en Vercel**, una regla que impida crearla, moverla, forzarla o borrarla a todos menos a las deploy keys. Comprobarlo: un push con una cuenta común tiene que fallar.
4. Elegir `produccion` en Vercel como rama de producción. Antes, sumar `"produccion": true` en `git.deploymentEnabled` de `vercel.json`: hoy solo se publican `main` y `develop`.
5. Ensayo completo en STG, y confirmar que `RESPALDO_ACTIVO` dice "si": sin respaldo no se publica nada.
6. Poner `PUBLICACION_ACTIVA` en "si" y publicar un release chico.
7. Retirar de las máquinas y de los secretos generales toda otra credencial que pueda escribir en la base de producción, y pasar AGENTS.md a "solo publicar.yml".

## Pasar el repo a privado

Con el plan gratis, GitHub no aplica environments ni protección de ramas en repos privados, y al cambiar la visibilidad **ignora los que ya están**. Se perdería lo que limita las claves a `main` y lo que exige el CI en verde. Por eso el orden es: primero GitHub Pro, después privado.

| | Público, hoy | Privado con GitHub Pro |
|---|---|---|
| Código e historial | Los ve cualquiera | Solo quien se invite. Lo que alguien ya copió no se recupera |
| Environments y ramas protegidas | Sí | Sí |
| Plan | USD 0 | USD 4 por mes |
| Actions | Gratis | Incluye USD 18 por mes; después, USD 0,006 por minuto de Linux |

- **Uso medido:** unos 280 minutos por día en los dos días más intensos (30 y 31/12/2026), y unos 90 por mes de respaldo y control. Lo incluido alcanza para unos 3.000 minutos. Con 20 días así de intensos serían unos USD 16 extra: cerca de **USD 20 por mes en total**, antes de impuestos.
- **Falta sumar Vercel.** Con el plan gratis de Vercel y el repo privado, solo se despliegan los cambios del dueño de la cuenta: los de otra cuenta, como la de los agentes, no. Haría falta Vercel Pro, y ese costo se suma a los USD 20 de arriba ([documentación](https://vercel.com/docs/deployments/troubleshoot-project-collaboration), leída el 31/12/2026).
- **Decisión del 31/12/2026:** el pase a privado y la activación de la publicación automática quedan en pausa.
- **Sin medio de pago cargado**, al llegar al límite GitHub corta Actions: también el respaldo diario. Hay que cargarlo, con un tope.

Fuentes: documentación de GitHub sobre [environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments), [planes](https://docs.github.com/en/get-started/learning-about-github/githubs-plans), [precio de Pro](https://docs.github.com/en/get-started/learning-about-github/faq-about-changes-to-githubs-plans) y [cobro de Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions), leídas el 31/12/2026.
