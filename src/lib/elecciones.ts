/**
 * Elecciones del INE con resultados por sección en `resultados_historicos` y
 * `resultados_seccion_totales`. La lista que ve cada cliente sale de la base
 * (`eleccionesDelEstado`): cada estado tiene las suyas.
 *
 * Sin `server-only` a propósito: las pantallas de cliente muestran las etiquetas.
 */
export type Eleccion = { clave: string; anio: number; eleccion: string; etiqueta: string }

const NOMBRES: Record<string, string> = {
  presidente: 'Presidencia',
  gobernador: 'Gubernatura',
  diputado_federal: 'Diputaciones federales',
  senador: 'Senado',
  ayuntamiento: 'Ayuntamientos',
  diputado_mr: 'Diputaciones locales',
}

/** Orden en que se enseñan las elecciones de un mismo año. */
export const ORDEN_ELECCION = Object.keys(NOMBRES)

/** Si nadie elige, se enseña esta, y si el estado no la tiene, la primera de su lista. */
export const POR_DEFECTO = '2024-diputado_federal'

export function eleccionDeClave(clave: string | undefined): Eleccion | null {
  const m = /^(\d{4})-([a-z_]+)$/.exec(clave ?? '')
  if (!m || !NOMBRES[m[2]]) return null
  const anio = Number(m[1])
  return { clave: `${anio}-${m[2]}`, anio, eleccion: m[2], etiqueta: `${NOMBRES[m[2]]} ${anio}` }
}

export function eleccionDe(clave: string | undefined): Eleccion {
  return eleccionDeClave(clave) ?? eleccionDeClave(POR_DEFECTO)!
}

/** Elige la pedida si el estado la tiene; si no, la de por defecto o la primera disponible. */
export function elegirEleccion(disponibles: Eleccion[], pedida: string | undefined): Eleccion {
  return (
    disponibles.find((e) => e.clave === pedida) ??
    disponibles.find((e) => e.clave === POR_DEFECTO) ??
    disponibles[0] ??
    eleccionDe(pedida)
  )
}

export function ordenarElecciones(lista: Eleccion[]): Eleccion[] {
  return [...lista].sort(
    (a, b) => b.anio - a.anio || ORDEN_ELECCION.indexOf(a.eleccion) - ORDEN_ELECCION.indexOf(b.eleccion),
  )
}
