// Edge Function: demo-acceso (PUBLICA: no pide sesion, el "permiso" es el token secreto del link).
// POST { token }
//   -> valida el link de demo (existe, no esta revocado ni vencido). La primera vez crea el estudio de
//      demostracion con datos de ejemplo y un usuario temporal. Devuelve { token_hash } para que el
//      navegador abra la sesion con supabase.auth.verifyOtp({ token_hash, type: 'magiclink' }).
// Nunca toca estudios reales: solo trabaja con el usuario y el estudio creados para ese link.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !service) return json({ error: 'El servidor no está configurado.' }, 500)

  let token = ''
  try {
    const b = await req.json()
    token = String(b?.token ?? '')
  } catch {
    return json({ error: 'Pedido inválido.' }, 400)
  }
  if (!/^[0-9a-f]{64}$/.test(token)) return json({ estado: 'invalido' })

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })

  // Limpieza de demos viejas (no frena el acceso si falla)
  await admin.rpc('demo_limpiar_vencidas').then(() => null, () => null)

  const { data: est, error: e1 } = await admin.rpc('demo_estado', { p_token: token })
  if (e1 || !est) return json({ error: 'No se pudo validar el link.' }, 500)
  if (est.estado !== 'ok') return json({ estado: est.estado })

  let userId: string | null = est.user_id
  let email = ''
  if (userId) {
    const { data: u, error } = await admin.auth.admin.getUserById(userId)
    if (error || !u?.user?.email) return json({ error: 'No se pudo abrir la demostración.' }, 500)
    email = u.user.email
  } else {
    email = `demo-${crypto.randomUUID()}@demo.syscar.invalid`
    const { data: u, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      password: crypto.randomUUID() + crypto.randomUUID(),
      user_metadata: { demo: true, prospecto: est.prospecto },
    })
    if (error || !u?.user) return json({ error: 'No se pudo crear la demostración.' }, 500)
    userId = u.user.id
    const { error: e2 } = await admin.rpc('demo_sembrar', { p_link: est.link_id, p_user: userId })
    if (e2) {
      await admin.auth.admin.deleteUser(userId).catch(() => null)
      return json({ error: 'No se pudieron preparar los datos de ejemplo.' }, 500)
    }
  }

  const { data: link, error: e3 } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  const hash = link?.properties?.hashed_token
  if (e3 || !hash) return json({ error: 'No se pudo abrir la sesión.' }, 500)

  await admin.rpc('demo_registrar_acceso', { p_link: est.link_id })
  return json({ estado: 'ok', token_hash: hash })
})
