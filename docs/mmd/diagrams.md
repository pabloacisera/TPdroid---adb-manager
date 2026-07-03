# Diagramas de Flujo del Sistema

## Conexión y Autorización de Dispositivo

El siguiente diagrama muestra la máquina de estados que el usuario atraviesa desde que abre la app hasta que accede al dashboard. El frontend controla el avance secuencial (no se puede saltar pasos) y el backend expone los endpoints que determinan cuándo avanzar.

```mermaid
---
id: 274585eb-b61f-4e5a-98af-c8d6e5ffbff9
---
flowchart TD
    A[Usuario abre http://localhost:8080] --> B[Step 1: Preparar teléfono]
    B --> C{¿Usuario hace clic en Mi teléfono está listo?}
    C -->|Sí| D[Step 2: Conectar vía USB]
    C -->|No| B

    D --> E[Frontend polea GET /api/status cada 2 segundos]
    E --> F{¿device_state = device?}
    F -->|Sí| G[Step 3: Autorizar conexión]
    F -->|No| H{¿Timeout 60s?}
    H -->|Sí| I[Mostrar error + botón reintentar]
    I --> E
    H -->|No| E

    G --> J[Frontend polea GET /api/device cada 2 segundos]
    J --> K{¿DeviceInfo autorizado = true?}
    K -->|Sí| L[Step 4: Dashboard]
    K -->|No| M{¿Timeout 60s?}
    M -->|Sí| N[Mostrar mensaje: revisar pantalla del teléfono]
    N --> J
    M -->|No| J

    L --> O[Frontend inicia heartbeat GET /api/status cada 2s]
    O --> P{¿Dispositivo sigue conectado?}
    P -->|Sí| Q[Normal operation: procesos, apps, ads]
    Q --> O
    P -->|No| R[Mostrar banner de desconexión + countdown 5s]
    R --> S{¿Se reconecta antes del timeout?}
    S -->|Sí| T[Ocultar banner + refrescar tab actual + toast]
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

---

## Pipeline de Detección de Juegos

`IsGameApp()` ejecuta 3 estrategias en orden estricto. Apenas una coincide, retorna. Si ninguna coincide, la app no se considera juego. El resultado se usa para decidir si aplicar Triple-Lock (4 comandos) vs bloqueo simple (1 comando) al deshabilitar notificaciones.

```mermaid
flowchart TD
    A[IsGameApp(pkg, permissions)] --> B[pkg en isKnownNonGame?]
    B -->|Sí| C[Retorna false<br/>No es juego]
    B -->|No| D[Contiene segmento<br/>.game / .games / .gaming<br/>game. / games.?]
    D -->|Sí| E[Retorna true<br/>Es juego]
    D -->|No| F[Sufijo 'game' o 'games'?]
    F -->|Sí| E
    F -->|No| G[Contiene engine/SDK conocido?<br/>unity, unreal, cocos,<br/>ironsource, applovin,<br/>vungle, admob, etc.]
    G -->|Sí| E
    G -->|No| H[Retorna false<br/>No es juego]

    style C fill:#374151,stroke:#6B7280
    style E fill:#7c3aed,stroke:#8b5cf6
    style H fill:#374151,stroke:#6B7280
```

**Archivos fuente:** `backend/adb/client.go` (IsGameApp, isKnownNonGame, GetGameSegments, GetGameEngines), `backend/adb/definitions.go`, `cloudflare/worker.js` (GET /definitions)

---

## Clasificación Manual por App (Modal 🔍)

Cuando el usuario hace clic en el botón 🔍 de una app, el frontend llama a `POST /api/apps/classify` que ejecuta 3 estrategias de detección independientes. El modal muestra los resultados de cada una para que el usuario decida si la app es un juego o no, incluso cuando `IsGameApp()` falla.

```mermaid
flowchart TD
    A[Usuario hace clic 🔍 en una app] --> B[POST /api/apps/classify<br/>{ package: \"com.dts.freefireth\" }]

    B --> C[Estrategia 1:<br/>IsGameApp package name]
    B --> D[Estrategia 2:<br/>dumpsys package category]
    B --> E[Estrategia 3:<br/>IsKnownGame publisher prefix]

    C --> F{¿Contiene .game,<br/>unity, ironsource, etc.<br/>y no está en exclusion list?}
    F -->|Sí| G[IsGameApp = true]
    F -->|No| H[IsGameApp = false]

    D --> I[dumpsys package pkg]
    I --> J[Extraer category<br/>categoryOverride]
    J --> K{category == \"GAME\"?}
    K -->|Sí| L[CategoryIsGame = true]
    K -->|No| M[CategoryIsGame = false<br/>o sin datos]

    E --> N[Comparar package contra<br/>~85 prefijos de publishers<br/>com.dts., com.supercell., etc.]
    N --> O{¿Coincide algún<br/>prefijo conocido?}
    O -->|Sí| P[IsKnownGame = true]
    O -->|No| Q[IsKnownGame = false]

    G & H & L & M & P & Q --> R[Modal muestra 3 filas:<br/>Por nombre | Categoría | Publisher]

    R --> S[Usuario interpreta resultados<br/>y decide si aplicar triple-lock]

    style G fill:#7c3aed,stroke:#8b5cf6
    style H fill:#374151,stroke:#6B7280
    style L fill:#7c3aed,stroke:#8b5cf6
    style M fill:#374151,stroke:#6B7280
    style P fill:#22c55e,stroke:#16a34a
    style Q fill:#374151,stroke:#6B7280
```

**Nota**: El método 3 (IsKnownGame) es particularmente útil cuando los otros fallan. Por ejemplo, `com.dts.freefireth` no contiene `.game` ni `unity`, pero su publisher `com.dts.` (Garena) está en la lista de publishers conocidos, por lo que `IsKnownGame` devuelve `true`.

**Archivos fuente:** `backend/adb/classify.go` (IsKnownGame, knownGamePrefixes, GetAppGameCategory, parseCategory), `backend/handlers/classify.go` (POST /api/apps/classify), `backend/ui/js/ui.js` (showClassifyModal)

---

## Activación de Licencia

El activator es un binario independiente  (Go) que se ejecuta durante la instalación. Inicia un servidor HTTP local, abre el navegador, captura el fingerprint del hardware, y envía la solicitud al Worker de Cloudflare. Si es exitosa, guarda un archivo `.lic` firmado con HMAC que el backend valida en cada inicio.

```mermaid
flowchart TD
    A[Instalador ejecuta activator] --> B[Inicia servidor HTTP<br/>en 127.0.0.1:puerto-aleatorio]
    B --> C[Abre navegador con<br/>formulario de activación]
    C --> D[Usuario ingresa<br/>código de licencia + email]
    D --> E{¿código vacío?}
    E -->|Sí| D
    E -->|No| F[getFingerprint]

    F --> G{Sistema operativo?}
    G -->|Windows| H[Attempt 1: wmic csproduct get uuid]
    G -->|Linux| I[Attempt 1: /etc/machine-id]
    G -->|macOS| I
    H --> J{¿Éxito?}
    J -->|Sí| K[SHA-256 del identificador]
    J -->|No| L[Attempt 2: PowerShell CIM]
    L --> M{¿Éxito?}
    M -->|Sí| K
    M -->|No| N[Fallback: MAC address]
    N --> K
    I --> O{¿Éxito?}
    O -->|Sí| K
    O -->|No| N

    K --> P[POST /activar al Worker<br/>body: {codigo, hw_id, email}]
    P --> Q{Rate limit ok?}
    Q -->|No| R[403 Too Many Requests]
    Q -->|Sí| S[Buscar código en Supabase]
    S --> T{¿Código existe?}
    T -->|No| U[Error: Código inválido]
    T -->|Sí| V{¿Revocado?}
    V -->|Sí| W[Error: Licencia revocada]
    V -->|No| X{¿Ya usado?}
    X -->|Sí| Y[Error: Código ya utilizado]
    X -->|No| Z[UPDATE Supabase:<br/>usado=true, hw_id, fecha]
    Z --> AA[Generar .lic firmado<br/>HMAC SHA-256]
    AA --> AB[Devolver .lic al activator]
    AB --> AC[Guardar .lic en disco<br/>~/.config/tpdroid/license.lic<br/>o %APPDATA%/TPDroid/]
    AC --> AD[Exit code 0<br/>Activación exitosa]

    style U fill:#ef4444,stroke:#dc2626,color:#fff
    style W fill:#ef4444,stroke:#dc2626,color:#fff
    style Y fill:#ef4444,stroke:#dc2626,color:#fff
    style AD fill:#22c55e,stroke:#16a34a,color:#fff
```

**Archivos fuente:** `activator/main.go`, `activator/fingerprint.go`, `cloudflare/worker.js` (POST /activar, POST /revalidar), `backend/licensing/client.go`, `backend/licensing/middleware.go`

---

## Escáner de Anuncios (Ads Scanner)

El ads scanner ejecuta 3 comandos `dumpsys` en goroutines paralelas. Cada uno detecta un vector de anuncio diferente. Los resultados se agregan por package y se presentan como fuentes de anuncio con razones asociadas.

```mermaid
flowchart TD
    A[GET /api/ads/scan] --> B[Resolver serial]
    B --> C{Lanzar 3 goroutines<br/>en paralelo}

    C --> D[Goroutine 1:<br/>dumpsys notification --noredact]
    C --> E[Goroutine 2:<br/>dumpsys alarm]
    C --> F[Goroutine 3:<br/>dumpsys window windows]

    D --> G[Parsear notificaciones activas<br/>por package + canales]
    E --> H[Parsear alarms repetitivas<br/>con tags de ad SDKs]
    F --> I[Parsear overlays activos<br/>TYPE_APPLICATION_OVERLAY]

    G --> J[Agrupar packages<br/>únicos de los 3 orígenes]
    H --> J
    I --> J

    J --> K[Para cada package<br/>determinar razones]

    K --> L{¿Tiene notificaciones activas?}
    L -->|Sí| M{¿Contiene browser/web/push<br/>en el channel name?}
    M -->|Sí| N[Añadir razón: web_push]
    M -->|No| O[Añadir razón: active_notif]
    L -->|No| P{¿Tiene alarms de ad SDK?}
    P -->|Sí| Q[Añadir razón: ad_alarm]
    P -->|No| R{¿Tiene overlay activo?}
    R -->|Sí| S[Añadir razón: overlay_window]
    R -->|No| T[Package sin razones<br/>(se omite)]

    N & O & Q & S --> U[Consultar estado actual:<br/>notifications blocked?<br/>overlay revoked?]
    U --> V[Retornar AdEntries<br/>con package, razones,<br/>canales, estado bloqueo]
```

**Archivos fuente:** `backend/handlers/ads.go`, `backend/adb/client.go` (ScanAdSources, GetActiveNotifications, GetAdAlarms, GetActiveOverlays)
