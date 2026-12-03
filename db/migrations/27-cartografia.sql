-- Cartografía electoral del INE (2023) de los 32 estados.
-- Catálogo GLOBAL (sin tenant_id), igual que la geografía de las migraciones 05 y 06.

-- La distritación cambió en 2023 (NL pasó de 12 a 14 distritos federales).
-- Los distritos de 2017 se conservan con su vigencia y conviven con los nuevos.
alter table distritos add column if not exists vigencia integer not null default 2017;
alter table distritos drop constraint if exists distritos_estado_id_ambito_clave_key;
alter table distritos drop constraint if exists distritos_estado_ambito_clave_vigencia_key;
alter table distritos add constraint distritos_estado_ambito_clave_vigencia_key
  unique (estado_id, ambito, clave, vigencia);

create table if not exists cartografia (
  nivel text not null check (nivel in ('entidad','distrito_federal','distrito_local','municipio','seccion')),
  estado_clave text not null,
  clave text not null,
  vigencia integer not null,
  nombre text,
  propiedades jsonb not null default '{}',
  bbox double precision[] not null,
  geometria jsonb not null,
  primary key (nivel, estado_clave, clave, vigencia)
);

create index if not exists cartografia_estado_nivel_idx on cartografia (estado_clave, nivel);

grant select on cartografia to inpol_app;
