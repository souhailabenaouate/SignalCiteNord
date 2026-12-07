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
  critical: '#E9AD17',
  high: '#EEDD55',
  medium: '#095BAF',
  low: '#062A78',
  resolved: '#10b981',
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
      byProv.set(cp, { code_province: cp, province: f.properties.province, list: [] })
    }
    byProv.get(cp).list.push(f)
  }

  const fmt = ([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`
  const outlineFeatures = []

  for (const { code_province, province, list } of byProv.values()) {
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
          return {
            ...f,
            _polygons: polygons,
            _bbox: computeBBox(polygons),
            properties: {
              ...p,
              normCode,
              province: p.province || PROVINCES_MAP[p.code_province] || p.code_province || 'Inconnue',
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
  mkFallback('SCN-0131', 'water', 'critical', 'Al Hoceïma', 'MA-01-051-0101', 35.244, -3.932, 8, 'whatsapp', 'new', 'Rupture conduite eau potable quartier Sidi Abid'),
  mkFallback('SCN-0132', 'road', 'high', 'Larache', 'MA-01-331-0103', 35.178, -6.142, 16, 'app', 'assigned', 'Affaissement chaussée avenue Mohammed V'),
  mkFallback('SCN-0133', 'light', 'medium', 'Ksar Sghir', 'MA-01-227-0505', 35.844, -5.562, 54, 'whatsapp', 'progress', 'Panne éclairage public route côtière'),
  mkFallback('SCN-0134', 'waste', 'high', 'Martil', 'MA-01-573-0103', 35.619, -5.276, 82, 'whatsapp', 'assigned', 'Accumulation déchets verts corniche'),
  mkFallback('SCN-0135', 'coast', 'critical', 'Imzouren', 'MA-01-051-0105', 35.146, -3.854, 190, 'app', 'new', 'Ravinement pluvial menaçant la voie principale'),
  mkFallback('SCN-0136', 'road', 'medium', 'Ksar El Kebir', 'MA-01-331-0101', 35.004, -5.905, 310, 'whatsapp', 'progress', 'Nids-de-poule répétés près du souk central'),
  mkFallback('SCN-0137', 'water', 'low', 'Anjra', 'MA-01-227-0305', 35.684, -5.535, 480, 'app', 'resolved', 'Regard d’assainissement obstrué'),
  mkFallback('SCN-0138', 'light', 'high', 'Tétouan', 'MA-01-571-0111', 35.576, -5.362, 920, 'whatsapp', 'resolved', 'Câble électrique endommagé suite aux vents'),
  mkFallback('SCN-0139', 'waste', 'medium', 'Chefchaouen', 'MA-01-151-0101', 35.171, -5.264, 1250, 'app', 'resolved', 'Point de collecte saturé Bab El Ain'),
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
    id: r.id || `REP-${idx + 1}`,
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
  const baseUrl = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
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
