'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Q = require('../assets/js/musee-cotizador.js');

const ok = (id, r) => { const c = Q.calcular(id, r); assert.ok(c.ok, JSON.stringify(c)); return c; };

test('piso porcelanato 20 m2 con retiro', () => {
  const c = ok('piso', { tipo: 'porcelanato', m2: 20, retiro: 'si' });
  assert.equal(c.subtotalMin, 20 * 450 + 20 * 80);
  assert.equal(c.subtotalMax, 20 * 750 + 20 * 150);
  assert.equal(c.lineas.length, 2);
});
test('pintura interior 40 m2', () => {
  const c = ok('pintura', { tipo: 'interior', m2: 40 });
  assert.equal(c.subtotalMin, 3500);   // 2,400 sube al mínimo
  assert.equal(c.subtotalMax, 4400);
});
test('tablaroca muro 10 m2 + 2 nichos', () => {
  const c = ok('tablaroca', { tipo: 'muro', m2: 10, nichos: 2 });
  assert.equal(c.subtotalMin, 6000 + 5000);
  assert.equal(c.subtotalMax, 8500 + 8000);
});
test('impermeabilización 50 m2 con malla', () => {
  const c = ok('impermeabilizacion', { m2: 50, malla: 'si' });
  assert.equal(c.subtotalMin, 9000 + 2000);
  assert.equal(c.subtotalMax, 16000 + 4000);
});
test('baño 5 m2 y mínimo de 3 m2', () => {
  const c = ok('bano', { m2: 5 });
  assert.equal(c.subtotalMin, 45000);
  assert.equal(c.subtotalMax, 67500);
  const p = ok('bano', { m2: 2 });
  assert.equal(p.subtotalMin, 27000);
  assert.ok(p.notas.some((n) => /mínimo de 3 m²/.test(n)));
});
test('cocina melamina 4 ml con cuarzo', () => {
  const c = ok('cocina', { ml: 4, material: 'melamina', cubierta: 'cuarzo' });
  assert.equal(c.subtotalMin, 32000 + 18000);
  assert.equal(c.subtotalMax, 52000 + 34000);
  const s = ok('cocina', { ml: 4, material: 'mdf', cubierta: 'ninguna' });
  assert.equal(s.lineas.length, 1);
});
test('closet mdf 3 ml y vestidor', () => {
  const c = ok('closet', { tipo: 'mdf', ml: 3 });
  assert.equal(c.subtotalMin, 24000);
  assert.equal(c.subtotalMax, 45000);
  const v = ok('closet', { tipo: 'vestidor' });
  assert.equal(v.subtotalMin, 35000);
  assert.equal(v.subtotalMax, 65000);
});
test('remodelación integral no se cotiza', () => {
  const c = Q.calcular('integral', {});
  assert.equal(c.ok, false);
  assert.equal(c.visita, true);
});
test('mínimo por servicio', () => {
  const c = ok('pintura', { tipo: 'interior', m2: 10 });
  assert.equal(c.subtotalMin, 3500);
  assert.equal(c.subtotalMax, 3500);
  assert.ok(c.notas.some((n) => /mínimo por servicio/.test(n)));
});
test('IVA 16%', () => {
  const c = ok('piso', { tipo: 'ceramico', m2: 30, retiro: 'no' });
  assert.equal(c.ivaMin, Math.round(c.subtotalMin * 0.16));
  assert.equal(c.ivaMax, Math.round(c.subtotalMax * 0.16));
  assert.equal(c.totalMin, c.subtotalMin + c.ivaMin);
  assert.equal(c.totalMax, c.subtotalMax + c.ivaMax);
});
test('redondeo a múltiplos de 100', () => {
  const c = ok('piso', { tipo: 'ceramico', m2: 12.3, retiro: 'no' });
  assert.equal(c.subtotalMin % 100, 0);
  assert.equal(c.subtotalMax % 100, 0);
  assert.equal(c.subtotalMin, 4300);   // 4305 baja a 4300
  assert.equal(c.subtotalMax, 6800);   // 6765 sube a 6800
});
test('entradas inválidas no rompen', () => {
  const malos = [
    ['piso', { tipo: 'ceramico', m2: 0 }], ['piso', { tipo: 'ceramico', m2: 501 }],
    ['piso', { tipo: 'oro', m2: 10 }], ['piso', { tipo: 'ceramico', m2: 'abc' }],
    ['cocina', { ml: 0.1, material: 'mdf' }], ['cocina', { ml: 41, material: 'mdf' }],
    ['pintura', null], ['pintura', undefined], ['nada', {}], [undefined, undefined],
    ['tablaroca', { tipo: 'muro', m2: 5, nichos: -1 }], ['tablaroca', { tipo: 'muro', m2: NaN }]
  ];
  for (const [id, r] of malos) {
    const c = Q.calcular(id, r);
    assert.equal(c.ok, false, id + ' ' + JSON.stringify(r));
    assert.equal(typeof c.error, 'string');
  }
  assert.equal(Q.calcular('piso', { tipo: 'ceramico', m2: '25' }).ok, true);
});
test('formatearMXN', () => {
  assert.equal(Q.formatearMXN(1234567), '$1,234,567');
  assert.equal(Q.formatearMXN(0), '$0');
});
test('WhatsApp: URL con resumen', () => {
  const a = ok('cocina', { ml: 4, material: 'melamina', cubierta: 'granito' });
  const b = ok('pintura', { tipo: 'interior', m2: 40 });
  const w = Q.resumenWhatsApp({ cotizaciones: [a, b], cita: { dia: 'Lun 30 nov', hora: '11:00' }, nombre: 'Ana López', telefono: '8112345678', zona: 'San Pedro' });
  assert.ok(w.url.startsWith('https://wa.me/524441107319?text='));
  const t = decodeURIComponent(w.url.split('?text=')[1]);
  assert.equal(t, w.texto);
  const g = Q.totalGeneral([a, b]);
  assert.ok(t.includes(Q.formatearMXN(g.totalMin)) && t.includes(Q.formatearMXN(g.totalMax)));
  for (const s of ['Cocina', 'Pintura', 'Lun 30 nov', '11:00', 'Ana López', '8112345678', 'San Pedro', 'demo de la página']) assert.ok(t.includes(s), s);
});
test('WhatsApp sin datos no rompe', () => {
  assert.ok(Q.resumenWhatsApp().url.startsWith('https://wa.me/524441107319?text='));
});
test('texto libre', () => {
  let r = Q.interpretarTexto('cuánto cuesta pintar 40 m2');
  assert.equal(r.servicioId, 'pintura'); assert.equal(r.respuestas.m2, 40); assert.deepEqual(r.pendientes, []);
  r = Q.interpretarTexto('piso porcelanato 25 metros');
  assert.equal(r.servicioId, 'piso'); assert.equal(r.respuestas.tipo, 'porcelanato'); assert.equal(r.respuestas.m2, 25); assert.deepEqual(r.pendientes, []);
  r = Q.interpretarTexto('quiero una cocina');
  assert.equal(r.servicioId, 'cocina'); assert.deepEqual(r.pendientes, ['ml', 'material']);
  r = Q.interpretarTexto('cocina de 4 metros en melamina');
  assert.deepEqual(r.pendientes, []);
  assert.equal(Q.interpretarTexto('hola buenas'), null);
});
