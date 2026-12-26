import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { fechaCorta } from './lib/utiles'
import Demos from './pantallas/Demos'
import type { Estudio } from './lib/types'
import Clientes from './pantallas/Clientes'
import Usuarios from './pantallas/Usuarios'
import Roles from './pantallas/Roles'
import Auditoria from './pantallas/Auditoria'
import Estudios from './pantallas/Estudios'
import Tablero from './pantallas/Tablero'
import Importar from './pantallas/Importar'
import Tareas from './pantallas/Tareas'
import Agenda from './pantallas/Agenda'
import CertificadosArca from './pantallas/CertificadosArca'
import Ayuda from './pantallas/Ayuda'
import Reportes from './pantallas/Reportes'
import LibroIva from './pantallas/LibroIva'
import DdjjVep from './pantallas/DdjjVep'
import AgendaVep from './pantallas/AgendaVep'
import Carpetas from './pantallas/Carpetas'
import Obligaciones from './pantallas/Obligaciones'
import Recategorizacion from './pantallas/Recategorizacion'
import Vencimientos from './pantallas/Vencimientos'

type Vista = 'tablero' | 'ayuda' | 'reportes' | 'libro_iva' | 'ddjj_vep' | 'agenda_vep' | 'importar' | 'carpetas' | 'tareas' | 'agenda' | 'obligaciones' | 'recategorizacion' | 'vencimientos' | 'certificados' | 'clientes' | 'usuarios' | 'roles' | 'auditoria' | 'estudios'

export default function Panel({ session }: { session: Session }) {
  const yo = session.user.id
  const [esHolding, setEsHolding] = useState(false)
  const [estudios, setEstudios] = useState<Estudio[]>([])
  const [estudioId, setEstudioId] = useState('')
  const [permisos, setPermisos] = useState<string[]>([])
  const [soyMiembro, setSoyMiembro] = useState(false)
  const [vista, setVista] = useState<Vista>('tablero')
  const [listo, setListo] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Todo se lee por el SDK; la base (RLS) decide que filas se devuelven.
  const cargarEstudios = useCallback(async (seleccionar?: string) => {
    const { data, error } = await supabase
      .from('tenants')
      .select('id, nombre, cuit, estado, creado_en, es_demo, demo_vence')
      .order('nombre')
    if (error) {
      setError('No se pudieron cargar los estudios.')
      return
    }
    const lista = (data ?? []) as Estudio[]
    setEstudios(lista)
    setEstudioId((actual) => seleccionar ?? (lista.some((e) => e.id === actual) ? actual : (lista[0]?.id ?? '')))
  }, [])

  useEffect(() => {
    supabase
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', yo)
      .maybeSingle()
      .then(({ data }) => setEsHolding(Boolean(data)))
    cargarEstudios().then(() => setListo(true))
  }, [yo, cargarEstudios])

  useEffect(() => {
    if (!estudioId) {
      setPermisos([])
      setSoyMiembro(false)
      return
    }
    let cancelado = false
    Promise.all([
      supabase.rpc('mis_permisos', { p_tenant: estudioId }),
      supabase.from('memberships').select('role_id').eq('tenant_id', estudioId).eq('user_id', yo).maybeSingle(),
    ]).then(([p, m]) => {
      if (cancelado) return
      const permisosNuevos = (p.data ?? []) as string[]
      setPermisos(permisosNuevos)
      // Avisos automáticos de renovación del CUR (monotributo): también se generan solos todos los días.
      if (permisosNuevos.includes('admin') || permisosNuevos.includes('obligaciones.gestionar')) {
        supabase.rpc('generar_avisos_cur', { p_tenant: estudioId }).then(() => null, () => null)
      }
      setSoyMiembro(Boolean(m.data))
    })
    return () => {
      cancelado = true
    }
  }, [estudioId, yo])

  const estudio = estudios.find((e) => e.id === estudioId) ?? null
  const esAdmin = permisos.includes('admin')
  const gestiona = esAdmin || esHolding

  const solapas: { id: Vista; nombre: string }[] = []
  if (estudio && (soyMiembro || esHolding)) {
    solapas.push({ id: 'tablero', nombre: 'Tablero' })
    solapas.push({ id: 'clientes', nombre: 'Clientes' })
    solapas.push({ id: 'importar', nombre: 'Importar' })
    solapas.push({ id: 'carpetas', nombre: 'Carpetas ARCA' })
    solapas.push({ id: 'tareas', nombre: 'Tareas' })
    solapas.push({ id: 'agenda', nombre: 'Agenda' })
    solapas.push({ id: 'obligaciones', nombre: 'Obligaciones' })
    solapas.push({ id: 'ddjj_vep', nombre: 'DDJJ y VEP' })
    solapas.push({ id: 'agenda_vep', nombre: 'Agenda VEP' })
    solapas.push({ id: 'recategorizacion', nombre: 'Recategorización' })
    solapas.push({ id: 'reportes', nombre: 'Reportes' })
    solapas.push({ id: 'libro_iva', nombre: 'Libro IVA' })
  }
  if (estudio && gestiona) {
    solapas.push({ id: 'usuarios', nombre: 'Usuarios' })
    solapas.push({ id: 'roles', nombre: 'Roles' })
    solapas.push({ id: 'certificados', nombre: 'Certificados ARCA' })
    solapas.push({ id: 'auditoria', nombre: 'Auditoría' })
  }
  if (estudio && (soyMiembro || esHolding) || esHolding) solapas.push({ id: 'vencimientos', nombre: 'Vencimientos' })
  if (esHolding) solapas.push({ id: 'estudios', nombre: 'Holding' })
  if (solapas.length > 0) solapas.push({ id: 'ayuda', nombre: 'Ayuda' })
  // Una demo vencida cierra la sesión (el link ya no sirve).
  useEffect(() => {
    if (estudio?.es_demo && estudio.demo_vence && new Date(estudio.demo_vence).getTime() <= Date.now()) {
      supabase.auth.signOut()
    }
  }, [estudio])
  const actual: Vista | null = solapas.some((s) => s.id === vista) ? vista : (solapas[0]?.id ?? null)

  return (
    <main className="tarjeta ancha">
      <header className="barra">
        <h1 className="logo-barra">
          <img src="/iconos/syscar-192.png" alt="" width={30} height={30} />
          <span>
            <span className="sys">Sys</span>CAR
          </span>
        </h1>
        {esHolding && <span className="badge vigente">Superadministrador del holding</span>}
        <span className="suave">{session.user.email}</span>
        <button className="secundario" onClick={() => supabase.auth.signOut()}>Salir</button>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      {estudios.length > 0 && (
        <label>
          Estudio
          <select value={estudioId} onChange={(e) => setEstudioId(e.target.value)}>
            {estudios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
                {s.estado === 'suspendido' ? ' (suspendido)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      {estudio && esHolding && !soyMiembro && !estudio.es_demo && (
        <p className="aviso">
          Estás viendo este estudio como superadministrador del holding. El menú es el completo, pero los datos fiscales de sus clientes
          no se muestran porque no sos miembro del estudio. Si querés ver sus datos, agregate como usuario desde «Usuarios».
        </p>
      )}

      {estudio?.es_demo && (
        <p className="aviso banner-demo">
          Estás en una <strong>demostración</strong> con datos de ejemplo inventados
          {estudio.demo_vence ? <> · disponible hasta el {fechaCorta(estudio.demo_vence)}</> : null}. Probá todo lo que quieras: nada de esto es real.
        </p>
      )}

      {estudio?.estado === 'suspendido' && (
        <p className="aviso">Este estudio está suspendido: sus usuarios no pueden ingresar hasta que se reactive.</p>
      )}

      {listo && solapas.length === 0 && (
        <p>Tu usuario todavía no pertenece a ningún estudio. Pedile al administrador que te agregue.</p>
      )}

      {solapas.length > 0 && (
        <nav className="solapas" aria-label="Secciones">
          {solapas.map((s) => (
            <button
              key={s.id}
              className="solapa"
              aria-current={s.id === actual ? 'page' : undefined}
              onClick={() => setVista(s.id)}
            >
              {s.nombre}
            </button>
          ))}
        </nav>
      )}

      {actual === 'tablero' && estudio && <Tablero key={estudio.id} estudio={estudio} />}
      {actual === 'importar' && estudio && <Importar key={estudio.id} estudio={estudio} permisos={permisos} />}
      {actual === 'ayuda' && <Ayuda />}
      {actual === 'reportes' && estudio && <Reportes key={estudio.id} estudio={estudio} />}
      {actual === 'libro_iva' && estudio && <LibroIva key={estudio.id} estudio={estudio} />}
      {actual === 'ddjj_vep' && estudio && <DdjjVep key={estudio.id} estudio={estudio} />}
      {actual === 'agenda_vep' && estudio && <AgendaVep key={estudio.id} estudio={estudio} permisos={permisos} />}
      {actual === 'carpetas' && estudio && <Carpetas key={estudio.id} estudio={estudio} permisos={permisos} yo={yo} />}
      {actual === 'tareas' && estudio && <Tareas key={estudio.id} estudio={estudio} permisos={permisos} />}
      {actual === 'agenda' && estudio && <Agenda key={estudio.id} estudio={estudio} permisos={permisos} yo={yo} />}
      {actual === 'obligaciones' && estudio && <Obligaciones key={estudio.id} estudio={estudio} permisos={permisos} />}
      {actual === 'recategorizacion' && estudio && <Recategorizacion key={estudio.id} estudio={estudio} />}
      {actual === 'vencimientos' && <Vencimientos esHolding={esHolding} />}
      {actual === 'clientes' && estudio && <Clientes key={estudio.id} estudio={estudio} permisos={permisos} />}
      {actual === 'usuarios' && estudio && <Usuarios key={estudio.id} estudio={estudio} yo={yo} />}
      {actual === 'roles' && estudio && <Roles key={estudio.id} estudio={estudio} />}
      {actual === 'certificados' && estudio && <CertificadosArca key={estudio.id} estudio={estudio} />}
      {actual === 'auditoria' && estudio && <Auditoria key={estudio.id} estudio={estudio} />}
      {actual === 'estudios' && (
        <Estudios
          estudios={estudios}
          onCambio={() => cargarEstudios()}
          onCreado={(id) => {
            cargarEstudios(id).then(() => setVista('usuarios'))
          }}
        />
      )}
      {actual === 'estudios' && <Demos onCambio={() => cargarEstudios()} />}
    </main>
  )
}
