# Forma3D — Estudio de Escritorio para Impresión 3D con IA

**Forma3D** es una aplicación de escritorio para Windows diseñada para crear, reparar y exportar archivos listos para impresión 3D (**`.3mf`**, **`.stl`** binario y **`.obj`**) a partir de **prompts de texto** o **imágenes**.

---

## Características principales

- **Modo Técnico / CAD Paramétrico (Medidas exactas en mm):**
  - Generación de piezas funcionales mediante **Gemini**, **OpenAI** o **Claude** compiladas localmente con **Manifold-3D (WASM)** (sólidos 100% cerrados / *watertight* garantizados).
  - **Sliders en vivo** para ajustar dimensiones en milímetros sin volver a consumir tokens de IA.
  - **6 plantillas paramétricas offline** listas para imprimir desde el primer minuto (Caja con tapa a presión, Soporte en L reforzado, Soporte de celular ergonómico, Organizador modular, Adaptador de tubo, Gancho de pared).
- **Modo Orgánico (Imagen → 3D y Texto → 3D):**
  - Integración directa con **fal.ai** (Hunyuan3D v2, TRELLIS, TripoSR), **Meshy API** y **Tripo3D API**.
  - Importación local de modelos `.glb`, `.gltf`, `.obj` y `.stl` con normalización automática a milímetros y eje Z hacia arriba.
- **Taller Print-Ready (Preparación para Slicer):**
  - Visor 3D en tiempo real con **cama de impresión a escala real** (Bambu Lab A1/P1/X1, A1 Mini, Ender 3, Prusa MK4 o personalizada).
  - Diagnóstico automático: verificación *watertight*, volumen (`cm³`), triángulos, estimación de peso y costo en filamento (**PLA / PETG / ABS / TPU**).
  - **Mapa de calor de voladizos (*overhangs* > 45°)** para identificar zonas que requieren soportes.
  - Herramientas de cama: **Reparar malla**, **Apoyar en Z=0**, **Centrar XY**, rotaciones rápidas de 90°, **escala exacta en mm**, **corte plano de base** (*Plane Cut*) y **base/pedestal sólido** (+4 mm).
  - Exportación a **`.3MF`** (especificación 3MF Core en milímetros) y **`.STL`** binario, con apertura directa en tu slicer predeterminado de Windows (Bambu Studio, OrcaSlicer, PrusaSlicer o Cura).
- **Seguridad y privacidad:**
  - Tus API keys se guardan cifradas localmente usando `safeStorage` (DPAPI de Windows) y las peticiones salen directo desde tu PC hacia el proveedor elegido.

---

## Cómo descargar el instalador de Windows (`.exe`)

Cada vez que se actualiza `main` (o se crea un tag `v*`), GitHub Actions compila automáticamente:
1. **`Forma3D-1.0.0-Setup-x64.exe`** — Instalador clásico de Windows (con acceso directo en Escritorio y Menú Inicio).
2. **`Forma3D-1.0.0-Portable-x64.exe`** — Versión portable (ejecutar directo sin instalar).

Podés descargarlos desde la pestaña **Actions → Build Forma3D Windows (.exe)** (o desde **Releases** si se creó un tag).

---

## Desarrollo local

```bash
npm install
npm test            # Ejecuta pruebas unitarias del motor CAD, reparador y exportadores STL/3MF
npm run dev         # Abre la interfaz en modo web (http://localhost:5173)
npm run dev:electron # Abre la app completa de escritorio en Electron
npm run dist:win    # Genera el instalador .exe y portable en ./release/ (en Windows)
```
