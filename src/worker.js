// Worker de Cloudflare: recibe las peticiones /api/... y responde usando la base de datos D1.
// La interfaz (public/) la sirve Cloudflare directamente como archivos estáticos.
import { ErrorApp, hoyLima, fechaValida, mesValido, anioValido, nombreInquilino, dniInquilino } from './comun.js';
import { crearRepoD1 } from './repo-d1.js';

const CABECERAS_SEGURIDAD = {
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
    "img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};
const DURACION_SESION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_INTENTOS = 5;
const VENTANA_INTENTOS_MS = 15 * 60 * 1000;
const enc = new TextEncoder();

function responder(estado, cuerpo, extra) {
  return new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), {
    status: estado,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CABECERAS_SEGURIDAD,
      ...(extra || {}),
    },
  });
}

async function leerJSON(request) {
  if (!String(request.headers.get('content-type') || '').includes('application/json')) {
    throw new ErrorApp(415, 'Se esperaba JSON');
  }
  const texto = await request.text();
  if (texto.length > 10000) throw new ErrorApp(413, 'Solicitud demasiado grande');
  try {
    const v = JSON.parse(texto || '{}');
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error('forma');
    return v;
  } catch {
    throw new ErrorApp(400, 'JSON no válido');
  }
}

function leerCookies(request) {
  const salida = {};
  for (const par of String(request.headers.get('cookie') || '').split(';')) {
    const i = par.indexOf('=');
    if (i > 0) salida[par.slice(0, i).trim()] = par.slice(i + 1).trim();
  }
  return salida;
}

const aHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (txt) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(txt))));

// Comparación que no revela, por el tiempo que tarda, cuántos caracteres coinciden.
async function iguales(a, b) {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  let dif = 0;
  for (let i = 0; i < ha.length; i++) dif |= ha[i] ^ hb[i];
  return dif === 0;
}

async function firmar(secreto, txt) {
  const llave = await crypto.subtle.importKey('raw', enc.encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return aHex(await crypto.subtle.sign('HMAC', llave, enc.encode(txt)));
}

// Se reutilizan entre peticiones mientras el Worker siga en memoria.
let repoEnMemoria;
let secretoEnMemoria; // { clave, valor }

async function secretoDeSesion(repo, clave) {
  if (!secretoEnMemoria || secretoEnMemoria.clave !== clave) {
    // Al mezclar la clave en el secreto, cambiar la clave cierra todas las sesiones abiertas.
    const valor = aHex(await sha256((await repo.secreto()) + '|' + clave));
    secretoEnMemoria = { clave, valor };
  }
  return secretoEnMemoria.valor;
}

async function api(request, env, url, ruta) {
  const clave = String(env.APP_PASSWORD || '');
  if (clave.length < 6) {
    console.error('Falta APP_PASSWORD (mínimo 6 caracteres). Define el secreto con: npx wrangler secret put APP_PASSWORD');
    throw new ErrorApp(500, 'La app no está configurada: falta la clave de acceso');
  }
  const metodo = request.method;
  const origen = request.headers.get('origin');
  if (origen && metodo !== 'GET') {
    let ok = false;
    try { ok = new URL(origen).host === url.host; } catch { /* origen inválido */ }
    if (!ok) throw new ErrorApp(403, 'Origen no permitido');
  }

  // Para comprobar que la app está viva. No toca la base de datos.
  if (ruta === '/api/salud' && metodo === 'GET') return responder(200, { ok: true });

  repoEnMemoria = repoEnMemoria || crearRepoD1(env.DB);
  const repo = repoEnMemoria;
  const hoy = () => env.HOY_PRUEBA || hoyLima(); // HOY_PRUEBA solo se usa en las pruebas automáticas
  const secreto = await secretoDeSesion(repo, clave);

  const cookieSesion = (valor, maxAge) =>
    `sesion=${valor}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${url.protocol === 'https:' ? '; Secure' : ''}`;
  const sesionValida = async (token) => {
    if (typeof token !== 'string') return false;
    const [exp, firma] = token.split('.');
    if (!exp || !firma || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
    return iguales(firma, await firmar(secreto, exp));
  };

  // Solo existe si PERMITIR_VACIAR=1 (pruebas locales). En producción esa variable no se define.
  if (ruta === '/api/_vaciar' && metodo === 'POST' && env.PERMITIR_VACIAR === '1') {
    await repo._vaciarTodo();
    return responder(200, { ok: true });
  }

  if (ruta === '/api/login' && metodo === 'POST') {
    const ip = request.headers.get('cf-connecting-ip') || '?';
    const reg = await repo.intentos(ip);
    if (reg && reg.hasta > Date.now() && reg.n >= MAX_INTENTOS) {
      throw new ErrorApp(429, 'Demasiados intentos. Espera unos minutos.');
    }
    const body = await leerJSON(request);
    if (typeof body.clave !== 'string' || !(await iguales(body.clave, clave))) {
      await repo.registrarFallo(ip, Date.now(), VENTANA_INTENTOS_MS);
      throw new ErrorApp(401, 'Clave incorrecta');
    }
    await repo.limpiarIntentos(ip);
    const exp = String(Date.now() + DURACION_SESION_MS);
    const token = `${exp}.${await firmar(secreto, exp)}`;
    return responder(200, { ok: true }, { 'Set-Cookie': cookieSesion(token, DURACION_SESION_MS / 1000) });
  }
  if (ruta === '/api/logout' && metodo === 'POST') {
    return responder(200, { ok: true }, { 'Set-Cookie': cookieSesion('', 0) });
  }

  if (!(await sesionValida(leerCookies(request).sesion))) throw new ErrorApp(401, 'Inicia sesión');

  if (ruta === '/api/sesion' && metodo === 'GET') return responder(200, { ok: true });
  if (ruta === '/api/estado' && metodo === 'GET') return responder(200, await repo.estado(hoy()));

  if (ruta === '/api/dias' && metodo === 'GET') {
    const mes = url.searchParams.get('mes');
    if (!mesValido(mes)) throw new ErrorApp(400, 'Mes no válido');
    return responder(200, { dias: await repo.dias(url.searchParams.get('habitacion') || '', mes) });
  }

  if (ruta === '/api/pagos' && metodo === 'GET') {
    // ?mes=AAAA-MM o ?anio=AAAA, y opcionalmente &cuarto= para ver una sola habitación.
    const anio = url.searchParams.get('anio');
    const mes = url.searchParams.get('mes');
    if (anio !== null && mes !== null) throw new ErrorApp(400, 'Elige mes o año, no los dos');
    if (anio !== null && !anioValido(anio)) throw new ErrorApp(400, 'Año no válido');
    if (anio === null && !mesValido(mes)) throw new ErrorApp(400, 'Mes no válido');
    return responder(200, await repo.pagos(anio ?? mes, url.searchParams.get('cuarto')));
  }

  if (ruta === '/api/estadisticas' && metodo === 'GET') {
    const modo = url.searchParams.get('modo');
    const periodo = url.searchParams.get('periodo');
    if (modo !== 'mes' && modo !== 'anio') throw new ErrorApp(400, 'Modo no válido');
    if (!(modo === 'mes' ? mesValido(periodo) : anioValido(periodo))) throw new ErrorApp(400, 'Periodo no válido');
    return responder(200, { modo, ...(await repo.estadisticas(periodo)) });
  }

  if (ruta === '/api/pagos' && metodo === 'POST') {
    const b = await leerJSON(request);
    if (typeof b.habitacion !== 'string') throw new ErrorApp(400, 'Falta la habitación');
    if (!Array.isArray(b.dias) || b.dias.length < 1 || b.dias.length > 62 || !b.dias.every(fechaValida)) {
      throw new ErrorApp(400, 'Los días no son válidos');
    }
    if (new Set(b.dias).size !== b.dias.length) throw new ErrorApp(400, 'Hay días repetidos');
    if (typeof b.monto !== 'number' || !Number.isFinite(b.monto) || b.monto <= 0 || b.monto > 100000) {
      throw new ErrorApp(400, 'El monto no es válido');
    }
    const id = await repo.registrar({
      numero: b.habitacion,
      dias: [...b.dias].sort(),
      montoCentimos: Math.round(b.monto * 100),
      nombre: nombreInquilino(b.inquilino_nombre),
      dni: dniInquilino(b.inquilino_dni),
      hoy: hoy(),
    });
    return responder(201, { id });
  }

  const m = /^\/api\/pagos\/(\d{1,9})$/.exec(ruta);
  if (m && metodo === 'GET') return responder(200, await repo.pago(Number(m[1])));
  if (m && metodo === 'DELETE') {
    await repo.anular(Number(m[1]));
    return responder(200, { ok: true });
  }

  throw new ErrorApp(404, 'No encontrado');
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) return await api(request, env, url, url.pathname);
      return await env.ASSETS.fetch(request); // la interfaz
    } catch (e) {
      if (e instanceof ErrorApp) return responder(e.estado, { error: e.message, ...e.datos });
      console.error(e);
      return responder(500, { error: 'Error interno del servidor' });
    }
  },
};
