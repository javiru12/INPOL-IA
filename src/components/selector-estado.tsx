import Link from 'next/link'
import type { EstadoLista } from '@/lib/vista-estado'

/**
 * Segmentar por estado en la plaza nacional. Sin JavaScript: es un `<details>` con
 * enlaces, así que la elección viaja en la dirección y se puede compartir.
 */
export function SelectorEstado({
  estados,
  actual,
  href,
}: {
  estados: EstadoLista[]
  actual: string | null
  href: (clave: string | null) => string
}) {
  const nombre = estados.find((e) => e.clave === actual)?.nombre
  return (
    <details className="mb-3">
      <summary className="boton boton-neutro !h-8 inline-flex cursor-pointer text-[var(--text-menuda)]">
        Estado: {nombre ?? 'todos'}
      </summary>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Link
          href={href(null)}
          className={`boton !h-7 !px-2.5 text-[var(--text-menuda)] ${actual ? 'boton-neutro' : 'boton-primario'}`}
        >
          Todos los estados
        </Link>
        {estados.map((e) => (
          <Link
            key={e.clave}
            href={href(e.clave)}
            className={`boton !h-7 !px-2.5 text-[var(--text-menuda)] ${actual === e.clave ? 'boton-primario' : 'boton-neutro'}`}
          >
            {e.nombre}
          </Link>
        ))}
      </div>
    </details>
  )
}
