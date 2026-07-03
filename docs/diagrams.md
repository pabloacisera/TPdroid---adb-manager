# Diagramas de Flujo del Sistema

## Conexión y Autorización de Dispositivo

El siguiente diagrama muestra la máquina de estados que el usuario atraviesa desde que abre la app hasta que accede al dashboard. El frontend controla el avance secuencial (no se puede saltar pasos) y el backend expone los endpoints que determinan cuándo avanzar.

```mermaid
flowchart TD
    A[Usuario abre http://localhost:8080] --> B[Step 1: Preparar teléfono]
    B --> C{¿Usuario hace clic en\n"Mi teléfono está listo"?}
    C -->|Sí| D[Step 2: Conectar vía USB]
    C -->|No| B

    D --> E[Frontend polea GET /api/status\ncada 2 segundos]
    E --> F{¿device_state = device?}
    F -->|Sí| G[Step 3: Autorizar conexión]
    F -->|No| H{¿Timeout 60s?}
    H -->|Sí| I[Mostrar error + botón reintentar]
    I --> E
    H -->|No| E

    G --> J[Frontend polea GET /api/device\ncada 2 segundos]
    J --> K{¿DeviceInfo\nauthorized = true?}
    K -->|Sí| L[Step 4: Dashboard]
    K -->|No| M{¿Timeout 60s?}
    M -->|Sí| N[Mostrar mensaje:\nrevisar pantalla del teléfono]
    N --> J
    M -->|No| J

    L --> O[Frontend inicia heartbeat\nGET /api/status cada 2s]
    O --> P{¿Dispositivo sigue\nconectado?}
    P -->|Sí| Q[Normal operation:\nprocesos, apps, ads]
    Q --> O
    P -->|No| R[Mostrar banner de\ndesconexión + countdown 5s]
    R --> S{¿Se reconecta\nantes del timeout?}
    S -->|Sí| T[Ocultar banner +\nrefrescar tab actual + toast]
    T --> O
    S -->|No| B
```

**Archivos fuente:** `backend/handlers/status.go`, `backend/handlers/device.go`, `backend/handlers/handler.go`, `backend/ui/js/app.js`

---

## Remote Definitions con Fallback Local

El backend fetchea las listas de detección (exclusiones de juegos, keywords de ads, engines, segmentos) desde el Worker de Cloudflare al iniciar. Si el Worker no responde o devuelve datos vacíos, se usa el fallback hardcodeado en `backend/adb/client.go`. El acceso es lock-free via `atomic.Value`.

```mermaid
flowchart TD
    A[Backend inicia] --> B[Goroutine:\nFetchAndApplyRemoteDefinitions]
    B --> C[GET /definitions al Worker]
    C --> D{Worker responde\ncon JSON válido?}
    D -->|Sí| E{¿Datos no vacíos?}
    E -->|Sí| F[Actualizar atomic.Value\ncon RemoteDefinitions]
    E -->|No| G[Mantener fallback local\nhardcodeado]
    D -->|No| G

    F --> H[Getters usan datos remotos:\nGetKnownNonGamePrefixes,\nGetAdKeywords, etc.]
    G --> H

    H --> I[Si getter encuentra datos\nen remote → usa esos]
    I --> J[Si no → devuelve\nlista hardcodeada]
```

**Archivos fuente:** `backend/adb/definitions.go`, `backend/adb/client.go`, `cloudflare/worker.js`

---

### (Planeado, no implementado aún) Flujo de Pago

La integración con Mercado Pago está en el roadmap (`docs/roadmap.md`) como pendiente para v0.3.0. Cuando se implemente, el flujo será:

```
Cliente → Landing (clic en "Comprar") → Checkout MP → Webhook → Worker → Supabase → Email con código
```

No se diagrama en detalle porque el código actual no contiene esta integración.
