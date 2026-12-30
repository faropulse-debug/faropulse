# Propuesta — aplicar SQL en PROD con un clic de aprobación

**Estado: propuesta. Nada de esto está activo.** Hoy el SQL en PROD lo aplica Tano a mano.

## Cómo se vería para Tano

1. Se mergea un release a `main` con migraciones nuevas.
2. GitHub corre el **chequeo previo**, que solo lee, y muestra qué se va a aplicar.
3. A Tano le llega un pedido de aprobación con ese resumen: **Approve** o **Reject**.
4. Con Approve se aplica todo en una transacción y corre el **chequeo posterior**. Si algo falla, no queda nada aplicado.

## Cómo funciona

Un workflow que se dispara a mano o al mergear a `main`, con tres pasos encadenados:

| Paso | Qué hace | Credencial | Frena si |
|---|---|---|---|
| `previo` | Compara el registro de PROD con `main` y lista las pendientes | Usuario de base de **solo lectura** | Un archivo aplicado cambió, o el registro tiene una versión que `main` no conoce |
| `aplicar` | Espera la aprobación. Aplica y registra las pendientes con `buildTransaction()` | Usuario de base que puede escribir, guardado en el ambiente `production` de GitHub | Cambió la lista que se aprobó, o falla cualquier sentencia |
| `posterior` | Registro completo, esquema igual al del repo y `/api/health` en ok | Solo lectura | Cualquier diferencia: abre un issue |

- **La aprobación es de GitHub**, no del workflow: el ambiente `production` exige a Tano como revisor, y su credencial no existe para ningún paso anterior a la aprobación.
- **Se aprueba una lista concreta.** `previo` publica versiones y huellas, y `aplicar` las vuelve a calcular. Si cambió algo, hay que aprobar de nuevo.
- **Una corrida a la vez**, con `concurrency` en GitHub y el bloqueo que ya toma `buildTransaction()` en la base.
- **Lo que no entra en una transacción** (por ejemplo `CREATE INDEX CONCURRENTLY`) queda afuera y se aplica a mano. `buildTransaction()` ya lo rechaza.
- **Corregir datos o borrar** no va por acá: necesita su propia decisión.

## Antes de activarlo

1. **Registro de PROD al día** (S2-5). Sin eso, `previo` no sabe qué falta.
2. **Repo privado, o salida sin detalles.** Los registros de Actions de un repo público los ve cualquiera. En un repo privado, exigir un revisor depende del plan de GitHub: hay que confirmarlo antes de cambiar la visibilidad.
3. **Dos usuarios de base nuevos en PROD**, uno de solo lectura. No usar el token personal de Supabase, que alcanza a todos los proyectos.
4. **Ensayo completo en STG**, con un rechazo y con una migración que falle a propósito.
5. **Backup reciente comprobado** antes de la primera corrida real.

## Qué falta decidir

- Si se dispara solo al mergear a `main` o a mano. **Recomendación:** a mano durante los primeros tres releases.
