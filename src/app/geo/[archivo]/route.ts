import { sinTenant } from '@/lib/db'
import { leerSesion, tenantDeLaPeticion } from '@/lib/sesion'
import { ESTADO_DE_PREFIJO } from '@/lib/mapas'

const NIVEL: Record<string, string> = {
  municipios: 'municipio',
  'distritos-locales': 'distrito_local',
}

/**
 * Sirve `/geo/<estado>-<capa>.json` desde la tabla `cartografia` cuando el
 * estado no tiene archivo estático en `public/geo/` (los archivos estáticos
 * ganan: Next los entrega antes de llegar aquí).
 *
 * La cartografía es pública, pero cada cliente solo recibe la de su estado (la plaza nacional, todas).
 */
export async function GET(
  _peticion: Request,
  { params }: { params: Promise<{ archivo: string }> },
) {
  const { archivo } = await params
  const m = /^([a-z]+)-(municipios|distritos-locales)\.json$/.exec(archivo)
  const estado = m ? ESTADO_DE_PREFIJO[m[1]] : undefined
  if (!m || !estado) return new Response('No existe', { status: 404 })

  const [tenant, sesion] = await Promise.all([tenantDeLaPeticion(), leerSesion()])
  if (!tenant || !sesion) return new Response('Sin sesión', { status: 401 })
  // Un cliente con estado propio solo recibe el suyo; la plaza nacional (sin estado) recibe cualquiera.
  if (tenant.estado_clave && tenant.estado_clave !== estado) return new Response('Sin acceso', { status: 403 })

  const filas = await sinTenant<{ clave: string; nombre: string | null; geometria: unknown }[]>`
    select clave, nombre, geometria
    from cartografia
    where estado_clave = ${estado} and nivel = ${NIVEL[m[2]]} and vigencia = 2023
    order by clave`
  if (!filas.length) return new Response('Sin cartografía cargada', { status: 404 })

  return Response.json(
    {
      type: 'FeatureCollection',
      features: filas.map((f) => ({
        type: 'Feature',
        geometry: f.geometria,
        properties: { clave: f.clave, nombre: f.nombre ?? `DISTRITO ${f.clave}` },
      })),
    },
    { headers: { 'Cache-Control': 'private, max-age=3600' } },
  )
}
