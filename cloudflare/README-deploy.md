# Deploy del Sistema de Licencias TPDroid

Guía paso a paso para deployar el sistema de licencias en Cloudflare Workers + Supabase.

---

## 1. Prerequisitos

- Node.js 18+
- `npm install -g wrangler`
- Cuenta en [Cloudflare](https://dash.cloudflare.com) (plan gratuito alcanza)
- Cuenta en [Supabase](https://supabase.com) (plan gratuito alcanza)
- `wrangler login` (abre el browser para autenticar tu cuenta de Cloudflare)

---

## 2. Paso 1 — Configurar Supabase

1. Crear un proyecto en [supabase.com](https://supabase.com)
2. Ir a **SQL Editor** y ejecutar el contenido de [`schema.sql`](./schema.sql)
3. Si ya tenés una base existente sin la columna `revocado`, ejecutar solo:

```sql
ALTER TABLE licencias ADD COLUMN IF NOT EXISTS revocado BOOLEAN NOT NULL DEFAULT false;
```

4. Obtener las credenciales necesarias:
   - Ir a **Project Settings → API**
   - Copiar **Project URL** (lo usás como `SUPABASE_URL`)
   - Copiar la **`service_role` key** (NO la `anon` key, necesitás la `service_role`)

---

## 3. Paso 2 — Crear KV Namespace

```bash
cd cloudflare/
wrangler kv:namespace create CONFIG
```

Esto devuelve un ID. Copiarlo a `wrangler.toml`:

```toml
[[kv_namespaces]]
binding = "CONFIG"
id = "<el-id-que-te-dio-el-comando>"
```

---

## 4. Paso 3 — Configurar secrets en Cloudflare

Las secrets NUNCA van en el código. Se configuran con `wrangler secret put`.

```bash
cd cloudflare/

wrangler secret put SUPABASE_URL
# Pegar la Project URL de Supabase cuando lo pida (ej: https://xyz.supabase.co)

wrangler secret put SUPABASE_SERVICE_KEY
# Pegar la service_role key de Supabase

wrangler secret put LICENSE_SECRET
# Generar con: openssl rand -hex 32
# Pegar el resultado cuando lo pida

wrangler secret put ADMIN_SECRET
# Elegir una clave fuerte para proteger el endpoint /admin/version y /revocar
```

### Variables de versión (fallback)

Estas son opcionales — se usan solo si KV está vacío Y la API de GitHub falla:

```bash
wrangler secret put LATEST_VERSION    # ej: "0.2.0"
wrangler secret put CHANGELOG         # Notas genéricas
wrangler secret put NOTES_ES          # Notas en español
wrangler secret put NOTES_EN          # Notas en inglés
```

---

## 5. Paso 4 — Deploy

```bash
cd cloudflare/
wrangler deploy
```

La URL resultante tiene el formato `https://tpdroid-licencias.<tu-account>.workers.dev`.
**Anotala**, la vas a necesitar en los pasos siguientes.

---

## 6. Paso 5 — Verificar que funciona

Smoke tests con `curl`:

```bash
WORKER_URL="https://tpdroid-licencias.<tu-account>.workers.dev"
ADMIN_SECRET="<tu-admin-secret>"

# Test 1: version endpoint (debe devolver algo aunque sea fallback)
curl -s "$WORKER_URL/version" | jq .

# Test 2: activar con código inexistente → debe devolver 404
curl -s -X POST "$WORKER_URL/activar" \
  -H "Content-Type: application/json" \
  -d '{"codigo":"TPD-TEST-FAKE-0000","hw_id":"test-hw-id"}' | jq .

# Test 3: admin/version requiere auth
curl -s -X POST "$WORKER_URL/admin/version" \
  -H "Content-Type: application/json" \
  -d '{"latest_version":"0.3.0"}' | jq .

# Test 4: admin/version con auth (actualiza versión)
curl -s -X POST "$WORKER_URL/admin/version" \
  -H "Content-Type: application/json" \
  -H "X-Admin-Secret: $ADMIN_SECRET" \
  -d '{"latest_version":"0.3.0","changelog":"Test release"}' | jq .

# Test 5: verificar que /version refleja el cambio
curl -s "$WORKER_URL/version" | jq .
```

---

## 7. Paso 6 — Configurar variables de entorno locales

| Componente | Variable | Valor |
|---|---|---|
| `backend/` (tpdroid.exe) | `LICENSE_WORKER_URL` | URL del Worker |
| `api_admin/` | `SUPABASE_URL` | URL del proyecto |
| `api_admin/` | `SUPABASE_SERVICE_KEY` | service_role key |
| `api_admin/` | `ADMIN_API_KEY` | clave a elección |
| `api_admin/` | `WORKER_URL` | URL del Worker (misma que LICENSE_WORKER_URL) |
| `api_admin/` | `WORKER_ADMIN_SECRET` | mismo valor que ADMIN_SECRET del Worker |
| `activator/` (build) | `LICENSE_WORKER_URL` | URL del Worker (via ldflags) |

---

## 8. Paso 7 — Compilar y distribuir

### Automático (CI/CD)

Las releases se generan al pushear un tag semántico (`v*`):

```bash
git tag v1.0.0
git push origin v1.0.0
```

El workflow de GitHub Actions:
- Compila backend + activator, empaqueta `dist/tpdroid-linux.<version>.tar.gz`
- Genera `dist/TPDroid-Setup.<version>.exe`
- Crea una **draft release** en GitHub con los archivos

### Manual (local)

```bash
# Instalador Windows (requiere sudo apt install nsis en Linux)
export LICENSE_WORKER_URL="https://tpdroid-licencias.<account>.workers.dev"
export VERSION="0.3.0"
make dist-windows
# Resultado: dist/TPDroid-Setup.0.3.0.exe

# Tarball Linux
make build-linux VERSION=0.3.0 && make build-activator-linux
# Resultado: dist/tpdroid-linux.0.3.0.tar.gz
```

---

## 9. Tests del sistema

```bash
# Worker (HMAC + KV + version management)
node cloudflare/test-worker.js

# Activator (fingerprint)
cd activator && go test ./... -v

# Licensing (middleware + client)
cd backend && go test ./licensing/... -v

# Admin panel (endpoints + version management)
cd api_admin && python -m pytest test_admin.py -v
```
