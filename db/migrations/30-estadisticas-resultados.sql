-- El año y la elección van juntos (2015 solo tiene gobernador y diputado local), pero el
-- planificador los trata como independientes y estima 662 filas donde hay 28,587. Con esa
-- cifra elige cruzar listas de 26 mil filas contra sí mismas (6.7 millones de comparaciones):
-- la pantalla de inicio tardaba 13 s. Estas estadísticas le dan la correlación.
create statistics if not exists resultados_historicos_anio_eleccion (dependencies, mcv)
  on anio, eleccion from resultados_historicos;
create statistics if not exists resultados_seccion_totales_anio_eleccion (dependencies, mcv)
  on anio, eleccion from resultados_seccion_totales;
analyze resultados_historicos;
analyze resultados_seccion_totales;
