'use strict';
// Lógica de la calculadora del monto, sin nada de pantalla. No usa eval.
// La expresión es un texto como "45×5+10", con los signos + − × ÷.
(function () {
  const MAX_CARACTERES = 9; // por número
  const MAX_CENTIMOS = 100000 * 100; // el mismo máximo que valida el servidor
  const SIGNOS = '+−×÷';
  const terminaEnSigno = (expr) => expr !== '' && SIGNOS.includes(expr.at(-1));

  // Devuelve el resultado, o null si la expresión está incompleta o divide entre 0.
  function evaluar(expr) {
    const partes = expr.match(/\d+\.?\d*|[+−×÷]/g) || [];
    if (partes.length % 2 === 0 || partes.join('') !== expr) return null;
    // Primero se resuelven × y ÷; lo que queda son sumandos, que se suman al final.
    const sumandos = [];
    for (let i = 0; i < partes.length; i += 2) {
      const n = Number(partes[i]);
      const signo = i === 0 ? '+' : partes[i - 1];
      if (!Number.isFinite(n) || !SIGNOS.includes(signo)) return null;
      if (signo === '+') sumandos.push(n);
      else if (signo === '−') sumandos.push(-n);
      else if (signo === '×') sumandos.push(sumandos.pop() * n);
      else if (n === 0) return null;
      else sumandos.push(sumandos.pop() / n);
    }
    return sumandos.reduce((s, n) => s + n, 0);
  }

  // Resultado en céntimos. toPrecision quita el error de los decimales (1.005 × 100 = 100.49999…).
  function centimos(expr) {
    const v = evaluar(expr);
    return v === null ? null : Math.round(Number((v * 100).toPrecision(12)));
  }

  // Lo que se muestra en grande: si aún falta un número ("45×"), el resultado hasta ahí.
  const parcial = (expr) => centimos(terminaEnSigno(expr) ? expr.slice(0, -1) : expr) || 0;

  function usable(expr) {
    const c = centimos(expr);
    return c !== null && c > 0 && c <= MAX_CENTIMOS;
  }

  // Céntimos a texto para la expresión: 22500 → "225", 22550 → "225.5".
  const aTexto = (c) => String(c / 100);

  // Recibe la expresión y la tecla, y devuelve la expresión nueva.
  // "terminado" = el número a la vista ya es un resultado: escribir un dígito empieza de cero.
  function teclear(expr, tecla, terminado) {
    if (tecla === 'C') return '';
    if (tecla === '⌫') return expr.slice(0, -1);
    if (tecla === '=') {
      const c = centimos(expr);
      return c === null || c < 0 || aTexto(c).length > MAX_CARACTERES ? expr : aTexto(c);
    }
    if (SIGNOS.includes(tecla)) {
      if (expr === '') return '';
      return (terminaEnSigno(expr) ? expr.slice(0, -1) : expr.replace(/\.$/, '')) + tecla;
    }
    const base = terminado ? '' : expr;
    const numero = /[\d.]*$/.exec(base)[0];
    if (tecla === '.') {
      if (numero.includes('.') || numero.length >= MAX_CARACTERES) return base;
      return base + (numero === '' ? '0.' : '.');
    }
    if (numero.length >= MAX_CARACTERES) return base;
    return (numero === '0' ? base.slice(0, -1) : base) + tecla;
  }

  // Botón "× N días seleccionados".
  const porDias = (expr, n) => (expr === '' ? '' : teclear(expr, '×') + n);

  globalThis.Calculadora = { evaluar, centimos, parcial, usable, aTexto, teclear, porDias };
})();
