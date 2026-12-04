# Brief de reanudación para la próxima sesión de IA — ContaGest / Control Hípico

**Referencia de contexto, NO fuente de autoridad ni orden de hacer merge.**  
**Corte:** 2026-12-04, fuente comprobada en GitHub: ContaGest main 1d69c8cc1da5545b6633ad56c5d18d7e882bb0d2; Control Hípico privado main 2896c30aa76eca343c81c27ea943da43c39cd98a.  
**Documento completo:** [estado y matriz por dominios](CONTAGEST_STATE_HANDOFF_2026-12-04.md).  
**Issues:** [#1391 (funcional + archivos, OPEN)](https://github.com/adelvisMartin/ContaGest/issues/1391), [#1394 (split Hípico, OPEN)](https://github.com/adelvisMartin/ContaGest/issues/1394).

## Instrucciones para una nueva IA o Codex

Actúa como Staff/Principal y auditor de QA senior. Tu trabajo es cerrar gaps funcionales reales en ContaGest o Hípico, sin duplicar features ni etiquetar READY sin evidencia. Estos datos históricos son solo un mapa: **refresca main, PRs, claims, checks, DB y despliegue antes de hacer cambios**. El ticket especifica WHAT, AGENTS.md/contratos HOW y los logs del SHA exacto WHETHER IT WORKS.

1. **Lee íntegros:** AGENTS.md, docs/PROJECT_START_HERE.md, .agents/TICKET_EXECUTION_POLICY.md, docs/roadmap/CONTAGEST_STATE_HANDOFF_2026-12-04.md, .agents/skills/contagest-erp-orchestrator/SKILL.md y contagest-release-evidence. Para bugs, systematic-debugging; para código/datos, seguridad/RBAC/DB, y para Hípico docs/hipico/AGENTS.md.
2. **Inspecciona en vivo:** git status, HEAD, branches, main, issues #1391/#1394, los PRs activos y sus checks (el 04-12 solo el #1399 estaba abierto en ContaGest); no atribuyas automáticamente a código nuevo fallos programados históricos.
3. **Empieza por el gate de mayor bloqueo:** el 04-12 main tenía FAILED programados: Hípico Production Gates v290 run 47349534667 (tres navegadores), Bank reconciliation v237 run 47277489663 (Lint and type contracts + navegador), Accessibility WCAG22 run 47060855815, Hípico Browser Matrix 47064071183 y ERP cross-browser 47060781630. Recupera logs/artifacts del MISMO SHA, indica test/línea/expected/received/cause. El proveedor externo y el runner son dimensiones separadas. No desactives checks, no uses skip/only/sleeps/force.
4. **Respeta lo ya merged:** #1392 catálogo servicios/precios + security; #1396 scanner corregido; #1397 inventario Hípico; #1398 workflow Hípico. No reabrir PR antiguos ni reescribir migraciones viejas; comparar funcionalidad real vs criterios #1391.
5. **Seguridad de archivos P0:** código compartido del scanner en backend/src/shared/security/external-file-scan.ts: local loopback, 15 MiB, NUL+EOF, 4 scans/proceso, fail-closed. Verificar real clamd/EICAR, historic rescan, importaciones originales JSON/CSV/TSV/TXT/XLSX, diferencias /imports/preview y /preview-file, media/dental/bank/AP/Hípico, permiso y cero escrituras. **No external SaaS malware scanner con datos privados**. No bypass si la disponibilidad falla.
6. **Core financiero P0:** comprobar recorrido servicio→precio→venta→invoice snapshot→impuesto/FX→ledger/AR, y procurement/inventario/bancos/fiscal, con documentos autorizados e idempotencia. Un único ledger y RIF, misma BD PostgreSQL/Supabase existente; QA siempre PostgreSQL 17 aislado y efímero.
7. **Verticales:** Gym, Dental, Vet y Care solo después de asegurar shared core. UI debe usar las seis CSS canónicas y conservar light/dark, foco, teclado, loading/empty/error/success y móviles 360/390/430. Añadir E2E proporcional al cambio.
8. **Split Hípico P0:** repo privado adelvisMartin/control-hipico existe; PR #1 merged y PR #2 draft con snapshot-integrity success, pero NO hay certificación funcional de backend/PG/Bridge/Android/restore. Contagest origen no se limpia ni se hace cutover sin paridad, single writer, auth/RLS, staging aislado y rollback. WhatsApp Messenger SOURCE NO AUTO READ / NO AUTO SEND sin permiso y gate #1011; Hípico no va a Play Store.
9. **Comandos** (ejecutar en checkout real según riesgo y scripts vigentes): npm ci, npm run lint, npm run typecheck, tests focales, npm run build, PG17 efímero y Playwright Chromium como PR gate; Firefox/WebKit en matriz, además seguridad y runtime. Ejecuta node scripts/agent-ticket-router.mjs gates --base main --type audit y claims para ruta. Consulta package.json vigente.
10. **Cierre:** informar ticket, baseline/final SHA, causa raíz, diff, archivos, recorrido UI→API→DB, criterios, pruebas realmente ejecutadas, check-runs del SHA, secretos, riesgos y rollback. Si algo falta, PARTIAL/BLOCKED; no DONE. Separar documentación, integración técnica, QA y release.

## Primeras decisiones que tomar

- ¿Está todavía rojo el pipeline en el SHA actual? Si sí, reproducir una falla con logs exactos y corregir mínimo, no lanzar 20 refactors.
- ¿El entorno real del backend dispone de ClamAV local y se probó EICAR en el mismo despliegue? Si no, seguridad de uploads es BLOCKED, no desactivar el scanner.
- ¿Se cerró el circuito financiero de precios de servicios con ventas y snapshots? Si no, ese bridge es el siguiente slice funcional P0.
- ¿El repo Hípico PR #2 sigue draft, y cuáles dependencias faltan con evidencia real? Si sí, continuar ahí en rama/PR propio sin borrar la fuente.
- ¿Se lograron pruebas browser/DB reales sin mocks productivos y sin base compartida? Si no, añadirlas antes de reclamar Done.

## Restricciones duras

**NO** declarar PASS de una ejecución skipped/pending, de una prueba local sintética o de SHA anterior. **NO** forzar merge, editar main sin revisión, hacer DDL productivo, usar credenciales personales, capturar PII en artifacts, activar WhatsApp SOURCE, duplicar core fiscal/contable, reemplazar Supabase/PostgreSQL de manera oportunista ni crear un backlog paralelo a #1391/#1394.

## Nota sobre contexto recuperado de ChatGPT

Los chats previos aportan detalles de decisiones y bugs de Ago–Nov 2026 (paridad ERP, fiscal, Gym, seguridad de imports, Hípico #119/#120/#842/#1011, #1391 y #1394), y describían varios PR como DRAFT. Se contrastaron los PR principales con GitHub el 04-12: muchos **ahora son MERGED**, pero permanecen abiertos los criterios completos. La recuperación de historial no garantiza que todas las conversaciones o sus comandos estén disponibles; **no inventar pruebas ni adoptar sus conclusiones sin fuente primaria**.

## Prompt para entregar en una nueva conversación

Quiero continuar ContaGest al nivel Staff/Principal. Lee primero AGENTS.md, docs/PROJECT_START_HERE.md, docs/roadmap/CONTAGEST_STATE_HANDOFF_2026-12-04.md y este brief; refresca main/PRs/issues/checks, lee el owner exacto #1391 o #1394, selecciona una brecha P0 reproducible y libre de claim, inspecciona UI→API→servicio→DB, identifica causa raíz y propone un cambio mínimo antes de editar. Implementa, conserva auth/tenant/ledger/código actual, agrega regressiones y ejecuta lint/typecheck/build, PostgreSQL 17 efímero, Playwright Chromium y checks del SHA final. Evita mocks engañosos, timeout arbitrario, skip/force y proveedores pagos. Hípico SOURCE sigue NO_GO y no debe activarse. Deja un PR autónomo, evidencias exact-SHA, matriz de aceptación y reporte VERIFIED/NOT VERIFIED/BLOCKED. No declares DONE ni merges código sin CI exigida verde; si la infraestructura bloquea, repórtalo separado. Documenta lo implementado en el issue original sin duplicar tickets.
