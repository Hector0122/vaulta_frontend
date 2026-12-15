# Vaulta — Escritorio

App de Electron (Linux) que usa la misma API que el celular. Hoy:

- **Caras**: revisar caras sin nombre en bloque, personas, renombrar/unir, "buscar más".
- **Escaneo de caras**: la detección (TensorFlow.js) corre aquí y no en el servidor. Una ventana oculta
  (`scanner.html`) pide las fotos pendientes (`GET /faces/pending`), detecta con la GPU (WebGL) y manda los
  resultados (`POST /faces/ingest`). Empieza sola al abrir la app y revisa cada 10 minutos. Los modelos están en
  `src/renderer/public/models` (los mismos de `backend/models/face-api`) y los parámetros en
  `src/renderer/src/scanner.ts` deben seguir iguales a los de `backend/src/faces/face-detect.mjs`.
- **Carpeta de Vaulta**: eliges una carpeta y las fotos y videos que metas ahí se suben solos (`src/main/uploader.ts`).
  Es de un solo sentido (laptop → nube): lo que ya estaba en la carpeta al elegirla no se sube, y borrar un
  archivo aquí no borra nada en la nube.

```sh
pnpm install
pnpm dev            # desarrollo
pnpm test           # pruebas
pnpm build:linux    # dist/vaulta_<versión>_amd64.deb y Vaulta-<versión>.AppImage
```

Versiones: no se cambia `version` a mano; el job `deb` de `../.github/workflows/release.yml` la toma del tag
(igual que la APK) y sube los instaladores al mismo release. La app instalada busca `vaulta_*_amd64.deb` en el
último release de este repo para actualizarse.

- Habla con producción; para otro backend: `VAULTA_API_URL=http://localhost:3000 pnpm dev`.
- La sesión se guarda cifrada con el almacén del sistema (safeStorage) en el directorio de datos de la app.
- "Cerrar sesión" solo borra la sesión local: `/auth/logout` borraría el único refresh token del
  usuario y sacaría también al celular.
