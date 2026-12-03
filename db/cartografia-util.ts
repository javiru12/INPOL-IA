import proj4 from 'proj4'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const ABREVIATURAS: Record<string, string> = {
  '01': 'AGS', '02': 'BC', '03': 'BCS', '04': 'CAM', '05': 'COA', '06': 'COL', '07': 'CHIS', '08': 'CHIH',
  '09': 'CDMX', '10': 'DGO', '11': 'GTO', '12': 'GRO', '13': 'HGO', '14': 'JAL', '15': 'MEX', '16': 'MICH',
  '17': 'MOR', '18': 'NAY', '19': 'NL', '20': 'OAX', '21': 'PUE', '22': 'QRO', '23': 'QROO', '24': 'SLP',
  '25': 'SIN', '26': 'SON', '27': 'TAB', '28': 'TAM', '29': 'TLAX', '30': 'VER', '31': 'YUC', '32': 'ZAC',
}

export type Pos = number[]
export type Geo = { type: string; coordinates: any }
export type Capa = { atributos: Record<string, any>; geometria: Geo }

export const pad = (v: unknown, n: number) => String(Math.trunc(Number(v))).padStart(n, '0')

export function convertidor(prj: string) {
  const zona = prj.match(/UTM_Zone_(\d+)N/i)?.[1]
  if (!zona) {
    if (/GCS_/.test(prj) && !/PROJCS/.test(prj)) return (p: Pos) => p
    throw new Error(`Proyección no reconocida: ${prj.slice(0, 80)}`)
  }
  const f = proj4(`+proj=utm +zone=${zona} +datum=WGS84 +units=m +no_defs`, 'WGS84')
  return (p: Pos) => f.forward([p[0], p[1]])
}

export const redondea = (n: number) => Math.round(n * 1e5) / 1e5

export function area(anillo: Pos[]) {
  let a = 0
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    a += (anillo[j][0] - anillo[i][0]) * (anillo[j][1] + anillo[i][1])
  }
  return -a / 2
}

// GeoJSON (RFC 7946): exterior antihorario, huecos horarios. Los shapefile vienen al revés.
export function limpiaAnillo(anillo: Pos[], proy: (p: Pos) => Pos, exterior: boolean): Pos[] | null {
  const salida: Pos[] = []
  for (const p of anillo) {
    const [x, y] = proy(p)
    const q: Pos = [redondea(x), redondea(y)]
    const u = salida[salida.length - 1]
    if (!u || u[0] !== q[0] || u[1] !== q[1]) salida.push(q)
  }
  if (salida.length < 4) return null
  return (area(salida) > 0) === exterior ? salida : salida.reverse()
}

export function convierteGeometria(g: Geo, proy: (p: Pos) => Pos): Geo | null {
  const poligonos: Pos[][][] = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  const salida: Pos[][][] = []
  for (const poligono of poligonos) {
    const anillos = poligono
      .map((a, i) => limpiaAnillo(a, proy, i === 0))
      .filter((a): a is Pos[] => a !== null)
    if (anillos.length && poligono[0] && limpiaAnillo(poligono[0], proy, true)) salida.push(anillos)
  }
  if (!salida.length) return null
  return salida.length === 1
    ? { type: 'Polygon', coordinates: salida[0] }
    : { type: 'MultiPolygon', coordinates: salida }
}

export function bbox(g: Geo): number[] {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90
  const poligonos: Pos[][][] = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  for (const pol of poligonos) for (const [x, y] of pol[0]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

export function extrae(archivo: string): string {
  const destino = mkdtempSync(join(tmpdir(), 'inpol-carto-'))
  execFileSync('bsdtar', ['-xf', archivo, '-C', destino])
  const raiz = readdirSync(destino)[0]
  return join(destino, raiz)
}

export async function insertaLotes(filas: any[], cada: number, f: (lote: any[]) => Promise<unknown>) {
  for (let i = 0; i < filas.length; i += cada) await f(filas.slice(i, i + cada))
}

