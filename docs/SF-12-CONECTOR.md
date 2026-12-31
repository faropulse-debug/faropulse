# SF-12 · Conector para cualquier Excel o CSV

Diseño. Extiende `DataSourceContract` y el pipeline de `src/lib/upload/`; no los duplica. Las tablas actuales no se renombran.

## El recorrido

| Paso | Qué pasa | Dónde queda |
|---|---|---|
| 1. Recibir | El archivo original se guarda sin cambios | Storage privado y `import_loads` |
| 2. Entender | FARO sugiere qué es cada columna y el administrador confirma | `import_configs`, con versión |
| 3. Traducir | La configuración convierte cada fila al idioma FARO | `import_rows`, un borrador |
| 4. Comprobar | Vista previa con totales contra el origen. No toca las ventas | `import_loads.preview` |
| 5. Guardar | Todo o nada, por un solo punto de escritura | `sales_documents`, `sales_items`, `sales_payments` |

Estados de una carga: `recibida → sin_configurar | procesando → lista → guardada`, o `frenada` con el motivo y qué hacer. Solo `guardada` cambia los tableros. `upload_events` sigue siendo el registro de lo que pasó.

## Quién hace qué

- **El dueño** sube archivos, ve la vista previa y guarda. Son los `WRITE_ROLES` de hoy (`owner` y el heredado `super_admin`): este diseño no le da a nadie un permiso que no tenga.
- **El administrador de plataforma** confirma la configuración desde `/plataforma`. Para ver los ejemplos de las columnas necesita una sesión de soporte abierta para ese cliente, con motivo y visible para el dueño (SF-7). Confirma la configuración; no guarda ventas.
- **El local sale de la sesión**: `requireMembership()` lo valida y el servidor crea la carga. Los pasos siguientes usan el local de esa carga, nunca uno que mande el navegador o el archivo. Si el archivo trae una columna de sucursal con más de un valor, frena.

## a) Recibir

Vercel corta los pedidos en 4,5 MB, así que el archivo no pasa por la app:

1. El servidor valida el permiso, crea la carga y devuelve una dirección de subida firmada, de un solo uso, a `cargas/<org>/<local>/<carga>`. El nombre original se guarda como dato, no como ruta.
2. El navegador sube directo a Storage. El bucket es privado y sin políticas para usuarios: se lee solo desde el servidor.
3. El servidor comprueba tamaño, tipo real y huella SHA-256, y encola el trabajo. El original no se reemplaza nunca.

Límites: `.xlsx` y `.csv`, 50 MB y 200.000 filas. Se mide también el tamaño descomprimido. Se leen valores, no fórmulas. En CSV, separador y codificación se detectan y se confirman.

**La cola** es una tabla en Postgres, `import_jobs`, tomada con `FOR UPDATE SKIP LOCKED` y un plazo: si el proceso muere, otro la retoma. Cada tanda de filas se identifica por carga y número de fila, así repetirla no duplica. La primera versión arranca al terminar la subida y la pantalla la retoma si quedó a medias; `pg_cron` se suma con la primera API.

## b) Entender

Por cada columna: nombre, tres ejemplos reales, sugerencia y por qué. Una sugerencia nunca se aplica sola. No se puede confirmar sin responder:

| Pregunta | Por qué |
|---|---|
| Formato de fecha | `03/04` puede ser marzo o abril. Si los datos no lo resuelven, se dice |
| Decimales y miles | `1.234` puede ser mil o uno con algo |
| Impuestos incluidos | FARO guarda el total con impuestos. Sin ellos, hace falta una columna de impuesto; no se inventa una tasa |
| Qué es cada fila | Ticket, ítem, pago, o ticket repetido por ítem |
| Precio del ítem | Unitario o total de la línea, y si es antes o después del descuento |
| Cantidad | Unidades, kilos o litros |
| Descuentos | Importe o porcentaje, y si el total ya los tiene restados |
| Devoluciones y anulados | Signo negativo, tipo de comprobante o estado |
| Día comercial | Hora de corte. Una venta de la 1:30 es del día anterior si el corte es a las 6 |
| Zona horaria | La del archivo (local o UTC) y la del local |
| Qué identifica a un ticket | Una o más columnas. Si la numeración se reinicia, incluye fecha o punto de venta |

Se comprueba contra el archivo entero: si la identidad elegida junta tickets con datos distintos, no deja confirmar.

## c) Traducir

`import_configs`: local, origen, tipo de datos, versión, configuración (JSON validado), huella de las columnas, quién y cuándo confirmó. Una versión confirmada no se edita: un cambio crea otra, y las cargas viejas siguen apuntando a la suya.

Frena y pregunta, sin guardar nada, si:

- cambió la forma del archivo: aparece, desaparece o cambia de nombre cualquier columna, se use o no. Si no afecta lo que se usa, alcanza con confirmarlo, y queda en otra versión;
- aparece un valor sin traducción en canal, tipo de comprobante, estado o medio de pago. Un canal vacío también cuenta como desconocido;
- una fila no se puede leer. No hay porcentaje tolerado: cada fila se guarda o se descarta por una regla confirmada, y la vista previa dice cuántas y por qué.

En el código, `contractFromConfig(config)` devuelve un `DataSourceContract`, y el pipeline no distingue si vino de una configuración o de Maxirest.

## d) Comprobar y guardar

La vista previa muestra rango de fechas, tickets, ventas, devoluciones, descuentos, totales por canal, por día y por medio de pago, filas descartadas, y qué es nuevo, qué cambia y qué queda igual.

**Contra el origen:** quien carga escribe el total y la cantidad de tickets que muestra su caja. Si no coinciden al centavo, no se puede guardar. También se comparan entre sí ventas, ítems y pagos por ticket, y las diferencias se listan y se aceptan a propósito.

**Ítems o pagos sin su venta.** Se pueden cargar antes que las ventas, como hoy. Se guardan con su identidad y quedan unidos cuando llega la venta, en cualquier orden. Para eso, el archivo de ítems y el de pagos tienen que traer las mismas columnas que identifican al ticket en el de ventas: si falta alguna, la configuración no se puede confirmar. Mientras tanto la vista previa dice cuántos hay, y los tableros que necesitan las dos cosas dicen que faltan cargar las ventas.

**Todo o nada:** las filas ya están en `import_rows`. `commit_import(carga)` las pasa en una sola transacción, con candado por local, y registra el evento en la misma. Solo guarda si la vista previa es de esa carga, esa configuración y los datos actuales; si algo cambió, hay que verla de nuevo. El tiempo con 200.000 filas se mide en STG antes de fijar el límite.

**Volver a cargar no duplica:**

- **Identidad y contenido son dos cosas.** `sale_key` es la identidad: local + origen + clave confirmada, sin importes ni nada que se pueda corregir. El contenido se compara campo por campo con lo guardado, no por la huella: `ticket_hash` no incluye, por ejemplo, el canal. Si todo es igual, no hace nada; si algo cambió, reemplaza.
- **Se reemplaza solo lo que vino.** Una carga de ventas cambia ventas. Los ítems y los pagos de ese ticket quedan como estaban hasta que se cargue su archivo. La única excepción es la anulación.
- **La identidad de un origen no cambia.** Una versión nueva de la configuración no puede modificar qué identifica a un ticket. Si estaba mal elegida, hay que dar de alta otro origen, y rige la regla de dos orígenes de más abajo.
- **Una anulación explícita saca la venta.** Si el origen informa como anulado un ticket ya guardado, al guardar se quita con sus ítems y pagos. La vista previa muestra cuáles y cuánto restan.
- Cuando llegan ítems de un ticket, reemplazan a todos los ítems de ese ticket, y lo mismo los pagos: así dos cafés iguales no se confunden con un duplicado.
- **Una ausencia no es una anulación.** Un ticket que estaba y no viene en el archivo nuevo no se borra: se avisa.
- Si esos días ya tienen ventas de **otro origen**, frena: sumarlas contaría dos veces.

## e) Idioma FARO

Tipos en `src/lib/upload/faro.ts`. El dinero va en centavos enteros, para que las sumas sean exactas.

```ts
interface FaroSale {
  key: string                 // identidad confirmada
  number: string              // el número que ve la persona
  openedAt: string | null     // instante en UTC
  closedAt: string | null
  localTime: string | null    // HH:MM del local
  businessDay: string         // AAAA-MM-DD, ya con la hora de corte
  kind: 'venta' | 'devolucion'
  totalCents: number          // con impuestos y descuentos; negativo si es devolución
  discountCents: number | null
  channel: string
  covers: number | null
  waiter: string | null
  document: string | null
}
interface FaroItem {
  saleKey: string; line: number; name: string; category: string | null
  quantity: string            // decimal exacto: 0,350
  unit: 'unidad' | 'kg' | 'litro'
  listCents: number | null    // precio unitario ANTES de descuentos; null si la caja no lo trae
  totalCents: number          // lo cobrado por la línea
}
interface FaroPayment { saleKey: string; line: number; method: string; amountCents: number; tipCents: number | null }
```

`null` es "la caja no lo trae", y es distinto de 0. Las ventas abiertas no se guardan; se cuentan en la vista previa. Lo propio de una caja que no entra en estos tipos, como recargo, turno y subfamilia en Maxirest, viaja en `extra` y llega a su columna de siempre.

**Un solo punto de escritura.** `commit_import` es el único que escribe ventas, y reemplaza a `commit_upload` cuando Maxirest pase por acá. Traduce a las columnas actuales, que tienen significados heredados a respetar:

| Columna | Regla |
|---|---|
| `sales_documents.fecha_caja` | `businessDay`. Es la fecha de los tableros |
| `total` | Negativo en devoluciones: así las resta `documento_peso()` |
| `descuento` | **Porcentaje**, no importe: `documento_bruto()` lo usa así. Se calcula desde `discountCents` |
| `descuento_importe`, nueva | `discountCents`. Con un 100 % de descuento, el porcentaje no alcanza para saber cuánto valía. Vacía en Maxirest |
| `precio_unitario` | `listCents`. `documento_bruto()` arma el bruto con esta columna. Si la caja solo trae el precio ya descontado, queda vacío en todas las líneas del ticket y el bruto sale de `total` + `descuento_importe` |
| `tipo_zona` | El canal ya traducido |
| `comensales` | Vacío si la caja no lo trae |

Se agregan `load_id`, `source` y `sale_key` a `sales_documents` y `sales_items`, y `unidad` a `sales_items`. `sales_payments` es nueva, tiene las mismas columnas de origen y los mismos permisos de lectura que las ventas. Desde cualquier fila se llega a su carga, el archivo, la configuración y su versión. `formas_pago` se conserva.

**Funciones de los tableros que cambian**, en la misma entrega que las columnas:

- Las que unen ventas con ítems lo hacen hoy por número y fecha. Pasan a usar `sale_key`, y solo si está vacío, el criterio actual. Así, dos puntos de venta con el ticket 42 el mismo día no mezclan sus ítems.
- `documento_bruto()` usa, en este orden: los ítems con precio de lista, `total` + `descuento_importe`, y el porcentaje como hoy. Con las filas actuales da lo mismo que ahora, porque la columna nueva está vacía.
- **Toda función que suma cantidades** separa unidades, kilos y litros y no redondea: hoy son la de familias y la del detalle de descuentos, con sus pantallas y su exportación. Una prueba recorre las funciones que leen `cantidad`, para que no quede ninguna afuera.

## f) Cada tablero dice qué necesita

Cada widget declara sus datos, por ejemplo `['ventas', 'comensales']`. Una sola función informa qué trae cada local y desde cuándo, según sus cargas y configuración. Si falta algo, el widget muestra "Tu caja no informa comensales" o "Faltan cargar los ítems", nunca $0. Un cero solo aparece cuando el dato existe y vale cero.

## Maxirest por el mismo camino

Usa los mismos pasos con una configuración fija que llama a sus lectores actuales, y conserva sus huellas de contenido y su límite de 5 % de filas rechazadas, ahora a la vista. No pide configuración a quien ya lo usa, y los ítems se siguen pudiendo cargar solos.

**No se le inventa una identidad.** Sus archivos no traen una segura: el de ítems no informa punto de venta ni comprobante, y en STG hay claves de número, fecha, punto de venta y comprobante que se repiten en ventas distintas. Entonces conserva lo de hoy: `sale_key` queda vacía, la huella de contenido decide qué es una misma fila, y ventas e ítems se unen por número y fecha.

Lo que hoy pasa en silencio, ahora se ve. La vista previa compara campo por campo contra lo guardado y frena en dos casos, mostrando los tickets:

- **Posible corrección:** ya hay una venta con ese número, fecha, punto de venta y comprobante, y algún dato distinto. Hoy quedarían las dos, o se perdería el cambio de canal. El dueño elige, ticket por ticket o para todos: reemplaza a la anterior, o son dos ventas.
- **Ítems ambiguos:** dos ventas comparten número y fecha. Los números quedan como hoy, y la vista previa avisa que el detalle de descuentos de esos tickets puede mezclar ítems.

**Condición para cambiarlo:** con los mismos archivos, el camino viejo y el nuevo dan las mismas filas, campo por campo, las mismas huellas y los mismos resultados en todas las funciones de los tableros. Hasta entonces sigue el camino actual. Volver a cargar un archivo ya guardado por el camino viejo no cambia nada. La única diferencia es la del ticket corregido, solo si el dueño elige reemplazarlo, y tiene su propia prueba. Un canal vacío en Maxirest sigue siendo `APLICACIONES`, como hoy; la vista previa dice cuántos hubo.

## Sirve para una API

Una API cambia solo el paso 1: en vez de un archivo, trae registros de un período, que se guardan tal cual en Storage como el original. Entender, traducir, comprobar y guardar son iguales. El total de control lo da la propia API. Las claves de cada caja van en Supabase Vault y se leen solo desde el servidor.

**Comprobado contra Fudo** ([especificación](https://api.fu.do/v1alpha1/openapi.yml), leída el 31/12/2026; SF-16, sin construir):

| Fudo | En el contrato |
|---|---|
| `createdAt` y `closedAt` en UTC | `openedAt`, `closedAt`, y el día comercial con la zona del local |
| `saleState`: `IN-COURSE`, `CLOSED`, `CANCELED` | `CLOSED` se guarda; `CANCELED` quita la venta si ya estaba; `IN-COURSE` espera |
| `saleType`: `EAT-IN`, `TAKEAWAY` | `channel`, por la tabla de traducción |
| `items`: `price`, `quantity`, `canceled` | **No dice si `price` es unitario o total.** Se confirma con ventas reales antes de construir |
| `subitems` con su precio | Líneas propias. Tampoco dice si ya están incluidos en el ítem |
| `discounts`: `amount` o `percentage` | `discountCents` |
| `payments` con `canceled`; `tips` aparte | `FaroPayment`, sin los anulados |
| 500 por página, sin total | La cola guarda por dónde va; termina cuando no hay `links.next` |

## Orden de construcción

Cada parte es un PR a develop con su propia revisión:

1. Idioma FARO, `contractFromConfig` y lectura de Excel y CSV. Sin base.
2. Tablas, Storage, cola, `commit_import` y las funciones de los tableros que cambian.
3. Pantallas: subir y vista previa; confirmar la configuración en `/plataforma`.
4. Maxirest por el camino nuevo, con la comparación completa.
5. Qué datos necesita cada tablero.
6. Prueba a ciegas con CajaDemo, en STG.

## Fuera de esta entrega

Construir la API de Fudo, borrar cargas o archivos (SF-15), deshacer una carga guardada y archivos `.xls` viejos.
