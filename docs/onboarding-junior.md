# Onboarding — TPDroid (Android Process & Notification Manager)

Bienvenido al equipo. Este documento te va a ayudar a entender el proyecto, orientarte en el código, y saber cómo trabajar sin romper nada.

---

## 1. Qué es TPDroid en 3 líneas

TPDroid es una aplicación de escritorio web que se conecta a teléfonos Android vía USB (con ADB embebido) para gestionar procesos y notificaciones. Está pensada para talleres de reparación y usuarios avanzados que quieren limpiar dispositivos Android de forma masiva. El backend está escrito en Go (Gin + go:embed), el frontend es vanilla JS con Tailwind CSS, y el licenciamiento usa Cloudflare Workers + Supabase.

---

## 2. Orden de lectura obligatorio

Antes de tocar cualquier código, leé estos archivos en este orden exacto. No te saltees ninguno:

1. **`.agent/constraints.md`** — Las reglas que NO podés violar jamás. Leelo dos veces.
2. **`.agent/specs.md`** — Las especificaciones técnicas completas del sistema.
3. **`.agent/skills.md`** — Cómo se hacen las cosas en este proyecto (patrones, estructuras).
4. **`.agent/tasks.md`** — Cómo se organizó el desarrollo por fases.
5. **`tracking.json`** — Historial completo de tareas, decisiones técnicas y errores.
6. **`docs/*.md`** — Documentación de cada feature (licenciamiento, game detection, ads scanner, etc.).
7. **`README.md`** — Vista general, cómo correr la app, cómo buildear.
8. **`pendient.txt`** — Próximos sprints y features planeados.

---

## 3. Mapa del repo

| Carpeta | Qué hace |
|---------|----------|
| `backend/` | Backend Go (Gin). Contiene `main.go`, los handlers HTTP (`handlers/`), el cliente ADB (`adb/`), el paquete de licencias (`licensing/`), el version checker (`version/`), el middleware CORS (`cors/`), y el frontend embebido (`ui/`). |
| `activator/` | Binario Go independiente para activación de licencias. Se ejecuta durante la instalación (Win/Linux). Abre un formulario en el navegador, toma fingerprint del hardware, y guarda el archivo `.lic`. |
| `api_admin/` | Panel de administración en FastAPI (Python). Conecta directo a Supabase para gestionar licencias y versiones. |
| `cloudflare/` | Cloudflare Worker (JS) que maneja activación, revalidación y versiones de licencias. También sirve las definiciones remotas (listas de exclusión, etc.). |
| `landing/` | Página web pública de descarga. Tiene links dinámicos que se resuelven contra el Worker para la última versión. |
| `installer/` | Scripts de instalación: NSIS para Windows, `.bat`, y scripts para Linux/macOS. |
| `adb-binaries/` | Acá van los binarios de ADB por plataforma (no incluidos en el repo — hay que descargarlos). |
| `dist/` | Binarios compilados (gitignored). |
| `docs/` | Toda la documentación del proyecto, organizada por feature. |
| `.agent/` | Instrucciones para agentes de IA (constraints, specs, skills, tasks). |

---

## 4. Cómo correr el proyecto en local

```bash
# 1. Clonar
git clone <repo-url> && cd tpdroid

# 2. (Opcional) Descargar ADB binaries en adb-binaries/<plataforma>/
#    https://developer.android.com/studio/releases/platform-tools

# 3. Modo desarrollo
./script/dev.sh
# → Abre http://localhost:8080

# O manualmente:
cd backend && go run main.go
# → Abrir http://localhost:8080
```

No necesitás tener ADB instalado en el sistema — el backend usa el binario embebido en `adb-binaries/`.

---

## 5. Cómo buscar un bug

Seguí estos pasos en orden:

### 5.1 Reproducí el bug localmente
```bash
./script/dev.sh
```
Si el bug requiere un dispositivo Android conectado, asegurate de tener uno con USB Debugging habilitado.

### 5.2 Identificá en qué capa está

- **Frontend** (UI/UX): `backend/ui/js/` — `app.js` (controlador), `api.js` (fetch calls), `ui.js` (DOM), `i18n.js` (traducciones). El HTML está en `backend/ui/index.html`.
- **Handler HTTP**: `backend/handlers/` — cada archivo corresponde a un grupo de endpoints (`status.go`, `device.go`, `processes.go`, `apps.go`, `version.go`, `definitions.go`).
- **Lógica ADB**: `backend/adb/client.go` — todos los comandos ADB, parsing, game detection, system process guard.
- **Licenciamiento**: `backend/licensing/` (validación Go) o `cloudflare/worker.js` (lógica del Worker) o `activator/` (activación).
- **Admin**: `api_admin/main.py` — FastAPI para gestión de licencias.

### 5.3 Revisá si hay un test relacionado
Buscá archivos `*_test.go` en la misma carpeta del código que estás investigando, o `test_admin.py` en `api_admin/`, o `test-worker.js` en `cloudflare/`. Correlo primero antes de tocar nada:

```bash
cd backend && go test ./...
cd api_admin && python -m pytest test_admin.py
cd cloudflare && node test-worker.js
```

### 5.4 Usá los logs para ubicar el punto de falla
- Los errores en Go se propagan con `fmt.Errorf` y se devuelven al cliente como JSON 500.
- Los errores de ADB incluyen stderr.
- En el frontend, los errores de fetch se capturan en los bloques `try/catch` de `app.js`.

No hay errores silenciados por regla (ver RULE-10 de constraints).

### 5.5 Si el fix requiere modificar código existente
No modifiques código que ya funciona sin autorización. Seguí el proceso de la RULE-11 (ver sección 6 abajo).

### 5.6 Documentá el fix en `tracking.json`
Agregá una entrada en el array `errors_and_solutions` con el formato:
```json
{ "task": "<número>", "error": "descripción", "solution": "qué se hizo" }
```

---

## 6. Qué NO podés tocar sin permiso

### RULE-11 — Extensión sobre modificación (MVP protegido)
El comportamiento, contratos de API, y lógica ya implementada y funcionando en el MVP no debe modificarse ni eliminarse. Los cambios nuevos deben implementarse como adiciones (nuevos endpoints, nuevos módulos, nuevos parámetros opcionales) que no alteren el comportamiento existente para los flujos ya soportados.

**Excepción**: solo puede modificarse código existente si:
1. El desarrollador (Pablo) da autorización explícita y por escrito para ESE cambio puntual (no una autorización genérica), Y
2. Se explica antes el motivo (bug de seguridad, dato incorrecto, deuda técnica bloqueante), Y
3. El cambio queda registrado en `tracking.json` con el motivo y quién autorizó.

Sin ambas condiciones, proponé el cambio como una adición nueva, aunque sea menos elegante, y nunca toques código que ya está en producción o validado sin ese permiso.

### Resumen de reglas de `.agent/constraints.md`

| Regla | En una línea |
|-------|-------------|
| RULE-01 | Nunca uses el ADB del sistema — siempre usá el binario embebido. |
| RULE-02 | Nunca bypassees el guard de procesos del sistema. |
| RULE-03 | Solo vanilla JS en el frontend — nada de React/Vue/Svelte. |
| RULE-04 | Solo Gin como dependencia Go externa — nada más. |
| RULE-05 | CORS solo para localhost:8080 y 127.0.0.1:8080 — nunca wildcard. |
| RULE-06 | Sin back button ni saltos de pasos en la UI. |
| RULE-07 | Nunca hardcodees un serial de dispositivo. |
| RULE-08 | No descargues ni emebebas ADB — solo placeholders. |
| RULE-09 | Todos los strings de UI van por i18n — nada hardcodeado. |
| RULE-10 | Nunca silencies errores — siempre logueá o retornalos. |

---

## 7. A quién preguntar y cómo pedir autorización

El desarrollador principal es **Pablo**. Cualquier modificación a código existente necesita su autorización explícita según RULE-11. Para pedir autorización:

1. Describí el cambio (qué archivo, qué líneas, por qué).
2. Explicá por qué no se puede resolver como adición.
3. Esperá la confirmación por escrito antes de escribir código.

Para dudas técnicas que no impliquen modificar código, preguntá sin miedo — mejor preguntar dos veces que romper algo.
