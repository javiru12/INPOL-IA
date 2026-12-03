/**
 * Qué archivo de cartografía le toca a cada estado.
 *
 * Los nombres de archivo estaban escritos a mano en cuatro pantallas,
 * todos apuntando a Nuevo León. Con un cliente en Chihuahua eso no es un
 * detalle: el mapa le dibujaba Monterrey.
 *
 * No importa nada del servidor a propósito —lo usan componentes de
 * cliente— y por eso vive en su propio archivo.
 */

/** Clave INE del estado → prefijo de sus archivos en `public/geo/`. */
const PREFIJO: Record<string, string> = {
  '01': 'ags', '02': 'bc', '03': 'bcs', '04': 'cam', '05': 'coa', '06': 'col', '07': 'chis', '08': 'chih',
  '09': 'cdmx', '10': 'dgo', '11': 'gto', '12': 'gro', '13': 'hgo', '14': 'jal', '15': 'mex', '16': 'mich',
  '17': 'mrls', '18': 'nay', '19': 'nl', '20': 'oax', '21': 'pue', '22': 'qro', '23': 'qroo', '24': 'slp',
  '25': 'sin', '26': 'son', '27': 'tab', '28': 'tam', '29': 'tlax', '30': 'ver', '31': 'yuc', '32': 'zac',
}

/**
 * Estados con archivo estático en `public/geo/`. Para el resto, la ruta
 * `src/app/geo/[archivo]/route.ts` arma el mismo GeoJSON desde la tabla
 * `cartografia` (INE 2023), así que el nombre del archivo es el mismo.
 */
export const ESTADO_DE_PREFIJO: Record<string, string> = Object.fromEntries(
  Object.entries(PREFIJO).map(([clave, prefijo]) => [prefijo, clave]),
)

export type CapaDeMapa = 'municipios' | 'distritos-locales'

/**
 * Devuelve `null` cuando el estado no tiene cartografía cargada. El
 * lienzo enseña entonces qué falta, en vez de dibujar territorio ajeno.
 */
export function archivoDeMapa(
  estadoClave: string | null | undefined,
  capa: CapaDeMapa = 'municipios',
): string | null {
  const p = estadoClave ? PREFIJO[estadoClave] : undefined
  return p ? `${p}-${capa}.json` : null
}

export function hayCartografia(estadoClave: string | null | undefined) {
  return Boolean(estadoClave && PREFIJO[estadoClave])
}
