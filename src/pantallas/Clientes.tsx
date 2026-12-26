import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import {
  CATEGORIAS_MONOTRIBUTO,
  REGIMEN_LABEL,
  type Autorizacion,
  type Cliente,
  type Estudio,
  type Regimen,
} from '../lib/types'
import { cuitValido, ESTADO_LABEL, estadoDelCliente, formatoCuit, mensajeDb, mensajeDeFuncion, soloDigitos } from '../lib/utiles'
import FichaCliente from './FichaCliente'
import ImportarClientes from './ImportarClientes'

type Props = { estudio: Estudio; permisos: string[] }

export default function Clientes({ estudio, permisos }: Props) {
  const esAdmin = permisos.includes('admin')
  const puedeEditar = permisos.includes('clientes.editar')
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [auts, setAuts] = useState<Autorizacion[]>([])
  const [filtro, setFiltro] = useState('')
  const [abierto, setAbierto] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [cuit, setCuit] = useState('')
  const [razon, setRazon] = useState('')
  const [regimen, setRegimen] = useState<Regimen | ''>('')
  const [categoria, setCategoria] = useState('')
  const [domicilio, setDomicilio] = useState('')
  const [localidad, setLocalidad] = useState('')
  const [provincia, setProvincia] = useState('')
  const [cp, setCp] = useState('')
  const [actCod, setActCod] = useState('')
  const [actividad, setActividad] = useState('')

  const [consultando, setConsultando] = useState(false)
  const [infoArca, setInfoArca] = useState<{ domicilio: string; advertencias: string[]; impuestos: string } | null>(null)

  // Consulta el CUIT en el padron de ARCA (desde el servidor) y completa el formulario.
  async function consultarArca() {
    setError(null)
    setInfoArca(null)
    const limpio = soloDigitos(cuit)
    if (!cuitValido(limpio)) return setError('El CUIT no es válido. Revisá los 11 dígitos.')
    setConsultando(true)
    const { data, error: err } = await supabase.functions.invoke('arca-certificados', {
      body: { accion: 'consultar_cuit', tenant_id: estudio.id, cuit: limpio },
    })
    setConsultando(false)
    if (err) return setError(await mensajeDeFuncion(err))
    const r = data as
      | { encontrado: false; error: string }
      | { encontrado: true; persona: { razon_social: string; regimen: Regimen | null; categoria_monotributo: string | null; domicilio: { direccion: string; localidad: string; cp: string; provincia: string } | null; impuestos: { descripcion: string; estado: string }[]; advertencias: string[] } }
    if (!r.encontrado) return setError('ARCA: ' + r.error)
    const p = r.persona
    setRazon(p.razon_social)
    setRegimen(p.regimen ?? '')
    setCategoria(p.categoria_monotributo ?? '')
    if (p.domicilio) {
      setDomicilio(p.domicilio.direccion)
      setLocalidad(p.domicilio.localidad)
      setProvincia(p.domicilio.provincia)
      setCp(p.domicilio.cp)
    }
    const advertencias = [...p.advertencias]
    if (!p.regimen && advertencias.length === 0) advertencias.push('No se pudo determinar el régimen: elegilo a mano.')
    setInfoArca({
      domicilio: p.domicilio ? `${p.domicilio.direccion}, ${p.domicilio.localidad} (${p.domicilio.cp}), ${p.domicilio.provincia}` : 'sin domicilio informado',
      advertencias,
      impuestos: p.impuestos.filter((i) => i.estado === 'AC' || i.estado === '').map((i) => i.descripcion).join(' · '),
    })
  }

  const cargar = useCallback(async () => {
    const [c, a] = await Promise.all([
      supabase
        .from('clients')
        .select('id, tenant_id, cuit, razon_social, regimen, categoria_monotributo, activo, notas, domicilio, localidad, provincia, codigo_postal, actividad_codigo, actividad_principal, cur')
        .eq('tenant_id', estudio.id)
        .order('razon_social'),
      supabase
        .from('client_authorizations')
        .select('id, tenant_id, client_id, estado, vigente_desde, vigente_hasta, observaciones')
        .eq('tenant_id', estudio.id),
    ])
    if (c.error || a.error) setError('No se pudieron cargar los clientes.')
    else {
      setClientes((c.data ?? []) as Cliente[])
      setAuts((a.data ?? []) as Autorizacion[])
    }
    setCargando(false)
  }, [estudio.id])

  useEffect(() => {
    cargar()
  }, [cargar])

  async function agregar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const limpio = soloDigitos(cuit)
    if (!cuitValido(limpio)) return setError('El CUIT no es válido. Revisá los 11 dígitos.')
    const { error } = await supabase.from('clients').insert({
      tenant_id: estudio.id,
      cuit: limpio,
      razon_social: razon.trim(),
      regimen: regimen || null,
      categoria_monotributo: regimen === 'monotributo' && categoria ? categoria : null,
      domicilio: domicilio.trim() || null,
      localidad: localidad.trim() || null,
      provincia: provincia.trim() || null,
      codigo_postal: cp.trim() || null,
      actividad_codigo: soloDigitos(actCod) || null,
      actividad_principal: actividad.trim() || null,
    })
    if (error) {
      return setError(
        error.code === '23505' ? 'Ese CUIT ya está cargado en este estudio.' : mensajeDb(error, 'No se pudo guardar el cliente.'),
      )
    }
    setCuit('')
    setRazon('')
    setRegimen('')
    setCategoria('')
    setDomicilio('')
    setLocalidad('')
    setProvincia('')
    setCp('')
    setActCod('')
    setActividad('')
    cargar()
  }

  const texto = filtro.trim().toLowerCase()
  const digitos = soloDigitos(filtro)
  const visibles = clientes.filter(
    (c) => !texto || (digitos && c.cuit.includes(digitos)) || c.razon_social.toLowerCase().includes(texto),
  )
  const seleccionado = clientes.find((c) => c.id === abierto) ?? null

  return (
    <section>
      <h2>Clientes de {estudio.nombre}</h2>

      {cargando ? (
        <p className="suave">Cargando…</p>
      ) : clientes.length === 0 ? (
        <p className="suave">
          {esAdmin
            ? 'Todavía no hay clientes. Cargá el primero abajo.'
            : 'No tenés clientes asignados todavía. Pedile al administrador que te asigne.'}
        </p>
      ) : (
        <>
          <label>
            Buscar por CUIT o razón social
            <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Ej.: 20-11111111-2 o Pérez" />
          </label>
          <div className="tabla-scroll">
            <table>
              <thead>
                <tr><th>CUIT</th><th>Razón social</th><th>Régimen</th><th>Domicilio</th><th>CP</th><th>Actividad principal</th><th>Autorización</th><th></th></tr>
              </thead>
              <tbody>
                {visibles.map((c) => {
                  const estado = estadoDelCliente(auts.filter((a) => a.client_id === c.id))
                  return (
                    <tr key={c.id}>
                      <td className="nowrap">{formatoCuit(c.cuit)}</td>
                      <td>{c.razon_social}{c.activo ? '' : ' (inactivo)'}</td>
                      <td>
                        {c.regimen ? REGIMEN_LABEL[c.regimen] : '—'}
                        {c.categoria_monotributo ? ` · cat. ${c.categoria_monotributo}` : ''}
                      </td>
                      <td>{[c.domicilio, c.localidad].filter(Boolean).join(', ') || '—'}</td>
                      <td className="nowrap">{c.codigo_postal ?? '—'}</td>
                      <td>{c.actividad_principal ? `${c.actividad_codigo ? c.actividad_codigo + ' · ' : ''}${c.actividad_principal}` : '—'}</td>
                      <td><span className={`badge ${estado}`}>{ESTADO_LABEL[estado]}</span></td>
                      <td><button className="secundario" onClick={() => setAbierto(c.id)}>Abrir</button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {visibles.length === 0 && <p className="suave">Ningún cliente coincide con la búsqueda.</p>}
        </>
      )}

      {seleccionado && (
        <FichaCliente
          key={seleccionado.id}
          cliente={seleccionado}
          auts={auts.filter((a) => a.client_id === seleccionado.id)}
          estudio={estudio}
          esAdmin={esAdmin}
          puedeEditar={puedeEditar}
          onCambio={cargar}
          onCerrar={() => setAbierto(null)}
        />
      )}

      {esAdmin && (
        <>
          <h2>Agregar cliente</h2>
          <form onSubmit={agregar} className="fila cuatro">
            <label>
              CUIT
              <input value={cuit} onChange={(e) => setCuit(e.target.value)} inputMode="numeric" placeholder="20-12345678-9" required />
            </label>
            <label>
              Razón social
              <input value={razon} onChange={(e) => setRazon(e.target.value)} required maxLength={160} />
            </label>
            <label>
              Régimen
              <select value={regimen} onChange={(e) => setRegimen(e.target.value as Regimen | '')}>
                <option value="">Sin definir</option>
                {(Object.keys(REGIMEN_LABEL) as Regimen[]).map((r) => (
                  <option key={r} value={r}>{REGIMEN_LABEL[r]}</option>
                ))}
              </select>
            </label>
            <label>
              Categoría
              <select value={categoria} onChange={(e) => setCategoria(e.target.value)} disabled={regimen !== 'monotributo'}>
                <option value="">—</option>
                {CATEGORIAS_MONOTRIBUTO.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Domicilio
              <input value={domicilio} onChange={(e) => setDomicilio(e.target.value)} maxLength={200} />
            </label>
            <label>
              Localidad
              <input value={localidad} onChange={(e) => setLocalidad(e.target.value)} maxLength={100} />
            </label>
            <label>
              Provincia
              <input value={provincia} onChange={(e) => setProvincia(e.target.value)} maxLength={60} />
            </label>
            <label>
              Código postal
              <input value={cp} onChange={(e) => setCp(e.target.value)} maxLength={10} />
            </label>
            <label>
              Código de actividad
              <input value={actCod} onChange={(e) => setActCod(e.target.value)} inputMode="numeric" maxLength={8} placeholder="620100" />
            </label>
            <label>
              Actividad principal
              <input value={actividad} onChange={(e) => setActividad(e.target.value)} maxLength={200} />
            </label>
            <button>Guardar cliente</button>
          </form>
          <p>
            <button type="button" className="secundario" onClick={consultarArca} disabled={consultando}>
              {consultando ? 'Consultando ARCA…' : 'Completar con datos de ARCA'}
            </button>{' '}
            <span className="suave">Escribí el CUIT y ARCA completa razón social y régimen para evitar errores de tipeo.</span>
          </p>
          {infoArca && (
            <div className="aviso">
              <strong>Datos informados por ARCA</strong> (revisalos antes de guardar).
              <br />Domicilio fiscal: {infoArca.domicilio}
              {infoArca.impuestos && <><br />Impuestos activos: {infoArca.impuestos}</>}
              {infoArca.advertencias.map((a) => <p key={a}>⚠ {a}</p>)}
            </div>
          )}
        </>
      )}
      {esAdmin && <ImportarClientes estudio={estudio} clientes={clientes} onListo={cargar} />}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}
