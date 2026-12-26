// Pruebas de la importación masiva de clientes. Se corren con: npm run test:clientes
import assert from 'node:assert/strict'
import { leerCsv } from '../src/importar/csv'
import {
  cambiosParaExistente, categoriaDeTexto, cuitDeCelda, cuitValido, detectarColumnasClientes,
  encontrarEncabezadoClientes, plantillaClientesCsv, regimenDeTexto, validarClientes,
} from '../src/importar/clientes'

let n = 0
function prueba(nombre: string, f: () => void) { f(); n++; console.log('  ok', nombre) }

prueba('cuit: formatos y verificador', () => {
  assert.equal(cuitDeCelda('27-11122233-4'), '27111222334')
  assert.equal(cuitDeCelda(30711111111), '30711111111')
  assert.equal(cuitValido('30711111111'), true)
  assert.equal(cuitValido('30711111112'), false)
  assert.equal(cuitValido('123'), false)
})
prueba('régimen y categoría', () => {
  assert.equal(regimenDeTexto('Monotributista'), 'monotributo')
  assert.equal(regimenDeTexto('IVA Responsable Inscripto'), 'responsable_inscripto')
  assert.equal(regimenDeTexto('RI'), 'responsable_inscripto')
  assert.equal(regimenDeTexto('IVA Exento'), 'exento')
  assert.equal(regimenDeTexto('No inscripto'), 'no_inscripto')
  assert.equal(regimenDeTexto(''), null)
  assert.equal(regimenDeTexto('qué sé yo'), undefined)
  assert.equal(categoriaDeTexto('c'), 'C')
  assert.equal(categoriaDeTexto('Categoría H'), 'H')
  assert.equal(categoriaDeTexto('Z'), undefined)
  assert.equal(categoriaDeTexto(''), null)
})
prueba('plantilla: se lee, se detecta y se valida', () => {
  const filas = leerCsv(plantillaClientesCsv())
  const enc = encontrarEncabezadoClientes(filas)
  assert.equal(enc, 0)
  const mapa = detectarColumnasClientes(filas[enc])
  for (const k of ['cuit', 'razon_social', 'regimen', 'categoria', 'domicilio', 'localidad', 'provincia', 'cp', 'actividad_codigo', 'actividad']) assert.ok(mapa[k] >= 0, k)
  const r = validarClientes(filas, enc, mapa)
  assert.equal(r.rechazos.length, 0)
  assert.equal(r.validos.length, 2)
  assert.equal(r.validos[0].categoria_monotributo, 'C')
  assert.equal(r.validos[0].codigo_postal, '1043')
  assert.equal(r.validos[1].regimen, 'responsable_inscripto')
  assert.equal(r.validos[1].categoria_monotributo, null)
})
prueba('encabezados con otros nombres y filas previas', () => {
  const filas: unknown[][] = [
    ['Listado de clientes', '', ''],
    ['CUIT/CUIL', 'Apellido y Nombre / Razón Social', 'Condición frente al IVA', 'Domicilio fiscal', 'C.P.'],
    [27111222334, 'Pérez Juan', 'Monotributo', 'Calle 1', 1043],
    ['30-71111111-1', 'Ejemplo SRL', 'RI', '', ''],
  ]
  const enc = encontrarEncabezadoClientes(filas)
  assert.equal(enc, 1)
  const r = validarClientes(filas, enc, detectarColumnasClientes(filas[enc]))
  assert.equal(r.validos.length, 2)
  assert.equal(r.validos[0].codigo_postal, '1043')
})
prueba('rechazos: cuit malo, repetido, sin razón, régimen raro, categoría mala', () => {
  const filas: unknown[][] = [
    ['CUIT', 'Razón social', 'Régimen', 'Categoría'],
    ['27111222334', 'Uno', 'Monotributo', 'B'],
    ['27111222334', 'Uno repetido', '', ''],
    ['20111222334', 'Dos', '', ''],
    ['30711111111', '', '', ''],
    ['27302223330', 'Tres', 'xxx', ''],
    ['30711111111', 'Cuatro', 'Exento', 'Q'],
    ['30711111111', 'Cinco', 'Exento', 'D'],
  ]
  const r = validarClientes(filas, 0, detectarColumnasClientes(filas[0]))
  assert.equal(r.validos.length, 2)
  assert.equal(r.validos[1].categoria_monotributo, null) // exento: sin categoría
  assert.equal(r.repetidos, 1)
  assert.deepEqual(r.rechazos.map((x) => x.fila), [3, 4, 5, 6, 7])
})
prueba('actualización: no pisa con vacíos', () => {
  const c = validarClientes(
    [['CUIT', 'Razón social', 'Domicilio', 'CP'], ['30711111111', 'Ejemplo', '', '2000']], 0, { cuit: 0, razon_social: 1, domicilio: 2, cp: 3, cur: -1, regimen: -1, categoria: -1, localidad: -1, provincia: -1, actividad_codigo: -1, actividad: -1, notas: -1 },
  ).validos[0]
  const cambios = cambiosParaExistente(c)
  assert.deepEqual(cambios, { razon_social: 'Ejemplo', codigo_postal: '2000' })
})
console.log(`${n} pruebas ok`)
