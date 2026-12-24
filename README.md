# Guía de Alojamientos — Tucumán Sur

Aplicación web **100% estática** (`HTML + CSS + JavaScript`), *mobile-first*, sin dependencias de servidor propio, diseñada para publicarse en **GitHub Pages** (`https://alojamientos-tucumansur.github.io/`) utilizando **Supabase** (PostgreSQL + RLS + Storage + Auth) y **Leaflet**.

> **Aviso:** Guía Comunitaria Informativa Independiente — Espacio colaborativo entre vecinos de Monteros, Capitán Cáceres, Concepción y alrededores. Sin vínculo comercial, intermediación ni afiliación institucional.

---

## Estructura de Archivos (lista para la raíz del repositorio GitHub Pages)

- `index.html` — Vista pública en pantalla dividida (Filtros + Tarjetas + Mapa interactivo Leaflet + Modal *"Publicar mi alquiler"* sin registro + Cartel antifraude).
- `styles.css` — Hoja de estilos responsiva *mobile-first* con pestañas táctiles inferiores y filtros colapsables en celular.
- `app.js` — Cliente Supabase (`Publishable Key`), filtros combinados, ordenamiento por cercanía al punto de referencia **INSTRIPEPI**, capa opcional de orientación **"Zonas habituales"** (`fetch('./zonas_referencia.json')`), compresión de fotos en el navegador con `<canvas>` (máx. ~250 KB por imagen) y subida al bucket `fotos-alojamientos`.
- `zonas_referencia.json` — Centroides anónimos de barrios y localidades habituales de alquiler (capa visual orientativa activable/desactivable en el mapa).
- `admin.html` — Panel de moderación protegido con **Supabase Auth** (email y contraseña): visualiza el `dato_verificacion_privado` y permite **Aprobar**, marcar **Verificado**, **Pausar** o **Eliminar** en un clic.
- `.nojekyll` — Desactiva el procesado Jekyll en GitHub Pages para servir los archivos estáticos de inmediato.

---

## Publicación en GitHub Pages (`alojamientos-tucumansur.github.io`)

1. Creá el repositorio público `alojamientos-tucumansur.github.io` (en la cuenta/organización `alojamientos-tucumansur`, o bajo un repositorio de proyecto).
2. Subí los archivos públicos de esta carpeta (`index.html`, `styles.css`, `app.js`, `zonas_referencia.json`, `admin.html`, `.nojekyll`) a la **raíz** de la rama `main`.
3. En GitHub, entrá a **Settings → Pages**:
   - En **Source**, elegí **Deploy from a branch**.
   - Seleccioná la rama **`main`** y carpeta **`/ (root)`**, y hacé clic en **Save**.
4. Quedará publicada en:
   - Vista pública: `https://alojamientos-tucumansur.github.io/`
   - Panel administrador: `https://alojamientos-tucumansur.github.io/admin.html`

---

## Verificación de Políticas RLS y Storage en Supabase

Si necesitás revisar que las políticas de seguridad en **Supabase → SQL Editor** estén completas (para que el público nunca lea `dato_verificacion_privado` de pendientes, pueda enviar avisos como `pendiente` y subir fotos, y solo el usuario autenticado administre):

```sql
-- 1. Asegurar RLS activo en la tabla alojamientos
ALTER TABLE public.alojamientos ENABLE ROW LEVEL SECURITY;

-- Lectura pública únicamente de alojamientos aprobados
CREATE POLICY "Lectura publica solo aprobados"
ON public.alojamientos FOR SELECT
TO anon
USING (estado = 'aprobado');

-- Inserción pública sin registro, forzando estado = 'pendiente' y verificado = false
CREATE POLICY "Vecinos publican en estado pendiente"
ON public.alojamientos FOR INSERT
TO anon
WITH CHECK (estado = 'pendiente' AND verificado = false);

-- Acceso total para administrador autenticado en Supabase Auth
CREATE POLICY "Admin gestiona todos los alojamientos"
ON public.alojamientos FOR ALL
TO authenticated
USING (true)
WITH CHECK (true);

-- 2. Políticas de Storage para el bucket 'fotos-alojamientos' (Bucket Público para lectura)
CREATE POLICY "Lectura publica de fotos alojamientos"
ON storage.objects FOR SELECT
TO public
USING (bucket_id = 'fotos-alojamientos');

CREATE POLICY "Subida publica de fotos alojamientos"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id = 'fotos-alojamientos');

CREATE POLICY "Admin elimina fotos alojamientos"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'fotos-alojamientos');
```

> **Protección adicional de columna privada (opcional):** Como `app.js` solicita explícitamente las columnas públicas excluyendo `dato_verificacion_privado`, podés reforzarlo en PostgreSQL con `REVOKE SELECT (dato_verificacion_privado) ON public.alojamientos FROM anon;` manteniendo `GRANT SELECT ON public.alojamientos TO authenticated;`.
