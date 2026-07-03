# Feature: Game Notification Triple-Lock

## El problema

Los juegos en Android usan múltiples capas para generar notificaciones. Un simple `appops set POST_NOTIFICATION deny` no es suficiente porque muchos juegos registran canales de notificación a nivel de sistema que persisten incluso después del bloqueo básico.

## Triple-Lock

Para apps detectadas como juegos, se aplican 4 comandos en lugar de 1:

| Comando | Propósito |
|---------|-----------|
| `appops set <pkg> POST_NOTIFICATION deny` | Bloqueo nivel appops |
| `pm revoke <pkg> android.permission.POST_NOTIFICATIONS` | Revocar permiso runtime |
| `pm set-permission-flags <pkg> android.permission.POST_NOTIFICATIONS user-set` | Marcar como "user-set" para que el SO no lo reactive |
| `pm clear-permission-flags <pkg> android.permission.POST_NOTIFICATIONS user-fixed` | Limpiar "user-fixed" para permitir re-activación futura |

Los errores de `pm` en Android < 13 se ignoran silenciosamente.

## Detección de juegos (automática)

`IsGameApp()` en `backend/adb/client.go` usa 3 estrategias en orden:

1. **Exclusion list** (~400 prefijos conocidos como `com.google.`, `com.microsoft.`, `com.facebook.`, `com.whatsapp.`). Si el package coincide con algún prefijo, se descarta inmediatamente como no-juego.

2. **Segmentos en el package name**: busca `.game`, `.games`, `.gaming`, `game.`, `games.` en cualquier posición, o sufijo `game`/`games`.

3. **SDKs de juegos/ads conocidos**: detecta engines como `unity`, `unreal`, `cocos`, y ad-SDKs como `ironsource`, `applovin`, `vungle`, `admob`, `chartboost`, `tapjoy` en el package name.

## Clasificación manual por app (🔍)

Junto a cada app en la tabla hay un botón con icono de gamepad. Al hacer clic, se abre un modal que muestra 3 métodos de detección:

1. **Por nombre (IsGameApp)**: El método automático descrito arriba. Busca keywords de juegos en el package name. Da "SÍ" o "NO".

2. **Por categoría de Play Store**: Ejecuta `dumpsys package <pkg>` y extrae el campo `category` (o `categoryOverride`). Si la categoría es `GAME`, muestra "SÍ". Limitación: muchos juegos reales no tienen categoría o tienen una incorrecta.

3. **Publisher conocido (IsKnownGame)**: Compara el package name contra una lista curada de ~85 prefijos de publishers conocidos de juegos (`com.dts.`, `com.supercell.`, `com.tencent.`, `com.activision.`, etc.). Si el publisher está en la lista, muestra "SÍ" en verde.

### Limitaciones del sistema

- **IsGameApp()** solo detecta juegos cuyo package name contiene keywords explícitas (`.game`, `unity`, etc.). Juegos como Free Fire (`com.dts.freefireth`) o puzzles como `water.sortpuz.puzzle.sort` no son detectados porque sus package names no contienen estas señales.
- **Categoría de Play Store**: El campo `category` de Android no siempre está presente. Muchos juegos legítimos no tienen categoría o tienen una categoría genérica no relacionada.
- **Publisher conocido**: Este método puede ayudar cuando los otros fallan. Si el creador de la app es un publisher conocido de juegos (ej. Garena para Free Fire), es muy probable que la app sea un juego, aunque no esté categorizado como tal. Sin embargo, ningún método es 100% certero — todos dependen de convenciones de nomenclatura que el desarrollador de la app puede no seguir.

### Cómo usar el botón 🔍

1. Ir al tab **Apps & Notifications**
2. Buscar la app por nombre (ej. "freefire")
3. Hacer clic en el icono 🎮 (gamepad) en la fila de la app
4. Revisar el modal:
   - Si **Publisher conocido** dice "SÍ" (verde), la app pertenece a un publisher de juegos. Es muy probable que sea un juego, incluso si los otros métodos dicen "NO".
   - Usar esta información para decidir si aplicar el triple-lock al deshabilitar notificaciones.

### Actualización remota de prefijos

La lista de publishers conocidos se obtiene desde el Worker de Cloudflare (`GET /definitions`) al iniciar el backend, con fallback a la lista hardcodeada. Esto permite agregar nuevos publishers sin recompilar. Ver `docs/remote-definitions.md`.

## Frontend

- La columna Package muestra un badge `🎮 Game` (púrpura) cuando `is_game === true`
- Los botones de notificaciones incluyen `data-is-game`
- Al desactivar, el toast incluye "— deep lock applied" / "— bloqueo profundo aplicado"
- El badge usa clase `.badge-game` con color `#7c3aed`
- Cada app tiene un botón 🔍 que abre el modal de clasificación con 3 métodos

## Diagrama de flujo — Triple-Lock

El siguiente diagrama de secuencia muestra la interacción entre los componentes cuando el usuario deshabilita notificaciones de un juego detectado:

```mermaid
sequenceDiagram
    participant U as Usuario
    participant F as Frontend (app.js)
    participant B as Backend Go (handlers/apps.go)
    participant A as ADB Client (adb/client.go)
    participant D as Dispositivo Android

    U->>F: Clic en "Desactivar notificaciones"
    F->>B: POST /api/apps/disable-notification<br/>{ package, is_game: true }
    B->>B: Validar IsSystemProcess (HTTP 403 si es sistema)
    B->>A: DisableNotifications(serial, pkg, isGame=true)

    Note over A,D: Triple-Lock (4 comandos ADB)
    A->>D: appops set POST_NOTIFICATION deny
    A->>D: pm revoke POST_NOTIFICATIONS
    A->>D: pm set-permission-flags user-set
    A->>D: pm clear-permission-flags user-fixed

    Note over A,D: pm errors se silencian en Android < 13
    D-->>A: OK (o error ignorado)

    A-->>B: nil (success)
    B->>B: GetNotificationStatus para verificar
    B-->>F: { success, verified, message }
    F->>U: Toast: "Notificaciones desactivadas<br/>— bloqueo profundo aplicado"
```

## Archivos involucrados

| Archivo | Cambio |
|---------|--------|
| `backend/adb/client.go` | `IsGameApp()`, `isKnownNonGame()`, modificación de `DisableNotifications`/`EnableNotifications` para aceptar `isGame` |
| `backend/adb/classify.go` | `IsKnownGame()`, `knownGamePrefixes`, `parseCategory()`, `GetAppGameCategory()`, `GetAppDumpsysRaw()` |
| `backend/adb/definitions.go` | `KnownGamePrefixes` en `RemoteDefinitions`, getter `GetKnownGamePrefixes()` con fallback |
| `backend/handlers/classify.go` | `POST /api/apps/classify`, `GET /api/apps/dumpsys-raw` |
| `backend/handlers/apps.go` | Handlers leen `is_game` del body |
| `backend/ui/js/api.js` | `disableNotification()`/`enableNotification()` envían `is_game`, `classifyApp()` |
| `backend/ui/js/ui.js` | `renderAppsTable()` muestra badge + `data-is-game` + botón 🔍, `showClassifyModal()` |
| `backend/ui/js/app.js` | Click handlers para classify y disable/enable |
| `backend/ui/js/i18n.js` | Claves `badges.game`, `toast.gameLocked`, `classify.*` |
| `backend/ui/css/styles.css` | `.badge-game`, `.btn-classify` |
| `cloudflare/worker.js` | `known_game_prefixes` en `GET /definitions` |
