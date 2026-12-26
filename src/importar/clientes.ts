// Importación masiva de clientes desde CSV/XLSX (maestro de clientes). Lógica pura, sin navegador.
import { normalizar, textoCelda } from './valores'

export type Regimen = 'monotributo' | 'responsable_inscripto' | 'exento' | 'no_inscripto'

export type CampoCliente = {
  id: 'cuit' | 'razon_social' | 'regimen' | 'categoria' | 'domicilio' | 'localidad' | 'provincia' | 'cp' | 'actividad_codigo' | 'actividad' | 'cur' | 'notas'
  etiqueta: string
  alias: string[] // ya normalizados (sin acentos, minúsculas, sin símbolos)
}

export const CAMPOS_CLIENTE: CampoCliente[] = [
  { id: 'cuit', etiqueta: 'CUIT', alias: ['cuit', 'cuil', 'cuitcuil', 'cuitcuilcdi', 'nrocuit', 'numerodecuit', 'documento', 'nrodocumento'] },
  { id: 'razon_social', etiqueta: 'Razón social', alias: ['razonsocial', 'denominacion', 'nombreyapellido', 'apellidoynombre', 'apellidoynombrerazonsocial', 'nombre', 'cliente', 'razon'] },
  { id: 'regimen', etiqueta: 'Régimen', alias: ['regimen', 'condicionfrenteaiva', 'condicioniva', 'condicionanteiva', 'tipodecontribuyente', 'situacion', 'condicion'] },
  { id: 'categoria', etiqueta: 'Categoría monotributo', alias: ['categoria', 'categoriamonotributo', 'categmonotributo', 'catmonotributo', 'categoriadelmonotributo'] },
  { id: 'domicilio', etiqueta: 'Domicilio', alias: ['domicilio', 'domiciliofiscal', 'direccion', 'calle', 'calleynumero'] },
  { id: 'localidad', etiqueta: 'Localidad', alias: ['localidad', 'ciudad', 'partido'] },
  { id: 'provincia', etiqueta: 'Provincia', alias: ['provincia', 'jurisdiccion', 'provinciaprovincia'] },
  { id: 'cp', etiqueta: 'Código postal', alias: ['cp', 'codigopostal', 'codpostal', 'cpostal', 'codigopostalcp'] },
  { id: 'actividad_codigo', etiqueta: 'Código de actividad', alias: ['codigodeactividad', 'codactividad', 'codigoactividad', 'actividadcodigo', 'codigoafip', 'codigoarca', 'codnaes', 'naes', 'clanae'] },
  { id: 'actividad', etiqueta: 'Actividad principal', alias: ['actividadprincipal', 'actividad', 'descripcionactividad', 'actividaddescripcion', 'descripciondeactividad'] },
  { id: 'cur', etiqueta: 'CUR (Código Único de Revista)', alias: ['cur', 'codigounicoderevista', 'codunicoderevista'] },
  { id: 'notas', etiqueta: 'Notas', alias: ['notas', 'observaciones', 'comentarios'] },
]

export type ClienteImport = {
  fila: number
  cuit: string
  razon_social: string
  regimen: Regimen | null
  categoria_monotributo: string | null
  domicilio: string | null
  localidad: string | null
  provincia: string | null
  codigo_postal: string | null
  actividad_codigo: string | null
  actividad_principal: string | null
  cur: string | null
  notas: string | null
}

export type RechazoCliente = { fila: number; motivo: string }

export function cuitValido(v: string): boolean {
  if (!/^[0-9]{11}$/.test(v)) return false
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  let suma = 0
  for (let i = 0; i < 10; i++) suma += Number(v[i]) * pesos[i]
  let dv = 11 - (suma % 11)
  if (dv === 11) dv = 0
  if (dv === 10) return false
  return dv === Number(v[10])
}

// Una celda de CUIT puede venir como 20-12345678-9, "20123456789", o como número de Excel (2.0123456789e10).
export function cuitDeCelda(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(Math.round(v))
  return textoCelda(v).replace(/\D/g, '')
}

export function regimenDeTexto(v: string): Regimen | null | undefined {
  const n = normalizar(v)
  if (n === '') return null
  if (n.includes('monotribut') || n === 'mt' || n === 'rm') return 'monotributo'
  if (n.includes('noinscri') || n === 'ni') return 'no_inscripto'
  if (n.includes('exent')) return 'exento'
  if (n.includes('responsableinscripto') || n.includes('respinscripto') || n === 'ri' || n === 'iva' || n.includes('ivainscripto')) return 'responsable_inscripto'
  return undefined // texto que no se reconoce
}

export function categoriaDeTexto(v: string): string | null | undefined {
  const s = v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase()
  if (s === '') return null
  const m = /^(?:CAT(?:EGORIA)?\.?\s*)?([A-K])$/.exec(s)
  return m ? m[1] : undefined
}

export function encontrarEncabezadoClientes(filas: unknown[][]): number {
  let mejor = -1
  let puntajeMejor = 0
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const norm = filas[i].map(normalizar)
    const hay = (id: CampoCliente['id']) => CAMPOS_CLIENTE.find((c) => c.id === id)!.alias.some((a) => norm.includes(a))
    if (!hay('cuit')) continue
    const puntaje = CAMPOS_CLIENTE.filter((c) => c.alias.some((a) => norm.includes(a))).length
    if (puntaje > puntajeMejor) {
      puntajeMejor = puntaje
      mejor = i
    }
  }
  return mejor
}

export function detectarColumnasClientes(encabezado: unknown[]): Record<string, number> {
  const norm = encabezado.map(normalizar)
  const mapa: Record<string, number> = {}
  const usadas = new Set<number>()
  for (const c of CAMPOS_CLIENTE) {
    let idx = -1
    for (const a of c.alias) {
      const i = norm.indexOf(a)
      if (i >= 0 && !usadas.has(i)) {
        idx = i
        break
      }
    }
    if (idx >= 0) usadas.add(idx)
    mapa[c.id] = idx
  }
  return mapa
}

export const MAX_CLIENTES_IMPORT = 1000

export type ResultadoClientes = { validos: ClienteImport[]; rechazos: RechazoCliente[]; repetidos: number }

// filas: todas las filas del archivo; encabezado: índice de la fila de títulos; mapa: campo -> columna (-1 = no está).
export function validarClientes(filas: unknown[][], encabezado: number, mapa: Record<string, number>): ResultadoClientes {
  const validos: ClienteImport[] = []
  const rechazos: RechazoCliente[] = []
  const vistos = new Set<string>()
  let repetidos = 0
  const celda = (f: unknown[], id: string): string => (mapa[id] >= 0 ? textoCelda(f[mapa[id]]) : '')
  const o = (s: string): string | null => (s.trim() === '' ? null : s.trim())

  for (let i = encabezado + 1; i < filas.length; i++) {
    const f = filas[i]
    if (!f.some((c) => c !== null && String(c).trim() !== '')) continue
    const nroFila = i + 1
    const cuit = mapa.cuit >= 0 ? cuitDeCelda(f[mapa.cuit]) : ''
    if (!cuitValido(cuit)) {
      rechazos.push({ fila: nroFila, motivo: cuit === '' ? 'Falta el CUIT.' : `CUIT inválido (${cuit}). Revisá los dígitos.` })
      continue
    }
    if (vistos.has(cuit)) {
      repetidos++
      rechazos.push({ fila: nroFila, motivo: `El CUIT ${cuit} está repetido en el archivo; se usó la primera fila.` })
      continue
    }
    const razon = celda(f, 'razon_social').replace(/\s+/g, ' ').trim()
    if (razon === '') {
      rechazos.push({ fila: nroFila, motivo: 'Falta la razón social.' })
      continue
    }
    if (razon.length > 160) {
      rechazos.push({ fila: nroFila, motivo: 'La razón social supera los 160 caracteres.' })
      continue
    }
    const reg = regimenDeTexto(celda(f, 'regimen'))
    if (reg === undefined) {
      rechazos.push({ fila: nroFila, motivo: `Régimen no reconocido («${celda(f, 'regimen')}»). Usá Monotributo, Responsable inscripto, Exento o No inscripto.` })
      continue
    }
    let cat = categoriaDeTexto(celda(f, 'categoria'))
    if (cat === undefined) {
      rechazos.push({ fila: nroFila, motivo: `Categoría de monotributo inválida («${celda(f, 'categoria')}»). Va de la A a la K.` })
      continue
    }
    if (cat && reg && reg !== 'monotributo') cat = null // la categoría solo aplica a monotributo
    const cp = celda(f, 'cp').replace(/\.0$/, '').trim()
    if (cp !== '' && !/^[A-Za-z0-9 ]{3,10}$/.test(cp)) {
      rechazos.push({ fila: nroFila, motivo: `Código postal inválido («${cp}»).` })
      continue
    }
    const cod = celda(f, 'actividad_codigo').replace(/\D/g, '')
    if (cod.length > 8) {
      rechazos.push({ fila: nroFila, motivo: 'El código de actividad tiene demasiados dígitos.' })
      continue
    }
    const domicilio = o(celda(f, 'domicilio'))
    const actividad = o(celda(f, 'actividad'))
    if ((domicilio?.length ?? 0) > 200 || (actividad?.length ?? 0) > 200) {
      rechazos.push({ fila: nroFila, motivo: 'El domicilio o la actividad superan los 200 caracteres.' })
      continue
    }
    const cur = celda(f, 'cur').replace(/\D/g, '')
    if (cur !== '' && !/^[0-9]{11,12}$/.test(cur)) {
      rechazos.push({ fila: nroFila, motivo: `CUR inválido («${celda(f, 'cur')}»): tiene que tener 11 o 12 dígitos.` })
      continue
    }
    vistos.add(cuit)
    validos.push({
      fila: nroFila,
      cuit,
      razon_social: razon,
      regimen: reg,
      categoria_monotributo: cat ?? null,
      domicilio,
      localidad: o(celda(f, 'localidad')),
      provincia: o(celda(f, 'provincia')),
      codigo_postal: cp === '' ? null : cp,
      actividad_codigo: cod === '' ? null : cod,
      actividad_principal: actividad,
      cur: cur === '' ? null : cur,
      notas: o(celda(f, 'notas')),
    })
  }
  return { validos, rechazos, repetidos }
}

// Campos que se actualizan en un cliente existente: solo los que el archivo trae con dato (nunca se pisa con vacío).
export function cambiosParaExistente(c: ClienteImport): Record<string, string | null> {
  const out: Record<string, string | null> = { razon_social: c.razon_social }
  if (c.regimen) {
    out.regimen = c.regimen
    out.categoria_monotributo = c.regimen === 'monotributo' ? c.categoria_monotributo : null
  } else if (c.categoria_monotributo) {
    out.categoria_monotributo = c.categoria_monotributo
  }
  for (const k of ['domicilio', 'localidad', 'provincia', 'codigo_postal', 'actividad_codigo', 'actividad_principal', 'cur', 'notas'] as const) {
    if (c[k]) out[k] = c[k]
  }
  return out
}

export function plantillaClientesCsv(): string {
  return [
    'CUIT;Razón social;Régimen;Categoría;Domicilio;Localidad;Provincia;CP;Código de actividad;Actividad principal',
    '27111222334;Pérez Juan;Monotributo;C;Av. Corrientes 1234;CABA;Ciudad Autónoma de Buenos Aires;1043;620100;Servicios de consultores en informática',
    '30711111111;Ejemplo S.R.L.;Responsable inscripto;;San Martín 500;Rosario;Santa Fe;2000;471110;Venta al por menor en comercios no especializados',
    '',
  ].join('\r\n')
}
