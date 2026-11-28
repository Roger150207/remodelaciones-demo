/* Musee · cotizador determinista (sin DOM: sirve en navegador y en Node).
 *
 * Fuentes de los rangos (solo referencia; los precios son de EJEMPLO):
 * - Level Up Construcción (levelupconstruccion.mx): desde $240/m² pisos, $60/m² pintura, $750/m² tablaroca, $185/m² impermeabilización.
 * - directorioempresas.mx Monterrey: pisos $268–$751, laminado $236–$451, LVT $279–$557, pintura $38–$129,
 *   tablaroca $225–$697, impermeabilización $129–$515 por m².
 * - Hogarix: tablaroca muro desde $750, plafón desde $650, nicho desde $2,500.
 * - Habitissimo Monterrey: baño completo $39,000–$68,000, promedio $53,500; 8 m² $57,400.
 * - Adestajo, guía julio 2026: baño $8,000–$18,000/m².
 * - Cocinas, cubiertas y closets: tabla interna de abril–nov 2026 (api/_lib/precios.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MuseeCotizador = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* =====================================================================
   * Aquí se reemplazan los precios de cada negocio.
   * Todo en MXN, ANTES de IVA, como rangos [mínimo, máximo] por unidad.
   * ===================================================================== */
  var CATALOGO = {
    empresa: 'Reforma Innovare',
    whatsapp: '524441107319',
    iva: 0.16,
    minimoServicio: 3500,   /* mínimo por servicio, antes de IVA */
    redondeo: 100,          /* mínimos hacia abajo, máximos hacia arriba */
    piso: {
      tipos: {
        ceramico:    { etiqueta: 'Cerámico',        rango: [350, 550] },
        porcelanato: { etiqueta: 'Porcelanato',     rango: [450, 750] },
        laminado:    { etiqueta: 'Laminado',        rango: [250, 450] },
        vinilico:    { etiqueta: 'Vinílico (LVT)',  rango: [280, 560] }
      },
      retiro: [80, 150]     /* por m², retiro de piso existente */
    },
    pintura: {
      tipos: {
        interior: { etiqueta: 'Interior', rango: [60, 110] },
        exterior: { etiqueta: 'Exterior', rango: [80, 130] }
      }
    },
    tablaroca: {
      tipos: {
        muro:  { etiqueta: 'Muro divisorio',        rango: [600, 850] },
        plafon: { etiqueta: 'Plafón o falso techo', rango: [550, 750] }
      },
      nicho: [2500, 4000]   /* por pieza */
    },
    impermeabilizacion: {
      acrilica: [180, 320], /* por m² */
      malla: [40, 80]       /* por m², refuerzo opcional */
    },
    bano: { porM2: [9000, 13500], minM2: 3 },
    cocina: {
      materiales: {
        melamina: { etiqueta: 'Melamina',       rango: [8000, 13000] },
        mdf:      { etiqueta: 'MDF laqueado',   rango: [12000, 20000] },
        madera:   { etiqueta: 'Madera sólida',  rango: [15000, 22000] }
      },
      cubiertas: {
        laminado: { etiqueta: 'Laminado', rango: [1500, 3500] },
        granito:  { etiqueta: 'Granito',  rango: [3500, 7000] },
        cuarzo:   { etiqueta: 'Cuarzo',   rango: [4500, 8500] },
        ninguna:  { etiqueta: 'Sin cubierta', rango: [0, 0] }
      }
    },
    closet: {
      tipos: {
        melamina: { etiqueta: 'Melamina', rango: [6000, 10000] },
        mdf:      { etiqueta: 'MDF',      rango: [8000, 15000] }
      },
      vestidor: [35000, 65000]   /* proyecto típico */
    }
  };

  /* ---------- Utilidades ---------- */
  function fmt(n) {
    n = Math.round(Number(n) || 0);
    return '$' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function rangoTxt(r) { return r[0] === r[1] ? fmt(r[0]) : fmt(r[0]) + '–' + fmt(r[1]); }
  function bajo(n) { return Math.floor(n / CATALOGO.redondeo + 1e-9) * CATALOGO.redondeo; }
  function alto(n) { return Math.ceil(n / CATALOGO.redondeo - 1e-9) * CATALOGO.redondeo; }
  function num(v) {
    if (typeof v === 'number') return v;
    if (typeof v !== 'string') return NaN;
    var s = v.trim().replace(/\s+/g, '').replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
    return Number(s);
  }
  function qtyTxt(q) { return String(Math.round(q * 100) / 100).replace('.', ','); }
  function opcionesDe(tabla) {
    return Object.keys(tabla).map(function (k) { return { id: k, etiqueta: tabla[k].etiqueta }; });
  }
  var SI_NO = [{ id: 'si', etiqueta: 'Sí' }, { id: 'no', etiqueta: 'No' }];

  /* ---------- Servicios y preguntas ---------- */
  function m2q(texto, max) {
    return { id: 'm2', texto: texto || '¿Cuántos metros cuadrados son?', tipo: 'numero', unidad: 'm²', min: 1, max: max || 500, placeholder: 'Ej. 25' };
  }
  function mlq(texto) {
    return { id: 'ml', texto: texto, tipo: 'numero', unidad: 'm lineales', min: 0.5, max: 40, placeholder: 'Ej. 4' };
  }
  var C = CATALOGO;
  var SERVICIOS = [
    { id: 'cocina', etiqueta: 'Cocina', preguntas: [
      mlq('¿Cuántos metros lineales de frente tiene la cocina?'),
      { id: 'material', texto: '¿De qué material quieres los frentes?', tipo: 'opciones', opciones: opcionesDe(C.cocina.materiales), claves: { melamina: /melamin/, mdf: /\bmdf\b|laquead/, madera: /madera|parota|nogal|pino|solid/ } },
      { id: 'cubierta', texto: '¿Qué cubierta prefieres?', tipo: 'opciones', opciones: opcionesDe(C.cocina.cubiertas), defecto: 'ninguna', claves: { laminado: /laminad|formica/, granito: /granito/, cuarzo: /cuarzo/, ninguna: /sin cubierta/ } }
    ] },
    { id: 'bano', etiqueta: 'Baño', preguntas: [
      m2q('¿Cuántos m² tiene el baño?', 30)
    ] },
    { id: 'piso', etiqueta: 'Piso', preguntas: [
      { id: 'tipo', texto: '¿Qué tipo de piso quieres?', tipo: 'opciones', opciones: opcionesDe(C.piso.tipos), claves: { ceramico: /cerami|azulejo/, porcelanato: /porcelan/, laminado: /laminad/, vinilico: /vinil|lvt/ } },
      m2q('¿Cuántos m² de piso?'),
      { id: 'retiro', texto: '¿Hay que retirar el piso existente?', tipo: 'opciones', opciones: SI_NO, defecto: 'no', claves: { si: /retir|quitar|demol|levantar/ } }
    ] },
    { id: 'pintura', etiqueta: 'Pintura', preguntas: [
      { id: 'tipo', texto: '¿Pintura interior o exterior?', tipo: 'opciones', opciones: opcionesDe(C.pintura.tipos), defecto: 'interior', claves: { interior: /interior|recamara|sala|cuarto/, exterior: /exterior|fachada|afuera/ } },
      m2q('¿Cuántos m² de muro o plafón?')
    ] },
    { id: 'tablaroca', etiqueta: 'Tablaroca', preguntas: [
      { id: 'tipo', texto: '¿Qué vas a construir?', tipo: 'opciones', opciones: opcionesDe(C.tablaroca.tipos), defecto: 'muro', claves: { muro: /muro|divisori|pared/, plafon: /plafon|falso techo|techo/ } },
      m2q('¿Cuántos m² son?'),
      { id: 'nichos', texto: '¿Cuántos nichos decorativos quieres? (0 si ninguno)', tipo: 'numero', unidad: 'piezas', min: 0, max: 30, entero: true, defecto: 0, placeholder: 'Ej. 2' }
    ] },
    { id: 'impermeabilizacion', etiqueta: 'Impermeabilización', preguntas: [
      m2q('¿Cuántos m² de azotea?'),
      { id: 'malla', texto: '¿Con malla de refuerzo?', tipo: 'opciones', opciones: SI_NO, defecto: 'no', claves: { si: /malla|refuerzo/ } }
    ] },
    { id: 'closet', etiqueta: 'Closet', preguntas: [
      { id: 'tipo', texto: '¿Qué necesitas?', tipo: 'opciones', opciones: [{ id: 'melamina', etiqueta: 'Closet en melamina' }, { id: 'mdf', etiqueta: 'Closet en MDF' }, { id: 'vestidor', etiqueta: 'Vestidor' }], claves: { vestidor: /vestidor|walk/, melamina: /melamin/, mdf: /\bmdf\b|laquead/ } },
      Object.assign(mlq('¿Cuántos metros lineales de closet?'), { aplica: function (r) { return r.tipo !== 'vestidor'; } })
    ] },
    { id: 'integral', etiqueta: 'Remodelación integral', preguntas: [] }
  ];

  function servicio(id) {
    for (var i = 0; i < SERVICIOS.length; i++) if (SERVICIOS[i].id === id) return SERVICIOS[i];
    return null;
  }
  function preguntasDe(id, resp) {
    var s = servicio(id);
    if (!s) return [];
    return s.preguntas.filter(function (q) { return !q.aplica || q.aplica(resp || {}); });
  }

  /* Valida una respuesta; devuelve { ok, valor } o { ok:false, error } */
  function validar(q, v) {
    if (q.tipo === 'opciones') {
      var okOpt = q.opciones.some(function (o) { return o.id === v; });
      return okOpt ? { ok: true, valor: v } : { ok: false, error: 'Elige una de las opciones.' };
    }
    var n = num(v);
    if (!isFinite(n)) return { ok: false, error: 'Escribe solo un número, por ejemplo ' + (q.placeholder || '10').replace('Ej. ', '') + '.' };
    if (q.entero && Math.floor(n) !== n) return { ok: false, error: 'Escribe un número entero.' };
    if (n < q.min || n > q.max) return { ok: false, error: 'Debe estar entre ' + q.min + ' y ' + q.max + ' ' + q.unidad + '.' };
    return { ok: true, valor: n };
  }

  /* ---------- Cálculo ---------- */
  function linea(concepto, cant, unidad, rango) {
    var min = bajo(cant * rango[0]), max = alto(cant * rango[1]);
    return { concepto: concepto, detalle: qtyTxt(cant) + ' ' + unidad + ' × ' + rangoTxt(rango), cantidad: cant, unidad: unidad, min: min, max: max };
  }
  function falla(error) { return { ok: false, error: error }; }

  function calcular(servicioId, respuestas) {
    var s = servicio(servicioId);
    if (!s) return falla('Servicio no reconocido.');
    if (servicioId === 'integral') {
      return { ok: false, visita: true, error: 'La remodelación integral se cotiza con medidas en visita.' };
    }
    var r = {}, preguntas = preguntasDe(servicioId, respuestas || {});
    for (var i = 0; i < preguntas.length; i++) {
      var q = preguntas[i];
      var raw = respuestas ? respuestas[q.id] : undefined;
      if ((raw === undefined || raw === null || raw === '') && q.defecto !== undefined) raw = q.defecto;
      var v = validar(q, raw);
      if (!v.ok) return falla(q.id + ': ' + v.error);
      r[q.id] = v.valor;
    }
    var lineas = [], notas = [];
    if (servicioId === 'piso') {
      var t = C.piso.tipos[r.tipo];
      lineas.push(linea('Piso ' + t.etiqueta.toLowerCase() + ' (colocación con material básico)', r.m2, 'm²', t.rango));
      if (r.retiro === 'si') lineas.push(linea('Retiro de piso existente', r.m2, 'm²', C.piso.retiro));
    } else if (servicioId === 'pintura') {
      var p = C.pintura.tipos[r.tipo];
      lineas.push(linea('Pintura ' + p.etiqueta.toLowerCase() + ' (preparación incluida)', r.m2, 'm²', p.rango));
    } else if (servicioId === 'tablaroca') {
      var tb = C.tablaroca.tipos[r.tipo];
      lineas.push(linea(tb.etiqueta + ' (material + instalación)', r.m2, 'm²', tb.rango));
      if (r.nichos > 0) lineas.push(linea('Nicho decorativo', r.nichos, r.nichos === 1 ? 'pieza' : 'piezas', C.tablaroca.nicho));
    } else if (servicioId === 'impermeabilizacion') {
      lineas.push(linea('Impermeabilización acrílica elastomérica', r.m2, 'm²', C.impermeabilizacion.acrilica));
      if (r.malla === 'si') lineas.push(linea('Malla de refuerzo', r.m2, 'm²', C.impermeabilizacion.malla));
    } else if (servicioId === 'bano') {
      var m2 = r.m2;
      if (m2 < C.bano.minM2) { m2 = C.bano.minM2; notas.push('Baño cotizado con un mínimo de ' + C.bano.minM2 + ' m².'); }
      lineas.push(linea('Baño completo (demolición, plomería, recubrimientos, mueble y sanitarios básicos)', m2, 'm²', C.bano.porM2));
      notas.push('Los acabados premium se confirman en la visita.');
    } else if (servicioId === 'cocina') {
      var m = C.cocina.materiales[r.material], cu = C.cocina.cubiertas[r.cubierta];
      lineas.push(linea('Cocina integral en ' + m.etiqueta.toLowerCase() + ' (muebles + instalación)', r.ml, 'm lineales', m.rango));
      if (r.cubierta !== 'ninguna') lineas.push(linea('Cubierta de ' + cu.etiqueta.toLowerCase(), r.ml, 'm lineales', cu.rango));
      else notas.push('Sin cubierta incluida.');
    } else if (servicioId === 'closet') {
      if (r.tipo === 'vestidor') {
        lineas.push({ concepto: 'Vestidor (proyecto típico)', detalle: '1 proyecto × ' + rangoTxt(C.closet.vestidor), cantidad: 1, unidad: 'proyecto', min: bajo(C.closet.vestidor[0]), max: alto(C.closet.vestidor[1]) });
      } else {
        var ct = C.closet.tipos[r.tipo];
        lineas.push(linea('Closet en ' + ct.etiqueta.toLowerCase(), r.ml, 'm lineales', ct.rango));
      }
    }
    var smin = 0, smax = 0;
    lineas.forEach(function (l) { smin += l.min; smax += l.max; });
    var piso = C.minimoServicio;
    if (smin < piso || smax < piso) {
      smin = Math.max(smin, piso); smax = Math.max(smax, piso);
      notas.push('Aplica el mínimo por servicio de ' + fmt(piso) + ' antes de IVA.');
    }
    var ivaMin = Math.round(smin * C.iva), ivaMax = Math.round(smax * C.iva);
    return {
      ok: true, servicioId: servicioId, etiqueta: s.etiqueta, lineas: lineas,
      subtotalMin: smin, subtotalMax: smax, ivaMin: ivaMin, ivaMax: ivaMax,
      totalMin: smin + ivaMin, totalMax: smax + ivaMax, notas: notas
    };
  }

  function totalGeneral(cotizaciones) {
    var t = { subtotalMin: 0, subtotalMax: 0, ivaMin: 0, ivaMax: 0, totalMin: 0, totalMax: 0 };
    (cotizaciones || []).forEach(function (c) {
      if (!c || !c.ok) return;
      Object.keys(t).forEach(function (k) { t[k] += c[k]; });
    });
    return t;
  }

  /* ---------- Lista de precios (para mostrar) ---------- */
  function listaPrecios() {
    var g = [];
    function tipos(tabla, unidad, pref) {
      return Object.keys(tabla).filter(function (k) { return tabla[k].rango[1] > 0; }).map(function (k) {
        return { nombre: (pref || '') + tabla[k].etiqueta, unidad: unidad, rango: tabla[k].rango };
      });
    }
    g.push({ grupo: 'Pisos (colocación, material básico)', items: tipos(C.piso.tipos, 'm²').concat([{ nombre: 'Retiro de piso existente', unidad: 'm²', rango: C.piso.retiro }]) });
    g.push({ grupo: 'Pintura (preparación incluida)', items: tipos(C.pintura.tipos, 'm²') });
    g.push({ grupo: 'Tablaroca (material + instalación)', items: tipos(C.tablaroca.tipos, 'm²').concat([{ nombre: 'Nicho decorativo', unidad: 'pieza', rango: C.tablaroca.nicho }]) });
    g.push({ grupo: 'Impermeabilización de azotea', items: [{ nombre: 'Acrílica elastomérica', unidad: 'm²', rango: C.impermeabilizacion.acrilica }, { nombre: 'Malla de refuerzo (opcional)', unidad: 'm²', rango: C.impermeabilizacion.malla }] });
    g.push({ grupo: 'Baño completo', items: [{ nombre: 'Baño completo (mín. ' + C.bano.minM2 + ' m²)', unidad: 'm²', rango: C.bano.porM2 }] });
    g.push({ grupo: 'Cocina integral (muebles + instalación)', items: tipos(C.cocina.materiales, 'm lineal') });
    g.push({ grupo: 'Cubierta de cocina', items: tipos(C.cocina.cubiertas, 'm lineal') });
    g.push({ grupo: 'Closets', items: tipos(C.closet.tipos, 'm lineal').concat([{ nombre: 'Vestidor (proyecto típico)', unidad: 'proyecto', rango: C.closet.vestidor }]) });
    return g;
  }

  /* ---------- Texto libre ---------- */
  function sinAcentos(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }
  var DETECTORES = [
    ['cocina', /cocina/], ['bano', /\bbano/], ['closet', /closet|vestidor|ropero/],
    ['impermeabilizacion', /impermeab|azotea|gotera/], ['tablaroca', /tablaroca|tabla roca|plafon|falso techo|nicho|muro divisorio/],
    ['pintura', /\bpint(ar|ura|e|en|o)\b|pintad/], ['piso', /\bpisos?\b|porcelanato|ceramic|laminado|vinil|\blvt\b/],
    ['integral', /remodelacion|integral|casa completa/]
  ];
  function detectarServicio(texto) {
    var t = sinAcentos(texto);
    for (var i = 0; i < DETECTORES.length; i++) if (DETECTORES[i][1].test(t)) return DETECTORES[i][0];
    return null;
  }
  function primerNumero(texto) {
    var t = sinAcentos(texto).replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
    var m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|mts2?|mt2|metros?|ml|m\b)/) || t.match(/(\d+(?:[.,]\d+)?)/);
    return m ? Number(m[1].replace(',', '.')) : NaN;
  }
  /* → { servicioId, respuestas (detectadas), pendientes: [ids sin dato ni defecto] } o null */
  function interpretarTexto(texto) {
    var id = detectarServicio(texto);
    if (!id) return null;
    var t = sinAcentos(texto), resp = {};
    var n = primerNumero(texto);
    var preguntas = servicio(id).preguntas;
    preguntas.forEach(function (q) {
      if (q.tipo === 'numero') {
        if ((q.id === 'm2' || q.id === 'ml') && isFinite(n)) resp[q.id] = n;
      } else if (q.claves) {
        var hallado = null;
        Object.keys(q.claves).forEach(function (k) { if (!hallado && q.claves[k].test(t)) hallado = k; });
        if (hallado) resp[q.id] = hallado;
      }
    });
    if (id === 'closet' && resp.tipo === 'vestidor') delete resp.ml;
    var pendientes = [];
    preguntasDe(id, resp).forEach(function (q) {
      if (resp[q.id] === undefined && q.defecto === undefined) pendientes.push(q.id);
    });
    return { servicioId: id, respuestas: resp, pendientes: pendientes };
  }

  /* ---------- WhatsApp ---------- */
  function limpio(s, max) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 80); }
  /* datos: { cotizaciones: [resultado de calcular], cita: {dia, hora}, nombre, telefono, zona } */
  function resumenWhatsApp(datos) {
    datos = datos || {};
    var cots = (datos.cotizaciones || []).filter(function (c) { return c && c.ok; });
    var quien = limpio(datos.nombre, 60);
    var L = ['Hola' + (quien ? ', soy ' + quien : '') + '. Les escribo desde la página de ' + C.empresa + '.'];
    if (cots.length) {
      L.push('', 'COTIZACIÓN PRELIMINAR (precios de ejemplo, antes de visita):');
      cots.forEach(function (c) {
        L.push('• ' + c.etiqueta + ': ' + fmt(c.subtotalMin) + '–' + fmt(c.subtotalMax) + ' + IVA');
        c.lineas.forEach(function (l) { L.push('   - ' + l.concepto + ' (' + l.detalle + ')'); });
      });
      var g = totalGeneral(cots);
      L.push('Total con IVA 16%: ' + fmt(g.totalMin) + '–' + fmt(g.totalMax) + ' MXN');
    }
    var cita = datos.cita;
    if (cita && cita.dia && cita.hora) {
      L.push('', 'VISITA SOLICITADA: ' + limpio(cita.dia) + ', ' + limpio(cita.hora));
    }
    var datosPersona = [];
    if (limpio(datos.nombre, 60)) datosPersona.push('Nombre: ' + limpio(datos.nombre, 60));
    if (limpio(datos.telefono, 20)) datosPersona.push('Teléfono: ' + limpio(datos.telefono, 20));
    if (limpio(datos.zona, 40)) datosPersona.push('Zona: ' + limpio(datos.zona, 40));
    if (datosPersona.length) L.push(datosPersona.join(' · '));
    L.push('', 'Cotización generada en la demo de la página.');
    var texto = L.join('\n');
    return { texto: texto, url: 'https://wa.me/' + C.whatsapp + '?text=' + encodeURIComponent(texto) };
  }

  return {
    CATALOGO: CATALOGO, SERVICIOS: SERVICIOS, SI_NO: SI_NO,
    servicio: servicio, preguntasDe: preguntasDe, validar: validar,
    calcular: calcular, totalGeneral: totalGeneral, listaPrecios: listaPrecios,
    interpretarTexto: interpretarTexto, detectarServicio: detectarServicio,
    formatearMXN: fmt, rangoTxt: rangoTxt, resumenWhatsApp: resumenWhatsApp
  };
});
