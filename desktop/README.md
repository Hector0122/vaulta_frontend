# Vaulta — Escritorio

App de Electron (Linux) que usa la misma API que el celular. Hoy: iniciar sesión y **Caras**
(revisar caras sin nombre en bloque, personas, renombrar/unir, "buscar más").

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
