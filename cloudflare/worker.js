// Cloudflare Worker — Sistema de Licencias TPDroid
// Endpoints:
//   POST /admin/version  — Actualiza versión en KV (admin)
//   POST /activar        — Activa un código con un hw_id
//   POST /revalidar      — Revalida un archivo .lic existente

// Environment variables:
//   SUPABASE_URL        — https://<project>.supabase.co
//   SUPABASE_SERVICE_KEY — service_role key (admin)
//   LICENSE_SECRET      — secreto para HMAC

// KV namespace: CONFIG (bound in wrangler.toml)
//   Keys: latest_version, changelog, notes_es, notes_en, updated_at

// ─── Rate limiting (in-memory sliding window) ──────────
// Nota: en producción con múltiples isolates esto es aproximado,
// pero sigue siendo una barrera efectiva contra fuerza bruta.
const rateLimitWindows = {
  '/admin/version': { max: 10, windowSec: 60 },
  '/activar':       { max: 5,  windowSec: 60 },
  '/revalidar':     { max: 30, windowSec: 60 },
  '/revocar':       { max: 10, windowSec: 60 },
  '/version':       { max: 60, windowSec: 60 },
  '/definitions':   { max: 60, windowSec: 60 },
};

const rateLimitStore = new Map();

/**
 * Limpia timestamps expirados del rate limit store.
 * @param {string} key - Clave del rate limit (path:ip).
 * @param {number} windowMs - Ventana de tiempo en milisegundos.
 * @returns {number[]} Timestamps aún vigentes.
 */
function cleanOldTimestamps(key, windowMs) {
  const now = Date.now();
  const timestamps = rateLimitStore.get(key) || [];
  const filtered = timestamps.filter(t => now - t < windowMs);
  if (filtered.length === 0) {
    rateLimitStore.delete(key);
  } else {
    rateLimitStore.set(key, filtered);
  }
  return filtered;
}

/**
 * Verifica si una request supera el límite de rate para su ruta.
 * Usa sliding window en memoria (aproximado en multi-isolate).
 * @param {string} path - Ruta del endpoint.
 * @param {string} clientIp - IP del cliente.
 * @returns {boolean} true si la request está dentro del límite.
 */
function checkRateLimit(path, clientIp) {
  const cfg = rateLimitWindows[path];
  if (!cfg) return true;
  const key = `${path}:${clientIp}`;
  const windowMs = cfg.windowSec * 1000;
  const recent = cleanOldTimestamps(key, windowMs);
  if (recent.length >= cfg.max) {
    return false;
  }
  recent.push(Date.now());
  rateLimitStore.set(key, recent);
  return true;
}

export default {
  /**
   * Maneja todas las requests entrantes al Worker.
   * Enruta por método + path, aplica CORS preflight y rate limiting.
   * @param {Request} request
   * @param {{ SUPABASE_URL: string, SUPABASE_SERVICE_KEY: string, LICENSE_SECRET: string, CONFIG: KVNamespace, ADMIN_SECRET: string, LATEST_VERSION?: string, CHANGELOG?: string, NOTES_ES?: string, NOTES_EN?: string }} env
   * @returns {Promise<Response>}
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method;

    // CORS preflight
    if (method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Secret',
        },
      });
    }

    const clientIp = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';

    // Rate limiting applies to all endpoints
    if (!checkRateLimit(url.pathname, clientIp)) {
      return jsonResponse({ error: 'Demasiadas solicitudes. Intente nuevamente en un minuto.' }, 429);
    }

    // Route by method + path
    if (method === 'GET') {
      switch (url.pathname) {
        case '/version':
          return handleGetVersion(env);
        case '/definitions':
          return handleGetDefinitions(env);
        default:
          return jsonResponse({ error: 'Not found' }, 404);
      }
    }

    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    try {
      switch (url.pathname) {
        case '/admin/version':
          return handleAdminVersion(request, env);
        case '/activar':
          return handleActivar(request, env);
        case '/revalidar':
          return handleRevalidar(request, env);
        case '/revocar':
          return handleRevocar(request, env);
        default:
          return jsonResponse({ error: 'Not found' }, 404);
      }
    } catch (err) {
      return jsonResponse({ error: err.message }, 500);
    }
  },
};

// ─── Handlers ──────────────────────────────────────────

/**
 * Activa un código de licencia vinculándolo a un HW ID.
 * Valida el código en Supabase, lo marca como usado, y genera archivo .lic firmado con HMAC.
 * @param {Request} request
 * @param {*} env
 * @returns {Promise<Response>}
 */
async function handleActivar(request, env) {
  const { codigo, hw_id, email } = await request.json();

  if (!codigo || !hw_id) {
    return jsonResponse({ error: 'codigo y hw_id son requeridos' }, 400);
  }

  // 1. Buscar código en Supabase
  const licencia = await queryLicencia(env, codigo);
  if (!licencia) {
    return jsonResponse({ error: 'Código de licencia inválido' }, 404);
  }

  if (licencia.revocado) {
    return jsonResponse({ error: 'Esta licencia ha sido revocada' }, 403);
  }

  if (licencia.usado) {
    return jsonResponse({ error: 'Código de licencia ya utilizado' }, 409);
  }

  // 2. Marcar como usado
  const now = new Date().toISOString();
  const updateFields = {
    usado: true,
    hw_id: hw_id,
    fecha_activacion: now,
  };
  if (email) {
    updateFields.email = email;
  }
  const updated = await updateLicencia(env, codigo, updateFields);

  if (!updated) {
    return jsonResponse({ error: 'Error al activar la licencia' }, 500);
  }

  // 3. Generar .lic (firmado con HMAC)
  const licFile = await buildLicFile(codigo, hw_id, now, env.LICENSE_SECRET);

  return jsonResponse({
    success: true,
    message: 'Licencia activada correctamente',
    lic: licFile,
  });
}

/**
 * Revalida un archivo .lic existente. Checks:
 * 1. Firma HMAC del .lic es válida
 * 2. HW ID actual coincide con el registrado
 * 3. Licencia sigue activa en Supabase (no revocada)
 * @param {Request} request
 * @param {*} env
 * @returns {Promise<Response>}
 */
async function handleRevalidar(request, env) {
  const { lic, current_hw_id } = await request.json();

  if (!lic || !current_hw_id) {
    return jsonResponse({ error: 'lic y current_hw_id son requeridos' }, 400);
  }

  // 1. Validar HMAC
  const expectedHmac = await computeHmac(
    lic.codigo + lic.hw_id + lic.issued,
    env.LICENSE_SECRET
  );

  if (lic.hmac !== expectedHmac) {
    return jsonResponse({ error: 'Firma de licencia inválida' }, 401);
  }

  // 2. Validar que el hw_id coincida con el actual
  if (lic.hw_id !== current_hw_id) {
    return jsonResponse({ error: 'Esta licencia no corresponde a este equipo' }, 403);
  }

  // 3. Validar contra Supabase
  const dbLic = await queryLicencia(env, lic.codigo);
  if (!dbLic) {
    return jsonResponse({ error: 'Licencia no encontrada en el servidor' }, 404);
  }

  if (dbLic.revocado) {
    return jsonResponse({ error: 'Esta licencia ha sido revocada' }, 403);
  }

  if (dbLic.hw_id !== lic.hw_id) {
    return jsonResponse({ error: 'La licencia fue registrada con otro equipo' }, 403);
  }

  return jsonResponse({
    success: true,
    message: 'Licencia válida',
    hw_id: lic.hw_id,
    issued: lic.issued,
  });
}

/**
 * Revoca una licencia activa en Supabase. Requiere header X-Admin-Secret.
 * @param {Request} request
 * @param {*} env
 * @returns {Promise<Response>}
 */
async function handleRevocar(request, env) {
  // Requiere header de autenticación para proteger el endpoint
  const adminSecret = request.headers.get('X-Admin-Secret');
  if (!adminSecret || adminSecret !== env.ADMIN_SECRET) {
    return jsonResponse({ error: 'No autorizado' }, 401);
  }

  const { codigo } = await request.json();
  if (!codigo) {
    return jsonResponse({ error: 'codigo es requerido' }, 400);
  }

  const licencia = await queryLicencia(env, codigo);
  if (!licencia) {
    return jsonResponse({ error: 'Código no encontrado' }, 404);
  }

  if (licencia.revocado) {
    return jsonResponse({ error: 'La licencia ya estaba revocada' }, 409);
  }

  const ok = await updateLicencia(env, codigo, { revocado: true });
  if (!ok) {
    return jsonResponse({ error: 'Error al revocar la licencia' }, 500);
  }

  return jsonResponse({ success: true, message: `Licencia ${codigo} revocada` });
}

// ─── GET /version ──────────────────────────────────────
// Fallback chain: KV → GitHub API → env var

/**
 * Retorna la última versión disponible. Cadena de fallback: KV → GitHub API → env var.
 * @param {*} env
 * @returns {Promise<Response>}
 */
async function handleGetVersion(env) {
  const kvLatest = env.CONFIG ? await env.CONFIG.get('latest_version') : null;
  if (kvLatest) {
    const changelog = await env.CONFIG.get('changelog') || '';
    const notesES   = await env.CONFIG.get('notes_es') || '';
    const notesEN   = await env.CONFIG.get('notes_en') || '';
    return jsonResponse({
      latest: kvLatest,
      download_url: 'https://github.com/pabloacisera/TPdroid---adb-manager/releases/latest',
      changelog,
      notes_es: notesES,
      notes_en: notesEN,
    });
  }

  // Fallback: GitHub API
  try {
    const res = await fetch(
      'https://api.github.com/repos/pabloacisera/TPdroid---adb-manager/releases/latest',
      { headers: { 'User-Agent': 'TPdroid-worker' } }
    );
    if (res.ok) {
      const data = await res.json();
      const latest = (data.tag_name || '').replace(/^v/, '');
      if (latest) {
        return jsonResponse({
          latest,
          download_url: data.html_url,
          changelog: data.body || '',
          notes_es: '',
          notes_en: '',
        });
      }
    }
  } catch (_) {
    // fall through to env var
  }

  // Final fallback: env vars
  return jsonResponse({
    latest:    env.LATEST_VERSION || '0.2.0',
    download_url: 'https://github.com/pabloacisera/TPdroid---adb-manager/releases/latest',
    changelog: env.CHANGELOG || '',
    notes_es:  env.NOTES_ES  || '',
    notes_en:  env.NOTES_EN  || '',
  });
}

// ─── POST /admin/version ───────────────────────────────

/**
 * Actualiza la versión y notas en KV. Autenticado con X-Admin-Secret.
 * Usado por el admin panel (FastAPI) para publicar nuevas versiones.
 * @param {Request} request
 * @param {*} env
 * @returns {Promise<Response>}
 */
async function handleAdminVersion(request, env) {
  const adminSecret = request.headers.get('X-Admin-Secret');
  if (!adminSecret || adminSecret !== env.ADMIN_SECRET) {
    return jsonResponse({ error: 'No autorizado' }, 401);
  }

  if (!env.CONFIG) {
    return jsonResponse({ error: 'KV namespace no configurado' }, 500);
  }

  const body = await request.json();
  const { latest_version, changelog, notes_es, notes_en } = body;

  if (!latest_version || typeof latest_version !== 'string') {
    return jsonResponse({ error: 'latest_version es requerido' }, 400);
  }

  const now = new Date().toISOString();
  await env.CONFIG.put('latest_version', latest_version.trim());
  await env.CONFIG.put('updated_at', now);

  if (changelog) await env.CONFIG.put('changelog', changelog);
  else await env.CONFIG.delete('changelog');

  if (notes_es) await env.CONFIG.put('notes_es', notes_es);
  else await env.CONFIG.delete('notes_es');

  if (notes_en) await env.CONFIG.put('notes_en', notes_en);
  else await env.CONFIG.delete('notes_en');

  return jsonResponse({
    success: true,
    message: `Versión actualizada a ${latest_version}`,
    updated_at: now,
  });
}

// ─── GET /definitions ──────────────────────────────────

/**
 * Retorna las definiciones remotas (exclusion lists, keywords de ads, engines, segmentos).
 * El backend las fetchea al startup y las cachea con atomic.Value.
 * @param {*} env
 * @returns {Promise<Response>}
 */
async function handleGetDefinitions(env) {
  return jsonResponse({
    known_non_game_prefixes: [
      "com.whatsapp", "com.facebook.katana", "com.facebook.orca",
      "com.facebook.lite", "com.facebook.mlite", "com.facebook.work",
      "com.instagram.android", "com.twitter.android", "com.linkedin.android",
      "com.snapchat.android", "com.zhiliaoapp.musically",
      "org.telegram.messenger", "org.telegram.plus", "org.telegram.bifrost",
      "com.discord", "com.slack", "com.reddit.frontpage",
      "com.pinterest", "com.tumblr", "com.viber.voip",
      "com.wechat", "com.linecorp", "com.kakao.talk",
      "com.kakao.story", "com.google.android.apps.messaging",
      "com.google.android.dialer", "com.google.android.apps.tachyon",
      "us.zoom.videomeetings", "com.skype.raider", "com.microsoft.teams",
      "com.verizon.messaging", "com.textra", "com.samsung.android.messaging",
      "com.android.mms", "com.android.dialer", "com.android.contacts",
      "com.simplemobiletools.smsmessenger", "com.signal",
      "com.android.chrome", "org.mozilla.firefox", "org.mozilla.firefox_beta",
      "org.mozilla.fenix", "org.mozilla.focus", "com.microsoft.emmx",
      "com.opera.browser", "com.opera.mini", "com.brave.browser",
      "com.sec.android.app.sbrowser", "com.duckduckgo.mobile.android",
      "com.vivaldi.browser", "com.kiwi.browser", "com.google.android.webview",
      "com.google.android.gm", "com.google.android.apps.maps",
      "com.google.android.apps.docs", "com.google.android.apps.photos",
      "com.google.android.apps.drive", "com.google.android.calendar",
      "com.google.android.keep", "com.google.android.apps.youtube",
      "com.google.android.youtube", "com.google.android.play.games",
      "com.google.android.googlequicksearchbox", "com.google.android.apps.news",
      "com.google.android.apps.translate", "com.google.android.apps.nbu.files",
      "com.google.android.apps.walletnfcrel",
      "com.google.android.apps.subscriptions.red",
      "com.google.android.apps.authenticator2",
      "com.google.android.apps.podcasts", "com.google.android.apps.youtube.music",
      "com.google.android.apps.magazines", "com.google.android.apps.fitness",
      "com.google.android.apps.nest", "com.google.android.apps.recorder",
      "com.google.android.apps.wellbeing", "com.google.android.apps.plus",
      "com.google.android.apps.tips", "com.google.android.gms",
      "com.google.android.gsf", "com.google.android.vending",
      "com.android.vending", "com.google.android.setupwizard",
      "com.google.android.syncadapters", "com.google.android.apps.books",
      "com.google.android.apps.cloudprint",
      "com.google.android.apps.documentation", "com.google.android.apps.mapslite",
      "com.google.android.apps.music", "com.google.android.apps.scholar",
      "com.google.android.apps.uploader", "com.google.android.backuptransport",
      "com.google.android.configupdater", "com.google.android.ext.services",
      "com.google.android.ext.shared", "com.google.android.gallery3d",
      "com.google.android.contacts", "com.google.android.deskclock",
      "com.google.android.launcher", "com.google.android.calculator",
      "com.google.android.gms", "com.google.android.gsf",
      "com.google.android.gsf.login", "com.google.android.syncadapters",
      "com.google.android.partnersetup", "com.google.android.feedback",
      "com.google.android.tag", "com.google.android.printservice.recommendation",
      "com.microsoft.office.word", "com.microsoft.office.excel",
      "com.microsoft.office.powerpoint", "com.microsoft.office.outlook",
      "com.microsoft.office.onenote", "com.microsoft.skydrive",
      "com.microsoft.teams", "com.microsoft.bing",
      "com.microsoft.rdc.android", "com.microsoft.office.officehub",
      "com.microsoft.office.office365", "com.microsoft.office.outlook",
      "com.microsoft.office.platform", "com.microsoft.office.storage",
      "com.microsoft.sharepoint", "com.microsoft.yammer",
      "com.microsoft.flow", "com.microsoft.powerapps",
      "com.adobe.reader", "com.adobe.psmobile",
      "com.adobe.lrmobile", "com.adobe.scan.android",
      "com.adobe.spark", "com.adobe.behance", "com.adobe.creativecloud",
      "com.adobe.phonegap", "com.adobe.premiereclip",
      "com.spotify.music", "com.netflix.mediaclient",
      "com.amazon.avod.thirdpartyclient", "com.disney.disneyplus",
      "com.hbo.hbonow", "com.hbo.max", "com.hulu.plus",
      "com.peacocktv.peacockandroid", "com.paramountplus",
      "com.apple.android.music", "com.deezer.android", "com.tidal.main",
      "com.soundcloud.android", "com.pandora.android", "com.shazam.android",
      "com.vlc.player", "com.mxtech.videoplayer",
      "com.amazon.mp3", "com.amazon.music",
      "com.youtube", "com.spotify", "com.plexapp.android",
      "com.plexapp.plex", "com.roku.web", "com.crunchyroll",
      "com.google.android.apps.youtube.music",
      "com.paypal.android.p2pmobile", "com.venmo",
      "com.squareup.cash", "com.chase.sig.android",
      "com.bankofamerica", "com.wf.wellsfargo",
      "us.hsbc.hsbcus", "com.citi.citimobile", "com.usaa.mobile",
      "com.americanexpress.android.acctsvcs", "com.capitalone.mobile",
      "net.firstdata.vfi", "com.walmart.wireless.citi",
      "com.scotiabank", "com.tdbank", "com.ally",
      "com.consolidated.tcfbank", "com.navyfederal",
      "com.vanguard", "com.fidelity.retail", "com.schwab.mobile",
      "com.robinhood", "com.coinbase.android",
      "com.binance", "com.kraken", "com.crypto.exchange",
      "com.bitcoin.app", "com.blockchain",
      "com.amazon.mShop.android", "com.amazon.mshop",
      "com.ebay.mobile", "com.walmart.android", "com.etsy.android",
      "com.alibaba.aliexpress", "com.shopee",
      "com.mercadopago", "com.mercadolibre",
      "com.shopify.shop", "com.ubercab", "com.lyft",
      "com.didiglobal", "com.grab", "com.gojek",
      "com.olx", "com.craigslist", "com.letgo",
      "com.wish", "com.alibaba.intl", "com.aliexpress",
      "com.rakuten", "com.target.android", "com.bestbuy",
      "com.home.depot", "com.lowes", "com.costco",
      "com.ubercab.eats", "com.dd.doordash", "com.grubhub.android",
      "com.seamless", "com.postmates", "com.justeat",
      "com.deliveroo", "com.takeaway", "com.hellofresh",
      "com.blueapron", "com.shipt",
      "com.evernote", "com.trello", "com.asana.app",
      "com.anydo", "com.todoist", "com.lastpass.lpandroid",
      "com.onelogin", "com.onepassword", "com.bitwarden",
      "com.box.android", "com.dropbox.android",
      "com.dropbox.paper", "com.eg.android.AlipayGphone",
      "com.weather", "com.weather.Weather",
      "com.teamviewer.teamviewer", "com.anydesk.android",
      "com.realvnc.viewer.android", "com.cloudflare.onedotonedotonedotone",
      "com.nordvpn.android", "com.expressvpn.vpn",
      "com.protonvpn.android", "com.cisco.anyconnect",
      "com.wireguard.android", "com.openvpn",
      "com.tailscale", "com.zerotier",
      "com.google.android.apps.fitness",
      "com.samsung.android.app.shealth", "com.myfitnesspal.android",
      "com.strava", "com.fitbit.FitbitMobile", "com.nike.plusgps",
      "com.getsomeheadspace.android", "com.calm.android",
      "com.underarmour.android", "com.endomondo.android",
      "com.runtastic.android", "com.mapmyrun",
      "com.zhiliaoapp.musically", "com.keek", "com.jefit",
      "com.loseit", "com.noom", "com.ww.weightwatchers",
      "com.azumio", "com.sleepcycle",
      "com.google.android.apps.maps", "com.waze",
      "com.ubercab", "com.lyft", "com.didiglobal",
      "com.airbnb.android", "com.booking", "com.expedia.bookings",
      "com.tripadvisor.tripadvisor", "com.opentable",
      "com.hertz", "com.avis", "com.sixrent",
      "com.hilton.android", "com.marriott.mrt", "com.ihg",
      "com.orbitz", "com.kayak.android", "com.skyscanner",
      "com.momondo", "com.rome2rio",
      "com.google.android.apps.nbu.files",
      "com.estrongs.android.pop", "com.pluto.solid.explorer",
      "com.maxmpz.audioplayer", "org.videolan.vlc",
      "com.speedtest.android", "org.wikipedia",
      "com.imdb.mobile", "com.duolingo",
      "com.grammarly.android", "com.quora.android",
      "com.medium.reader", "com.spotlight",
      "com.amazon.mShop.android", "com.amazon.avod.thirdpartyclient",
      "com.amazon.mp3", "com.amazon.kindle",
      "com.amazon.dee.app", "com.amazon.photos",
      "com.amazon.clouddrive.photos", "com.amazon.audio",
      "com.amazon.shh", "com.amazon.kindle",
      "com.sec.android.app.launcher", "com.samsung.android.app.shealth",
      "com.samsung.android.spay", "com.samsung.android.app.members",
      "com.samsung.android.app.notes", "com.sec.android.app.sbrowser",
      "com.samsung.android.calendar", "com.samsung.android.contacts",
      "com.samsung.android.messaging", "com.samsung.android.gallery",
      "com.samsung.android.game.gamehome", "com.samsung.android.samsungpass",
      "com.samsung.android.wallet", "com.samsung.android.bixby",
      "com.samsung.android.app.reminder", "com.samsung.android.app.contacts",
      "com.samsung.android.app.clock", "com.samsung.android.app.settings",
      "com.samsung.android.app.tips", "com.samsung.android.voc",
      "com.samsung.android.oneconnect", "com.samsung.android.scloud",
      "com.samsung.android.sdk", "com.samsung.android.kgclient",
      "com.samsung.android.providers", "com.samsung.android.themestore",
      "com.samsung.android.calendar", "com.samsung.android.weather",
      "com.samsung.android.video", "com.samsung.android.music",
      "com.samsung.android.app.watchmanager", "com.samsung.android.gear",
      "com.miui.", "com.xiaomi.", "com.mi.global.",
      "com.miui.securitycenter", "com.miui.cleanmaster",
      "com.miui.notes", "com.miui.gallery", "com.miui.player",
      "com.miui.browser", "com.miui.store", "com.miui.video",
      "com.miui.weather2", "com.miui.voiceassist", "com.miui.screenrecorder",
      "com.miui.compass", "com.miui.securityadd", "com.miui.personalassistant",
      "com.miui.calculator", "com.miui.backup", "com.miui.voiceassist",
      "com.miui.cloudbackup", "com.miui.cloudservice",
      "com.miui.virtualsim", "com.miui.weather",
      "com.miui.systemui", "com.miui.home", "com.miui.face",
      "com.huawei.", "com.android.huawei.",
      "com.huawei.android.", "com.huawei.systemmanager",
      "com.huawei.wallet", "com.huawei.health",
      "com.huawei.hwstartupguide", "com.huawei.hwid",
      "com.oneplus.", "com.oppo.", "com.vivo.",
      "com.realme.", "com.heytap.", "com.coloros.",
      "com.sonyericsson.", "com.sonymobile.", "com.lge.",
      "com.motorola.", "com.htc.", "com.nokia.",
      "com.bbm.", "com.blackberry.", "com.cyanogen.",
      "com.mediatek.", "com.qualcomm.", "com.tcl.",
      "com.zte.", "com.lenovo.", "com.asus.", "com.acer.",
      "com.google.android.apps.plus",
      "com.google.android.apps.walletnfcrel",
      "com.google.android.apps.maps",
      "com.google.android.apps.mapslite",
      "com.google.android.apps.books",
      "com.google.android.apps.cloudprint",
      "com.google.android.apps.documentation",
      "com.google.android.apps.fitness",
      "com.google.android.apps.magazines",
      "com.google.android.apps.music",
      "com.google.android.apps.news",
      "com.google.android.apps.podcasts",
      "com.google.android.apps.scholar",
      "com.google.android.apps.translate",
      "com.google.android.apps.uploader",
      "com.google.android.apps.youtube.music",
      "com.google.android.backuptransport",
      "com.google.android.calendar",
      "com.google.android.configupdater",
      "com.google.android.contacts",
      "com.google.android.deskclock",
      "com.google.android.gallery3d",
      "com.google.android.gm",
      "com.google.android.gms",
      "com.google.android.googlequicksearchbox",
      "com.google.android.gsf",
      "com.google.android.keep",
      "com.google.android.launcher",
      "com.google.android.partnersetup",
      "com.google.android.printservice.recommendation",
      "com.google.android.setupwizard",
      "com.google.android.syncadapters",
      "com.google.android.tag",
      "com.google.android.vending",
      "com.google.android.apps.walletnfcrel",
    ],
    ad_keywords: [
      "ad", "ads", "advert", "admob", "applovin", "ironsource", "chartboost",
      "vungle", "tapjoy", "mopub", "inmobi", "startapp", "airpush", "leadbolt",
      "show_ad", "display_ad", "push_notif", "promo", "offer", "banner",
      "interstitial", "rewarded", "mediation",
    ],
    game_segments: [
      ".game", ".games", ".gaming", "game.", "games.",
    ],
    game_engines: [
      "unity", "unreal", "cocos", "ironsource", "applovin",
      "vungle", "admob", "chartboost", "tapjoy",
    ],
    known_game_prefixes: [
      "com.dts.", "com.supercell.", "com.tencent.", "com.mojang.",
      "com.rovio.", "com.king.", "com.activision.", "com.ea.games.",
      "com.gameloft.", "com.epicgames.", "com.rockstargames.",
      "com.niantic.", "com.zynga.", "com.playrix.", "com.innogames.",
      "com.machinezone.", "com.midasplayer.app.", "com.turner.",
      "com.wb.goog.", "com.nintendo.", "com.sega.", "com.kiloo.",
      "com.sybogames.", "com.ubisoft.", "com.capcom.", "com.konami.",
      "com.bandainamco.", "com.square_enix.", "com.direwolfdigital.",
      "com.hutchgames.", "com.irongames.", "com.codemasters.",
      "com.paradoxplaza.", "com.frontierdevelopers.", "com.noodlecake.",
      "com.halfbrick.", "com.mediocre.", "com.ustwo.",
      "com.pikpok.", "com.naturalmotion.", "com.miniclip.",
      "com.storm8.", "com.spilgames.", "com.budgestudios.",
      "com.tocaboca.", "com.sinyee.", "com.disney.",
      "com.bigfishgames.", "com.mattel.", "com.hasbro.",
      "com.playgendary.", "com.saygames.", "com.voodoo.",
      "com.ketchapp.", "com.goodjobgames.", "com.supersonic.",
      "com.applovin.", "com.lionstudios.", "com.azurgames.",
      "com.huuugegames.", "com.igg.android.", "com.netease.",
      "com.miHoYo.", "com.HoYoverse.", "com.riotgames.",
      "com.blizzard.", "com.elex.", "com.funplus.",
      "com.moonactive.", "com.lilithgame.", "com.nexters.",
      "com.onefall.", "com.firstfun.", "com.crazygame.",
      "com.centurygame.",
    ],
  });
}

// ─── Supabase REST helpers ─────────────────────────────

/**
 * Construye los headers HTTP para requests a Supabase REST API.
 * Usa SUPABASE_SERVICE_KEY como apiKey y Bearer token.
 * @param {*} env
 * @returns {object}
 */
function supabaseHeaders(env) {
  return {
    'Content-Type': 'application/json',
    'apikey': env.SUPABASE_SERVICE_KEY,
    'Authorization': `Bearer ${env.SUPABASE_SERVICE_KEY}`,
    'Prefer': 'return=representation',
  };
}

/**
 * Consulta una licencia en Supabase por código.
 * @param {*} env
 * @param {string} codigo
 * @returns {Promise<object|null>} La licencia o null si no existe.
 */
async function queryLicencia(env, codigo) {
  const url = `${env.SUPABASE_URL}/rest/v1/licencias?codigo=eq.${encodeURIComponent(codigo)}&limit=1`;
  const res = await fetch(url, {
    headers: supabaseHeaders(env),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data && data.length > 0 ? data[0] : null;
}

/**
 * Actualiza los campos de una licencia en Supabase (PATCH).
 * @param {*} env
 * @param {string} codigo
 * @param {object} fields - Campos a actualizar.
 * @returns {Promise<boolean>} true si la operación fue exitosa.
 */
async function updateLicencia(env, codigo, fields) {
  const url = `${env.SUPABASE_URL}/rest/v1/licencias?codigo=eq.${encodeURIComponent(codigo)}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: supabaseHeaders(env),
    body: JSON.stringify(fields),
  });
  return res.ok;
}

// ─── HMAC ──────────────────────────────────────────────

/**
 * Construye el objeto .lic firmado con HMAC SHA-256.
 * @param {string} codigo - Código de licencia.
 * @param {string} hw_id - Hardware fingerprint.
 * @param {string} issued - Fecha ISO de activación.
 * @param {string} secret - LICENSE_SECRET del Worker.
 * @returns {Promise<{codigo: string, hw_id: string, issued: string, hmac: string}>}
 */
async function buildLicFile(codigo, hw_id, issued, secret) {
  const payload = codigo + hw_id + issued;
  const hmac = await computeHmac(payload, secret);
  return {
    codigo: codigo,
    hw_id: hw_id,
    issued: issued,
    hmac: hmac,
  };
}

/**
 * Calcula HMAC SHA-256 de un payload usando Web Crypto API.
 * @param {string} payload - String a firmar.
 * @param {string} secret - Clave HMAC.
 * @returns {Promise<string>} Hex digest del HMAC.
 */
async function computeHmac(payload, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Convierte un Uint8Array a string hexadecimal.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ─── Response helper ───────────────────────────────────

/**
 * Retorna una Response JSON con los headers CORS estándar.
 * @param {*} data - Datos a serializar como JSON.
 * @param {number} [status=200] - Código HTTP.
 * @returns {Response}
 */
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
