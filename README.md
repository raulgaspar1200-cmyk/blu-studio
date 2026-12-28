# Blu Studio (PWA)

Aplicación web progresiva (PWA) en español con diseño oscuro y acentos turquesa, responsive para móvil y escritorio, **100 % local** (sin cuentas, sin pagos y sin backend remoto por ahora).

## Pantallas incluidas
- **Inicio (`#inicio`)**: acceso directo a los 4 modos (`Reemplazar personaje en video`, `Animar imagen`, `Texto a video`, `Generar imágenes`), modelo activa y trabajos recientes.
- **Personajes (`#personajes`)**: perfiles de Blu y otros avatares guardados en **IndexedDB + `localStorage`**, carga múltiple de fotos y selector de modelo activa (siempre fijada arriba).
- **Crear (`#crear`)**: carga de foto o video (con captura real de fotograma en videos), prompt de movimiento, duración (`3–10 s`), formato `9:16` por defecto (`1:1` y `16:9` opcionales), vista previa en vivo y generación simulada local que produce archivos `.webm` o `.png` descargables desde Canvas / `MediaRecorder`.
- **Modo lote (`#lote`)**: carga múltiple de imágenes, prompt global o individual y procesamiento en tanda hacia Trabajos.
- **Trabajos (`#trabajos`)**: filtros (`Todos`, `Completados`, `En proceso`, `Drive pendiente`), barra de progreso en vivo, vista previa ampliada, descarga local, duplicar a Crear y respaldo en Google Drive marcado como **pendiente / simulado**.
- **Motor (`#motor`)**: estado Colab/GPU simulado, conectar/desconectar, métricas simuladas, consola de eventos `[SIMULACIÓN]` y configuración local prevista para conectar **ComfyUI / Wan** después.

## Qué es real vs. qué es simulado
- **Real (funciona en tu navegador)**: navegación SPA responsive, subida y vista previa de fotos/videos, persistencia en `IndexedDB` y `localStorage`, captura de fotograma de video, generación de archivos `.webm` / `.png` de prueba en Canvas/`MediaRecorder`, descarga local de resultados, caché offline (`sw.js`), `manifest.webmanifest`, iconos PNG y botón «Instalar app» (`beforeinstallprompt`).
- **Simulado (sin backend real todavía)**: generación IA/Wan de video e imagen, respaldo en Google Drive y conexión Colab/GPU con ComfyUI/Wan.

## Cómo abrir y probar localmente en tu equipo
Como el Service Worker y `beforeinstallprompt` requieren `http://localhost` o `https://`, sirve la carpeta `blu-studio`:

```bash
cd blu-studio
python3 -m http.server 8080
```

O con Node.js:

```bash
npx serve blu-studio -l 8080
```

Luego abre `http://localhost:8080` en Chrome o Edge.

> **Nota para instalar en el teléfono:** los navegadores móviles exigen **HTTPS** (no solo IP local HTTP) para habilitar el Service Worker y la instalación PWA completa (`beforeinstallprompt` / Añadir a pantalla de inicio con modo standalone). Esta versión no se ha publicado ni desplegado: publicar en HTTPS queda como decisión pendiente de Alberto.
