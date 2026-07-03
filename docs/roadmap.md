# Roadmap — TPDroid

## Modelo de negocio (Planes)

| Plan | Precio | Features |
|---|---|---|
| **Freemium** | Gratis | Gestión básica de procesos y notificaciones, 1 dispositivo, detección de juegos, bloqueo de ads, triple-lock, actualizaciones |
| **Pro** | $29/año | Todo Freemium + hasta 5 dispositivos simultáneos, base de datos local SQLite (historial de equipos, clientes y sesiones), exportación de reportes PDF/CSV, soporte por email |
| **Enterprise** | $99/año | Todo Pro + dispositivos ilimitados, RAG con IA (búsqueda semántica sobre historial), recomendaciones automáticas, panel de administración de flota, soporte prioritario |

---

## v0.2.0 ✅ (Entregado — Mes 0)

- [x] Custom CORS middleware (backend/cors/cors.go)
- [x] Remote definitions desde Worker con fallback local
- [x] Update bell (notificación de versión en navbar)
- [x] API endpoints `/api/version` y `/api/definitions`
- [x] Landing dinámica con descarga remota
- [x] Session token para defense in depth CORS
- [x] PowerShell fallback para fingerprint en Windows
- [x] Landing hero con badges orientados a beneficios


## v0.2.1 ✅ (Entregado — 2 Jul 2026)

- [x] Docs separada a `/docs/` como página independiente (`landing/docs/index.html`)
- [x] Fix estilos email input en `activator/activate.html`
- [x] Track `api_admin/requirements.txt` (FastAPI deps)
- [x] Update `tracking.json` (fecha de actualización)

---

## v0.2.2 ✅ (Entregado — 3 Jul 2026)

- [x] **KV-based version management** — Worker lee `latest_version` desde KV con cadena de fallback: KV → GitHub API → env var
- [x] **Admin Panel** — Nueva sección "Gestión de Versión" para setear versión, changelog y notas
- [x] **Video demo embebido** — Sección con YouTube iframe en la landing
- [x] **Versioned executable names** — Descargas incluyen versión en el filename (`tpdroid-linux.v0.2.2.tar.gz`)
- [x] **Backend cache reducido** — Refresh de versión de 6h → 15min
- [x] Landing download links actualizados a v0.2.2

---

## v0.2.3 ✅ (Entregado — 3 Jul 2026)

- [x] **Detección por publisher conocido** — `IsKnownGame()` compara package name contra ~85 prefijos de publishers de juegos
- [x] **Botón 🔍 individual** — Modal por app con 3 métodos de detección (nombre, categoría, publisher)
- [x] **Lista remota de prefijos** — `known_game_prefixes` en Worker con fallback local
- [x] **Endpoint dumpsys raw** — `GET /api/apps/dumpsys-raw` para debug
- [x] Docs y diagrama actualizados

---

## v0.3.0 — Hacerlo vendible (Mes 1)

- [ ] **Definir precios finales** — Validar $29/$99 con talleres reales
- [ ] **Landing con planes de precios** — Sección de pricing en landing/index.html
- [ ] **Integración Mercado Pago** — Checkout + webhook → Worker genera licencia automáticamente
- [ ] **Portal de cliente** — Login, ver licencias activas, descargar binarios, facturas
- [ ] **Auth JWT en api_admin** — Supabase Auth + roles en vez de X-API-Key simple

---

## v1.0.0 — B2B / Talleres (Mes 2 a 3)

- [ ] **Multi-dispositivo simultáneo** — Conectar y gestionar N teléfonos a la vez (selector en navbar, estado por serial)
- [ ] **Auto-update** — Backend descarga e instala nueva versión automáticamente con rollback
- [ ] **Base de datos local SQLite (Pro)** — historial de equipos, clientes, sesiones de trabajo
- [ ] **Exportación de reportes PDF/CSV** — comprobantes para clientes del taller

---

## v1.5.0 — Diferenciación (Mes 4 a 5)

- [ ] **WiFi ADB** — Conexión inalámbrica vía TCP/IP
- [ ] **Dashboard admin con gráficos** — Activaciones, ingresos, dispositivos activos
- [ ] **Métrica de uso anónima opt-in** — Datos de producto sin identificar usuarios
- [ ] **Definiciones editables desde admin panel** — CRUD de exclusion lists, keywords, engines

---

## v2.0.0 — Enterprise (Mes 6+)

- [ ] **Pipeline de embeddings** — Worker AI + Supabase Vector para indexar historial
- [ ] **Búsqueda semántica (RAG)** — Lenguaje natural sobre datos de la flota
- [ ] **Panel de administración de flota** — Estado de todos los dispositivos en una pantalla
- [ ] **Recomendaciones automáticas** — Basadas en patrones históricos detectados por IA
