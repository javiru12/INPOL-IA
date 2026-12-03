/**
 * Carga la cartografía INE por calle: manzanas, vialidades, números exteriores,
 * colonias y puntos de interés. Lee los "NN ABREV.7z" (y el .zip de NL) de la carpeta.
 * Las capas de dibujo (pavimento, hidrografía, pasto, etc.) no se cargan.
 *
 *   npx tsx --env-file=.env.local db/cargar-calles.mts "<carpeta>" [estado...]
 *
 * Catálogo global, sin tenant_id. Se puede correr de nuevo sin duplicar.
 */
import postgres from 'postgres'
import * as shapefile from 'shapefile'
import { rmSync, readFileSync, readdirSync, openSync, readSync, closeSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { convertidor, convierteGeometria, extrae, insertaLotes, pad, redondea, ABREVIATURAS } from './cartografia-util'

const [carpeta, ...soloEstados] = process.argv.slice(2)
if (!carpeta) throw new Error('Uso: cargar-calles.mts <carpeta> [estado...]')

const sql = postgres(process.env.DATABASE_URL_ADMIN!, { max: 1 })

const entero = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null
}
const texto = (v: unknown) => {
  const t = String(v ?? '').trim()
  return t && !/^\*+$/.test(t) ? t : null
}

function tipoShape(base: string) {
  const fd = openSync(`${base}.shp`, 'r')
  const b = Buffer.alloc(100)
  readSync(fd, b, 0, 100, 0)
  closeSync(fd)
  return b.readInt32LE(32)
}

async function* filas(base: string, conGeometria: boolean) {
  const fuente = await shapefile.open(`${base}.shp`, `${base}.dbf`, { encoding: 'utf-8' })
  for (;;) {
    const r = await fuente.read()
    if (r.done) return
    yield r.value as { properties: Record<string, any>; geometry: any }
  }
}

// Solo los atributos: más rápido, no lee la geometría (manzanas y vialidades no la necesitan).
async function* soloDbf(base: string) {
  const fuente = await shapefile.openDbf(`${base}.dbf`, { encoding: 'utf-8' })
  for (;;) {
    const r = await fuente.read()
    if (r.done) return
    yield r.value as Record<string, any>
  }
}

async function acumula<T>(it: AsyncGenerator<T>, cada: number, f: (lote: T[]) => unknown) {
  let lote: T[] = []
  let total = 0
  for await (const x of it) {
    lote.push(x)
    if (lote.length >= cada) { await f(lote); total += lote.length; lote = [] }
  }
  if (lote.length) { await f(lote); total += lote.length }
  return total
}

const NO_CARGAR = new Set([
  'ENTIDAD', 'MUNICIPIO', 'SECCION', 'DISTRITO_FEDERAL', 'DISTRITO_LOCAL', 'MANZANA', 'VIALIDAD',
  'NUMEROS_EXTERIORES', 'COLONIA_A', 'COLONIA_PUNTUAL',
])

const archivos = readdirSync(carpeta)
  .filter((f) => /^\d\d .+\.(7z|zip)$/.test(f))
  .sort()
const totales: Record<string, number> = {}
const suma = (k: string, n: number) => (totales[k] = (totales[k] ?? 0) + n)

for (const archivo of archivos) {
  const ec = archivo.slice(0, 2)
  if (soloEstados.length && !soloEstados.includes(ec)) continue
  const inicio = Date.now()
  const dir = extrae(join(carpeta, archivo))
  try {
    const f = (c: string) => join(dir, c)
    const proy = convertidor(readFileSync(f('SECCION.prj'), 'utf8'))

    const cuenta: Record<string, number> = {}
    await sql.begin(async (tx) => {
      for (const t of ['cartografia_numeros', 'cartografia_vialidades', 'cartografia_manzanas', 'cartografia_colonias', 'cartografia_puntos']) {
        await tx.unsafe(`delete from ${t} where estado_clave = $1`, [ec])
      }

      cuenta.manzanas = await acumula(soloDbf(f('MANZANA')), 3000, (l) => {
        const rows = l.map((p) => ({
          estado_clave: ec, id: entero(p.id), municipio: pad(p.municipio, 3), seccion: pad(p.seccion, 4),
          localidad: entero(p.localidad), manzana: entero(p.manzana),
          distrito_federal: entero(p.distrito_f) ? pad(p.distrito_f, 2) : null,
          distrito_local: entero(p.distrito_l) ? pad(p.distrito_l, 2) : null,
        })).filter((r) => r.id !== null)
        return tx`insert into cartografia_manzanas ${tx(rows)} on conflict do nothing`
      })

      cuenta.vialidades = await acumula(soloDbf(f('VIALIDAD')), 5000, (l) => {
        const rows = l.map((p) => ({
          estado_clave: ec, id: entero(p.id), nombre: texto(p.nombre) ?? 'SIN NOMBRE',
          tipo: entero(p.tipo), categoria: entero(p.categoria),
        })).filter((r) => r.id !== null)
        return tx`insert into cartografia_vialidades ${tx(rows)} on conflict do nothing`
      })

      // Solo los tramos ligados a una manzana y a una vialidad reales: el resto no se puede ubicar.
      cuenta.numeros = await acumula(soloDbf(f('NUMEROS_EXTERIORES')), 4000, (l) => {
        const rows = l.map((p) => ({
          estado_clave: ec, id: entero(p.id), manzana_id: entero(p.manzana), vialidad_id: entero(p.vialidad),
          tramo_id: entero(p.tramo), numext: texto(p.numext),
        })).filter((r) => r.id !== null && r.manzana_id !== null && r.vialidad_id !== null && r.numext !== null)
        return rows.length ? tx`insert into cartografia_numeros ${tx(rows)} on conflict do nothing` : null
      })

      cuenta.colonias = 0
      for (const [capa, puntual] of [['COLONIA_A', false], ['COLONIA_PUNTUAL', true]] as const) {
        if (!existsSync(f(`${capa}.shp`))) continue
        const p2 = convertidor(readFileSync(f(`${capa}.prj`), 'utf8'))
        cuenta.colonias += await acumula(filas(f(capa), true), 500, (l) => {
          const rows = l.flatMap(({ properties: p, geometry: g }) => {
            const geo = !g ? null : g.type === 'Point' ? { type: 'Point', coordinates: p2(g.coordinates).map(redondea) } : convierteGeometria(g, p2)
            return geo && entero(p.id) !== null ? [{
              estado_clave: ec, id: entero(p.id), puntual, municipio: entero(p.municipio) ? pad(p.municipio, 3) : null,
              nombre: texto(p.nombre) ?? 'SIN NOMBRE', clasificacion: entero(p.clasificac),
              cp: texto(p.cp), otros_cp: texto(p.otros_cp), geometria: tx.json(geo as any),
            }] : []
          })
          return rows.length ? tx`insert into cartografia_colonias ${tx(rows)} on conflict do nothing` : null
        })
      }

      cuenta.puntos = 0
      for (const shp of readdirSync(dir).filter((n) => n.endsWith('.shp'))) {
        const capa = shp.slice(0, -4)
        if (NO_CARGAR.has(capa) || tipoShape(f(capa)) !== 1) continue
        const p2 = convertidor(readFileSync(f(`${capa}.prj`), 'utf8'))
        cuenta.puntos += await acumula(filas(f(capa), false), 2000, (l) => {
          const rows = l.flatMap(({ properties: p, geometry: g }) => {
            if (!g || g.type !== 'Point' || entero(p.id) === null) return []
            const [x, y] = p2(g.coordinates)
            return [{
              estado_clave: ec, capa, id: entero(p.id),
              nombre: texto(p.nombre) ?? texto(p.descripcio) ?? texto(p.nombre_est) ?? texto(p.calle_y_no),
              tipo: texto(p.tipo), longitud: redondea(x), latitud: redondea(y),
              atributos: tx.json(p as any),
            }]
          })
          return rows.length ? tx`insert into cartografia_puntos ${tx(rows)} on conflict do nothing` : null
        })
      }
    })

    for (const [k, v] of Object.entries(cuenta)) suma(k, v)
    console.log(`  ${ec} ${ABREVIATURAS[ec].padEnd(5)} ${Object.entries(cuenta).map(([k, v]) => `${k} ${v}`).join('  ')}  ${((Date.now() - inicio) / 1000).toFixed(0)}s`)
  } finally {
    rmSync(join(dir, '..'), { recursive: true, force: true })
  }
}

console.log('\nTotal:', totales)
await sql.end()
