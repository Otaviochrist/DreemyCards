#!/usr/bin/env bash
# Auditoria beta — curva de carga: um processo por repetição, preso a 1 CPU. Para no primeiro patamar reprovado.
# uso: run-curve.sh <label> "<níveis>" <reps> [cpu]
label=$1; levels=$2; reps=${3:-3}; cpu=${4:-2}
for u in $levels; do
  bad=0
  for r in $(seq 1 "$reps"); do
    LOAD_LABEL=$label LOAD_USERS=$u LOAD_REP=$r taskset -c "$cpu" node --max-old-space-size=768 node_modules/tsx/dist/cli.mjs scripts/audit-beta/load.ts 2>/dev/null | grep -E "^RESULT|FATAL"
    [ "${PIPESTATUS[0]}" -ne 0 ] && bad=1
  done
  if [ $bad -ne 0 ]; then echo "STOP $label: patamar $u reprovado em pelo menos uma repetição"; exit 3; fi
done
echo "DONE $label: todos os patamares testados passaram"
