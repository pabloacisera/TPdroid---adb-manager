# Release Process

Guía completa para publicar una nueva versión de TPDroid.

## Resumen del pipeline

| Paso | Acción | Automático |
|---|---|---|
| 1. Taggear | `git tag vX.Y.Z && git push origin vX.Y.Z` | Trigger del workflow |
| 2. Build + subir artifacts | GitHub Action compila Linux/Windows/macOS | Sí |
| 3. Publicar release | Ir a Releases → Drafts → Publish | No (manual) |
| 4. Actualizar versión en Admin Panel | Ingresar versión, notas y publicar | No (manual) |
| 5. Landing actualiza links | Script fetchea Worker y reemplaza hrefs | Sí (inmediato) |
| 6. Update bell en usuarios | Backend compara versión actual vs latest del Worker | Sí (≤15 min) |

---

## 1. GitHub Release

```bash
git tag v0.2.2          # Elegir la versión
git push origin v0.2.2  # → Dispara GitHub Actions
```

El workflow [`release.yml`](../.github/workflows/release.yml):
- Compila backend + activator para Linux, Windows y macOS
- Empaqueta archivos con versión en el nombre: `tpdroid-linux.0.2.2.tar.gz`
- Crea un **draft release** en GitHub con los artifacts

La `LICENSE_WORKER_URL` se toma del secret del repositorio.

## 2. Publicar la release

1. Ir a **GitHub → Releases → Drafts**
2. Revisar los artifacts, editar descripción
3. Click en **"Publish release"**

## 3. Actualizar versión via Admin Panel

Después de publicar la release:

1. Ir al **Admin Panel** (`https://<admin-panel-url>`)
2. En la sección **"Gestión de Versión"**, ingresar:
   - **Versión**: `0.2.2`
   - **Changelog**: resumen de cambios
   - **Notas (ES/EN)**: notas detalladas en cada idioma (opcional)
3. Click **"Actualizar Versión"**

Esto escribe en Cloudflare KV, y en ~5 segundos:
- La landing page ya sirve las URLs correctas
- El backend (en su próximo refresh de 15min) detecta la nueva versión
- La campanita de los usuarios existentes aparece cuando el backend refresca

> **Nota**: Antes existía el paso manual `wrangler secret put LATEST_VERSION`. Eso ya no es necesario. El panel admin reemplaza ese flujo.

## 4. Landing

La landing (`landing/index.html`) tiene un script inline que fetchea `GET /version` del Worker y reemplaza los hrefs de descarga automáticamente. Además, un `setInterval` de 60s re-fetchea la versión para usuarios con la página abierta. No requiere deploy adicional.

## 5. Update bell (campanita de actualización)

El backend ejecuta un `version.Cache` que:
- Al arrancar, fetchea `GET /version` del Worker
- Re-consulta cada **15 minutos** (antes 6h)
- Compara la versión actual (inyectada via ldflags) con `latest`

Si `latest > current`, el frontend muestra el punto rojo en la campanita. Al hacer click, el popover muestra:
- Versión actual vs latest
- Botón "Descargar" que lleva a la página de releases de GitHub
- Notas de versión en el idioma del usuario (`NOTES_ES` / `NOTES_EN` / `CHANGELOG` como fallback)

## Timeline de propagación (post-release)

| Etapa | Tiempo |
|-------|--------|
| Admin publica en Admin Panel | 0s |
| KV propagation (global) | ~5s |
| Landing page (próximo page load) | inmediato |
| Landing page (ya abierta) | ≤60s |
| Backend cache refresh | ≤15 min |
| Campanita en usuarios existentes | ≤15 min (backend refrescado) |

## Notas importantes

- Los nombres de los ejecutables incluyen la versión: `tpdroid-linux.0.2.2.tar.gz`
- `LATEST_VERSION` ya no necesita `wrangler secret put` — se configura desde el Admin Panel
- El Worker lee de KV primero; si no hay datos en KV, usa GitHub API; si GitHub falla, usa env var
- El backend se compila con `-ldflags="-X main.Version=${VERSION}"`. Build sin `VERSION` queda como `"dev"`
