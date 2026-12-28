/* Blu Studio — Capa de almacenamiento local (IndexedDB + localStorage) */
window.BluDB = (() => {
  const DB_NAME = 'blu_studio_db';
  const DB_VERSION = 1;
  const STORES = {
    characters: 'characters',
    jobs: 'jobs'
  };

  const LS_KEYS = {
    activeCharId: 'blu_studio_active_char_id',
    engineConfig: 'blu_studio_engine_config',
    engineLogs: 'blu_studio_engine_logs',
    seeded: 'blu_studio_seeded_v1'
  };

  let dbPromise = null;
  let memoryFallback = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB no disponible'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORES.characters)) {
          db.createObjectStore(STORES.characters, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.jobs)) {
          const jobStore = db.createObjectStore(STORES.jobs, { keyPath: 'id' });
          jobStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB'));
    }).catch(() => {
      // Safe fallback to memory if browser blocks IndexedDB (e.g., restricted private context)
      if (!memoryFallback) {
        memoryFallback = { characters: [], jobs: [] };
      }
      return null;
    });
    return dbPromise;
  }

  function txOp(storeName, mode, operation) {
    return openDB().then((db) => {
      if (!db) {
        const arr = memoryFallback[storeName];
        return operation(null, arr);
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = operation(store, null);
        if (req && typeof req.onsuccess !== 'undefined') {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        } else {
          tx.oncomplete = () => resolve(req);
          tx.onerror = () => reject(tx.error);
        }
      });
    });
  }

  async function getAll(storeName) {
    return txOp(storeName, 'readonly', (store, arr) => {
      if (store) return store.getAll();
      return [...arr];
    });
  }

  async function put(storeName, item) {
    return txOp(storeName, 'readwrite', (store, arr) => {
      if (store) return store.put(item);
      const idx = arr.findIndex((x) => x.id === item.id);
      if (idx >= 0) arr[idx] = item;
      else arr.push(item);
      return item.id;
    });
  }

  async function remove(storeName, id) {
    return txOp(storeName, 'readwrite', (store, arr) => {
      if (store) return store.delete(id);
      const idx = arr.findIndex((x) => x.id === id);
      if (idx >= 0) arr.splice(idx, 1);
      return true;
    });
  }

  function getActiveCharId() {
    try {
      return localStorage.getItem(LS_KEYS.activeCharId) || '';
    } catch {
      return '';
    }
  }

  function setActiveCharId(id) {
    try {
      localStorage.setItem(LS_KEYS.activeCharId, id || '');
    } catch {
      /* noop */
    }
  }

  function getEngineConfig() {
    const defaults = {
      gpuProfile: 'NVIDIA L4 · 24 GB',
      endpoint: '',
      workflow: 'wan2.1-i2v-9x16',
      autoDriveBackup: false,
      mobileOptimize: true
    };
    try {
      const raw = localStorage.getItem(LS_KEYS.engineConfig);
      return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
    } catch {
      return defaults;
    }
  }

  function setEngineConfig(cfg) {
    try {
      localStorage.setItem(LS_KEYS.engineConfig, JSON.stringify(cfg));
    } catch {
      /* noop */
    }
  }

  function getEngineLogs() {
    try {
      const raw = localStorage.getItem(LS_KEYS.engineLogs);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function setEngineLogs(logs) {
    try {
      localStorage.setItem(LS_KEYS.engineLogs, JSON.stringify(logs.slice(-60)));
    } catch {
      /* noop */
    }
  }

  async function seedIfNeeded() {
    const chars = await getAll(STORES.characters);
    const jobs = await getAll(STORES.jobs);
    const alreadySeeded = (() => {
      try { return localStorage.getItem(LS_KEYS.seeded) === '1'; } catch { return false; }
    })();

    if (!alreadySeeded && chars.length === 0) {
      const now = Date.now();
      const bluProfile = {
        id: 'char_blu_default',
        name: 'Blu',
        role: 'Modelo principal · Editorial',
        triggerWord: 'blu_avatar',
        notes: 'Cabello bob oscuro con reflejos turquesa, chaqueta minimalista negra mate, iluminación lateral fría de estudio.',
        photos: [
          { id: 'ph_blu_1', name: 'blu-frontal.jpg', dataUrl: './assets/blu-1.jpg', addedAt: now - 3600000 },
          { id: 'ph_blu_2', name: 'blu-tres-cuartos.jpg', dataUrl: './assets/blu-2.jpg', addedAt: now - 3500000 }
        ],
        createdAt: now - 3600000,
        updatedAt: now - 3500000
      };

      const kaiProfile = {
        id: 'char_kai_sample',
        name: 'Kai',
        role: 'Avatar secundario · Urbano',
        triggerWord: 'kai_avatar',
        notes: 'Estilo natural de estudio oscuro, sobrecamisa carbón y contorno suave en tono turquesa.',
        photos: [
          { id: 'ph_kai_1', name: 'kai-retrato.jpg', dataUrl: './assets/kai-1.jpg', addedAt: now - 3200000 }
        ],
        createdAt: now - 3200000,
        updatedAt: now - 3200000
      };

      await put(STORES.characters, bluProfile);
      await put(STORES.characters, kaiProfile);
      setActiveCharId(bluProfile.id);

      if (jobs.length === 0) {
        const sampleJobs = [
          {
            id: 'job_sample_1',
            mode: 'animar',
            modeLabel: 'Animar imagen',
            characterId: bluProfile.id,
            characterName: 'Blu',
            prompt: 'Blu gira suavemente hacia la cámara con luz turquesa cinematográfica lateral y parpadeo natural.',
            negativePrompt: 'borroso, deformación',
            duration: 5,
            aspectRatio: '9:16',
            status: 'completado',
            progress: 100,
            stepLabel: 'Completado (muestra local)',
            inputFileName: 'blu-frontal.jpg',
            inputThumb: './assets/blu-1.jpg',
            outputDataUrl: './assets/blu-1.jpg',
            outputMime: 'image/jpeg',
            outputExt: 'jpg',
            isVideo: false,
            isSample: true,
            seed: 482910,
            sizeBytes: 53248,
            driveBackup: 'pending',
            createdAt: now - 2400000,
            completedAt: now - 2394000
          },
          {
            id: 'job_sample_2',
            mode: 'imagen',
            modeLabel: 'Generar imágenes',
            characterId: bluProfile.id,
            characterName: 'Blu',
            prompt: 'Retrato editorial tres cuartos en estudio oscuro minimalista con reflejo teal.',
            negativePrompt: 'texto, marca de agua',
            duration: 0,
            aspectRatio: '9:16',
            status: 'completado',
            progress: 100,
            stepLabel: 'Completado (muestra local)',
            inputFileName: 'blu-tres-cuartos.jpg',
            inputThumb: './assets/blu-2.jpg',
            outputDataUrl: './assets/blu-2.jpg',
            outputMime: 'image/jpeg',
            outputExt: 'jpg',
            isVideo: false,
            isSample: true,
            seed: 719344,
            sizeBytes: 58368,
            driveBackup: 'pending',
            createdAt: now - 1800000,
            completedAt: now - 1796000
          }
        ];
        for (const j of sampleJobs) {
          await put(STORES.jobs, j);
        }
      }

      try { localStorage.setItem(LS_KEYS.seeded, '1'); } catch { /* noop */ }
    }
  }

  return {
    STORES,
    getCharacters: async () => {
      const list = await getAll(STORES.characters);
      return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },
    saveCharacter: (char) => put(STORES.characters, char),
    deleteCharacter: (id) => remove(STORES.characters, id),

    getJobs: async () => {
      const list = await getAll(STORES.jobs);
      return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    },
    saveJob: (job) => put(STORES.jobs, job),
    deleteJob: (id) => remove(STORES.jobs, id),

    getActiveCharId,
    setActiveCharId,
    getEngineConfig,
    setEngineConfig,
    getEngineLogs,
    setEngineLogs,
    seedIfNeeded,
    isFallback: async () => !(await openDB())
  };
})();
