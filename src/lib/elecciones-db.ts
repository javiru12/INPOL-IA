import 'server-only'
import { sinTenant } from '@/lib/db'
import { eleccionDeClave, ordenarElecciones, type Eleccion } from '@/lib/elecciones'

/**
 * Elecciones con resultados cargados para las secciones de un estado, de la más
 * reciente a la más antigua. Es catálogo global: no lleva tenant.
 */
export async function eleccionesDelEstado(estadoId: string | null): Promise<Eleccion[]> {
  if (!estadoId) return []
  const filas = await sinTenant<{ anio: number; eleccion: string }[]>`
    select distinct t.anio, t.eleccion
    from resultados_seccion_totales t
    join secciones s on s.id = t.seccion_id
    where s.estado_id = ${estadoId}`
  return ordenarElecciones(
    filas.flatMap((f) => {
      const e = eleccionDeClave(`${f.anio}-${f.eleccion}`)
      return e ? [e] : []
    }),
  )
}

/** Elecciones con resultados en cualquier estado: para la vista nacional. */
export async function eleccionesNacionales(): Promise<Eleccion[]> {
  const filas = await sinTenant<{ anio: number; eleccion: string }[]>`
    select anio, eleccion from resultados_seccion_totales group by anio, eleccion`
  return ordenarElecciones(
    filas.flatMap((f) => {
      const e = eleccionDeClave(`${f.anio}-${f.eleccion}`)
      return e ? [e] : []
    }),
  )
}
