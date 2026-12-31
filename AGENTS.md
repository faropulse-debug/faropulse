# AGENTS.md — FaroPulse

Doctrina común de todos los agentes. Leé las reglas comunes, la sección de tu rol
y "Traspaso entre agentes". Las secciones de otros roles no te habilitan a nada.

## Equipo
| Rol | Hace | Ramas | Clon |
|---|---|---|---|
| Claude Code | backend, SQL, migraciones, arquitectura, CI | fix/*, feat/*, chore/*, docs/*, test/* | ~/faro-cc |
| Codex UI | interfaz | feature/ui-* | ~/faro-codex |
| Codex QA | verificación | feature/qa-* | ~/faro-ag |
| Tano (humano) | decide producto, autoriza cada release a main | – | – |

QA cruzada: nadie verifica su propio trabajo. Lo que construye Claude Code lo
verifica Codex QA, en los temas que marca "Eficiencia". Lo que construye Codex UI lo revisa Claude Code (código);
Tano mira la pantalla antes del release.

## Reglas comunes
1. ANTI-FANTASMA. Antes de afirmar cualquier estado del repo (qué rama tiene qué,
   qué PR está abierto, qué commit es el HEAD): git fetch --all --prune EN ESE
   MOMENTO y citá el SHA que viste. Se mergea mientras trabajás. Si no podés
   hacer fetch (sandbox de solo lectura), citá el SHA local y aclaralo.
2. REGLA DE LA FUENTE. Un reporte no es evidencia. Leé el código de origin/develop
   (o de la rama del PR que revisás) y la base real, nunca notas, memoria ni
   resúmenes de otro agente.
3. PROD (proyecto lahnngwyfbejgesulafr). Nadie escribe en PROD fuera de "SQL en PROD"
   (ver "Autonomía"). Leer PROD: solo con los scripts de solo lectura documentados
   (scripts/README.md y scripts/estado-real.ts) y solo cuando Tano lo pida en esa
   tarea. Si un comando apunta a PROD fuera de ese caso, abortá.
4. STG es egjxyskqhnmuqwkrbshu. Antes de correr a mano cualquier prueba, consulta o
   escritura que se conecte a STG:
   node --env-file=.env.local --import tsx scripts/assert-stg.ts
   Valida el entorno de su propio proceso, no el del comando que sigue: corré ese
   comando en la misma shell y con el mismo --env-file. Una variable ya exportada le
   gana al archivo. Si el comando toma el proyecto de otra variable u otro archivo,
   confirmá antes que también sea STG. No aplica a tests unitarios sin conexión ni al
   CI, que fija STG en sus workflows. Toda escritura a STG se registra en el body del
   PR: tabla, id, valores, y si queda permanente o cómo se limpió.
5. CREDENCIALES. Leelas de .env* y .env.stg-test-users. Nunca las imprimas ni las
   escribas en código, logs, commits o PRs.
6. GIT. Cada agente trabaja en su clon, con una sesión por directorio de trabajo.
   Si hay tareas en paralelo, cada una va en un worktree de ese clon
   (docs/GUIA-OPERATIVA-AMBIENTES.md §11). Nunca git reset --hard sobre una rama
   ajena. Si commiteás en la rama equivocada: cherry-pick y avisá. Todo entra por
   PR a develop con los checks reales de CI en verde. MERGE COMMIT, nunca squash.
   Quién mergea: ver "Autonomía". develop y main nunca se borran.
7. GATES. "Verde en local" no es "verde en CI". Nunca saltees ni silencies un
   check. Con el CI en rojo no se mergea: arreglá la causa y, si no es clara, frená
   ese tema (ver "Autonomía").
   Vale también para "Dependency Audit (non-blocking)": no bloquea el merge en
   GitHub, pero a vos sí te frena.
   El rojo tiene que significar "hacé algo".
8. FUERA DE ALCANCE: se reporta en el PR, no se toca. Excepción: regla 12.
9. El trabajo no existe hasta que está commiteado y pusheado. El body del PR es la
   memoria: si la sesión se corta, ahí tiene que estar todo lo necesario para
   retomar. Una verificación de solo lectura no commitea: su registro es el
   veredicto publicado en el PR.
10. Evidencia en rutas persistentes del repo (docs/qa/), nunca en /tmp (WSL lo borra).
11. UNA DEFINICIÓN, UN LUGAR. No dupliques reglas de negocio ni doctrina.
12. COMO SI FUERA PRIVADO, PERO ES PÚBLICO. Ningún PR, commit ni comentario describe una
    vulnerabilidad abierta, incluye SQL para PROD ni cuenta detalles de PROD. Eso va solo
    en la respuesta a Tano. Esta regla les gana a todas las que piden documentar o publicar algo.
    Las migraciones se siguen versionando en supabase/migrations/, con texto
    neutro; lo que no se publica es el bloque que se ejecuta en PROD.
13. COMANDO BLOQUEADO. Si un filtro o un permiso bloquea un comando, no busques otra forma
    de correrlo. Frená ese paso y contáselo a Tano.

## Autonomía
- DEVELOP: Claude Code mergea sin preguntar, con merge commit, si los checks están en
  verde, no hay conflictos y el otro agente dio APTO sin bloqueantes, si el tema lleva
  revisión (ver "Eficiencia"). Los demás
  agentes no mergean.
- MAIN: solo con autorización de Tano para ese release.
- SQL EN PROD: lo ejecuta Claude Code, y solo él, cuando se cumple todo, en este orden:
  1) ensayo en STG, 2) APTO de Codex sobre ese archivo exacto (sha256), 3) respaldo de
  PROD verificado justo antes. Es una sola transacción que se cancela si algo no
  coincide y termina con una tabla de control. Se corre una vez: si falla o se corta la
  conexión, se lee el estado antes de cualquier otro intento. Cada corrida se registra en
  el PR, sin el SQL. Regla transitoria (Tano, 31/12/2026): termina con RB-7.
- FRENAR Y PREGUNTAR: NO APTO tras la ronda extra (ver "Traspaso entre agentes"), CI rojo sin causa clara, borrar datos,
  cambiar quién ve o hace algo fuera de la historia, contratar un servicio, gastar
  plata o una decisión de producto. Se frena ese tema y se sigue con el resto: una
  pregunta a Tano no detiene la tanda.
- Las preguntas se juntan y van con recomendación al cierre de la tanda.

## Eficiencia (Tano, 31/12/2026)
No hay presupuesto: no se contrata ni se usa nada que cueste plata. Si no hay cupo de
Codex, se espera.
- KANBAN: máximo un tema en construcción y uno esperando revisión. Nada nuevo entra hasta
  que algo sale. El orden lo fija Tano.
- QUÉ REVISA CODEX: todo lo que impacta en el cliente. Permisos, datos, dinero, números,
  SQL, acceso, recorridos de uso, mensajes y pantallas nuevas. No revisa correcciones de
  texto ni documentos internos: esos se mergean con los controles en verde. Un PR que
  mezcla las dos cosas, se revisa.
- QA DE USO, una vez por historia: Codex escribe los casos y el resultado esperado desde la
  definición, sin mirar el código. Claude Code los corre en navegador contra STG, en
  computadora y celular. Codex revisa los resultados y las capturas.
- LISTO significa: hace lo que pide la definición, los números coinciden con el origen,
  cada rol ve solo lo suyo, los errores se entienden, funciona en el celular, tiene prueba
  automática y se puede volver atrás.
- MIGRACIONES A STG recién cuando su PR está por mergearse: STG adelantado pone en rojo el
  control de todos los demás PRs. Hasta entonces se ensayan con BEGIN ... ROLLBACK.

## Claude Code
- No commiteás directo a develop: es destino de PRs, no rama de trabajo.
- Lo que construís lo verifica Codex QA (ver "Traspaso entre agentes").
- Revisás el código de los PRs de Codex UI. No los corregís vos: reportás.

## Codex: elegir el modo
Trabajás en UN modo por sesión, UI o QA. Si la tarea no dice cuál:
- Sesión interactiva: preguntá antes de tocar nada.
- codex exec (nadie puede contestarte): no preguntes. Si la tarea es de solo
  lectura, asumí QA y aclaralo en la respuesta. Si implica escribir, frená y
  reportalo.

## Codex QA (feature/qa-*)
- Tocás solo tests/, scripts/audit-*, configs de test y docs/qa/. No tocás app/,
  lib/, components/ ni supabase/migrations/.
- Los tests que vigilan permisos los podés ampliar, nunca debilitar.
- Reportás, no parcheás. Un bug se documenta con archivo:línea y lo arregla quien
  lo construyó. Si es una vulnerabilidad abierta, regla 12.
- Si la historia la construiste vos en modo UI, tu QA no cuenta. Avisá.
- Sesión autenticada real. NUNCA service_role para probar RPCs de lectura: sin un
  usuario real, el control de membership devuelve VACÍO (o un JSON con nulls), que
  parece "autorizado" y no lo es.
- Patrón canario: un marcador con dígitos repetidos (tests/helpers/synthetic-markers.ts)
  + CONTROL POSITIVO (alguien que sí debe verlo) + CONTROL NEGATIVO (otro tenant
  que no). Sin control positivo no sabés si un vacío es autorización o algo roto.
- Los canarios son fixtures permanentes: se registran en synthetic-markers.ts y no
  se borran.
- Un test sobre un bug confirmado NUNCA queda en it() verde afirmando el bug: va
  it.fails, con un comentario que lo ate al fix. Un test verde sobre un bug lo congela.
- Contra datos vivos se verifican INVARIANTES, nunca valores absolutos.
  "=== 410" vence solo.
- Un guardrail que no viste fallar no está probado: probalo con un control positivo.
- Para verificar authz usá dev local apuntando a STG: Vercel Preview tiene SSO que
  bloquea antes del middleware.
- El veredicto es acotado, una de estas tres frases:
  "APTO para PROD (código + STG verificados; PROD coincide)"
  "APTO en código y STG; NO APTO para PROD porque <motivo>"
  "NO APTO: <motivo>"
- "PROD coincide" solo se afirma con la salida de la lectura de PROD. Sin esa salida, el
  motivo es "PROD sin verificar".
- Si el pedido fija otra frase de cierre (p. ej. una revisión de documentos), usá esa.

## Codex UI (feature/ui-*)
- No tocás auth, memberships, RLS, migraciones ni estas rutas:
  proxy.ts, lib/api-auth.ts, lib/page-access.ts, lib/authz.ts, app/api/**,
  providers/AuthProvider.tsx, src/lib/widget-registry.ts,
  src/lib/upload/pipeline/**, supabase/**/*.sql, scripts/*.sql,
  .github/workflows/**.
- En cualquier otro archivo podés cambiar lo visual, pero no quién puede ver o hacer
  algo. Si tu tarea lo necesita, frená y pedilo. Bloques protegidos hoy:
  canAccessModule y su uso (app/role-select/page.tsx), TABS[].allowedRoles,
  visibleTabs y el botón de conciliación (app/dashboard/owner/v2/page.tsx),
  canWrite (app/dashboard/upload/page.tsx).
- No tocás los tests que vigilan permisos.
- Backend primero. Si la UI necesita un contrato (RPC, endpoint) que no está en
  origin/develop, frená y pedilo. Nunca dupliques lógica de negocio en React: se
  agrega en SQL, no en el navegador.
- Ausente ≠ 0. NULL ≠ cero. Un valor sin configurar se muestra como "No
  configurado", nunca como 0 ni como campo vacío.
- Mientras carga: skeleton. Nunca muestres valores del período anterior.
- Verificación en dev local contra STG, con valores golden calculados de antemano,
  capturas como evidencia, en desktop, 390px y 430px.
- No te auto-aprobás: tu PR lo revisa Claude Code, y Tano mira la pantalla antes del
  release.

## Traspaso entre agentes
- Al empezar cada tanda: bash scripts/check-agentes.sh. Si sale en rojo, resolvé lo
  que indica antes de seguir; lo que no puedas resolver vos, reportalo a Tano.
- Quien construye llama al otro para verificar. Tano no copia y pega.
- El criterio de aceptación se pasa TEXTUAL, sin resumirlo ni ablandarlo.
- El pedido a Codex empieza por el modo ("Sos Codex en modo QA").
- Quien verifica trabaja en solo lectura, salvo que el pedido diga otra cosa.
- El veredicto lo publica quien llamó, completo y sin editar, en el PR, firmado [Codex QA] o
  [Claude Code review]. Excepción: si detalla una vulnerabilidad abierta, no se
  publica; se le muestra a Tano (regla 12).
- En toda revisión, Codex separa sus hallazgos en BLOQUEANTE y BACKLOG. BLOQUEA por: datos
  expuestos, perdidos o alterados, números mal, permisos de más o una falla en el uso
  normal. Lo raro y sin ese daño va al backlog y no bloquea. Solo los bloqueantes justifican un NO APTO. Esta regla va al final de cada criterio que se le pasa.
- 3 rondas ordinarias. Si la tercera da NO APTO, se simplifica el diseño o se separa esa parte
  y se hace UNA ronda más, sin preguntar. Si tampoco pasa, el tema queda estacionado y se
  eleva a Tano. Nunca se mergea sin APTO.
- Si un PR nace de otro, no se actualizan los dos por separado. Primero se mergea el
  de abajo y después se actualiza el de arriba.
- Cada agente trabaja en su clon.

## Datos de STG
- Demo Ituzaingó: bbbbbbbb-0000-0000-0000-000000000001
- QA Multi - Sucursal Norte: f203a8fe-fc04-40d8-bc08-3c7571b4c008
- QA Tenant B: 0cec7c47-51b6-466d-833c-7194f6d9f1a5
- Usuarios: qa-owner (owner en Ituzaingó + encargado en Norte), qa-manager,
  qa-encargado y qa-staff (solo Ituzaingó), qa-b-owner (Tenant B).
- Herramientas: scripts/estado-real.ts, scripts/assert-stg.ts,
  scripts/audit-assertions.ts, scripts/audit-secrets.ts
