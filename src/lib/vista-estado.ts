import 'server-only'
import { sinTenant } from '@/lib/db'
import type { Tenant } from '@/lib/sesion'

export type EstadoLista = { id: string; clave: string; nombre: string }

export type VistaEstado = {
  /** Plaza sin estado propio (administración): ve todos y puede segmentar. */
  nacional: boolean
  estadoId: string | null
  estadoClave: string | null
  estadoNombre: string | null
  /** Solo en la vista nacional: los estados entre los que se puede elegir. */
  estados: EstadoLista[]
}

/**
 * Qué estado se está mirando.
 *
 * Un cliente con estado propio ve siempre y solo el suyo: el parámetro `?estado=`
 * se ignora, para que nadie pueda asomarse a otro cambiando la dirección. Solo la
 * plaza nacional, la que no tiene estado, puede elegir uno.
 */
export async function vistaDeEstado(tenant: Tenant, pedido?: string): Promise<VistaEstado> {
  if (tenant.estado_id) {
    return {
      nacional: false,
      estadoId: tenant.estado_id,
      estadoClave: tenant.estado_clave,
      estadoNombre: tenant.estado_nombre,
      estados: [],
    }
  }
  const estados = await sinTenant<EstadoLista[]>`
    select e.id, e.clave, e.nombre
    from estados e
    where exists (select 1 from secciones s where s.estado_id = e.id)
    order by e.clave`
  const elegido = estados.find((e) => e.clave === pedido)
  return {
    nacional: true,
    estadoId: elegido?.id ?? null,
    estadoClave: elegido?.clave ?? null,
    estadoNombre: elegido?.nombre ?? null,
    estados,
  }
}
