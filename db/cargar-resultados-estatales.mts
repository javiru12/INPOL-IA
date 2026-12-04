/**
 * Carga resultados estatales del INE (gubernaturas, ayuntamientos y diputaciones locales de
 * mayoría relativa) desde los CSV por casilla (`*_CAS.csv`), agregados a sección.
 *
 *   npx tsx --env-file=.env.local db/cargar-resultados-estatales.mts "<carpeta con 2018/ 2021/ 2024/…>" [filtro]
 *
 * `filtro` (opcional) es una lista separada por comas de años y/o claves de estado INE:
 *   2018,2024        solo esos años
 *   19,08            solo esos estados
 *   2024,19          ambos filtros a la vez
 *
 * Una fila por sección/año/elección/partido (sin los de 0 votos) en `resultados_historicos` y
 * los totales en `resultados_seccion_totales`. Catálogo global, sin tenant_id. Se puede correr de
 * nuevo sin duplicar: cada archivo reemplaza lo suyo dentro de una transacción.
 *
 * Elecciones: gobernador, ayuntamiento, diputado_mr (diputación local de mayoría relativa).
 * No carga representación proporcional, juntas, regidurías ni la elección judicial 2025.
 */
import postgres from 'postgres'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { insertaLotes } from './cartografia-util'

const [carpeta, filtro] = process.argv.slice(2)
if (!carpeta) throw new Error('Uso: cargar-resultados-estatales.mts <carpeta> [años,estados]')

const partes = (filtro ?? '').split(',').map((x) => x.trim()).filter(Boolean)
const ANIOS = partes.filter((x) => x.length === 4)
const ESTADOS = partes.filter((x) => x.length <= 2).map((x) => x.padStart(2, '0'))

const sql = postgres(process.env.DATABASE_URL_ADMIN!, { max: 1 })

const TIPOS: { re: RegExp; eleccion: string }[] = [
  { re: /_SEE_GOB[ _]/, eleccion: 'gobernador' },
  { re: /_SEE_AYUN[ _](?!RP)/, eleccion: 'ayuntamiento' },
  { re: /_SEE_DIP_LOC_MR[ _]/, eleccion: 'diputado_mr' },
]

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

function* archivos(dir: string): Generator<string> {
  for (const nombre of readdirSync(dir)) {
    if (nombre === '__MACOSX' || nombre.startsWith('.')) continue
    const ruta = join(dir, nombre)
    const st = statSync(ruta)
    if (st.isDirectory()) yield* archivos(ruta)
    else if (nombre.endsWith('_CAS.csv') || /_CAS\.csv$/i.test(nombre)) yield ruta
  }
}

const cargaSecciones = async () =>
  new Map<string, string>(
    (await sql`
      select e.clave || s.clave as llave, s.id
      from secciones s join estados e on e.id = s.estado_id`).map((r) => [r.llave, r.id]),
  )

let secciones = await cargaSecciones()
const estados = new Map((await sql`select clave, id from estados`).map((r) => [r.clave, r.id]))
const hechos = new Set<string>()
const resumen: string[] = []
let salteados = 0

for (const anio of readdirSync(carpeta).filter((a) => /^\d{4}$/.test(a)).sort()) {
  if (ANIOS.length && !ANIOS.includes(anio)) continue
  const raiz = join(carpeta, anio, 'Resultados Estatales')
  try { statSync(raiz) } catch { continue }

  for (const ruta of archivos(raiz)) {
    const nombre = ruta.split('/').pop()!
    const tipo = TIPOS.find((t) => t.re.test(nombre))
    if (!tipo) { salteados++; continue }

    const lineas = readFileSync(ruta, 'latin1').replace(/^ï»¿|^﻿/, '').split(/\r?\n/)
    const cols = parseLinea(lineas[0]).map((c) => c.trim())
    const col = (n: string) => cols.indexOf(n)
    const iEnt = col('ID_ESTADO'), iSec = col('SECCION'), iMun = col('ID_MUNICIPIO')
    const iNulos = col('NUM_VOTOS_NULOS'), iTotal = col('TOTAL_VOTOS'), iLista = col('LISTA_NOMINAL')
    const iNoReg = ['NUM_VOTOS_CAN_NREG', 'NO_REGISTRADOS'].map(col).find((i) => i >= 0) ?? -1
    const finId = Math.max(...['CASILLA', 'ACTA_CASILLA-MEC', 'URNA_ELECTRONICA', 'EXT_CONTIGUA'].map(col))
    const primerTotal = [col('NUM_VOTOS_VALIDOS'), iNoReg].filter((i) => i >= 0)
    if ([iEnt, iSec, iMun, iNulos, iTotal, iLista].some((i) => i < 0) || finId < 0 || !primerTotal.length) {
      console.log(`  ${nombre}: encabezados inesperados, lo salto`)
      salteados++
      continue
    }
    const partidos = cols.slice(finId + 1, Math.min(...primerTotal)).map((c, k) => ({
      i: finId + 1 + k,
      nombre: /^CAND_IND\d*$/.test(c) ? 'CAND_IND' : c,
    }))

    type Acum = { votos: Map<string, number>; noReg: number; nulos: number; total: number; lista: number; mun: string }
    const porSeccion = new Map<string, Acum>()
    let estado = ''
    for (const linea of lineas.slice(1)) {
      if (!linea.trim()) continue
      const v = parseLinea(linea)
      const ent = String(num(v[iEnt])).padStart(2, '0')
      const sec = String(num(v[iSec])).padStart(4, '0')
      if (sec === '0000') continue
      estado = ent
      let a = porSeccion.get(ent + sec)
      if (!a) porSeccion.set(ent + sec, (a = { votos: new Map(), noReg: 0, nulos: 0, total: 0, lista: 0, mun: String(num(v[iMun])).padStart(3, '0') }))
      for (const p of partidos) a.votos.set(p.nombre, (a.votos.get(p.nombre) ?? 0) + num(v[p.i]))
      if (iNoReg >= 0) a.noReg += num(v[iNoReg])
      a.nulos += num(v[iNulos])
      a.total += num(v[iTotal])
      a.lista += num(v[iLista])
    }
    if (!estado) { salteados++; continue }
    if (ESTADOS.length && !ESTADOS.includes(estado)) continue
    const anioFila = Number(nombre.slice(0, 4)) || Number(anio)
    const clave = `${anioFila}|${tipo.eleccion}|${estado}`
    if (hechos.has(clave)) continue
    hechos.add(clave)

    const faltan = [...porSeccion].filter(([llave]) => !secciones.has(llave))
    if (faltan.length && estados.has(estado)) {
      const municipios = new Map((await sql`
        select m.clave, m.id from municipios m where m.estado_id = ${estados.get(estado)}`).map((r) => [r.clave, r.id]))
      const filas = faltan.map(([llave, a]) => ({
        estado_id: estados.get(estado), clave: llave.slice(2), municipio_id: municipios.get(a.mun) ?? null,
      }))
      await insertaLotes(filas, 500, (l) =>
        sql`insert into secciones ${sql(l)} on conflict (estado_id, clave) do nothing`)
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
        if (n > 0) votos.push({ seccion_id, anio: anioFila, eleccion: tipo.eleccion, partido, votos: n })
        validos += n
      }
      if (a.noReg > 0) votos.push({ seccion_id, anio: anioFila, eleccion: tipo.eleccion, partido: 'CAN_NREG', votos: a.noReg })
      totales.push({ seccion_id, anio: anioFila, eleccion: tipo.eleccion, lista_nominal: a.lista, votos_validos: validos, votos_nulos: a.nulos, total_votos: a.total })
    }
    const porId = (x: { seccion_id: string }, y: { seccion_id: string }) =>
      x.seccion_id < y.seccion_id ? -1 : x.seccion_id > y.seccion_id ? 1 : 0
    votos.sort(porId)
    totales.sort(porId)
    const ids = totales.map((t) => t.seccion_id)

    await sql.begin(async (tx) => {
      await tx`delete from resultados_historicos where anio = ${anioFila} and eleccion = ${tipo.eleccion} and seccion_id = any(${ids})`
      await tx`delete from resultados_seccion_totales where anio = ${anioFila} and eleccion = ${tipo.eleccion} and seccion_id = any(${ids})`
      await insertaLotes(totales, 5000, (l) => tx`insert into resultados_seccion_totales ${tx(l)}`)
      await insertaLotes(votos, 5000, (l) => tx`insert into resultados_historicos ${tx(l)}`)
    })

    const suma = totales.reduce((s, t) => s + t.total_votos, 0)
    const linea = `${anioFila} ${tipo.eleccion.padEnd(12)} estado ${estado}: ${totales.length} secc, ${votos.length} filas, ${suma.toLocaleString('es-MX')} votos${sinSeccion ? `, ${sinSeccion} sin catálogo` : ''}`
    resumen.push(linea)
    console.log('  ' + linea)
  }
}

console.log(`\nTotal: ${resumen.length} elecciones-estado cargadas, ${salteados} archivos saltados`)
await sql.end()
