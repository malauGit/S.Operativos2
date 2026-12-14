# **Plataforma Local de LLM con Open WebUI y Ollama**

## **Autoras**

* Marialaura Calderón Herrera
* Katelyn Roshelle Alleyne Arce

**Universidad Latina de Costa Rica** · Sistemas Operativos II · Docente: Carlos Andrés Méndez Rodríguez · Noviembre 2026

## **Descripción**

Este proyecto despliega una plataforma local de Inteligencia Artificial con **Docker Compose**, formada por dos contenedores: **Ollama**, que descarga y ejecuta modelos de lenguaje livianos usando únicamente la CPU, y **Open WebUI**, que ofrece una interfaz web de chat para interactuar con ellos.

El objetivo es observar, desde la perspectiva de **Sistemas Operativos**, qué recursos consume una carga de IA (procesos, CPU, RAM, disco y red), cómo reaccionan los **cgroups v2** del kernel al limitar CPU y memoria, y cómo los **volúmenes** de Docker mantienen los modelos aunque se destruyan los contenedores.

**Pregunta central:** ¿qué recursos del sistema operativo consume un modelo local cuando responde una consulta?

## **Mapa de entregables**

| # | Entregable | Dónde está |
| --- | --- | --- |
| 1 | `compose.yaml` funcional | [`compose.yaml`](compose.yaml) y [`compose.limites.yaml`](compose.limites.yaml) |
| 2 | Evidencia de Open WebUI funcionando | [`evidencias/open-webui-y-estado/`](evidencias/open-webui-y-estado/) · sección [Ejecución](#ejecución) |
| 3 | Modelo utilizado y justificación | Sección [Modelo utilizado](#modelo-utilizado-y-justificación) |
| 4 | Medición de CPU y memoria durante una consulta | Sección [Experimento 1](#experimento-1-consumo-de-cpu-y-memoria-durante-una-consulta) · [`evidencias/exp1-recursos/`](evidencias/exp1-recursos/) · `evidencias/exp1_medicion.csv` |
| 5 | Dónde se guardan los modelos | Sección [Dónde se guardan los modelos](#dónde-se-guardan-los-modelos) · [`evidencias/exp4-volumenes-persistencia/`](evidencias/exp4-volumenes-persistencia/) |
| 6 | Análisis al limitar CPU o memoria | Secciones [Experimento 2](#experimento-2-límite-de-memoria) y [Experimento 3](#experimento-3-límite-de-cpu) · [`evidencias/exp2-memoria-oom/`](evidencias/exp2-memoria-oom/) · [`evidencias/exp3-cpu-cfs/`](evidencias/exp3-cpu-cfs/) |
| 7 | Diagrama de arquitectura | [`evidencias/arquitectura.png`](evidencias/arquitectura.png) · sección [Arquitectura](#arquitectura) |

## **Tecnologías utilizadas**

* **Docker** y **Docker Compose**
* **Ollama** (servidor de modelos, motor llama.cpp)
* **Open WebUI** (interfaz web)
* **Modelos:** `llama3.2:1b` (principal) y `qwen2.5:0.5b` (comparación)
* **cgroups v2 y namespaces de Linux**
* **Observabilidad:** `docker stats`, `docker inspect`, `ps`, `free`, `curl`, `jq` y archivos de `/sys/fs/cgroup`

## **Arquitectura**

![Diagrama de arquitectura](evidencias/arquitectura.png)

| Componente | Imagen | Puerto en el host | Función | Volumen |
| --- | --- | --- | --- | --- |
| Open WebUI | `ghcr.io/open-webui/open-webui:main` | `0.0.0.0:3000` → 8080 | Interfaz de chat, cuentas e historial | `ollama-webui_open_webui_data` (`/app/backend/data`) |
| Ollama | `ollama/ollama:latest` | `127.0.0.1:11434` → 11434 | Descarga, carga y ejecuta modelos; expone una API HTTP | `ollama-webui_ollama_data` (`/root/.ollama`) |

**Ruta de una consulta**

1. El navegador envía el mensaje a `http://localhost:3000`.
2. Open WebUI llama a `http://ollama:11434/api/generate` por el DNS interno de la red bridge `ollama-webui_default`.
3. Si el modelo no está en RAM, `ollama serve` lo lee desde `/root/.ollama` y lanza el proceso `llama-server`.
4. Los hilos de inferencia calculan los tokens en la CPU.
5. La respuesta vuelve a Open WebUI junto con métricas (`eval_count`, `eval_duration`, `load_duration`).
6. El modelo permanece en RAM durante `OLLAMA_KEEP_ALIVE` (10 minutos, configurado en este proyecto) y luego se libera.

## **Estructura del repositorio**

```text
proyecto-llm-ollama-webui/
├── README.md
├── compose.yaml
├── compose.limites.yaml
├── .env.example
├── .gitignore
├── medir.sh
└── evidencias/
    ├── arquitectura.png
    ├── exp1_medicion.csv
    ├── exp1-recursos/
    ├── open-webui-y-estado/
    ├── exp2-memoria-oom/
    ├── exp3-cpu-cfs/
    └── exp4-volumenes-persistencia/
```

## **Ejecución**

### **Requisitos**

* Linux (probado en Ubuntu sobre WSL2) con cgroups v2
* Docker y Docker Compose v2
* 8 GB de RAM recomendados (el equipo de prueba tenía 7,6 GiB y 2 GiB de swap) y 10 GB de disco libre
* `jq` para calcular tokens por segundo

### **1. Configurar variables**

```bash
cp .env.example .env
# Generar una clave aleatoria y pegarla en WEBUI_SECRET_KEY
openssl rand -hex 32
```

### **2. Levantar la plataforma**

```bash
docker compose up -d
docker compose ps
```

Ambos contenedores deben aparecer en estado `healthy` y `running` (ver [captura](evidencias/open-webui-y-estado/01-compose-ps-ollama-list-free.png)).

### **3. Descargar los modelos**

```bash
source .env
docker exec -it ollama ollama pull "$MODELO"
docker exec -it ollama ollama pull qwen2.5:0.5b
docker exec -it ollama ollama list
```

### **4. Usar la interfaz**

Abrir `http://localhost:3000`, crear la cuenta de administrador (el primer usuario registrado) y elegir el modelo en el chat.

### **5. Probar la API de Ollama**

```bash
curl -s http://127.0.0.1:11434/api/generate -d '{
  "model": "llama3.2:1b",
  "prompt": "Resume qué es un proceso y qué es un hilo.",
  "stream": false
}' | jq '{eval_count, eval_duration, tokens_per_sec: (.eval_count / (.eval_duration / 1000000000))}'
```

### **Detener**

```bash
docker compose stop        # detiene sin borrar nada
docker compose down        # elimina contenedores y red; conserva volúmenes
docker compose down -v     # elimina también los volúmenes (se pierden modelos y datos)
```

## **Modelo utilizado y justificación**

El equipo de pruebas tiene **7,6 GiB de RAM**, 2 GiB de swap y **no tiene GPU**, y además comparte recursos con otros contenedores de laboratorio. Con esas condiciones se eligió:

| Modelo | Tamaño en disco | RAM aprox. al cargar | Rol en el proyecto |
| --- | --- | --- | --- |
| `llama3.2:1b` (1,2B, Q8_0) | 1,3 GB | 1,5 a 2,0 GB | **Modelo principal:** buen equilibrio en español, carga medible en CPU y referencia para los límites |
| `qwen2.5:0.5b` | 397 MB | 0,5 a 1,0 GB | Modelo ultraligero para validar inferencia bajo un límite de 1024 MiB sin provocar OOM |
| `tinyllama` (referencia) | 637 MB | 1,0 GB | Descartado: menor coherencia en respuestas técnicas |
| `llama3.2:3b` (referencia) | 2,0 GB | 3,0 a 4,0 GB | No usado: en un host de 7,6 GiB dejaba poco margen para las pruebas |

La velocidad se calcula con los contadores en nanosegundos que devuelve `/api/generate`: `tokens/s = eval_count / (eval_duration / 10⁹)`.

## **Experimento 1: consumo de CPU y memoria durante una consulta**

`medir.sh` registró `docker stats` cada 2 segundos en `evidencias/exp1_medicion.csv` (409 registros) mientras se enviaba al modelo `llama3.2:1b` la consulta «Explica brevemente qué es un cgroup y qué es un namespace en Linux». Resultado: **344 tokens** en 58,61 s de generación, con una carga inicial del modelo desde disco de 18,68 s, es decir **5,87 tokens/s**.

| Fase | CPU Ollama | RAM Ollama | CPU Open WebUI | RAM Open WebUI | Observación |
| --- | --- | --- | --- | --- | --- |
| I. Reposo | 0,00 a 0,01 % | 248,7 MiB | 0,79 a 1,04 % | 672,2 MiB | 13 PIDs en Ollama, sin proceso `llama-server` |
| II. Carga del modelo | 85 a 100 % | 1,50 a 1,98 GiB | 0,80 % | 710,0 MiB | Lectura intensiva de `/root/.ollama` (18,68 s) |
| III. Generando respuesta | 100 % | 2,575 GiB | 0,81 % | 745,7 MiB | 67 PIDs/hilos en Ollama |
| IV. Modelo cargado, sin consultas | 0,01 % | 2,575 GiB | 0,70 a 1,23 % | 745,5 MiB | La CPU baja, la RAM sigue reservada |
| V. Tras vencer `OLLAMA_KEEP_ALIVE` | 0,00 % | 255,0 MiB | 0,80 % | 740,0 MiB | Ollama libera unos 2,3 GiB |

![RAM y CPU por fase](evidencias/exp1-recursos/02-grafica-ram-cpu-por-fase.png)

Captura de `docker stats` con Ollama en 2,574 GiB y 67 PIDs: [`01-docker-stats-ollama-openwebui.png`](evidencias/exp1-recursos/01-docker-stats-ollama-openwebui.png).

**Conclusión:** una inferencia tiene dos etapas, una intensiva en disco y asignación de RAM (carga del modelo) y otra intensiva en CPU (generación de tokens). Open WebUI casi no consume porque solo reenvía texto.

## **Experimento 2: límite de memoria**

Se aplicó `mem_limit: 1024m` y `memswap_limit: 1024m` al servicio `ollama` con `compose.limites.yaml`. En el cgroup del contenedor, `memory.max` pasó de `max` a **1073741824 bytes** (1024 MiB).

```bash
docker compose -f compose.yaml -f compose.limites.yaml up -d
CID=$(docker inspect -f '{{.Id}}' ollama)
CG_PATH=$(find /sys/fs/cgroup -name "*${CID}*" -type d | head -n 1)
cat "$CG_PATH/memory.max"
cat "$CG_PATH/memory.events"
docker inspect ollama --format 'Status={{.State.Status}} OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}'
```

| Modelo | Límite | Resultado | Evidencia |
| --- | --- | --- | --- |
| `qwen2.5:0.5b` (397 MB) | 1024 MiB | Ejecución correcta, respuesta completa a unos 31 a 33 tokens/s | `oom=0`, `oom_kill=0`, `OOMKilled=false` |
| `llama3.2:1b` (1,3 GB) | 1024 MiB | El modelo no cabe: el kernel invoca al OOM killer y termina el proceso; Docker reinicia el contenedor por `restart: unless-stopped` | `max=377`, `oom=3`, `oom_kill=3`, `OOMKilled=true` |

![Evidencia de OOM kill](evidencias/exp2-memoria-oom/04-oomkilled-true-memory-events.png)

Todas las capturas están en [`evidencias/exp2-memoria-oom/`](evidencias/exp2-memoria-oom/).

**Conclusión:** cuando la memoria se agota no hay forma de pausar el proceso: el kernel lo termina.

## **Experimento 3: límite de CPU**

Para aislar el efecto de la CPU sin errores de memoria se fijó `mem_limit: 2048m` y se repitió la misma consulta («Resume qué es un proceso y qué es un hilo») sobre `llama3.2:1b` con tres cuotas:

| Configuración | `cpu.max` | Tokens | Duración | Velocidad | `nr_throttled` | `throttled_usec` |
| --- | --- | --- | --- | --- | --- | --- |
| Sin límite | `max 100000` | 616 | 120,04 s | 5,13 tok/s | 0 → 0 | 0 |
| `cpus: "2.0"` | `200000 100000` | 526 | 118,78 s | 4,43 tok/s | 0 → 1245 | 510 831 357 |
| `cpus: "0.5"` | `50000 100000` | 391 | 1348,09 s | 0,29 tok/s | 25 → 14024 | 8 133 568 243 |

![Velocidad y throttling](evidencias/exp3-cpu-cfs/07-grafica-tokens-vs-throttling.png)

Con 0,5 CPU el planificador CFS permite 50 ms de ejecución por cada período de 100 ms y la velocidad cae un **94,3 %** (de 5,13 a 0,29 tokens/s). A diferencia de la memoria, **el límite de CPU nunca mata el proceso**: el planificador pausa los hilos hasta el siguiente período. Capturas en [`evidencias/exp3-cpu-cfs/`](evidencias/exp3-cpu-cfs/).

## **Experimento 4: persistencia y dónde se guardan los modelos**

### **Dónde se guardan los modelos**

Los modelos viven en el volumen nombrado `ollama-webui_ollama_data`, montado en `/root/.ollama` dentro del contenedor de Ollama. En el host Docker lo guarda en:

```text
/var/lib/docker/volumes/ollama-webui_ollama_data/_data
```

Los usuarios y conversaciones de Open WebUI están en `ollama-webui_open_webui_data` (`/app/backend/data`). Ver [`02-docker-volume-inspect.png`](evidencias/exp4-volumenes-persistencia/02-docker-volume-inspect.png).

### **Prueba de persistencia**

| Escenario | Comandos | Resultado |
| --- | --- | --- |
| Eliminar contenedores, conservar volúmenes | `docker compose down` y `up -d` | Se eliminan contenedores y red, pero `qwen2.5:0.5b` y `llama3.2:1b` siguen en `ollama list` sin volver a descargarse |
| Eliminar también los volúmenes | `docker compose down -v` y `up -d` | Los volúmenes se recrean vacíos y `ollama list` no muestra modelos: hay que volver a descargarlos |

**Conclusión:** la capa escribible del contenedor es efímera; los datos que importan deben vivir en volúmenes. Capturas en [`evidencias/exp4-volumenes-persistencia/`](evidencias/exp4-volumenes-persistencia/).

## **Relación con Sistemas Operativos**

| Concepto | Qué se observó |
| --- | --- |
| Procesos e hilos | `ollama serve` y su subproceso `llama-server` son procesos nativos del host con muchos hilos (67 PIDs en `docker stats`); dentro del contenedor el proceso principal es el PID 1 |
| Memoria y OOM killer | La RAM de Ollama sube de 248,7 MiB a unos 2,5 GiB al cargar el modelo; con 1024 MiB el kernel activa el OOM killer |
| Planificación de CPU | Los hilos de llama.cpp compiten por los núcleos; `cpu.max` limita el tiempo con CFS y el exceso se refleja en `nr_throttled` |
| Cgroups v2 | Cada contenedor tiene su cgroup; el kernel contabiliza y aplica límites con `memory.max`, `memory.events`, `cpu.max` y `cpu.stat` |
| Namespaces | Cada contenedor tiene su propia vista de procesos, red, montajes, hostname e IPC sobre un mismo kernel |
| Almacenamiento | Imágenes en capas de solo lectura (overlay2) más capa escribible efímera; volúmenes persistentes en `/var/lib/docker/volumes/` |
| Red virtual | Bridge `ollama-webui_default`, DNS interno por nombre de servicio y NAT para publicar el puerto 3000 |

## **Seguridad**

| Riesgo | Mitigación |
| --- | --- |
| La API de Ollama no tiene autenticación | Se publica solo en `127.0.0.1:11434`; Open WebUI la usa por la red interna |
| Registro abierto de usuarios | Crear el administrador y deshabilitar el registro público (`ENABLE_SIGNUP=false`) |
| Clave de sesión predecible | `WEBUI_SECRET_KEY` aleatoria de 64 caracteres en `.env` |
| Secretos en el repositorio | `.env` está en `.gitignore`; solo se sube `.env.example` |
| Consumo ilimitado de CPU y memoria | `mem_limit`, `memswap_limit` y `cpus` en `compose.limites.yaml` |

## **Problemas encontrados y soluciones**

| Problema | Causa | Solución |
| --- | --- | --- |
| `curl` a `127.0.0.1:11434/api/tags` devolvía `{"models":[]}` aunque `docker exec ollama ollama list` mostraba modelos | Una instancia nativa de Ollama (Snap) ocupaba el puerto 11434 del host | `sudo snap stop ollama && sudo snap disable ollama` y recrear con `docker compose down && docker compose up -d` |
| `docker compose ps` salía vacío | Se ejecutaba desde la carpeta de otro laboratorio | Ejecutar los comandos desde la carpeta del proyecto |
| `ollama pull` falló con `network is unreachable` | Pérdida temporal de DNS/red en el entorno WSL2 | Restablecer la conectividad y repetir el `pull` |
| `services must be a mapping` al aplicar `compose.limites.yaml` | El YAML se creó sin la indentación obligatoria | Recrear el archivo con la indentación correcta |
| `OOMKilled=true` con `llama3.2:1b` | El modelo supera el límite de 1024 MiB | Comportamiento esperado del Experimento 2; en el Experimento 3 se subió a 2048 MiB |

## **Conclusiones**

Es viable operar modelos de lenguaje locales sin GPU con modelos cuantizados livianos: `qwen2.5:0.5b` alcanzó unos 31 a 33 tokens/s y `llama3.2:1b` entre 5 y 8 tokens/s en CPU. La telemetría mostró dos etapas en cada inferencia: carga del modelo (disco y RAM) y generación de tokens (100 % de CPU).

Los cgroups v2 permitieron contrastar dos mecanismos distintos del kernel: la memoria se controla con terminación del proceso (OOM killer), mientras que la CPU se regula con cuotas de tiempo (throttling) que degradan el rendimiento sin destruir el proceso. Los volúmenes nombrados, la red bridge con DNS interno y el enlace de Ollama solo a `127.0.0.1` garantizan persistencia de datos y aislamiento de los servicios.

## **Referencias**

* [Docker Compose](https://docs.docker.com/compose/)
* [Volúmenes de Docker](https://docs.docker.com/engine/storage/volumes/)
* [Control Group v2 (documentación del kernel)](https://docs.kernel.org/admin-guide/cgroup-v2.html)
* [namespaces(7)](https://man7.org/linux/man-pages/man7/namespaces.7.html)
* [API de Ollama](https://github.com/ollama/ollama/blob/main/docs/api.md)
* [Open WebUI](https://docs.openwebui.com/)
