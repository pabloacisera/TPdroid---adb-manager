"""Panel de Administración de Licencias TPDroid

Uso:
  export SUPABASE_URL=https://<project>.supabase.co
  export SUPABASE_SERVICE_KEY=<service-role-key>
  export ADMIN_API_KEY=<tu-clave-secreta>

  uvicorn main:app --host 0.0.0.0 --port 8000
"""

import os
import secrets
import string
from dotenv import load_dotenv
load_dotenv()

import httpx
from urllib.parse import quote as url_quote
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from pydantic import BaseModel, Field

app = FastAPI(title="TPDroid - Admin Licencias")

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_KEY"]
ADMIN_KEY = os.environ.get("ADMIN_API_KEY", "")
WORKER_URL = os.environ.get("WORKER_URL", "").rstrip("/")
WORKER_ADMIN_SECRET = os.environ.get("WORKER_ADMIN_SECRET", "")
SUPABASE_HEADERS = {
    "Content-Type": "application/json",
    "apiKey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Prefer": "return=representation",
}


# ─── Auth ────────────────────────────────────────────────

def verify_admin(x_api_key: str = Header(None)):
    """Valida el header X-API-Key contra ADMIN_API_KEY.

    Args:
        x_api_key: Header recibido en la request.

    Raises:
        HTTPException 403 si la key no coincide o falta (cuando ADMIN_KEY está configurada).
    """
    if ADMIN_KEY and x_api_key != ADMIN_KEY:
        raise HTTPException(403, "Acceso denegado")


# ─── Helpers ─────────────────────────────────────────────

def generate_code() -> str:
    """Genera un código de licencia con formato TPD-XXXX-XXXX-XXXX.

    Cada X es alfanumérico mayúsculo (A-Z, 0-9) generado con secrets.choice
    para seguridad criptográfica.

    Returns:
        str: Código en formato TPD-XXXX-XXXX-XXXX.
    """
    def block():
        return "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(4))
    return f"TPD-{block()}-{block()}-{block()}"


# ─── Models ──────────────────────────────────────────────

class CodeResponse(BaseModel):
    codigo: str
    usado: bool
    hw_id: str | None
    email: str | None
    fecha_activacion: str | None
    revocado: bool
    creado_en: str


class PaginatedCodesResponse(BaseModel):
    data: list[CodeResponse]
    total: int
    page: int
    limit: int
    total_pages: int


class GenerateRequest(BaseModel):
    cantidad: int = 1


class GenerateResponse(BaseModel):
    codigos: list[str]


class StatsResponse(BaseModel):
    total: int
    activas: int
    revocadas: int
    disponibles: int


# ─── Endpoints ───────────────────────────────────────────

@app.get("/api/codes")
def list_codes(
    email: str | None = None,
    status: str | None = Query(None, description="Filtrar por estado: disponible, activa, revocada"),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=500),
    auth: None = Depends(verify_admin),
):
    """Lista códigos de licencia con filtros opcionales y paginación.

    Args:
        email: Filtrar por email (búsqueda parcial, ILIKE).
        status: "disponible", "activa" o "revocada".
        page: Número de página (default 1, min 1).
        limit: Items por página (default 50, max 500).

    Returns:
        PaginatedCodesResponse con datos, total, página y total_pages.

    Raises:
        HTTPException 403 si la API key es inválida.
    """
    base_url = f"{SUPABASE_URL}/rest/v1/licencias"

    filters = []
    if email:
        filters.append(f"email=ilike.*{url_quote(email)}*")

    # Map status to Supabase filters (applied at DB level, not post-filter)
    if status == "disponible":
        filters.append("usado=eq.false")
        filters.append("revocado=eq.false")
    elif status == "activa":
        filters.append("usado=eq.true")
        filters.append("revocado=eq.false")
    elif status == "revocada":
        filters.append("revocado=eq.true")

    filter_str = "&" + "&".join(filters) if filters else ""

    # Count total matching records (with same filters)
    count_url = f"{base_url}?select=codigo{filter_str}"
    count_resp = httpx.get(count_url, headers=SUPABASE_HEADERS)
    count_resp.raise_for_status()
    total = len(count_resp.json())

    # Fetch paginated data (with same filters applied at DB level)
    offset = (page - 1) * limit
    data_url = f"{base_url}?order=creado_en.desc&limit={limit}&offset={offset}{filter_str}"
    data_resp = httpx.get(data_url, headers=SUPABASE_HEADERS)
    data_resp.raise_for_status()
    data = data_resp.json()

    total_pages = max(1, (total + limit - 1) // limit)
    return {"data": data, "total": total, "page": page, "limit": limit, "total_pages": total_pages}


@app.get("/api/codes/{codigo}", response_model=CodeResponse)
def get_code(codigo: str, auth: None = Depends(verify_admin)):
    """Obtiene el detalle de un código de licencia específico.

    Args:
        codigo: Código en formato TPD-XXXX-XXXX-XXXX.

    Returns:
        CodeResponse con datos del código.

    Raises:
        HTTPException 404 si el código no existe.
    """
    resp = httpx.get(
        f"{SUPABASE_URL}/rest/v1/licencias?codigo=eq.{codigo}&limit=1",
        headers=SUPABASE_HEADERS,
    )
    resp.raise_for_status()
    data = resp.json()
    if not data:
        raise HTTPException(404, "Código no encontrado")
    return data[0]


@app.post("/api/codes/generate", response_model=GenerateResponse)
def generate_codes(body: GenerateRequest, auth: None = Depends(verify_admin)):
    """Genera uno o múltiples códigos de licencia nuevos.

    Args:
        body: GenerateRequest con cantidad (1-100) de códigos a generar.

    Returns:
        GenerateResponse con lista de códigos generados.

    Raises:
        HTTPException 400 si la cantidad está fuera de rango.
    """
    if body.cantidad < 1 or body.cantidad > 100:
        raise HTTPException(400, "La cantidad debe ser entre 1 y 100")

    codigos = []
    rows = []

    for _ in range(body.cantidad):
        code = generate_code()
        codigos.append(code)
        rows.append({"codigo": code})

    resp = httpx.post(
        f"{SUPABASE_URL}/rest/v1/licencias",
        headers=SUPABASE_HEADERS,
        json=rows,
    )
    resp.raise_for_status()

    return {"codigos": codigos}


@app.delete("/api/codes/{codigo}")
def delete_code(codigo: str, auth: None = Depends(verify_admin)):
    """Elimina o revoca un código de licencia según su estado.

    Si el código no fue usado: lo elimina físicamente de Supabase.
    Si el código está en uso: lo marca como revocado (patch).

    Args:
        codigo: Código a eliminar/revocar.

    Raises:
        HTTPException 404 si el código no existe.
        HTTPException 409 si ya estaba revocado.
    """
    resp = httpx.get(
        f"{SUPABASE_URL}/rest/v1/licencias?codigo=eq.{codigo}&limit=1",
        headers=SUPABASE_HEADERS,
    )
    resp.raise_for_status()
    data = resp.json()
    if not data:
        raise HTTPException(404, "Código no encontrado")
    lic = data[0]
    if lic.get("revocado"):
        raise HTTPException(409, "La licencia ya estaba revocada")

    if lic.get("usado"):
        # En uso → revocar (marcar como revocada)
        patch_resp = httpx.patch(
            f"{SUPABASE_URL}/rest/v1/licencias?codigo=eq.{codigo}",
            headers=SUPABASE_HEADERS,
            json={"revocado": True},
        )
        patch_resp.raise_for_status()
        return {"ok": True, "accion": "revocar", "message": f"Licencia {codigo} revocada"}
    else:
        # No usado → eliminar registro
        del_resp = httpx.delete(
            f"{SUPABASE_URL}/rest/v1/licencias?codigo=eq.{codigo}",
            headers=SUPABASE_HEADERS,
        )
        del_resp.raise_for_status()
        return {"ok": True, "accion": "eliminar", "message": f"Código {codigo} eliminado"}


@app.get("/api/stats")
def stats(auth: None = Depends(verify_admin)):
    """Retorna estadísticas de licencias: total, activas, revocadas y disponibles.

    Se calcula desde Supabase en tiempo real (no hay cache).

    Returns:
        StatsResponse con total, activas, revocadas, disponibles.
    """
    resp = httpx.get(
        f"{SUPABASE_URL}/rest/v1/licencias?select=codigo,usado,revocado",
        headers=SUPABASE_HEADERS,
    )
    resp.raise_for_status()
    data = resp.json()
    total = len(data)
    activas = sum(1 for d in data if d.get("usado") and not d.get("revocado"))
    revocadas = sum(1 for d in data if d.get("revocado"))
    disponibles = total - activas - revocadas
    return {
        "total": total,
        "activas": activas,
        "revocadas": revocadas,
        "disponibles": disponibles,
    }


# ─── Version Management ─────────────────────────────────

class UpdateVersionRequest(BaseModel):
    latest_version: str = Field(min_length=1)
    changelog: str = ""
    notes_es: str = ""
    notes_en: str = ""


@app.get("/api/version")
def get_published_version(auth: None = Depends(verify_admin)):
    """Obtiene la versión actual publicada desde el Worker de Cloudflare.

    El Worker lee de KV (escrito por el admin panel), con fallback a GitHub API y env vars.

    Returns:
        Dict con latest, changelog, notes_es, notes_en, configured.
    """
    if not WORKER_URL:
        return {"latest": "", "updated_at": None, "configured": False}
    try:
        resp = httpx.get(f"{WORKER_URL}/version", timeout=5)
        resp.raise_for_status()
        data = resp.json()
        return {"latest": data.get("latest", ""), "changelog": data.get("changelog", ""), "notes_es": data.get("notes_es", ""), "notes_en": data.get("notes_en", ""), "configured": True}
    except Exception as e:
        return {"latest": "", "updated_at": None, "error": str(e), "configured": True}


@app.post("/api/update-version")
def update_version(body: UpdateVersionRequest, auth: None = Depends(verify_admin)):
    """Actualiza la versión publicada escribiendo en Cloudflare KV via el Worker.

    Args:
        body: UpdateVersionRequest con latest_version, changelog y notas ES/EN.

    Raises:
        HTTPException 500 si WORKER_URL o WORKER_ADMIN_SECRET no están configurados.
        HTTPException 502 si el Worker rechaza la autenticación o falla la conexión.
    """
    if not WORKER_URL or not WORKER_ADMIN_SECRET:
        raise HTTPException(500, "WORKER_URL y WORKER_ADMIN_SECRET no configurados")
    try:
        resp = httpx.post(
            f"{WORKER_URL}/admin/version",
            headers={
                "Content-Type": "application/json",
                "X-Admin-Secret": WORKER_ADMIN_SECRET,
            },
            json=body.model_dump(),
            timeout=10,
        )
        if resp.status_code == 401:
            raise HTTPException(502, "Worker rechazó la autenticación (ADMIN_SECRET incorrecto)")
        resp.raise_for_status()
        return resp.json()
    except httpx.RequestError as e:
        raise HTTPException(502, f"Error de conexión con el Worker: {e}")


# ─── Static UI ───────────────────────────────────────────

from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
import os

STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def index():
    """Sirve el panel de administración HTML estático.

    Returns:
        FileResponse con static/index.html.
    """
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))
