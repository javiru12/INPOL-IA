/**
 * Carga los cómputos distritales del INE (PEF 2024): diputaciones federales,
 * presidencia y senado, agregados de casilla a sección.
 *
 *   npx tsx --env-file=.env.local db/cargar-computos.mts "carpeta con las subcarpetas DIP_FED, PRES y SEN"
 *
 * Mismo formato que 2015: una fila por sección/año/elección/partido (sin los de 0 votos)
 * en `resultados_historicos` y los totales en `resultados_seccion_totales`.
 * Catálogo global, sin tenant_id. Se puede correr de nuevo sin duplicar.
 */
import postgres from 'postgres'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { insertaLotes } from './cartografia-util'

const [carpeta, catalogo] = process.argv.slice(2)
if (!carpeta) throw new Error('Uso: cargar-computos.mts <carpeta> [catalogo_casillas.csv]')

const ANIO = 2024
// SOLO_ESTADOS=19,08 limita la carga a esos estados (claves INE).
const SOLO = process.env.SOLO_ESTADOS?.split(',').map((e) => e.trim().padStart(2, '0'))
const ELECCIONES = [
  { eleccion: 'diputado_federal', archivo: 'DIP_FED/DIP_FED_2024.csv' },
  { eleccion: 'presidente', archivo: 'PRES/PRES_2024.csv' },
  { eleccion: 'senador', archivo: 'SEN/SEN_2024.csv' },
]

const sql = postgres(process.env.DATABASE_URL_ADMIN!, { max: 1 })

const limpia = (v: string) => v.trim().replace(/^="?/, '').replace(/^'/, '').replace(/["']$/, '')
const num = (v: string) => {
  const n = Number(limpia(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

const cargaSecciones = async () =>
  new Map<string, string>(
    (await sql`
      select e.clave || s.clave as llave, s.id
      from secciones s join estados e on e.id = s.estado_id`).map((r) => [r.llave, r.id]),
  )

let secciones = await cargaSecciones()

// La cartografía es posterior a la elección: el INE subdividió secciones. Las que faltan se dan
// de alta desde el catálogo de casillas 2024 (sin polígono) para no perder sus votos.
if (catalogo) {
  const lineas = new TextDecoder('latin1').decode(readFileSync(catalogo)).split(/\r?\n/)
  const cols = lineas[lineas.findIndex((l) => l.startsWith('CLAVE_CASILLA'))].split('|')
  const faltantes = new Map<string, { ent: string; mun: string; df: string; dl: string }>()
  for (const l of lineas.slice(lineas.findIndex((l) => l.startsWith('CLAVE_CASILLA')) + 1)) {
    if (!l.trim()) continue
    const v = l.split('|')
    const ent = limpia(v[cols.indexOf('ID_ENTIDAD')])
    if (SOLO && !SOLO.includes(ent.padStart(2, '0'))) continue
    const llave = ent + limpia(v[cols.indexOf('SECCION')])
    if (secciones.has(llave) || faltantes.has(llave)) continue
    faltantes.set(llave, {
      ent,
      mun: limpia(v[cols.indexOf('ID_MUNICIPIO')]).padStart(3, '0'),
      df: limpia(v[cols.indexOf('ID_DISTRITO_FEDERAL')]).padStart(2, '0').slice(-2),
      dl: limpia(v[cols.indexOf('ID_DISTRITO_LOCAL')]).padStart(2, '0').slice(-2),
    })
  }
  if (faltantes.size) {
    const estados = new Map((await sql`select clave, id from estados`).map((r) => [r.clave, r.id]))
    const municipios = new Map((await sql`
      select e.clave || m.clave as llave, m.id from municipios m join estados e on e.id = m.estado_id`)
      .map((r) => [r.llave, r.id]))
    const distritos = new Map((await sql`
      select e.clave || d.ambito || d.clave as llave, d.id
      from distritos d join estados e on e.id = d.estado_id where d.vigencia = 2023`).map((r) => [r.llave, r.id]))
    const filas = [...faltantes].flatMap(([llave, f]) =>
      estados.has(f.ent) ? [{
        estado_id: estados.get(f.ent), clave: llave.slice(2),
        municipio_id: municipios.get(f.ent + f.mun) ?? null,
        distrito_federal_id: distritos.get(`${f.ent}federal${f.df}`) ?? null,
        distrito_local_id: distritos.get(`${f.ent}local${f.dl}`) ?? null,
      }] : [])
    await insertaLotes(filas, 500, (l) =>
      sql`insert into secciones ${sql(l)} on conflict (estado_id, clave) do nothing`)
    console.log(`  ${filas.length} secciones de 2024 dadas de alta desde el catálogo (sin polígono)`)
    secciones = await cargaSecciones()
  }
}

for (const { eleccion, archivo } of ELECCIONES) {
  const texto = new TextDecoder('latin1').decode(readFileSync(join(carpeta, archivo)))
  const lineas = texto.split(/\r?\n/)
  const iEnc = lineas.findIndex((l) => l.startsWith('CLAVE_CASILLA'))
  const cols = lineas[iEnc].split('|')
  const col = (n: string) => cols.indexOf(n)
  const iEnt = col('ID_ENTIDAD'), iSec = col('SECCION'), iNulos = col('VOTOS NULOS')
  const iTotal = col('TOTAL_VOTOS_CALCULADOS'), iLista = col('LISTA_NOMINAL')
  const iPrimero = col('TIPO_ACTA') + 1
  const iNoReg = col('CANDIDATO/A NO REGISTRADO/A')
  const partidos = cols.slice(iPrimero, iNoReg).map((c, k) => ({
    i: iPrimero + k,
    nombre: c === 'CANDIDATO/A INDEPENDIENTE' ? 'CAND_IND' : c,
  }))

  type Acum = { votos: Map<string, number>; noReg: number; nulos: number; total: number; lista: number }
  const porSeccion = new Map<string, Acum>()
  let casillas = 0
  for (const linea of lineas.slice(iEnc + 1)) {
    if (!linea.trim()) continue
    const v = linea.split('|')
    if (SOLO && !SOLO.includes(limpia(v[iEnt]).padStart(2, '0'))) continue
    const llave = limpia(v[iEnt]) + limpia(v[iSec])
    let a = porSeccion.get(llave)
    if (!a) porSeccion.set(llave, (a = { votos: new Map(), noReg: 0, nulos: 0, total: 0, lista: 0 }))
    for (const p of partidos) a.votos.set(p.nombre, (a.votos.get(p.nombre) ?? 0) + num(v[p.i]))
    a.noReg += num(v[iNoReg])
    a.nulos += num(v[iNulos])
    a.total += num(v[iTotal])
    a.lista += num(v[iLista])
    casillas++
  }

  const votos: any[] = []
  const totales: any[] = []
  let sinSeccion = 0
  for (const [llave, a] of porSeccion) {
    const seccion_id = secciones.get(llave)
    if (!seccion_id) { sinSeccion++; continue }
    let validos = 0
    for (const [partido, n] of a.votos) {
      if (n > 0) votos.push({ seccion_id, anio: ANIO, eleccion, partido, votos: n })
      validos += n
    }
    if (a.noReg > 0) votos.push({ seccion_id, anio: ANIO, eleccion, partido: 'CAN_NREG', votos: a.noReg })
    totales.push({
      seccion_id, anio: ANIO, eleccion, lista_nominal: a.lista,
      votos_validos: validos, votos_nulos: a.nulos, total_votos: a.total,
    })
  }

  await sql.begin(async (tx) => {
    await tx`delete from resultados_historicos where anio = ${ANIO} and eleccion = ${eleccion}`
    await tx`delete from resultados_seccion_totales where anio = ${ANIO} and eleccion = ${eleccion}`
    await insertaLotes(votos, 5000, (l) => tx`insert into resultados_historicos ${tx(l)}`)
    await insertaLotes(totales, 5000, (l) => tx`insert into resultados_seccion_totales ${tx(l)}`)
  })

  const sumaVotos = totales.reduce((s, t) => s + t.total_votos, 0)
  console.log(
    `  ${eleccion.padEnd(17)} ${casillas} actas -> ${totales.length} secciones, ${votos.length} filas de votos, ` +
      `${sumaVotos.toLocaleString('es-MX')} votos${sinSeccion ? `, ${sinSeccion} secciones sin cartografía` : ''}`,
  )
}

await sql.end()
