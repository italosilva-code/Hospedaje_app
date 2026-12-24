// Pruebas del Worker: arrancan "wrangler dev" en local (con una base D1 de prueba temporal) y le hacen peticiones reales.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOY = '2026-12-05';
const PUERTO = 8799;
const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const BASE = `http://127.0.0.1:${PUERTO}`;
let proceso;
let carpeta;

before(async () => {
  carpeta = mkdtempSync(join(tmpdir(), 'hospedaje-d1-'));
  proceso = spawn(
    process.execPath, // se llama a wrangler con node directamente: en Windows no se puede lanzar "npx" así
    [join(RAIZ, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--local', '--port', String(PUERTO), '--ip', '127.0.0.1', '--persist-to', carpeta,
      '--var', 'APP_PASSWORD:secreta1', '--var', `HOY_PRUEBA:${HOY}`, '--var', 'PERMITIR_VACIAR:1'],
    { cwd: RAIZ, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let log = '';
  proceso.stdout.on('data', (d) => { log += d; });
  proceso.stderr.on('data', (d) => { log += d; });
  let fallo = '';
  proceso.on('error', (e) => { fallo = String(e); });
  proceso.on('exit', (codigo) => { fallo = fallo || `terminó con código ${codigo}`; });
  const limite = Date.now() + 180000;
  while (!fallo && Date.now() < limite) {
    try { if ((await fetch(BASE + '/api/salud')).ok) return; } catch { /* aún arrancando */ }
    await new Promise((ok) => setTimeout(ok, 500));
  }
  throw new Error(`wrangler dev no arrancó ${fallo}:\n` + log.slice(-2000));
});

after(async () => {
  if (proceso && proceso.exitCode === null) {
    // En Windows hay que cerrar también los procesos hijos de wrangler (/T).
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(proceso.pid), '/T', '/F']);
    else proceso.kill('SIGTERM');
  }
  // Windows tarda un momento en soltar los archivos de la base: se reintenta hasta 10 segundos.
  for (let i = 0; carpeta; i++) {
    try { rmSync(carpeta, { recursive: true, force: true }); break; } catch (e) {
      if (i >= 50) throw e;
      await new Promise((ok) => setTimeout(ok, 200));
    }
  }
});

async function iniciar() {
  await fetch(BASE + '/api/_vaciar', { method: 'POST' }); // cada prueba empieza con la base vacía
  let cookie = '';
  async function pedir(metodo, ruta, cuerpo, extra = {}) {
    const r = await fetch(BASE + ruta, {
      method: metodo,
      headers: { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...extra },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const set = r.headers.get('set-cookie');
    if (set && !/Max-Age=0/.test(set)) cookie = set.split(';')[0];
    let datos = null;
    try { datos = await r.json(); } catch { /* sin cuerpo */ }
    return { estado: r.status, datos, cabeceras: r.headers };
  }
  const entrar = () => pedir('POST', '/api/login', { clave: 'secreta1' });
  return { pedir, entrar };
}

{
  const nombre = (t) => t;

  test(nombre('sin sesión no se puede leer ni escribir'), async () => {
    const t = await iniciar();
    assert.equal((await t.pedir('GET', '/api/estado')).estado, 401);
    assert.equal((await t.pedir('POST', '/api/pagos', { habitacion: '3', dias: [HOY], monto: 40 })).estado, 401);
    assert.equal((await t.pedir('DELETE', '/api/pagos/1')).estado, 401);
    assert.equal((await t.pedir('GET', '/api/pagos?anio=2026&cuarto=3')).estado, 401);
    assert.equal((await t.pedir('GET', '/api/estadisticas?modo=mes&periodo=2026-12')).estado, 401);
  });

  test(nombre('login: clave incorrecta rechazada, correcta crea cookie HttpOnly'), async () => {
    const t = await iniciar();
    assert.equal((await t.pedir('POST', '/api/login', { clave: 'mala' })).estado, 401);
    const r = await t.entrar();
    assert.equal(r.estado, 200);
    assert.match(r.cabeceras.get('set-cookie'), /HttpOnly/);
    assert.match(r.cabeceras.get('set-cookie'), /SameSite=Strict/);
    assert.equal((await t.pedir('GET', '/api/sesion')).estado, 200);
  });

  test(nombre('tras 5 claves malas se bloquea el login'), async () => {
    const t = await iniciar();
    for (let i = 0; i < 5; i++) assert.equal((await t.pedir('POST', '/api/login', { clave: 'x' + i })).estado, 401);
    assert.equal((await t.pedir('POST', '/api/login', { clave: 'secreta1' })).estado, 429);
  });

  test(nombre('estado inicial: 11 habitaciones en el orden pedido y ninguna ocupada'), async () => {
    const t = await iniciar();
    await t.entrar();
    const { datos } = await t.pedir('GET', '/api/estado');
    assert.deepEqual(datos.habitaciones.map((h) => h.numero), ['9', '10', '1/2', '3', '4', '5/6', '7', '8', '11', '12', '13']);
    assert.equal(datos.ocupadas, 0);
    assert.equal(datos.total, 11);
    assert.equal(datos.hoy, HOY);
  });

  test(nombre('registrar un pago ocupa la habitación hoy y suma al total del mes'), async () => {
    const t = await iniciar();
    await t.entrar();
    const r = await t.pedir('POST', '/api/pagos', { habitacion: '1/2', dias: [HOY, '2026-12-06'], monto: 80.5 });
    assert.equal(r.estado, 201);
    const est = (await t.pedir('GET', '/api/estado')).datos;
    assert.equal(est.ocupadas, 1);
    assert.equal(est.habitaciones.find((h) => h.numero === '1/2').ocupada, true);
    const p = (await t.pedir('GET', '/api/pagos?mes=2026-12')).datos;
    assert.equal(p.total_centimos, 8050);
    assert.equal(p.pagos[0].habitacion, '1/2');
    assert.equal(p.pagos[0].fecha_registro, HOY);
    assert.deepEqual(p.pagos[0].dias, [HOY, '2026-12-06']);
    const dias = (await t.pedir('GET', '/api/dias?habitacion=' + encodeURIComponent('1/2') + '&mes=2026-12')).datos.dias;
    assert.deepEqual(dias, [HOY, '2026-12-06']);
  });

  test(nombre('los pagos salen del más reciente al más antiguo'), async () => {
    const t = await iniciar();
    await t.entrar();
    const a = (await t.pedir('POST', '/api/pagos', { habitacion: '3', dias: ['2026-12-20'], monto: 10 })).datos.id;
    const b = (await t.pedir('POST', '/api/pagos', { habitacion: '4', dias: ['2026-12-20'], monto: 20 })).datos.id;
    const c = (await t.pedir('POST', '/api/pagos', { habitacion: '7', dias: ['2026-12-20'], monto: 30 })).datos.id;
    const ids = (await t.pedir('GET', '/api/pagos?mes=2026-12')).datos.pagos.map((p) => p.id);
    assert.deepEqual(ids, [c, b, a]);
  });

  test(nombre('no permite dos pagos vigentes el mismo día en la misma habitación'), async () => {
    const t = await iniciar();
    await t.entrar();
    await t.pedir('POST', '/api/pagos', { habitacion: '3', dias: ['2026-12-10', '2026-12-11'], monto: 80 });
    const r = await t.pedir('POST', '/api/pagos', { habitacion: '3', dias: ['2026-12-11', '2026-12-12'], monto: 80 });
    assert.equal(r.estado, 409);
    assert.deepEqual(r.datos.conflictos, ['2026-12-11']);
    // No quedó nada a medias: el día 12 sigue libre y solo hay un pago.
    const dias = (await t.pedir('GET', '/api/dias?habitacion=3&mes=2026-12')).datos.dias;
    assert.deepEqual(dias, ['2026-12-10', '2026-12-11']);
    assert.equal((await t.pedir('GET', '/api/pagos?mes=2026-12')).datos.pagos.length, 1);
    // Otra habitación sí puede usar esos días.
    assert.equal((await t.pedir('POST', '/api/pagos', { habitacion: '4', dias: ['2026-12-11'], monto: 40 })).estado, 201);
  });

  test(nombre('dos personas registrando el mismo día a la vez: solo una gana'), async () => {
    const t = await iniciar();
    await t.entrar();
    const cuerpo = { habitacion: '9', dias: ['2026-12-15', '2026-12-16'], monto: 60 };
    const resultados = await Promise.all(Array.from({ length: 6 }, () => t.pedir('POST', '/api/pagos', cuerpo)));
    const estados = resultados.map((r) => r.estado).sort();
    assert.deepEqual(estados, [201, 409, 409, 409, 409, 409]);
    const p = (await t.pedir('GET', '/api/pagos?mes=2026-12')).datos;
    assert.equal(p.pagos.length, 1);
    assert.equal(p.total_centimos, 6000);
  });

  test(nombre('anular libera los días, baja el total y no se puede anular dos veces'), async () => {
    const t = await iniciar();
    await t.entrar();
    const { datos: a } = await t.pedir('POST', '/api/pagos', { habitacion: '9', dias: [HOY], monto: 50 });
    const { datos: b } = await t.pedir('POST', '/api/pagos', { habitacion: '10', dias: [HOY], monto: 30 });
    assert.equal((await t.pedir('GET', '/api/estado')).datos.ocupadas, 2);
    assert.equal((await t.pedir('DELETE', '/api/pagos/' + a.id)).estado, 200);
    const est = (await t.pedir('GET', '/api/estado')).datos;
    assert.equal(est.ocupadas, 1);
    assert.equal(est.habitaciones.find((h) => h.numero === '9').ocupada, false);
    assert.equal((await t.pedir('GET', '/api/pagos?mes=2026-12')).datos.total_centimos, 3000);
    assert.equal((await t.pedir('GET', '/api/pagos/' + a.id)).estado, 404);
    assert.equal((await t.pedir('DELETE', '/api/pagos/' + a.id)).estado, 404);
    // Los días liberados se pueden volver a registrar.
    assert.equal((await t.pedir('POST', '/api/pagos', { habitacion: '9', dias: [HOY], monto: 55 })).estado, 201);
    // El otro pago no se tocó.
    assert.equal((await t.pedir('GET', '/api/pagos/' + b.id)).estado, 200);
  });

  test(nombre('el pago cuenta en el mes en que se registra, aunque cubra días de otro mes'), async () => {
    const t = await iniciar();
    await t.entrar();
    await t.pedir('POST', '/api/pagos', { habitacion: '7', dias: ['2027-01-02'], monto: 40 });
    assert.equal((await t.pedir('GET', '/api/pagos?mes=2026-12')).datos.total_centimos, 4000);
    assert.equal((await t.pedir('GET', '/api/pagos?mes=2027-01')).datos.total_centimos, 0);
  });

  test(nombre('los montos con decimales se guardan exactos'), async () => {
    const t = await iniciar();
    await t.entrar();
    await t.pedir('POST', '/api/pagos', { habitacion: '3', dias: ['2026-12-01'], monto: 0.1 });
    await t.pedir('POST', '/api/pagos', { habitacion: '4', dias: ['2026-12-01'], monto: 0.2 });
    await t.pedir('POST', '/api/pagos', { habitacion: '7', dias: ['2026-12-01'], monto: 19.99 });
    assert.equal((await t.pedir('GET', '/api/pagos?mes=2026-12')).datos.total_centimos, 2029);
  });

  test(nombre('rechaza datos inválidos'), async () => {
    const t = await iniciar();
    await t.entrar();
    const malos = [
      { habitacion: '3', dias: [], monto: 10 },
      { habitacion: '3', dias: ['2026-02-30'], monto: 10 },
      { habitacion: '3', dias: ['hoy'], monto: 10 },
      { habitacion: '3', dias: [HOY, HOY], monto: 10 },
      { habitacion: '3', dias: [HOY], monto: 0 },
      { habitacion: '3', dias: [HOY], monto: -5 },
      { habitacion: '3', dias: [HOY], monto: '40' },
      { habitacion: '3', dias: [HOY], monto: 1e9 },
      { dias: [HOY], monto: 10 },
    ];
    for (const m of malos) assert.equal((await t.pedir('POST', '/api/pagos', m)).estado, 400, JSON.stringify(m));
    assert.equal((await t.pedir('POST', '/api/pagos', { habitacion: '99', dias: [HOY], monto: 10 })).estado, 404);
    assert.equal((await t.pedir('GET', '/api/pagos?mes=2026-13')).estado, 400);
    assert.equal((await t.pedir('GET', '/api/dias?habitacion=3')).estado, 400);
    assert.equal((await t.pedir('GET', '/api/pagos/abc')).estado, 404);
    assert.equal((await t.pedir('GET', '/api/pagos/99999999999')).estado, 404);
    assert.equal((await t.pedir('GET', '/api/pagos?mes=2026-12')).datos.pagos.length, 0);
  });

  test(nombre('nombre y DNI del inquilino: se guardan, son opcionales y el DNI no sale en la lista'), async () => {
    const t = await iniciar();
    await t.entrar();
    const base = { dias: [HOY], monto: 40 };
    const a = (await t.pedir('POST', '/api/pagos', { ...base, habitacion: '3', inquilino_nombre: '  Ana Ñahui Pérez ', inquilino_dni: '01234567' })).datos.id;
    const pago = (await t.pedir('GET', '/api/pagos/' + a)).datos;
    assert.equal(pago.inquilino_nombre, 'Ana Ñahui Pérez');
    assert.equal(pago.inquilino_dni, '01234567'); // el cero inicial no se pierde
    const lista = (await t.pedir('GET', '/api/pagos?mes=2026-12')).datos.pagos;
    assert.equal(lista[0].inquilino_nombre, 'Ana Ñahui Pérez');
    assert.equal('inquilino_dni' in lista[0], false);
    // Vacíos o sin enviar: quedan en null.
    for (const [habitacion, extra] of [['4', {}], ['7', { inquilino_nombre: '   ', inquilino_dni: '' }]]) {
      const r = await t.pedir('POST', '/api/pagos', { ...base, habitacion, ...extra });
      assert.equal(r.estado, 201);
      const p = (await t.pedir('GET', '/api/pagos/' + r.datos.id)).datos;
      assert.equal(p.inquilino_nombre, null);
      assert.equal(p.inquilino_dni, null);
    }
  });

  test(nombre('rechaza DNI o nombre no válidos, sin repetir el DNI en el error'), async () => {
    const t = await iniciar();
    await t.entrar();
    const base = { habitacion: '3', dias: [HOY], monto: 40 };
    for (const inquilino_dni of ['1234567', '123456789', '1234567a', ' 12345678', 12345678]) {
      const r = await t.pedir('POST', '/api/pagos', { ...base, inquilino_dni });
      assert.equal(r.estado, 400, JSON.stringify(inquilino_dni));
      assert.equal(r.datos.error, 'El DNI tiene 8 números.');
    }
    for (const inquilino_nombre of ['x'.repeat(101), 5, ['Ana']]) {
      assert.equal((await t.pedir('POST', '/api/pagos', { ...base, inquilino_nombre })).estado, 400);
    }
    assert.equal((await t.pedir('GET', '/api/pagos?mes=2026-12')).datos.pagos.length, 0);
  });

  test(nombre('estadísticas: totales por habitación, de mayor a menor, sin contar los anulados'), async () => {
    const t = await iniciar();
    await t.entrar();
    const pagar = async (habitacion, dia, monto) => (await t.pedir('POST', '/api/pagos', { habitacion, dias: [dia], monto })).datos.id;
    await pagar('7', '2026-12-10', 50.25);
    await pagar('7', '2026-12-11', 50.25);
    await pagar('3', '2026-12-10', 80);
    await pagar('1/2', '2026-12-10', 80); // empata con la 3 y va antes en el orden normal
    await pagar('13', '2027-01-02', 20); // cubre enero, pero se registra en diciembre
    const anulado = await pagar('9', '2026-12-10', 999);
    await t.pedir('DELETE', '/api/pagos/' + anulado);
    for (const [modo, periodo] of [['mes', '2026-12'], ['anio', '2026']]) {
      const { estado, datos } = await t.pedir('GET', `/api/estadisticas?modo=${modo}&periodo=${periodo}`);
      assert.equal(estado, 200);
      assert.equal(datos.total_centimos, 28050);
      assert.deepEqual(datos.habitaciones.map((h) => h.numero), ['7', '1/2', '3', '13', '9', '10', '4', '5/6', '8', '11', '12']);
      assert.deepEqual(datos.habitaciones.map((h) => h.total_centimos), [10050, 8000, 8000, 2000, 0, 0, 0, 0, 0, 0, 0]);
    }
    for (const consulta of ['modo=mes&periodo=2026-11', 'modo=mes&periodo=2027-01', 'modo=anio&periodo=2027']) {
      const { datos } = await t.pedir('GET', '/api/estadisticas?' + consulta);
      assert.equal(datos.total_centimos, 0, consulta);
      assert.equal(datos.habitaciones.length, 11);
    }
  });

  test(nombre('pagos de una habitación, por mes o por año'), async () => {
    const t = await iniciar();
    await t.entrar();
    const pagar = async (habitacion, dia, monto) => (await t.pedir('POST', '/api/pagos', { habitacion, dias: [dia], monto })).datos.id;
    const a = await pagar('1/2', '2026-12-10', 10);
    await pagar('3', '2026-12-10', 20);
    const b = await pagar('1/2', '2026-12-11', 30);
    const c = await pagar('1/2', '2026-12-12', 40);
    await t.pedir('DELETE', '/api/pagos/' + c);
    const cuarto = '&cuarto=' + encodeURIComponent('1/2');
    for (const periodo of ['mes=2026-12', 'anio=2026']) {
      const { datos } = await t.pedir('GET', `/api/pagos?${periodo}${cuarto}`);
      assert.deepEqual(datos.pagos.map((p) => p.id), [b, a]);
      assert.equal(datos.total_centimos, 4000);
    }
    assert.equal((await t.pedir('GET', '/api/pagos?anio=2026')).datos.pagos.length, 3);
    assert.equal((await t.pedir('GET', '/api/pagos?anio=2025' + cuarto)).datos.pagos.length, 0);
    assert.equal((await t.pedir('GET', '/api/pagos?anio=2026&cuarto=99')).estado, 404);
    for (const mala of ['pagos?anio=26', 'pagos?anio=2026&mes=2026-12', 'pagos', 'estadisticas', 'estadisticas?modo=dia&periodo=2026-12',
      'estadisticas?modo=mes&periodo=2026', 'estadisticas?modo=anio&periodo=2026-12']) {
      assert.equal((await t.pedir('GET', '/api/' + mala)).estado, 400, mala);
    }
  });

  test(nombre('rechaza peticiones de escritura desde otro origen'), async () => {
    const t = await iniciar();
    await t.entrar();
    const r = await t.pedir('POST', '/api/pagos', { habitacion: '3', dias: [HOY], monto: 40 }, { Origin: 'https://malo.example' });
    assert.equal(r.estado, 403);
  });
}

test('la interfaz se sirve y no expone otros archivos', async () => {
  assert.equal((await fetch(BASE + '/')).status, 200);
  assert.equal((await fetch(BASE + '/app.js')).status, 200);
  assert.equal((await fetch(BASE + '/api/salud')).status, 200);
  assert.equal((await fetch(BASE + '/src/worker.js')).status, 404);
  assert.equal((await fetch(BASE + '/wrangler.toml')).status, 404);
  assert.equal((await fetch(BASE + '/package.json')).status, 404);
  const r = await fetch(BASE + '/');
  assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
});
