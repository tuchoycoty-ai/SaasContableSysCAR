import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { fechaCorta, mensajeDb } from '../lib/utiles'

type Link = {
  id: string
  token: string
  prospecto: string
  vence_en: string
  revocado: boolean
  tenant_id: string | null
  accesos: number
  ultimo_acceso: string | null
  creado_en: string
}

function estadoDe(l: Link): { texto: string; clase: string } {
  if (l.revocado) return { texto: 'Revocado', clase: 'suspendido' }
  if (new Date(l.vence_en).getTime() <= Date.now()) return { texto: 'Vencido', clase: 'suspendido' }
  return { texto: l.accesos > 0 ? 'En uso' : 'Sin abrir', clase: 'activo' }
}

// Links de demostración para clientes interesados (solo holding; la base también lo exige).
export default function Demos({ onCambio }: { onCambio: () => void }) {
  const [links, setLinks] = useState<Link[]>([])
  const [prospecto, setProspecto] = useState('')
  const [dias, setDias] = useState(7)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const cargar = useCallback(async () => {
    const { data, error } = await supabase
      .from('demo_links')
      .select('id, token, prospecto, vence_en, revocado, tenant_id, accesos, ultimo_acceso, creado_en')
      .order('creado_en', { ascending: false })
    if (error) return setError('No se pudieron cargar las demos.')
    setLinks((data ?? []) as Link[])
  }, [])

  useEffect(() => {
    cargar()
  }, [cargar])

  const urlDe = (t: string) => `${window.location.origin}/?demo=${t}`

  async function copiar(t: string) {
    try {
      await navigator.clipboard.writeText(urlDe(t))
      setAviso('Link copiado. Pegalo en un mensaje para tu cliente interesado.')
    } catch {
      window.prompt('Copiá este link:', urlDe(t))
    }
  }

  async function crear(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setAviso(null)
    setEnviando(true)
    const { data, error } = await supabase.rpc('crear_demo_link', { p_prospecto: prospecto.trim(), p_dias: dias })
    setEnviando(false)
    if (error) return setError(mensajeDb(error, 'No se pudo crear el link de demo.'))
    setProspecto('')
    await cargar()
    await copiar(String(data))
  }

  async function revocar(l: Link) {
    if (!window.confirm(`¿Revocar el link de "${l.prospecto}"? Ya no va a poder entrar.`)) return
    const { error } = await supabase.from('demo_links').update({ revocado: true }).eq('id', l.id)
    if (error) return setError('No se pudo revocar.')
    cargar()
  }

  async function eliminar(l: Link) {
    if (!window.confirm(`¿Eliminar la demo de "${l.prospecto}" con todos sus datos de ejemplo? No se puede deshacer.`)) return
    const { error } = await supabase.rpc('demo_eliminar', { p_link: l.id })
    if (error) return setError(mensajeDb(error, 'No se pudo eliminar la demo.'))
    cargar()
    onCambio()
  }

  return (
    <section>
      <h2>Demos para clientes interesados</h2>
      <p className="suave">
        Cada link abre un estudio de prueba propio, con el menú completo y datos de ejemplo inventados. No toca datos reales, no permite
        invitar usuarios ni cargar certificados de ARCA, y se borra solo unos días después de vencer.
      </p>
      <form onSubmit={crear} className="fila dos">
        <label>
          Nombre del interesado
          <input value={prospecto} onChange={(e) => setProspecto(e.target.value)} required maxLength={120} placeholder="Estudio Pérez & Asociados" />
        </label>
        <label>
          Días de validez
          <input type="number" min={1} max={30} value={dias} onChange={(e) => setDias(Number(e.target.value))} required />
        </label>
        <button disabled={enviando}>{enviando ? 'Creando…' : 'Generar link de demo'}</button>
      </form>
      {aviso && <p className="aviso" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {links.length === 0 ? (
        <p className="suave">Todavía no generaste links de demo.</p>
      ) : (
        <div className="tabla-scroll">
          <table>
            <thead>
              <tr><th>Interesado</th><th>Estado</th><th>Vence</th><th>Accesos</th><th>Último acceso</th><th></th></tr>
            </thead>
            <tbody>
              {links.map((l) => {
                const est = estadoDe(l)
                const vigente = est.clase === 'activo'
                return (
                  <tr key={l.id}>
                    <td>{l.prospecto}</td>
                    <td><span className={`badge ${est.clase}`}>{est.texto}</span></td>
                    <td>{fechaCorta(l.vence_en)}</td>
                    <td>{l.accesos}</td>
                    <td>{fechaCorta(l.ultimo_acceso)}</td>
                    <td className="acciones">
                      {vigente && <button className="secundario" onClick={() => copiar(l.token)}>Copiar link</button>}{' '}
                      {vigente && <button className="secundario" onClick={() => revocar(l)}>Revocar</button>}{' '}
                      <button className="secundario" onClick={() => eliminar(l)}>Eliminar</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="suave">
        Tip: si abrís un link desde tu navegador normal se cierra tu sesión de superadministrador. Probalo en una ventana privada.
      </p>
    </section>
  )
}
