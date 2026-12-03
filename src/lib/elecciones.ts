/**
 * Elecciones del INE con resultados por sección cargados en
 * `resultados_historicos` y `resultados_seccion_totales`.
 *
 * Sin `server-only` a propósito: las pantallas de cliente muestran las etiquetas.
 */
export type Eleccion = { clave: string; anio: number; eleccion: string; etiqueta: string }

export const ELECCIONES: Eleccion[] = [
  { clave: '2024-diputado_federal', anio: 2024, eleccion: 'diputado_federal', etiqueta: 'Diputaciones federales 2024' },
  { clave: '2024-presidente', anio: 2024, eleccion: 'presidente', etiqueta: 'Presidencia 2024' },
  { clave: '2024-senador', anio: 2024, eleccion: 'senador', etiqueta: 'Senado 2024' },
  { clave: '2021-diputado_federal', anio: 2021, eleccion: 'diputado_federal', etiqueta: 'Diputaciones federales 2021' },
  { clave: '2018-presidente', anio: 2018, eleccion: 'presidente', etiqueta: 'Presidencia 2018' },
  { clave: '2018-diputado_federal', anio: 2018, eleccion: 'diputado_federal', etiqueta: 'Diputaciones federales 2018' },
  { clave: '2018-senador', anio: 2018, eleccion: 'senador', etiqueta: 'Senado 2018' },
  { clave: '2015-gobernador', anio: 2015, eleccion: 'gobernador', etiqueta: 'Gubernatura 2015' },
]

/** Si nadie elige, se enseña la primera de la lista. */
export function eleccionDe(clave: string | undefined): Eleccion {
  return ELECCIONES.find((e) => e.clave === clave) ?? ELECCIONES[0]
}
