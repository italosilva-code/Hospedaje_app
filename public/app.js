'use strict';
(function () {
  const app = document.getElementById('app');
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const pad = (n) => String(n).padStart(2, '0');

  // ---------- utilidades ----------
  // Construye elementos sin innerHTML: todo texto entra como texto, nunca como HTML.
  function h(tag, props, ...hijos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const hijo of hijos.flat()) {
      if (hijo == null || hijo === false) continue;
      el.append(hijo.nodeType ? hijo : document.createTextNode(String(hijo)));
    }
    return el;
  }

  const soles = (centimos) =>
    'S/ ' + (centimos / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fechaCorta = (iso) => iso.split('-').reverse().join('/');
  function fechaLarga(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-PE', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    });
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  // "Martes 22", o "Martes 22 de diciembre" si conMes.
  function diaTexto(iso, conMes) {
    const [y, m, d] = iso.split('-').map(Number);
    const semana = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-PE', { weekday: 'long', timeZone: 'UTC' });
    return semana.charAt(0).toUpperCase() + semana.slice(1) + ' ' + d + (conMes ? ' de ' + MESES[m - 1].toLowerCase() : '');
  }
  const mesTexto = (mes) => `${MESES[Number(mes.slice(5)) - 1]} ${mes.slice(0, 4)}`; // "2026-12" → "Diciembre 2026"
  function sumarMeses(mes, n) {
    const [y, m] = mes.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  }
  const ir = (hash) => { location.hash = hash; };

  let autenticado = null;

  async function api(ruta, opc) {
    const o = opc || {};
    const r = await fetch(ruta, {
      method: o.method || 'GET',
      headers: o.body ? { 'Content-Type': 'application/json' } : undefined,
      body: o.body ? JSON.stringify(o.body) : undefined,
      credentials: 'same-origin',
    });
    let datos = null;
    try { datos = await r.json(); } catch { /* sin cuerpo */ }
    if (r.status === 401 && ruta !== '/api/login') autenticado = false;
    if (!r.ok) {
      const e = new Error((datos && datos.error) || 'No se pudo completar la acción');
      e.estado = r.status;
      e.datos = datos || {};
      throw e;
    }
    return datos;
  }

  // ---------- pantallas ----------
  function vistaLogin() {
    const mensaje = h('div', { class: 'mensaje error', role: 'alert' });
    const clave = h('input', { type: 'password', id: 'clave', autocomplete: 'current-password', required: true });
    const boton = h('button', { class: 'boton', type: 'submit' }, 'Entrar');
    const form = h('form', {
      onsubmit: async (ev) => {
        ev.preventDefault();
        boton.disabled = true;
        mensaje.textContent = '';
        try {
          await api('/api/login', { method: 'POST', body: { clave: clave.value } });
          autenticado = true;
          location.hash = '#/';
          render();
        } catch (e) {
          mensaje.textContent = e.message;
          boton.disabled = false;
        }
      },
    }, h('label', { class: 'campo', for: 'clave' }, 'Clave de acceso', clave), mensaje, boton);
    return h('section', { class: 'pantalla acceso' }, h('h1', {}, 'Hospedaje'), form);
  }

  async function vistaInicio() {
    const e = await api('/api/estado');
    return h('section', { class: 'pantalla' },
      h('div', {}, h('div', { class: 'fecha' }, fechaLarga(e.hoy)), h('h1', {}, 'Habitaciones hoy')),
      h('div', { class: 'resumen' }, h('span', {}, 'Habitaciones ocupadas'), h('b', {}, `${e.ocupadas}/${e.total}`)),
      h('div', { class: 'rejilla' }, e.habitaciones.map((c) =>
        h('button', {
          type: 'button',
          class: 'cuarto ' + (c.ocupada ? 'ocupado' : 'libre'),
          'aria-label': `Habitación ${c.numero}, ${c.ocupada ? 'ocupada' : 'libre'} hoy`,
          onclick: () => ir('#/hab/' + encodeURIComponent(c.numero)),
        }, c.numero))),
      h('div', { class: 'accesos empuja' },
        h('button', { type: 'button', class: 'boton-secundario', onclick: () => ir('#/ingresos') }, 'Ver ingresos'),
        h('button', { type: 'button', class: 'boton-secundario', onclick: () => ir('#/estadisticas') }, 'Estadísticas')),
      h('button', {
        type: 'button', class: 'salir',
        onclick: async () => {
          try { await api('/api/logout', { method: 'POST' }); } catch { /* da igual */ }
          autenticado = false;
          render();
        },
      }, 'Cerrar sesión'));
  }

  function iconoCalculadora() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    const trazo = document.createElementNS(ns, 'path');
    trazo.setAttribute('d', 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01');
    svg.append(trazo);
    return svg;
  }

  // Hoja que sube desde abajo. Devuelve el elemento y la función que la abre.
  function crearCalculadora(alUsar) {
    const C = globalThis.Calculadora;
    let expr = '';
    let terminado = false;
    let dias = 0;
    const expresion = h('div', { class: 'calc-expresion' });
    const resultado = h('output', { class: 'calc-resultado' });
    const chip = h('button', { type: 'button', class: 'calc-chip', onclick: () => { expr = C.porDias(expr, dias); terminado = false; pintar(); } });
    const usar = h('button', { type: 'button', class: 'boton', onclick: () => { alUsar(C.centimos(expr)); hoja.close(); } });
    const NOMBRES = { C: 'Borrar todo', '⌫': 'Borrar', '÷': 'Dividir', '×': 'Multiplicar', '−': 'Restar', '+': 'Sumar', '=': 'Igual', '.': 'Punto decimal' };
    const teclas = [...'C⌫÷×789−456+123=0.'].map((t) => h('button', {
      type: 'button',
      class: 'tecla' + (/[\d.]/.test(t) ? '' : ' signo') + (t === '=' ? ' igual' : t === '0' ? ' cero' : ''),
      'aria-label': NOMBRES[t],
      onclick: () => {
        expr = C.teclear(expr, t, terminado);
        terminado = t === '=' && /^[\d.]+$/.test(expr);
        pintar();
      },
    }, t));
    const hoja = h('dialog', { class: 'hoja', 'aria-label': 'Calculadora', onclick: (ev) => { if (ev.target === hoja) hoja.close(); } },
      h('div', { class: 'hoja-cuerpo' },
        h('button', { type: 'button', class: 'calc-cerrar', onclick: () => hoja.close() }, 'Cerrar'),
        h('div', { class: 'calc-pantalla' }, expresion, resultado),
        chip,
        h('div', { class: 'teclas' }, teclas),
        usar));
    function pintar() {
      const valor = soles(C.parcial(expr));
      expresion.textContent = expr;
      resultado.textContent = valor;
      chip.hidden = dias === 0;
      chip.disabled = expr === '';
      chip.textContent = `× ${dias} ${dias === 1 ? 'día seleccionado' : 'días seleccionados'}`;
      usar.textContent = 'Usar ' + valor;
      usar.disabled = !C.usable(expr);
    }
    return {
      hoja,
      abrir(centimos, cantidadDias) {
        expr = centimos > 0 ? C.aTexto(centimos) : '';
        terminado = expr !== '';
        dias = cantidadDias;
        pintar();
        hoja.showModal();
      },
    };
  }

  async function vistaCalendario(numero) {
    const est = await api('/api/estado');
    if (!est.habitaciones.some((c) => c.numero === numero)) { ir('#/'); return h('div'); }
    const hoy = est.hoy;
    const [y0, m0] = hoy.split('-').map(Number);
    let salto = 0;
    let ocupados = new Set();
    const marcados = new Set();
    let monto = 0; // en céntimos
    let enviando = false;

    const tarjeta = h('div', { class: 'tarjeta' });
    const cantidad = h('b', {}, '0');
    const mensaje = h('div', { class: 'mensaje', role: 'status' });
    const calculadora = crearCalculadora((centimos) => { monto = centimos; mensaje.textContent = ''; actualizar(); });
    const abrirCalculadora = () => calculadora.abrir(monto, marcados.size);
    const botonMonto = h('button', { type: 'button', class: 'monto', 'aria-labelledby': 'monto-titulo monto', id: 'monto', onclick: abrirCalculadora });
    const boton = h('button', { class: 'boton', type: 'button', disabled: true, onclick: registrar }, 'Registrar');
    const nombre = h('input', { type: 'text', id: 'nombre', autocomplete: 'off', autocapitalize: 'words', maxlength: 100 });
    const errorDni = h('div', { class: 'error-campo', id: 'error-dni', role: 'status' });
    const dni = h('input', {
      type: 'text', id: 'dni', inputmode: 'numeric', autocomplete: 'off', 'aria-describedby': 'error-dni',
      oninput: () => {
        const limpio = dni.value.replace(/[^0-9]/g, '').slice(0, 8);
        if (limpio !== dni.value) dni.value = limpio;
        actualizar();
      },
    });
    const dniCorrecto = () => dni.value.length === 0 || dni.value.length === 8;

    function actualizar() {
      cantidad.textContent = String(marcados.size);
      botonMonto.textContent = soles(monto).slice(3);
      botonMonto.classList.toggle('vacio', monto === 0);
      errorDni.textContent = dniCorrecto() ? '' : 'El DNI tiene 8 números.';
      dni.setAttribute('aria-invalid', String(!dniCorrecto()));
      boton.disabled = enviando || !(marcados.size > 0 && monto > 0 && dniCorrecto());
    }
    const clave = () => new Date(Date.UTC(y0, m0 - 1 + salto, 1)).toISOString().slice(0, 7);

    function pintar() {
      const base = new Date(Date.UTC(y0, m0 - 1 + salto, 1));
      const a = base.getUTCFullYear();
      const m = base.getUTCMonth();
      const total = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
      const vacias = (base.getUTCDay() + 6) % 7;
      const celdas = [];
      for (let i = 0; i < vacias; i++) celdas.push(h('span', { class: 'dia vacio', 'aria-hidden': 'true' }));
      for (let n = 1; n <= total; n++) {
        const f = `${a}-${pad(m + 1)}-${pad(n)}`;
        const oc = ocupados.has(f);
        const sel = marcados.has(f);
        celdas.push(h('button', {
          type: 'button',
          class: 'dia' + (oc ? ' ocupado' : sel ? ' marcado' : '') + (f === hoy ? ' hoy' : ''),
          disabled: oc,
          'aria-pressed': oc ? null : String(sel),
          'aria-label': `${n} de ${MESES[m]}${oc ? ', ocupado' : ''}`,
          onclick: () => {
            if (marcados.has(f)) marcados.delete(f); else marcados.add(f);
            mensaje.textContent = '';
            mensaje.className = 'mensaje';
            pintar();
          },
        }, String(n)));
      }
      tarjeta.replaceChildren(
        h('div', { class: 'mes-fila' },
          h('button', { type: 'button', class: 'flecha', 'aria-label': 'Mes anterior', onclick: () => { salto -= 1; cargar(); } }, '‹'),
          h('b', {}, `${MESES[m]} ${a}`),
          h('button', { type: 'button', class: 'flecha', 'aria-label': 'Mes siguiente', onclick: () => { salto += 1; cargar(); } }, '›')),
        h('div', { class: 'semana', 'aria-hidden': 'true' }, ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'].map((d) => h('span', {}, d))),
        h('div', { class: 'dias' }, celdas));
      actualizar();
    }

    async function cargar() {
      try {
        const r = await api(`/api/dias?habitacion=${encodeURIComponent(numero)}&mes=${clave()}`);
        ocupados = new Set(r.dias);
        for (const f of ocupados) marcados.delete(f);
      } catch (e) {
        if (e.estado === 401) return render();
        mensaje.className = 'mensaje error';
        mensaje.textContent = e.message;
      }
      pintar();
    }

    async function registrar() {
      enviando = true;
      actualizar();
      const dias = [...marcados].sort();
      const centimos = monto;
      try {
        await api('/api/pagos', {
          method: 'POST',
          body: { habitacion: numero, dias, monto: centimos / 100, inquilino_nombre: nombre.value, inquilino_dni: dni.value },
        });
        marcados.clear();
        monto = 0;
        nombre.value = '';
        dni.value = '';
        mensaje.className = 'mensaje';
        mensaje.textContent = `Registrado: ${dias.length} ${dias.length === 1 ? 'día' : 'días'} por ${soles(centimos)}`;
      } catch (e) {
        if (e.estado === 401) return render();
        mensaje.className = 'mensaje error';
        mensaje.textContent = e.estado === 409
          ? 'Alguno de esos días ya estaba ocupado. Revisa el calendario y vuelve a intentar.'
          : e.message;
      }
      enviando = false;
      await cargar();
    }

    await cargar();
    return h('section', { class: 'pantalla' },
      h('button', { type: 'button', class: 'atras', onclick: () => ir('#/') }, '← Volver'),
      h('h1', {}, `Habitación ${numero}`),
      tarjeta,
      h('div', { class: 'contador' }, h('span', {}, 'Días seleccionados'), cantidad),
      h('div', { class: 'campo' },
        h('span', { id: 'monto-titulo' }, 'Monto total por esos días (S/)'),
        h('div', { class: 'monto-fila' },
          botonMonto,
          h('button', { type: 'button', class: 'calcular', onclick: abrirCalculadora }, iconoCalculadora(), 'Calcular'))),
      h('div', { class: 'tarjeta inquilino' },
        h('div', { class: 'subtitulo' }, 'Datos del inquilino ', h('small', {}, '(opcional)')),
        h('label', { class: 'campo', for: 'nombre' }, 'Nombre completo', nombre),
        h('label', { class: 'campo', for: 'dni' }, 'DNI', dni),
        errorDni),
      mensaje,
      boton,
      calculadora.hoja);
  }

  // Encabezado "‹ Diciembre 2026 ›"; mover recibe -1 o +1.
  function selectorPeriodo(texto, unidad, mover) {
    return h('div', { class: 'periodo' },
      h('button', { type: 'button', class: 'flecha', 'aria-label': unidad + ' anterior', onclick: () => mover(-1) }, '‹'),
      h('b', {}, texto),
      h('button', { type: 'button', class: 'flecha', 'aria-label': unidad + ' siguiente', onclick: () => mover(1) }, '›'));
  }

  // Lo de la izquierda en una fila de pago: día en verde y nombre del inquilino.
  const diaYNombre = (p, conMes) => h('span', { class: 'dia-nombre' },
    h('span', { class: 'dia-texto' }, diaTexto(p.fecha_registro, conMes)),
    h('span', { class: 'nombre' + (p.inquilino_nombre ? '' : ' sin-datos') }, p.inquilino_nombre || 'Sin datos del inquilino'));

  let periodo = null; // "AAAA-MM" elegido en ingresos; se conserva al refrescar

  async function vistaIngresos() {
    if (!periodo) periodo = (await api('/api/estado')).hoy.slice(0, 7);
    const datos = await api('/api/pagos?mes=' + periodo);

    return h('section', { class: 'pantalla' },
      h('button', { type: 'button', class: 'atras', onclick: () => ir('#/') }, '← Volver'),
      h('h1', {}, 'Ingresos del mes'),
      h('div', { class: 'encabezado-mes' },
        selectorPeriodo(mesTexto(periodo), 'Mes', (n) => { periodo = sumarMeses(periodo, n); render(); }),
        h('span', { class: 'total-chico' }, soles(datos.total_centimos))),
      datos.pagos.length === 0
        ? h('div', { class: 'vacio-lista' }, 'No hay pagos registrados en este mes.')
        : h('div', { class: 'lista' }, datos.pagos.map((p) =>
          h('button', { type: 'button', class: 'fila', onclick: () => ir('#/pago/' + p.id) },
            h('span', { class: 'izq' }, h('b', {}, `Habitación ${p.habitacion}`), diaYNombre(p)),
            h('span', { class: 'der' }, h('b', {}, soles(p.monto_centimos)), h('span', { 'aria-hidden': 'true' }, '›'))))));
  }

  // Periodo elegido en Estadísticas; se conserva al entrar a una habitación y al refrescar.
  // Se guarda siempre un mes: en modo Año solo se usa su año.
  const est = { modo: 'mes', mes: null };
  const periodoEst = () => (est.modo === 'mes' ? est.mes : est.mes.slice(0, 4));
  const textoEst = () => (est.modo === 'mes' ? mesTexto(est.mes) : periodoEst());
  async function prepararEst() {
    if (!est.mes) est.mes = (await api('/api/estado')).hoy.slice(0, 7);
  }

  async function vistaEstadisticas() {
    await prepararEst();
    const datos = await api(`/api/estadisticas?modo=${est.modo}&periodo=${periodoEst()}`);
    const mayor = datos.habitaciones[0].total_centimos; // vienen de mayor a menor
    const opcion = (modo, texto) => h('button', {
      type: 'button', 'aria-pressed': String(est.modo === modo), onclick: () => { est.modo = modo; render(); },
    }, texto);

    return h('section', { class: 'pantalla' },
      h('button', { type: 'button', class: 'atras', onclick: () => ir('#/') }, '← Volver'),
      h('h1', {}, 'Estadísticas'),
      h('div', { class: 'segmentos', role: 'group', 'aria-label': 'Periodo' }, opcion('mes', 'Mes'), opcion('anio', 'Año')),
      h('div', { class: 'tarjeta resumen-periodo' },
        selectorPeriodo(textoEst(), est.modo === 'mes' ? 'Mes' : 'Año', (n) => {
          est.mes = sumarMeses(est.mes, est.modo === 'mes' ? n : n * 12);
          render();
        }),
        h('span', {}, est.modo === 'mes' ? 'Total del mes' : 'Total del año'),
        h('b', { class: 'total-grande' }, soles(datos.total_centimos))),
      h('div', { class: 'lista' }, datos.habitaciones.map((c) => {
        const barra = h('span', { class: 'barra' });
        // Con el.style sí se puede: la CSP solo bloquea el atributo style escrito en el HTML.
        barra.style.width = mayor > 0 ? (c.total_centimos / mayor) * 100 + '%' : '0';
        return h('button', { type: 'button', class: 'fila fila-barra', onclick: () => ir('#/estadisticas/' + encodeURIComponent(c.numero)) },
          h('b', {}, `Hab. ${c.numero}`),
          h('span', { 'aria-hidden': 'true' }, c.total_centimos > 0 && barra),
          h('span', { class: 'cifra' + (c.total_centimos > 0 ? '' : ' cero') }, soles(c.total_centimos)),
          h('span', { class: 'sigue', 'aria-hidden': 'true' }, '›'));
      })));
  }

  async function vistaEstHabitacion(numero) {
    await prepararEst();
    let datos;
    try {
      datos = await api(`/api/pagos?${est.modo}=${periodoEst()}&cuarto=${encodeURIComponent(numero)}`);
    } catch (e) {
      if (e.estado === 404) { ir('#/estadisticas'); return h('div'); }
      throw e;
    }
    return h('section', { class: 'pantalla' },
      h('button', { type: 'button', class: 'atras', onclick: () => ir('#/estadisticas') }, '← Volver a estadísticas'),
      h('h1', {}, `Habitación ${numero}`),
      h('div', { class: 'tarjeta resumen-periodo' },
        h('span', {}, textoEst()),
        h('b', { class: 'total-grande' }, soles(datos.total_centimos))),
      datos.pagos.length === 0
        ? h('div', { class: 'vacio-lista' }, 'Esta habitación no tiene pagos en este periodo.')
        : h('div', { class: 'lista' }, datos.pagos.map((p) =>
          h('div', { class: 'fila apilada' }, diaYNombre(p, est.modo === 'anio'), h('span', { class: 'der' }, h('b', {}, soles(p.monto_centimos)))))));
  }

  async function vistaPago(id) {
    let p;
    try {
      p = await api('/api/pagos/' + id);
    } catch (e) {
      if (e.estado === 404) { ir('#/ingresos'); return h('div'); }
      throw e;
    }
    const mensaje = h('div', { class: 'mensaje error', role: 'alert' });
    const zona = h('div', { class: 'empuja' });

    function botonEliminar() {
      zona.replaceChildren(h('button', { type: 'button', class: 'boton peligro', style: null, onclick: confirmar, 'data-accion': 'eliminar' }, 'Eliminar pago'));
    }
    function confirmar() {
      const si = h('button', { type: 'button', class: 'si', onclick: eliminar }, 'Sí, eliminar');
      zona.replaceChildren(h('div', { class: 'confirmar', role: 'alert' },
        h('b', {}, '¿Eliminar este pago?'),
        h('p', {}, `Habitación ${p.habitacion} · ${soles(p.monto_centimos)}. Se liberarán los días que cubre este pago.`),
        h('div', { class: 'dos' }, h('button', { type: 'button', class: 'cancelar', onclick: botonEliminar }, 'Cancelar'), si)));
    }
    async function eliminar() {
      try {
        await api('/api/pagos/' + p.id, { method: 'DELETE' });
        ir('#/ingresos');
      } catch (e) {
        if (e.estado === 404) return ir('#/ingresos');
        if (e.estado === 401) return render();
        mensaje.textContent = e.message;
        botonEliminar();
      }
    }
    botonEliminar();

    return h('section', { class: 'pantalla' },
      h('button', { type: 'button', class: 'atras', onclick: () => ir('#/ingresos') }, '← Volver a ingresos'),
      h('h1', {}, 'Detalle del pago'),
      h('div', { class: 'datos' },
        h('div', {}, h('span', {}, 'Habitación'), h('b', {}, p.habitacion)),
        h('div', {}, h('span', {}, 'Fecha de registro'), h('b', {}, fechaCorta(p.fecha_registro))),
        h('div', {}, h('span', {}, 'Monto'), h('b', {}, soles(p.monto_centimos))),
        h('hr'),
        h('div', {}, h('span', {}, 'Inquilino'), h('b', {}, p.inquilino_nombre || 'No registrado')),
        h('div', {}, h('span', {}, 'DNI'), h('b', {}, p.inquilino_dni || 'No registrado'))),
      h('div', { class: 'subtitulo' }, `Días que cubre (${p.dias.length})`),
      h('div', { class: 'chips' }, p.dias.map((d) => h('span', {}, fechaCorta(d)))),
      mensaje,
      zona);
  }

  function vistaError(texto) {
    return h('section', { class: 'pantalla' },
      h('p', { class: 'centrado' }, texto),
      h('button', { type: 'button', class: 'boton', onclick: render }, 'Reintentar'));
  }

  // ---------- navegación ----------
  let version = 0;
  async function render(opciones) {
    const mia = ++version;
    let el;
    try {
      if (autenticado === null) {
        try { await api('/api/sesion'); autenticado = true; } catch (e) { if (e.estado !== 401) throw e; }
      }
      if (!autenticado) {
        el = vistaLogin();
      } else {
        const partes = location.hash.replace(/^#\/?/, '').split('/');
        if (partes[0] === 'hab' && partes[1]) el = await vistaCalendario(decodeURIComponent(partes[1]));
        else if (partes[0] === 'ingresos') el = await vistaIngresos();
        else if (partes[0] === 'estadisticas' && partes[1]) el = await vistaEstHabitacion(decodeURIComponent(partes[1]));
        else if (partes[0] === 'estadisticas') el = await vistaEstadisticas();
        else if (partes[0] === 'pago' && /^\d+$/.test(partes[1] || '')) el = await vistaPago(Number(partes[1]));
        else el = await vistaInicio();
      }
    } catch (e) {
      el = e.estado === 401 ? vistaLogin() : vistaError(e.estado ? e.message : 'No hay conexión con el servidor.');
    }
    if (mia !== version) return;
    app.replaceChildren(el);
    if (!(opciones && opciones.refresco)) window.scrollTo(0, 0); // al refrescar solo, no mover la lista
    const foco = app.querySelector('input');
    if (foco && !autenticado) foco.focus();
  }

  // Si el servidor estaba dormido, avisa en vez de dejar la pantalla en blanco.
  setTimeout(() => {
    const c = document.getElementById('cargando');
    if (c) c.textContent = 'Despertando el servidor… puede tardar hasta un minuto la primera vez.';
  }, 4000);

  window.addEventListener('hashchange', render);

  // Así lo que anote una persona aparece en el celular de la otra sin recargar.
  function refrescarSiCorresponde() {
    if (document.hidden || !autenticado) return;
    const sitio = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (sitio === '' || sitio === 'ingresos' || sitio === 'estadisticas') render({ refresco: true });
  }
  setInterval(refrescarSiCorresponde, 30000);
  document.addEventListener('visibilitychange', refrescarSiCorresponde);

  render();
})();
