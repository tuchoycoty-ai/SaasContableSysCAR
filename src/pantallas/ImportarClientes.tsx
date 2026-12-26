import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Cliente, Estudio } from '../lib/types'
import { descargarCsv, formatoCuit, mensajeDb } from '../lib/utiles'
import { leerArchivo, type Leido } from '../importar/leer'
import {
  CAMPOS_CLIENTE, MAX_CLIENTES_IMPORT, cambiosParaExistente, detectarColumnasClientes, encontrarEncabezadoClientes,
  plantillaClientesCsv, validarClientes,
} from '../importar/clientes'

type Props = { estudio: Estudio; clientes: Cliente[]; onListo: () => void }

// Importación masiva de clientes (solo administradores). El archivo se lee en el navegador;
// se revisa todo antes de guardar y los CUIT que ya existen se pueden actualizar sin pisar datos con vacíos.
export default function ImportarClientes({ estudio, clientes, onListo }: Props) {
  const [leido, setLeido] = useState<Leido | null>(null)
  const [encabezado, setEncabezado] = useState(-1)
  const [mapa, setMapa] = useState<Record<string, number>>({})
  const [actualizar, setActualizar] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exito, setExito] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function elegir(archivo: File | undefined) {
    setError(null)
    setExito(null)
    setLeido(null)
    if (!archivo) return
    try {
      const l = await leerArchivo(archivo)
      const enc = encontrarEncabezadoClientes(l.filas)
      if (enc < 0) throw new Error('No encontré la columna de CUIT. Usá la plantilla o revisá que la primera fila tenga títulos.')
      setLeido(l)
      setEncabezado(enc)
      setMapa(detectarColumnasClientes(l.filas[enc]))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo.')
    }
  }

  const resultado = useMemo(() => (leido ? validarClientes(leido.filas, encabezado, mapa) : null), [leido, encabezado, mapa])
  const porCuit = useMemo(() => new Map(clientes.map((c) => [c.cuit, c])), [clientes])
  const nuevos = resultado?.validos.filter((v) => !porCuit.has(v.cuit)) ?? []
  const existentes = resultado?.validos.filter((v) => porCuit.has(v.cuit)) ?? []
  const encabezados = leido ? (leido.filas[encabezado] ?? []).map((c) => String(c ?? '')) : []

  async function guardar() {
    if (!resultado) return
    setError(null)
    setEnviando(true)
    let insertados = 0
    let actualizados = 0
    const fallos: string[] = []
    // Altas en bloques de 200
    for (let i = 0; i < nuevos.length; i += 200) {
      const bloque = nuevos.slice(i, i + 200)
      const { error } = await supabase.from('clients').insert(
        bloque.map((c) => ({
          tenant_id: estudio.id,
          cuit: c.cuit,
          razon_social: c.razon_social,
          regimen: c.regimen,
          categoria_monotributo: c.regimen === 'monotributo' ? c.categoria_monotributo : null,
          domicilio: c.domicilio,
          localidad: c.localidad,
          provincia: c.provincia,
          codigo_postal: c.codigo_postal,
          actividad_codigo: c.actividad_codigo,
          actividad_principal: c.actividad_principal,
          cur: c.cur,
          notas: c.notas,
        })),
      )
      if (error) fallos.push(`Filas ${bloque[0].fila}–${bloque[bloque.length - 1].fila}: ${mensajeDb(error, 'no se pudieron guardar.')}`)
      else insertados += bloque.length
    }
    // Actualizaciones de existentes (de a 10 en paralelo)
    if (actualizar) {
      for (let i = 0; i < existentes.length; i += 10) {
        const grupo = existentes.slice(i, i + 10)
        const res = await Promise.all(
          grupo.map((c) =>
            supabase.from('clients').update(cambiosParaExistente(c)).eq('tenant_id', estudio.id).eq('id', porCuit.get(c.cuit)!.id).select('id'),
          ),
        )
        res.forEach((r, j) => {
          if (r.error || !r.data || r.data.length === 0) fallos.push(`Fila ${grupo[j].fila} (${formatoCuit(grupo[j].cuit)}): no se pudo actualizar.`)
          else actualizados++
        })
      }
    }
    setEnviando(false)
    setExito(`Listo: ${insertados} clientes nuevos y ${actualizados} actualizados.${fallos.length ? ` ${fallos.length} con problemas.` : ''}`)
    if (fallos.length) setError(fallos.slice(0, 8).join(' · '))
    setLeido(null)
    onListo()
  }

  return (
    <>
      <h2>Importar clientes desde un archivo</h2>
      <p className="suave">
        Subí un Excel (.xlsx) o CSV con una fila por cliente. Se reconocen estas columnas: {CAMPOS_CLIENTE.map((c) => c.etiqueta).join(', ')}.
        Solo el CUIT y la razón social son obligatorios.{' '}
        <button type="button" className="secundario" onClick={() => descargarCsv('plantilla-clientes.csv', plantillaClientesCsv().trim().split('\r\n').map((l) => l.split(';')))}>
          Bajar plantilla
        </button>
      </p>
      <input type="file" accept=".csv,.txt,.xlsx" onChange={(e) => elegir(e.target.files?.[0])} />

      {leido && resultado && (
        <div className="aviso">
          <strong>{leido.nombre}</strong>: {resultado.validos.length} filas válidas ({nuevos.length} nuevas, {existentes.length} ya cargadas),{' '}
          {resultado.rechazos.length} con problemas.
          {resultado.validos.length + resultado.rechazos.length > MAX_CLIENTES_IMPORT && (
            <p className="error">El archivo tiene más de {MAX_CLIENTES_IMPORT} filas: dividilo en partes.</p>
          )}
          <p className="suave">
            Columnas detectadas:{' '}
            {CAMPOS_CLIENTE.filter((c) => mapa[c.id] >= 0).map((c) => `${c.etiqueta} ← «${encabezados[mapa[c.id]]}»`).join(' · ')}
          </p>
          {existentes.length > 0 && (
            <label className="casilla">
              <input type="checkbox" checked={actualizar} onChange={(e) => setActualizar(e.target.checked)} />
              <span>Actualizar los {existentes.length} clientes que ya existen (solo con los datos que traiga el archivo; nunca se borra nada)</span>
            </label>
          )}
          {resultado.rechazos.length > 0 && (
            <details>
              <summary>Ver las filas con problemas (no se importan)</summary>
              <ul>
                {resultado.rechazos.slice(0, 50).map((r) => (
                  <li key={r.fila}>Fila {r.fila}: {r.motivo}</li>
                ))}
              </ul>
            </details>
          )}
          <p>
            <button
              onClick={guardar}
              disabled={enviando || resultado.validos.length === 0 || resultado.validos.length + resultado.rechazos.length > MAX_CLIENTES_IMPORT}
            >
              {enviando ? 'Guardando…' : `Importar ${nuevos.length + (actualizar ? existentes.length : 0)} clientes`}
            </button>
          </p>
        </div>
      )}
      {exito && <p className="aviso" role="status">{exito}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
