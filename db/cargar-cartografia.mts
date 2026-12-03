/**
 * Carga la cartografía electoral del INE (estatal y federal) de los 32 estados.
 * Lee los NN.7z de la carpeta que se le pase, convierte los shapefiles de UTM a
 * WGS84 y llena estados, municipios, distritos, secciones y `cartografia`.
 *
 *   npx tsx --env-file=.env.local db/cargar-cartografia.mts "<carpeta>" [vigencia] [estado...]
 *
 * Es un catálogo global: no lleva tenant_id. Se puede correr de nuevo sin duplicar.
 */
import postgres from 'postgres'
import * as shapefile from 'shapefile'
import { rmSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  ABREVIATURAS, bbox, convertidor, convierteGeometria, extrae, insertaLotes, pad,
  type Capa, type Geo,
} from './cartografia-util'

const [carpeta, vigenciaArg, ...soloEstados] = process.argv.slice(2)
if (!carpeta) throw new Error('Uso: cargar-cartografia.mts <carpeta> [vigencia] [estado...]')
const VIGENCIA = Number(vigenciaArg ?? 2023)

const sql = postgres(process.env.DATABASE_URL_ADMIN!, { max: 1 })

async function leeCapa(dir: string, nombre: string): Promise<Capa[]> {
  const base = join(dir, nombre)
  const proy = convertidor(readFileSync(`${base}.prj`, 'utf8'))
  const fuente = await shapefile.open(`${base}.shp`, `${base}.dbf`, { encoding: 'utf-8' })
  const filas: Capa[] = []
  for (;;) {
    const r = await fuente.read()
    if (r.done) break
    const f = r.value as { properties: Record<string, any>; geometry: Geo | null }
    if (!f.geometry) continue
    const geometria = convierteGeometria(f.geometry, proy)
    if (geometria) filas.push({ atributos: f.properties, geometria })
  }
  return filas
}

const archivos = readdirSync(carpeta).filter((f) => /^\d\d\.7z$/.test(f)).sort()
const totales = { secciones: 0, municipios: 0, distritos: 0 }

for (const archivo of archivos) {
  const ec = archivo.slice(0, 2)
  if (soloEstados.length && !soloEstados.includes(ec)) continue
  const inicio = Date.now()
  const dir = extrae(join(carpeta, archivo))
  try {
    const [entidad, df, dl, mun, sec] = await Promise.all(
      ['ENTIDAD', 'DISTRITO_FEDERAL', 'DISTRITO_LOCAL', 'MUNICIPIO', 'SECCION'].map((c) => leeCapa(dir, c)),
    )

    await sql.begin(async (tx) => {
      const nombreEstado = String(entidad[0].atributos.nombre).trim()
      await tx`
        insert into estados (clave, nombre, abreviatura)
        values (${ec}, ${nombreEstado}, ${ABREVIATURAS[ec]})
        on conflict (clave) do update set abreviatura = coalesce(estados.abreviatura, excluded.abreviatura)`
      const [{ id: estadoId }] = await tx`select id from estados where clave = ${ec}`

      await tx`delete from cartografia where estado_clave = ${ec} and vigencia = ${VIGENCIA}`

      const geos: any[] = []
      const nuevo = (nivel: string, clave: string, nombre: string | null, c: Capa, extra = {}) =>
        geos.push({
          nivel, estado_clave: ec, clave, vigencia: VIGENCIA, nombre,
          propiedades: tx.json(extra), bbox: bbox(c.geometria), geometria: tx.json(c.geometria as any),
        })

      nuevo('entidad', ec, nombreEstado, entidad[0])
      for (const c of mun) nuevo('municipio', pad(c.atributos.municipio, 3), String(c.atributos.nombre).trim(), c)
      for (const c of df) nuevo('distrito_federal', pad(c.atributos.distrito_f, 2), null, c)
      for (const c of dl) nuevo('distrito_local', pad(c.atributos.distrito_l, 2), null, c)
      for (const c of sec) {
        nuevo('seccion', pad(c.atributos.seccion, 4), null, c, {
          tipo: c.atributos.tipo,
          municipio: pad(c.atributos.municipio, 3),
          distrito_federal: pad(c.atributos.distrito_f, 2),
          distrito_local: Number(c.atributos.distrito_l) ? pad(c.atributos.distrito_l, 2) : null,
        })
      }
      await insertaLotes(geos, 300, (l) => tx`insert into cartografia ${tx(l)}`)

      // Catálogo relacional
      const munRows = mun.map((c) => ({
        estado_id: estadoId, clave: pad(c.atributos.municipio, 3), nombre: String(c.atributos.nombre).trim(),
      }))
      await insertaLotes(munRows, 500, (l) =>
        tx`insert into municipios ${tx(l)} on conflict (estado_id, clave) do nothing`)
      const munIds = new Map<string, string>(
        (await tx`select clave, id from municipios where estado_id = ${estadoId}`).map((r) => [r.clave, r.id]),
      )

      const disRows = [
        ...df.map((c) => ({ ambito: 'federal', clave: pad(c.atributos.distrito_f, 2) })),
        ...dl.filter((c) => Number(c.atributos.distrito_l)).map((c) => ({ ambito: 'local', clave: pad(c.atributos.distrito_l, 2) })),
      ].map((d) => ({ estado_id: estadoId, clave: d.clave, nombre: `DISTRITO ${d.clave}`, ambito: d.ambito, vigencia: VIGENCIA }))
      await insertaLotes(disRows, 500, (l) =>
        tx`insert into distritos ${tx(l)} on conflict (estado_id, ambito, clave, vigencia) do nothing`)
      const disIds = new Map<string, string>(
        (await tx`select ambito, clave, id from distritos where estado_id = ${estadoId} and vigencia = ${VIGENCIA}`)
          .map((r) => [`${r.ambito}:${r.clave}`, r.id]),
      )

      const secRows = sec.map((c) => ({
        estado_id: estadoId,
        clave: pad(c.atributos.seccion, 4),
        municipio_id: munIds.get(pad(c.atributos.municipio, 3)) ?? null,
        distrito_federal_id: disIds.get(`federal:${pad(c.atributos.distrito_f, 2)}`) ?? null,
        distrito_local_id: Number(c.atributos.distrito_l) ? disIds.get(`local:${pad(c.atributos.distrito_l, 2)}`) ?? null : null,
      }))
      await insertaLotes(secRows, 500, (l) => tx`
        insert into secciones ${tx(l)}
        on conflict (estado_id, clave) do update set
          municipio_id = excluded.municipio_id,
          distrito_federal_id = excluded.distrito_federal_id,
          distrito_local_id = excluded.distrito_local_id`)
    })

    totales.secciones += sec.length
    totales.municipios += mun.length
    totales.distritos += df.length + dl.length
    console.log(`  ${ec} ${ABREVIATURAS[ec].padEnd(5)} ${String(sec.length).padStart(5)} secc  ${String(mun.length).padStart(3)} mun  ${df.length}F/${dl.length}L dist  ${((Date.now() - inicio) / 1000).toFixed(1)}s`)
  } finally {
    rmSync(join(dir, '..'), { recursive: true, force: true })
  }
}

console.log(`\nTotal: ${totales.secciones} secciones, ${totales.municipios} municipios, ${totales.distritos} distritos`)
await sql.end()
