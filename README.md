<p align="center"><img src=".github/logo/vaulta-icon.png" width="72" alt="Vaulta" /></p>

# Vaulta

App de fotos privadas para Android: tu propia nube de fotos, con búsqueda por rostro y sin depender de Google Fotos o iCloud.

<table align="center">
  <tr>
    <td align="center">
      <img src=".github/screenshots/fotos.png" width="220" alt="Galería principal con recuerdos" /><br/>
      <sub><b>Fotos</b></sub>
    </td>
    <td align="center">
      <img src=".github/screenshots/albumes.png" width="220" alt="Álbumes y caja fuerte" /><br/>
      <sub><b>Álbumes</b></sub>
    </td>
    <td align="center">
      <img src=".github/screenshots/personas.png" width="220" alt="Reconocimiento facial" /><br/>
      <sub><b>Personas</b></sub>
    </td>
  </tr>
</table>

## Por qué existe

Subir tus fotos a la nube de alguien más significa aceptar sus términos, su compresión, y que algún día decidan cambiar el plan gratuito. Vaulta es una app de fotos privada, autoalojada: tú controlas dónde viven tus fotos y quién puede verlas — incluyendo un álbum "Caja Fuerte" protegido con PIN/biometría para lo que de verdad quieres mantener aparte.

## Features

- 🖼️ Galería con scroll infinito, "Recuerdos" (fotos de este día en años anteriores) y favoritos
- 📁 Álbumes personalizados + **Caja Fuerte** protegida con PIN/biometría
- 👤 Reconocimiento facial — agrupa fotos por persona automáticamente
- 🔍 Detección de duplicados
- 📤 Exportar fotos/álbumes por email (ZIP)
- 🔄 Sincronización automática y subida en segundo plano
- 🌗 Modo oscuro/claro

## Stack

React Native · TypeScript · React Navigation

> API en NestJS + Cloudflare R2: **[vaulta_backend](https://github.com/Hector0122/vaulta_backend)**

## Descargar

En **[Releases](../../releases)**, cada versión trae:

- `app-release.apk` → Android.
- `vaulta_<versión>_amd64.deb` → Linux: `sudo apt install ./vaulta_*.deb` (queda en el menú como "Vaulta"). Trae **Caras** (revisar y nombrar en bloque, personas, unir, "buscar más"), hace ahí el **escaneo de caras** que antes hacía el servidor, y sube sola lo que metas en la **carpeta de Vaulta** que elijas. Al abrirla avisa *Hay una versión nueva* → **Actualizar** baja el `.deb`, lo instala (pide tu contraseña) y se reinicia.
- `Vaulta-<versión>.AppImage` → Linux sin instalar (al actualizar abre la página de la versión).

Para sacar una versión: `git tag vX.Y.Z && git push origin vX.Y.Z` (siempre `X.Y.Z`, tres números). GitHub Actions arma la APK, crea el release y luego le sube el `.deb` y el AppImage (código en [`desktop/`](desktop/)).

## Licencia

MIT — ver [LICENSE](LICENSE)
