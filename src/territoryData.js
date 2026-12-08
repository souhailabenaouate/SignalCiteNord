// Territorial data loader, code normalization, spatial joins, and GET /reports fallback logic

const HOUR_MS = 36e5
const DAY_MS = 24 * HOUR_MS

export const TTA_CENTER = [35.25, -5.35]
export const TTA_INITIAL_ZOOM = 8

export const PROVINCES_MAP = {
  'MA-01-511': 'Tanger-Assilah',
  'MA-01-573': "M'diq-Fnideq",
  'MA-01-571': 'Tétouan',
  'MA-01-151': 'Chefchaouen',
  'MA-01-405': 'Ouezzane',
  'MA-01-227': 'Fahs-Anjra',
  'MA-01-331': 'Larache',
  'MA-01-051': 'Al Hoceïma',
}

export const PROVINCES_AR = {
  'MA-01-511': 'طنجة-أصيلة',
  'MA-01-573': 'المضيق-الفنيدق',
  'MA-01-571': 'تطوان',
  'MA-01-151': 'شفشاون',
  'MA-01-405': 'وزان',
  'MA-01-227': 'الفحص-أنجرة',
  'MA-01-331': 'العرائش',
  'MA-01-051': 'الحسيمة',
}

export const TIME_WINDOWS = [
  { key: 'today', labelKey: 'twToday', maxAgeMs: DAY_MS, baselineFactor: 0.035 },
  { key: 'week', labelKey: 'twWeek', maxAgeMs: 7 * DAY_MS, baselineFactor: 0.12 },
  { key: 'month', labelKey: 'twMonth', maxAgeMs: 30 * DAY_MS, baselineFactor: 0.35 },
  { key: 'all', labelKey: 'twAll', maxAgeMs: Infinity, baselineFactor: 1 },
]

export const IVT_SCALE = [
  { max: 0.3, color: '#E9AD17', labelKey: 'ivtSilent', range: '< 0.30' },
  { max: 0.5, color: '#EEDD55', labelKey: 'ivtVeryLow', range: '0.30 – 0.50' },
  { max: 0.7, color: '#7db8f0', labelKey: 'ivtLow', range: '0.50 – 0.70' },
  { max: 1.2, color: '#095BAF', labelKey: 'ivtNormal', range: '0.70 – 1.20' },
  { max: Infinity, color: '#062A78', labelKey: 'ivtHigh', range: '≥ 1.20' },
]

export const DENSITY_SCALE = [
  { max: 0.0001, color: '#94a3b8', labelKey: 'densNone', range: '0' },
  { max: 0.02, color: '#7db8f0', labelKey: 'densVeryLow', range: '< 0.02' },
  { max: 0.08, color: '#095BAF', labelKey: 'densLow', range: '0.02 – 0.08' },
  { max: 1.0, color: '#062A78', labelKey: 'densMed', range: '0.08 – 1.0' },
  { max: 10.0, color: '#EEDD55', labelKey: 'densHigh', range: '1.0 – 10' },
  { max: Infinity, color: '#E9AD17', labelKey: 'densHot', range: '≥ 10 /km²' },
]

export const URGENCY_COLORS = {
  critical: '#dc2626', // rouge critique
  high: '#ea580c',     // orange vif
  medium: '#f59e0b',   // orange moyen
  low: '#2563eb',      // bleu faible
  resolved: '#10b981', // vert résolu
}

/**
 * Normalize commune code between GeoJSON (MA-01-511-0101) and 8/9-digit HCP formats (15110101 / 015110101).
 */
export function normalizeCommuneCode(raw) {
  if (raw == null) return ''
  const s = String(raw).trim().toUpperCase()
  const isoMatch = s.match(/^MA-01-(\d{3})-(\d{4})$/)
  if (isoMatch) return `MA-01-${isoMatch[1]}-${isoMatch[2]}`
  const hcpMatch = s.match(/^0?1(\d{3})(\d{4})$/)
  if (hcpMatch) return `MA-01-${hcpMatch[1]}-${hcpMatch[2]}`
  return s
}

function extractPolygonRings(geometry) {
  if (!geometry) return []
  if (geometry.type === 'Polygon') return [geometry.coordinates]
  if (geometry.type === 'MultiPolygon') return geometry.coordinates
  if (geometry.type === 'GeometryCollection') {
    return geometry.geometries
      .filter(g => g.type === 'Polygon' || g.type === 'MultiPolygon')
      .flatMap(extractPolygonRings)
  }
  return []
}

/**
 * Compute distinct outer administrative borders (MultiLineString) for each province
 * by cancelling shared internal edges between neighboring communes.
 */
function buildProvinceOutlines(features) {
  const byProv = new Map()
  for (const f of features) {
    const cp = f.properties.code_province || f.properties.province
    if (!byProv.has(cp)) {
      byProv.set(cp, {
        code_province: cp,
        province: f.properties.province,
        province_ar: f.properties.province_ar,
        list: [],
      })
    }
    byProv.get(cp).list.push(f)
  }

  const fmt = ([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`
  const outlineFeatures = []

  for (const { code_province, province, province_ar, list } of byProv.values()) {
    const edgeCounts = new Map()
    const directed = []

    for (const f of list) {
      for (const poly of f._polygons) {
        for (const ring of poly) {
          for (let i = 0; i < ring.length - 1; i++) {
            const p1 = ring[i]
            const p2 = ring[i + 1]
            const k1 = fmt(p1)
            const k2 = fmt(p2)
            if (k1 === k2) continue
            const undir = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`
            edgeCounts.set(undir, (edgeCounts.get(undir) || 0) + 1)
            directed.push({ p1, p2, k1, k2, undir })
          }
        }
      }
    }

    const adj = new Map()
    for (const e of directed) {
      if (edgeCounts.get(e.undir) !== 1) continue
      if (!adj.has(e.k1)) adj.set(e.k1, [])
      adj.get(e.k1).push({ p1: e.p1, p2: e.p2, k2: e.k2 })
    }

    const lines = []
    let minLon = Infinity
    let minLat = Infinity
    let maxLon = -Infinity
    let maxLat = -Infinity

    while (adj.size > 0) {
      const startKey = adj.keys().next().value
      const firstList = adj.get(startKey)
      const firstEdge = firstList.pop()
      if (firstList.length === 0) adj.delete(startKey)

      const line = [firstEdge.p1, firstEdge.p2]
      let currKey = firstEdge.k2

      while (adj.has(currKey)) {
        const nextList = adj.get(currKey)
        const nextEdge = nextList.pop()
        if (nextList.length === 0) adj.delete(currKey)
        line.push(nextEdge.p2)
        currKey = nextEdge.k2
      }

      for (const [lon, lat] of line) {
        if (lon < minLon) minLon = lon
        if (lon > maxLon) maxLon = lon
        if (lat < minLat) minLat = lat
        if (lat > maxLat) maxLat = lat
      }
      lines.push(line)
    }

    outlineFeatures.push({
      type: 'Feature',
      properties: {
        code_province,
        province,
        province_ar,
        center: [(minLat + maxLat) / 2, (minLon + maxLon) / 2],
      },
      geometry: {
        type: 'MultiLineString',
        coordinates: lines,
      },
    })
  }

  return { type: 'FeatureCollection', features: outlineFeatures }
}

function computeBBox(polygons) {
  let minLon = Infinity
  let minLat = Infinity
  let maxLon = -Infinity
  let maxLat = -Infinity
  for (const poly of polygons) {
    for (const ring of poly) {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon
        if (lon > maxLon) maxLon = lon
        if (lat < minLat) minLat = lat
        if (lat > maxLat) maxLat = lat
      }
    }
  }
  return [minLon, minLat, maxLon, maxLat]
}

function computePolygonCenter(polygons, bbox) {
  let bestRing = null
  let bestArea = 0
  for (const poly of polygons) {
    const ring = poly[0]
    if (!ring || ring.length < 3) continue
    let area = 0
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
    }
    const absArea = Math.abs(area) * 0.5
    if (absArea > bestArea) {
      bestArea = absArea
      bestRing = ring
    }
  }
  if (bestRing && bestArea > 0) {
    let cx = 0
    let cy = 0
    let signed = 0
    for (let i = 0, j = bestRing.length - 1; i < bestRing.length; j = i++) {
      const x0 = bestRing[j][0]
      const y0 = bestRing[j][1]
      const x1 = bestRing[i][0]
      const y1 = bestRing[i][1]
      const cross = x0 * y1 - x1 * y0
      signed += cross
      cx += (x0 + x1) * cross
      cy += (y0 + y1) * cross
    }
    const factor = 3 * signed
    if (Math.abs(factor) > 1e-12) {
      const lon = cx / factor
      const lat = cy / factor
      if (lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3]) {
        return [lat, lon]
      }
    }
  }
  return [(bbox[1] + bbox[3]) / 2, (bbox[0] + bbox[2]) / 2]
}

function pointInRing(lon, lat, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function pointInPolygon(lon, lat, poly) {
  if (!poly.length || !pointInRing(lon, lat, poly[0])) return false
  for (let h = 1; h < poly.length; h++) {
    if (pointInRing(lon, lat, poly[h])) return false
  }
  return true
}

/**
 * Find the matching commune feature for GPS coordinates (lat, lon).
 */
export function findCommuneForPoint(lat, lon, features) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  for (const f of features) {
    const [minLon, minLat, maxLon, maxLat] = f._bbox
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue
    for (const poly of f._polygons) {
      if (pointInPolygon(lon, lat, poly)) return f
    }
  }
  return null
}

let cachedTerritoryPromise = null

/**
 * Load and join communes_TTA_complet.geojson (149 communes) with ivt_table_officielle.json.
 */
export function loadTerritoryData() {
  if (cachedTerritoryPromise) return cachedTerritoryPromise
  cachedTerritoryPromise = Promise.all([
    fetch('/data/communes_TTA_complet.geojson').then(r => {
      if (!r.ok) throw new Error(`GeoJSON HTTP ${r.status}`)
      return r.json()
    }),
    fetch('/data/ivt_table_officielle.json').then(r => {
      if (!r.ok) throw new Error(`IVT JSON HTTP ${r.status}`)
      return r.json()
    }),
  ])
    .then(([geo, ivtRows]) => {
      const ivtMap = new Map()
      for (const row of ivtRows) {
        const key = normalizeCommuneCode(row.commune_code)
        if (key) ivtMap.set(key, row)
      }

      const features = (geo.features || [])
        .filter(f => {
          const p = f.properties || {}
          const key = normalizeCommuneCode(p.code)
          return (p.p_ensemble != null && p.p_ensemble > 0) || ivtMap.has(key)
        })
        .map(f => {
          const p = f.properties || {}
          const normCode = normalizeCommuneCode(p.code)
          const ivtRow = ivtMap.get(normCode) || {
            commune_code: normCode,
            expected: 0.5,
            received: 0,
            ivt: 0.5,
            internet_access: 0,
            precarity: 0,
          }
          const polygons = extractPolygonRings(f.geometry)
          const bbox = computeBBox(polygons)
          const center = computePolygonCenter(polygons, bbox)
          return {
            ...f,
            _polygons: polygons,
            _bbox: bbox,
            _center: center,
            properties: {
              ...p,
              normCode,
              province: p.province || PROVINCES_MAP[p.code_province] || p.code_province || 'Inconnue',
              province_ar: p.province_ar || PROVINCES_AR[p.code_province] || p.province || '',
              ivtData: ivtRow,
            },
          }
        })

      const provinceOutlines = buildProvinceOutlines(features)
      return { features, ivtMap, provinceOutlines }
    })
    .catch(err => {
      cachedTerritoryPromise = null
      throw err
    })

  return cachedTerritoryPromise
}

// Regional fallback incidents across the 8 TTA provinces spanning today, week, month, and history
const mkFallback = (id, type, urgency, commune, communeCode, lat, lon, hoursAgo, src, status, desc) => ({
  id,
  type,
  urgency,
  commune,
  commune_code: communeCode,
  lat,
  lon,
  created: Date.now() - hoursAgo * HOUR_MS,
  src,
  status,
  desc,
  isFallbackSeed: true,
})

const REGIONAL_FALLBACK_EXTRA = [
  // Grappe 1 : Tanger Médina / Centre (7 incidents proches pour zoom satellite >= 13)
  mkFallback('SCN-0101', 'road', 'critical', 'Tanger Médina', 'MA-01-511-0107', 35.7852, -5.8136, 2, 'whatsapp', 'new', 'Affaissement pavés Rue de la Kasbah'),
  mkFallback('SCN-0102', 'water', 'critical', 'Tanger Médina', 'MA-01-511-0107', 35.7834, -5.8118, 5, 'whatsapp', 'assigned', 'Fuite conduite principale Petit Socco'),
  mkFallback('SCN-0103', 'waste', 'medium', 'Tanger Médina', 'MA-01-511-0107', 35.7819, -5.8142, 11, 'app', 'progress', 'Bennes saturées près du Grand Socco'),
  mkFallback('SCN-0104', 'light', 'high', 'Tanger Médina', 'MA-01-511-0107', 35.7868, -5.8104, 38, 'whatsapp', 'new', 'Ruelle sans éclairage public Dar Baroud'),
  mkFallback('SCN-0105', 'road', 'low', 'Tanger Médina', 'MA-01-511-0107', 35.7805, -5.8086, 95, 'app', 'assigned', 'Bordure de trottoir descellée Boulevard Pasteur'),
  mkFallback('SCN-0106', 'coast', 'medium', 'Tanger Médina', 'MA-01-511-0107', 35.7881, -5.8072, 340, 'whatsapp', 'progress', 'Évacuation pluviale bouchée corniche du port'),
  mkFallback('SCN-0107', 'water', 'low', 'Tanger Médina', 'MA-01-511-0107', 35.7841, -5.8165, 980, 'app', 'resolved', 'Regard endommagé réparé Rue d’Italie'),

  // Grappe 2 : Gueznaia (6 incidents proches)
  mkFallback('SCN-0108', 'road', 'critical', 'Gueznaia', 'MA-01-511-0109', 35.6768, -5.9012, 3, 'whatsapp', 'new', 'Nid-de-poule profond carrefour Zone Franche'),
  mkFallback('SCN-0109', 'water', 'high', 'Gueznaia', 'MA-01-511-0109', 35.6795, -5.8975, 10, 'whatsapp', 'assigned', 'Débordement réseau assainissement secteur B'),
  mkFallback('SCN-0110', 'light', 'medium', 'Gueznaia', 'MA-01-511-0109', 35.6736, -5.9044, 52, 'app', 'new', 'Cinq candélabres hors service avenue Moulay Rachid'),
  mkFallback('SCN-0111', 'waste', 'critical', 'Gueznaia', 'MA-01-511-0109', 35.6814, -5.8938, 120, 'whatsapp', 'progress', 'Dépôt sauvage encombrant voie d’accès'),
  mkFallback('SCN-0112', 'road', 'medium', 'Gueznaia', 'MA-01-511-0109', 35.6751, -5.8952, 410, 'app', 'assigned', 'Signalisation horizontale effacée rond-point'),
  mkFallback('SCN-0113', 'water', 'low', 'Gueznaia', 'MA-01-511-0109', 35.6782, -5.9061, 1100, 'whatsapp', 'resolved', 'Vanne fuite réparée lotissement Al Irfane'),

  // Grappe 3 : Tétouan Centre (6 incidents proches)
  mkFallback('SCN-0114', 'water', 'critical', 'Tétouan', 'MA-01-571-0111', 35.5718, -5.3674, 4, 'whatsapp', 'new', 'Rupture canalisation place Al Feddan'),
  mkFallback('SCN-0115', 'light', 'medium', 'Tétouan', 'MA-01-571-0111', 35.5742, -5.3642, 15, 'app', 'assigned', 'Panne éclairage avenue Mohammed V'),
  mkFallback('SCN-0116', 'waste', 'high', 'Tétouan', 'MA-01-571-0111', 35.5701, -5.3618, 64, 'whatsapp', 'progress', 'Conteneurs renversés quartier Ensanche'),
  mkFallback('SCN-0117', 'road', 'low', 'Tétouan', 'MA-01-571-0111', 35.5758, -5.3705, 210, 'app', 'new', 'Dalle descellée près de Bab Okla'),
  mkFallback('SCN-0118', 'road', 'medium', 'Tétouan', 'MA-01-571-0111', 35.5689, -5.3691, 480, 'whatsapp', 'assigned', 'Chaussée dégradée quartier Touabel'),
  mkFallback('SCN-0119', 'light', 'low', 'Tétouan', 'MA-01-571-0111', 35.5764, -5.3615, 940, 'app', 'resolved', 'Câble électrique sécurisé suite aux vents'),

  // Grappe 4 : Larache (5 incidents proches)
  mkFallback('SCN-0120', 'road', 'critical', 'Larache', 'MA-01-331-0103', 35.1912, -6.1538, 6, 'app', 'new', 'Effondrement bordure rue près du port'),
  mkFallback('SCN-0121', 'water', 'high', 'Larache', 'MA-01-331-0103', 35.1885, -6.1489, 17, 'whatsapp', 'assigned', 'Infiltration eau potable Place de la Libération'),
  mkFallback('SCN-0122', 'waste', 'medium', 'Larache', 'MA-01-331-0103', 35.1849, -6.1452, 74, 'whatsapp', 'progress', 'Collecte retardée quartier Hay Al Wafaa'),
  mkFallback('SCN-0123', 'light', 'low', 'Larache', 'MA-01-331-0103', 35.1816, -6.1415, 290, 'app', 'new', 'Lampadaire clignotant avenue Hassan II'),
  mkFallback('SCN-0124', 'coast', 'medium', 'Larache', 'MA-01-331-0103', 35.1941, -6.1502, 1050, 'whatsapp', 'resolved', 'Nettoyage accès plage Ras Rmel terminé'),

  // Grappe 5 : Al Hoceïma (5 incidents proches)
  mkFallback('SCN-0125', 'water', 'critical', 'Al Hoceïma', 'MA-01-051-0101', 35.2478, -3.9324, 7, 'whatsapp', 'new', 'Rupture conduite quartier Sidi Abid'),
  mkFallback('SCN-0126', 'coast', 'high', 'Al Hoceïma', 'MA-01-051-0101', 35.2452, -3.9278, 19, 'app', 'assigned', 'Érosion escalier accès Cala Bonita'),
  mkFallback('SCN-0127', 'road', 'medium', 'Al Hoceïma', 'MA-01-051-0101', 35.2495, -3.9355, 88, 'whatsapp', 'progress', 'Fissure chaussée secteur Barrio Obrero'),
  mkFallback('SCN-0128', 'light', 'low', 'Al Hoceïma', 'MA-01-051-0101', 35.2431, -3.9368, 360, 'app', 'new', 'Projecteur en panne Place Mohammed VI'),
  mkFallback('SCN-0129', 'waste', 'medium', 'Al Hoceïma', 'MA-01-051-0101', 35.2414, -3.9301, 860, 'whatsapp', 'resolved', 'Point de tri remis en état secteur Mirador'),

  // Répartition complémentaire sur les autres provinces TTA
  mkFallback('SCN-0130', 'light', 'medium', 'Ksar Sghir', 'MA-01-227-0505', 35.844, -5.562, 54, 'whatsapp', 'progress', 'Panne éclairage public route côtière'),
  mkFallback('SCN-0131', 'waste', 'high', 'Martil', 'MA-01-573-0103', 35.619, -5.276, 82, 'whatsapp', 'assigned', 'Accumulation déchets verts corniche'),
  mkFallback('SCN-0132', 'coast', 'critical', 'Imzouren', 'MA-01-051-0105', 35.146, -3.854, 190, 'app', 'new', 'Ravinement pluvial menaçant la voie principale'),
  mkFallback('SCN-0133', 'road', 'medium', 'Ksar El Kebir', 'MA-01-331-0101', 35.004, -5.905, 310, 'whatsapp', 'progress', 'Nids-de-poule répétés près du souk central'),
  mkFallback('SCN-0134', 'water', 'low', 'Anjra', 'MA-01-227-0305', 35.684, -5.535, 480, 'app', 'resolved', 'Regard d’assainissement obstrué'),
  mkFallback('SCN-0135', 'waste', 'medium', 'Chefchaouen', 'MA-01-151-0101', 35.171, -5.264, 1250, 'app', 'resolved', 'Point de collecte saturé Bab El Ain'),
]

/**
 * Normalize a backend or local report object into a consistent structure.
 */
export function normalizeReport(r, idx = 0) {
  const lat = Number(r.lat ?? r.latitude)
  const lon = Number(r.lon ?? r.lng ?? r.longitude)
  const rawCreated = r.created ?? r.created_at ?? r.timestamp ?? r.date
  const created =
    typeof rawCreated === 'number'
      ? rawCreated
      : rawCreated
        ? Date.parse(rawCreated) || Date.now()
        : Date.now()
  return {
    id: r.tracking_code || r.id || `REP-${idx + 1}`,
    type: r.type || r.category || 'road',
    urgency: r.urgency || r.priority || 'medium',
    status: r.status || 'new',
    desc: r.desc || r.description || '',
    commune: r.commune || r.commune_name || '',
    commune_code: normalizeCommuneCode(r.commune_code || r.code || ''),
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    created,
    src: r.src || r.source || 'app',
    assignee: r.assignee || null,
    isFallbackSeed: Boolean(r.isFallbackSeed),
  }
}

/**
 * Fetch GET /reports from backend, falling back cleanly to local store alerts + regional seed.
 */
export async function fetchReportsWithFallback(storeAlerts = []) {
  const baseUrl = (import.meta.env?.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 2500)

  try {
    const res = await fetch(`${baseUrl}/reports`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    clearTimeout(timer)
    const ct = res.headers.get('content-type') || ''
    if (!res.ok || !ct.includes('application/json')) {
      throw new Error('Reports API unavailable')
    }
    const payload = await res.json()
    const list = Array.isArray(payload) ? payload : payload?.reports || payload?.data || []
    const normalized = list.map(normalizeReport).filter(r => r.lat !== null && r.lon !== null)
    return { reports: normalized, apiOnline: true }
  } catch {
    clearTimeout(timer)
    const liveIds = new Set(storeAlerts.map(a => a.id))
    const merged = [
      ...storeAlerts.map(normalizeReport),
      ...REGIONAL_FALLBACK_EXTRA.filter(r => !liveIds.has(r.id)).map(normalizeReport),
    ]
    return { reports: merged, apiOnline: false }
  }
}

export function filterReportsByWindow(reports, windowKey, now = Date.now()) {
  const win = TIME_WINDOWS.find(w => w.key === windowKey) || TIME_WINDOWS[3]
  if (!Number.isFinite(win.maxAgeMs)) return reports
  const cutoff = now - win.maxAgeMs
  return reports.filter(r => r.created >= cutoff)
}

function resolveReportCommuneCode(report, features, nameIndex) {
  if (report.commune_code) return report.commune_code
  if (report.lat != null && report.lon != null) {
    const match = findCommuneForPoint(report.lat, report.lon, features)
    if (match) return match.properties.normCode
  }
  if (report.commune) {
    const k = report.commune.trim().toLowerCase()
    if (nameIndex.has(k)) return nameIndex.get(k)
  }
  return ''
}

/**
 * Compute dynamic commune and province statistics for the active temporal window.
 */
export function computeSpatialStats(features, filteredReports, windowKey, apiOnline, totalReportsCount) {
  const win = TIME_WINDOWS.find(w => w.key === windowKey) || TIME_WINDOWS[3]
  const nameIndex = new Map()
  for (const f of features) {
    const n = (f.properties.name_fr || '').trim().toLowerCase()
    if (n) nameIndex.set(n, f.properties.normCode)
  }

  const liveCounts = new Map()
  const extraNewCounts = new Map()
  for (const r of filteredReports) {
    const code = resolveReportCommuneCode(r, features, nameIndex)
    if (!code) continue
    liveCounts.set(code, (liveCounts.get(code) || 0) + 1)
    if (!r.isFallbackSeed && !String(r.id).startsWith('SCN-014') && r.id !== 'SCN-0150') {
      extraNewCounts.set(code, (extraNewCounts.get(code) || 0) + 1)
    }
  }

  const usePureApiCounts = apiOnline && totalReportsCount >= 100
  const communeStats = new Map()
  const provinceAgg = new Map()

  for (const f of features) {
    const p = f.properties
    const code = p.normCode
    const base = p.ivtData
    const areaKm2 = Math.max(0.1, Number(p.superficie_km2) || 1)
    const liveInWindow = liveCounts.get(code) || 0
    const extraNew = extraNewCounts.get(code) || 0

    let received
    let expected
    let ivt

    if (windowKey === 'all') {
      expected = Number(base.expected) || 0.5
      received = usePureApiCounts ? Math.max(base.received, liveInWindow) : base.received + extraNew
      ivt =
        received === base.received
          ? Number(base.ivt)
          : Number(((received + 0.5) / (expected + 0.5)).toFixed(3))
    } else if (usePureApiCounts) {
      expected = Number(Math.max(0.5, base.expected * win.baselineFactor).toFixed(1))
      received = liveInWindow
      ivt = Number(((received + 0.5) / (expected + 0.5)).toFixed(3))
    } else {
      expected = Number(Math.max(0.5, base.expected * win.baselineFactor).toFixed(1))
      received = Math.round(base.received * win.baselineFactor) + liveInWindow
      ivt = Number(((received + 0.5) / (expected + 0.5)).toFixed(3))
    }

    const density = received / areaKm2

    communeStats.set(code, {
      code,
      name_fr: p.name_fr,
      name_ar: p.name_ar,
      province: p.province,
      province_ar: p.province_ar,
      code_province: p.code_province,
      received,
      expected,
      ivt,
      internet_access: base.internet_access,
      precarity: base.precarity,
      density,
      areaKm2,
      liveIncidents: liveInWindow,
    })

    const cp = p.code_province || p.province
    if (!provinceAgg.has(cp)) {
      provinceAgg.set(cp, {
        code_province: cp,
        province: p.province,
        province_ar: p.province_ar,
        totalReceived: 0,
        totalExpected: 0,
        sumIvt: 0,
        communeCount: 0,
        totalAreaKm2: 0,
        liveIncidents: 0,
      })
    }
    const pa = provinceAgg.get(cp)
    pa.totalReceived += received
    pa.totalExpected += expected
    pa.sumIvt += ivt
    pa.communeCount += 1
    pa.totalAreaKm2 += areaKm2
    pa.liveIncidents += liveInWindow
  }

  const provinceStats = new Map()
  for (const [cp, pa] of provinceAgg.entries()) {
    provinceStats.set(cp, {
      ...pa,
      avgIvt: Number((pa.sumIvt / Math.max(1, pa.communeCount)).toFixed(3)),
      density: pa.totalReceived / Math.max(1, pa.totalAreaKm2),
    })
  }

  return { communeStats, provinceStats }
}

export function getScaleColor(value, scale) {
  for (const step of scale) {
    if (value < step.max) return step.color
  }
  return scale[scale.length - 1].color
}
