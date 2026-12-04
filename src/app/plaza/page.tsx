import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { tenantsDisponibles, recordarTenant } from '@/lib/sesion'
import { Marca } from '@/components/marca'
import { SelectorPlaza } from './selector-plaza'

export const metadata: Metadata = { title: 'Elegir plaza' }

/**
 * La lista de clientes sale de la base, así que esta pantalla no se puede
 * congelar en el build: daría de alta una plaza y seguiría sin aparecer.
 * Además, prerenderizarla obliga a tener la base levantada para compilar,
 * lo que rompe cualquier despliegue donde el build corre antes que la
 * conexión a datos.
 */
export const dynamic = 'force-dynamic'

export default async function Plaza() {
  const clientes = await tenantsDisponibles()

  async function elegir(datos: FormData) {
    'use server'
    const clave = String(datos.get('clave') ?? '')
    if (clave) await recordarTenant(clave)
    redirect('/entrar')
  }

  return (
    <main className="grid min-h-screen place-items-center px-6 py-16">
      <div className="w-full max-w-xl">
        <Marca />

        {/* Antes decía «en producción se entra por el subdominio de cada
            una»: le explicaba al usuario cómo está montado el sistema en
            vez de qué está eligiendo. */}
        <h1 className="mt-9 text-[length:var(--text-pagina)] font-semibold leading-tight tracking-[-0.02em]">
          ¿A qué plaza entras?
        </h1>
        <p className="mt-2 text-[var(--color-tinta-2)]">
          Cada plaza lleva su propia operación: sus peticiones, su padrón y su
          equipo, y ve solo lo de su estado. Elige la tuya para entrar.
        </p>

        <SelectorPlaza plazas={clientes} entrar={elegir} />

        {clientes.length === 0 && (
          <p className="panel mt-6 px-4 py-6 text-center text-[var(--text-menuda)] text-[var(--color-tinta-2)]">
            No hay clientes dados de alta todavía.
          </p>
        )}
      </div>
    </main>
  )
}
