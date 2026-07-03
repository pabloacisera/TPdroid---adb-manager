# Feature: Update Notifications (Campanita)

## El problema

Los usuarios no saben cuándo hay una nueva versión disponible. Tienen que revisar manualmente el repositorio o esperar a que alguien les avise.

## Solución

Una campanita en la navbar (entre el username y el toggle de idioma) que consulta periódicamente el Worker de Cloudflare para detectar versiones nuevas. Si hay update, muestra un dot rojo y un popover con la info.

## Arquitectura

```
Admin Panel (FastAPI)
  POST /api/update-version
        │
        ▼
┌──────────────────────────────────────────────┐
│  License Worker (cloudflare/worker.js)        │
│                                               │
│  POST /admin/version → escribe en KV          │
│  GET /version → lee de KV (inmediato)         │
│           ⤵ si KV vacío → GitHub API          │
│           ⤵ si falla → env var                │
└──────────────┬────────────────────────────────┘
               │
      ┌────────┴─────────┐
      ▼                  ▼
┌────────────┐    ┌──────────────┐
│ Landing    │    │ Backend Cache│
│ (fetch     │    │ (refresh c/  │
│  directo)  │    │ 15 min)       │
└─────┬──────┘    └──────┬───────┘
      │                  │
      ▼                  ▼
 URLs actualizadas   Embedded UI bell
 (cada page load +   (cada 30 min)
  cada 60s si abierta)
```

### Fuente de verdad

La fuente de verdad de "última versión" es **Cloudflare KV**, escrita por el admin panel y leída por el worker en cada request. Si KV está vacío (nunca se usó el panel), el worker fetchea la última release de GitHub automáticamente. Si GitHub falla, usa la env var como fallback.

### Componentes

1. **Worker endpoint** (`GET /version`): devuelve `{ latest, download_url, changelog, notes_es, notes_en }`. Lee de KV primero, con fallback a GitHub API → env var.

2. **Worker endpoint** (`POST /admin/version`): escribe en KV la versión, changelog y notas. Autenticado con `X-Admin-Secret`.

3. **Backend cache** (`backend/version/client.go`):
   - `Cache` struct con `sync.RWMutex` para acceso thread-safe
   - `NewCache(workerURL, currentVersion)` crea el cache y arranca background checker
   - `refresh()` fetchea el Worker cada **15 minutos** (antes 6h)
   - `HasUpdate(info)` compara semver vía `CompareSemver(current, latest)`
   - Nunca bloquea el startup — la goroutine corre en background, log warning si falla

4. **Handler** (`GET /api/version`): expone `{ current, latest, download_url, changelog, notes_es, notes_en, update_available, check_failed }`.

5. **Frontend**: polling cada 30 minutos, dot rojo si `latest > current`, popover con detalles y botón de descarga. Usa `notes_es` o `notes_en` según el idioma activo, con fallback a `changelog`.

### Landing page

La landing (`landing/index.html`) fetchea `GET /version` del worker directamente al cargar la página y parchea las URLs de descarga. Además, un `setInterval` de 60s re-fetchea la versión para usuarios que tienen la página abierta.

## Worker env vars

| Variable | Obligatoria | Contenido | Se usa cuando |
|---|---|---|---|
| `LATEST_VERSION` | No (fallback) | Última versión (ej: `0.2.0`) | KV vacío Y GitHub API falla |
| `CHANGELOG` | No | Notas genéricas | Fallback si no hay KV ni GitHub |
| `NOTES_ES` | No | Notas en español | Fallback si no hay KV |
| `NOTES_EN` | No | Notas en inglés | Fallback si no hay KV |
| `ADMIN_SECRET` | Sí (para admin) | Secreto para endpoint `/admin/version` | El admin panel lo usa para escribir en KV |

`download_url` está hardcodeado en el Worker apuntando a `github.com/.../releases/latest`. No necesita env var.

## Archivos

| Archivo | Cambio |
|---------|--------|
| `backend/version/client.go` | VersionCache, CompareSemver, HasUpdate (refresh 15min) |
| `backend/handlers/version.go` | GET /api/version |
| `backend/main.go` | VersionCache init + ruta |
| `backend/ui/*` | Campanita, popover, polling 30min |
| `cloudflare/worker.js` | handleGetVersion (KV→GitHub→env), handleAdminVersion |
| `cloudflare/wrangler.toml` | KV namespace binding |
| `api_admin/main.py` | POST /api/update-version, GET /api/version |
| `api_admin/static/index.html` | Sección Version Management |
| `landing/index.html` | Dynamic version fetch + setInterval 60s |
