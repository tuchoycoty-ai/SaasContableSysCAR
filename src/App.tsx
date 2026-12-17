import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configurado, enlaceVencido, llegoPorEnlace, supabase, tokenDemo } from './lib/supabase'
import Ingreso from './pantallas/Ingreso'
import DefinirClave from './pantallas/DefinirClave'
import Panel from './Panel'

const MENSAJES_DEMO: Record<string, string> = {
  invalido: 'Este link de demostración no es válido. Pedí uno nuevo.',
  revocado: 'Este link de demostración fue desactivado. Pedí uno nuevo.',
  vencido: 'Este link de demostración venció. Pedí uno nuevo.',
}

// Devuelve un mensaje de error, o null si la sesión de demo quedó abierta.
async function abrirDemo(token: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke('demo-acceso', { body: { token } })
  if (error || !data) return 'No se pudo abrir la demostración. Probá de nuevo en unos minutos.'
  if (data.estado !== 'ok') return MENSAJES_DEMO[data.estado as string] ?? 'No se pudo abrir la demostración.'
  const { error: e2 } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' })
  return e2 ? 'No se pudo iniciar la demostración. Pedí un link nuevo.' : null
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [cargando, setCargando] = useState(true)
  const [definiendoClave, setDefiniendoClave] = useState(llegoPorEnlace)
  const [errorDemo, setErrorDemo] = useState<string | null>(null)

  useEffect(() => {
    if (!configurado) {
      setCargando(false)
      return
    }
    const { data } = supabase.auth.onAuthStateChange((_evento, s) => setSession(s))
    if (tokenDemo) {
      // Entrada por link de demostración: pide la sesión de demo y limpia la dirección.
      abrirDemo(tokenDemo).then((msg) => {
        window.history.replaceState(null, '', window.location.pathname)
        if (msg) setErrorDemo(msg)
        supabase.auth.getSession().then(({ data: d }) => {
          setSession(d.session)
          setCargando(false)
        })
      })
    } else {
      supabase.auth.getSession().then(({ data: d }) => {
        setSession(d.session)
        setCargando(false)
      })
    }
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configurado) {
    return (
      <main className="tarjeta">
        <h1>Falta configurar la conexión</h1>
        <p>
          Definí <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> en las
          variables de entorno (Vercel o un archivo <code>.env.local</code>).
        </p>
      </main>
    )
  }
  if (cargando) return <p className="centro">Cargando…</p>
  if (!session) {
    return (
      <Ingreso
        aviso={
          errorDemo ?? (enlaceVencido ? 'El enlace venció o ya se usó. Pedile uno nuevo a quien te invitó.' : null)
        }
      />
    )
  }
  if (definiendoClave) return <DefinirClave onListo={() => setDefiniendoClave(false)} />
  return <Panel session={session} />
}
