#!/usr/bin/env bash
# Registra docker stats cada 2 segundos en un CSV.
# Uso: ./medir.sh evidencias/exp1_medicion.csv   (Ctrl+C para detener)
OUT="${1:-medicion.csv}"
echo "hora,contenedor,cpu,memoria,mem_pct,red,disco,pids" > "$OUT"
while true; do
  docker stats --no-stream --format \
    '{{.Name}},{{.CPUPerc}},{{.MemUsage}},{{.MemPerc}},{{.NetIO}},{{.BlockIO}},{{.PIDs}}' \
  | while read -r linea; do
      echo "$(date +%T),$linea" >> "$OUT"
    done
  sleep 2
done
