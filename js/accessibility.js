/**
 * POLYGLOT MAP · Módulo de Accesibilidad Inclusiva (Discapacidad Auditiva + Audiodescripción)
 * - Accesibilidad Auditiva: Subtítulos visuales (CC), alertas visuales, guía de subtítulos
 *   para Zoom/Meet/YouTube/Facebook, transcripción en vivo opcional y soporte 100% textual.
 * - Audiodescripción: Narración descriptiva de la página y lectura interactiva mediante
 *   Web Speech API (speechSynthesis) sincronizada con la barra de subtítulos visuales.
 * - Controles WCAG: Tamaño de fuente, alto contraste, resaltado de enlaces, lectura fácil
 *   y reducción de animaciones. Preferencias persistentes en localStorage.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'polyglot_a11y_prefs_v1';

  const DEFAULT_PREFS = {
    hearingMode: false,      // Modo discapacidad auditiva (alertas visuales + badges CC + subtítulos)
    captionsBar: false,      // Barra de subtítulos / transcripción visual en vivo
    audioDescHover: false,   // Audiodescripción interactiva al hacer clic o enfocar elementos
    speechRate: 1.0,         // Velocidad de audiodescripción (0.85, 1.0, 1.2)
    fontScale: 100,          // 90, 100, 115, 130
    highContrast: false,     // Alto contraste WCAG
    highlightLinks: false,   // Resaltar enlaces y botones
    easyReading: false,      // Espaciado amplio y tipografía clara (lectura fácil)
    reduceMotion: false      // Reducir animaciones
  };

  let prefs = loadPrefs();
  let panelOpen = false;
  let isSpeaking = false;
  let isPaused = false;
  let speechQueue = [];
  let speechIndex = 0;
  let recognition = null;
  let isTranscribing = false;
  let selectedVoice = null;

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
    } catch (_) {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  // =========================================================================
  // 1. APLICACIÓN DE CLASES Y ESTILOS AL DOCUMENTO
  // =========================================================================
  function applyPrefsToDOM() {
    const html = document.documentElement;
    const body = document.body;
    if (!body) return;

    html.style.fontSize = prefs.fontScale + '%';

    body.classList.toggle('a11y-hearing-mode', !!prefs.hearingMode);
    body.classList.toggle('a11y-high-contrast', !!prefs.highContrast);
    body.classList.toggle('a11y-highlight-links', !!prefs.highlightLinks);
    body.classList.toggle('a11y-easy-reading', !!prefs.easyReading);
    body.classList.toggle('a11y-reduce-motion', !!prefs.reduceMotion);
    body.classList.toggle('a11y-interactive-ad', !!prefs.audioDescHover);

    // Mostrar/ocultar barra de subtítulos visuales (CC)
    const ccBar = document.getElementById('a11yCaptionBar');
    if (ccBar) {
      const showCC = prefs.captionsBar || prefs.hearingMode || isSpeaking || isTranscribing;
      ccBar.classList.toggle('hidden', !showCC);
    }

    // Inyectar/actualizar insignias CC en enlaces de video/clases en vivo
    enhanceMediaLinksForHearing();

    // Sincronizar botones del panel
    syncPanelControls();
  }

  function enhanceMediaLinksForHearing() {
    const links = document.querySelectorAll('a[href*="zoom.us"], a[href*="meet.google"], a[href*="youtube.com"], a[href*="youtu.be"], a[href*="facebook.com"]');
    links.forEach((a) => {
      if (!a.getAttribute('aria-label')) {
        const text = (a.textContent || a.title || 'Enlace externo').replace(/\s+/g, ' ').trim();
        a.setAttribute('aria-label', text + ' (compatible con subtítulos CC)');
      }
      if (prefs.hearingMode) {
        if (!a.querySelector('.a11y-cc-pill') && !a.closest('aside[aria-label="Redes Sociales Polyglot Map"]')) {
          const pill = document.createElement('span');
          pill.className = 'a11y-cc-pill';
          pill.textContent = 'CC';
          pill.title = 'Compatible con subtítulos en vivo / cerrados';
          a.appendChild(pill);
        }
      } else {
        const existing = a.querySelector('.a11y-cc-pill');
        if (existing) existing.remove();
      }
    });
  }

  // =========================================================================
  // 2. BARRA DE SUBTÍTULOS VISUALES (CC) Y ALERTAS VISUALES
  // =========================================================================
  function updateCaption(text, label) {
    const ccBar = document.getElementById('a11yCaptionBar');
    const ccText = document.getElementById('a11yCaptionText');
    const ccTag = document.getElementById('a11yCaptionTag');
    if (!ccBar || !ccText) return;

    if (ccTag && label) ccTag.textContent = label;
    ccText.textContent = text;

    if (prefs.captionsBar || prefs.hearingMode || isSpeaking || isTranscribing) {
      ccBar.classList.remove('hidden');
    }

    // Destello visual suave para personas con discapacidad auditiva
    if (prefs.hearingMode && !prefs.reduceMotion) {
      ccBar.classList.remove('a11y-visual-pulse');
      void ccBar.offsetWidth;
      ccBar.classList.add('a11y-visual-pulse');
    }
  }

  function showVisualAlert(message, type) {
    const toast = document.getElementById('a11yVisualToast');
    const toastText = document.getElementById('a11yVisualToastText');
    if (!toast || !toastText) return;

    toastText.textContent = message;
    toast.classList.remove('hidden');
    if (prefs.hearingMode && !prefs.reduceMotion) {
      toast.classList.remove('a11y-visual-pulse');
      void toast.offsetWidth;
      toast.classList.add('a11y-visual-pulse');
    }

    updateCaption(message, type || 'AVISO VISUAL');

    clearTimeout(window.__a11yToastTimer);
    window.__a11yToastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 5000);
  }

  // Envolver alert() nativo cuando el Modo Auditivo está activo para reforzarlo visualmente
  const nativeAlert = window.alert ? window.alert.bind(window) : null;
  if (nativeAlert) {
    window.alert = function (msg) {
      const clean = String(msg || '').replace(/\s+/g, ' ').trim();
      if (prefs.hearingMode || prefs.captionsBar) {
        showVisualAlert(clean, 'COMUNICADO');
      }
      return nativeAlert(msg);
    };
  }

  // =========================================================================
  // 3. AUDIODESCRIPCIÓN (WEB SPEECH API) SINCRONIZADA CON SUBTÍTULOS (CC)
  // =========================================================================
  function pickSpanishVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    return (
      voices.find((v) => /es[-_](PE|419|MX|CO|ES)/i.test(v.lang)) ||
      voices.find((v) => /^es/i.test(v.lang)) ||
      voices[0]
    );
  }

  if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = () => {
      selectedVoice = pickSpanishVoice();
    };
    selectedVoice = pickSpanishVoice();
  }

  function buildPageAudioDescription() {
    const path = (window.location.pathname || '').toLowerCase();
    const segments = [];

    if (path.includes('aula.html')) {
      const courseTitle = document.getElementById('dashCourseTitle')?.textContent?.trim() || 'Aula Virtual Polyglot Map';
      const schedule = document.getElementById('dashCourseSchedule')?.textContent?.replace(/\s+/g, ' ').trim() || '';
      segments.push(
        `Audiodescripción del Aula Virtual de Polyglot Map. Te encuentras en el curso ${courseTitle}. ${schedule}.`
      );
      segments.push(
        'En la parte superior encontrarás tres tarjetas blancas de acceso rápido: primero, Clase en Vivo para ingresar a Zoom o Google Meet y alternativas de Facebook Live y YouTube; segundo, Grabaciones de Clases; y tercero, información sobre el Examen Final, el cual se compartió durante las sesiones para quienes asistieron a clases.'
      );
      const sessionCards = document.querySelectorAll('#sessionsCardsContainer > div');
      if (sessionCards.length > 0) {
        segments.push(
          `Más abajo se muestra el cronograma con ${sessionCards.length} sesiones. Cada tarjeta incluye la bandera del idioma, fecha, horario, tema de la clase, botón para previsualizar el material o diapositivas y botón de grabación oficial.`
        );
      }
    } else if (path.includes('docente.html')) {
      segments.push(
        'Audiodescripción del Panel Docente de Polyglot Map. Desde esta vista puedes proyectar diapositivas en pantalla completa, copiar el enlace de clase en vivo y revisar el temario sesión por sesión.'
      );
    } else {
      const hero = document.getElementById('dynamicHeroHeadline')?.textContent?.trim() || 'Conecta con el mundo. Transforma tu futuro.';
      segments.push(
        `Audiodescripción del Portal Principal de Polyglot Map. Fondo azul marino con estética de viaje y aviación. El titular principal dice: ${hero}.`
      );
      segments.push(
        'En la cabecera superior se encuentran el logotipo de Polyglot Map, la insignia Próximos Eventos y el botón para iniciar sesión o acceder al Panel de Clases.'
      );
      const courseCards = document.querySelectorAll('#coursesGrid > div, #coursesContainer > div');
      if (courseCards.length > 0) {
        segments.push(
          `En la sección central se presentan ${courseCards.length} tarjetas de bootcamps y clubes gratuitos de idiomas con estilo de pase de abordar. Cada tarjeta muestra la bandera del país, fechas, horarios en hora peruana, botón verde para entrar a clase en vivo, botón azul para ver los materiales y accesos a Facebook y YouTube.`
        );
      }
    }

    segments.push(
      'En el lado derecho de la pantalla hay una barra flotante con las redes sociales oficiales: Instagram, TikTok, YouTube y Facebook. En la esquina inferior derecha está el botón de soporte técnico por correo electrónico a info@polyglotmap.com, y en la esquina inferior izquierda se encuentra este menú de accesibilidad.'
    );

    return segments;
  }

  function speakText(text, label) {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;

    updateCaption(clean, label || 'AUDIODESCRIPCIÓN · CC');

    if (!('speechSynthesis' in window)) {
      showVisualAlert('Tu navegador no soporta síntesis de voz, pero los subtítulos visuales (CC) están activos.', 'SUBTÍTULOS CC');
      return;
    }

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'es-ES';
    utter.rate = prefs.speechRate || 1.0;
    if (!selectedVoice) selectedVoice = pickSpanishVoice();
    if (selectedVoice) utter.voice = selectedVoice;

    isSpeaking = true;
    isPaused = false;
    syncPanelControls();

    utter.onend = () => {
      isSpeaking = false;
      isPaused = false;
      syncPanelControls();
    };
    utter.onerror = () => {
      isSpeaking = false;
      isPaused = false;
      syncPanelControls();
    };

    window.speechSynthesis.speak(utter);
  }

  function playFullAudioDescription() {
    if (!('speechSynthesis' in window)) {
      const fullText = buildPageAudioDescription().join(' ');
      prefs.captionsBar = true;
      savePrefs();
      applyPrefsToDOM();
      updateCaption(fullText, 'AUDIODESCRIPCIÓN (TEXTO CC)');
      return;
    }

    if (isSpeaking && isPaused) {
      window.speechSynthesis.resume();
      isPaused = false;
      syncPanelControls();
      return;
    }

    window.speechSynthesis.cancel();
    speechQueue = buildPageAudioDescription();
    speechIndex = 0;
    isSpeaking = true;
    isPaused = false;
    applyPrefsToDOM();
    speakNextInQueue();
  }

  function speakNextInQueue() {
    if (!isSpeaking || speechIndex >= speechQueue.length) {
      isSpeaking = false;
      isPaused = false;
      syncPanelControls();
      return;
    }

    const segment = speechQueue[speechIndex];
    updateCaption(segment, `AUDIODESCRIPCIÓN (${speechIndex + 1}/${speechQueue.length}) · CC`);

    const utter = new SpeechSynthesisUtterance(segment);
    utter.lang = 'es-ES';
    utter.rate = prefs.speechRate || 1.0;
    if (!selectedVoice) selectedVoice = pickSpanishVoice();
    if (selectedVoice) utter.voice = selectedVoice;

    utter.onend = () => {
      if (!isSpeaking) return;
      speechIndex += 1;
      speakNextInQueue();
    };
    utter.onerror = () => {
      isSpeaking = false;
      isPaused = false;
      syncPanelControls();
    };

    window.speechSynthesis.speak(utter);
  }

  function pauseAudioDescription() {
    if (!('speechSynthesis' in window) || !isSpeaking) return;
    if (isPaused) {
      window.speechSynthesis.resume();
      isPaused = false;
    } else {
      window.speechSynthesis.pause();
      isPaused = true;
    }
    syncPanelControls();
  }

  function stopAudioDescription() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    isSpeaking = false;
    isPaused = false;
    speechQueue = [];
    speechIndex = 0;
    syncPanelControls();
  }

  // Audiodescripción interactiva al hacer clic / enfocar elementos
  function describeElement(el) {
    if (!el || el.closest('#a11yRoot')) return;
    const tag = el.tagName.toLowerCase();
    const aria = el.getAttribute('aria-label') || el.getAttribute('title') || '';
    const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    let content = aria || txt;
    if (!content) return;
    if (content.length > 260) content = content.slice(0, 257) + '...';

    let prefix = '';
    if (tag === 'a') prefix = 'Enlace: ';
    else if (tag === 'button') prefix = 'Botón: ';
    else if (/^h[1-6]$/.test(tag)) prefix = 'Título: ';

    speakText(prefix + content, 'AUDIODESCRIPCIÓN INTERACTIVA · CC');
  }

  document.addEventListener('click', (e) => {
    if (!prefs.audioDescHover) return;
    const target = e.target.closest('button, a, h1, h2, h3, h4, .white-flyer-card, .ticket-card');
    if (target && !target.closest('#a11yRoot')) {
      describeElement(target);
    }
  }, true);

  // =========================================================================
  // 4. SUBTÍTULOS EN VIVO DEL MICRÓFONO (WEB SPEECH RECOGNITION - OPCIONAL)
  // =========================================================================
  function toggleLiveTranscription() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showVisualAlert(
        'Tu navegador no permite subtítulos en vivo por micrófono. Usa Chrome o Edge, o activa los subtítulos CC en Zoom, Meet o YouTube.',
        'SUBTÍTULOS EN VIVO'
      );
      return;
    }

    if (isTranscribing && recognition) {
      recognition.stop();
      isTranscribing = false;
      updateCaption('Subtítulos en vivo pausados.', 'SUBTÍTULOS CC');
      syncPanelControls();
      return;
    }

    try {
      recognition = new SpeechRec();
      recognition.lang = 'es-PE';
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        isTranscribing = true;
        prefs.captionsBar = true;
        savePrefs();
        applyPrefsToDOM();
        updateCaption('Escuchando audio para transcribir en subtítulos...', 'MICRÓFONO · SUBTÍTULOS EN VIVO');
      };

      recognition.onresult = (event) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        if (transcript.trim()) {
          updateCaption(transcript.trim(), 'SUBTÍTULOS EN VIVO (CC)');
        }
      };

      recognition.onerror = () => {
        isTranscribing = false;
        showVisualAlert('No se pudo acceder al micrófono para subtítulos en vivo. Verifica los permisos del navegador.', 'SUBTÍTULOS CC');
        syncPanelControls();
      };

      recognition.onend = () => {
        isTranscribing = false;
        syncPanelControls();
      };

      recognition.start();
    } catch (_) {
      isTranscribing = false;
      syncPanelControls();
    }
  }

  // =========================================================================
  // 5. INTERFAZ DEL PANEL DE ACCESIBILIDAD + GUÍA DE SUBTÍTULOS + BARRA CC
  // =========================================================================
  function injectAccessibilityUI() {
    if (document.getElementById('a11yRoot')) return;

    // Enlace "Saltar al contenido principal" para teclado y lectores de pantalla
    const skipLink = document.createElement('a');
    skipLink.href = '#mainContentA11y';
    skipLink.className = 'a11y-skip-link';
    skipLink.textContent = 'Saltar al contenido principal';
    document.body.insertBefore(skipLink, document.body.firstChild);

    const mainEl = document.querySelector('main');
    if (mainEl && !mainEl.id) mainEl.id = 'mainContentA11y';

    const root = document.createElement('div');
    root.id = 'a11yRoot';
    root.innerHTML = `
      <!-- NOTIFICACIÓN VISUAL FLOTANTE (PARA DISCAPACIDAD AUDITIVA) -->
      <div id="a11yVisualToast" role="status" aria-live="assertive" class="hidden fixed top-4 left-1/2 -translate-x-1/2 z-[90] max-w-lg w-[92%] bg-slate-950 text-white border-2 border-[#ffd200] rounded-2xl px-4 py-3 shadow-2xl flex items-start gap-3">
        <span class="text-xl shrink-0" aria-hidden="true">🔔</span>
        <div class="flex-1 text-xs sm:text-sm font-bold leading-snug" id="a11yVisualToastText"></div>
        <button type="button" id="a11yCloseToast" aria-label="Cerrar notificación visual" class="text-yellow-300 hover:text-white font-black text-base px-1 cursor-pointer">✕</button>
      </div>

      <!-- BARRA DE SUBTÍTULOS VISUALES / TRANSCRIPCIÓN (CC) -->
      <section id="a11yCaptionBar" aria-label="Barra de subtítulos y transcripción visual" aria-live="polite" class="hidden fixed bottom-20 left-1/2 -translate-x-1/2 z-[80] w-[94%] max-w-3xl bg-slate-950/95 text-white border-2 border-[#ffd200] rounded-2xl px-4 py-3 shadow-[0_12px_40px_rgba(0,0,0,0.65)] backdrop-blur-md">
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <div class="flex items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-[#ffd200] text-slate-950 font-black text-[10px] tracking-wider uppercase">CC</span>
            <span id="a11yCaptionTag" class="text-[11px] font-extrabold uppercase tracking-wider text-yellow-300">Subtítulos Visuales Activos</span>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" id="a11yCaptionPlayBtn" class="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold cursor-pointer" title="Escuchar audiodescripción de esta página">🔊 Audiodescripción</button>
            <button type="button" id="a11yCaptionStopBtn" class="hidden px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer" title="Detener audio">⏹ Detener</button>
            <button type="button" id="a11yCaptionCloseBtn" aria-label="Ocultar barra de subtítulos" class="text-slate-300 hover:text-white font-black px-1.5 cursor-pointer">✕</button>
          </div>
        </div>
        <p id="a11yCaptionText" class="text-sm sm:text-base font-semibold text-white leading-relaxed">
          Modo de subtítulos visuales activo. Aquí verás en texto la audiodescripción, avisos de la plataforma y transcripciones en vivo.
        </p>
      </section>

      <!-- BOTÓN FLOTANTE PRINCIPAL DE ACCESIBILIDAD (INFERIOR IZQUIERDA) -->
      <div class="fixed bottom-5 left-4 sm:left-5 z-[85] flex items-center gap-2">
        <button
          type="button"
          id="a11yToggleBtn"
          aria-expanded="false"
          aria-controls="a11yPanel"
          aria-label="Abrir menú de accesibilidad para discapacidad auditiva y audiodescripción"
          class="flex items-center gap-2 bg-[#ffd200] hover:bg-yellow-300 text-slate-950 font-black px-3.5 sm:px-4 py-2.5 rounded-full shadow-[0_8px_28px_rgba(0,0,0,0.45)] border-2 border-slate-950 transition-all hover:scale-105 active:scale-95 cursor-pointer select-none"
        >
          <span class="w-6 h-6 rounded-full bg-[#0e34a0] text-white flex items-center justify-center shrink-0" aria-hidden="true">
            <svg class="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M12 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm9 7h-6v13h-2v-6h-2v6H9V9H3V7h18v2z"/></svg>
          </span>
          <span class="text-xs sm:text-sm tracking-tight">Accesibilidad · CC / 🔊</span>
        </button>

        <button
          type="button"
          id="a11yQuickAdBtn"
          aria-label="Reproducir o detener audiodescripción de la página"
          title="Escuchar Audiodescripción de la página"
          class="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#0e34a0] hover:bg-blue-700 text-white border-2 border-[#ffd200] shadow-xl flex items-center justify-center text-base transition-all hover:scale-105 active:scale-95 cursor-pointer"
        >
          <span id="a11yQuickAdIcon" aria-hidden="true">🔊</span>
        </button>
      </div>

      <!-- PANEL DE ACCESIBILIDAD INCLUSIVA -->
      <aside
        id="a11yPanel"
        role="dialog"
        aria-modal="false"
        aria-label="Panel de Accesibilidad Inclusiva"
        class="hidden fixed bottom-20 left-4 sm:left-5 z-[86] w-[92vw] max-w-sm max-h-[75vh] overflow-y-auto bg-[#07153d] text-white rounded-3xl border-2 border-[#ffd200] shadow-[0_20px_60px_rgba(0,0,0,0.75)] p-4 sm:p-5 space-y-4"
      >
        <div class="flex items-start justify-between gap-2 border-b border-white/15 pb-3">
          <div>
            <span class="inline-block text-[10px] font-mono font-black uppercase tracking-widest text-[#ffd200]">POLYGLOT MAP INCLUSIVO</span>
            <h2 class="text-base sm:text-lg font-black text-white leading-tight">Accesibilidad Auditiva y Audiodescripción</h2>
          </div>
          <button type="button" id="a11yClosePanelBtn" aria-label="Cerrar panel de accesibilidad" class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white font-black flex items-center justify-center cursor-pointer">✕</button>
        </div>

        <!-- BLOQUE 1: DISCAPACIDAD AUDITIVA -->
        <div class="space-y-2">
          <h3 class="text-[11px] font-black uppercase tracking-wider text-yellow-300 flex items-center gap-1.5">
            <span aria-hidden="true">🦻</span> Discapacidad Auditiva (Visual y Subtítulos)
          </h3>

          <button type="button" id="a11yHearingModeBtn" class="a11y-opt-btn w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-left transition cursor-pointer">
            <div>
              <span class="text-xs font-black block">Modo Accesible Auditivo (CC + Alertas Visuales)</span>
              <span class="text-[11px] text-blue-200 block">Activa subtítulos visuales, insignias CC y avisos en pantalla</span>
            </div>
            <span id="a11yHearingState" class="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-700 text-slate-200 shrink-0">OFF</span>
          </button>

          <div class="grid grid-cols-2 gap-2">
            <button type="button" id="a11yCaptionsBarBtn" class="a11y-opt-btn px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-left transition cursor-pointer">
              <span class="block font-black">💬 Barra Subtítulos CC</span>
              <span id="a11yCaptionsState" class="text-[10px] text-blue-200">Desactivada</span>
            </button>

            <button type="button" id="a11yLiveTranscribeBtn" class="a11y-opt-btn px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-left transition cursor-pointer">
              <span class="block font-black">🎙️ Subtítulos en Vivo</span>
              <span id="a11yTranscribeState" class="text-[10px] text-blue-200">Transcribir audio</span>
            </button>
          </div>

          <button type="button" id="a11yGuideModalBtn" class="w-full px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow cursor-pointer">
            <span aria-hidden="true">📺</span> Cómo activar Subtítulos (CC) en Zoom, Meet, YT y FB »
          </button>
        </div>

        <!-- BLOQUE 2: AUDIODESCRIPCIÓN -->
        <div class="space-y-2 pt-2 border-t border-white/15">
          <h3 class="text-[11px] font-black uppercase tracking-wider text-yellow-300 flex items-center gap-1.5">
            <span aria-hidden="true">🔊</span> Audiodescripción (Lectura en Voz Alta)
          </h3>

          <div class="flex items-center gap-2">
            <button type="button" id="a11yPlayAdBtn" class="flex-1 px-3 py-2.5 rounded-xl bg-[#ffd200] hover:bg-yellow-300 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 shadow cursor-pointer">
              <span>▶️</span> <span id="a11yPlayAdLabel">Escuchar Audiodescripción</span>
            </button>
            <button type="button" id="a11yPauseAdBtn" class="hidden px-3 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black cursor-pointer" title="Pausar o reanudar">⏸</button>
            <button type="button" id="a11yStopAdBtn" class="hidden px-3 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer" title="Detener audiodescripción">⏹</button>
          </div>

          <button type="button" id="a11yInteractiveAdBtn" class="a11y-opt-btn w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-left transition cursor-pointer">
            <div>
              <span class="text-xs font-black block">👆 Audiodescripción al hacer clic</span>
              <span class="text-[11px] text-blue-200 block">Lee y subtitula cualquier tarjeta o botón que toques</span>
            </div>
            <span id="a11yInteractiveState" class="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-700 text-slate-200 shrink-0">OFF</span>
          </button>

          <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10">
            <span class="text-[11px] font-bold text-blue-100">Velocidad de voz:</span>
            <div class="flex items-center gap-1">
              <button type="button" data-rate="0.85" class="a11y-rate-btn px-2 py-1 rounded-lg text-[11px] font-black bg-white/10 hover:bg-white/20 cursor-pointer">0.85x</button>
              <button type="button" data-rate="1" class="a11y-rate-btn px-2 py-1 rounded-lg text-[11px] font-black bg-white/10 hover:bg-white/20 cursor-pointer">1.0x</button>
              <button type="button" data-rate="1.2" class="a11y-rate-btn px-2 py-1 rounded-lg text-[11px] font-black bg-white/10 hover:bg-white/20 cursor-pointer">1.2x</button>
            </div>
          </div>
        </div>

        <!-- BLOQUE 3: LECTURA Y VISUALIZACIÓN -->
        <div class="space-y-2 pt-2 border-t border-white/15">
          <h3 class="text-[11px] font-black uppercase tracking-wider text-yellow-300 flex items-center gap-1.5">
            <span aria-hidden="true">👁️</span> Lectura Clara y Visualización
          </h3>

          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/10 border border-white/15">
            <span class="text-xs font-bold">Tamaño de texto (<span id="a11yFontPct">100%</span>)</span>
            <div class="flex items-center gap-1.5">
              <button type="button" id="a11yFontDec" aria-label="Reducir tamaño de texto" class="w-8 h-7 rounded-lg bg-white/15 hover:bg-white/25 font-black text-xs cursor-pointer">A-</button>
              <button type="button" id="a11yFontInc" aria-label="Aumentar tamaño de texto" class="w-8 h-7 rounded-lg bg-white/15 hover:bg-white/25 font-black text-xs cursor-pointer">A+</button>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button type="button" id="a11yContrastBtn" class="a11y-opt-btn px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-left cursor-pointer">
              🌗 Alto Contraste
            </button>
            <button type="button" id="a11yLinksBtn" class="a11y-opt-btn px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-left cursor-pointer">
              🔗 Resaltar Enlaces
            </button>
            <button type="button" id="a11yEasyReadBtn" class="a11y-opt-btn px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-left cursor-pointer">
              📖 Lectura Fácil
            </button>
            <button type="button" id="a11yMotionBtn" class="a11y-opt-btn px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-left cursor-pointer">
              ⏸ Sin Animaciones
            </button>
          </div>
        </div>

        <!-- SOPORTE ESCRITO + RESTABLECER -->
        <div class="pt-2 border-t border-white/15 flex items-center justify-between gap-2">
          <a href="mailto:info@polyglotmap.com?subject=Consulta%20de%20Accesibilidad%20Polyglot%20Map" class="text-[11px] font-bold text-yellow-300 hover:underline">
            ✉️ Soporte escrito (sin llamadas)
          </a>
          <button type="button" id="a11yResetBtn" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-rose-600 text-white text-[11px] font-bold transition cursor-pointer">
            Restablecer
          </button>
        </div>
      </aside>

      <!-- MODAL: GUÍA DE SUBTÍTULOS (CC) PARA PERSONAS CON DISCAPACIDAD AUDITIVA -->
      <div id="a11yHearingGuideModal" role="dialog" aria-modal="true" aria-labelledby="a11yGuideTitle" class="hidden fixed inset-0 z-[95] bg-slate-950/85 backdrop-blur-md p-4 items-center justify-center">
        <div class="bg-[#07153d] text-white border-2 border-[#ffd200] rounded-3xl max-w-xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
          <div class="flex items-start justify-between gap-3 border-b border-white/15 pb-3">
            <div>
              <span class="text-[10px] font-mono uppercase tracking-widest text-[#ffd200] font-black">ACCESIBILIDAD AUDITIVA · GUÍA CC</span>
              <h3 id="a11yGuideTitle" class="text-lg sm:text-xl font-black text-white mt-0.5">Cómo activar Subtítulos en Vivo (CC) en tus clases</h3>
            </div>
            <button type="button" id="a11yCloseGuideBtn" aria-label="Cerrar guía de subtítulos" class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white font-black flex items-center justify-center cursor-pointer">✕</button>
          </div>

          <div class="space-y-3 text-xs sm:text-sm text-blue-100 leading-relaxed">
            <div class="p-3.5 rounded-2xl bg-white/10 border border-white/15">
              <h4 class="font-black text-[#ffd200] mb-1">1. En Zoom (Clases en Vivo)</h4>
              <p>Haz clic en el botón <strong>Subtítulos / Mostrar subtítulos (CC)</strong> en la barra inferior de Zoom (o en <em>Más » Subtítulos</em>). Puedes ajustar el tamaño de la letra en <em>Configuración » Accesibilidad</em>.</p>
            </div>
            <div class="p-3.5 rounded-2xl bg-white/10 border border-white/15">
              <h4 class="font-black text-[#ffd200] mb-1">2. En Google Meet (Clases en Vivo)</h4>
              <p>Presiona el botón <strong>[CC] Activar subtítulos</strong> en la parte inferior o la tecla <strong>C</strong> de tu teclado, y selecciona el idioma de la clase (Español, Inglés o Portugués).</p>
            </div>
            <div class="p-3.5 rounded-2xl bg-white/10 border border-white/15">
              <h4 class="font-black text-[#ffd200] mb-1">3. En YouTube y Facebook (Grabaciones y Transmisiones)</h4>
              <p>En YouTube haz clic en el ícono <strong>[CC]</strong> (o presiona la tecla <strong>C</strong>). En Facebook Video toca el engranaje <strong>⚙️ » Subtítulos » Activar</strong>.</p>
            </div>
            <div class="p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-400/40">
              <h4 class="font-black text-emerald-300 mb-1">4. Atención 100% Escrita (Sin llamadas telefónicas)</h4>
              <p>Si necesitas apoyo adicional, transcripciones o asistencia personalizada, escríbenos directamente a <a href="mailto:info@polyglotmap.com?subject=Apoyo%20Accesibilidad%20Auditiva" class="text-[#ffd200] underline font-bold">info@polyglotmap.com</a>.</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button type="button" id="a11yListenGuideBtn" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black cursor-pointer">🔊 Escuchar esta guía</button>
            <button type="button" id="a11yCloseGuideBtn2" class="px-5 py-2 rounded-xl bg-[#ffd200] hover:bg-yellow-300 text-slate-950 text-xs font-black cursor-pointer">Entendido</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(root);
    bindPanelEvents();
    applyPrefsToDOM();
  }

  function togglePanel(force) {
    const panel = document.getElementById('a11yPanel');
    const toggleBtn = document.getElementById('a11yToggleBtn');
    if (!panel || !toggleBtn) return;

    panelOpen = typeof force === 'boolean' ? force : !panelOpen;
    panel.classList.toggle('hidden', !panelOpen);
    toggleBtn.setAttribute('aria-expanded', String(panelOpen));
  }

  function openGuideModal(show) {
    const modal = document.getElementById('a11yHearingGuideModal');
    if (!modal) return;
    if (show) {
      modal.classList.remove('hidden');
      modal.classList.add('flex');
    } else {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  function syncPanelControls() {
    const setBadge = (id, active, onText, offText) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = active ? (onText || 'ON') : (offText || 'OFF');
      if (el.tagName === 'SPAN' && el.classList.contains('rounded-full')) {
        el.className = active
          ? 'text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-400 text-slate-950 shrink-0'
          : 'text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-700 text-slate-200 shrink-0';
      }
    };

    const setActiveBtn = (id, active) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('a11y-btn-active', !!active);
      el.setAttribute('aria-pressed', String(!!active));
    };

    setBadge('a11yHearingState', prefs.hearingMode, 'ACTIVO', 'OFF');
    setActiveBtn('a11yHearingModeBtn', prefs.hearingMode);

    setBadge('a11yCaptionsState', prefs.captionsBar || prefs.hearingMode, 'Visible en pantalla', 'Desactivada');
    setActiveBtn('a11yCaptionsBarBtn', prefs.captionsBar || prefs.hearingMode);

    setBadge('a11yTranscribeState', isTranscribing, 'Escuchando...', 'Transcribir audio');
    setActiveBtn('a11yLiveTranscribeBtn', isTranscribing);

    setBadge('a11yInteractiveState', prefs.audioDescHover, 'ACTIVO', 'OFF');
    setActiveBtn('a11yInteractiveAdBtn', prefs.audioDescHover);

    setActiveBtn('a11yContrastBtn', prefs.highContrast);
    setActiveBtn('a11yLinksBtn', prefs.highlightLinks);
    setActiveBtn('a11yEasyReadBtn', prefs.easyReading);
    setActiveBtn('a11yMotionBtn', prefs.reduceMotion);

    const fontPct = document.getElementById('a11yFontPct');
    if (fontPct) fontPct.textContent = prefs.fontScale + '%';

    // Velocidad de voz
    document.querySelectorAll('.a11y-rate-btn').forEach((btn) => {
      const r = parseFloat(btn.getAttribute('data-rate'));
      const active = Math.abs(r - prefs.speechRate) < 0.05;
      btn.classList.toggle('bg-[#ffd200]', active);
      btn.classList.toggle('text-slate-950', active);
    });

    // Controles de reproducción de audiodescripción
    const playLabel = document.getElementById('a11yPlayAdLabel');
    const pauseBtn = document.getElementById('a11yPauseAdBtn');
    const stopBtn = document.getElementById('a11yStopAdBtn');
    const ccStopBtn = document.getElementById('a11yCaptionStopBtn');
    const quickIcon = document.getElementById('a11yQuickAdIcon');

    if (playLabel) {
      playLabel.textContent = isSpeaking
        ? (isPaused ? 'Reanudar Audiodescripción' : 'Reproduciendo...')
        : 'Escuchar Audiodescripción';
    }
    if (pauseBtn) {
      pauseBtn.classList.toggle('hidden', !isSpeaking);
      pauseBtn.textContent = isPaused ? '▶️' : '⏸';
    }
    if (stopBtn) stopBtn.classList.toggle('hidden', !isSpeaking);
    if (ccStopBtn) ccStopBtn.classList.toggle('hidden', !isSpeaking);
    if (quickIcon) quickIcon.textContent = isSpeaking ? '⏹' : '🔊';
  }

  function bindPanelEvents() {
    document.getElementById('a11yToggleBtn')?.addEventListener('click', () => togglePanel());
    document.getElementById('a11yClosePanelBtn')?.addEventListener('click', () => togglePanel(false));
    document.getElementById('a11yCloseToast')?.addEventListener('click', () => {
      document.getElementById('a11yVisualToast')?.classList.add('hidden');
    });

    document.getElementById('a11yQuickAdBtn')?.addEventListener('click', () => {
      if (isSpeaking) stopAudioDescription();
      else playFullAudioDescription();
    });

    document.getElementById('a11yHearingModeBtn')?.addEventListener('click', () => {
      prefs.hearingMode = !prefs.hearingMode;
      if (prefs.hearingMode) prefs.captionsBar = true;
      savePrefs();
      applyPrefsToDOM();
      showVisualAlert(
        prefs.hearingMode
          ? 'Modo Accesible Auditivo activado: subtítulos visuales (CC), alertas en pantalla e indicadores en clases activados.'
          : 'Modo Accesible Auditivo desactivado.',
        'ACCESIBILIDAD AUDITIVA'
      );
    });

    document.getElementById('a11yCaptionsBarBtn')?.addEventListener('click', () => {
      prefs.captionsBar = !prefs.captionsBar;
      if (!prefs.captionsBar) prefs.hearingMode = false;
      savePrefs();
      applyPrefsToDOM();
    });

    document.getElementById('a11yCaptionCloseBtn')?.addEventListener('click', () => {
      prefs.captionsBar = false;
      prefs.hearingMode = false;
      stopAudioDescription();
      savePrefs();
      applyPrefsToDOM();
    });

    document.getElementById('a11yCaptionPlayBtn')?.addEventListener('click', () => playFullAudioDescription());
    document.getElementById('a11yCaptionStopBtn')?.addEventListener('click', () => stopAudioDescription());
    document.getElementById('a11yLiveTranscribeBtn')?.addEventListener('click', () => toggleLiveTranscription());

    document.getElementById('a11yGuideModalBtn')?.addEventListener('click', () => {
      togglePanel(false);
      openGuideModal(true);
    });
    document.getElementById('a11yCloseGuideBtn')?.addEventListener('click', () => openGuideModal(false));
    document.getElementById('a11yCloseGuideBtn2')?.addEventListener('click', () => openGuideModal(false));
    document.getElementById('a11yListenGuideBtn')?.addEventListener('click', () => {
      speakText(
        'Guía de subtítulos en vivo. En Zoom haz clic en Mostrar subtítulos C C en la barra inferior. En Google Meet presiona el botón C C o la tecla C y elige el idioma. En YouTube presiona la tecla C, y en Facebook Video abre el ícono de configuración y activa subtítulos. Para soporte escrito sin llamadas, escribe a info@polyglotmap.com.',
        'GUÍA DE SUBTÍTULOS · CC'
      );
    });

    document.getElementById('a11yPlayAdBtn')?.addEventListener('click', () => playFullAudioDescription());
    document.getElementById('a11yPauseAdBtn')?.addEventListener('click', () => pauseAudioDescription());
    document.getElementById('a11yStopAdBtn')?.addEventListener('click', () => stopAudioDescription());

    document.getElementById('a11yInteractiveAdBtn')?.addEventListener('click', () => {
      prefs.audioDescHover = !prefs.audioDescHover;
      if (prefs.audioDescHover) prefs.captionsBar = true;
      savePrefs();
      applyPrefsToDOM();
      showVisualAlert(
        prefs.audioDescHover
          ? 'Audiodescripción interactiva activada: haz clic en cualquier tarjeta, título o botón para escucharlo y leerlo en subtítulos.'
          : 'Audiodescripción interactiva desactivada.',
        'AUDIODESCRIPCIÓN'
      );
    });

    document.querySelectorAll('.a11y-rate-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        prefs.speechRate = parseFloat(btn.getAttribute('data-rate')) || 1.0;
        savePrefs();
        syncPanelControls();
      });
    });

    document.getElementById('a11yFontDec')?.addEventListener('click', () => {
      prefs.fontScale = Math.max(90, prefs.fontScale - 10);
      savePrefs();
      applyPrefsToDOM();
    });
    document.getElementById('a11yFontInc')?.addEventListener('click', () => {
      prefs.fontScale = Math.min(130, prefs.fontScale + 10);
      savePrefs();
      applyPrefsToDOM();
    });

    document.getElementById('a11yContrastBtn')?.addEventListener('click', () => {
      prefs.highContrast = !prefs.highContrast;
      savePrefs();
      applyPrefsToDOM();
    });
    document.getElementById('a11yLinksBtn')?.addEventListener('click', () => {
      prefs.highlightLinks = !prefs.highlightLinks;
      savePrefs();
      applyPrefsToDOM();
    });
    document.getElementById('a11yEasyReadBtn')?.addEventListener('click', () => {
      prefs.easyReading = !prefs.easyReading;
      savePrefs();
      applyPrefsToDOM();
    });
    document.getElementById('a11yMotionBtn')?.addEventListener('click', () => {
      prefs.reduceMotion = !prefs.reduceMotion;
      savePrefs();
      applyPrefsToDOM();
    });

    document.getElementById('a11yResetBtn')?.addEventListener('click', () => {
      stopAudioDescription();
      if (isTranscribing && recognition) recognition.stop();
      prefs = { ...DEFAULT_PREFS };
      savePrefs();
      applyPrefsToDOM();
      showVisualAlert('Configuración de accesibilidad restablecida.', 'ACCESIBILIDAD');
    });

    // Atajos de teclado: Escape cierra panel/modal, Alt+A abre panel
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        togglePanel(false);
        openGuideModal(false);
      } else if (e.altKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        togglePanel();
      }
    });

    // Observar contenido dinámico (cursos y sesiones renderizados por JS)
    const observer = new MutationObserver(() => {
      if (prefs.hearingMode) enhanceMediaLinksForHearing();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // Exponer API global útil
  window.PolyglotA11y = {
    speak: speakText,
    playPageDescription: playFullAudioDescription,
    stop: stopAudioDescription,
    notifyVisual: showVisualAlert,
    openPanel: () => togglePanel(true)
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectAccessibilityUI);
  } else {
    injectAccessibilityUI();
  }
})();
