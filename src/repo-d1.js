// Acceso a la base de datos D1 (SQLite en Cloudflare).
// Las fechas se guardan como texto AAAA-MM-DD y el dinero en céntimos (enteros).
import { ErrorApp, HABITACIONES } from './comun.js';

const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS habitaciones (
     id     INTEGER PRIMARY KEY AUTOINCREMENT,
     numero TEXT NOT NULL UNIQUE,
     orden  INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS pagos (
     id             INTEGER PRIMARY KEY AUTOINCREMENT,
     habitacion_id  INTEGER NOT NULL REFERENCES habitaciones(id),
     monto_centimos INTEGER NOT NULL CHECK (monto_centimos > 0),
     fecha_registro TEXT NOT NULL,
     creado_en      TEXT NOT NULL DEFAULT (datetime('now')),
     anulado_en     TEXT,
     inquilino_nombre TEXT,
     inquilino_dni    TEXT)`,
  `CREATE TABLE IF NOT EXISTS pago_dias (
     pago_id       INTEGER NOT NULL REFERENCES pagos(id),
     habitacion_id INTEGER NOT NULL REFERENCES habitaciones(id),
     dia           TEXT NOT NULL,
     activo        INTEGER NOT NULL DEFAULT 1,
     PRIMARY KEY (pago_id, dia))`,
  // Impide dos pagos vigentes el mismo día en la misma habitación, aunque dos personas lo intenten a la vez.
  `CREATE UNIQUE INDEX IF NOT EXISTS un_dia_activo ON pago_dias (habitacion_id, dia) WHERE activo = 1`,
  `CREATE INDEX IF NOT EXISTS ix_pagos_fecha ON pagos (fecha_registro)`,
  `CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS intentos (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, hasta INTEGER NOT NULL)`,
];

const PAGO_COLUMNAS = `p.id, h.numero AS habitacion, p.monto_centimos, p.fecha_registro, p.inquilino_nombre,
  (SELECT group_concat(dia, ',') FROM (SELECT dia FROM pago_dias WHERE pago_id = p.id ORDER BY dia)) AS dias`;

const formatear = (p) => ({
  id: Number(p.id),
  habitacion: p.habitacion,
  monto_centimos: Number(p.monto_centimos),
  fecha_registro: p.fecha_registro,
  inquilino_nombre: p.inquilino_nombre,
  dias: p.dias ? p.dias.split(',') : [],
});

export function crearRepoD1(db) {
  let listo;
  // Crea las tablas la primera vez que se usa. Es seguro repetirlo.
  const iniciar = () => {
    if (!listo) {
      listo = (async () => {
        await db.batch(ESQUEMA.map((s) => db.prepare(s)));
        await db.batch(
          HABITACIONES.map((n, i) => db.prepare('INSERT OR IGNORE INTO habitaciones (numero, orden) VALUES (?, ?)').bind(n, i + 1)),
        );
      })().catch((e) => { listo = undefined; throw e; });
    }
    return listo;
  };

  return {
    motor: 'D1',
    async estado(hoy) {
      await iniciar();
      const { results } = await db
        .prepare(`SELECT h.numero,
                         EXISTS (SELECT 1 FROM pago_dias d WHERE d.habitacion_id = h.id AND d.dia = ? AND d.activo = 1) AS ocupada
                    FROM habitaciones h ORDER BY h.orden`)
        .bind(hoy)
        .all();
      const habitaciones = results.map((r) => ({ numero: r.numero, ocupada: r.ocupada === 1 }));
      return { hoy, habitaciones, ocupadas: habitaciones.filter((h) => h.ocupada).length, total: habitaciones.length };
    },

    async dias(numero, mes) {
      await iniciar();
      const hab = await db.prepare('SELECT id FROM habitaciones WHERE numero = ?').bind(numero).first();
      if (!hab) throw new ErrorApp(404, 'Habitación no encontrada');
      const { results } = await db
        .prepare('SELECT dia FROM pago_dias WHERE habitacion_id = ? AND activo = 1 AND substr(dia, 1, 7) = ? ORDER BY dia')
        .bind(hab.id, mes)
        .all();
      return results.map((r) => r.dia);
    },

    async registrar({ numero, dias, montoCentimos, hoy, nombre, dni }) {
      await iniciar();
      const hab = await db.prepare('SELECT id FROM habitaciones WHERE numero = ?').bind(numero).first();
      if (!hab) throw new ErrorApp(404, 'Habitación no encontrada');
      const diasJson = JSON.stringify(dias);
      const conf = await db
        .prepare('SELECT dia FROM pago_dias WHERE habitacion_id = ? AND activo = 1 AND dia IN (SELECT value FROM json_each(?)) ORDER BY dia')
        .bind(hab.id, diasJson)
        .all();
      if (conf.results.length) {
        throw new ErrorApp(409, 'Algunos días ya estaban ocupados', { conflictos: conf.results.map((r) => r.dia) });
      }
      let paso = 'paso 1 (crear el pago)';
      try {
        // Paso 1: se crea el pago ya ANULADO (no cuenta en ningún total ni ocupa nada todavía).
        const nuevo = await db
          .prepare(`INSERT INTO pagos (habitacion_id, monto_centimos, fecha_registro, anulado_en, inquilino_nombre, inquilino_dni)
                    VALUES (?, ?, ?, datetime('now'), ?, ?)`)
          .bind(hab.id, montoCentimos, hoy, nombre, dni)
          .run();
        const id = Number(nuevo.meta.last_row_id);
        if (!id) throw new Error('No se obtuvo el id del pago nuevo');
        // Paso 2, en una sola transacción: se guardan los días y recién entonces el pago pasa a vigente.
        // Si algo falla aquí (por ejemplo, un día ocupado a la vez), no cambia nada y el pago sigue anulado.
        paso = `paso 2 (guardar los días) con pago_id=${id} (${typeof id}), habitacion_id=${hab.id} (${typeof hab.id}), dias=${diasJson}`;
        await db.batch([
          db.prepare('INSERT INTO pago_dias (pago_id, habitacion_id, dia) SELECT ?, ?, value FROM json_each(?)').bind(id, hab.id, diasJson),
          db.prepare('UPDATE pagos SET anulado_en = NULL WHERE id = ?').bind(id),
        ]);
        return id;
      } catch (e) {
        // Dos personas registraron el mismo día a la vez: el índice único deja pasar solo a una.
        // Solo ese caso concreto es un "día ocupado". Cualquier otro error se registra tal cual para poder verlo.
        const msg = String((e && e.message) || e);
        if (/UNIQUE constraint failed: pago_dias/i.test(msg)) {
          throw new ErrorApp(409, 'Algunos días ya estaban ocupados', { conflictos: [] });
        }
        console.error('Error al registrar el pago en el ' + paso + ':', msg, e && e.cause ? String(e.cause) : '');
        throw e;
      }
    },

    // periodo: "AAAA-MM" (un mes) o "AAAA" (un año). cuarto: número de habitación, o null para todas.
    async pagos(periodo, cuarto = null) {
      await iniciar();
      if (cuarto !== null) {
        const hab = await db.prepare('SELECT id FROM habitaciones WHERE numero = ?').bind(cuarto).first();
        if (!hab) throw new ErrorApp(404, 'Habitación no encontrada');
      }
      const { results } = await db
        .prepare(`SELECT ${PAGO_COLUMNAS}
                    FROM pagos p JOIN habitaciones h ON h.id = p.habitacion_id
                   WHERE p.anulado_en IS NULL AND substr(p.fecha_registro, 1, length(?1)) = ?1
                     AND (?2 IS NULL OR h.numero = ?2)
                   ORDER BY p.fecha_registro DESC, p.id DESC`)
        .bind(periodo, cuarto)
        .all();
      const lista = results.map(formatear);
      return {
        [periodo.length === 4 ? 'anio' : 'mes']: periodo,
        total_centimos: lista.reduce((s, p) => s + p.monto_centimos, 0),
        pagos: lista,
      };
    },

    // Total por habitación, de la que más generó a la que menos. Salen todas, aunque tengan 0:
    // por eso es LEFT JOIN y las condiciones del pago van en el ON y no en un WHERE.
    async estadisticas(periodo) {
      await iniciar();
      const { results } = await db
        .prepare(`SELECT h.numero, COALESCE(SUM(p.monto_centimos), 0) AS total_centimos
                    FROM habitaciones h
                    LEFT JOIN pagos p ON p.habitacion_id = h.id AND p.anulado_en IS NULL
                                     AND substr(p.fecha_registro, 1, length(?1)) = ?1
                   GROUP BY h.id
                   ORDER BY total_centimos DESC, h.orden`)
        .bind(periodo)
        .all();
      const habitaciones = results.map((r) => ({ numero: r.numero, total_centimos: Number(r.total_centimos) }));
      return { periodo, total_centimos: habitaciones.reduce((s, h) => s + h.total_centimos, 0), habitaciones };
    },

    // El DNI solo sale aquí, en el detalle de un pago; las listas no lo incluyen.
    async pago(id) {
      await iniciar();
      const p = await db
        .prepare(`SELECT ${PAGO_COLUMNAS}, p.inquilino_dni
                    FROM pagos p JOIN habitaciones h ON h.id = p.habitacion_id
                   WHERE p.id = ? AND p.anulado_en IS NULL`)
        .bind(id)
        .first();
      if (!p) throw new ErrorApp(404, 'Pago no encontrado');
      return { ...formatear(p), inquilino_dni: p.inquilino_dni };
    },

    // Anula el pago y libera sus días en una sola transacción; el registro queda como historial.
    async anular(id) {
      await iniciar();
      const r = await db.batch([
        db.prepare("UPDATE pagos SET anulado_en = datetime('now') WHERE id = ? AND anulado_en IS NULL").bind(id),
        db.prepare('UPDATE pago_dias SET activo = 0 WHERE pago_id = ?').bind(id),
      ]);
      if (r[0].meta.changes === 0) throw new ErrorApp(404, 'Pago no encontrado');
    },

    // Texto secreto aleatorio, guardado una sola vez; sirve para firmar las sesiones.
    async secreto() {
      await iniciar();
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const nuevo = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      await db.prepare("INSERT OR IGNORE INTO config (clave, valor) VALUES ('secreto', ?)").bind(nuevo).run();
      return (await db.prepare("SELECT valor FROM config WHERE clave = 'secreto'").first()).valor;
    },

    // Control de intentos de clave fallidos, guardado en la base porque el Worker no tiene memoria propia.
    async intentos(ip) {
      await iniciar();
      return db.prepare('SELECT n, hasta FROM intentos WHERE ip = ?').bind(ip).first();
    },
    async registrarFallo(ip, ahora, ventanaMs) {
      await iniciar();
      await db
        .prepare(`INSERT INTO intentos (ip, n, hasta) VALUES (?1, 1, ?2)
                  ON CONFLICT (ip) DO UPDATE SET
                    n = CASE WHEN hasta > ?3 THEN n + 1 ELSE 1 END,
                    hasta = CASE WHEN hasta > ?3 THEN hasta ELSE ?2 END`)
        .bind(ip, ahora + ventanaMs, ahora)
        .run();
    },
    async limpiarIntentos(ip) {
      await iniciar();
      await db.prepare('DELETE FROM intentos WHERE ip = ?').bind(ip).run();
    },

    // Solo para pruebas automáticas; el Worker solo lo expone si PERMITIR_VACIAR=1.
    async _vaciarTodo() {
      await iniciar();
      await db.batch([
        db.prepare('DELETE FROM pago_dias'),
        db.prepare('DELETE FROM pagos'),
        db.prepare('DELETE FROM intentos'),
        db.prepare("DELETE FROM sqlite_sequence WHERE name = 'pagos'"),
      ]);
    },
  };
}