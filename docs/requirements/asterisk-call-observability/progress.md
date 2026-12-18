# Requirement Progress: Asterisk call observability utility

| Field | Value |
|---|---|
| Status | active |
| Last updated | 2026-12-18 |
| Current iteration | Politica de proyeccion Redis y lectura CDR por antiguedad |

## Current State

The integration is organized as a dependency-free Node CLI with separate AMI,
configuration, CDR reader, and coordinator modules. The user provided Asterisk
17.4.0, host `192.168.2.194`, port `5038`, and an AMI account. The secret is
intentionally not stored in source control. Protocol and CDR reader tests pass.
The current environment could not reach TCP `192.168.2.194:5038`, so the real
login and call-event smoke test must run from the user's local machine or a
network location allowed by the PBX firewall. CDR path, column mapping, and
the Asterisk-side network permission are still pending for an end-to-end test.
The selected storage policy is CDR as the original source, Redis for live state
and processed current/previous-month projections, and direct CSV reads for
older months. No Prisma call table is planned for this requirement.
The CDR reader supports monthly files such as `Master.csv-202607` through a
`CDR_CSV_PATTERN` and selects the newest matching file.

## Iterations

| Date | Iteration | Status | Evidence and deferred work |
|---|---|---|---|
| 2026-12-18 | Politica de proyeccion Redis y lectura CDR por antiguedad | documented | Decision accepted: AMI remains temporary live state; CDR remains original source; current and previous month use rebuildable Redis projections with company/tariff-aware keys; older months are read directly from CSV. |
| 2026-12-18 | Ingesta hibrida AMI/CDR y estado en vivo | verification-complete | AMI ahora puede publicar eventos a un cache Redis temporal; el monitor separa `Master.csv` activo del `Master.csv-YYYYMM` del mes actual y usa cursores independientes. Las pruebas Node y los checks de sintaxis pasan. La persistencia definitiva de llamadas y las tarifas por empresa quedan como siguiente limite porque no existen aun en el modelo Prisma. |
| 2026-10-07 | AMI local smoke test | started | Added a standalone AMI listener, protocol tests, local setup guide, and package command. CDR tailing remains deferred until its path and mapping are supplied. |
| 2026-10-07 | AMI local smoke test | active | `node --test scripts/asterisk/ami-protocol.test.mjs` passed 3/3. TCP probe to `192.168.2.194:5038` was unreachable from this environment; no AMI login was attempted. ESLint was unavailable because local dependencies are not installed/exposed. The package command now loads the user's existing `.env`. |
| 2026-10-14 | Estructura AMI + lector CDR | active | Separado el cliente AMI reutilizable y añadido lector CSV incremental con cursor persistente, tolerancia a registros incompletos, comillas, rotación/truncamiento y comandos `asterisk:cdr`/`asterisk:monitor`. Falta validar contra el archivo real de Asterisk. |
| 2026-10-14 | Estructura AMI + lector CDR | active | Verificación final: 7 pruebas Node pasan y los módulos nuevos superan `node --check`. El cursor local `.asterisk/` quedó excluido de Git. Falta la prueba con el CSV real y su mapping. |
| 2026-10-14 | Rotación mensual CDR | active | Añadido `CDR_CSV_PATTERN` para seleccionar `Master.csv-*`, cambiar al archivo mensual más reciente y persistir el cursor asociado a cada archivo. Verificación: 8 pruebas Node pasan. |
| 2026-10-14 | Mapping CDR estándar | active | Corregido el orden por defecto a las 18 columnas observadas: `accountcode,src,dst,dcontext,clid,channel,dstchannel,lastapp,lastdata,start,answer,end,duration,billsec,disposition,amaflags,uniqueid,userfield`. |
| 2026-10-14 | Interpretación billsec | active | Confirmado con una línea real que el CDR puede tener `NO ANSWER` y `billsec` distinto de cero cuando el canal de origen tiene `answer`; la salida ahora lo etiqueta como `billsec_asterisk` y muestra ambos canales, sin aplicar lógica de cobro. |
