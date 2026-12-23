/* Portafolio de edición · comportamiento de la página.
   Script clásico con defer: sin módulos ni fetch, para que funcione abierto como archivo.
   Todo es mejora: sin este archivo la página se lee completa.
   Las funciones puras quedan en globalThis.Edicion para probarlas con node:vm. */
(() => {
  'use strict';

  /* ---------- Funciones puras ---------- */

  // Posición del puntero dentro de la escena, en %, acotada a 0-100.
  const porcentajeDesdePuntero = (x, izquierda, ancho) =>
    Math.min(100, Math.max(0, ((x - izquierda) / ancho) * 100));

  // Segundos -> HH:MM:SS:FF (30 fotogramas por segundo).
  const p2 = (n) => String(n).padStart(2, '0');
  const codigoDeTiempo = (t) =>
    [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t) % 60, Math.floor((t % 1) * 30)].map(p2).join(':');

  // El visor y la vista previa solo abren medios de la carpeta media/ de esta página.
  const esRutaDeMedio = (ruta, extension) =>
    typeof ruta === 'string' && new RegExp(`^media/[a-z0-9-]+\\.${extension}$`).test(ruta);

  // Índice del valor más cercano a la meta: qué tarjeta está centrada y dónde encajar al soltar.
  const indiceMasCercano = (valores, meta) =>
    valores.reduce((mejor, v, i) => (Math.abs(v - meta) < Math.abs(valores[mejor] - meta) ? i : mejor), 0);

  // «3 de 9» o «1 a 4 de 9», según las tarjetas que se ven (índices desde 0, en orden).
  const textoDePosicion = (vistas, total) => {
    if (!vistas.length) return '';
    const a = vistas[0] + 1, b = vistas[vistas.length - 1] + 1;
    return `${a === b ? a : `${a} a ${b}`} de ${total}`;
  };

  globalThis.Edicion = { porcentajeDesdePuntero, codigoDeTiempo, esRutaDeMedio, indiceMasCercano, textoDePosicion };

  /* ---------- Página ---------- */

  // play() devuelve una promesa que se rechaza si el navegador no deja reproducir.
  const reproducir = (v, alFallar) => {
    const p = v.play();
    if (p && typeof p.catch === 'function') p.catch(() => { if (alFallar) alFallar(); });
  };

  const hayObservador = () => typeof IntersectionObserver === 'function';
  const consulta = (q) => (typeof matchMedia === 'function' ? matchMedia(q) : null);
  const cumple = (q) => { const m = consulta(q); return !!(m && m.matches); };

  // Ahorro de datos o red muy lenta: no se baja ningún vídeo que la persona no pida.
  const pocosDatos = () => {
    const c = typeof navigator !== 'undefined' && navigator.connection;
    return !!(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) || cumple('(prefers-reduced-data: reduce)');
  };

  /* Vídeo que corre solo: solo mientras se ve, con la pestaña activa y si nadie lo ha pausado.
     Con «parado» no arranca hasta que la persona lo pida. */
  function correrMientrasSeVe(v, { parado = false, alFallar } = {}) {
    let visible = !hayObservador();
    let porUsuario = parado;
    let porVisor = false;
    const decidir = () => {
      if (visible && !porUsuario && !porVisor && !document.hidden) { if (v.paused) reproducir(v, alFallar); }
      else if (!v.paused) v.pause();
    };
    document.addEventListener('visibilitychange', decidir);
    if (hayObservador()) {
      new IntersectionObserver((entradas) => {
        visible = entradas[entradas.length - 1].isIntersecting;
        decidir();
      }).observe(v);
    } else {
      decidir();
    }
    return {
      alternar() {
        if (v.paused) { porUsuario = false; reproducir(v, alFallar); } else { porUsuario = true; v.pause(); }
      },
      pausar() { porVisor = true; decidir(); },
      reanudar() { porVisor = false; decidir(); },
    };
  }

  /* Avance de la primera pantalla */
  function iniciarAvance(quieto) {
    const av = document.getElementById('avance'), avTc = document.getElementById('avance-tc');
    const avCab = document.getElementById('avance-cab'), avBtn = document.getElementById('avance-btn');
    if (!av || !avTc || !avCab || !avBtn) return null;
    let raf = 0;
    const marca = () => {
      avTc.textContent = codigoDeTiempo(av.currentTime);
      avCab.style.transform = `translateX(${(av.currentTime / (av.duration || 1)) * 100}%)`;
      if (!av.paused) raf = requestAnimationFrame(marca);
    };
    const etiqueta = () => { avBtn.textContent = av.paused ? 'Reproducir avance' : 'Pausar avance'; };
    av.addEventListener('play', () => { cancelAnimationFrame(raf); marca(); etiqueta(); });
    av.addEventListener('pause', () => { cancelAnimationFrame(raf); etiqueta(); });
    av.addEventListener('error', () => { avBtn.hidden = true; });
    avTc.textContent = codigoDeTiempo(0);
    etiqueta();
    avBtn.hidden = false;
    const control = correrMientrasSeVe(av, { parado: quieto, alFallar: etiqueta });
    avBtn.addEventListener('click', control.alternar);
    return control;
  }

  /* Bucle 3D del hero: decorativo. Con movimiento reducido o ahorro de datos se queda en su póster. */
  function iniciarBucle3d(quieto) {
    const v = document.getElementById('bucle3d'), btn = document.getElementById('bucle3d-btn');
    if (!v || !btn) return null;
    if (quieto) { btn.hidden = true; return null; }
    const etiqueta = () => {
      btn.setAttribute('aria-label', v.paused ? 'Reproducir animación decorativa' : 'Pausar animación decorativa');
    };
    v.addEventListener('play', etiqueta);
    v.addEventListener('pause', etiqueta);
    // Si el vídeo falla, se queda el póster y el botón sobra.
    v.addEventListener('error', () => { btn.hidden = true; });
    btn.hidden = false;
    const control = correrMientrasSeVe(v, { alFallar: etiqueta });
    btn.addEventListener('click', control.alternar);
    return control;
  }

  /* Vista previa muda en la tarjeta: con el ratón encima o con el foco del teclado.
     El vídeo se pide solo entonces, hay uno a la vez y al salir se suelta la descarga. */
  function iniciarPrevia() {
    let actual = null, video = null, espera = 0, vigia = null;
    const parar = () => {
      clearTimeout(espera);
      if (vigia) vigia.disconnect();
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.remove();
        video = null;
      }
      if (actual) actual.classList.remove('con-previa');
      actual = null;
    };
    const poner = () => {
      const foto = actual && actual.querySelector('.tarjeta__foto'), b = actual && actual.querySelector('[data-abrir]');
      const ruta = b && b.getAttribute('data-video');
      if (!foto || !esRutaDeMedio(ruta, 'mp4') || document.hidden) return;
      const v = document.createElement('video');
      v.className = 'tarjeta__previa';
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.tabIndex = -1;
      v.setAttribute('aria-hidden', 'true');
      v.addEventListener('playing', () => { if (v === video) actual.classList.add('con-previa'); });
      v.src = ruta;
      video = v;
      foto.insertBefore(v, foto.querySelector('.tarjeta__play'));
      reproducir(v);
    };
    const pedir = (t) => {
      if (t === actual || pocosDatos() || cumple('(prefers-reduced-motion: reduce)')) return;
      parar();
      actual = t;
      if (hayObservador()) {
        vigia = new IntersectionObserver((e) => { if (!e[e.length - 1].isIntersecting) parar(); });
        vigia.observe(t);
      }
      // Una pausa corta: pasar de largo con el ratón no descarga nada.
      espera = setTimeout(poner, 220);
    };
    document.querySelectorAll('[data-carrusel] .tarjeta').forEach((t) => {
      t.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') pedir(t); });
      t.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && actual === t) parar(); });
      t.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) pedir(t); });
      t.addEventListener('focusout', () => { if (actual === t) parar(); });
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') parar(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) parar(); });
    return { parar };
  }

  /* Carruseles: scroll-snap nativo, más botones, teclado, arrastre con ratón y posición visible */
  function iniciarCarruseles(reducir, previa) {
    const estrecho = consulta('(max-width: 639px)');
    document.querySelectorAll('[data-carrusel]').forEach((c) => {
      const vp = c.querySelector('[data-vp]');
      const prev = c.querySelector('[data-prev]'), next = c.querySelector('[data-next]');
      const ctl = c.querySelector('.pista__ctl');
      if (!vp || !vp.firstElementChild || !prev || !next || !ctl) return;
      const lista = vp.firstElementChild;
      const tarjetas = Array.from(lista.querySelectorAll('.tarjeta'));
      if (!tarjetas.length) return;

      // Posición: una mini línea de tiempo con un tramo por vídeo y el contador.
      let num = null, tramos = [];
      if (tarjetas.length > 1) {
        const prog = document.createElement('div');
        prog.className = 'pista__prog';
        prog.setAttribute('aria-hidden', 'true');
        tramos = tarjetas.map(() => prog.appendChild(document.createElement('span')));
        num = document.createElement('p');
        num.className = 'pista__num';
        ctl.prepend(prog, num);
      }

      const paso = () => tarjetas[0].offsetWidth + (parseFloat(getComputedStyle(lista).columnGap) || 0);
      const ir = (x) => vp.scrollTo({ left: x, behavior: reducir ? 'auto' : 'smooth' });
      const sobra = () => vp.scrollWidth - vp.clientWidth;

      const act = () => {
        const max = sobra();
        ctl.hidden = max <= 1;
        vp.tabIndex = max <= 1 ? -1 : 0;
        vp.classList.toggle('es-arrastrable', max > 1);
        prev.setAttribute('aria-disabled', String(vp.scrollLeft <= 1));
        next.setAttribute('aria-disabled', String(vp.scrollLeft >= max - 1));
        const marco = vp.getBoundingClientRect();
        const cajas = tarjetas.map((t) => t.getBoundingClientRect());
        const vistas = [];
        cajas.forEach((b, i) => {
          if (Math.min(b.right, marco.left + vp.clientWidth) - Math.max(b.left, marco.left) >= b.width * 0.6) vistas.push(i);
        });
        tramos.forEach((s, i) => s.classList.toggle('es-vista', vistas.includes(i)));
        if (num) num.textContent = textoDePosicion(vistas, tarjetas.length);
        // En el celular se realza la tarjeta que queda al centro.
        const centro = max > 1 && estrecho && estrecho.matches
          ? indiceMasCercano(cajas.map((b) => b.left + b.width / 2), marco.left + vp.clientWidth / 2)
          : -1;
        tarjetas.forEach((t, i) => t.classList.toggle('es-centro', i === centro));
      };
      let cuadro = 0;
      const pedirAct = () => {
        if (!cuadro) cuadro = requestAnimationFrame(() => { cuadro = 0; act(); });
      };

      prev.addEventListener('click', () => ir(vp.scrollLeft - paso()));
      next.addEventListener('click', () => ir(vp.scrollLeft + paso()));
      vp.addEventListener('scroll', pedirAct, { passive: true });
      addEventListener('resize', pedirAct);

      vp.addEventListener('keydown', (e) => {
        if (e.target === vp) {
          if (e.key === 'ArrowRight') ir(vp.scrollLeft + paso());
          else if (e.key === 'ArrowLeft') ir(vp.scrollLeft - paso());
          else if (e.key === 'Home') ir(0);
          else if (e.key === 'End') ir(vp.scrollWidth);
          else return;
          e.preventDefault();
          return;
        }
        // Con el foco en una tarjeta, las flechas pasan a la de al lado.
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = tarjetas.indexOf(e.target.closest('.tarjeta'));
        const otra = i < 0 ? null : tarjetas[i + (e.key === 'ArrowRight' ? 1 : -1)];
        const boton = otra && otra.querySelector('[data-abrir]');
        if (boton) { e.preventDefault(); boton.focus(); }
      });

      // Arrastre con ratón (con el dedo ya lo hace el navegador). Un arrastre nunca cuenta como clic.
      let arrastre = null, tragarClic = false, fin = 0;
      const soltar = () => {
        const a = arrastre;
        arrastre = null;
        if (!a || !a.mueve) return;
        tragarClic = true;
        setTimeout(() => { tragarClic = false; }, 0);
        const marco = vp.getBoundingClientRect();
        const margen = parseFloat(getComputedStyle(vp).scrollPaddingLeft) || 0;
        const max = sobra();
        const destinos = tarjetas.map((t) => {
          const b = t.getBoundingClientRect();
          const medio = b.left + b.width / 2 - marco.left + vp.scrollLeft;
          const x = estrecho && estrecho.matches ? medio - vp.clientWidth / 2 : medio - t.offsetWidth / 2 - margen;
          return Math.min(max, Math.max(0, x));
        });
        ir(destinos[indiceMasCercano(destinos, vp.scrollLeft - a.impulso * 160)]);
        fin = setTimeout(() => vp.classList.remove('arrastrando'), reducir ? 0 : 500);
      };
      vp.addEventListener('pointerdown', (e) => {
        tragarClic = false;
        if (e.pointerType !== 'mouse' || e.button !== 0 || sobra() <= 1) return;
        arrastre = { x: e.clientX, desde: vp.scrollLeft, mueve: false, antes: e.clientX, t: e.timeStamp, impulso: 0 };
      });
      vp.addEventListener('pointermove', (e) => {
        if (!arrastre) return;
        if (!(e.buttons & 1)) { soltar(); return; }
        if (!arrastre.mueve) {
          if (Math.abs(e.clientX - arrastre.x) < 6) return;
          arrastre.mueve = true;
          clearTimeout(fin);
          vp.classList.add('arrastrando');
          vp.setPointerCapture(e.pointerId);
          previa.parar();
        }
        const dt = e.timeStamp - arrastre.t;
        if (dt > 0) arrastre.impulso = (e.clientX - arrastre.antes) / dt;
        arrastre.antes = e.clientX;
        arrastre.t = e.timeStamp;
        vp.scrollLeft = arrastre.desde - (e.clientX - arrastre.x);
      });
      vp.addEventListener('pointerup', soltar);
      vp.addEventListener('pointercancel', soltar);
      vp.addEventListener('click', (e) => {
        if (!tragarClic) return;
        tragarClic = false;
        e.preventDefault();
        e.stopPropagation();
      }, true);
      vp.addEventListener('dragstart', (e) => e.preventDefault());
      act();
    });
  }

  /* Antes y después */
  function iniciarAntesDespues() {
    const ab = document.querySelector('[data-ab]');
    if (!ab) return null;
    const escena = ab.querySelector('[data-escena]'), asa = ab.querySelector('[data-asa]');
    const vAntes = ab.querySelector('[data-antes]'), vDesp = ab.querySelector('[data-despues]');
    const bA = ab.querySelector('[data-ver-antes]'), bD = ab.querySelector('[data-ver-despues]');
    const bP = ab.querySelector('[data-play]'), bS = ab.querySelector('[data-sonido]');
    const msg = ab.querySelector('[data-msg]');
    if (!escena || !asa || !vAntes || !vDesp || !bA || !bD || !bP || !bS || !msg) return null;
    const controles = bP.parentElement;
    if (controles) controles.hidden = false;
    // El asa y la frase de arrastrar solo sirven con este archivo: en el HTML vienen ocultas.
    asa.hidden = false;
    const pista = document.querySelector('[data-con-js]');
    if (pista) pista.hidden = false;

    // Posición inicial: casi todo el «después» y la línea fuera de la franja de los subtítulos (24-76 %).
    const INICIO = 18;
    let pos = INICIO;
    const poner = (p) => {
      pos = Math.min(100, Math.max(0, p));
      const r = Math.round(pos);
      escena.style.setProperty('--pos', pos + '%');
      asa.setAttribute('aria-valuenow', String(r));
      asa.setAttribute('aria-valuetext', pos >= 99 ? 'Solo se ve el antes' : pos <= 1 ? 'Solo se ve el después' : `Se ve ${r} % del antes y ${100 - r} % del después`);
      bA.setAttribute('aria-pressed', String(pos >= 99));
      bD.setAttribute('aria-pressed', String(pos <= 1));
    };
    const desdeX = (x) => { const r = escena.getBoundingClientRect(); poner(porcentajeDesdePuntero(x, r.left, r.width)); };

    // Arrastre: con ratón en toda la escena; con dedo, solo desde el asa (touch-action: none).
    let arrastra = false;
    escena.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' && e.target !== asa && !asa.contains(e.target)) return;
      arrastra = true;
      // Sin esto, el clic se lleva el foco al fondo de la página y las flechas no mueven el cabezal.
      e.preventDefault();
      escena.setPointerCapture(e.pointerId);
      desdeX(e.clientX);
      asa.focus({ preventScroll: true });
    });
    escena.addEventListener('pointermove', (e) => { if (arrastra) desdeX(e.clientX); });
    ['pointerup', 'pointercancel'].forEach((t) => escena.addEventListener(t, () => { arrastra = false; }));
    asa.addEventListener('keydown', (e) => {
      const m = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -10, PageUp: 10 };
      if (e.key in m) poner(pos + m[e.key]);
      else if (e.key === 'Home') poner(0);
      else if (e.key === 'End') poner(100);
      else return;
      e.preventDefault();
    });
    bA.addEventListener('click', () => poner(100));
    bD.addEventListener('click', () => poner(0));

    // El «antes» sigue al «después»: arranca y se pausa con él, y se corrige si se desfasa más de 0,1 s.
    const alinear = () => {
      const t = vDesp.currentTime;
      if (Math.abs(vAntes.currentTime - t) > 0.1 && (!vAntes.duration || t < vAntes.duration)) vAntes.currentTime = t;
    };
    let porFuera = false;
    bP.addEventListener('click', () => {
      porFuera = false;
      if (vDesp.paused) { cargar(); alinear(); reproducir(vDesp); } else vDesp.pause();
    });
    const marcaP = () => { bP.textContent = vDesp.paused ? 'Reproducir' : 'Pausar'; };
    vDesp.addEventListener('play', () => { alinear(); reproducir(vAntes); marcaP(); });
    vDesp.addEventListener('pause', () => { vAntes.pause(); alinear(); marcaP(); });
    vDesp.addEventListener('timeupdate', alinear);
    vDesp.addEventListener('seeked', alinear);
    bS.addEventListener('click', () => {
      const on = bS.getAttribute('aria-pressed') !== 'true';
      vDesp.muted = !on;
      bS.setAttribute('aria-pressed', String(on));
    });

    // Fuera de pantalla o con la pestaña oculta se pausa; al volver sigue donde iba.
    let visible = true;
    const decidir = () => {
      if (!visible || document.hidden) { if (!vDesp.paused) { porFuera = true; vDesp.pause(); } }
      else if (porFuera) { porFuera = false; reproducir(vDesp); }
    };
    document.addEventListener('visibilitychange', decidir);

    // Estados: cargando hasta tener los datos de los dos vídeos; error si falla alguno.
    let listos = 0;
    const listo = () => { if (++listos === 2 && !msg.classList.contains('ab__estado--error')) msg.hidden = true; };
    [vAntes, vDesp].forEach((v) => {
      if (v.readyState >= 1) listo();
      else v.addEventListener('loadedmetadata', listo, { once: true });
      v.addEventListener('error', () => {
        msg.hidden = false;
        msg.classList.add('ab__estado--error');
        msg.textContent = 'No se pudo cargar la comparación. Revisa tu conexión y recarga la página.';
      });
    });

    // Los dos vídeos se piden cuando la comparación está cerca (al entrar no se descargan);
    // con ahorro de datos, solo al pulsar «Reproducir».
    let pedidos = false;
    const cargar = () => {
      if (pedidos) return;
      pedidos = true;
      if (listos < 2) msg.hidden = false;
      [vAntes, vDesp].forEach((v) => {
        if (v.readyState >= 1) return;
        v.preload = 'metadata';
        if (typeof v.load === 'function') v.load();
      });
    };
    if (hayObservador()) {
      if (!pocosDatos()) {
        const cerca = new IntersectionObserver((e) => {
          if (e[e.length - 1].isIntersecting) { cargar(); cerca.disconnect(); }
        }, { rootMargin: '300px 0px' });
        cerca.observe(escena);
      }
      new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; decidir(); }).observe(escena);
    } else if (!pocosDatos()) {
      cargar();
    }
    poner(INICIO);
    marcaP();

    return { pausar() { porFuera = false; vDesp.pause(); } };
  }

  /* Visor único, con anterior y siguiente por todos los vídeos de la página */
  function iniciarVisor(avance, ab, bucle, previa) {
    const dlg = document.getElementById('visor');
    if (!dlg) return;
    const vv = dlg.querySelector('video'), titulo = dlg.querySelector('#visor-titulo');
    const carga = dlg.querySelector('[data-cargando]'), err = dlg.querySelector('[data-error]');
    const bCerrar = dlg.querySelector('[data-cerrar]'), bReintentar = dlg.querySelector('[data-reintentar]');
    const bAnt = dlg.querySelector('[data-anterior]'), bSig = dlg.querySelector('[data-siguiente]');
    const cuenta = dlg.querySelector('[data-pos]');
    if (!vv || !titulo || !carga || !err || !bCerrar || !bReintentar) return;
    let origen = null, actual = null;
    const estado = (s) => { carga.hidden = s !== 'cargando'; err.hidden = s !== 'error'; };
    const arrancar = () => { estado('cargando'); reproducir(vv); };
    const todos = () => Array.from(document.querySelectorAll('[data-abrir]'));

    const cargar = (b) => {
      const ruta = b.getAttribute('data-video'), poster = b.getAttribute('data-poster');
      actual = b;
      dlg.setAttribute('data-formato', b.getAttribute('data-formato') === 'horizontal' ? 'horizontal' : 'vertical');
      titulo.textContent = b.getAttribute('data-titulo') || '';
      if (esRutaDeMedio(poster, 'webp')) vv.setAttribute('poster', poster); else vv.removeAttribute('poster');
      vv.setAttribute('src', ruta);
      const lista = todos(), i = lista.indexOf(b);
      if (cuenta) cuenta.textContent = `${i + 1} de ${lista.length}`;
      if (bAnt) bAnt.setAttribute('aria-disabled', String(i <= 0));
      if (bSig) bSig.setAttribute('aria-disabled', String(i >= lista.length - 1));
    };
    const saltar = (d) => {
      const lista = todos(), b = lista[lista.indexOf(actual) + d];
      if (!b || !esRutaDeMedio(b.getAttribute('data-video'), 'mp4')) return;
      cargar(b);
      arrancar();
    };

    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-abrir]') : null;
      if (!b) return;
      const ruta = b.getAttribute('data-video');
      if (!esRutaDeMedio(ruta, 'mp4')) return;
      // «Ver vídeo» es un enlace al mp4. Sin <dialog>, o con Ctrl, Mayús o Cmd, manda el navegador.
      if (typeof dlg.showModal !== 'function' || e.button > 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      origen = b;
      if (previa) previa.parar();
      cargar(b);
      if (avance) avance.pausar();
      if (ab) ab.pausar();
      if (bucle) bucle.pausar();
      dlg.showModal();
      arrancar();
    });
    vv.addEventListener('playing', () => estado('listo'));
    vv.addEventListener('canplay', () => estado('listo'));
    vv.addEventListener('waiting', () => { if (dlg.open) estado('cargando'); });
    vv.addEventListener('error', () => { if (dlg.open && vv.getAttribute('src')) estado('error'); });
    bReintentar.addEventListener('click', () => { vv.load(); arrancar(); vv.focus(); });
    bCerrar.addEventListener('click', () => dlg.close());
    if (bAnt) bAnt.addEventListener('click', () => saltar(-1));
    if (bSig) bSig.addEventListener('click', () => saltar(1));
    // Flechas: cambian de vídeo salvo con el foco en el reproductor (ahí adelantan). Re Pág y Av Pág, siempre.
    dlg.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      let d = 0;
      if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && e.target !== vv)) d = -1;
      else if (e.key === 'PageDown' || (e.key === 'ArrowRight' && e.target !== vv)) d = 1;
      if (!d) return;
      e.preventDefault();
      saltar(d);
    });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    // Esc cierra el <dialog> de forma nativa; en los dos casos el foco vuelve a una tarjeta.
    dlg.addEventListener('close', () => {
      vv.pause();
      vv.removeAttribute('src');
      vv.load();
      estado('listo');
      // Si se pasó a otro vídeo del mismo carrusel, el carrusel queda en ese; si no, vuelve a donde se abrió.
      const mismo = actual && origen && actual !== origen
        && actual.closest('[data-carrusel]') === origen.closest('[data-carrusel]');
      if (mismo) {
        actual.closest('.tarjeta').scrollIntoView({ block: 'nearest', inline: 'nearest' });
        actual.focus({ preventScroll: true });
      } else if (origen) {
        origen.focus();
      }
      origen = null;
      actual = null;
      if (avance) avance.reanudar();
      if (bucle) bucle.reanudar();
    });
  }

  /* Entradas tipo corte: los títulos se revelan con un barrido y los clips entran a la pista.
     Solo se esconde lo que aún está por debajo de la pantalla. */
  function iniciarCortes(reducir) {
    if (reducir || !hayObservador()) return;
    const piezas = new Map();
    const vigia = new IntersectionObserver((entradas) => {
      let orden = 0;
      entradas.forEach((e) => {
        if (!e.isIntersecting) return;
        const el = piezas.get(e.target);
        vigia.unobserve(e.target);
        el.style.transitionDelay = `${orden++ * 80}ms`;
        el.classList.add('corte-entra');
        el.classList.remove('corte');
        const ultima = el.tagName === 'H2' ? 'clip-path' : 'translate';
        const limpiar = (ev) => {
          if (ev.target !== el || ev.propertyName !== ultima) return;
          el.classList.remove('corte-entra');
          el.style.transitionDelay = '';
          el.removeEventListener('transitionend', limpiar);
        };
        el.addEventListener('transitionend', limpiar);
      });
    }, { rootMargin: '0px 0px -4% 0px' });
    document.querySelectorAll('.seccion__cab h2, .lista tbody tr, .pasos li, .ab__lado li, .linea li').forEach((el) => {
      if (el.getBoundingClientRect().top < innerHeight * 0.96) return;
      // Un título recortado del todo no «cruza» la pantalla: se vigila su contenedor.
      const testigo = el.tagName === 'H2' ? el.parentElement : el;
      el.classList.add('corte');
      piezas.set(testigo, el);
      vigia.observe(testigo);
    });
  }

  /* Cinta de película: donde no hay animaciones ligadas al scroll en CSS, la mueve este respaldo. */
  function iniciarCinta(reducir) {
    const img = document.querySelector('.cinta img');
    if (reducir || !img || !hayObservador() || typeof CSS === 'undefined' || CSS.supports('animation-timeline: view()')) return;
    let visible = false, cuadro = 0;
    const mover = () => {
      cuadro = 0;
      const r = img.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)));
      img.style.translate = `${(p * 2 - 1) * 9}vw 0`;
    };
    const pedir = () => { if (visible && !cuadro) cuadro = requestAnimationFrame(mover); };
    new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; pedir(); }).observe(img);
    addEventListener('scroll', pedir, { passive: true });
  }

  function iniciar() {
    const reducir = cumple('(prefers-reduced-motion: reduce)');
    const quieto = reducir || pocosDatos();
    const avance = iniciarAvance(quieto);
    const bucle = iniciarBucle3d(quieto);
    const previa = iniciarPrevia();
    iniciarCarruseles(reducir, previa);
    const ab = iniciarAntesDespues();
    iniciarVisor(avance, ab, bucle, previa);
    iniciarCortes(reducir);
    iniciarCinta(reducir);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
