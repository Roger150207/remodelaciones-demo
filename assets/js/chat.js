/* Musee · la asistente de Reforma Innovare · widget de chat */
(function () {
  'use strict';
  var root = document.getElementById('chat-root');
  if (!root) return;

  var WA = '524441107319';
  var history = [];      // {role, content}: solo para armar el resumen de WhatsApp
  var busy = false;
  var userTurns = 0;
  var M = window.MuseeRespuestas;
  var Q = window.MuseeCotizador;   /* cotizador determinista; sin él el chat sigue como antes */
  var cotizaciones = [];           /* resultados de Q.calcular acumulados */
  var cita = null;                 /* { dia, hora, zona, nombre, telefono } */
  var flow = null;                 /* { id, resp, defaults, q } mientras se hacen preguntas */
  var citaCard = null;
  var offered = false;
  var lastTrigger = null;
  /* Modo AI: intenta /api/chat; sin llave, sin cupo o con falla usa el motor fijo sin avisar del error */
  var API = '/api/chat';
  var WA_PREFIX = 'https://wa.me/' + WA + '?text=';
  var aiOn = /^https?:$/.test(location.protocol) && typeof fetch === 'function';
  var aiFails = 0;
  var conv = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);

  /* ---------- DOM ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  var ICON_CHAT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>';
  var ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  var launch = document.getElementById('chat-launch');
  var fab = document.getElementById('chat-fab');
  var tip = document.getElementById('chat-tip');
  if (!launch || !fab) {   /* respaldo si el HTML no trae el lanzador */
    root.insertAdjacentHTML('afterbegin', '<div class="chat-launch" id="chat-launch"><div class="chat-launch__bob"><button type="button" class="chat-tip" id="chat-tip">¿Te ayudo?</button><button type="button" class="chat-fab" id="chat-fab" aria-label="Abrir chat con Musee, asistente de Reforma Innovare" aria-haspopup="dialog" aria-expanded="false"><img class="chat-fab__img" src="assets/img/musee-192.webp" srcset="assets/img/musee-96.webp 1x, assets/img/musee-192.webp 2x" alt="Musee, asistente de Reforma Innovare" width="72" height="72" decoding="async"></button></div></div>');
    launch = document.getElementById('chat-launch');
    fab = document.getElementById('chat-fab');
    tip = document.getElementById('chat-tip');
  }

  var panel = el('div', 'chat-panel');
  panel.id = 'chat-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-label', 'Chat con Musee, asistente de Reforma Innovare');
  panel.hidden = true;

  var head = el('div', 'chat-head');
  var av = el('img', 'chat-head__av');
  av.src = 'assets/img/musee-384.webp'; av.alt = 'Musee, asistente de Reforma Innovare';
  av.width = 48; av.height = 48; av.decoding = 'async';
  var who = el('div', 'chat-head__who');
  who.appendChild(el('b', null, 'Musee'));
  who.appendChild(el('small', null, 'Asistente de Reforma Innovare'));
  var close = el('button', 'chat-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Cerrar el chat');
  close.innerHTML = ICON_X;
  head.appendChild(av); head.appendChild(who); head.appendChild(close);

  var log = el('div', 'chat-log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-live', 'polite');
  log.tabIndex = 0;

  var actions = el('div', 'chat-actions');
  var leadBtn = el('button', 'chat-link', 'Dejar mis datos y enviar por WhatsApp');
  leadBtn.type = 'button';
  actions.appendChild(leadBtn);

  var form = el('form', 'chat-form');
  form.setAttribute('autocomplete', 'off');
  var input = el('input', 'chat-input');
  input.type = 'text'; input.maxLength = 500;
  input.placeholder = 'Escribe tu duda…';
  input.setAttribute('aria-label', 'Escribe tu mensaje a Musee');
  var send = el('button', 'chat-send', 'Enviar');
  send.type = 'submit';
  form.appendChild(input); form.appendChild(send);

  panel.appendChild(head); panel.appendChild(log); panel.appendChild(actions); panel.appendChild(form);
  root.appendChild(panel);

  /* ---------- Mensajes ---------- */
  function scroll() { log.scrollTop = log.scrollHeight; }
  function addMsg(role, text) {
    if (role === 'user') {
      var m = el('div', 'chat-msg chat-msg--me');
      m.textContent = text;
      log.appendChild(m); scroll();
      return m;
    }
    var row = el('div', 'chat-row');
    var a = el('img', 'chat-row__av');
    a.src = 'assets/img/musee-192.webp'; a.srcset = 'assets/img/musee-96.webp 1x, assets/img/musee-192.webp 2x';
    a.alt = ''; a.width = 32; a.height = 32; a.decoding = 'async';
    var b = el('div', 'chat-msg chat-msg--musee');
    b.textContent = text;
    row.appendChild(a); row.appendChild(b);
    log.appendChild(row); scroll();
    return row;
  }
  /* Chips: cada item es un texto (se envía como mensaje) o { t, fn } (acción directa) */
  function chipBtn(item, box) {
    var label = typeof item === 'string' ? item : item.t;
    var b = el('button', 'chat-chip', label); b.type = 'button';
    b.addEventListener('click', function () {
      if (busy) return;
      box.remove();
      if (typeof item === 'string') submit(item);
      else { userSays(label); item.fn(); }
    });
    return b;
  }
  function clearChips() {
    Array.prototype.forEach.call(log.querySelectorAll('.chat-chips'), function (x) { x.remove(); });
  }
  function addChips(list, more) {
    clearChips();
    var box = el('div', 'chat-chips');
    list.forEach(function (t) { box.appendChild(chipBtn(t, box)); });
    if (more && more.length) {
      var m = el('button', 'chat-chip chat-chip--more', 'Más preguntas'); m.type = 'button';
      m.setAttribute('aria-expanded', 'false');
      m.addEventListener('click', function () {
        m.remove();
        more.forEach(function (t) { box.appendChild(chipBtn(t, box)); });
        scroll();
      });
      box.appendChild(m);
    }
    log.appendChild(box); scroll();
    var ae = document.activeElement;
    if (!ae || ae === document.body) { var f = box.querySelector('button'); if (f) f.focus({ preventScroll: true }); }
  }
  function userSays(t) { addMsg('user', t); }

  /* Musee escribe: tres puntos y luego el texto (con prefers-reduced-motion los puntos no se animan) */
  function say(text, cb) {
    busy = true;
    var row = addMsg('musee', '');
    row.classList.add('chat-row--typing');
    var bub = row.querySelector('.chat-msg');
    var dots = el('span', 'chat-dots'); dots.setAttribute('aria-hidden', 'true');
    dots.innerHTML = '<i></i><i></i><i></i>';
    bub.appendChild(dots); bub.appendChild(el('span', 'sr-only', 'Musee está escribiendo'));
    scroll();
    setTimeout(function () {
      row.classList.remove('chat-row--typing');
      bub.textContent = text;
      busy = false;
      scroll();
      if (cb) cb();
    }, 500 + Math.floor(Math.random() * 300));
  }
  var FIRST = M.CHIPS_INICIO;
  var MORE = M.CHIPS_MAS;
  function ctaButtons(opts) {
    var box = el('div', 'chat-cta');
    var a = el('a', 'chat-btn chat-btn--wa', opts.waLabel || 'Escribir por WhatsApp');
    a.href = opts.waHref || waLink('Hola, vengo de la página de Reforma Innovare y quiero cotizar.');
    a.target = '_blank'; a.rel = 'noopener';
    box.appendChild(a);
    if (opts.cotizador !== false) {
      var c = el('a', 'chat-btn chat-btn--ghost', 'Ir al cotizador');
      c.href = '#filtro';
      c.addEventListener('click', function () { closePanel(false); });
      box.appendChild(c);
    }
    log.appendChild(box); scroll();
  }
  function waLink(text) { return 'https://wa.me/' + WA + '?text=' + encodeURIComponent(text); }

  var LEAD_NOW = { visita: 1, contacto: 1, afirmar: 1, precio: 1, gracias: 1 };
  function maybeOffer(r) {
    if (offered || !r.lead) return;
    if (LEAD_NOW[r.tema] || userTurns >= 3) { offered = true; openLeadForm(); }
  }

  function submit(text) {
    text = String(text || '').trim();
    if (!text || busy) return;
    if (Q && routeLocal(text)) return;
    userTurns++;
    addMsg('user', text);
    history.push({ role: 'user', content: text });
    input.value = '';
    busy = true;
    if (aiOn) askAI(text); else answerFixed(text);
  }

  /* Respuestas fijas: el motor de siempre */
  function answerFixed(text, aviso) {
    if (aviso) {
      addMsg('musee', aviso);
      history.push({ role: 'assistant', content: aviso });
    }
    var r = M.responder(text);
    addMsg('musee', r.a);
    history.push({ role: 'assistant', content: r.a });
    history = history.slice(-10);
    busy = false;
    if (r.cta) ctaButtons({});
    if (r.chips && r.chips.length) addChips(r.chips.slice(0, 4));
    maybeOffer(r);
    scroll();
    input.focus();
  }

  function askAI(text) {
    var typing = addMsg('musee', 'Escribiendo…');
    typing.classList.add('chat-row--typing');
    var done = false;
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); finish(null, 0); }, 14000);
    function finish(data, status) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      typing.remove();
      if (data && data.ok && typeof data.texto === 'string' && data.texto) {
        aiFails = 0;
        addMsg('musee', data.texto);
        history.push({ role: 'assistant', content: data.texto });
        history = history.slice(-12);
        busy = false;
        var wa = data.wa && typeof data.wa.url === 'string' && data.wa.url.indexOf(WA_PREFIX) === 0 ? data.wa.url : null;
        if (wa) { offered = true; ctaButtons({ waLabel: 'Enviar mi resumen por WhatsApp', waHref: wa, cotizador: false }); }
        if (data.chips && data.chips.length) addChips(data.chips.slice(0, 4));
        scroll();
        input.focus();
        return;
      }
      /* Respaldo: sin llave o sin cupo se queda en fijo el resto de la visita; ante fallas, tras 2 */
      var motivo = data && data.motivo;
      var aviso = null;
      if (status === 429 || motivo === 'cupo') { aiOn = false; aviso = (data && data.aviso) || 'Hoy tuve muchas consultas; te puedo orientar con lo esencial o te armo el WhatsApp.'; }
      else if (motivo === 'sin_llave' || status === 404 || status === 405 || status === 501) aiOn = false;
      else if (++aiFails >= 2) aiOn = false;
      answerFixed(text, aviso);
    }
    try {
      fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conv: conv, messages: history.slice(-12) }),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        var st = res.status;
        return res.json().then(function (d) { finish(d, st); }, function () { finish(null, st); });
      }, function () { finish(null, 0); });
    } catch (e) { finish(null, 0); }
  }

  /* ---------- Cotizador guiado ---------- */
  var ICON_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg>';
  var AVISO = 'Rango preliminar con precios de ejemplo. Cada negocio reemplaza estos precios por los suyos. Precio firme en el presupuesto por escrito tras la visita.';
  var PLACEHOLDER = input.placeholder;

  function sinAcentos(s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function waUrl() {
    if (!cotizaciones.length && !cita) return waLink('Hola, vengo de la página de Reforma Innovare y quiero cotizar.');
    return Q.resumenWhatsApp({
      cotizaciones: cotizaciones, cita: cita,
      nombre: cita && cita.nombre, telefono: cita && cita.telefono, zona: cita && cita.zona
    }).url;
  }
  function waButton(label) {
    var a = el('a', 'chat-btn chat-btn--wa', label);
    a.href = waUrl(); a.target = '_blank'; a.rel = 'noopener';
    a.addEventListener('click', function () { a.href = waUrl(); });   /* siempre con el estado más reciente */
    return a;
  }
  function btn(label, cls, fn) {
    var b = el('button', 'chat-btn ' + cls, label); b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function section(cls, title) {
    var c = el('section', 'chat-card' + (cls ? ' ' + cls : ''));
    var h = el('h3', 'chat-card__t', title); h.tabIndex = -1;
    c.appendChild(h);
    log.appendChild(c);
    return c;
  }
  function resetInput() {
    input.placeholder = PLACEHOLDER;
    input.inputMode = '';
    input.setAttribute('aria-label', 'Escribe tu mensaje a Musee');
  }
  function mainChips() {
    return [
      { t: 'Cotizar', fn: askService },
      { t: 'Agendar visita', fn: openCita },
      { t: 'Ver lista de precios', fn: showPrices },
      { t: 'Hablar por WhatsApp', fn: talkWA }
    ];
  }
  function afterChips() {
    var l = [{ t: 'Cotizar', fn: askService }, { t: 'Agendar visita', fn: openCita }];
    if (cotizaciones.length || cita) l.push({ t: 'Enviar por WhatsApp', fn: talkWA });
    return l;
  }

  function askService() {
    flow = null; resetInput();
    say('¿Qué quieres cotizar?', function () {
      var l = Q.SERVICIOS.map(function (s) { return { t: s.etiqueta, fn: function () { startFlow(s.id, {}, false); } }; });
      addChips(l);
    });
  }

  function startFlow(id, resp, defaults) {
    resp = resp || {};
    if (id === 'integral') {
      flow = null; resetInput();
      say('La remodelación integral no se cotiza con un total aquí: se agenda una visita para medir y se cotiza con medidas.', function () {
        addChips([{ t: 'Agendar visita', fn: openCita }, { t: 'Cotizar otro servicio', fn: askService }, { t: 'Hablar por WhatsApp', fn: talkWA }]);
      });
      return;
    }
    flow = { id: id, resp: resp, defaults: !!defaults, q: null, hint: '' };
    Q.preguntasDe(id, resp).forEach(function (q) {   /* respuestas del texto libre fuera de rango se vuelven a preguntar */
      if (q.tipo === 'numero' && resp[q.id] !== undefined) {
        var v = Q.validar(q, resp[q.id]);
        if (!v.ok) { delete resp[q.id]; flow.hint = v.error; }
      }
    });
    nextQuestion();
  }

  function cancelFlow() {
    flow = null; resetInput();
    say('Sin problema. ¿Qué hacemos?', function () { addChips(mainChips()); });
  }

  function nextQuestion() {
    var qs = Q.preguntasDe(flow.id, flow.resp), q = null;
    for (var i = 0; i < qs.length && !q; i++) {
      if (flow.resp[qs[i].id] === undefined && !(flow.defaults && qs[i].defecto !== undefined)) q = qs[i];
    }
    if (!q) { showQuote(); return; }
    flow.q = q;
    var texto = (flow.hint ? flow.hint + ' ' : '') + q.texto;
    flow.hint = '';
    say(texto, function () { askChips(q); });
  }
  function askChips(q) {
    var l = [];
    if (q.tipo === 'opciones') {
      l = q.opciones.map(function (o) { return { t: o.etiqueta, fn: function () { answer(q, o.id); } }; });
    } else {
      input.placeholder = q.placeholder + ' ' + q.unidad;
      input.inputMode = q.entero ? 'numeric' : 'decimal';
      input.setAttribute('aria-label', q.texto);
      input.focus();
    }
    l.push({ t: 'Cancelar', fn: cancelFlow });
    addChips(l);
    if (q.tipo === 'numero') input.focus();
  }
  function answer(q, valor) {
    if (!flow) return;
    flow.resp[q.id] = valor;
    flow.q = null;
    resetInput();
    nextQuestion();
  }

  function showQuote() {
    var c = Q.calcular(flow.id, flow.resp);
    flow = null; resetInput();
    if (!c.ok) {
      say('No pude calcular con esos datos (' + c.error + '). Probemos de nuevo.', askService);
      return;
    }
    cotizaciones.push(c);
    say('Listo. Este es el rango preliminar para ' + c.etiqueta.toLowerCase() + ':', function () {
      renderQuote(c);
      refreshGeneral();
    });
  }

  function renderQuote(c) {
    var card = section('chat-card--quote', 'Cotización: ' + c.etiqueta);
    var t = el('table', 'chat-table');
    t.appendChild(el('caption', 'sr-only', 'Desglose de ' + c.etiqueta));
    var th = el('thead', 'sr-only'), hr = el('tr');
    hr.appendChild(el('th', null, 'Concepto')); hr.appendChild(el('th', null, 'Subtotal'));
    th.appendChild(hr); t.appendChild(th);
    var tb = el('tbody');
    c.lineas.forEach(function (l) {
      var tr = el('tr'), a = el('td'), b = el('td', 'chat-table__n');
      a.appendChild(el('span', 'chat-table__c', l.concepto));
      a.appendChild(el('span', 'chat-table__d', l.detalle));
      b.textContent = Q.rangoTxt([l.min, l.max]);
      tr.appendChild(a); tr.appendChild(b); tb.appendChild(tr);
    });
    t.appendChild(tb);
    var tf = el('tfoot');
    function frow(label, a, b) {
      var tr = el('tr'); tr.appendChild(el('th', null, label));
      tr.appendChild(el('td', 'chat-table__n', Q.rangoTxt([a, b]))); tf.appendChild(tr);
    }
    frow('Subtotal', c.subtotalMin, c.subtotalMax);
    frow('IVA 16%', c.ivaMin, c.ivaMax);
    t.appendChild(tf);
    card.appendChild(t);
    var tot = el('div', 'chat-total');
    tot.appendChild(el('span', 'chat-total__l', 'Total con IVA'));
    tot.appendChild(el('strong', 'chat-total__v', Q.rangoTxt([c.totalMin, c.totalMax]) + ' MXN'));
    card.appendChild(tot);
    if (c.notas.length) {
      var ul = el('ul', 'chat-notes');
      c.notas.forEach(function (n) { ul.appendChild(el('li', null, n)); });
      card.appendChild(ul);
    }
    var gen = el('div', 'chat-general'); gen.hidden = true;
    card.appendChild(gen);
    card.appendChild(el('p', 'chat-aviso', AVISO));
    var row = el('div', 'chat-card__btns');
    row.appendChild(btn('Agregar otro servicio', 'chat-btn--ghost', function () { userSays('Agregar otro servicio'); askService(); }));
    row.appendChild(btn('Agendar visita', 'chat-btn--ghost', function () { userSays('Agendar visita'); openCita(); }));
    row.appendChild(waButton('Enviar por WhatsApp'));
    card.appendChild(row);
    scroll();
  }
  function refreshGeneral() {
    var g = Q.totalGeneral(cotizaciones);
    Array.prototype.forEach.call(log.querySelectorAll('.chat-general'), function (n) {
      n.hidden = cotizaciones.length < 2;
      n.textContent = '';
      n.appendChild(el('span', null, 'Total general (' + cotizaciones.length + ' servicios, con IVA)'));
      n.appendChild(el('strong', null, Q.rangoTxt([g.totalMin, g.totalMax]) + ' MXN'));
    });
  }

  function showPrices() {
    flow = null; resetInput();
    say('Esta es la lista de ejemplo de Reforma Innovare (MXN, antes de IVA):', function () {
      var card = section('chat-card--prices', 'Lista de precios de ejemplo');
      Q.listaPrecios().forEach(function (g) {
        card.appendChild(el('h4', 'chat-prices__g', g.grupo));
        var dl = el('dl', 'chat-prices');
        g.items.forEach(function (i) {
          dl.appendChild(el('dt', null, i.nombre));
          dl.appendChild(el('dd', null, Q.rangoTxt(i.rango) + ' / ' + i.unidad));
        });
        card.appendChild(dl);
      });
      card.appendChild(el('p', 'chat-aviso', 'Precios de ejemplo para esta demo, antes de IVA. Cada negocio carga los suyos. Mínimo por servicio: ' + Q.formatearMXN(Q.CATALOGO.minimoServicio) + '.'));
      scroll();
      addChips([{ t: 'Cotizar', fn: askService }, { t: 'Agendar visita', fn: openCita }]);
    });
  }

  function talkWA() {
    flow = null; resetInput();
    say('Claro. Te paso con el equipo por WhatsApp' + (cotizaciones.length || cita ? ' con tu resumen ya escrito.' : '.'), function () {
      var box = el('div', 'chat-cta');
      box.appendChild(waButton('Abrir WhatsApp'));
      log.appendChild(box); scroll();
    });
  }

  /* ---------- Cita ---------- */
  var DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var HORAS = ['9:00', '11:00', '13:00', '16:00', '18:00'];
  var ZONAS = ['Monterrey', 'San Pedro', 'San Nicolás', 'Guadalupe', 'Apodaca', 'Santa Catarina', 'Escobedo', 'Otra'];
  function proximosDias() {
    var out = [], d = new Date();
    d.setHours(12, 0, 0, 0);
    while (out.length < 6) {
      d.setDate(d.getDate() + 1);
      if (d.getDay() !== 0) out.push(DIAS[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()]);
    }
    return out;
  }
  function normTel(v) {
    var d = String(v || '').replace(/\D/g, '');
    if (d.length === 13 && d.indexOf('521') === 0) d = d.slice(3);
    else if (d.length === 12 && d.indexOf('52') === 0) d = d.slice(2);
    return /^\d{10}$/.test(d) ? d : null;
  }
  function fmtTel(d) { return d.slice(0, 2) + ' ' + d.slice(2, 6) + ' ' + d.slice(6); }

  function openCita() {
    flow = null; resetInput(); clearChips();
    var prev = cita || {};
    say('Elige el día y la hora que te acomodan y déjame tus datos.', function () { renderCitaForm(prev); });
  }

  function renderCitaForm(prev) {
    var old = log.querySelector('.chat-cita'); if (old) old.remove();
    var f = el('form', 'chat-card chat-cita');
    f.noValidate = true;
    f.setAttribute('aria-labelledby', 'cita-t');
    var h = el('h3', 'chat-card__t', 'Agendar visita'); h.id = 'cita-t';
    f.appendChild(h);

    function errEl(id) { var p = el('p', 'chat-err'); p.id = id; p.hidden = true; return p; }
    function radios(legend, name, list, sel) {
      var fs = el('fieldset', 'chat-fs');
      fs.appendChild(el('legend', null, legend));
      var box = el('div', 'chat-pick');
      list.forEach(function (v) {
        var lb = el('label', 'chat-opt');
        var r = el('input'); r.type = 'radio'; r.name = name; r.value = v;
        if (v === sel) r.checked = true;
        lb.appendChild(r); lb.appendChild(el('span', null, v));
        box.appendChild(lb);
      });
      fs.appendChild(box);
      var e = errEl('cita-e-' + name); fs.appendChild(e);
      fs.setAttribute('aria-describedby', e.id);
      f.appendChild(fs);
      return fs;
    }
    function field(label, name, mk, val) {
      var lb = el('label', 'chat-lead__f');
      lb.appendChild(el('span', null, label));
      var i = mk(); i.name = name; i.id = 'cita-' + name;
      if (val) i.value = val;
      lb.appendChild(i);
      var e = errEl('cita-e-' + name);
      lb.appendChild(e);
      i.setAttribute('aria-describedby', e.id);
      f.appendChild(lb);
      return i;
    }
    var fsDia = radios('Día', 'dia', proximosDias(), prev.dia);
    var fsHora = radios('Horario', 'hora', HORAS, prev.hora);
    var iNom = field('Nombre', 'nombre', function () { var i = el('input'); i.type = 'text'; i.maxLength = 60; i.autocomplete = 'name'; return i; }, prev.nombre);
    var iTel = field('Teléfono (10 dígitos)', 'telefono', function () { var i = el('input'); i.type = 'tel'; i.inputMode = 'numeric'; i.maxLength = 20; i.autocomplete = 'tel'; i.placeholder = '81 1234 5678'; return i; }, prev.telefono);
    var iZona = field('Zona o colonia', 'zona', function () {
      var s = el('select');
      var o0 = el('option', null, 'Elige tu zona'); o0.value = ''; s.appendChild(o0);
      ZONAS.forEach(function (z) { var o = el('option', null, z); o.value = z; s.appendChild(o); });
      return s;
    }, prev.zona);

    function showErr(ctl, msg) {
      var e = document.getElementById('cita-e-' + (ctl.name || ctl.getAttribute('data-name')));
      if (!e) return;
      e.textContent = msg; e.hidden = !msg;
      if (ctl.nodeName === 'INPUT' || ctl.nodeName === 'SELECT') {
        if (msg) ctl.setAttribute('aria-invalid', 'true'); else ctl.removeAttribute('aria-invalid');
      }
    }
    function clearOn(ctl, name) {
      ctl.addEventListener('input', function () { var e = f.querySelector('#cita-e-' + name); e.hidden = true; ctl.removeAttribute('aria-invalid'); });
      ctl.addEventListener('change', function () { var e = f.querySelector('#cita-e-' + name); e.hidden = true; ctl.removeAttribute('aria-invalid'); });
    }
    clearOn(iNom, 'nombre'); clearOn(iTel, 'telefono'); clearOn(iZona, 'zona');
    [fsDia, fsHora].forEach(function (fs, k) {
      fs.addEventListener('change', function () { var e = fs.querySelector('.chat-err'); e.hidden = true; fs.removeAttribute('aria-invalid'); });
    });

    var go = el('button', 'chat-btn chat-btn--primary', 'Confirmar solicitud de visita'); go.type = 'submit';
    f.appendChild(go);

    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var first = null;
      function bad(ctl, msg) { showErr(ctl, msg); if (!first) first = ctl; }
      function groupErr(fs, msg) {
        var er = fs.querySelector('.chat-err'); er.textContent = msg; er.hidden = false;
        fs.setAttribute('aria-invalid', 'true');
        if (!first) first = fs.querySelector('input');
      }
      var dia = f.querySelector('input[name="dia"]:checked');
      var hora = f.querySelector('input[name="hora"]:checked');
      var nombre = iNom.value.replace(/\s+/g, ' ').trim();
      var tel = normTel(iTel.value);
      if (!dia) groupErr(fsDia, 'Elige un día.');
      if (!hora) groupErr(fsHora, 'Elige un horario.');
      if (nombre.length < 2) bad(iNom, 'Escribe tu nombre.');
      if (!tel) bad(iTel, 'Escribe tu teléfono a 10 dígitos, por ejemplo 81 1234 5678.');
      if (!iZona.value) bad(iZona, 'Elige tu zona.');
      if (first) { first.focus(); return; }
      cita = { dia: dia.value, hora: hora.value, zona: iZona.value, nombre: nombre, telefono: fmtTel(tel) };
      f.remove();
      renderCitaOk();
    });
    log.appendChild(f);
    scroll();
    var firstR = f.querySelector('input');
    if (firstR) firstR.focus({ preventScroll: true });
    f.scrollIntoView({ block: 'nearest' });
  }

  function renderCitaOk() {
    if (citaCard) citaCard.remove();
    var card = el('section', 'chat-card chat-card--ok');
    var top = el('div', 'chat-ok__top');
    var ic = el('span', 'chat-ok__ic'); ic.innerHTML = ICON_OK;
    var h = el('h3', 'chat-card__t', 'Visita solicitada'); h.tabIndex = -1;
    top.appendChild(ic); top.appendChild(h);
    card.appendChild(top);
    var dl = el('dl', 'chat-prices chat-prices--cita');
    [['Día', cita.dia], ['Hora', cita.hora + ' h'], ['Zona', cita.zona], ['Nombre', cita.nombre], ['Teléfono', cita.telefono]].forEach(function (p) {
      dl.appendChild(el('dt', null, p[0])); dl.appendChild(el('dd', null, p[1]));
    });
    card.appendChild(dl);
    card.appendChild(el('p', 'chat-aviso', 'Solicitud de visita lista. Se confirma al enviarla por WhatsApp.'));
    var row = el('div', 'chat-card__btns chat-card__btns--col');
    row.appendChild(waButton(cotizaciones.length ? 'Enviar cotización y cita por WhatsApp' : 'Enviar cita por WhatsApp'));
    row.appendChild(btn('Cambiar fecha', 'chat-btn--ghost', function () { card.remove(); citaCard = null; renderCitaForm(cita); }));
    card.appendChild(row);
    log.appendChild(card);
    citaCard = card;
    scroll();
    h.focus({ preventScroll: true });
    card.scrollIntoView({ block: 'nearest' });
    if (!cotizaciones.length) addChips([{ t: 'Cotizar un servicio', fn: askService }]);
  }

  /* ---------- Texto libre → flujo local ---------- */
  function intentOf(text) {
    var t = sinAcentos(text);
    if (/\b(agend\w*|cita|visita)\b/.test(t) && !/cost|cuest|cobr|gratis|precio|cuanto/.test(t)) return { type: 'cita' };
    var p = Q.interpretarTexto(text);
    if (p) {
      /* Solo entra al flujo si es pedido de precio/servicio; preguntas de plazos, garantía, etc. siguen al LLM o al motor fijo */
      var conNumero = /\d/.test(t);
      var pideServicio = /cotiz|cuanto (cuesta|sale|cobr)|precio|presupuesto|cost[oa]|quiero|necesito|ocupo|busco|interesa|me gustaria/.test(t) || t.split(/\s+/).length <= 3;
      var esDuda = /tarda|tiempo|garantia|dura\b|zona|trabajan|estilo|idea|mantenim|herraje|proceso|ventaja|diferencia/.test(t);
      if (conNumero || (pideServicio && !esDuda)) return { type: 'servicio', parsed: p };
    }
    if (/\bcotiz\w*/.test(t)) return { type: 'cotizar' };
    return null;
  }
  function dispatch(it) {
    if (it.type === 'cita') openCita();
    else if (it.type === 'servicio') startFlow(it.parsed.servicioId, it.parsed.respuestas, true);
    else askService();
  }
  /* true si el mensaje se atendió aquí (no va al LLM) */
  function routeLocal(text) {
    var it = intentOf(text);
    if (flow && flow.q) {
      var q = flow.q, v;
      if (q.tipo === 'numero') v = Q.validar(q, text);
      else {
        var nt = sinAcentos(text);
        var hit = q.opciones.filter(function (o) { return sinAcentos(o.etiqueta) === nt || o.id === nt; })[0];
        v = hit ? { ok: true, valor: hit.id } : { ok: false, error: 'Elige una de las opciones.' };
      }
      if (v.ok) { userSays(text); input.value = ''; clearChips(); answer(q, v.valor); return true; }
      if (!it) {
        userSays(text); input.value = '';
        clearChips();
        say(v.error, function () { askChips(q); });
        return true;
      }
      flow = null; resetInput();   /* cambió de tema: sale del flujo */
    }
    if (!it) return false;
    userSays(text); input.value = ''; clearChips();
    dispatch(it);
    return true;
  }

  /* ---------- Captura de contacto + wa.me ---------- */
  function openLeadForm() {
    if (log.querySelector('.chat-lead')) { log.querySelector('.chat-lead input').focus(); return; }
    var f = el('form', 'chat-lead');
    f.setAttribute('aria-label', 'Tus datos para que te contactemos');
    function field(label, name, type, ph, req) {
      var l = el('label', 'chat-lead__f');
      l.appendChild(el('span', null, label));
      var i = el('input'); i.name = name; i.type = type; i.placeholder = ph; i.maxLength = 120;
      if (req) i.required = true;
      l.appendChild(i); f.appendChild(l); return i;
    }
    f.appendChild(el('p', 'chat-lead__t', 'Déjame estos datos y te armo el mensaje para enviarlo por WhatsApp:'));
    var first = field('Tu nombre', 'nombre', 'text', 'Ana López', true);
    field('WhatsApp o correo', 'contacto', 'text', '81 1234 5678', true);
    field('¿Qué necesitas?', 'necesidad', 'text', 'Cocina integral, baño…', false);
    field('Zona de la obra', 'zona', 'text', 'San Pedro, Apodaca…', false);
    field('Día y hora que te acomodan', 'cuando', 'text', 'Jueves por la tarde', false);
    var go = el('button', 'chat-btn chat-btn--primary', 'Preparar mi mensaje'); go.type = 'submit';
    f.appendChild(go);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = {}; Array.prototype.forEach.call(f.elements, function (x) { if (x.name) d[x.name] = x.value.trim(); });
      if (!d.nombre || !d.contacto) return;
      var lastAsk = '';
      for (var i = history.length - 1; i >= 0; i--) if (history[i].role === 'user') { lastAsk = history[i].content; break; }
      var lines = ['Hola, soy ' + d.nombre + '. Les escribo desde la página de Reforma Innovare.',
        'Contacto: ' + d.contacto,
        'Necesito: ' + (d.necesidad || lastAsk || 'quiero que me orienten con mi proyecto'),
        'Zona: ' + (d.zona || 'por confirmar'),
        'Disponibilidad para llamada o visita: ' + (d.cuando || 'por acordar')];
      f.remove();
      addMsg('musee', 'Listo, ' + d.nombre + '. Aquí tienes tu mensaje ya escrito; solo tócalo para abrirlo en WhatsApp y enviarlo. Te responden el mismo día hábil.');
      ctaButtons({ waLabel: 'Enviar mi resumen por WhatsApp', waHref: waLink(lines.join('\n')) });
    });
    log.appendChild(f); scroll();
    first.focus();
  }
  leadBtn.addEventListener('click', function () { offered = true; openLeadForm(); });

  /* ---------- Abrir / cerrar ---------- */
  var greeted = false;
  function openPanel() {
    panel.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    document.body.classList.add('chat-open');
    lastTrigger = document.activeElement === fab ? fab : fab;
    if (!greeted) {
      greeted = true;
      if (Q) {
        say('Hola, soy Musee. Cotizo con la lista de precios de Reforma Innovare, agendo tu visita y te paso a WhatsApp.', function () {
          log.appendChild(el('p', 'chat-note', 'Demo: precios de ejemplo. Cada negocio carga los suyos.'));
          addChips(mainChips());
        });
      } else {
        addMsg('musee', 'Hola, soy Musee, la asistente de Reforma Innovare. ¿En qué espacio estás pensando?');
        addChips(FIRST, MORE);
      }
    }
    setTimeout(function () { input.focus(); }, 30);
  }
  function closePanel(restoreFocus) {
    panel.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('chat-open');
    if (restoreFocus !== false) fab.focus();
  }
  fab.addEventListener('click', openPanel);
  if (tip) tip.addEventListener('click', openPanel);
  close.addEventListener('click', function () { closePanel(true); });
  form.addEventListener('submit', function (e) { e.preventDefault(); submit(input.value); });
  document.addEventListener('keydown', function (e) {
    if (panel.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closePanel(true); return; }
    if (e.key === 'Tab') {
      var f = panel.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled])');
      if (!f.length) return;
      var a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  });

  /* Reserva espacio sobre la barra fija .mbar (respaldo para navegadores sin :has) */
  var mbar = document.getElementById('mbar');
  if (mbar && 'MutationObserver' in window) {
    var sync = function () { document.body.classList.toggle('chat-mbar-on', mbar.classList.contains('is-on')); };
    new MutationObserver(sync).observe(mbar, { attributes: true, attributeFilter: ['class'] });
    sync();
  }
})();
