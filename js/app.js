/* Blu Studio — Controlador principal SPA + PWA */
(() => {
  'use strict';

  const MODE_META = {
    reemplazar: {
      label: 'Reemplazar personaje en video',
      short: 'Reemplazar personaje',
      uploadLabel: 'Video base (o imagen de escena)',
      dropTitle: 'Sube un video o imagen base',
      dropHint: 'MP4, WebM, MOV o JPG/PNG · Simulación local',
      accept: 'video/*,image/*',
      promptLabel: 'Indicaciones de reemplazo y escena',
      placeholder: 'Ej.: Reemplazar al protagonista por Blu manteniendo movimiento corporal, iluminación fría y cámara vertical 9:16.',
      outputType: 'WebM / Canvas'
    },
    animar: {
      label: 'Animar imagen',
      short: 'Animar imagen',
      uploadLabel: 'Imagen de entrada',
      dropTitle: 'Sube una imagen o arrástrala aquí',
      dropHint: 'JPG, PNG o WebP · Guardado localmente en memoria',
      accept: 'image/*',
      promptLabel: 'Texto de movimiento / prompt',
      placeholder: 'Ej.: Blu sonríe suavemente y gira la cabeza hacia la cámara, luz turquesa lateral de estudio, zoom lento.',
      outputType: 'WebM / Canvas'
    },
    texto: {
      label: 'Texto a video',
      short: 'Texto a video',
      uploadLabel: 'Referencia visual opcional',
      dropTitle: 'Sube una imagen de estilo (opcional)',
      dropHint: 'Si lo dejas vacío se usa la foto de tu modelo activa',
      accept: 'image/*',
      promptLabel: 'Descripción de la escena y movimiento',
      placeholder: 'Ej.: Plano vertical 9:16 en estudio oscuro, Blu camina hacia cámara con reflejos turquesa suaves y bokeh cinematográfico.',
      outputType: 'WebM / Canvas'
    },
    imagen: {
      label: 'Generar imágenes',
      short: 'Generar imágenes',
      uploadLabel: 'Imagen guía opcional',
      dropTitle: 'Sube una foto de referencia (opcional)',
      dropHint: 'Ayuda a conservar encuadre e iluminación',
      accept: 'image/*',
      promptLabel: 'Prompt de la imagen',
      placeholder: 'Ej.: Retrato editorial de Blu en estudio oscuro minimalista, cabello bob con matiz turquesa, lente 50mm.',
      outputType: 'PNG local'
    }
  };

  const ROUTE_TITLES = {
    inicio: 'Inicio',
    personajes: 'Personajes',
    crear: 'Crear',
    lote: 'Modo lote',
    trabajos: 'Trabajos',
    motor: 'Motor Colab / GPU'
  };

  const state = {
    route: 'inicio',
    characters: [],
    activeCharId: '',
    jobs: [],
    jobsFilter: 'todos',

    create: {
      mode: 'animar',
      duration: 5,
      count: 1,
      ratio: '9:16',
      uploadDataUrl: '',
      uploadThumb: '',
      uploadIsVideo: false,
      uploadName: '',
      uploadSize: 0
    },

    batch: {
      items: [],
      duration: 5,
      ratio: '9:16',
      running: false
    },

    engine: {
      status: 'disconnected', // disconnected | connecting | connected
      config: null,
      logs: [],
      metricsTimer: null,
      lastPing: null
    },

    modalCharPhotos: [],
    quickAddCharId: '',
    deferredInstallPrompt: null,
    isInstalled: false,
    previewJobId: ''
  };

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str = '') {
    return String(str).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatRelativeTime(ts) {
    if (!ts) return '';
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return 'hace un momento';
    if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
    return new Date(ts).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  }

  function toast(message, kind = 'ok') {
    const container = $('#toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    const dotColor = kind === 'ok' ? '#34d399' : kind === 'warn' ? '#fbbf24' : '#f87171';
    el.innerHTML = `<span style="width:8px;height:8px;border-radius:50%;background:${dotColor};flex-shrink:0;"></span><span>${escapeHtml(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => el.remove(), 200);
    }, 3200);
  }

  function getActiveCharacter() {
    return (
      state.characters.find((c) => c.id === state.activeCharId) ||
      state.characters[0] ||
      null
    );
  }

  function getCharPrimaryPhoto(char) {
    if (char && char.photos && char.photos.length > 0) {
      return char.photos[0].dataUrl;
    }
    return './assets/blu-1.jpg';
  }

  function readFileAsCompressedDataUrl(file, maxW = 900, quality = 0.85) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
      reader.onload = () => {
        const rawUrl = reader.result;
        if (!file.type.startsWith('image/')) {
          resolve(rawUrl);
          return;
        }
        const img = new Image();
        img.onload = () => {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          try {
            resolve(canvas.toDataURL('image/jpeg', quality));
          } catch {
            resolve(rawUrl);
          }
        };
        img.onerror = () => resolve(rawUrl);
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------------- Routing ---------------- */

  function navigate(route, pushHash = true) {
    if (!ROUTE_TITLES[route]) route = 'inicio';
    state.route = route;

    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${route}`));
    $$('[data-route]').forEach((el) => {
      if (el.classList.contains('nav-item') || el.classList.contains('bnav-item')) {
        el.classList.toggle('active', el.dataset.route === route);
      }
    });

    const titleEl = $('#topbar-title');
    if (titleEl) titleEl.textContent = ROUTE_TITLES[route];

    if (pushHash && window.location.hash !== `#${route}`) {
      history.replaceState(null, '', `#${route}`);
    }

    if (route === 'crear') updateCreatePreviewStage();
    if (route === 'trabajos') renderJobs();
    if (route === 'personajes') renderCharacters();
    if (route === 'inicio') renderHome();
    if (route === 'motor') renderEngine();

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- PWA Install & SW ---------------- */

  function setupPWA() {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    state.isInstalled = standalone;
    updateInstallButtons();

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      updateInstallButtons();
      addEngineLog('PWA lista para instalar (beforeinstallprompt disponible).', 'sim');
    });

    window.addEventListener('appinstalled', () => {
      state.deferredInstallPrompt = null;
      state.isInstalled = true;
      updateInstallButtons();
      toast('Blu Studio instalada correctamente.');
    });

    ['btn-install-top', 'btn-install-sidebar'].forEach((id) => {
      const btn = $(`#${id}`);
      if (btn) btn.addEventListener('click', handleInstallClick);
    });

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').then(() => {
        addEngineLog('Service Worker registrado para uso offline.', 'ok');
      }).catch(() => {
        addEngineLog('Service Worker no pudo registrarse en este contexto.', 'warn');
      });
    }
  }

  function updateInstallButtons() {
    ['btn-install-top', 'btn-install-sidebar'].forEach((id) => {
      const btn = $(`#${id}`);
      if (!btn) return;
      const span = btn.querySelector('span');
      if (state.isInstalled) {
        btn.classList.add('installed');
        if (span) span.textContent = 'App instalada';
      } else {
        btn.classList.remove('installed');
        if (span) span.textContent = 'Instalar app';
      }
    });
  }

  async function handleInstallClick() {
    if (state.isInstalled) {
      toast('Blu Studio ya está instalada en este dispositivo.');
      return;
    }
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        toast('Instalando Blu Studio...');
      } else {
        toast('Instalación cancelada. Puedes instalarla cuando quieras.', 'warn');
      }
      state.deferredInstallPrompt = null;
      updateInstallButtons();
    } else {
      openModal('modal-install');
    }
  }

  /* ---------------- Modals ---------------- */

  function openModal(id) {
    const el = $(`#${id}`);
    if (el) el.classList.add('open');
  }

  function closeModal(id) {
    const el = $(`#${id}`);
    if (el) el.classList.remove('open');
    if (id === 'modal-job') {
      const vid = $('#modal-job-media video');
      if (vid) vid.pause();
    }
  }

  /* ---------------- Render Helpers ---------------- */

  function syncGlobalChrome() {
    const active = getActiveCharacter();
    const photo = getCharPrimaryPhoto(active);
    const name = active ? active.name : 'Sin perfil';
    const photoCount = active && active.photos ? active.photos.length : 0;

    $('#sidebar-char-img').src = photo;
    $('#sidebar-char-name').textContent = name;
    $('#home-char-img').src = photo;
    $('#home-char-name').textContent = name;
    $('#home-char-count').textContent = `${photoCount} ${photoCount === 1 ? 'foto' : 'fotos'} de referencia`;

    $('#badge-chars').textContent = String(state.characters.length);
    $('#badge-jobs').textContent = String(state.jobs.length);

    // Populate character dropdowns in Crear & Lote
    ['create-char-select', 'batch-char'].forEach((id) => {
      const sel = $(`#${id}`);
      if (!sel) return;
      const current = sel.value || state.activeCharId;
      sel.innerHTML = state.characters.length
        ? state.characters.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}${c.id === state.activeCharId ? ' (Activa)' : ''}</option>`).join('')
        : '<option value="">Sin personajes</option>';
      if (state.characters.some((c) => c.id === current)) {
        sel.value = current;
      } else if (active) {
        sel.value = active.id;
      }
    });

    // Engine status pill
    const engBadge = $('#badge-engine');
    const dot = $('#topbar-engine-dot');
    const txt = $('#topbar-engine-text');
    dot.className = 'status-dot';
    engBadge.className = 'nav-badge';
    if (state.engine.status === 'connected') {
      dot.classList.add('connected');
      engBadge.classList.add('dot-on');
      engBadge.textContent = 'Sim';
      txt.innerHTML = `GPU <span class="engine-label-long">simulada</span>`;
    } else if (state.engine.status === 'connecting') {
      dot.classList.add('connecting');
      engBadge.textContent = '...';
      txt.innerHTML = `GPU <span class="engine-label-long">conectando...</span>`;
    } else {
      engBadge.textContent = 'Off';
      txt.innerHTML = `GPU <span class="engine-label-long">desconectada</span>`;
    }
  }

  /* ---------------- Screen 1: Inicio ---------------- */

  function renderHome() {
    const container = $('#home-recent-jobs');
    const recent = state.jobs.slice(0, 4);
    if (!recent.length) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1; padding:28px;">
          <h3>Aún no hay trabajos recientes</h3>
          <p>Elige uno de los 4 modos arriba para lanzar tu primera simulación local.</p>
          <button class="btn btn-primary btn-sm" data-goto-mode="animar">Crear ahora</button>
        </div>`;
      return;
    }

    container.innerHTML = recent.map((job) => {
      const thumb = job.outputDataUrl || job.inputThumb || './assets/blu-1.jpg';
      const isVid = job.isVideo && job.outputDataUrl && job.outputDataUrl.startsWith('data:video');
      return `
        <article class="job-card" style="cursor:pointer;" data-open-job="${escapeHtml(job.id)}">
          <div class="job-media" style="aspect-ratio:4/3;">
            ${isVid
              ? `<video src="${escapeHtml(thumb)}" muted loop playsinline autoplay></video>`
              : `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(job.modeLabel)}">`
            }
            <div class="job-media-top">
              <span class="tag ${job.status === 'completado' ? 'tag-ok' : 'tag-teal'}">${job.status === 'completado' ? 'Listo' : `${job.progress || 0}%`}</span>
              <span class="tag tag-neutral">${escapeHtml(job.aspectRatio || '9:16')}</span>
            </div>
          </div>
          <div class="job-body" style="padding:12px;">
            <div class="job-title-line">
              <strong>${escapeHtml(job.characterName || 'Blu')} · ${escapeHtml(MODE_META[job.mode]?.short || job.modeLabel)}</strong>
            </div>
            <p class="job-prompt" style="-webkit-line-clamp:1;">${escapeHtml(job.prompt || 'Sin prompt')}</p>
          </div>
        </article>`;
    }).join('');
  }

  /* ---------------- Screen 2: Personajes ---------------- */

  function renderCharacters() {
    const grid = $('#characters-grid');
    const totalPhotos = state.characters.reduce((acc, c) => acc + (c.photos?.length || 0), 0);
    $('#storage-summary').textContent = `Almacenamiento local: IndexedDB + localStorage (${state.characters.length} ${state.characters.length === 1 ? 'perfil' : 'perfiles'}, ${totalPhotos} ${totalPhotos === 1 ? 'foto' : 'fotos'}).`;

    if (!state.characters.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <h3>Sin personajes guardados</h3>
          <p>Crea un perfil para Blu u otro avatar y añade sus fotos de referencia localmente.</p>
          <button class="btn btn-primary" id="empty-new-char">Crear primer personaje</button>
        </div>`;
      const btn = $('#empty-new-char');
      if (btn) btn.addEventListener('click', () => openCharModal(null));
      return;
    }

    const orderedChars = [...state.characters].sort((a, b) => {
      if (a.id === state.activeCharId) return -1;
      if (b.id === state.activeCharId) return 1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    grid.innerHTML = orderedChars.map((char) => {
      const isActive = char.id === state.activeCharId;
      const cover = getCharPrimaryPhoto(char);
      const thumbs = (char.photos || []).map((ph) => `
        <div class="char-thumb" title="${escapeHtml(ph.name)}">
          <img src="${escapeHtml(ph.dataUrl)}" alt="${escapeHtml(ph.name)}">
          <button type="button" class="char-thumb-del" data-del-photo="${escapeHtml(char.id)}|${escapeHtml(ph.id)}" aria-label="Eliminar foto">×</button>
        </div>`).join('');

      return `
        <article class="char-card ${isActive ? 'is-active' : ''}">
          <div class="char-cover">
            <img src="${escapeHtml(cover)}" alt="${escapeHtml(char.name)}">
            <div class="char-cover-overlay">
              <div class="char-cover-top">
                ${isActive ? '<span class="tag tag-teal">Modelo activa</span>' : '<span class="tag tag-neutral">Perfil guardado</span>'}
                <span class="tag tag-neutral">${char.photos?.length || 0} ${(char.photos?.length || 0) === 1 ? 'foto' : 'fotos'}</span>
              </div>
              <div style="display:flex; justify-content:flex-end;">
                ${char.triggerWord ? `<span class="tag tag-neutral" style="font-family:var(--font-mono);">${escapeHtml(char.triggerWord)}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="char-body">
            <div class="char-title-row">
              <div>
                <h3>${escapeHtml(char.name)}</h3>
                <div class="role">${escapeHtml(char.role || 'Perfil de avatar')}</div>
              </div>
              <button class="btn btn-ghost btn-sm" data-edit-char="${escapeHtml(char.id)}" title="Editar perfil">Editar</button>
            </div>
            <p class="char-notes">${escapeHtml(char.notes || 'Sin notas de estilo todavía.')}</p>
            <div class="char-thumbs">
              ${thumbs}
              <button type="button" class="char-add-photo" data-add-photo="${escapeHtml(char.id)}" title="Subir más fotos">+</button>
            </div>
            <div class="char-actions">
              ${isActive
                ? `<button class="btn btn-teal-soft btn-sm" data-goto-mode="animar">Usar en Crear →</button>`
                : `<button class="btn btn-primary btn-sm" data-set-active="${escapeHtml(char.id)}">Elegir como activa</button>`
              }
              <button class="btn btn-danger btn-sm" data-del-char="${escapeHtml(char.id)}" title="Eliminar perfil">Eliminar</button>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  function openCharModal(char) {
    $('#modal-char-title').textContent = char ? `Editar ${char.name}` : 'Nuevo personaje';
    $('#char-id').value = char ? char.id : '';
    $('#char-name').value = char ? char.name : '';
    $('#char-role').value = char ? (char.role || '') : '';
    $('#char-trigger').value = char ? (char.triggerWord || '') : '';
    $('#char-notes').value = char ? (char.notes || '') : '';
    state.modalCharPhotos = char ? [...(char.photos || [])] : [];
    renderModalCharThumbs();
    openModal('modal-char');
  }

  function renderModalCharThumbs() {
    const wrap = $('#char-modal-thumbs');
    wrap.innerHTML = state.modalCharPhotos.map((ph, idx) => `
      <div class="char-thumb">
        <img src="${escapeHtml(ph.dataUrl)}" alt="${escapeHtml(ph.name)}">
        <button type="button" class="char-thumb-del" data-modal-del-photo="${idx}" aria-label="Quitar">×</button>
      </div>`).join('');
  }

  async function saveCharFromModal(e) {
    e.preventDefault();
    const id = $('#char-id').value || uid('char');
    const name = $('#char-name').value.trim();
    if (!name) return;

    const existing = state.characters.find((c) => c.id === id);
    const charObj = {
      id,
      name,
      role: $('#char-role').value.trim() || 'Avatar personalizado',
      triggerWord: $('#char-trigger').value.trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      notes: $('#char-notes').value.trim(),
      photos: state.modalCharPhotos.length ? state.modalCharPhotos : [
        { id: uid('ph'), name: 'referencia-base.jpg', dataUrl: './assets/blu-1.jpg', addedAt: Date.now() }
      ],
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now()
    };

    await BluDB.saveCharacter(charObj);
    state.characters = await BluDB.getCharacters();
    if (!state.activeCharId || !state.characters.some((c) => c.id === state.activeCharId)) {
      state.activeCharId = charObj.id;
      BluDB.setActiveCharId(charObj.id);
    }

    closeModal('modal-char');
    syncGlobalChrome();
    renderCharacters();
    renderHome();
    toast(existing ? `Perfil «${name}» actualizado.` : `Personaje «${name}» guardado en IndexedDB.`);
  }

  /* ---------------- Screen 3: Crear ---------------- */

  function setCreateMode(mode) {
    if (!MODE_META[mode]) mode = 'animar';
    state.create.mode = mode;
    const meta = MODE_META[mode];

    $$('#screen-crear .mode-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.mode === mode);
    });

    $('#create-upload-label').textContent = meta.uploadLabel;
    $('#dropzone-title').textContent = meta.dropTitle;
    $('#dropzone-hint').textContent = meta.dropHint;
    $('#create-file-input').setAttribute('accept', meta.accept);
    $('#create-prompt-label').textContent = meta.promptLabel;
    $('#create-prompt').placeholder = meta.placeholder;
    $('#stage-output-type').textContent = meta.outputType;

    const isImgMode = mode === 'imagen';
    $('#create-duration-group').classList.toggle('hidden', isImgMode);
    $('#create-count-group').classList.toggle('hidden', !isImgMode);

    updateCreatePreviewStage();
  }

  function updateCreatePreviewStage() {
    const mode = state.create.mode;
    const meta = MODE_META[mode];
    const selectedCharId = $('#create-char-select').value || state.activeCharId;
    const char = state.characters.find((c) => c.id === selectedCharId) || getActiveCharacter();
    const charName = char ? char.name : 'Blu';

    const stageFrame = $('#stage-frame');
    stageFrame.classList.remove('ratio-1-1', 'ratio-16-9');
    if (state.create.ratio === '1:1') stageFrame.classList.add('ratio-1-1');
    if (state.create.ratio === '16:9') stageFrame.classList.add('ratio-16-9');

    const imgSrc = state.create.uploadThumb
      || ((!state.create.uploadIsVideo && state.create.uploadDataUrl) ? state.create.uploadDataUrl : '')
      || getCharPrimaryPhoto(char);
    $('#stage-img').src = imgSrc;

    $('#stage-ratio-tag').textContent = state.create.ratio;
    $('#stage-dur-tag').textContent = mode === 'imagen'
      ? `${state.create.count} ${state.create.count === 1 ? 'img' : 'imgs'}`
      : `${state.create.duration} s`;
    $('#stage-mode-title').textContent = `${meta.short} · ${charName}`;
    $('#stage-char-label').textContent = charName;
    $('#stage-engine-label').textContent = state.engine.status === 'connected'
      ? 'Motor real Colab/Wan'
      : 'Local (simulado)';

    const promptVal = $('#create-prompt').value.trim();
    $('#stage-prompt-preview').textContent = promptVal || 'Describe el movimiento o deja la plantilla lista para probar la simulación.';
  }

  function captureVideoFrame(videoEl) {
    try {
      const vw = videoEl.videoWidth || 540;
      const vh = videoEl.videoHeight || 960;
      const scale = vw > 720 ? 720 / vw : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vw * scale));
      canvas.height = Math.max(1, Math.round(vh * scale));
      canvas.getContext('2d').drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.82);
    } catch {
      return '';
    }
  }

  async function handleCreateFile(file) {
    if (!file) return;
    if (state.create.uploadIsVideo && state.create.uploadDataUrl.startsWith('blob:')) {
      URL.revokeObjectURL(state.create.uploadDataUrl);
    }
    const isVideo = file.type.startsWith('video/');
    state.create.uploadIsVideo = isVideo;
    state.create.uploadName = file.name;
    state.create.uploadSize = file.size;
    state.create.uploadThumb = '';

    const previewWrap = $('#create-upload-preview');
    const imgEl = $('#create-preview-img');
    const vidEl = $('#create-preview-video');
    $('#create-dropzone').classList.add('hidden');
    previewWrap.classList.remove('hidden');
    $('#create-file-name').textContent = file.name;
    $('#create-file-meta').textContent = `${isVideo ? 'Video' : 'Imagen'} · ${formatBytes(file.size)}`;

    if (isVideo) {
      const objUrl = URL.createObjectURL(file);
      state.create.uploadDataUrl = objUrl;
      imgEl.classList.add('hidden');
      vidEl.classList.remove('hidden');
      vidEl.onloadeddata = () => {
        const frame = captureVideoFrame(vidEl);
        if (frame) {
          state.create.uploadThumb = frame;
          updateCreatePreviewStage();
        }
      };
      vidEl.src = objUrl;
    } else {
      const dataUrl = await readFileAsCompressedDataUrl(file, 900, 0.85);
      state.create.uploadDataUrl = dataUrl;
      state.create.uploadThumb = dataUrl;
      vidEl.classList.add('hidden');
      imgEl.classList.remove('hidden');
      imgEl.src = dataUrl;
    }
    updateCreatePreviewStage();
  }

  function clearCreateUpload() {
    if (state.create.uploadIsVideo && state.create.uploadDataUrl.startsWith('blob:')) {
      URL.revokeObjectURL(state.create.uploadDataUrl);
    }
    state.create.uploadDataUrl = '';
    state.create.uploadThumb = '';
    state.create.uploadIsVideo = false;
    state.create.uploadName = '';
    state.create.uploadSize = 0;
    $('#create-file-input').value = '';
    $('#create-upload-preview').classList.add('hidden');
    $('#create-dropzone').classList.remove('hidden');
    $('#create-preview-video').onloadeddata = null;
    $('#create-preview-video').src = '';
    $('#create-preview-img').src = '';
    updateCreatePreviewStage();
  }

  async function handleGenerateClick() {
    const btn = $('#btn-generate');
    btn.disabled = true;

    const charId = $('#create-char-select').value || state.activeCharId;
    const char = state.characters.find((c) => c.id === charId) || getActiveCharacter();
    const mode = state.create.mode;
    const meta = MODE_META[mode];
    const prompt = $('#create-prompt').value.trim() || meta.placeholder.replace(/^Ej\.:\s*/i, '');
    const negativePrompt = $('#create-negative').value.trim();
    const baseSrc = state.create.uploadThumb
      || ((!state.create.uploadIsVideo && state.create.uploadDataUrl) ? state.create.uploadDataUrl : '')
      || getCharPrimaryPhoto(char);

    const total = mode === 'imagen' ? state.create.count : 1;
    const createdJobs = [];

    for (let i = 0; i < total; i++) {
      const job = {
        id: uid('job'),
        mode,
        modeLabel: meta.label,
        characterId: char ? char.id : '',
        characterName: char ? char.name : 'Blu',
        prompt,
        negativePrompt,
        duration: mode === 'imagen' ? 0 : state.create.duration,
        aspectRatio: state.create.ratio,
        status: 'procesando',
        progress: 4,
        stepLabel: 'En cola local...',
        inputFileName: state.create.uploadName || `${(char?.name || 'blu').toLowerCase()}-ref.jpg`,
        inputThumb: baseSrc,
        outputDataUrl: '',
        outputMime: mode === 'imagen' ? 'image/png' : 'video/webm',
        outputExt: mode === 'imagen' ? 'png' : 'webm',
        isVideo: mode !== 'imagen',
        seed: Math.floor(100000 + Math.random() * 899999),
        sizeBytes: 0,
        driveBackup: state.engine.config?.autoDriveBackup ? 'simulated' : 'pending',
        variantIndex: i,
        createdAt: Date.now() + i,
        completedAt: null
      };
      createdJobs.push(job);
      state.jobs.unshift(job);
      await BluDB.saveJob(job);
    }

    syncGlobalChrome();
    toast(state.engine.status === 'connected' ? 'Generando en el motor real Colab/Wan (puede tardar minutos)...' : 'Sin motor: generación simulada marcada.');
    navigate('trabajos');
    btn.disabled = false;

    for (const job of createdJobs) {
      addEngineLog(`Iniciando trabajo ${job.id.slice(-5)} (${MODE_META[job.mode].short}, ${job.aspectRatio}).`, 'sim');
      try {
        let realFailed = '';
        const output = state.engine.status === 'connected'
          ? await runRealJob(job, char).catch(async (err) => {
              realFailed = err.message;
              addEngineLog(`Motor real falló (${err.message}); fallback SIMULADO marcado.`, 'warn');
              return BluSimulator.runSimulatedJob(job, job.inputThumb, async () => {});
            })
          : await BluSimulator.runSimulatedJob(job, job.inputThumb, async (p, label) => {
          job.progress = p;
          job.stepLabel = label;
          await BluDB.saveJob(job);
          if (state.route === 'trabajos') updateJobCardProgress(job);
        });
        job.outputDataUrl = output.dataUrl;
        job.outputMime = output.mime;
        job.outputExt = output.ext;
        job.isVideo = output.isVideo;
        job.sizeBytes = output.sizeBytes;
        job.status = 'completado';
        job.progress = 100;
        job.stepLabel = realFailed ? `Completado SIMULADO (motor falló: ${realFailed})` : (state.engine.status === 'connected' ? 'Completado (motor real Colab/Wan)' : 'Completado (simulado)');
        job.completedAt = Date.now();
        await BluDB.saveJob(job);
        addEngineLog(`Trabajo ${job.id.slice(-5)} finalizado (${formatBytes(job.sizeBytes)}).`, 'ok');
      } catch (err) {
        job.status = 'error';
        job.stepLabel = err.message || 'Error en simulación';
        await BluDB.saveJob(job);
        addEngineLog(`Error en trabajo ${job.id.slice(-5)}: ${job.stepLabel}`, 'warn');
      }
      renderJobs();
      renderHome();
      syncGlobalChrome();
    }

    toast('Generación lista. Revisa en Trabajos si fue motor real o simulado.');
  }

  /* ---------------- Screen 4: Modo Lote ---------------- */

  async function addBatchFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    for (const file of files) {
      const dataUrl = await readFileAsCompressedDataUrl(file, 820, 0.84);
      state.batch.items.push({
        id: uid('b'),
        name: file.name,
        size: file.size,
        dataUrl,
        prompt: ''
      });
    }
    renderBatchQueue();
    toast(`${files.length} ${files.length === 1 ? 'imagen añadida' : 'imágenes añadidas'} al lote.`);
  }

  function addSampleImagesToBatch() {
    const samples = [
      { name: 'blu-estudio-1.jpg', size: 53248, dataUrl: './assets/blu-1.jpg' },
      { name: 'blu-estudio-2.jpg', size: 58368, dataUrl: './assets/blu-2.jpg' },
      { name: 'kai-retrato.jpg', size: 69632, dataUrl: './assets/kai-1.jpg' }
    ];
    for (const s of samples) {
      state.batch.items.push({ id: uid('b'), ...s, prompt: '' });
    }
    renderBatchQueue();
    toast('3 imágenes de ejemplo cargadas en la cola.');
  }

  function renderBatchQueue() {
    const q = $('#batch-queue');
    const count = state.batch.items.length;
    $('#btn-batch-run').disabled = count === 0 || state.batch.running;
    $('#btn-batch-run-text').textContent = state.batch.running
      ? `Procesando tanda...`
      : `Procesar lote (${count})`;
    $('#btn-batch-clear').classList.toggle('hidden', count === 0 || state.batch.running);

    if (!count) {
      q.innerHTML = `<p class="form-hint" style="text-align:center; margin:14px 0 4px;">La cola está vacía. Arrastra varias imágenes o carga las fotos de ejemplo.</p>`;
      return;
    }

    q.innerHTML = state.batch.items.map((item) => `
      <div class="batch-item">
        <img src="${escapeHtml(item.dataUrl)}" alt="${escapeHtml(item.name)}">
        <div class="batch-item-body">
          <div class="batch-item-head">
            <strong>${escapeHtml(item.name)}</strong>
            <span>${formatBytes(item.size)}</span>
          </div>
          <input type="text" class="input" style="padding:7px 10px; font-size:0.8rem;"
                 placeholder="Prompt específico opcional (si lo dejas vacío usa el global)"
                 value="${escapeHtml(item.prompt)}"
                 data-batch-prompt="${escapeHtml(item.id)}">
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-batch-del="${escapeHtml(item.id)}" aria-label="Quitar">✕</button>
      </div>`).join('');
  }

  async function runBatchQueue() {
    if (!state.batch.items.length || state.batch.running) return;
    state.batch.running = true;
    const mode = $('#batch-mode').value;
    const meta = MODE_META[mode];
    const charId = $('#batch-char').value || state.activeCharId;
    const char = state.characters.find((c) => c.id === charId) || getActiveCharacter();
    const globalPrompt = $('#batch-prompt').value.trim() || 'Movimiento suave cinematográfico, iluminación turquesa limpia.';
    const batchId = uid('batch');
    const items = [...state.batch.items];

    $('#batch-progress-banner').classList.remove('hidden');
    renderBatchQueue();
    addEngineLog(`Iniciando lote ${batchId.slice(-5)} con ${items.length} elementos.`, 'sim');

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const pctBase = Math.round((i / items.length) * 100);
      $('#batch-progress-text').textContent = `Procesando ${i + 1} de ${items.length}: ${item.name} (simulado)...`;
      $('#batch-progress-fill').style.width = `${Math.max(6, pctBase)}%`;

      const job = {
        id: uid('job'),
        batchId,
        mode,
        modeLabel: meta.label,
        characterId: char ? char.id : '',
        characterName: char ? char.name : 'Blu',
        prompt: item.prompt.trim() || globalPrompt,
        negativePrompt: '',
        duration: mode === 'imagen' ? 0 : state.batch.duration,
        aspectRatio: state.batch.ratio,
        status: 'procesando',
        progress: 10,
        stepLabel: `Lote ${i + 1}/${items.length}...`,
        inputFileName: item.name,
        inputThumb: item.dataUrl,
        outputDataUrl: '',
        outputMime: mode === 'imagen' ? 'image/png' : 'video/webm',
        outputExt: mode === 'imagen' ? 'png' : 'webm',
        isVideo: mode !== 'imagen',
        fastMode: true,
        seed: Math.floor(100000 + Math.random() * 899999),
        sizeBytes: 0,
        driveBackup: state.engine.config?.autoDriveBackup ? 'simulated' : 'pending',
        variantIndex: i,
        createdAt: Date.now() + i,
        completedAt: null
      };

      state.jobs.unshift(job);
      await BluDB.saveJob(job);
      syncGlobalChrome();

      const output = await BluSimulator.runSimulatedJob(job, item.dataUrl, (p, label) => {
        job.progress = p;
        job.stepLabel = label;
        const globalPct = Math.round(((i + p / 100) / items.length) * 100);
        $('#batch-progress-fill').style.width = `${globalPct}%`;
      });

      job.outputDataUrl = output.dataUrl;
      job.outputMime = output.mime;
      job.outputExt = output.ext;
      job.isVideo = output.isVideo;
      job.sizeBytes = output.sizeBytes;
      job.status = 'completado';
      job.progress = 100;
      job.stepLabel = 'Completado (lote simulado)';
      job.completedAt = Date.now();
      await BluDB.saveJob(job);
    }

    state.batch.running = false;
    state.batch.items = [];
    $('#batch-progress-text').textContent = `¡Lote completado! ${items.length} trabajos enviados a Trabajos.`;
    $('#batch-progress-fill').style.width = '100%';
    renderBatchQueue();
    renderJobs();
    renderHome();
    syncGlobalChrome();
    toast(`Tanda de ${items.length} trabajos completada.`);
    addEngineLog(`Lote ${batchId.slice(-5)} completado (${items.length} archivos).`, 'ok');
    setTimeout(() => {
      navigate('trabajos');
      $('#batch-progress-banner').classList.add('hidden');
    }, 900);
  }

  /* ---------------- Screen 5: Trabajos ---------------- */

  function updateJobCardProgress(job) {
    const card = $(`[data-job-card="${job.id}"]`);
    if (!card) return;
    const fill = card.querySelector('.progress-fill');
    const lbl = card.querySelector('[data-job-step]');
    const pct = card.querySelector('[data-job-pct]');
    if (fill) fill.style.width = `${job.progress}%`;
    if (lbl) lbl.textContent = job.stepLabel;
    if (pct) pct.textContent = `${job.progress}%`;
  }

  function renderJobs() {
    const grid = $('#jobs-grid');
    let list = [...state.jobs];

    if (state.jobsFilter === 'completado') list = list.filter((j) => j.status === 'completado');
    else if (state.jobsFilter === 'procesando') list = list.filter((j) => j.status === 'procesando');
    else if (state.jobsFilter === 'pendiente_drive') list = list.filter((j) => j.driveBackup !== 'simulated');

    if (!list.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h18"/><path d="M3 12h18"/><path d="M3 17h12"/></svg>
          <h3>No hay trabajos en esta vista</h3>
          <p>Crea una animación, genera una imagen o procesa un lote para ver aquí las salidas simuladas.</p>
          <button class="btn btn-primary" data-goto-mode="animar">Ir a Crear</button>
        </div>`;
      return;
    }

    grid.innerHTML = list.map((job) => {
      const isProcessing = job.status === 'procesando';
      const isDone = job.status === 'completado';
      const hasRealVideo = job.isVideo && job.outputDataUrl && job.outputDataUrl.startsWith('data:video');
      const mediaSrc = job.outputDataUrl || job.inputThumb || './assets/blu-1.jpg';
      const backed = job.driveBackup === 'simulated';
      const ratioClass = job.aspectRatio === '16:9' ? 'ratio-16-9' : '';

      return `
        <article class="job-card" data-job-card="${escapeHtml(job.id)}">
          <div class="job-media ${ratioClass}" data-open-job="${escapeHtml(job.id)}">
            ${hasRealVideo
              ? `<video src="${escapeHtml(mediaSrc)}" muted loop playsinline autoplay></video>`
              : `<img src="${escapeHtml(mediaSrc)}" alt="${escapeHtml(job.modeLabel)}">`
            }
            <div class="job-media-top">
              <span class="tag ${isDone ? 'tag-ok' : isProcessing ? 'tag-teal' : 'tag-danger'}">
                ${isDone ? (job.isSample ? 'Muestra' : 'Completado') : isProcessing ? 'Procesando' : 'Error'}
              </span>
              <span class="tag tag-neutral">${escapeHtml(job.aspectRatio || '9:16')}${job.duration ? ` · ${job.duration}s` : ''}</span>
            </div>
            ${isDone && hasRealVideo ? `
              <div class="job-media-play" title="Ver video completo">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="m8 5 11 7-11 7V5Z"/></svg>
              </div>` : ''}
            ${isProcessing ? `
              <div class="job-processing-overlay">
                <div class="spinner"></div>
                <strong data-job-pct style="font-family:var(--font-mono); color:var(--accent);">${job.progress || 0}%</strong>
                <span data-job-step style="font-size:0.78rem; color:var(--text-secondary);">${escapeHtml(job.stepLabel || 'Simulando...')}</span>
                <div class="progress-track">
                  <div class="progress-fill" style="width:${job.progress || 0}%"></div>
                </div>
              </div>` : ''}
          </div>

          <div class="job-body">
            <div class="job-title-line">
              <strong>${escapeHtml(MODE_META[job.mode]?.short || job.modeLabel)} · ${escapeHtml(job.characterName || 'Blu')}</strong>
              <span style="font-size:0.72rem; color:var(--text-muted);">${formatRelativeTime(job.createdAt)}</span>
            </div>
            <p class="job-prompt">${escapeHtml(job.prompt || 'Sin prompt')}</p>
            <div class="job-meta-row">
              <span>${escapeHtml(hasRealVideo ? 'WebM' : (job.outputExt || 'PNG').toUpperCase())}</span>
              <span>·</span>
              <span>${formatBytes(job.sizeBytes)}</span>
              <span>·</span>
              <span style="font-family:var(--font-mono);">seed ${job.seed || '—'}</span>
            </div>

            <div class="drive-row">
              <div class="drive-row-left ${backed ? 'backed' : ''}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>
                <span>Drive: <strong>${backed ? 'Respaldado (simulado)' : 'Pendiente (simulado)'}</strong></span>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" style="padding:4px 8px; font-size:0.72rem;" data-toggle-drive="${escapeHtml(job.id)}">
                ${backed ? 'Desmarcar' : 'Simular'}
              </button>
            </div>

            <div class="job-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-open-job="${escapeHtml(job.id)}" ${isProcessing ? 'disabled' : ''}>Vista previa</button>
              <button type="button" class="btn btn-primary btn-sm" data-download-job="${escapeHtml(job.id)}" ${!isDone ? 'disabled' : ''}>Descargar</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-job="${escapeHtml(job.id)}" title="Eliminar" aria-label="Eliminar trabajo">✕</button>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  function downloadJob(job) {
    if (!job || !job.outputDataUrl) {
      toast('Este trabajo aún no tiene archivo para descargar.', 'warn');
      return;
    }
    const a = document.createElement('a');
    a.href = job.outputDataUrl;
    const slug = (job.characterName || 'blu').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `blu-studio_${slug}_${job.mode}_${job.seed || Date.now()}.${job.outputExt || 'png'}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Descargando ${a.download}`);
  }

  function openJobPreview(jobId) {
    const job = state.jobs.find((j) => j.id === jobId);
    if (!job) return;
    state.previewJobId = job.id;
    $('#modal-job-title').textContent = `${MODE_META[job.mode]?.short || job.modeLabel} · ${job.characterName || 'Blu'}`;
    $('#modal-job-sub').textContent = `Simulación local · ${job.aspectRatio} · ${job.duration ? `${job.duration} s · ` : ''}${formatBytes(job.sizeBytes)} · seed ${job.seed}`;
    $('#modal-job-prompt').textContent = job.prompt || 'Sin prompt';

    const media = $('#modal-job-media');
    const src = job.outputDataUrl || job.inputThumb || './assets/blu-1.jpg';
    const isVid = job.isVideo && src.startsWith('data:video');
    media.innerHTML = isVid
      ? `<video src="${escapeHtml(src)}" controls autoplay loop playsinline></video>`
      : `<img src="${escapeHtml(src)}" alt="${escapeHtml(job.modeLabel)}">`;

    const backed = job.driveBackup === 'simulated';
    $('#modal-job-drive').innerHTML = `
      <div class="drive-row-left ${backed ? 'backed' : ''}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>
        <span>Respaldo en Google Drive: <strong>${backed ? 'Respaldado (simulado)' : 'Pendiente (simulado — sin conexión real)'}</strong></span>
      </div>
      <button type="button" class="btn btn-teal-soft btn-sm" data-toggle-drive="${escapeHtml(job.id)}">
        ${backed ? 'Volver a pendiente' : 'Simular respaldo'}
      </button>`;

    openModal('modal-job');
  }

  /* ---------------- Screen 6: Motor ---------------- */

  function addEngineLog(text, tag = 'sim') {
    const time = new Date().toLocaleTimeString('es-MX', { hour12: false });
    state.engine.logs.push({ time, text, tag });
    if (state.engine.logs.length > 60) state.engine.logs.shift();
    BluDB.setEngineLogs(state.engine.logs);
    renderEngineLogs();
  }


  /* --- Motor real Colab/Wan: URL de túnel + token (fallback simulado marcado) --- */
  const ENGINE_ENDPOINTS = { imagen: '/generate-image', animar: '/animate', texto: '/text-to-video', reemplazar: '/replace-character' };
  function engineBase() { return (state.engine.config?.endpoint || '').trim().replace(/\/$/, ''); }
  async function engineFetch(path, body, timeoutMs = 1800000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(engineBase() + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Blu-Token': state.engine.config?.token || '' },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || data.detail || `Motor HTTP ${res.status}`);
      return data;
    } finally { clearTimeout(t); }
  }

  /* Referencias del personaje activo -> data URLs (máx 4, reescaladas) para IP-Adapter.
     Identidad por fotos de referencia; sin LoRA. */
  async function dataUrlFromSrc(src, maxW = 768) {
    try {
      const url = src.startsWith('data:') ? src : URL.createObjectURL(await (await fetch(src)).blob());
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const scale = Math.min(1, maxW / (img.naturalWidth || maxW));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.naturalWidth || maxW) * scale));
      c.height = Math.max(1, Math.round((img.naturalHeight || maxW) * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      return c.toDataURL('image/jpeg', 0.85);
    } catch { return src.startsWith('data:') ? src : ''; }
  }
  async function getCharReferenceDataUrls(char, max = 4) {
    const photos = (char && char.photos && char.photos.length) ? char.photos.slice(0, max) : [{ dataUrl: getCharPrimaryPhoto(char) }];
    const out = [];
    for (const ph of photos) { const d = await dataUrlFromSrc(ph.dataUrl || ''); if (d) out.push(d); }
    return out;
  }
  async function runRealJob(job, char) {
    const path = ENGINE_ENDPOINTS[job.mode];
    if (!path) throw new Error('Modo sin endpoint real');
    const referenceDataUrls = await getCharReferenceDataUrls(char, 4);
    addEngineLog(`Enviando ${referenceDataUrls.length} foto(s) de referencia de ${job.characterName} al motor (IP-Adapter, sin LoRA).`, 'sim');
    const data = await engineFetch(path, {
      prompt: job.prompt, negative_prompt: job.negativePrompt,
      duration: job.duration || 5, ratio: job.aspectRatio,
      character_name: job.characterName,
      identity_mode: 'reference-images',
      image_data_url: (job.inputThumb || '').startsWith('data:') ? job.inputThumb : '',
      reference_data_urls: referenceDataUrls,
      reference_data_url: referenceDataUrls[0] || ''
    });
    if (!data.data_url) throw new Error('El motor no devolvió archivo');
    return { dataUrl: data.data_url, mime: data.mime || job.outputMime,
             ext: (data.mime || '').includes('mp4') ? 'mp4' : 'png',
             isVideo: (data.mime || '').startsWith('video'),
             sizeBytes: Math.round(data.data_url.length * 0.75) };
  }

  function renderEngineLogs() {
    const box = $('#engine-console');
    if (!box) return;
    if (!state.engine.logs.length) {
      box.innerHTML = `<div class="log-line"><span class="log-time">--:--:--</span><span class="log-tag-sim">[SIM]</span><span>Consola lista. Sin backend real conectado.</span></div>`;
      return;
    }
    box.innerHTML = state.engine.logs.map((l) => {
      const cls = l.tag === 'ok' ? 'log-tag-ok' : l.tag === 'warn' ? 'log-tag-warn' : 'log-tag-sim';
      const label = l.tag === 'ok' ? '[OK]' : l.tag === 'warn' ? '[AVISO]' : '[SIMULACIÓN]';
      return `<div class="log-line"><span class="log-time">${escapeHtml(l.time)}</span><span class="${cls}">${label}</span><span>${escapeHtml(l.text)}</span></div>`;
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function renderEngine() {
    const cfg = state.engine.config || BluDB.getEngineConfig();
    $('#engine-gpu-select').value = cfg.gpuProfile;
    $('#engine-endpoint').value = cfg.endpoint || '';
    if (!$('#engine-token')) {
      const wrap = document.createElement('div'); wrap.className = 'form-group';
      wrap.innerHTML = '<label class="form-label" for="engine-token">Token del motor (lo imprime Colab)</label>' +
        '<input type="password" class="input" id="engine-token" placeholder="Pega el token de la última celda" autocomplete="off">';
      $('#engine-endpoint').closest('.form-group').after(wrap);
    }
    $('#engine-token').value = cfg.token || '';
    $('#engine-workflow').value = cfg.workflow || 'wan2.1-i2v-9x16';

    const swDrive = $('#switch-drive-auto');
    swDrive.classList.toggle('on', !!cfg.autoDriveBackup);
    swDrive.setAttribute('aria-checked', String(!!cfg.autoDriveBackup));

    const swOpt = $('#switch-mobile-opt');
    swOpt.classList.toggle('on', cfg.mobileOptimize !== false);
    swOpt.setAttribute('aria-checked', String(cfg.mobileOptimize !== false));

    const orb = $('#engine-orb');
    const title = $('#engine-status-title');
    const sub = $('#engine-status-sub');
    const toggleBtn = $('#btn-engine-toggle');
    const pingBtn = $('#btn-engine-ping');

    orb.className = 'engine-orb';
    if (state.engine.status === 'connected') {
      orb.classList.add('connected');
      title.textContent = 'Conectado · Motor real Colab / Wan';
      sub.textContent = `Motor real en ${cfg.endpoint}. Generar usará Wan/SDXL con tus fotos de referencia (IP-Adapter); si falla, fallback simulado marcado.`;
      toggleBtn.textContent = 'Desconectar motor';
      toggleBtn.className = 'btn btn-danger';
      pingBtn.disabled = false;
      $('#metric-gpu').textContent = cfg.gpuProfile.split('·')[0].trim();
      const maxVram = cfg.gpuProfile.includes('40 GB') ? 40 : cfg.gpuProfile.includes('16 GB') ? 16 : 24;
      const used = (maxVram * 0.28 + Math.random() * 1.4).toFixed(1);
      $('#metric-vram').textContent = `${used} / ${maxVram} GB`;
      $('#metric-vram-pct').textContent = `${Math.round((used / maxVram) * 100)}% · Simulado`;
      $('#metric-temp').textContent = `${42 + Math.floor(Math.random() * 8)} °C`;
      $('#metric-ping').textContent = `${state.engine.lastPing || 38} ms`;
    } else if (state.engine.status === 'connecting') {
      orb.classList.add('connecting');
      title.textContent = 'Conectando instancia simulada...';
      sub.textContent = 'Verificando túnel ComfyUI / Wan (simulación local)...';
      toggleBtn.textContent = 'Conectando...';
      toggleBtn.disabled = true;
      pingBtn.disabled = true;
    } else {
      title.textContent = 'Desconectado (fallback simulado)';
      sub.textContent = 'Pega la URL y el token que imprime el cuaderno Colab y pulsa Conectar. Sin motor, todo se simula y se marca.';
      toggleBtn.textContent = 'Conectar motor real';
      toggleBtn.className = 'btn btn-primary';
      toggleBtn.disabled = false;
      pingBtn.disabled = true;
      $('#metric-gpu').textContent = '—';
      const maxVram = cfg.gpuProfile.includes('40 GB') ? 40 : cfg.gpuProfile.includes('16 GB') ? 16 : 24;
      $('#metric-vram').textContent = `0 / ${maxVram} GB`;
      $('#metric-vram-pct').textContent = 'Inactiva';
      $('#metric-temp').textContent = '— °C';
      $('#metric-ping').textContent = '— ms';
    }

    renderEngineLogs();
    syncGlobalChrome();
  }

  async function toggleEngineConnection() {
    if (state.engine.status === 'connected') {
      state.engine.status = 'disconnected';
      clearInterval(state.engine.metricsTimer); state.engine.metricsTimer = null;
      addEngineLog('Motor real desconectado (la sesión Colab sigue hasta que la elimines).', 'warn');
      renderEngine(); toast('Motor desconectado. Fallback simulado activo.', 'warn'); return;
    }
    state.engine.config.endpoint = $('#engine-endpoint').value.trim().replace(/\/$/, '');
    state.engine.config.token = ($('#engine-token')?.value || '').trim();
    if (!state.engine.config.endpoint || !state.engine.config.token) {
      toast('Pega primero la URL y el token que imprime Colab.', 'warn'); return;
    }
    BluDB.setEngineConfig(state.engine.config);
    state.engine.status = 'connecting'; renderEngine();
    const t0 = performance.now();
    try {
      const h = await engineFetch('/health', null, 30000);
      state.engine.lastPing = Math.round(performance.now() - t0);
      state.engine.status = 'connected';
      addEngineLog(`Motor real OK · GPU ${h.gpu || 'T4'} · modelos ${(h.models || []).join(', ')} · Animate ${h.animate ? 'sí' : 'no'}`, 'ok');
      toast('Motor real conectado 💙');
    } catch (err) {
      state.engine.status = 'disconnected';
      addEngineLog(`No se pudo conectar: ${err.message}. Revisa que Colab siga vivo y la URL/token sean los de esta sesión.`, 'warn');
      toast('Sin conexión al motor. Sigue el modo simulado marcado.', 'warn');
    }
    renderEngine();
  }

  /* ---------------- Global Event Delegation ---------------- */

  function bindEvents() {
    // Navigation clicks
    document.addEventListener('click', async (e) => {
      const routeBtn = e.target.closest('[data-route]');
      if (routeBtn) {
        e.preventDefault();
        navigate(routeBtn.dataset.route);
        return;
      }

      const gotoMode = e.target.closest('[data-goto-mode]');
      if (gotoMode) {
        setCreateMode(gotoMode.dataset.gotoMode);
        navigate('crear');
        return;
      }

      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        closeModal(closeBtn.dataset.closeModal);
        return;
      }

      if (e.target.classList.contains('modal-backdrop')) {
        closeModal(e.target.id);
        return;
      }

      // Character actions
      const setActive = e.target.closest('[data-set-active]');
      if (setActive) {
        state.activeCharId = setActive.dataset.setActive;
        BluDB.setActiveCharId(state.activeCharId);
        const char = getActiveCharacter();
        syncGlobalChrome();
        renderCharacters();
        renderHome();
        toast(`«${char?.name || 'Perfil'}» ahora es la modelo activa.`);
        return;
      }

      const editChar = e.target.closest('[data-edit-char]');
      if (editChar) {
        const char = state.characters.find((c) => c.id === editChar.dataset.editChar);
        if (char) openCharModal(char);
        return;
      }

      const delChar = e.target.closest('[data-del-char]');
      if (delChar) {
        const id = delChar.dataset.delChar;
        const char = state.characters.find((c) => c.id === id);
        if (!char) return;
        await BluDB.deleteCharacter(id);
        state.characters = await BluDB.getCharacters();
        if (state.activeCharId === id) {
          state.activeCharId = state.characters.find((c) => c.id === 'char_blu_default')?.id || state.characters[0]?.id || '';
          BluDB.setActiveCharId(state.activeCharId);
        }
        syncGlobalChrome();
        renderCharacters();
        renderHome();
        toast(`Perfil «${char.name}» eliminado.`, 'warn');
        return;
      }

      const addPhoto = e.target.closest('[data-add-photo]');
      if (addPhoto) {
        state.quickAddCharId = addPhoto.dataset.addPhoto;
        $('#quick-char-photo-input').click();
        return;
      }

      const delPhoto = e.target.closest('[data-del-photo]');
      if (delPhoto) {
        const [charId, photoId] = delPhoto.dataset.delPhoto.split('|');
        const char = state.characters.find((c) => c.id === charId);
        if (!char) return;
        char.photos = (char.photos || []).filter((p) => p.id !== photoId);
        char.updatedAt = Date.now();
        await BluDB.saveCharacter(char);
        state.characters = await BluDB.getCharacters();
        syncGlobalChrome();
        renderCharacters();
        toast('Foto eliminada del perfil.', 'warn');
        return;
      }

      const modalDelPhoto = e.target.closest('[data-modal-del-photo]');
      if (modalDelPhoto) {
        state.modalCharPhotos.splice(Number(modalDelPhoto.dataset.modalDelPhoto), 1);
        renderModalCharThumbs();
        return;
      }

      // Batch delete
      const batchDel = e.target.closest('[data-batch-del]');
      if (batchDel) {
        state.batch.items = state.batch.items.filter((i) => i.id !== batchDel.dataset.batchDel);
        renderBatchQueue();
        return;
      }

      // Jobs actions
      const openJob = e.target.closest('[data-open-job]');
      if (openJob) {
        openJobPreview(openJob.dataset.openJob);
        return;
      }

      const downloadBtn = e.target.closest('[data-download-job]');
      if (downloadBtn) {
        const job = state.jobs.find((j) => j.id === downloadBtn.dataset.downloadJob);
        downloadJob(job);
        return;
      }

      const toggleDrive = e.target.closest('[data-toggle-drive]');
      if (toggleDrive) {
        const job = state.jobs.find((j) => j.id === toggleDrive.dataset.toggleDrive);
        if (!job) return;
        job.driveBackup = job.driveBackup === 'simulated' ? 'pending' : 'simulated';
        await BluDB.saveJob(job);
        renderJobs();
        if (state.previewJobId === job.id && $('#modal-job').classList.contains('open')) {
          openJobPreview(job.id);
        }
        toast(job.driveBackup === 'simulated'
          ? 'Respaldo en Drive marcado como simulado (sin subida real).'
          : 'Respaldo en Drive marcado como pendiente.');
        return;
      }

      const delJob = e.target.closest('[data-del-job]');
      if (delJob) {
        const id = delJob.dataset.delJob;
        await BluDB.deleteJob(id);
        state.jobs = state.jobs.filter((j) => j.id !== id);
        syncGlobalChrome();
        renderJobs();
        renderHome();
        toast('Trabajo eliminado.', 'warn');
        return;
      }
    });

    // Character modal
    $('#btn-new-char').addEventListener('click', () => openCharModal(null));
    $('#form-char').addEventListener('submit', saveCharFromModal);
    $('#char-modal-dropzone').addEventListener('click', () => $('#char-modal-files').click());
    $('#char-modal-files').addEventListener('change', async (e) => {
      for (const file of Array.from(e.target.files || [])) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await readFileAsCompressedDataUrl(file, 720, 0.84);
        state.modalCharPhotos.push({ id: uid('ph'), name: file.name, dataUrl, addedAt: Date.now() });
      }
      e.target.value = '';
      renderModalCharThumbs();
    });

    // Quick add photo to existing character
    $('#quick-char-photo-input').addEventListener('change', async (e) => {
      const char = state.characters.find((c) => c.id === state.quickAddCharId);
      if (!char) return;
      for (const file of Array.from(e.target.files || [])) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await readFileAsCompressedDataUrl(file, 720, 0.84);
        char.photos = char.photos || [];
        char.photos.push({ id: uid('ph'), name: file.name, dataUrl, addedAt: Date.now() });
      }
      char.updatedAt = Date.now();
      await BluDB.saveCharacter(char);
      state.characters = await BluDB.getCharacters();
      e.target.value = '';
      syncGlobalChrome();
      renderCharacters();
      renderHome();
      toast(`Fotos añadidas a «${char.name}».`);
    });

    // Create screen controls
    $$('#screen-crear .mode-tab').forEach((tab) => {
      tab.addEventListener('click', () => setCreateMode(tab.dataset.mode));
    });

    $('#create-char-select').addEventListener('change', updateCreatePreviewStage);
    $('#create-prompt').addEventListener('input', updateCreatePreviewStage);

    $$('#motion-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const ta = $('#create-prompt');
        const snippet = chip.dataset.snippet;
        ta.value = ta.value.trim() ? `${ta.value.trim()}, ${snippet.toLowerCase()}` : snippet;
        updateCreatePreviewStage();
      });
    });

    $$('#duration-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('#duration-chips .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.create.duration = Number(chip.dataset.duration);
        updateCreatePreviewStage();
      });
    });

    $$('#count-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('#count-chips .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.create.count = Number(chip.dataset.count);
        updateCreatePreviewStage();
      });
    });

    $$('#ratio-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('#ratio-chips .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.create.ratio = chip.dataset.ratio;
        updateCreatePreviewStage();
      });
    });

    const createDz = $('#create-dropzone');
    createDz.addEventListener('click', () => $('#create-file-input').click());
    createDz.addEventListener('dragover', (e) => { e.preventDefault(); createDz.classList.add('dragover'); });
    createDz.addEventListener('dragleave', () => createDz.classList.remove('dragover'));
    createDz.addEventListener('drop', (e) => {
      e.preventDefault();
      createDz.classList.remove('dragover');
      if (e.dataTransfer.files?.[0]) handleCreateFile(e.dataTransfer.files[0]);
    });
    $('#create-file-input').addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleCreateFile(e.target.files[0]);
    });
    $('#btn-clear-upload').addEventListener('click', clearCreateUpload);

    $('#btn-use-active-photo').addEventListener('click', () => {
      const char = getActiveCharacter();
      if (!char) return;
      const src = getCharPrimaryPhoto(char);
      if (state.create.uploadIsVideo && state.create.uploadDataUrl.startsWith('blob:')) {
        URL.revokeObjectURL(state.create.uploadDataUrl);
      }
      state.create.uploadIsVideo = false;
      state.create.uploadDataUrl = src;
      state.create.uploadThumb = src;
      state.create.uploadName = `${char.name.toLowerCase()}-activa.jpg`;
      $('#create-dropzone').classList.add('hidden');
      $('#create-upload-preview').classList.remove('hidden');
      $('#create-preview-video').classList.add('hidden');
      $('#create-preview-img').classList.remove('hidden');
      $('#create-preview-img').src = src;
      $('#create-file-name').textContent = state.create.uploadName;
      $('#create-file-meta').textContent = 'Foto del personaje activo';
      updateCreatePreviewStage();
      toast(`Usando foto de «${char.name}».`);
    });

    $('#btn-generate').addEventListener('click', handleGenerateClick);

    // Batch screen controls
    const batchDz = $('#batch-dropzone');
    batchDz.addEventListener('click', () => $('#batch-file-input').click());
    batchDz.addEventListener('dragover', (e) => { e.preventDefault(); batchDz.classList.add('dragover'); });
    batchDz.addEventListener('dragleave', () => batchDz.classList.remove('dragover'));
    batchDz.addEventListener('drop', (e) => {
      e.preventDefault();
      batchDz.classList.remove('dragover');
      addBatchFiles(e.dataTransfer.files);
    });
    $('#batch-file-input').addEventListener('change', (e) => {
      addBatchFiles(e.target.files);
      e.target.value = '';
    });
    $('#batch-queue').addEventListener('input', (e) => {
      const id = e.target.dataset.batchPrompt;
      if (!id) return;
      const item = state.batch.items.find((x) => x.id === id);
      if (item) item.prompt = e.target.value;
    });
    $$('#batch-duration-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('#batch-duration-chips .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.batch.duration = Number(chip.dataset.duration);
      });
    });
    $$('#batch-ratio-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('#batch-ratio-chips .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.batch.ratio = chip.dataset.ratio;
      });
    });
    $('#btn-batch-add-samples').addEventListener('click', addSampleImagesToBatch);
    $('#btn-batch-clear').addEventListener('click', () => {
      state.batch.items = [];
      renderBatchQueue();
    });
    $('#btn-batch-run').addEventListener('click', runBatchQueue);

    // Jobs screen filters & modal buttons
    $$('#jobs-status-filters .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('#jobs-status-filters .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.jobsFilter = chip.dataset.filter;
        renderJobs();
      });
    });

    $('#btn-clear-completed').addEventListener('click', async () => {
      const toDelete = state.jobs.filter((j) => j.status === 'completado');
      if (!toDelete.length) return;
      for (const j of toDelete) {
        await BluDB.deleteJob(j.id);
      }
      state.jobs = state.jobs.filter((j) => j.status !== 'completado');
      syncGlobalChrome();
      renderJobs();
      renderHome();
      toast(`${toDelete.length} trabajos completados eliminados.`, 'warn');
    });

    $('#modal-job-download').addEventListener('click', () => {
      const job = state.jobs.find((j) => j.id === state.previewJobId);
      downloadJob(job);
    });

    $('#modal-job-duplicate').addEventListener('click', () => {
      const job = state.jobs.find((j) => j.id === state.previewJobId);
      if (!job) return;
      closeModal('modal-job');
      setCreateMode(job.mode);
      $('#create-prompt').value = job.prompt || '';
      $('#create-negative').value = job.negativePrompt || '';
      if (job.characterId && state.characters.some((c) => c.id === job.characterId)) {
        $('#create-char-select').value = job.characterId;
      }
      if (job.aspectRatio) {
        state.create.ratio = job.aspectRatio;
        $$('#ratio-chips .chip').forEach((c) => c.classList.toggle('active', c.dataset.ratio === job.aspectRatio));
      }
      if (job.duration) {
        state.create.duration = job.duration;
        $$('#duration-chips .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.duration) === job.duration));
      }
      updateCreatePreviewStage();
      navigate('crear');
      toast('Parámetros copiados a Crear.');
    });

    // Engine controls
    $('#btn-engine-toggle').addEventListener('click', toggleEngineConnection);
    $('#btn-engine-ping').addEventListener('click', async () => {
      const t0 = performance.now();
      try { await engineFetch('/health', null, 30000);
        state.engine.lastPing = Math.round(performance.now() - t0);
        addEngineLog(`Ping real al motor: ${state.engine.lastPing} ms.`, 'ok');
        toast(`Latencia real: ${state.engine.lastPing} ms`);
      } catch (err) { addEngineLog(`Ping falló: ${err.message}`, 'warn'); toast('El motor no responde.', 'warn'); }
      renderEngine();
    });

    $('#switch-drive-auto').addEventListener('click', () => {
      state.engine.config.autoDriveBackup = !state.engine.config.autoDriveBackup;
      renderEngine();
    });
    $('#switch-mobile-opt').addEventListener('click', () => {
      state.engine.config.mobileOptimize = !state.engine.config.mobileOptimize;
      renderEngine();
    });

    $('#btn-engine-save').addEventListener('click', () => {
      state.engine.config.gpuProfile = $('#engine-gpu-select').value;
      state.engine.config.endpoint = $('#engine-endpoint').value.trim().replace(/\/$/, '');
      state.engine.config.token = ($('#engine-token')?.value || '').trim();
      state.engine.config.workflow = $('#engine-workflow').value;
      BluDB.setEngineConfig(state.engine.config);
      addEngineLog(`Configuración guardada localmente (${state.engine.config.workflow}).`, 'ok');
      renderEngine();
      toast('Configuración del motor guardada.');
    });

    $('#btn-clear-logs').addEventListener('click', () => {
      state.engine.logs = [];
      BluDB.setEngineLogs([]);
      renderEngineLogs();
    });

    window.addEventListener('hashchange', () => {
      const h = location.hash.replace('#', '');
      if (ROUTE_TITLES[h] && h !== state.route) navigate(h, false);
    });
  }

  /* ---------------- Init ---------------- */

  async function init() {
    await BluDB.seedIfNeeded();
    state.characters = await BluDB.getCharacters();
    state.jobs = await BluDB.getJobs();
    state.activeCharId = BluDB.getActiveCharId() || state.characters[0]?.id || '';
    state.engine.config = BluDB.getEngineConfig();
    state.engine.logs = BluDB.getEngineLogs();

    if (!state.engine.logs.length) {
      addEngineLog('Blu Studio iniciado en modo local simulado (sin backend).', 'sim');
      addEngineLog('Almacenamiento IndexedDB listo para personajes y trabajos.', 'ok');
    }

    bindEvents();
    setupPWA();
    syncGlobalChrome();
    setCreateMode('animar');
    renderBatchQueue();
    renderHome();
    renderCharacters();
    renderJobs();
    renderEngine();

    const initialHash = location.hash.replace('#', '');
    if (ROUTE_TITLES[initialHash]) {
      navigate(initialHash, false);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
