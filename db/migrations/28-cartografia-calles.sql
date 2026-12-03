-- Cartografía INE por calle (2023). Catálogo GLOBAL, sin tenant_id.
-- Las llaves `id` de manzana y vialidad son únicas dentro de cada estado, no del país.

create table if not exists cartografia_manzanas (
  estado_clave text not null,
  id integer not null,
  municipio text not null,
  seccion text not null,
  localidad integer,
  manzana integer,
  distrito_federal text,
  distrito_local text,
  primary key (estado_clave, id)
);
create index if not exists cartografia_manzanas_seccion_idx on cartografia_manzanas (estado_clave, seccion);

create table if not exists cartografia_vialidades (
  estado_clave text not null,
  id integer not null,
  nombre text not null,
  tipo integer,
  categoria integer,
  primary key (estado_clave, id)
);
create index if not exists cartografia_vialidades_nombre_idx on cartografia_vialidades (estado_clave, nombre);

-- Un tramo de calle dentro de una manzana, con sus números exteriores tal como los trae el INE.
create table if not exists cartografia_numeros (
  estado_clave text not null,
  id integer not null,
  manzana_id integer not null,
  vialidad_id integer not null,
  tramo_id integer,
  numext text not null,
  primary key (estado_clave, id)
);
create index if not exists cartografia_numeros_manzana_idx on cartografia_numeros (estado_clave, manzana_id);
create index if not exists cartografia_numeros_vialidad_idx on cartografia_numeros (estado_clave, vialidad_id);

create table if not exists cartografia_colonias (
  estado_clave text not null,
  id integer not null,
  puntual boolean not null default false,
  municipio text,
  nombre text not null,
  clasificacion integer,
  cp text,
  otros_cp text,
  geometria jsonb not null,
  primary key (estado_clave, id, puntual)
);
create index if not exists cartografia_colonias_cp_idx on cartografia_colonias (estado_clave, cp);

create table if not exists cartografia_puntos (
  estado_clave text not null,
  capa text not null,
  id integer not null,
  nombre text,
  tipo text,
  longitud double precision not null,
  latitud double precision not null,
  atributos jsonb not null default '{}',
  primary key (estado_clave, capa, id)
);
create index if not exists cartografia_puntos_capa_idx on cartografia_puntos (capa, estado_clave);

-- Dirección → sección: calle y número resueltos a su manzana y sección.
create or replace view cartografia_direcciones as
select n.estado_clave, m.municipio, m.seccion, m.distrito_federal, m.distrito_local,
       v.nombre as calle, n.numext, n.manzana_id
from cartografia_numeros n
join cartografia_manzanas m on m.estado_clave = n.estado_clave and m.id = n.manzana_id
join cartografia_vialidades v on v.estado_clave = n.estado_clave and v.id = n.vialidad_id;

grant select on cartografia_manzanas, cartografia_vialidades, cartografia_numeros,
  cartografia_colonias, cartografia_puntos, cartografia_direcciones to inpol_app;
