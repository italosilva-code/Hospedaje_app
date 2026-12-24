// Pruebas de la lógica de la calculadora (no necesitan servidor ni navegador).
import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/calculadora.js';

const { evaluar, centimos, parcial, usable, aTexto, teclear, porDias } = globalThis.Calculadora;
const escribir = (teclas, inicio = '') => [...teclas].reduce((e, t) => teclear(e, t), inicio);

test('calculadora: × y ÷ van antes que + y −', () => {
  assert.equal(evaluar('45×5'), 225);
  assert.equal(evaluar('10+2×3'), 16);
  assert.equal(evaluar('100−20÷4×2'), 90);
  assert.equal(evaluar('10−3−2'), 5);
  assert.equal(evaluar('5.'), 5);
});

test('calculadora: redondea a céntimos sin errores de decimales', () => {
  assert.equal(centimos('0.1+0.2'), 30);
  assert.equal(centimos('1.005'), 101);
  assert.equal(centimos('100÷3'), 3333);
  assert.equal(centimos('19.99×3'), 5997);
});

test('calculadora: solo se puede usar un resultado completo, mayor que 0 y hasta 100000', () => {
  for (const mala of ['', '45×', '5÷0', '0', '5−5', '5−8', '100000.01', '0.001', 'alert(1)', '1..2', '×5']) {
    assert.equal(usable(mala), false, mala);
  }
  assert.equal(usable('100000'), true);
  assert.equal(usable('0.01'), true);
  assert.equal(parcial('45×'), 4500);
  assert.equal(parcial(''), 0);
});

test('calculadora: teclas', () => {
  assert.equal(escribir('45×5'), '45×5');
  assert.equal(escribir('45×5='), '225');
  assert.equal(escribir('45×+5'), '45+5');
  assert.equal(escribir('1234567890'), '123456789');
  assert.equal(escribir('1.2.5'), '1.25');
  assert.equal(escribir('.5'), '0.5');
  assert.equal(escribir('007'), '7');
  assert.equal(escribir('×÷5.+2'), '5+2');
  assert.equal(escribir('45⌫'), '4');
  assert.equal(escribir('45C'), '');
  assert.equal(escribir('5÷0='), '5÷0');
  assert.equal(teclear('225', '3', true), '3');
  assert.equal(teclear('225', '+', true), '225+');
  assert.equal(porDias('45', 5), '45×5');
  assert.equal(porDias('45+', 5), '45×5');
  assert.equal(porDias('', 5), '');
  assert.equal(aTexto(22550), '225.5');
});
