-- Las pantallas buscan por año y elección: la llave única empieza por sección, así que
-- con millones de filas cada consulta recorría la tabla completa.
create index if not exists resultados_historicos_eleccion_idx
  on resultados_historicos (anio, eleccion, seccion_id);
create index if not exists resultados_seccion_totales_eleccion_idx
  on resultados_seccion_totales (anio, eleccion, seccion_id);
