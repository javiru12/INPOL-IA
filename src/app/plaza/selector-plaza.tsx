'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'

export type PlazaItem = {
  clave: string
  nombre: string
  nombre_corto: string | null
  color_acento: string | null
  estado: string | null
}

const sinAcentos = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const iniciales = (p: PlazaItem) =>
  (p.nombre_corto ?? p.nombre)
    .split(' ')
    .filter((x) => x.length > 2)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase() || (p.nombre_corto ?? p.nombre).slice(0, 2).toUpperCase()

const ULTIMA = 'inpol_ultima_plaza'

function Ficha({ p, tam = 'h-9 w-9' }: { p: PlazaItem; tam?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid ${tam} shrink-0 place-items-center rounded-[var(--radius-md)] text-[var(--text-menuda)] font-semibold text-white`}
      style={{ background: p.color_acento ?? 'var(--color-acento)' }}
    >
      {iniciales(p)}
    </span>
  )
}

/**
 * Elegir plaza: un desplegable con buscador en lugar de una tarjeta por plaza.
 * Con 33 plazas la lista de tarjetas era interminable; así se escribe el estado
 * y se entra con un clic o con Enter. La plaza de administración (sin estado)
 * va aparte y destacada, y se recuerda la última que se usó en este navegador.
 */
export function SelectorPlaza({
  plazas,
  entrar,
}: {
  plazas: PlazaItem[]
  entrar: (datos: FormData) => Promise<void>
}) {
  const idLista = useId()
  const formulario = useRef<HTMLFormElement>(null)
  const campoClave = useRef<HTMLInputElement>(null)
  const buscador = useRef<HTMLInputElement>(null)
  const contenedor = useRef<HTMLDivElement>(null)

  const [texto, setTexto] = useState('')
  const [abierto, setAbierto] = useState(false)
  const [activa, setActiva] = useState(0)
  const [ultima, setUltima] = useState<PlazaItem | null>(null)
  const [enviando, setEnviando] = useState(false)

  const administracion = plazas.filter((p) => !p.estado)
  const porEstado = plazas.filter((p) => p.estado)

  const filtradas = useMemo(() => {
    const q = sinAcentos(texto.trim())
    if (!q) return porEstado
    return porEstado.filter((p) => sinAcentos(`${p.nombre} ${p.estado ?? ''} ${p.clave}`).includes(q))
  }, [texto, porEstado])

  useEffect(() => {
    try {
      const guardada = localStorage.getItem(ULTIMA)
      setUltima(plazas.find((p) => p.clave === guardada) ?? null)
    } catch {
      /* sin almacenamiento: simplemente no se recuerda */
    }
  }, [plazas])

  useEffect(() => {
    if (!abierto) return
    const cerrar = (e: MouseEvent) => {
      if (!contenedor.current?.contains(e.target as Node)) setAbierto(false)
    }
    document.addEventListener('mousedown', cerrar)
    return () => document.removeEventListener('mousedown', cerrar)
  }, [abierto])

  useEffect(() => setActiva(0), [texto])

  function ir(p: PlazaItem) {
    if (enviando || !campoClave.current) return
    setEnviando(true)
    setAbierto(false)
    try {
      localStorage.setItem(ULTIMA, p.clave)
    } catch {
      /* sin almacenamiento */
    }
    campoClave.current.value = p.clave
    formulario.current?.requestSubmit()
  }

  function teclas(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAbierto(true)
      setActiva((i) => Math.min(i + 1, filtradas.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiva((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const p = filtradas[activa]
      if (p) ir(p)
    } else if (e.key === 'Escape') {
      setAbierto(false)
    }
  }

  useEffect(() => {
    if (!abierto) return
    document.getElementById(`${idLista}-${activa}`)?.scrollIntoView({ block: 'nearest' })
  }, [activa, abierto, idLista])

  return (
    <form ref={formulario} action={entrar} className="mt-7 space-y-4">
      <input ref={campoClave} type="hidden" name="clave" defaultValue="" />

      {ultima && (
        <button
          type="button"
          onClick={() => ir(ultima)}
          disabled={enviando}
          className="panel group flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:border-[var(--color-acento-borde)] hover:bg-[var(--color-acento-suave)] disabled:opacity-60"
        >
          <Ficha p={ultima} tam="h-10 w-10" />
          <span className="min-w-0 flex-1">
            <span className="block text-[var(--text-menuda)] text-[var(--color-tinta-3)]">Continuar en</span>
            <span className="block truncate font-semibold">{ultima.nombre}</span>
          </span>
          <span className="shrink-0 text-[var(--color-tinta-3)] transition-transform group-hover:translate-x-0.5">→</span>
        </button>
      )}

      <div ref={contenedor} className="relative">
        <label htmlFor={`${idLista}-buscar`} className="mb-1.5 block text-[var(--text-menuda)] font-medium text-[var(--color-tinta-2)]">
          Plaza por estado <span className="text-[var(--color-tinta-3)]">· {porEstado.length}</span>
        </label>
        <div className="relative">
          <input
            ref={buscador}
            id={`${idLista}-buscar`}
            role="combobox"
            aria-expanded={abierto}
            aria-controls={idLista}
            aria-autocomplete="list"
            aria-activedescendant={abierto && filtradas[activa] ? `${idLista}-${activa}` : undefined}
            autoComplete="off"
            className="campo w-full pr-10"
            placeholder="Escribe o elige tu estado…"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value)
              setAbierto(true)
            }}
            onFocus={() => setAbierto(true)}
            onKeyDown={teclas}
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label={abierto ? 'Cerrar la lista de plazas' : 'Abrir la lista de plazas'}
            onClick={() => {
              setAbierto((a) => !a)
              buscador.current?.focus()
            }}
            className="absolute inset-y-0 right-0 grid w-10 place-items-center text-[var(--color-tinta-3)] hover:text-[var(--color-tinta)]"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" className={abierto ? 'rotate-180' : ''}>
              <path d="M3 5.25 7 9l4-3.75" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        {abierto && (
          <ul
            id={idLista}
            role="listbox"
            className="panel absolute z-20 mt-1.5 max-h-72 w-full overflow-y-auto p-1.5 shadow-lg"
          >
            {filtradas.length === 0 && (
              <li className="px-3 py-4 text-center text-[var(--text-menuda)] text-[var(--color-tinta-2)]">
                Ninguna plaza coincide con «{texto}».
              </li>
            )}
            {filtradas.map((p, i) => (
              <li
                key={p.clave}
                id={`${idLista}-${i}`}
                role="option"
                aria-selected={i === activa}
                onMouseEnter={() => setActiva(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => ir(p)}
                className={`flex cursor-pointer items-center gap-3 rounded-[var(--radius-sm)] px-2.5 py-2 ${
                  i === activa ? 'bg-[var(--color-acento-suave)]' : ''
                }`}
              >
                <Ficha p={p} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.nombre}</span>
                  <span className="block truncate text-[var(--text-menuda)] text-[var(--color-tinta-3)]">
                    {p.estado ? `${p.estado.charAt(0)}${p.estado.slice(1).toLowerCase()} · ` : ''}
                    <span className="clave">{p.clave}.inpol.mx</span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {administracion.map((p) => (
        <div key={p.clave}>
          <p className="mb-1.5 text-[var(--text-menuda)] font-medium text-[var(--color-tinta-2)]">Administración</p>
          <button
            type="button"
            onClick={() => ir(p)}
            disabled={enviando}
            className="panel group flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:border-[var(--color-acento-borde)] hover:bg-[var(--color-acento-suave)] disabled:opacity-60"
          >
            <Ficha p={p} tam="h-10 w-10" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{p.nombre}</span>
              <span className="block text-[var(--text-menuda)] text-[var(--color-tinta-2)]">
                Ve todos los estados y se puede segmentar por uno
              </span>
            </span>
            <span className="shrink-0 text-[var(--color-tinta-3)] transition-transform group-hover:translate-x-0.5">→</span>
          </button>
        </div>
      ))}
    </form>
  )
}
