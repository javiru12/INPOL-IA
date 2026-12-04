/**
 * Da de alta una plaza (cliente) por cada estado: el cliente, su campaña, un súper
 * administrador y un administrador, y los catálogos base copiados de la plaza modelo.
 * Cada plaza solo ve la cartografía, los mapas y los resultados de su estado.
 *
 *   npx tsx --env-file=.env.local db/alta-plazas.mts [clave INE de estado… | NA]
 *
 * Sin argumentos hace los 32 estados. Se puede correr de nuevo sin duplicar: lo que ya
 * existe no se toca. NO modifica las plazas que ya existen (monterrey, chihuahua).
 * Los usuarios nuevos entran con la contraseña de demostración `inpol2026`.
 */
import postgres from 'postgres'
import bcrypt from 'bcryptjs'

const MODELO = 'monterrey'
const sql = postgres(process.env.DATABASE_URL_ADMIN!, { max: 1 })
const hash = await bcrypt.hash('inpol2026', 10)

const ESTADOS: Record<string, string> = {
  '01': 'Aguascalientes', '02': 'Baja California', '03': 'Baja California Sur', '04': 'Campeche',
  '05': 'Coahuila', '06': 'Colima', '07': 'Chiapas', '08': 'Chihuahua', '09': 'Ciudad de México',
  '10': 'Durango', '11': 'Guanajuato', '12': 'Guerrero', '13': 'Hidalgo', '14': 'Jalisco',
  '15': 'Estado de México', '16': 'Michoacán', '17': 'Morelos', '18': 'Nayarit', '19': 'Nuevo León',
  '20': 'Oaxaca', '21': 'Puebla', '22': 'Querétaro', '23': 'Quintana Roo', '24': 'San Luis Potosí',
  '25': 'Sinaloa', '26': 'Sonora', '27': 'Tabasco', '28': 'Tamaulipas', '29': 'Tlaxcala',
  '30': 'Veracruz', '31': 'Yucatán', '32': 'Zacatecas',
}
// Estas plazas ya existen con su propio nombre y datos: no se tocan.
const EXISTENTES = new Set(['19', '08'])
const ACENTOS = ['#714a85', '#2a6690', '#2f7d6b', '#b25e2c', '#8a3f5e', '#4a5fa3', '#6b7f2a', '#a8483c']

const slug = (n: string) =>
  n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const pedidos = process.argv.slice(2).map((c) => (c.toUpperCase() === 'NA' ? 'NA' : c.padStart(2, '0')))
const [modelo] = await sql`select id from tenants where clave = ${MODELO}`
if (!modelo) throw new Error(`No existe la plaza modelo "${MODELO}"`)

// Catálogos que se copian de la plaza modelo (no se copian datos operativos).
const CATALOGOS = [
  'estatus_peticiones', 'prioridades', 'fuentes', 'dependencias',
  'tipos_movilizador', 'tipos_visita', 'vestimentas',
]
const columnas = async (tabla: string) =>
  (await sql`select column_name from information_schema.columns
             where table_schema = 'public' and table_name = ${tabla}
               and column_name not in ('id', 'tenant_id', 'creado_en', 'creado_por', 'actualizado_en', 'actualizado_por')
             order by ordinal_position`).map((r) => r.column_name as string)

// Plaza nacional: administración, sin estado propio. Ve todos los estados y puede segmentar.
if (pedidos.includes('NA') || !pedidos.length) {
  const [tn] = await sql`
    insert into tenants (clave, nombre, nombre_corto, color_acento, licencia_inicia, licencia_vence, estado_id)
    values ('nacional', 'INPOL Nacional', 'Nacional', '#714a85', current_date, current_date + interval '1 year', null)
    on conflict (clave) do update set nombre = excluded.nombre
    returning id`
  await sql`select set_config('app.tenant_id', ${tn.id}, false)`
  const [{ n: cn }] = await sql`select count(*)::int n from campanias where tenant_id = ${tn.id}`
  if (!cn) {
    await sql`
      insert into campanias (tenant_id, nombre, tipo, fecha_inicia, fecha_termina, fecha_jornada)
      values (${tn.id}, 'Administración Nacional 2026', 'gestión', current_date, current_date + interval '8 months', current_date + interval '8 months')`
  }
  for (const [perfil, nom, ape, usuario] of [
    ['super_admin', 'Gerardo', 'García', 'gerardo'],
    ['admin', 'Patricia', 'Aguirre', 'patricia'],
  ] as const) {
    await sql`
      insert into usuarios (tenant_id, perfil_clave, nombre, apellido_paterno, correo, contrasena_hash)
      values (${tn.id}, ${perfil}, ${nom}, ${ape}, ${usuario + '@nacional.inpol.mx'}, ${hash})
      on conflict (tenant_id, correo) do nothing`
  }
  console.log('  NA Nacional              → nacional             (sin estado: ve todos y segmenta)')
}

let hechas = 0
for (const [clave, nombre] of Object.entries(ESTADOS)) {
  if (EXISTENTES.has(clave)) continue
  if (pedidos.length && !pedidos.includes(clave)) continue
  const [estado] = await sql`select id from estados where clave = ${clave}`
  if (!estado) { console.log(`  ${clave} ${nombre}: el estado no está en la base, lo salto`); continue }

  const claveTenant = slug(nombre)
  const [tenant] = await sql`
    insert into tenants (clave, nombre, nombre_corto, color_acento, licencia_inicia, licencia_vence, estado_id)
    values (${claveTenant}, ${nombre}, ${nombre}, ${ACENTOS[Number(clave) % ACENTOS.length]},
            current_date, current_date + interval '1 year', ${estado.id})
    on conflict (clave) do update set estado_id = coalesce(tenants.estado_id, excluded.estado_id)
    returning id`

  await sql`select set_config('app.tenant_id', ${tenant.id}, false)`

  const [{ n: campanias }] = await sql`select count(*)::int n from campanias where tenant_id = ${tenant.id}`
  if (!campanias) {
    await sql`
      insert into campanias (tenant_id, nombre, tipo, fecha_inicia, fecha_termina, fecha_jornada)
      values (${tenant.id}, ${'Gestión Social ' + nombre + ' 2026'}, 'gestión',
              current_date, current_date + interval '8 months', current_date + interval '8 months')`
  }

  for (const [perfil, nom, ape, usuario] of [
    ['super_admin', 'Gerardo', 'García', 'gerardo'],
    ['admin', 'Patricia', 'Aguirre', 'patricia'],
  ] as const) {
    await sql`
      insert into usuarios (tenant_id, perfil_clave, nombre, apellido_paterno, correo, contrasena_hash)
      values (${tenant.id}, ${perfil}, ${nom}, ${ape}, ${usuario + '@' + claveTenant + '.inpol.mx'}, ${hash})
      on conflict (tenant_id, correo) do nothing`
  }

  const copiadas: string[] = []
  for (const tabla of CATALOGOS) {
    const [{ n }] = await sql.unsafe(`select count(*)::int n from ${tabla} where tenant_id = $1`, [tenant.id])
    if (n) continue
    const cols = (await columnas(tabla)).map((c) => `"${c}"`).join(', ')
    await sql.unsafe(
      `insert into ${tabla} (tenant_id, ${cols}) select $1, ${cols} from ${tabla} where tenant_id = $2`,
      [tenant.id, modelo.id],
    )
    copiadas.push(tabla)
  }

  // Problemáticas y subproblemáticas: la segunda cuelga de la primera.
  const [{ n: probl }] = await sql`select count(*)::int n from problematicas where tenant_id = ${tenant.id}`
  if (!probl) {
    const pc = (await columnas('problematicas')).map((c) => `"${c}"`).join(', ')
    await sql.unsafe(
      `insert into problematicas (tenant_id, ${pc}) select $1, ${pc} from problematicas where tenant_id = $2`,
      [tenant.id, modelo.id],
    )
    const sc = (await columnas('subproblematicas')).filter((c) => c !== 'problematica_id').map((c) => `sp."${c}"`).join(', ')
    const sn = (await columnas('subproblematicas')).filter((c) => c !== 'problematica_id').map((c) => `"${c}"`).join(', ')
    await sql.unsafe(
      `insert into subproblematicas (tenant_id, problematica_id, ${sn})
       select $1, pn.id, ${sc}
       from subproblematicas sp
       join problematicas po on po.id = sp.problematica_id and po.tenant_id = $2
       join problematicas pn on pn.tenant_id = $1 and pn.titulo = po.titulo
       where sp.tenant_id = $2`,
      [tenant.id, modelo.id],
    )
    copiadas.push('problematicas', 'subproblematicas')
  }

  hechas++
  console.log(`  ${clave} ${nombre.padEnd(20)} → ${claveTenant.padEnd(20)} catálogos: ${copiadas.length ? copiadas.length + ' copiados' : 'ya tenía'}`)
}

console.log(`\n${hechas} plazas listas. Entrada: gerardo@<plaza>.inpol.mx / patricia@<plaza>.inpol.mx, contraseña inpol2026`)
await sql.end()
