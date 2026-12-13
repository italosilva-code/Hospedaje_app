// Orden en que se muestran las habitaciones en la pantalla de inicio.
export const HABITACIONES = ['9', '10', '1/2', '3', '4', '5/6', '7', '8', '11', '12', '13'];

export class ErrorApp extends Error {
  constructor(estado, mensaje, datos) {
    super(mensaje);
    this.estado = estado;
    this.datos = datos || {};
  }
}

export function hoyLima() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
}

export function fechaValida(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 2020 || y > 2100) return false;
  const f = new Date(Date.UTC(y, m - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

export function mesValido(s) {
  return typeof s === 'string' && /^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(s);
}
