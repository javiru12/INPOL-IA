/**
 * Carga resultados federales del INE (2018 y 2021) desde los CSV por casilla
 * (`*_CAS.csv`), agregados a sección.
 *
 *   npx tsx --env-file=.env.local db/cargar-resultados-fed.mts "<carpeta con 2018/ y 2021/>" [2018-presidente]
 *
 * Mismo formato que 2015 y 2024: una fila por sección/año/elección/partido (sin los de
 * 0 votos) y los totales en `resultados_seccion_totales`. Catálogo global, sin tenant_id.
 * Se puede correr de nuevo sin duplicar. No carga las listas de representación proporcional.
 */
import postgres from 'postgres'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { insertaLotes } from './cartografia-util'

const [carpeta, solo] = process.argv.slice(2)
if (!carpeta) throw new Error('Uso: cargar-resultados-fed.mts <carpeta> [anio-eleccion]')

const FEDERALES = 'Resultados Federales'
const FUENTES = [
  { anio: 2018, eleccion: 'presidente', dir: 'PRESIDENCIA_2018', archivo: '2018_SEE_PRE_NAL_CAS.csv' },
  { anio: 2018, eleccion: 'diputado_federal', dir: 'DIPUTACIONES_FED_MR_2018', archivo: '2018_SEE_DIP_FED_MR_NAL_CAS.csv' },
  { anio: 2018, eleccion: 'senador', dir: 'SENADURIAS_MR_2018', archivo: '2018_SEE_SEN_MR_NAL_CAS.csv' },
  { anio: 2021, eleccion: 'diputado_federal', dir: 'DIPUTACIONES_FED_MR_2021', archivo: '2021_SEE_DIP_FED_MR_NAL_CAS.csv' },
]

// SOLO_ESTADOS=19,08 limita la carga a esos estados (claves INE).
const SOLO = process.env.SOLO_ESTADOS?.split(',').map((e) => e.trim().padStart(2, '0'))

const sql = postgres(process.env.DATABASE_URL_ADMIN!, { max: 1, connection: { statement_timeout: 0 } })

const num = (v: string | undefined) => {
  const n = Number((v ?? '').trim().replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

function parseLinea(l: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < l.length; i++) {
    const c = l[i]
    if (q) {
      if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out
}

const cargaSecciones = async () =>
  new Map<string, string>(
    (await sql`
      select e.clave || s.clave as llave, s.id
      from secciones s join estados e on e.id = s.estado_id`).map((r) => [r.llave, r.id]),
  )

type Acum = { votos: Map<string, number>; noReg: number; nulos: number; total: number; lista: number; mun: string }

for (const { anio, eleccion, dir, archivo } of FUENTES) {
  if (solo && solo !== `${anio}-${eleccion}`) continue
  const base = join(carpeta, String(anio), FEDERALES, dir)
  const ruta = [join(base, dir, archivo), join(base, archivo)].find(existsSync)
  if (!ruta) { console.log(`  ${anio} ${eleccion}: no encontré ${archivo}`); continue }

  const lineas = readFileSync(ruta, 'utf8').replace(/^﻿/, '').split(/\r?\n/)
  const cols = parseLinea(lineas[0])
  const col = (n: string) => cols.indexOf(n)
  const iEnt = col('ID_ESTADO'), iSec = col('SECCION'), iMun = col('ID_MUNICIPIO')
  const iNulos = col('NUM_VOTOS_NULOS'), iTotal = col('TOTAL_VOTOS'), iLista = col('LISTA_NOMINAL')
  const iNoReg = col('NUM_VOTOS_CAN_NREG')
  const iPrimero = col('CASILLA') + 1
  if ([iEnt, iSec, iMun, iNulos, iTotal, iLista, iNoReg, iPrimero - 1].some((i) => i < 0)) {
    throw new Error(`${archivo}: encabezados inesperados: ${cols.join(',')}`)
  }
  const partidos = cols.slice(iPrimero, iNoReg).map((c, k) => ({
    i: iPrimero + k,
    nombre: /^CAND_IND\d*$/.test(c) ? 'CAND_IND' : c,
  }))

  const porSeccion = new Map<string, Acum>()
  let casillas = 0, sinSeccion0 = 0
  for (const linea of lineas.slice(1)) {
    if (!linea.trim()) continue
    const v = parseLinea(linea)
    const ent = String(num(v[iEnt])).padStart(2, '0')
    const sec = String(num(v[iSec])).padStart(4, '0')
    if (sec === '0000') { sinSeccion0++; continue }
    if (SOLO && !SOLO.includes(ent)) continue
    const llave = ent + sec
    let a = porSeccion.get(llave)
    if (!a) porSeccion.set(llave, (a = { votos: new Map(), noReg: 0, nulos: 0, total: 0, lista: 0, mun: String(num(v[iMun])).padStart(3, '0') }))
    for (const p of partidos) a.votos.set(p.nombre, (a.votos.get(p.nombre) ?? 0) + num(v[p.i]))
    a.noReg += num(v[iNoReg])
    a.nulos += num(v[iNulos])
    a.total += num(v[iTotal])
    a.lista += num(v[iLista])
    casillas++
  }

  let secciones = await cargaSecciones()
  const faltan = [...porSeccion].filter(([llave]) => !secciones.has(llave))
  if (faltan.length) {
    const estados = new Map((await sql`select clave, id from estados`).map((r) => [r.clave, r.id]))
    const municipios = new Map((await sql`
      select e.clave || m.clave as llave, m.id from municipios m join estados e on e.id = m.estado_id`)
      .map((r) => [r.llave, r.id]))
    const filas = faltan.flatMap(([llave, a]) =>
      estados.has(llave.slice(0, 2)) ? [{
        estado_id: estados.get(llave.slice(0, 2)), clave: llave.slice(2),
        municipio_id: municipios.get(llave.slice(0, 2) + a.mun) ?? null,
      }] : [])
    await insertaLotes(filas, 500, (l) =>
      sql`insert into secciones ${sql(l)} on conflict (estado_id, clave) do nothing`)
    console.log(`  ${anio} ${eleccion}: ${filas.length} secciones antiguas dadas de alta (sin polígono)`)
    secciones = await cargaSecciones()
  }

  const votos: any[] = []
  const totales: any[] = []
  let sinSeccion = 0
  for (const [llave, a] of porSeccion) {
    const seccion_id = secciones.get(llave)
    if (!seccion_id) { sinSeccion++; continue }
    let validos = 0
    for (const [partido, n] of a.votos) {
      if (n > 0) votos.push({ seccion_id, anio, eleccion, partido, votos: n })
      validos += n
    }
    if (a.noReg > 0) votos.push({ seccion_id, anio, eleccion, partido: 'CAN_NREG', votos: a.noReg })
    totales.push({ seccion_id, anio, eleccion, lista_nominal: a.lista, votos_validos: validos, votos_nulos: a.nulos, total_votos: a.total })
  }

  // En orden de sección: el índice único empieza por seccion_id y, insertando al azar, cada lote
  // salta por todo el índice (en la nube eso saturó el disco). Ordenadas, lo recorren de corrido.
  const porSeccion_id = (x: { seccion_id: string }, y: { seccion_id: string }) =>
    x.seccion_id < y.seccion_id ? -1 : x.seccion_id > y.seccion_id ? 1 : 0
  votos.sort(porSeccion_id)
  totales.sort(porSeccion_id)

  await sql.begin(async (tx) => {
    await tx`delete from resultados_historicos where anio = ${anio} and eleccion = ${eleccion}`
    await tx`delete from resultados_seccion_totales where anio = ${anio} and eleccion = ${eleccion}`
    await insertaLotes(totales, 5000, (l) => tx`insert into resultados_seccion_totales ${tx(l)}`)
    await insertaLotes(votos, 5000, (l) => tx`insert into resultados_historicos ${tx(l)}`)
  })

  const suma = totales.reduce((s, t) => s + t.total_votos, 0)
  console.log(
    `  ${anio} ${eleccion.padEnd(17)} ${casillas} actas -> ${totales.length} secciones, ${votos.length} filas, ` +
      `${suma.toLocaleString('es-MX')} votos` +
      `${sinSeccion0 ? `, ${sinSeccion0} actas sin sección (extranjero/prisión) omitidas` : ''}` +
      `${sinSeccion ? `, ${sinSeccion} secciones sin catálogo` : ''}`,
  )
}

await sql.end()
