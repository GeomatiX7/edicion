/* Portafolio de edición · comportamiento de la página (bloque 5; bucle 3D del hero, bloque 6b).
   Script clásico con defer: sin módulos ni fetch, para que funcione abierto como archivo.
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

  // El visor solo abre medios de la carpeta media/ de esta página.
  const esRutaDeMedio = (ruta, extension) =>
    typeof ruta === 'string' && new RegExp(`^media/[a-z0-9-]+\\.${extension}$`).test(ruta);

  globalThis.Edicion = { porcentajeDesdePuntero, codigoDeTiempo, esRutaDeMedio };

  /* ---------- Página ---------- */

  // play() devuelve una promesa que se rechaza si el navegador no deja reproducir.
  const reproducir = (v) => {
    const p = v.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  };

  /* Avance de la primera pantalla */
  function iniciarAvance(reducir) {
    const av = document.getElementById('avance'), avTc = document.getElementById('avance-tc');
    const avCab = document.getElementById('avance-cab'), avBtn = document.getElementById('avance-btn');
    if (!av || !avTc || !avCab || !avBtn) return null;
    let raf = 0;
    let porVisor = false;
    const marca = () => {
      avTc.textContent = codigoDeTiempo(av.currentTime);
      avCab.style.left = `calc(${(av.currentTime / (av.duration || 1)) * 100}% - 1px)`;
      if (!av.paused) raf = requestAnimationFrame(marca);
    };
    const etiqueta = () => { avBtn.textContent = av.paused ? 'Reproducir avance' : 'Pausar avance'; };
    av.addEventListener('play', () => { cancelAnimationFrame(raf); marca(); etiqueta(); });
    av.addEventListener('pause', () => { cancelAnimationFrame(raf); etiqueta(); });
    av.addEventListener('error', () => { avBtn.hidden = true; });
    avBtn.addEventListener('click', () => { porVisor = false; if (av.paused) reproducir(av); else av.pause(); });

    if (reducir) {
      // Movimiento reducido: no arranca solo; si el navegador ya lo arrancó, vuelve a su póster.
      av.removeAttribute('autoplay');
      av.autoplay = false;
      av.pause();
      if (av.currentTime > 0) av.load();
      avTc.textContent = codigoDeTiempo(0);
      avCab.style.left = '0';
    } else if (!av.paused) {
      marca();
    }
    etiqueta();

    return {
      pausar() { if (!av.paused) { porVisor = true; av.pause(); } },
      reanudar() { if (porVisor) { porVisor = false; reproducir(av); } },
    };
  }

  /* Bucle 3D del hero: decorativo, sin autoplay en el HTML. Solo corre si se ve, sin movimiento reducido ni ahorro de datos. */
  function iniciarBucle3d(reducir) {
    const v = document.getElementById('bucle3d'), btn = document.getElementById('bucle3d-btn');
    if (!v || !btn) return null;
    const ahorro = typeof navigator !== 'undefined' && !!(navigator.connection && navigator.connection.saveData);
    if (reducir || ahorro) { btn.hidden = true; return null; }

    // Sin IntersectionObserver se da por visible y arranca una vez.
    let visible = typeof IntersectionObserver !== 'function';
    let porUsuario = false;
    let porVisor = false;
    const etiqueta = () => {
      btn.setAttribute('aria-label', v.paused ? 'Reproducir animación decorativa' : 'Pausar animación decorativa');
    };
    const arrancar = () => {
      const p = v.play();
      if (p && typeof p.catch === 'function') p.catch(etiqueta);
    };
    const decidir = () => {
      if (visible && !porUsuario && !porVisor && !document.hidden) { if (v.paused) arrancar(); }
      else if (!v.paused) v.pause();
    };
    v.addEventListener('play', etiqueta);
    v.addEventListener('pause', etiqueta);
    // Si el vídeo falla, se queda el póster y el botón sobra.
    v.addEventListener('error', () => { btn.hidden = true; });
    btn.addEventListener('click', () => {
      if (v.paused) { porUsuario = false; arrancar(); } else { porUsuario = true; v.pause(); }
    });
    document.addEventListener('visibilitychange', decidir);

    if (typeof IntersectionObserver === 'function') {
      new IntersectionObserver((entradas) => {
        visible = entradas[entradas.length - 1].isIntersecting;
        decidir();
      }).observe(v);
    } else {
      decidir();
    }

    return {
      pausar() { porVisor = true; decidir(); },
      reanudar() { porVisor = false; decidir(); },
    };
  }

  /* Carruseles */
  function iniciarCarruseles(reducir) {
    document.querySelectorAll('[data-carrusel]').forEach((c) => {
      const vp = c.querySelector('[data-vp]');
      const prev = c.querySelector('[data-prev]'), next = c.querySelector('[data-next]');
      const ctl = c.querySelector('.pista__ctl');
      if (!vp || !vp.firstElementChild || !prev || !next || !ctl) return;
      const lista = vp.firstElementChild;
      const paso = () => {
        const t = vp.querySelector('.tarjeta');
        return (t ? t.getBoundingClientRect().width : vp.clientWidth) + (parseFloat(getComputedStyle(lista).columnGap) || 0);
      };
      const ir = (x) => vp.scrollTo({ left: x, behavior: reducir ? 'auto' : 'smooth' });
      const act = () => {
        const max = vp.scrollWidth - vp.clientWidth;
        ctl.hidden = max <= 1;
        prev.setAttribute('aria-disabled', String(vp.scrollLeft <= 1));
        next.setAttribute('aria-disabled', String(vp.scrollLeft >= max - 1));
      };
      prev.addEventListener('click', () => ir(vp.scrollLeft - paso()));
      next.addEventListener('click', () => ir(vp.scrollLeft + paso()));
      vp.addEventListener('scroll', act, { passive: true });
      addEventListener('resize', act);
      vp.addEventListener('keydown', (e) => {
        if (e.target !== vp) return;
        if (e.key === 'ArrowRight') { ir(vp.scrollLeft + paso()); e.preventDefault(); }
        else if (e.key === 'ArrowLeft') { ir(vp.scrollLeft - paso()); e.preventDefault(); }
        else if (e.key === 'Home') { ir(0); e.preventDefault(); }
        else if (e.key === 'End') { ir(vp.scrollWidth); e.preventDefault(); }
      });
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
    bP.addEventListener('click', () => { if (vDesp.paused) { alinear(); reproducir(vDesp); } else vDesp.pause(); });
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
    poner(INICIO);
    marcaP();

    return { pausar() { vDesp.pause(); } };
  }

  /* Visor único */
  function iniciarVisor(avance, ab, bucle) {
    const dlg = document.getElementById('visor');
    if (!dlg) return;
    const vv = dlg.querySelector('video'), titulo = dlg.querySelector('#visor-titulo');
    const carga = dlg.querySelector('[data-cargando]'), err = dlg.querySelector('[data-error]');
    const bCerrar = dlg.querySelector('[data-cerrar]'), bReintentar = dlg.querySelector('[data-reintentar]');
    if (!vv || !titulo || !carga || !err || !bCerrar || !bReintentar) return;
    let origen = null;
    const estado = (s) => { carga.hidden = s !== 'cargando'; err.hidden = s !== 'error'; };
    const arrancar = () => { estado('cargando'); reproducir(vv); };

    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-abrir]') : null;
      if (!b) return;
      const ruta = b.getAttribute('data-video'), poster = b.getAttribute('data-poster');
      if (!esRutaDeMedio(ruta, 'mp4')) return;
      // Sin <dialog> en el navegador: el vídeo se abre solo.
      if (typeof dlg.showModal !== 'function') { location.href = ruta; return; }
      origen = b;
      dlg.setAttribute('data-formato', b.getAttribute('data-formato') === 'horizontal' ? 'horizontal' : 'vertical');
      titulo.textContent = b.getAttribute('data-titulo') || '';
      if (esRutaDeMedio(poster, 'webp')) vv.setAttribute('poster', poster); else vv.removeAttribute('poster');
      vv.setAttribute('src', ruta);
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
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    // Esc cierra el <dialog> de forma nativa; en los dos casos el foco vuelve a la tarjeta.
    dlg.addEventListener('close', () => {
      vv.pause();
      vv.removeAttribute('src');
      vv.load();
      estado('listo');
      if (origen) origen.focus();
      origen = null;
      if (avance) avance.reanudar();
      if (bucle) bucle.reanudar();
    });
  }

  function iniciar() {
    const reducir = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const avance = iniciarAvance(reducir);
    const bucle = iniciarBucle3d(reducir);
    iniciarCarruseles(reducir);
    const ab = iniciarAntesDespues();
    iniciarVisor(avance, ab, bucle);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
