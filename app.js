/**
 * ============================================================================
 * GUÍA DE ALOJAMIENTOS — TUCUMÁN SUR (MONTEROS, CAPITÁN CÁCERES Y CONCEPCIÓN)
 * Aplicación Estática Cliente (GitHub Pages + Supabase RLS + Leaflet + Canvas)
 * ============================================================================
 */

// 1. CONFIGURACIÓN SUPABASE (SOLO PUBLISHABLE KEY CON RLS ACTIVO EN SERVIDOR)
const SUPABASE_URL = 'https://udhobmrrtmgtxaifesxx.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Qm78HsGJ3CIJ_JZWzZqaIg_gyC7Mgoq';
const TABLA_ALOJAMIENTOS = 'alojamientos';
const BUCKET_FOTOS = 'fotos-alojamientos';

// EDITAR AQUÍ: WhatsApp del administrador para recibir solicitudes de actualización de propietarios (549 + código de área, sin 0 ni 15)
const ADMIN_WHATSAPP = '5493865000000';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

// 2. COORDENADAS DE REFERENCIA GEOGRÁFICA EN CAPITÁN CÁCERES
const INSTRIPEPI_COORDS = [-27.19065, -65.60725];

const COORDS_LOCALIDADES = {
    'Capitán Cáceres': { center: [-27.19065, -65.60725], zoom: 15 },
    'El Cercado':      { center: [-27.17929, -65.55694], zoom: 15 },
    'Sargento Moya':   { center: [-27.23140, -65.65580], zoom: 15 },
    'Los Sosa':        { center: [-27.15170, -65.57310], zoom: 15 },
    'Monteros':        { center: [-27.16720, -65.49830], zoom: 14 },
    'Santa Lucía':     { center: [-27.09190, -65.53920], zoom: 14 },
    'Acheral':         { center: [-27.12020, -65.46020], zoom: 15 },
    'Concepción':      { center: [-27.34580, -65.59610], zoom: 14 },
    'Alto Verde':      { center: [-27.39080, -65.61030], zoom: 15 }
};

// Catálogo de etiquetas de servicios clave
const SERVICIOS_CATALOGO = [
    { col: 'deja_ropa_lv',          label: 'Deja ropa L-V',    icon: 'fa-shirt' },
    { col: 'tiene_lavarropas',      label: 'Lavarropas',       icon: 'fa-soap' },
    { col: 'acceso_madrugada',      label: 'Acceso madrugada', icon: 'fa-clock' },
    { col: 'tiene_wifi',            label: 'Wi-Fi',            icon: 'fa-wifi' },
    { col: 'tiene_aire_ventilador', label: 'Aire/Ventilador',  icon: 'fa-fan' },
    { col: 'tiene_cochera',         label: 'Cochera',          icon: 'fa-motorcycle' }
];

// Estado global de la vista pública
let alojamientosData = [];
let selectedAlojamientoId = null;
let indiceFotoPorTarjeta = {};
let serviciosActivosFiltro = new Set();

// Instancias Leaflet
let mainMap = null;
let markersLayer = null;
let markersById = {};
let instMarker = null;
let tileCallejero = null;
let tileSatelite = null;
let usandoSatelite = false;

// Capa visual opcional de orientación: Zonas habituales (zonas_referencia.json)
const UMBRAL_POCOS_ALQUILERES = 40;
let zonasReferenciaData = [];
let zonasHabitualesLayer = null;
let zonasSvgRenderer = null;
let zonasHabitualesActiva = true;
let zonasHabitualesCambioManual = false;
let cargaAlojamientosCompletada = false;

// Mapa y estado del formulario "Publicar mi alquiler"
let pickerMap = null;
let pickerMarker = null;
let fotosComprimidasCola = []; // [{ blob, previewUrl, origBytes, finalBytes, name }]

// Estado del visor Lightbox
let lightboxFotos = [];
let lightboxIdx = 0;

// ============================================================================
// UTILIDADES DE SEGURIDAD, FORMATO Y DISTANCIA
// ============================================================================
function esc(val) {
    if (val === null || val === undefined) return '';
    return String(val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function esUrlSegura(url) {
    if (!url || typeof url !== 'string') return false;
    return /^https:\/\//i.test(url.trim());
}

function normalizarTelefonoWhatsapp(raw) {
    let digits = String(raw || '').replace(/\D+/g, '');
    if (!digits) return '';

    // Quitar prefijo 00 internacional o 0 nacional
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('0')) digits = digits.slice(1);

    // Quitar "15" intermedio si ingresaron ej: 386515412345 (12 dígitos sin 54)
    if (!digits.startsWith('54') && digits.length === 12 && digits.slice(4, 6) === '15') {
        digits = digits.slice(0, 4) + digits.slice(6);
    }

    if (digits.length === 10) {
        digits = '549' + digits;
    } else if (digits.startsWith('54') && !digits.startsWith('549') && digits.length === 12) {
        digits = '549' + digits.slice(2);
    }
    return digits;
}

function armarLinkWhatsapp(item) {
    const num = normalizarTelefonoWhatsapp(item.whatsapp);
    const filtroMod = document.getElementById('filtroModalidad')?.value;
    const modConsulta = (filtroMod && filtroMod !== 'Todas') ? filtroMod : (item.modalidad || 'Puerta Franca');
    const mensaje = `Hola${item.propietario_nombre ? ' ' + item.propietario_nombre : ''}! Vi tu publicación "${item.titulo}" (${item.localidad}) en la Guía de Alojamientos — Tucumán Sur y quería consultar disponibilidad y condiciones para ${modConsulta}.`;
    return `https://wa.me/${num}?text=${encodeURIComponent(mensaje)}`;
}

function armarLinkSolicitudModificacion(item) {
    const adminNum = normalizarTelefonoWhatsapp(ADMIN_WHATSAPP);
    const urlBase = window.location.origin + window.location.pathname;
    const linkDirecto = `${urlBase}?aloj=${encodeURIComponent(item.id)}`;
    const mensaje = `Hola! Soy propietario/a de la publicación "${item.titulo}" (ID: ${item.id}) en la Guía de Alojamientos — Tucumán Sur y quiero solicitar una actualización de datos (precio, camas disponibles o fotos).\nEnlace: ${linkDirecto}`;
    return `https://wa.me/${adminNum}?text=${encodeURIComponent(mensaje)}`;
}

function calcularDistanciaInstripepiKm(lat, lng) {
    const lat1 = INSTRIPEPI_COORDS[0];
    const lon1 = INSTRIPEPI_COORDS[1];
    const lat2 = Number(lat);
    const lon2 = Number(lng);
    if (!Number.isFinite(lat2) || !Number.isFinite(lon2)) return Number.POSITIVE_INFINITY;

    const R = 6371; // km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) ** 2;
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function calcularDistanciaInstripepiTexto(lat, lng) {
    const km = calcularDistanciaInstripepiKm(lat, lng);
    if (!Number.isFinite(km)) return '';

    if (km < 1.2) {
        const metros = Math.max(50, Math.round((km * 1000) / 50) * 50);
        return `A ~${metros} m del INSTRIPEPI`;
    }
    return `A ${km.toFixed(1)} km del INSTRIPEPI`;
}

function extraerPrecioNumerico(precioRaw) {
    if (!precioRaw) return Number.POSITIVE_INFINITY;
    const match = String(precioRaw).match(/\d+(?:[.,]\d{3})*/);
    if (!match) return Number.POSITIVE_INFINITY;
    const limpio = match[0].replace(/[.,]/g, '');
    const num = parseInt(limpio, 10);
    return Number.isFinite(num) && num > 0 ? num : Number.POSITIVE_INFINITY;
}

function formatearPrecioTarjeta(precioRaw) {
    if (!precioRaw) return { principal: '', sub: '' };
    let texto = String(precioRaw).trim();
    let sub = '';

    // Extraer referencia de año si existe, ej: "(ref. 2026)" o "ref. 2026"
    const refMatch = texto.match(/\(\s*(ref\.?\s*\d{4})\s*\)/i) || texto.match(/\b(ref\.?\s*\d{4})\b/i);
    if (refMatch) {
        sub = refMatch[1].replace(/\s+/g, ' ').trim().toLowerCase();
        texto = texto.replace(refMatch[0], '').trim();
    }

    // Compactar separadores para no alargar el badge verde
    texto = texto
        .replace(/\$\s+/g, '$')
        .replace(/\s*\/\s*(mes|finde|día|dia|noche|semana)\b/gi, '/$1')
        .replace(/\s+por\s+(mes|finde|día|dia|noche|semana)\b/gi, '/$1')
        .replace(/(\$[\d.]+)\s+a\s+\$?([\d.]+)/gi, '$1–$2')
        .replace(/\s{2,}/g, ' ')
        .trim();

    return { principal: texto || String(precioRaw).trim(), sub };
}

function armarLinkGoogleMapsRuta(lat, lng) {
    const lt = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(lt) || !Number.isFinite(ln)) return '';
    return `https://www.google.com/maps/dir/?api=1&destination=${lt},${ln}`;
}

async function compartirAlojamiento(item, btnEl) {
    const urlBase = window.location.origin + window.location.pathname;
    const shareUrl = `${urlBase}?aloj=${encodeURIComponent(item.id)}`;
    const dist = calcularDistanciaInstripepiTexto(item.latitud, item.longitud);
    const resumen = [
        `${item.titulo} (${item.localidad})`,
        item.direccion_referencia ? `Ubicación: ${item.direccion_referencia}` : '',
        dist ? dist : '',
        item.precio_estimado ? `Precio: ${item.precio_estimado}` : '',
        `${item.modalidad || 'Puerta Franca'} • ${item.genero || 'Mixto'}`
    ].filter(Boolean).join('\n');

    if (navigator.share) {
        try {
            await navigator.share({
                title: item.titulo,
                text: resumen,
                url: shareUrl
            });
            return;
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }
    }

    const textoPortapapeles = `${resumen}\n${shareUrl}`;
    let copiado = false;

    if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
            await navigator.clipboard.writeText(textoPortapapeles);
            copiado = true;
        } catch (_) {
            copiado = false;
        }
    }

    if (!copiado) {
        const ta = document.createElement('textarea');
        ta.value = textoPortapapeles;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
            copiado = document.execCommand('copy');
        } catch (_) {
            copiado = false;
        }
        ta.remove();
    }

    if (copiado) {
        if (btnEl) {
            const htmlPrevio = btnEl.innerHTML;
            btnEl.classList.add('copied');
            btnEl.innerHTML = '<i class="fa-solid fa-check"></i>';
            setTimeout(() => {
                btnEl.classList.remove('copied');
                btnEl.innerHTML = htmlPrevio;
            }, 1800);
        }
        mostrarToast('Enlace y resumen del alojamiento copiados al portapapeles.');
    } else {
        mostrarToast('No se pudo copiar automáticamente. Compartí el enlace desde el navegador.', 'error');
    }
}

function formatearBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function mostrarToast(mensaje, tipo = 'ok', duracion = 4500) {
    const cont = document.getElementById('toastContainer');
    if (!cont) return;
    const div = document.createElement('div');
    div.className = 'toast-msg' + (tipo === 'error' ? ' error' : '');
    const icono = tipo === 'error' ? 'fa-circle-exclamation' : 'fa-circle-check';
    const colorIcono = tipo === 'error' ? '#f87171' : '#34d399';
    div.innerHTML = `<i class="fa-solid ${icono}" style="color:${colorIcono}; margin-top:2px;"></i><span>${esc(mensaje)}</span>`;
    cont.appendChild(div);
    setTimeout(() => {
        div.style.opacity = '0';
        div.style.transition = 'opacity 0.25s ease';
        setTimeout(() => div.remove(), 260);
    }, duracion);
}

// ============================================================================
// 3. INICIALIZACIÓN DEL MAPA PRINCIPAL LEAFLET
// ============================================================================
function inicializarMapaPrincipal() {
    mainMap = L.map('mainMap', {
        zoomControl: true,
        preferCanvas: true
    }).setView(INSTRIPEPI_COORDS, 13);

    tileCallejero = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap'
    });

    tileSatelite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: '&copy; Esri Satélite'
    });

    tileCallejero.addTo(mainMap);

    // Panel dedicado debajo de los pines activos para que los círculos suaves nunca tapen publicaciones reales
    const zonasPane = mainMap.createPane('zonasReferenciaPane');
    zonasPane.style.zIndex = '390';
    zonasSvgRenderer = L.svg({ pane: 'zonasReferenciaPane' });
    zonasHabitualesLayer = L.layerGroup().addTo(mainMap);

    markersLayer = L.layerGroup().addTo(mainMap);

    // Marcador fijo de referencia geográfica: INSTRIPEPI (Capitán Cáceres)
    const instIcon = L.divIcon({
        className: 'inst-fixed-marker',
        html: `<div class="inst-pin-wrap" title="INSTRIPEPI — Capitán Cáceres"><i class="fa-solid fa-building-shield"></i></div>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19],
        popupAnchor: [0, -20]
    });

    instMarker = L.marker(INSTRIPEPI_COORDS, {
        icon: instIcon,
        zIndexOffset: 2000
    }).addTo(mainMap);

    instMarker.bindPopup(`
        <div style="min-width: 220px;">
            <div style="font-size: 10px; font-weight: 800; color: #fbbf24; text-transform: uppercase; letter-spacing: 0.4px;">
                Punto de Referencia Principal
            </div>
            <div style="font-size: 13.5px; font-weight: 800; color: #ffffff; margin: 2px 0 4px;">
                INSTRIPEPI — Capitán Cáceres
            </div>
            <div style="font-size: 11.5px; color: #cbd5e1; margin-bottom: 8px;">
                Referencia geográfica sobre Ruta Prov. 325 (Capitán Cáceres, Depto. Monteros, Tucumán).
            </div>
            <a href="https://www.google.com/maps/dir/?api=1&destination=${INSTRIPEPI_COORDS[0]},${INSTRIPEPI_COORDS[1]}"
               target="_blank" rel="noopener noreferrer"
               style="display:block; text-align:center; background:#14532d; border:1px solid #fbbf24; color:#fef08a; text-decoration:none; padding:6px 10px; border-radius:6px; font-size:11.5px; font-weight:800;">
                <i class="fa-solid fa-diamond-turn-right"></i> Cómo llegar en Google Maps
            </a>
        </div>
    `);
}

function alternarCapaMapa() {
    if (!mainMap) return;
    const lbl = document.getElementById('lblCapaMapa');
    if (!usandoSatelite) {
        mainMap.removeLayer(tileCallejero);
        tileSatelite.addTo(mainMap);
        usandoSatelite = true;
        if (lbl) lbl.textContent = 'Vista Mapa';
    } else {
        mainMap.removeLayer(tileSatelite);
        tileCallejero.addTo(mainMap);
        usandoSatelite = false;
        if (lbl) lbl.textContent = 'Vista Satélite';
    }
}

function centrarEnInstripepi() {
    if (window.innerWidth <= 900) {
        cambiarVistaMobile('mapa');
    }
    if (!mainMap) return;
    mainMap.flyTo(INSTRIPEPI_COORDS, 16, { animate: true, duration: 0.9 });
    setTimeout(() => instMarker?.openPopup(), 450);
}

// ============================================================================
// 3B. CAPA VISUAL OPCIONAL DE ORIENTACIÓN: ZONAS HABITUALES (zonas_referencia.json)
// ============================================================================
function actualizarBotonZonasHabitualesUI() {
    const btn = document.getElementById('btnToggleZonasHabituales');
    if (!btn) return;
    btn.classList.toggle('active', zonasHabitualesActiva);
    btn.setAttribute('aria-pressed', zonasHabitualesActiva ? 'true' : 'false');
}

function establecerCapaZonasHabituales(activa, esManual = false) {
    if (esManual) {
        zonasHabitualesCambioManual = true;
    }
    zonasHabitualesActiva = Boolean(activa);
    actualizarBotonZonasHabitualesUI();

    if (!mainMap || !zonasHabitualesLayer) return;

    if (zonasHabitualesActiva) {
        if (!mainMap.hasLayer(zonasHabitualesLayer)) {
            zonasHabitualesLayer.addTo(mainMap);
        }
    } else if (mainMap.hasLayer(zonasHabitualesLayer)) {
        mainMap.removeLayer(zonasHabitualesLayer);
    }
}

function alternarCapaZonasHabituales() {
    establecerCapaZonasHabituales(!zonasHabitualesActiva, true);
}

function renderizarCapaZonasHabituales() {
    if (!zonasHabitualesLayer) return;
    zonasHabitualesLayer.clearLayers();

    if (!Array.isArray(zonasReferenciaData) || zonasReferenciaData.length === 0) return;

    const cantidades = zonasReferenciaData.map(z => Math.max(1, Number(z.cantidad_referencias) || 1));
    const minRef = Math.min(...cantidades);
    const maxRef = Math.max(...cantidades);

    zonasReferenciaData.forEach(zona => {
        const lat = Number(zona.latitud);
        const lng = Number(zona.longitud);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        const cant = Math.max(1, Number(zona.cantidad_referencias) || 1);
        const ratio = maxRef > minRef ? (cant - minRef) / (maxRef - minRef) : 0.5;

        // Tamaño y opacidad proporcionales a cantidad_referencias
        const radioPx = Math.round(14 + ratio * 14); // 14px a 28px
        const opacidadRelleno = Number((0.20 + ratio * 0.28).toFixed(2)); // 0.20 a 0.48
        const opacidadBorde = Number((0.65 + ratio * 0.30).toFixed(2));   // 0.65 a 0.95

        const localidadTxt = zona.localidad || 'Sin especificar';
        const barrioTxt = zona.direccion_referencia || 'Zona de referencia';
        const distTexto = calcularDistanciaInstripepiTexto(lat, lng);
        const leyendaOrientativa = `Zona habitual de alquiler (${cant} ${cant === 1 ? 'referencia' : 'referencias'} de promociones anteriores). No es una publicación activa.`;

        const circulo = L.circleMarker([lat, lng], {
            pane: 'zonasReferenciaPane',
            renderer: zonasSvgRenderer || undefined,
            radius: radioPx,
            color: '#f59e0b',
            weight: 2,
            opacity: opacidadBorde,
            fillColor: '#fbbf24',
            fillOpacity: opacidadRelleno,
            dashArray: '5, 4',
            className: 'zona-habitual-circle'
        });

        circulo.bindTooltip(
            `<strong>${esc(localidadTxt)}:</strong> ${esc(barrioTxt)} (${cant} ref.)`,
            { direction: 'top', offset: [0, -Math.max(8, Math.round(radioPx * 0.6))] }
        );

        circulo.bindPopup(`
            <div style="min-width: 235px; max-width: 275px;">
                <div style="font-size: 10.5px; font-weight: 800; color: #fbbf24; text-transform: uppercase; letter-spacing: 0.35px; margin-bottom: 3px;">
                    <i class="fa-solid fa-location-dot"></i> Localidad: ${esc(localidadTxt)}
                </div>
                <div style="font-size: 13px; font-weight: 800; color: #ffffff; margin-bottom: 5px;">
                    Zona/Barrio: ${esc(barrioTxt)}
                </div>
                ${distTexto ? `
                    <div style="font-size: 11px; color: #cbd5e1; margin-bottom: 7px;">
                        <i class="fa-solid fa-route" style="color:#fbbf24;"></i> ${esc(distTexto)}
                    </div>
                ` : ''}
                <div style="font-size: 11.5px; color: #fef3c7; background: rgba(120, 53, 15, 0.48); border: 1px solid rgba(251, 191, 36, 0.5); padding: 7px 9px; border-radius: 6px; line-height: 1.4;">
                    <i class="fa-solid fa-circle-info" style="color:#fbbf24; margin-right:4px;"></i>${esc(leyendaOrientativa)}
                </div>
            </div>
        `);

        circulo.on('mouseover', () => {
            circulo.setStyle({
                weight: 2.6,
                fillOpacity: Math.min(0.65, Number((opacidadRelleno + 0.14).toFixed(2)))
            });
        });

        circulo.on('mouseout', () => {
            circulo.setStyle({
                weight: 2,
                fillOpacity: opacidadRelleno
            });
        });

        circulo.addTo(zonasHabitualesLayer);
    });
}

async function cargarZonasReferencia() {
    try {
        const resp = await fetch('./zonas_referencia.json');
        if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
        }
        const data = await resp.json();
        if (!Array.isArray(data)) return;

        zonasReferenciaData = data.filter(item =>
            Number.isFinite(Number(item?.latitud)) && Number.isFinite(Number(item?.longitud))
        );

        renderizarCapaZonasHabituales();
        actualizarBotonZonasHabitualesUI();

        if (cargaAlojamientosCompletada && alojamientosData.length === 0 && zonasHabitualesActiva) {
            const locActual = document.getElementById('filtroLocalidad')?.value || 'Todas';
            if (locActual === 'Todas') {
                ajustarMapaATodosLosFiltrados();
            }
        }
    } catch (err) {
        console.warn('No se pudo cargar zonas_referencia.json:', err);
    }
}

// ============================================================================
// 4. CARGA DE ALOJAMIENTOS DESDE SUPABASE Y FILTRADO
// ============================================================================
async function cargarAlojamientosPublicos() {
    const listaEl = document.getElementById('listaAlojamientos');
    const contadorEl = document.getElementById('contadorResultados');

    try {
        // Excluimos explícitamente dato_verificacion_privado en la consulta pública
        const columnasPublicas = [
            'id', 'created_at', 'titulo', 'descripcion', 'propietario_nombre',
            'localidad', 'direccion_referencia', 'latitud', 'longitud', 'whatsapp',
            'precio_estimado', 'plazas_totales', 'plazas_disponibles', 'modalidad',
            'genero', 'deja_ropa_lv', 'tiene_lavarropas', 'acceso_madrugada',
            'tiene_wifi', 'tiene_aire_ventilador', 'tiene_cochera', 'fotos_urls',
            'estado', 'verificado'
        ].join(',');

        const { data, error } = await supabaseClient
            .from(TABLA_ALOJAMIENTOS)
            .select(columnasPublicas)
            .eq('estado', 'aprobado')
            .order('verificado', { ascending: false })
            .order('created_at', { ascending: false });

        if (error) throw error;

        alojamientosData = Array.isArray(data) ? data : [];
        cargaAlojamientosCompletada = true;

        // Arranca activa por defecto mientras haya pocos alquileres cargados (si el usuario no tocó el interruptor)
        if (!zonasHabitualesCambioManual) {
            establecerCapaZonasHabituales(alojamientosData.length < UMBRAL_POCOS_ALQUILERES, false);
        }

        renderizarVista();

        // Si ingresó mediante un enlace compartido (?aloj=ID), seleccionar esa tarjeta
        const idCompartido = new URLSearchParams(window.location.search).get('aloj');
        if (idCompartido && markersById[idCompartido]) {
            seleccionarTarjetaVisualmente(idCompartido, true);
        }

        const locActual = document.getElementById('filtroLocalidad')?.value || 'Todas';
        if (locActual === 'Todas' && (alojamientosData.length > 0 || (zonasHabitualesActiva && zonasReferenciaData.length > 0))) {
            ajustarMapaATodosLosFiltrados();
        }
    } catch (err) {
        console.error('Error cargando alojamientos:', err);
        if (contadorEl) contadorEl.textContent = 'Error de conexión';
        if (listaEl) {
            listaEl.innerHTML = `
                <div class="state-box">
                    <i class="fa-solid fa-plug-circle-xmark" style="color:#f87171;"></i>
                    <h3>No se pudo cargar la guía en este momento</h3>
                    <p>Verificá tu conexión a Internet e intentá nuevamente.</p>
                    <button type="button" class="btn-publish-cta" onclick="cargarAlojamientosPublicos()">
                        <i class="fa-solid fa-rotate"></i> Reintentar
                    </button>
                </div>
            `;
        }
    }
}

function actualizarEstadoBotonFiltrosMobile() {
    const btn = document.getElementById('btnToggleFiltrosMobile');
    const lbl = document.getElementById('lblBtnFiltrosMobile');
    if (!btn || !lbl) return;

    const loc = document.getElementById('filtroLocalidad')?.value || 'Todas';
    const mod = document.getElementById('filtroModalidad')?.value || 'Todas';
    const gen = document.getElementById('filtroGenero')?.value || 'Todos';

    let activos = serviciosActivosFiltro.size;
    if (loc !== 'Todas') activos += 1;
    if (mod !== 'Todas') activos += 1;
    if (gen !== 'Todos') activos += 1;

    lbl.textContent = activos > 0 ? `Filtros (${activos})` : 'Filtros';
    btn.classList.toggle('has-active', activos > 0);
}

function alternarPanelFiltrosMobile() {
    const panel = document.getElementById('filterPanel');
    const btn = document.getElementById('btnToggleFiltrosMobile');
    if (!panel || !btn) return;
    const abierto = panel.classList.toggle('filters-open');
    btn.setAttribute('aria-expanded', abierto ? 'true' : 'false');
}

function obtenerAlojamientosFiltrados() {
    const loc = document.getElementById('filtroLocalidad')?.value || 'Todas';
    const mod = document.getElementById('filtroModalidad')?.value || 'Todas';
    const gen = document.getElementById('filtroGenero')?.value || 'Todos';
    const q = (document.getElementById('filtroTexto')?.value || '').trim().toLowerCase();
    const criterioOrden = document.getElementById('ordenResultados')?.value || 'distancia';

    const filtrados = alojamientosData.filter(item => {
        if (loc !== 'Todas' && item.localidad !== loc) return false;
        if (mod !== 'Todas' && item.modalidad !== mod) return false;
        if (gen !== 'Todos' && item.genero !== gen && item.genero !== 'Mixto') {
            // Si filtra Varones o Mujeres, mostramos específicos; si elige Mixto, solo Mixto
            return false;
        }
        if (gen === 'Mixto' && item.genero !== 'Mixto') return false;

        for (const srvCol of serviciosActivosFiltro) {
            if (!item[srvCol]) return false;
        }

        if (q) {
            const textoBusqueda = [
                item.titulo,
                item.descripcion,
                item.localidad,
                item.direccion_referencia,
                item.propietario_nombre,
                item.modalidad,
                item.genero,
                item.precio_estimado
            ].filter(Boolean).join(' ').toLowerCase();

            if (!textoBusqueda.includes(q)) return false;
        }

        return true;
    });

    filtrados.sort((a, b) => {
        if (criterioOrden === 'precio_asc') {
            const pa = extraerPrecioNumerico(a.precio_estimado);
            const pb = extraerPrecioNumerico(b.precio_estimado);
            if (pa !== pb) return pa - pb;
        } else if (criterioOrden === 'plazas_desc') {
            const pla = Number(a.plazas_disponibles ?? 0);
            const plb = Number(b.plazas_disponibles ?? 0);
            if (plb !== pla) return plb - pla;
            const pta = Number(a.plazas_totales ?? 0);
            const ptb = Number(b.plazas_totales ?? 0);
            if (ptb !== pta) return ptb - pta;
        }

        // Por defecto (y como desempate): más cerca del INSTRIPEPI primero
        const da = calcularDistanciaInstripepiKm(a.latitud, a.longitud);
        const db = calcularDistanciaInstripepiKm(b.latitud, b.longitud);
        if (da !== db) return da - db;

        return Number(Boolean(b.verificado)) - Number(Boolean(a.verificado));
    });

    return filtrados;
}

function crearIconoAlojamiento(item, seleccionado = false) {
    const plazas = Number(item.plazas_disponibles ?? 0);
    const clases = [
        'aloj-pin-wrap',
        item.verificado ? 'verificado' : '',
        seleccionado ? 'selected' : ''
    ].filter(Boolean).join(' ');

    const checkHtml = item.verificado ? '<i class="fa-solid fa-circle-check"></i>' : '<i class="fa-solid fa-bed"></i>';
    return L.divIcon({
        className: 'aloj-custom-marker',
        html: `<div class="${clases}">${checkHtml} <span>${plazas > 0 ? plazas + ' pl.' : 'Consultar'}</span></div>`,
        iconSize: [74, 28],
        iconAnchor: [37, 14],
        popupAnchor: [0, -16]
    });
}

const AVISO_COMUNITARIO_HTML = `
    <div class="community-footer-scroll">
        <strong>Guía Comunitaria Informativa Independiente</strong> — Espacio colaborativo entre vecinos de Monteros, Capitán Cáceres, Concepción y alrededores. Sin vínculo comercial, intermediación ni afiliación institucional.
    </div>
`;

function renderizarVista() {
    const listaEl = document.getElementById('listaAlojamientos');
    const contadorEl = document.getElementById('contadorResultados');
    const lblMobileLista = document.getElementById('lblMobileLista');
    if (!listaEl || !markersLayer) return;

    actualizarEstadoBotonFiltrosMobile();

    const filtrados = obtenerAlojamientosFiltrados();
    markersLayer.clearLayers();
    markersById = {};

    const txtConteo = filtrados.length === 1
        ? '<strong>1</strong> alojamiento disponible'
        : `<strong>${filtrados.length}</strong> alojamientos disponibles`;
    if (contadorEl) contadorEl.innerHTML = txtConteo;
    if (lblMobileLista) lblMobileLista.textContent = `Lista (${filtrados.length})`;

    if (filtrados.length === 0) {
        const hayDatosTotales = alojamientosData.length > 0;
        listaEl.innerHTML = `
            <div class="state-box">
                <i class="fa-solid ${hayDatosTotales ? 'fa-filter-circle-xmark' : 'fa-house-circle-check'}"></i>
                <h3>${hayDatosTotales ? 'No hay alojamientos con esos filtros' : 'Aún no hay alquileres publicados'}</h3>
                <p>${hayDatosTotales
                    ? 'Probá cambiar la localidad, modalidad o limpiar los filtros activos.'
                    : '¿Sos vecino de Capitán Cáceres, El Cercado, Sargento Moya, Los Sosa, Monteros, Santa Lucía, Acheral, Concepción o Alto Verde? Publicá gratis tu alojamiento.'}</p>
                ${hayDatosTotales
                    ? `<button type="button" class="btn-secondary" onclick="limpiarTodosLosFiltros()"><i class="fa-solid fa-rotate-left"></i> Quitar filtros</button>`
                    : `<button type="button" class="btn-publish-cta" onclick="abrirModalPublicar()"><i class="fa-solid fa-plus-circle"></i> Publicar el primero</button>`
                }
            </div>
            ${AVISO_COMUNITARIO_HTML}
        `;
        return;
    }

    listaEl.innerHTML = '';

    filtrados.forEach(item => {
        const fotos = Array.isArray(item.fotos_urls) ? item.fotos_urls.filter(esUrlSegura) : [];
        const idxFoto = Math.min(indiceFotoPorTarjeta[item.id] || 0, Math.max(0, fotos.length - 1));
        const isSelected = String(selectedAlojamientoId) === String(item.id);
        const plazasDisp = Number(item.plazas_disponibles ?? 0);
        const plazasTot = Number(item.plazas_totales ?? 0);
        const distTexto = calcularDistanciaInstripepiTexto(item.latitud, item.longitud);
        const wspHref = armarLinkWhatsapp(item);
        const modifHref = armarLinkSolicitudModificacion(item);
        const rutaGmapsHref = armarLinkGoogleMapsRuta(item.latitud, item.longitud);
        const precioFmt = formatearPrecioTarjeta(item.precio_estimado);

        // Clase de género
        let genClass = 'gen-mixto';
        if (item.genero === 'Mujeres') genClass = 'gen-mujeres';
        else if (item.genero === 'Varones') genClass = 'gen-varones';

        // Etiquetas de servicios activos
        const tagsServicios = SERVICIOS_CATALOGO
            .filter(s => Boolean(item[s.col]))
            .map(s => `<span class="srv-badge"><i class="fa-solid ${s.icon}"></i> ${esc(s.label)}</span>`)
            .join('');

        // Bloque multimedia (foto + navegación + badges)
        let mediaInnerHtml = '';
        if (fotos.length > 0) {
            mediaInnerHtml = `
                <img src="${esc(fotos[idxFoto])}" alt="${esc(item.titulo)}" loading="lazy" data-action="lightbox">
                ${fotos.length > 1 ? `
                    <button type="button" class="photo-nav-btn prev" data-action="prev-foto" aria-label="Foto anterior">
                        <i class="fa-solid fa-chevron-left"></i>
                    </button>
                    <button type="button" class="photo-nav-btn next" data-action="next-foto" aria-label="Foto siguiente">
                        <i class="fa-solid fa-chevron-right"></i>
                    </button>
                    <span class="photo-counter"><i class="fa-regular fa-images"></i> ${idxFoto + 1}/${fotos.length}</span>
                ` : ''}
            `;
        } else {
            mediaInnerHtml = `
                <div class="card-no-photo">
                    <i class="fa-solid fa-video"></i>
                    <span>Sin fotos • Pedí videollamada</span>
                </div>
            `;
        }

        const textoPlazas = plazasDisp > 0
            ? `${plazasDisp} ${plazasDisp === 1 ? 'plaza disp.' : 'plazas disp.'}${plazasTot >= plazasDisp && plazasTot > 0 ? ` (de ${plazasTot})` : ''}`
            : 'Consultar cupo';

        const card = document.createElement('article');
        card.className = 'alojamiento-card' + (isSelected ? ' selected' : '');
        card.id = `card-aloj-${item.id}`;

        card.innerHTML = `
            <div class="card-media ${fotos.length === 0 ? 'no-photo' : ''}">
                ${mediaInnerHtml}
                <div class="card-badges-top">
                    <span class="badge-pill badge-localidad">
                        <i class="fa-solid fa-location-dot"></i> ${esc(item.localidad)}
                    </span>
                    ${item.verificado ? `
                        <span class="badge-pill badge-verificado" title="Contacto verificado por administración comunitaria">
                            <i class="fa-solid fa-shield-check"></i> Verificado
                        </span>
                    ` : ''}
                </div>
                <span class="plazas-overlay-pill ${plazasDisp <= 0 ? 'sin-cupo' : ''}">
                    <i class="fa-solid fa-bed"></i> ${esc(textoPlazas)}
                </span>
            </div>

            <div class="card-body">
                <div class="card-header-row">
                    <h3 class="card-title">${esc(item.titulo)}</h3>
                    ${precioFmt.principal ? `
                        <div class="card-price-box">
                            <span class="card-price">${esc(precioFmt.principal)}</span>
                            ${precioFmt.sub ? `<span class="card-price-ref">${esc(precioFmt.sub)}</span>` : ''}
                        </div>
                    ` : ''}
                </div>

                <div class="card-meta-row">
                    <span class="meta-tag mod"><i class="fa-solid fa-calendar-check"></i> ${esc(item.modalidad || 'Puerta Franca')}</span>
                    <span class="meta-tag ${genClass}"><i class="fa-solid fa-user-group"></i> ${esc(item.genero || 'Mixto')}</span>
                    ${distTexto ? `<span class="meta-tag"><i class="fa-solid fa-route" style="color:#fbbf24;"></i> ${esc(distTexto)}</span>` : ''}
                </div>

                ${item.direccion_referencia ? `
                    <div class="card-address">
                        <i class="fa-solid fa-map-pin"></i>
                        <span>${esc(item.direccion_referencia)}${item.propietario_nombre ? ` • <strong>Anfitrión:</strong> ${esc(item.propietario_nombre)}` : ''}</span>
                    </div>
                ` : ''}

                ${item.descripcion ? `<p class="card-desc">${esc(item.descripcion)}</p>` : ''}

                ${tagsServicios ? `<div class="services-tags">${tagsServicios}</div>` : ''}

                <div class="card-actions">
                    <button type="button" class="btn-card-map" data-action="fly-map">
                        <i class="fa-solid fa-location-crosshairs"></i> Ver en mapa
                    </button>
                    <a href="${esc(wspHref)}" target="_blank" rel="noopener noreferrer" class="btn-card-wsp" data-action="whatsapp">
                        <i class="fa-brands fa-whatsapp" style="font-size:14px;"></i> Consultar WhatsApp
                    </a>
                    ${rutaGmapsHref ? `
                        <a href="${esc(rutaGmapsHref)}" target="_blank" rel="noopener noreferrer" class="btn-card-aux route" title="Cómo llegar con Google Maps" aria-label="Cómo llegar con Google Maps" data-action="directions">
                            <i class="fa-solid fa-diamond-turn-right"></i>
                        </a>
                    ` : ''}
                    <button type="button" class="btn-card-aux share" title="Compartir alojamiento" aria-label="Compartir alojamiento" data-action="share">
                        <i class="fa-solid fa-share-nodes"></i>
                    </button>
                </div>

                <div class="card-owner-update-row">
                    <a href="${esc(modifHref)}" target="_blank" rel="noopener noreferrer" class="card-owner-update-link" data-action="owner-update">
                        <i class="fa-solid fa-pen-to-square"></i> ¿Sos el dueño? Pedir actualización
                    </a>
                </div>
            </div>
        `;

        // Eventos delegados limpios dentro de la tarjeta
        card.addEventListener('click', (ev) => {
            const actionEl = ev.target.closest('[data-action]');
            const action = actionEl ? actionEl.getAttribute('data-action') : null;

            if (action === 'whatsapp' || action === 'directions' || action === 'owner-update') {
                ev.stopPropagation();
                return;
            }
            if (action === 'share') {
                ev.stopPropagation();
                compartirAlojamiento(item, actionEl);
                return;
            }
            if (action === 'prev-foto') {
                ev.stopPropagation();
                indiceFotoPorTarjeta[item.id] = (idxFoto - 1 + fotos.length) % fotos.length;
                renderizarVista();
                return;
            }
            if (action === 'next-foto') {
                ev.stopPropagation();
                indiceFotoPorTarjeta[item.id] = (idxFoto + 1) % fotos.length;
                renderizarVista();
                return;
            }
            if (action === 'lightbox' && fotos.length > 0) {
                ev.stopPropagation();
                abrirLightbox(fotos, idxFoto);
                return;
            }

            // Por defecto (clic en tarjeta o en botón "Ver en mapa"): flyTo al marcador
            enfocarAlojamientoEnMapa(item.id, action === 'fly-map');
        });

        listaEl.appendChild(card);

        // Agregar marcador Leaflet si tiene coordenadas válidas
        const lat = Number(item.latitud);
        const lng = Number(item.longitud);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            const marker = L.marker([lat, lng], {
                icon: crearIconoAlojamiento(item, isSelected),
                zIndexOffset: isSelected ? 1200 : (item.verificado ? 400 : 100)
            }).addTo(markersLayer);

            const fotoPopup = fotos.length > 0
                ? `<img src="${esc(fotos[0])}" alt="${esc(item.titulo)}" style="width:100%; height:110px; object-fit:cover; border-radius:6px; margin-bottom:7px; border:1px solid #334155;">`
                : '';

            marker.bindPopup(`
                <div style="min-width: 235px; max-width: 265px;">
                    ${fotoPopup}
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:3px;">
                        <span style="font-size:10px; font-weight:800; color:#7dd3fc; text-transform:uppercase;">${esc(item.localidad)}</span>
                        ${item.verificado ? `<span style="font-size:10px; font-weight:800; color:#34d399;">✓ Verificado</span>` : ''}
                    </div>
                    <div style="font-size:13px; font-weight:800; color:#fff; margin-bottom:3px;">${esc(item.titulo)}</div>
                    <div style="font-size:11.5px; color:#fbbf24; font-weight:700; margin-bottom:4px;">
                        ${esc(textoPlazas)} ${precioFmt.principal ? ' • ' + esc(precioFmt.principal) : ''}
                    </div>
                    <div style="font-size:11px; color:#cbd5e1; margin-bottom:8px;">
                        ${esc(item.modalidad)} • ${esc(item.genero)} ${distTexto ? '<br>' + esc(distTexto) : ''}
                    </div>
                    <div style="display:flex; gap:6px;">
                        <a href="${esc(wspHref)}" target="_blank" rel="noopener noreferrer"
                           style="flex:1; display:flex; align-items:center; justify-content:center; gap:6px; background:#16a34a; border:1px solid #4ade80; color:#fff; text-decoration:none; padding:6px 9px; border-radius:6px; font-size:11.5px; font-weight:800;">
                            <i class="fa-brands fa-whatsapp"></i> WhatsApp
                        </a>
                        ${rutaGmapsHref ? `
                            <a href="${esc(rutaGmapsHref)}" target="_blank" rel="noopener noreferrer"
                               style="display:flex; align-items:center; justify-content:center; gap:4px; background:#1e293b; border:1px solid #fbbf24; color:#fef08a; text-decoration:none; padding:6px 9px; border-radius:6px; font-size:11.5px; font-weight:800;"
                               title="Cómo llegar en Google Maps">
                                <i class="fa-solid fa-diamond-turn-right"></i> Ruta
                            </a>
                        ` : ''}
                    </div>
                    <div style="margin-top:6px; text-align:right;">
                        <a href="${esc(modifHref)}" target="_blank" rel="noopener noreferrer"
                           style="font-size:10.5px; color:#94a3b8; text-decoration:none;">
                            <i class="fa-solid fa-pen-to-square"></i> ¿Sos el dueño? Pedir actualización
                        </a>
                    </div>
                </div>
            `);

            marker.on('click', () => {
                seleccionarTarjetaVisualmente(item.id, true);
            });

            markersById[item.id] = { marker, item };
        }
    });

    // En móvil (< 768px) el aviso legal vive únicamente al final real del scroll
    listaEl.insertAdjacentHTML('beforeend', AVISO_COMUNITARIO_HTML);
}

function seleccionarTarjetaVisualmente(id, hacerScroll = false) {
    selectedAlojamientoId = id;
    document.querySelectorAll('.alojamiento-card').forEach(el => {
        el.classList.toggle('selected', el.id === `card-aloj-${id}`);
    });

    Object.entries(markersById).forEach(([mId, obj]) => {
        obj.marker.setIcon(crearIconoAlojamiento(obj.item, String(mId) === String(id)));
    });

    if (hacerScroll) {
        const cardEl = document.getElementById(`card-aloj-${id}`);
        cardEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function enfocarAlojamientoEnMapa(id, forzarCambioTabMobile = false) {
    seleccionarTarjetaVisualmente(id, false);
    const entry = markersById[id];
    if (!entry || !mainMap) return;

    if (window.innerWidth <= 900 && forzarCambioTabMobile) {
        cambiarVistaMobile('mapa');
    }

    const lat = Number(entry.item.latitud);
    const lng = Number(entry.item.longitud);
    mainMap.flyTo([lat, lng], 16, { animate: true, duration: 0.85 });
    setTimeout(() => {
        entry.marker.openPopup();
    }, 450);
}

function ajustarMapaATodosLosFiltrados() {
    if (!mainMap) return;
    const puntos = [INSTRIPEPI_COORDS];
    Object.values(markersById).forEach(({ item }) => {
        const lat = Number(item.latitud);
        const lng = Number(item.longitud);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            puntos.push([lat, lng]);
        }
    });

    // Si aún no hay alquileres activos para encuadrar y la capa "Zonas habituales" está activa, encuadrar dichas zonas
    if (puntos.length === 1 && zonasHabitualesActiva && zonasReferenciaData.length > 0) {
        const loc = document.getElementById('filtroLocalidad')?.value || 'Todas';
        zonasReferenciaData.forEach(z => {
            if (loc !== 'Todas' && z.localidad !== loc) return;
            const lat = Number(z.latitud);
            const lng = Number(z.longitud);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
                puntos.push([lat, lng]);
            }
        });
    }

    if (puntos.length > 1) {
        mainMap.flyToBounds(L.latLngBounds(puntos), { padding: [40, 40], maxZoom: 15, duration: 0.8 });
    } else {
        mainMap.flyTo(INSTRIPEPI_COORDS, 13, { duration: 0.8 });
    }
}

function limpiarTodosLosFiltros() {
    document.getElementById('filtroLocalidad').value = 'Todas';
    document.getElementById('filtroModalidad').value = 'Todas';
    document.getElementById('filtroGenero').value = 'Todos';
    document.getElementById('filtroTexto').value = '';
    const ordEl = document.getElementById('ordenResultados');
    if (ordEl) ordEl.value = 'distancia';
    serviciosActivosFiltro.clear();
    document.querySelectorAll('.service-chip-btn').forEach(b => b.classList.remove('active'));
    renderizarVista();
    ajustarMapaATodosLosFiltrados();
}

// ============================================================================
// 5. RESPONSIVE MOBILE TABS (LISTA / MAPA)
// ============================================================================
function cambiarVistaMobile(modo) {
    const ws = document.getElementById('workspaceContainer');
    const tabLista = document.getElementById('tabMobileLista');
    const tabMapa = document.getElementById('tabMobileMapa');
    if (!ws) return;

    if (modo === 'mapa') {
        ws.classList.add('mobile-map-active');
        tabMapa?.classList.add('active');
        tabLista?.classList.remove('active');
        setTimeout(() => mainMap?.invalidateSize(), 120);
    } else {
        ws.classList.remove('mobile-map-active');
        tabLista?.classList.add('active');
        tabMapa?.classList.remove('active');
    }
}

// ============================================================================
// 6. LIGHTBOX DE FOTOS Y CONTROL DE SCROLL DE MODALES
// ============================================================================
function liberarScrollBody() {
    const pubAbierto = document.getElementById('modalPublicar')?.classList.contains('open');
    const lbAbierto = document.getElementById('lightboxModal')?.classList.contains('open');
    if (!pubAbierto && !lbAbierto) {
        document.body.classList.remove('modal-open');
    }
}

function abrirLightbox(fotos, idxInicial = 0) {
    lightboxFotos = fotos;
    lightboxIdx = idxInicial;
    actualizarLightboxDOM();
    document.getElementById('lightboxModal')?.classList.add('open');
    document.body.classList.add('modal-open');
}

function actualizarLightboxDOM() {
    const img = document.getElementById('lightboxImg');
    const cnt = document.getElementById('lightboxCounter');
    if (img && lightboxFotos[lightboxIdx]) {
        img.src = lightboxFotos[lightboxIdx];
    }
    if (cnt) {
        cnt.textContent = `${lightboxIdx + 1} / ${lightboxFotos.length}`;
    }
}

function cerrarLightbox() {
    document.getElementById('lightboxModal')?.classList.remove('open');
    liberarScrollBody();
}

// ============================================================================
// 7. FORMULARIO "PUBLICAR MI ALQUILER": MAPA CON PIN ARRASTRABLE + CANVAS <=250KB
// ============================================================================
function abrirModalPublicar() {
    const modal = document.getElementById('modalPublicar');
    if (!modal) return;
    modal.classList.add('open');
    document.body.classList.add('modal-open');

    setTimeout(() => {
        inicializarORefrescarPickerMap();
    }, 120);
}

function cerrarModalPublicar() {
    document.getElementById('modalPublicar')?.classList.remove('open');
    liberarScrollBody();
}

function inicializarORefrescarPickerMap() {
    const latInicial = parseFloat(document.getElementById('pubLatitud').value) || -27.19150;
    const lngInicial = parseFloat(document.getElementById('pubLongitud').value) || -65.60620;

    if (!pickerMap) {
        pickerMap = L.map('pickerMap').setView([latInicial, lngInicial], 15);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap'
        }).addTo(pickerMap);

        // Referencia visual fija del INSTRIPEPI también en el mapa del formulario
        const instSmallIcon = L.divIcon({
            className: 'inst-ref-small',
            html: `<div class="inst-pin-wrap" style="width:28px;height:28px;font-size:12px;" title="INSTRIPEPI"><i class="fa-solid fa-building-shield"></i></div>`,
            iconSize: [28, 28],
            iconAnchor: [14, 14]
        });
        L.marker(INSTRIPEPI_COORDS, { icon: instSmallIcon, interactive: true })
            .addTo(pickerMap)
            .bindTooltip('INSTRIPEPI (Referencia)', { direction: 'top' });

        // Pin amarillo arrastrable del alojamiento del vecino
        const pinIcon = L.divIcon({
            className: 'draggable-home-pin',
            html: `<div style="background:#fbbf24; color:#0f172a; border:2.5px solid #fff; width:36px; height:36px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:16px; box-shadow:0 6px 16px rgba(0,0,0,0.65); cursor:grab;"><i class="fa-solid fa-house-chimney"></i></div>`,
            iconSize: [36, 36],
            iconAnchor: [18, 18]
        });

        pickerMarker = L.marker([latInicial, lngInicial], {
            icon: pinIcon,
            draggable: true
        }).addTo(pickerMap);

        pickerMarker.on('dragend', () => {
            const pos = pickerMarker.getLatLng();
            fijarCoordenadasFormulario(pos.lat, pos.lng);
        });

        pickerMap.on('click', (e) => {
            pickerMarker.setLatLng(e.latlng);
            fijarCoordenadasFormulario(e.latlng.lat, e.latlng.lng);
        });
    } else {
        pickerMap.invalidateSize();
    }
}

function fijarCoordenadasFormulario(lat, lng) {
    const latF = Number(lat).toFixed(5);
    const lngF = Number(lng).toFixed(5);
    document.getElementById('pubLatitud').value = latF;
    document.getElementById('pubLongitud').value = lngF;
    const readout = document.getElementById('coordsReadout');
    if (readout) {
        readout.textContent = `Lat: ${latF}, Lng: ${lngF}`;
    }
}

function usarMiUbicacionGps() {
    if (!navigator.geolocation) {
        mostrarToast('Tu navegador no soporta geolocalización GPS.', 'error');
        return;
    }
    const btn = document.getElementById('btnUsarMiGps');
    if (btn) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Buscando GPS...';

    navigator.geolocation.getCurrentPosition(
        (pos) => {
            const { latitude, longitude } = pos.coords;
            fijarCoordenadasFormulario(latitude, longitude);
            if (pickerMap && pickerMarker) {
                pickerMarker.setLatLng([latitude, longitude]);
                pickerMap.flyTo([latitude, longitude], 17, { duration: 0.7 });
            }
            if (btn) btn.innerHTML = '<i class="fa-solid fa-location-arrow"></i> Usar mi GPS actual';
            mostrarToast('Ubicación GPS aplicada. Podés ajustar el pin arrastrándolo.');
        },
        () => {
            if (btn) btn.innerHTML = '<i class="fa-solid fa-location-arrow"></i> Usar mi GPS actual';
            mostrarToast('No se pudo obtener el GPS. Tocá tu ubicación manualmente en el mapa.', 'error');
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

/**
 * Compresión de imágenes en el navegador usando <canvas> (máx. ~250 KB por foto)
 */
async function comprimirImagenCanvas(file, maxBytes = 250 * 1024) {
    const objectUrl = URL.createObjectURL(file);
    try {
        const img = await new Promise((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
            i.src = objectUrl;
        });

        let maxLado = 1280;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width > maxLado || height > maxLado) {
            const ratio = Math.min(maxLado / width, maxLado / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        const exportarBlob = (w, h, q) => new Promise((resolve, reject) => {
            canvas.width = w;
            canvas.height = h;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('Error al comprimir imagen'))),
                'image/jpeg',
                q
            );
        });

        // Iterar calidades decrecientes hasta cumplir <= 250 KB
        const calidades = [0.82, 0.72, 0.62, 0.52, 0.42];
        let blobFinal = null;

        for (const q of calidades) {
            blobFinal = await exportarBlob(width, height, q);
            if (blobFinal.size <= maxBytes) break;
        }

        // Si aún supera 250 KB (imágenes muy detalladas), reducir resolución un 25% adicional
        while (blobFinal && blobFinal.size > maxBytes && width > 480) {
            width = Math.round(width * 0.75);
            height = Math.round(height * 0.75);
            blobFinal = await exportarBlob(width, height, 0.5);
        }

        return blobFinal;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

async function procesarArchivosFotosSeleccionados(fileList) {
    const archivos = Array.from(fileList || []).filter(f => f.type.startsWith('image/'));
    if (archivos.length === 0) return;

    const cupoRestante = 4 - fotosComprimidasCola.length;
    if (cupoRestante <= 0) {
        mostrarToast('Podés subir hasta un máximo de 4 fotos por publicación.', 'error');
        return;
    }

    const aProcesar = archivos.slice(0, cupoRestante);
    if (archivos.length > cupoRestante) {
        mostrarToast(`Solo se tomaron ${cupoRestante} foto(s) para no superar el límite de 4.`);
    }

    for (const file of aProcesar) {
        try {
            const blob = await comprimirImagenCanvas(file, 250 * 1024);
            const previewUrl = URL.createObjectURL(blob);
            fotosComprimidasCola.push({
                blob,
                previewUrl,
                origBytes: file.size,
                finalBytes: blob.size,
                name: file.name
            });
        } catch (err) {
            console.error(err);
            mostrarToast(`No se pudo procesar la foto "${file.name}".`, 'error');
        }
    }

    renderizarPreviewsFotosFormulario();
}

function renderizarPreviewsFotosFormulario() {
    const grid = document.getElementById('contenedorPreviewsFotos');
    if (!grid) return;
    grid.innerHTML = '';

    fotosComprimidasCola.forEach((f, idx) => {
        const item = document.createElement('div');
        item.className = 'photo-preview-item';
        item.innerHTML = `
            <img src="${esc(f.previewUrl)}" alt="Foto ${idx + 1}">
            <span class="photo-size-tag">${esc(formatearBytes(f.origBytes))} → ${esc(formatearBytes(f.finalBytes))}</span>
            <button type="button" class="btn-remove-photo" title="Quitar foto" data-idx="${idx}">
                <i class="fa-solid fa-xmark"></i>
            </button>
        `;
        item.querySelector('.btn-remove-photo').addEventListener('click', () => {
            URL.revokeObjectURL(f.previewUrl);
            fotosComprimidasCola.splice(idx, 1);
            renderizarPreviewsFotosFormulario();
        });
        grid.appendChild(item);
    });
}

async function enviarPublicacionAlquiler(ev) {
    ev.preventDefault();
    const btn = document.getElementById('btnEnviarPublicacion');

    const titulo = document.getElementById('pubTitulo').value.trim();
    const propietario = document.getElementById('pubPropietario').value.trim();
    const whatsappRaw = document.getElementById('pubWhatsapp').value.trim();
    const localidad = document.getElementById('pubLocalidad').value;
    const precio = document.getElementById('pubPrecio').value.trim();
    const direccion = document.getElementById('pubDireccion').value.trim();
    const modalidad = document.getElementById('pubModalidad').value;
    const genero = document.getElementById('pubGenero').value;
    const plazasDisp = parseInt(document.getElementById('pubPlazasDisp').value, 10) || 1;
    const plazasTot = Math.max(plazasDisp, parseInt(document.getElementById('pubPlazasTot').value, 10) || plazasDisp);
    const descripcion = document.getElementById('pubDescripcion').value.trim();
    const latitud = parseFloat(document.getElementById('pubLatitud').value);
    const longitud = parseFloat(document.getElementById('pubLongitud').value);
    const datoPrivado = document.getElementById('pubDatoPrivado').value.trim();

    const wspDigits = normalizarTelefonoWhatsapp(whatsappRaw);
    if (wspDigits.length < 10) {
        mostrarToast('Ingresá un número de WhatsApp válido con código de área (ej: 3865 412345).', 'error');
        return;
    }

    if (!titulo || !propietario || !direccion || !datoPrivado) {
        mostrarToast('Por favor completá todos los campos obligatorios marcados con *.', 'error');
        return;
    }

    btn.disabled = true;
    const htmlOriginal = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Subiendo fotos y guardando...';

    try {
        // 1. Subir hasta 4 fotos comprimidas al bucket fotos-alojamientos
        const urlsSubidas = [];
        for (let i = 0; i < fotosComprimidasCola.length; i++) {
            const itemFoto = fotosComprimidasCola[i];
            const rand = Math.random().toString(36).slice(2, 9);
            const rutaArchivo = `publicaciones/${Date.now()}_${rand}_${i + 1}.jpg`;

            const { error: upErr } = await supabaseClient.storage
                .from(BUCKET_FOTOS)
                .upload(rutaArchivo, itemFoto.blob, {
                    contentType: 'image/jpeg',
                    cacheControl: '3600',
                    upsert: false
                });

            if (upErr) {
                throw new Error(`Error al subir foto ${i + 1}: ${upErr.message}`);
            }

            const { data: pubUrlData } = supabaseClient.storage
                .from(BUCKET_FOTOS)
                .getPublicUrl(rutaArchivo);

            if (pubUrlData?.publicUrl) {
                urlsSubidas.push(pubUrlData.publicUrl);
            }
        }

        // 2. Insertar registro con estado: 'pendiente' (sin .select() para respetar RLS anon)
        const payload = {
            titulo,
            descripcion,
            propietario_nombre: propietario,
            localidad,
            direccion_referencia: direccion,
            latitud,
            longitud,
            whatsapp: wspDigits,
            precio_estimado: precio,
            plazas_totales: plazasTot,
            plazas_disponibles: plazasDisp,
            modalidad,
            genero,
            deja_ropa_lv: document.getElementById('chkDejaRopa').checked,
            tiene_lavarropas: document.getElementById('chkLavarropas').checked,
            acceso_madrugada: document.getElementById('chkMadrugada').checked,
            tiene_wifi: document.getElementById('chkWifi').checked,
            tiene_aire_ventilador: document.getElementById('chkAire').checked,
            tiene_cochera: document.getElementById('chkCochera').checked,
            fotos_urls: urlsSubidas,
            dato_verificacion_privado: datoPrivado,
            estado: 'pendiente',
            verificado: false
        };

        const { error: insErr } = await supabaseClient
            .from(TABLA_ALOJAMIENTOS)
            .insert([payload]);

        if (insErr) throw insErr;

        // Limpiar formulario y cola de fotos
        document.getElementById('formPublicarAlquiler').reset();
        fotosComprimidasCola.forEach(f => URL.revokeObjectURL(f.previewUrl));
        fotosComprimidasCola = [];
        renderizarPreviewsFotosFormulario();
        fijarCoordenadasFormulario(-27.19150, -65.60620);
        cerrarModalPublicar();

        mostrarToast('¡Tu alquiler fue enviado con éxito! Quedó pendiente de verificación por el administrador antes de hacerse visible.', 'ok', 7500);
    } catch (err) {
        console.error('Error al publicar alquiler:', err);
        mostrarToast(err.message || 'No se pudo enviar la publicación. Intentá de nuevo.', 'error', 6500);
    } finally {
        btn.disabled = false;
        btn.innerHTML = htmlOriginal;
    }
}

// ============================================================================
// 8. ENLACE DE EVENTOS AL INICIAR DOM
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
    // Garantizar que el panel desplegable de filtros arranque cerrado por defecto en móvil (< 768px)
    document.getElementById('filterPanel')?.classList.remove('filters-open');
    document.getElementById('btnToggleFiltrosMobile')?.setAttribute('aria-expanded', 'false');

    inicializarMapaPrincipal();
    cargarZonasReferencia();
    cargarAlojamientosPublicos();

    // Controles cabecera y mapa
    document.getElementById('btnFlyInstituto')?.addEventListener('click', centrarEnInstripepi);
    document.getElementById('btnToggleZonasHabituales')?.addEventListener('click', alternarCapaZonasHabituales);
    document.getElementById('btnToggleCapasMapa')?.addEventListener('click', alternarCapaMapa);
    document.getElementById('btnVerTodoCorredor')?.addEventListener('click', ajustarMapaATodosLosFiltrados);

    // Filtros
    document.getElementById('filtroLocalidad')?.addEventListener('change', (e) => {
        renderizarVista();
        const loc = e.target.value;
        if (!mainMap) return;

        if (loc === 'Todas') {
            ajustarMapaATodosLosFiltrados();
            return;
        }

        // Si hay alojamientos activos en esa localidad, encuadrar todos sus pines para que no quede ninguno fuera de vista
        const ptsLoc = Object.values(markersById)
            .map(({ item }) => [Number(item.latitud), Number(item.longitud)])
            .filter(([lt, ln]) => Number.isFinite(lt) && Number.isFinite(ln));

        if (ptsLoc.length > 1) {
            mainMap.flyToBounds(L.latLngBounds(ptsLoc), { padding: [48, 48], maxZoom: 15, duration: 0.85 });
        } else if (ptsLoc.length === 1) {
            mainMap.flyTo(ptsLoc[0], 15, { duration: 0.85 });
        } else if (COORDS_LOCALIDADES[loc]) {
            mainMap.flyTo(COORDS_LOCALIDADES[loc].center, COORDS_LOCALIDADES[loc].zoom, { duration: 0.85 });
        }
    });
    document.getElementById('filtroModalidad')?.addEventListener('change', renderizarVista);
    document.getElementById('filtroGenero')?.addEventListener('change', renderizarVista);
    document.getElementById('filtroTexto')?.addEventListener('input', renderizarVista);
    document.getElementById('ordenResultados')?.addEventListener('change', renderizarVista);
    document.getElementById('btnToggleFiltrosMobile')?.addEventListener('click', alternarPanelFiltrosMobile);
    document.getElementById('btnLimpiarFiltros')?.addEventListener('click', limpiarTodosLosFiltros);

    document.querySelectorAll('.service-chip-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const col = btn.getAttribute('data-srv');
            if (serviciosActivosFiltro.has(col)) {
                serviciosActivosFiltro.delete(col);
                btn.classList.remove('active');
            } else {
                serviciosActivosFiltro.add(col);
                btn.classList.add('active');
            }
            renderizarVista();
        });
    });

    // Pestañas mobile
    document.getElementById('tabMobileLista')?.addEventListener('click', () => cambiarVistaMobile('lista'));
    document.getElementById('tabMobileMapa')?.addEventListener('click', () => cambiarVistaMobile('mapa'));

    // Modal Publicar mi alquiler
    document.getElementById('btnAbrirPublicar')?.addEventListener('click', abrirModalPublicar);
    document.getElementById('btnCerrarPublicar')?.addEventListener('click', cerrarModalPublicar);
    document.getElementById('btnCancelarPublicar')?.addEventListener('click', cerrarModalPublicar);
    document.getElementById('btnUsarMiGps')?.addEventListener('click', usarMiUbicacionGps);
    document.getElementById('formPublicarAlquiler')?.addEventListener('submit', enviarPublicacionAlquiler);

    // Al cambiar localidad en el formulario, acercar el pin sugerido a esa localidad
    document.getElementById('pubLocalidad')?.addEventListener('change', (e) => {
        const info = COORDS_LOCALIDADES[e.target.value];
        if (info && pickerMap && pickerMarker) {
            const [lat, lng] = info.center;
            pickerMarker.setLatLng([lat, lng]);
            pickerMap.flyTo([lat, lng], info.zoom, { duration: 0.7 });
            fijarCoordenadasFormulario(lat, lng);
        }
    });

    // Sincronizar plazas totales >= disponibles
    document.getElementById('pubPlazasDisp')?.addEventListener('change', (e) => {
        const disp = parseInt(e.target.value, 10) || 1;
        const totInput = document.getElementById('pubPlazasTot');
        if (totInput && (parseInt(totInput.value, 10) || 0) < disp) {
            totInput.value = disp;
        }
    });

    // Subida de fotos con compresión Canvas
    const dropzone = document.getElementById('zonaSubidaFotos');
    const inputFotos = document.getElementById('inputFotos');
    dropzone?.addEventListener('click', () => inputFotos?.click());
    inputFotos?.addEventListener('change', (e) => {
        procesarArchivosFotosSeleccionados(e.target.files);
        inputFotos.value = '';
    });

    // Lightbox controles
    document.getElementById('btnLightboxClose')?.addEventListener('click', cerrarLightbox);
    document.getElementById('btnLightboxPrev')?.addEventListener('click', () => {
        if (lightboxFotos.length > 0) {
            lightboxIdx = (lightboxIdx - 1 + lightboxFotos.length) % lightboxFotos.length;
            actualizarLightboxDOM();
        }
    });
    document.getElementById('btnLightboxNext')?.addEventListener('click', () => {
        if (lightboxFotos.length > 0) {
            lightboxIdx = (lightboxIdx + 1) % lightboxFotos.length;
            actualizarLightboxDOM();
        }
    });
    document.getElementById('lightboxModal')?.addEventListener('click', (e) => {
        if (e.target.id === 'lightboxModal') cerrarLightbox();
    });
    document.getElementById('modalPublicar')?.addEventListener('click', (e) => {
        if (e.target.id === 'modalPublicar') cerrarModalPublicar();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            cerrarModalPublicar();
            cerrarLightbox();
        }
    });
});
