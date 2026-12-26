import assert from 'node:assert/strict'
import { armarPlan, grupoParaTipoPago, mesesDelSemestre, periodoTexto, proximaRenovacionCur, sinCur, TIPO_PAGO_UNIFICADO, urgenciaDe, type VepProgramado } from '../src/lib/vepAgenda'

const base: VepProgramado = { id: '1', client_id: 'c', tipo: 'ganancias_anticipo', grupo: 'Ganancias', tipo_pago: 'Ganancias Personas Fisicas - Anticipo', anio: 2026, mes: null, cuota: 6, importe: 125000, vence: '2026-11-25', estado: 'listo', nro_vep: null, pagado_en: null, notas: null }
let n = 0
const prueba = (t: string, f: () => void) => { f(); n++; console.log('  ok', t) }

prueba('urgencia según vencimiento y estado', () => {
  assert.equal(urgenciaDe(base, '2026-11-26'), 'vencido')
  assert.equal(urgenciaDe(base, '2026-11-20'), 'esta_semana')
  assert.equal(urgenciaDe(base, '2026-11-01'), 'proximo')
  assert.equal(urgenciaDe({ ...base, vence: null }, '2026-11-01'), 'sin_fecha')
  assert.equal(urgenciaDe({ ...base, estado: 'pagado' }, '2027-01-01'), 'resuelto')
})
prueba('plan para la extensión: solo «listos» con importe', () => {
  const p = armarPlan([
    { ...base, cuit: '27251389247', cliente: 'OROZCO JULIETA' },
    { ...base, id: '2', estado: 'pendiente', importe: null, cuit: '27251389247', cliente: 'X' },
    { ...base, id: '3', estado: 'pagado', cuit: '27251389247', cliente: 'Y' },
  ])
  assert.equal(p.formato, 'syscar-vep'); assert.equal(p.items.length, 1)
  assert.deepEqual([p.items[0].tipoPago, p.items[0].cuota, p.items[0].importe], ['Ganancias Personas Fisicas - Anticipo', 6, 125000])
})
prueba('texto del período', () => {
  assert.equal(periodoTexto(base), '2026 · anticipo 6')
  assert.equal(periodoTexto({ anio: 2026, mes: 3, cuota: null }), '2026-03')
})
prueba('monotributo con CUR: grupo, plan y faltantes', () => {
  assert.equal(grupoParaTipoPago('monotributo', TIPO_PAGO_UNIFICADO), 'Monotributo Unificado')
  assert.equal(grupoParaTipoPago('monotributo', 'Monotributo - Pago Ajustes'), 'Monotributo')
  const m = { ...base, tipo: 'monotributo' as const, grupo: 'Monotributo Unificado', tipo_pago: TIPO_PAGO_UNIFICADO, cuota: null, mes: 12, importe: 75222.15 }
  const con = armarPlan([{ ...m, cuit: '27205016797', cliente: 'C', cur: '120202239941' }])
  assert.equal((con.items[0] as { cur?: string }).cur, '120202239941')
  assert.deepEqual(sinCur([{ ...m, cliente: 'Sin CUR', cur: null }, { ...m, id: '9', cliente: 'Con CUR', cur: '120202239941' }]), ['Sin CUR'])
  // un VEP común no lleva CUR aunque el cliente lo tenga
  assert.equal('cur' in armarPlan([{ ...base, cuit: '1', cliente: 'x', cur: '120202239941' }]).items[0], false)
})
prueba('semestre del CUR: meses a programar y próxima renovación', () => {
  assert.deepEqual(mesesDelSemestre(2026, 12), [{ anio: 2026, mes: 12 }])
  assert.equal(mesesDelSemestre(2027, 1).length, 6)
  assert.equal(mesesDelSemestre(2026, 8).length, 5)
  assert.equal(proximaRenovacionCur('2026-12-26'), '2027-01-01')
  assert.equal(proximaRenovacionCur('2027-03-10'), '2027-07-01')
})
console.log(`${n} grupos OK`)
