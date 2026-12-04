# ContaGest y Control Hípico — estado técnico y traspaso a la próxima IA
**Corte verificable:** 2026-12-04 (UTC; consulta a GitHub realizada durante esta sesión).  
**Repo ERP:** https://github.com/adelvisMartin/ContaGest  
**Baseline consultada:** main = 1d69c8cc1da5545b6633ad56c5d18d7e882bb0d2.  
**Repo Hípico separado:** https://github.com/adelvisMartin/control-hipico (PRIVADO).  
**Owner de alcance:** https://github.com/adelvisMartin/ContaGest/issues/1391 y https://github.com/adelvisMartin/ContaGest/issues/1394.  
**Naturaleza:** documento de handoff y navegación, NO release note, matriz de certificación aprobada ni fuente superior al código/AGENTS.md/issue.

> ATENCIÓN: Este SHA, las listas de PR, las cifras y los fallos son una fotografía del 04-12-2026. En cada sesión nueva, obtener MAIN/HEAD, PR, claims, issues, workflows y despliegue vigentes. Nunca convertir un PASS anterior, merge o checklist histórico en PASS del nuevo SHA.

## 1. Resumen ejecutivo y semáforo

- **Integrado en código (VERIFIED, existencia en GitHub):** ContaGest es un ERP multi-tenant venezolano con core de identidad/RBAC, cuentas, ventas/compras, inventario, bancos, impuestos/FX, servicios/precios, importaciones y verticales (Gym, Dental, Vet, Care). Hay implementaciones y pruebas de fuente en main; **su existencia no demuestra paridad funcional o certificación final**.
- **Pendiente funcional (BLOCKED / NOT VERIFIED como entrega global):** issue maestro #1391 **OPEN**, con 76 casillas sin marcar en 13 apartados A–M. Es una lista consolidada de capacidades por completar, conectar o certificar; NO significa que 76 capacidades estén ausentes del código. El texto de los antiguos ~103 tickets sigue como especificación detallada. Cierres de esos issues eran administrativos.
- **Separación Hípico (PARTIAL/BLOCK_MAIN):** issue #1394 **OPEN**. Repo privado creado. PR #1 allí MERGED; PR #2 allí DRAFT y OPEN, con un check snapshot-integrity SUCCESS, no prueba de servidor, BD, seguridad real, Android ni entorno. En ContaGest, PR #1397 y #1398 ya están MERGED.
- **Seguridad de archivos (INTEGRATED, CERTIFICATION INCOMPLETE):** PR #1392 y #1396 MERGED: scanner ClamAV privado INSTREAM/fail-closed, límites, validación XLSX/PDF y controles de ingestión. Hay pruebas aisladas y CI parciales asociadas a SHA históricos, pero es imprescindible comprobar ClamAV real y cobertura de todos los orígenes en el deployment actual, EICAR, A↔B, cero escrituras y rescaneo de históricos.
- **CI vigente del main consultado (NOT GREEN):** workflows programados en el mismo main fallan o se omiten. Un workflow Actions Recovery SUCCESS no valida la aplicación. No declarar release GO ni cerrar #1391/#1394 con los datos disponibles.
- **PR actualmente abierto en ContaGest:** #1399, dependabot npm-minor-patch (3 actualizaciones), no fusionado. Revisar el diff, gate y compatibilidad antes de procesarlo.

Estados válidos: VERIFIED (GitHub/código o prueba vista), REPORTED (chat previo no certificado), INFERRED (hipótesis explícita), NOT VERIFIED (falta prueba), BLOCKED (falta acceso/infraestructura/autoridad). Para gates: PASS, FAIL, BLOCKED, NOT_EXECUTED, SIEMPRE con SHA, fecha y link al run.

## 2. Fuentes, límites y jerarquía

1. Instrucción actual y criterios del issue asignado.
2. AGENTS.md, .agents/TICKET_EXECUTION_POLICY.md, docs/PROJECT_START_HERE.md, docs/hipico/AGENTS.md, contratos y skills obligatorias.
3. Código REAL en HEAD, migraciones Prisma/SQL, configuración, permisos RBAC/RLS, llamadas reales y pruebas reproducibles.
4. GitHub Actions: logs, artifacts, job/step y SHA exactos; deployment origen y buildCommit.
5. Documentación/ADR y solo después información de chats anteriores, que es contexto histórico, no una fuente de PASS.

**Método usado para este handoff:** consulta de GitHub (main, PR, issues, código, workflows, repo Hípico) y recuperación de conversaciones pasadas disponible en ChatGPT. No existe un export exhaustivo verificable de TODAS las conversaciones ni acceso a todas las ejecuciones antiguas; las notas históricas seleccionadas abajo son REPORTED cuando no se comprueban en GitHub. No se accedió a secretos, bases de producción, historial médico, sesiones de WhatsApp ni datos de clientes. El checkout completo del repo no se pudo clonar aquí por DNS, por lo que no se ejecutaron npm ci/lint/typecheck/build/PG/Playwright en esta sesión.

## 3. Estado vivo de repositorios, issues y PR

| Recurso | Situación comprobada el 04-12 | Acción |
| --- | --- | --- |
| ContaGest main | 1d69c8cc1da5545b6633ad56c5d18d7e882bb0d2 | Refrescar antes de trabajar; no operar con esta foto como HEAD perpetuo |
| ContaGest #1391 | OPEN | Único owner de los pendientes funcionales, sin cerrar hasta DoD por recorridos |
| ContaGest #1394 | OPEN | Corte seguro de Hípico, sin tocar BD productiva |
| ContaGest PR #1392 | MERGED 2026-11-20, head 84f4a72b72c5de53d955cd5165a788c090527a4b | No reimplementar puente catálogo-servicios/precios ni scanner inicial |
| ContaGest PR #1396 | MERGED 2026-11-27, head 753e66ed8fd27d48f0ee21cdd9e2ab1323bbe02a | No repetir parser ClamAV/guardas; diagnosticar huecos reales |
| ContaGest PR #1397 | MERGED 2026-11-27, head 052814e7408dc1653ce8290702e1e80045c62405 | Inventario/estaging seguro #1394 existe en repo origen |
| ContaGest PR #1398 | MERGED 2026-11-27, head 4b4f4497b582d063c0bd1e862ea6e015311b09f6 | Workflow canónico PG17 Hípico ya registrado; revisar resultados |
| ContaGest PR #1399 | OPEN, head 57c19499835c244dcff4df4b4ab12941d6a8c5d1 | Dependencias pendientes; comprobar checks y regresiones |
| control-hipico main | 2896c30aa76eca343c81c27ea943da43c39cd98a | Repo privado independiente; no asumir listo para deploy |
| control-hipico PR #1 | MERGED 2026-11-26 | Extracción inicial PWA/Android, validar parity y no borrar origen |
| control-hipico PR #2 | OPEN DRAFT, head 571761c14d46b6a8d6ce550a03bda0229accfcc2 | 150 archivos adicionales (253 originales acumulados según PR), 1 check snapshot-integrity SUCCESS. No merge hasta completar dependencias/server/auth/RLS/PG/Bridge/CI/E2E/restore |

Ver: [PR #1392](https://github.com/adelvisMartin/ContaGest/pull/1392), [PR #1396](https://github.com/adelvisMartin/ContaGest/pull/1396), [PR #1397](https://github.com/adelvisMartin/ContaGest/pull/1397), [PR #1398](https://github.com/adelvisMartin/ContaGest/pull/1398), [PR #1399](https://github.com/adelvisMartin/ContaGest/pull/1399), [Hípico PR #1](https://github.com/adelvisMartin/control-hipico/pull/1), [Hípico PR #2](https://github.com/adelvisMartin/control-hipico/pull/2).

## 4. CI/CD y verificación real: bloqueos priorizados

**EVIDENCIA del main exacto 1d69c8c:** las siguientes ejecuciones programadas están COMPLETED / FAILURE. El estado FAIL de un workflow no acredita por sí solo causa raíz del producto: leer logs completos del run y comparar expected/received antes de tocar código.

| Nivel | Workflow / run / fecha UTC | Resultado observado | Próxima comprobación |
| --- | --- | --- | --- |
| P0 | [Hípico Production Gates v290, run 47349534667](https://github.com/adelvisMartin/ContaGest/actions/runs/47349534667), 04-12 14:01 | FAIL en browser-matrix Chromium/Firefox/WebKit; postgres-e2e, security, release-report y otras etapas SKIPPED | Abrir logs de job paso Run browser matrix project; distinguir runner/proveedor, error de entorno y fallo real |
| P0 | [Conciliación bancaria v237, run 47277489663](https://github.com/adelvisMartin/ContaGest/actions/runs/47277489663), 04-12 05:56 | FAIL en acceptance paso Lint and type contracts y matriz de tres navegadores | Leer salida TypeScript exacta y logs de browser; reparar causa sin skips; repetir por SHA |
| P1 | [Accessibility WCAG22, run 47060855815](https://github.com/adelvisMartin/ContaGest/actions/runs/47060855815), 03-12 07:47 | FAIL en WCAG 2.2 automated baseline | Identificar ruta, regla y selector; verificar contraste, foco y teclado |
| P1 | [ERP Cross-browser 63/75, run 47060781630](https://github.com/adelvisMartin/ContaGest/actions/runs/47060781630), 03-12 07:47 | FAIL; browser matrix | Separar errores de runtime, datos de test y UI real; Chromium como gate PR |
| P1 | [Hípico Browser Matrix, run 47064071183](https://github.com/adelvisMartin/ContaGest/actions/runs/47064071183), 03-12 08:09 | FAIL en los 3 navegadores | Priorizar LAB/aislamiento de DOM y artefactos |
| P1 | [Hípico Provider Live Probe, run 47097449438](https://github.com/adelvisMartin/ContaGest/actions/runs/47097449438), 03-12 | FAIL | Investigar disponibilidad externa aparte de calidad de código |
| Info | [Actions Recovery, run 47293226484](https://github.com/adelvisMartin/ContaGest/actions/runs/47293226484), 04-12 07:56 | SUCCESS | Evidencia exclusiva de ese workflow, NO de backend/E2E/release |
| Info | Seguridad DB y recuperación, varias ejecuciones 02–04-12 | SKIPPED | No marcar PASS ni asumir PostgreSQL real ejecutado |

El endpoint de checks del main reportó 162 resultados; esta sesión inspeccionó una página de 100 y runs seleccionados, no un censo exhaustivo de todos los jobs. No confundir fallo de jobs programados con required PR checks del próximo SHA. La causa específica de cada fallo sigue NOT VERIFIED hasta obtener log/artefacto, test/línea y expected/received.

**Regla de publicación:** no aprobar un PR de código ni declarar DONE por mergeable=true, por una prueba aislada, por mocks, por un run del SHA anterior, ni por checks skipped. PostgreSQL desechable; ninguna base compartida dev/prod; limpieza incluso ante fallo. Respetar el lockfile del repo: este monorepo usa npm y package-lock.json/npm ci; no introducir pnpm sin migración aprobada del proyecto.

### Incidente reproducido por CI durante el PR documental #1400 (04-12, SHA original 29b7564473488531adbcb20136ea058fcc40936b)

**VERIFIED, no inferencia:** [workflow validate run 47356071594](https://github.com/adelvisMartin/ContaGest/actions/runs/47356071594), job 145120812150, paso Characterization and contract tests, FAIL. En tests/crm_client_preflight_v760.test.mjs:94–111 el caso *compiled-backend asset copy includes every declared CRM ESM dependency and preserves bytes* falló exactamente con AssertionError / deepStrictEqual en línea 111. Expected: 8 assets definidos en el test. Actual: 9 assets declarados en backend/scripts/copy-runtime-assets.mjs. El asset adicional existente es src/modules/imports/delimitedImportParser.mjs. El PR #1400 solo modificó archivos .md, de modo que esta desincronización es anterior a la edición documental.

**Siguiente acción mínima propuesta, NO ejecutada:** confirmar el archivo original y la dependencia del parser, alinear el fixture de prueba con el manifiesto real (sin retirar el asset ni debilitar la aserción de igualdad/copia de bytes), correr ese test, npm run lint/build y el gate completo en un PR de código independiente; jamás editar la suite solo para lograr verde si la declaración real resulta incorrecta. Etiquetar este incidente con su SHA, test/línea/expected/actual, y no atribuirle falsamente un error de documentación. Los pasos de browser/WCAG de ese PR requerían lectura de resultados finalizados por separado.

## 5. Mapa de arquitectura y owners (leer código antes de editar)

| Dominio | Propiedad en repositorio | Contratos/invariantes |
| --- | --- | --- |
| Entrada API y autorización | backend/src/app.ts; backend/src/modules/route-manifest.ts; backend/src/shared/middleware/ | Ruta→sesión/tenant→permiso→validación→servicio; CSRF/cookies, RLS y A↔B |
| Persistencia | backend/prisma/schema.prisma; backend/prisma/migrations/; backend/src/database/; ops/database/ | PostgreSQL/Supabase existente, migraciones solo forward, datos no productivos en QA |
| Precios y catálogo | backend/src/modules/pricing/; backend/src/modules/service-catalog/; frontend/src/pages/PriceBooksPage.js | Servicios y Product usan política comercial compartida; moneda, vigencia, sede, FX, snapshot al emitir |
| Ventas/compras/POS | backend/src/modules/sales/; purchases/; pos/; frontend/src/pages/ | Una autoridad fiscal y contable, stock/ledger/saldos, reversos y conciliación |
| Contabilidad y bancos | backend/src/modules/accounting/; fiscal/; currency/; bank-reconciliation/; payables/ | Decimal, idempotencia, RIF, períodos cerrados, posted immutable y FX |
| Importaciones y archivos | backend/src/modules/imports/; media/; payables/; backend/src/shared/security/external-file-scan.ts; frontend/src/services/dataImportService.js | Verificar bytes antes de aceptar, fail-closed, no inline activo, SHA, autorización y cero efectos |
| Gym, Dental, Vet, Care | backend/src/modules/verticals/; frontend/src/pages/; qa/ | Entitlements/agenda/inventario/contabilidad compartidos, permisos por paciente/socio/tutor |
| UI y temas | frontend/src/app.js; frontend/src/styles/; componentes UI; qa/ | Dueños CSS canónicos de AGENTS.md, 360/390/430/768/1024/1440, light/dark, teclado/foco/contrast |
| Hípico origen | backend/src/modules/hipico/; hipico-bot/; products/hipico-control/; docs/hipico/ | LAB aislado; SOURCE NO AUTO READ/SEND; no autoridad monetaria derivada de mensajería |
| Hípico destino | repo privado control-hipico, PR #1/#2 | Fijar paridad blobs y rutas, un solo escritor, conexión BD estable durante QA; cutover reversible |
| Agentes | AGENTS.md; .agents/context/; .agents/skills/; scripts/agent-ticket-router.mjs | Orquestador único; no agentes paralelos sin claim; evidence SHA |

Decisiones estructurales: **FREE-FIRST / costo obligatorio 0 USD mientras no genere ingresos**; estudiar OSS sin copiar código con licencias incompatibles; evitar servicios nuevos de pago obligatorio; reutilizar authorities existentes; mantener Multi-tenant, SQL/FX/ledger único; no introducir otra UI/CSS global; Hípico no va a Google Play, ContaGest Android sí está en alcance.

## 6. Matriz de pendientes por dominio del issue #1391

**Cómo leerla:** cada punto es un GAP DE ACEPTACIÓN POR CERRAR o revisión para demostrar capacidad, NO afirmación de ausencia absoluta. En cada fase inspeccionar tests/servicio/BD y marcar IMPLEMENTED + VERIFIED solo al correr el recorrido por SHA. El issue conserva 76 casillas abiertas y el detalle específico.

| Prioridad | Apartado / owners históricos | Trabajo próximo comprobable | Criterio de cierre |
| --- | --- | --- | --- |
| P0 | A — identidad, tenants, sedes, contratos #851/#857/#652/#850 | Verificar join tenant/sede por todas las APIs; permisos, usuarios revocados, errors, sesiones, rutas/API client | E2E A↔B, rol revocado, E2E y tests PG17 |
| P0 | A — precios, catálogo, beneficios, agenda y outbox #849/#852/#856/#848/#853/#854 | Completar flujo servicio→precio autorizado→cotización/booking→consumo/reembolso→documento; validar sedes y jobs idempotentes | Snapshot de precio/FX/impuesto y ledgers; no doble consumo |
| P0 | B — ventas, entregas, POS, inventario #753–#756/#763/#765 | Cerrar quote→order→reserve→deliver partial→invoice→payment/return; lotes FEFO y estados; transacciones concurrentes | Stock, fiscal, AR, ledger y UI reconciliados |
| P0 | C — procurement, AP/AR, bancos #757/#744/#743 | Orden→recepción→factura→subledger→pago, banco CSV/OFX/CAMT, matching 1:1 y N:N, reversos | Montos/FX/aging/ledger, tolerancias, auditoría |
| P0 | D — fiscal Venezuela #637/#717/#751/#774–#785 | RIF/plan cuentas, regla versionada y fuente legal; IVA, RET IVA, ISLR, IGTF, municipales, nómina/parafiscales, libros/cierres | Normas legales primarias fechadas + snapshots + asientos balanceados + PG17 |
| P0 | E y M — ingestión/retención/antimalware #770/#658/#1313/#1391 | Asegurar que TODOS los caminos suben bytes originales y reciben veredicto; examinar /imports/preview-file y XLSX vs API JSON directa; ClamAV real; históricos y egress | Cero writes para EICAR/scanner caído; A↔B; archivo vs checksum; lifecycle/quarantine |
| P1 | F — Gym #709/#746/#787/#789/#792–#799 | Membership→clase→check-in→pago→entitlement; workout offline→sync/conflict→metrics→nutrición→equipos | Historial/snapshots coherentes, entitlements y tenant/usuario |
| P1 | G — Dental #710/#747/#800–#809 | Agenda/sillón→paciente→odontograma longitudinal→plan→consentimiento→procedimiento→factura/abono→portal | Firma, versiones, privacidad, ACL de adjuntos y errores |
| P1 | H — Vet #711/#748/#810–#820 | Tutor/mascota→triage→vacuna/lote→lab/cirugía/kennel→alta→pago/portal | Trazabilidad del lote, paciente/tenancy, negaciones |
| P1 | I — Care #712/#750/#822–#832 | Expediente→agenda→encuentro→lab/imágenes→prescripción/stock→hospitalización→pago/portal | Enmiendas, consentimientos, RBAC/PII, ledger |
| P1 | B, E — CRM, proyectos, portales, activos, BI #760/#761/#745/#759/#771 | Lead→quote, tareas/horas→billing, depreciación, indicadores con drill-down | Referencias reales, no prototipos ni datos sintéticos productivos |
| P1 | J — Android y portales #1360–#1364 | AAB firmada, identidad/Keystore, sesiones/revocación, permisos, proveedor; portal por propietario | QA móvil física, build firmado, políticas Google Play (solo ERP) |
| P0 | K — Hípico #837/#839/#1010/#1011/#119/#120/#842 | Consulta LAB real, jornadas, reportes, remates con autoridad financiera, PWA/APK, SOURCE NO-SEND, restore y soak | 24–72 h y QA físico reales, backup restaurado, SHA único, política SOURCE |
| P1 | L — UX/arquitectura/release #720/#773/#840/#841/#1293/#1294 | Visual de 60 vistas, performance, a11y, depurar adapters y duplicación sin nuevos owners CSS | Navegador Chromium gate; Firefox/WebKit matriz; medidas reales y diff |

**Primera brecha transversal a investigar:** el puente de precios de servicios existe en main (backend/src/modules/pricing/pricing.service.ts valida ServiceDefinition activa y sede), pero verificar de extremo a extremo que facturas y líneas de venta documenten target tipo servicio y snapshot autoritativo; no inferirlo del selector UI. Los modelos Prisma y rutas de ventas deben consultarse antes de modificar migraciones.

**Importación:** en el historial de #1396 se reportó /imports/preview-file para JSON/CSV/TSV/TXT con hash del archivo original. Revisar el código, cobertura de XLSX y llamadas alternativas de /imports/preview; el preflight del navegador NO sustituye la verificación server-side del origen, sobre todo si otro cliente llama directamente API con filas JSON.

## 7. Seguridad y antimalware — lo que existe y lo que no puede declararse seguro

**VERIFIED en fuente main:** backend/src/shared/security/external-file-scan.ts usa loopback 127.0.0.1:3310, INSTREAM de ClamAV, veredicto OK exacto con NUL al EOF, rechazo de respuestas desconocidas o desconexión, 15 MiB máximo, timeout y cuatro escaneos activos como tope **por proceso**, no global distribuido. Puertas asociadas: media, adjuntos clínicos, Hípico PDF, proveedor AP, banco e importadores. En PDF/XLSX hay filtros de contenido activo. Consulte [runbook actual](../security/EXTERNAL_FILE_GATE_1391.md) y [#1396](https://github.com/adelvisMartin/ContaGest/pull/1396).

**REPORTED en chats/PR previos, no certificado en main del corte:** en SHA intermedio bb24d0362e19b603cef582066406a29dff1a4e09, security-baseline run 45755822570 comunicó ClamAV 1.5.4 + EICAR/benigno OK; fuente #1396 indica 12/12 pruebas locales del scanner y 100.000 mutaciones sintéticas. Son pruebas concretas de componente/otro SHA, no evidencia de producción actual. El PR #1396 se fusionó, pero los gates end-to-end de cada deployment y full CI siguen pendientes.

**P0 abierto:** determinar dónde corre clamd de verdad junto al backend (en entornos serverless sin daemon loopback la carga se BLOQUEA deliberadamente). Verificar health/readiness del scanner, actualización de firmas, límites de socket, test EICAR controlado, falsos negativos/positivos, denegación no-auth/A↔B, reprocess de originales, objetos históricos jamás escaneados, retención/quarantine y no egress/PII. En cada flujo exigir original bytes→veredicto→persistencia, no aceptar certificados/hash inventados por clientes. Si falla scanner no habilitar bypass inseguro para volver a verde.

## 8. Control Hípico — plan de separación sin pérdidas (#1394)

**Estado real observado:** repo privado adelvisMartin/control-hipico existe. PR #1 MERGED a main; PR #2 DRAFT ofrece 253/253 snapshots fuente cotejados en su descripción y check snapshot-integrity SUCCESS. No son equivalentes a un backend arrancable. ContaGest #1397 (inventario) y #1398 (registro del workflow PG17) ya MERGED. **No eliminar** módulos origen hasta aceptación formal.

**Riesgos prioritarios (P0):**
1. Inventario de dependencias reales de backend, configuración, API/CLI/Bridge, jobs, PWA/APK, assets y contratos compartidos; migraciones/SQL no deben ejecutarse por estar copiadas.
2. Un solo escritor por flujo, mismos owners/tenants/roles, límites de RLS, aislamiento de sesiones y grupos, no doble bot ni doble publicación.
3. PostgreSQL actual se conserva sin DDL de producción durante QA; staging independiente de datos sintéticos, copia/restore verificable, rollback y reconciliación de 25/25 tablas según gate histórico #842.
4. WhatsApp Messenger normal grupo privado: SOURCE AUTO READ y AUTO SEND siguen NO_GO sin autorización verificable #1011. LAB simulado/controlado puede usar tests; nada de activar conexiones reales por conveniencia.
5. Android/PWA Hípico no va a Google Play; QA físico #119 y soak #120 mínimo 24 h medidos, objetivo 48–72 h; manifest/device/build SHA y artifacts saneados.
6. Ledger de remates/apuestas no autoriza dinero real, saldos inventados ni doble efecto: coordinación de autoridad #1010 y controles de privacidad.

**No confundir:** #1394 también depende de #1391. La separación es cambio arquitectónico; por sí sola no entrega todas las capacidades funcionales Hípico ni certifica controles de la fuente.

## 9. Historia recuperada de chats: cronología y valor probatorio

Esta tabla ordena notas relevantes **recuperadas** de chats de ChatGPT y contrasta con GitHub del 04-12; no afirma cobertura exhaustiva de todas las conversaciones ni que un modelo haya ejecutado pruebas fuera de sus logs.

| Fecha del chat / corte | Contexto conservado | Validación al corte |
| --- | --- | --- |
| Ago–oct 2026 | UI responsive 58 rutas #181 y lotes PR #192–#199 reportados; QA físico #119, soak #120, restore #842 y CI/release permanecían por demostrar | Histórico REPORTED. Releer source y estado actual; no usar como contador de DONE |
| 16-10-2026 | Handoff amplio: Gym #789/#792/#793/#795 tenía incrementos integrados pero scope parcial; Hípico NO_GO para físico, backup y SOURCE | Histórico REPORTED; reforzado por docs/hipico/RELEASE_HANDOFF_119_120_839_1011_2026-10-16.md |
| 19–22 oct 2026 | Línea fiscal #751/#785/#774–#776: reglas/versiones/plan de cuentas y retenciones con flujos todavía por certificar; incidente Prisma AsyncJobIntent y pruebas aisladas | REPORTED; no atribuir a main actual sin nueva regresión |
| 17–18 nov 2026 | Plan 5×5 y PR #1323/#1335 con incrementos ERP/Hípico, algunos tests aislados, mucha QA real pendiente. Cierre administrativo posterior de backlog | REPORTED; docs/roadmap/EXECUTION_5X5_2026-11-17.md es plan histórico, no backlog activo |
| 19 nov 2026 | PR #1367 Hípico #837: propuestas de snapshot/concurrencia y PostgreSQL, pero PG/E2E/CI exact-SHA no ejecutados en aquella sesión | REPORTED; no trasladar el estado a una rama moderna |
| 20 nov 2026 | #1391 consolidó pendientes ~103 tickets; PR #1392 servicios/precios y escaneo local; 5 pruebas sintéticas, resto no certificado entonces | PR #1392 MERGED verificado; fuente actual existe, no asumir cierre del epic |
| 25–26 nov 2026 | #1396 endureció ClamAV, límites de scans, reasignación del origen a filas y pruebas; en SHA intermedio clamd real/EICAR pasó; PG/E2E final pendientes | PR #1396 MERGED; evidencia intermedia no se traslada a main |
| 26–27 nov 2026 | #1394: staging/inventario #1397, nueva repo Hípico PR #1/#2, restauración y auth pendientes; #1398 para inventario de workflows | Repo privado y PR #1 MERGED; PR #2 DRAFT; #1397/#1398 MERGED |
| 04 dic 2026 | Consulta nueva a main, workflow runs, issues y PR | Datos GitHub VERIFIED según secciones 3–4 |

**Corrección de información vieja:** los mensajes que dicen que PR #1392 o #1396 están DRAFT ya quedaron OBSOLETOS porque fueron fusionados después. A la inversa, las descripciones de funciones no demuestran que sus flujos finalicen correctamente.

## 10. Orden ejecutable para próximas iteraciones (no crear nuevos microtickets)

**Wave 0 — Baseline y CI exact-SHA (P0).** Refrescar main/claims, abrir logs reales de los workflows fallidos de sección 4 y de PR #1399, verificar rama y SHAs, separar infraestructura de producto, reproducir lo relevante local con npm ci, typecheck, lint, tests, build. No arreglar CI cambiando timeouts, desactivando matrices, skip/only o forzando merges. Antes de corregir una falla, recoger test/línea/expected/received/artifact/causa raíz del MISMO SHA.

**Wave 1 — Seguridad y BD operable (P0).** Ejecutar clamd real local con EICAR en harness sin secretos, PG17 efímero (Supabase adapter si ya conectado pero QA destructiva nunca en base compartida), migraciones y rollback; A↔B, CSRF, RLS, privilegios, recuperación y rescaneo histórico. Si se detecta P3018 por índice concurrently/migración histórica, comparar sha/migración y usar el procedimiento local efímero ya diseñado en #1396; no reescribir migraciones ejecutadas.

**Wave 2 — Autoridades comerciales/contables (P0).** Servicio/Producto→precios/snapshot→venta/factura/ledger/AR; procurement/AP/stock→banco, FX, impuestos/retenciones, períodos y cierres. Una única política de fuentes/decimales y cadena real de persistencia.

**Wave 3 — Verticales y UI (P1 condicionado a core).** Seleccionar recorrido completo por vertical y escribir pruebas reales de usuario: Gym, Dental, Vet, Care. Corregir WCAG 2.2/foco/contraste, loading/empty/error/success, mobile 360/390/430 y ambos temas sin introducir CSS/arquitecturas paralelas. Medir performance antes de optimizar.

**Wave 4 — Hípico seguro y release (P0 separado).** Continuar PR #2 en repo privado solo con owner/claim vigente; conectar dependencias, backend/API/RLS/Bridge/CLI, un escritor, PG staging y restore; QA en dispositivo, LAB y soak. Prohibido SOURCE autolectura/autoenvío y cualquier cutover sin autorización y rollback.

**Wave 5 — Certification/closure (P0).** Para cada criterio real: matriz requisito→archivo→API→DB→test→run/artefacto→SHA→status. Marcar issue #1391/#1394 DONE sólo cuando todo cumple DoD. Publicar regresiones Chromium en PR, matriz Firefox/WebKit programada, seguridad, restore, runtime y seguimiento post-merge en nuevo main SHA. Los pendientes nuevos deben clasificarse por owner existente o follow-up explícito, no duplicar backlog maestro.

## 11. Comandos y revisión recomendados (NO ejecutados en este corte)

1. Actualización: git fetch --all; git status --porcelain; git rev-parse HEAD; gh pr list --state open; gh issue view 1391; gh issue view 1394.
2. Router/claims: node scripts/agent-ticket-router.mjs gates --base main --type audit; node scripts/agent-ticket-router.mjs closeout --repo adelvisMartin/ContaGest --strict; npm run agent:claims.
3. Dependencias: npm ci --no-audit --no-fund (respetar package-lock.json; no sustituir sin autorización).
4. Baseline: npm run lint; npm run typecheck; npm run test:security:closure; npm run test:docs:integrity; npm run build.
5. Seguridad de archivo: npm --workspace backend run test:external-files; node --test tests/external_file_scan_gate_1391.test.mjs; smoke ClamAV real y EICAR únicamente en entorno aislado.
6. PostgreSQL aislado: npm --workspace backend run prisma:deploy (solo DB efímera); npm run test:backend:persistence:real; npm run test:backend:financial:real; npm run test:backend:verticals:real según diff.
7. Navegadores: Playwright Chromium del módulo afectado, después Firefox/WebKit según workflows; NO esperar que un mock valide el runtime.
8. Revisión final: git diff --check; inspección de diff, sin secretos, logs/artefactos de same SHA, hash de build; merge/close solo con gates requeridos verdes y autorización expresa.

Si el entorno no permite checkout, el código remoto inspeccionado cuenta como source VERIFIED pero los comandos siguen NOT_EXECUTED. No marcar GREEN por GitHub runner_id=0, skipped o summary de otra ejecución.

## 12. Matriz de riesgos/FODA accionable

- **Fortalezas comprobadas:** owners de dominio, ADR, scripts y pruebas extensas, sistema Agent v3, separación técnica en avance, controles ClamAV y trazabilidad por SHAs.
- **Debilidad principal:** gran superficie de más de un producto, requisitos de #1391 consolidando ~103 tickets, funciones parcialmente conectadas y evidencia de release no homogénea. Mitigación: entregar un flujo vertical pequeño completo con matriz de cobertura.
- **Amenaza P0:** CI programado rojo y posible divergencia de deploy/DB; datos fiscales o clínicos de múltiples tenants; PDFs/importaciones, timeouts/scanner y acciones no certificadas. Mitigación: fail-closed, PG efímero, A↔B, logs de SHA, recovery/rollback.
- **Amenaza P0 Hípico:** doble escritor, SOURCE sin autorización, cortocircuito de autenticación/permissions y salida a producción prematura al separar repo. Mitigación: no cutover, single writer, restore y QA física.
- **Oportunidad:** utilizar contratos financieros e integraciones ya existentes para cerrar gradualmente A–M sin segundo motor contable, segundo theme ni proveedor pago; reutilizar tests y las 6 hojas CSS canónicas.

## 13. Cómo dejar evidencia y cerrar una sesión futura

Registrar siempre en el PR/issue original:
- ticket, owner/claim, timestamp, baseline/main y candidate SHA; comparación y archivos;
- causa raíz demostrada por logs/test, solución y camino UI→API→servicio→DB→respuesta;
- tabla por gate con PASS/FAIL/BLOCKED/NOT_EXECUTED, comando real y artifacts exact-SHA;
- casos negativos tenant/roles, seguridad, idempotencia, datos, migraciones y reversos;
- UX responsive/temas/teclado/accesibilidad si aplica;
- despliegue (fuente, buildCommit y rollback) separado del merge;
- riesgos conocidos y follow-ups, sin cerrar owners por documentación o pruebas superficiales.

**Próxima IA:** consultar el [brief operativo de continuación](CONTAGEST_NEXT_AI_BRIEF_2026-12-04.md), después AGENTS.md y el issue vigente. Este handoff es contexto para decidir dónde mirar, nunca autorización para tocar producción, habilitar SOURCE, crear otro epic o certificar funcionalidad sin pruebas.
