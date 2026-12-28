/* Blu Studio — Simulador local de generación con Canvas + MediaRecorder */
window.BluSimulator = (() => {
  const DIMENSIONS = {
    '9:16': { w: 540, h: 960 },
    '1:1': { w: 720, h: 720 },
    '16:9': { w: 960, h: 540 }
  };

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No se pudo cargar la imagen base'));
      img.src = src;
    });
  }

  function drawCover(ctx, img, w, h, zoom = 1, panX = 0, panY = 0) {
    const imgRatio = img.width / img.height;
    const canvasRatio = w / h;
    let drawW, drawH;
    if (imgRatio > canvasRatio) {
      drawH = h * zoom;
      drawW = drawH * imgRatio;
    } else {
      drawW = w * zoom;
      drawH = drawW / imgRatio;
    }
    const dx = (w - drawW) / 2 + panX;
    const dy = (h - drawH) * 0.34 + panY; // Bias slightly toward face/eyes
    ctx.drawImage(img, dx, dy, drawW, drawH);
  }

  function drawCinematicOverlay(ctx, w, h, opts, t = 0.5) {
    // Subtle dark slate + turquoise studio grading
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(9, 18, 22, 0.24)');
    grad.addColorStop(0.55, 'rgba(13, 148, 136, 0.08)');
    grad.addColorStop(1, 'rgba(6, 12, 16, 0.48)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Soft turquoise light sweep
    const sweepX = -w * 0.4 + t * (w * 1.8);
    const sweep = ctx.createRadialGradient(sweepX, h * 0.28, 10, sweepX, h * 0.28, w * 0.65);
    sweep.addColorStop(0, 'rgba(45, 212, 191, 0.20)');
    sweep.addColorStop(1, 'rgba(45, 212, 191, 0)');
    ctx.fillStyle = sweep;
    ctx.fillRect(0, 0, w, h);

    // Bottom vignette for readable badge
    const bottomGrad = ctx.createLinearGradient(0, h * 0.72, 0, h);
    bottomGrad.addColorStop(0, 'rgba(6, 10, 13, 0)');
    bottomGrad.addColorStop(1, 'rgba(6, 10, 13, 0.82)');
    ctx.fillStyle = bottomGrad;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);

    // Top-left simulated stamp
    const pad = Math.round(w * 0.045);
    const pillH = Math.max(26, Math.round(h * 0.032));
    ctx.save();
    ctx.font = `600 ${Math.max(11, Math.round(w * 0.024))}px Inter, sans-serif`;
    const stampText = 'BLU STUDIO · SIMULADO';
    const textW = ctx.measureText(stampText).width;
    ctx.fillStyle = 'rgba(9, 13, 16, 0.72)';
    roundRect(ctx, pad, pad, textW + 22, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#2dd4bf';
    ctx.textBaseline = 'middle';
    ctx.fillText(stampText, pad + 11, pad + pillH / 2 + 0.5);

    // Bottom metadata
    const labelSize = Math.max(13, Math.round(w * 0.029));
    ctx.font = `700 ${labelSize}px "Plus Jakarta Sans", Inter, sans-serif`;
    ctx.fillStyle = '#f1f7fa';
    const title = `${opts.modeLabel} · ${opts.characterName || 'Blu'}`;
    ctx.fillText(title, pad, h - pad - labelSize * 1.15);

    const subSize = Math.max(10, Math.round(w * 0.022));
    ctx.font = `500 ${subSize}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#9fb8c2';
    const timecode = opts.isVideo
      ? `${opts.aspectRatio} · ${((t * opts.duration)).toFixed(1)}s / ${opts.duration}.0s · seed ${opts.seed}`
      : `${opts.aspectRatio} · PNG · seed ${opts.seed}`;
    ctx.fillText(timecode, pad, h - pad);

    // Subtle thin progress line at very bottom for videos
    if (opts.isVideo) {
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(pad, h - Math.round(pad * 0.48), w - pad * 2, 3);
      ctx.fillStyle = '#2dd4bf';
      ctx.fillRect(pad, h - Math.round(pad * 0.48), (w - pad * 2) * Math.max(0.02, t), 3);
    }
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function pickWebmMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    const candidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    for (const type of candidates) {
      if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type)) {
        return type;
      }
    }
    return null;
  }

  async function renderStillPng(img, opts, variantIndex = 0) {
    const dim = DIMENSIONS[opts.aspectRatio] || DIMENSIONS['9:16'];
    const canvas = document.createElement('canvas');
    canvas.width = dim.w;
    canvas.height = dim.h;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#090d10';
    ctx.fillRect(0, 0, dim.w, dim.h);

    const zoom = 1.03 + (variantIndex % 4) * 0.04;
    const panX = ((variantIndex % 3) - 1) * dim.w * 0.025;
    if (img) {
      drawCover(ctx, img, dim.w, dim.h, zoom, panX, 0);
    } else {
      const bg = ctx.createLinearGradient(0, 0, dim.w, dim.h);
      bg.addColorStop(0, '#0a1418');
      bg.addColorStop(1, '#0d2626');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, dim.w, dim.h);
    }

    drawCinematicOverlay(ctx, dim.w, dim.h, { ...opts, isVideo: false }, 0.3 + variantIndex * 0.2);

    const dataUrl = canvas.toDataURL('image/png', 0.92);
    const sizeBytes = Math.round((dataUrl.length * 3) / 4);
    return {
      dataUrl,
      mime: 'image/png',
      ext: 'png',
      isVideo: false,
      sizeBytes
    };
  }

  async function renderAnimatedWebm(img, opts) {
    const mime = pickWebmMime();
    const dim = DIMENSIONS[opts.aspectRatio] || DIMENSIONS['9:16'];
    const canvas = document.createElement('canvas');
    canvas.width = dim.w;
    canvas.height = dim.h;
    const ctx = canvas.getContext('2d');

    if (!mime || !canvas.captureStream) {
      // Fallback to crisp still PNG if browser does not support WebM recording
      return renderStillPng(img, opts, 0);
    }

    const recordMs = 2200; // Quick local simulation clip length representing the target duration
    const fps = 24;
    const stream = canvas.captureStream(fps);
    const chunks = [];
    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 1400000
    });

    const resultPromise = new Promise((resolve, reject) => {
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = (ev) => reject(ev.error || new Error('Error de grabación'));
      recorder.onstop = async () => {
        try {
          const blob = new Blob(chunks, { type: 'video/webm' });
          if (blob.size < 1000) {
            resolve(await renderStillPng(img, opts, 0));
            return;
          }
          const dataUrl = await blobToDataUrl(blob);
          resolve({
            dataUrl,
            mime: 'video/webm',
            ext: 'webm',
            isVideo: true,
            sizeBytes: blob.size
          });
        } catch (err) {
          reject(err);
        }
      };
    });

    recorder.start(100);
    const startTime = performance.now();

    await new Promise((done) => {
      function tick(now) {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / recordMs);
        ctx.fillStyle = '#090d10';
        ctx.fillRect(0, 0, dim.w, dim.h);

        // Smooth Ken Burns zoom & gentle lateral drift
        const zoom = 1.02 + Math.sin(t * Math.PI) * 0.08 + t * 0.05;
        const panX = Math.sin(t * Math.PI * 2) * (dim.w * 0.022);
        const panY = Math.cos(t * Math.PI) * (dim.h * 0.012);

        if (img) {
          drawCover(ctx, img, dim.w, dim.h, zoom, panX, panY);
        } else {
          const bg = ctx.createLinearGradient(0, 0, dim.w, dim.h);
          bg.addColorStop(0, '#091115');
          bg.addColorStop(0.5, '#0f292a');
          bg.addColorStop(1, '#091216');
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, dim.w, dim.h);
        }

        drawCinematicOverlay(ctx, dim.w, dim.h, { ...opts, isVideo: true }, t);

        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          done();
        }
      }
      requestAnimationFrame(tick);
    });

    recorder.stop();
    stream.getTracks().forEach((tr) => tr.stop());
    return resultPromise;
  }

  /**
   * Simula una generación completa en el navegador con pasos realistas.
   */
  async function runSimulatedJob(job, baseImageSrc, onProgress) {
    const steps = job.mode === 'imagen'
      ? [
          { p: 18, label: 'Preparando perfil de personaje...' },
          { p: 46, label: 'Codificando prompt (simulado)...' },
          { p: 76, label: 'Simulando difusión de imagen...' },
          { p: 92, label: 'Exportando PNG local...' }
        ]
      : [
          { p: 15, label: 'Preparando referencias...' },
          { p: 38, label: `Cargando modelo ${job.characterName}...` },
          { p: 66, label: 'Simulando Wan 2.1 (local)...' },
          { p: 88, label: 'Renderizando clip WebM...' }
        ];

    for (const s of steps) {
      if (onProgress) onProgress(s.p, s.label);
      await sleep(job.fastMode ? 240 : 480);
    }

    let img = null;
    try {
      img = await loadImage(baseImageSrc || './assets/studio-hero.jpg');
    } catch {
      try {
        img = await loadImage('./assets/blu-1.jpg');
      } catch {
        img = null;
      }
    }

    const opts = {
      modeLabel: job.modeLabel,
      characterName: job.characterName,
      aspectRatio: job.aspectRatio || '9:16',
      duration: job.duration || 5,
      seed: job.seed || Math.floor(100000 + Math.random() * 899999)
    };

    const output = job.mode === 'imagen'
      ? await renderStillPng(img, opts, job.variantIndex || 0)
      : await renderAnimatedWebm(img, opts);

    if (onProgress) onProgress(100, 'Completado (simulado)');
    return output;
  }

  return {
    runSimulatedJob
  };
})();
