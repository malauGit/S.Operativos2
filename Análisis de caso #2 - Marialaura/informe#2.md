# Análisis de caso 2: Plataforma de inferencia de IA

**Universidad Latina de Costa Rica · BISOF-18 Sistemas Operativos II**
Integrantes: ______________________ · 12 de diciembre de 2026

## 1. Arquitectura propuesta

Se propone empezar en un servidor con Docker Compose y pasar a KServe solo cuando la demanda o la disponibilidad lo exijan.

![Arquitectura](imagenes/00-arquitectura.png)

La arquitectura es la meta. El prototipo usa un servidor propio en Python (`server.py`) con ONNX Runtime; Triton y vLLM no se ejecutaron.

| Pieza | Qué es | En el prototipo |
|---|---|---|
| Modelo | Grafo y pesos entrenados | Clasificador de dígitos 8×8 en ONNX |
| Motor de inferencia | Ejecuta las operaciones | ONNX Runtime (CPU) |
| Servidor de inferencia | API, cola, batching, versiones y métricas | `server.py` |

## 2. Publicación del modelo

Equipo: Ubuntu en una laptop (WSL), 12 CPU lógicas, 7.6 GiB de RAM, Python 3.14. La inferencia corre en CPU.

Versión 1: 96.39 % de exactitud, 0.02 MB. Versión 2: 98.06 %, 17.40 MB.

![Creación de modelos](imagenes/01-modelos.png)
![Servidor y memoria](imagenes/02-servidor-memoria.png)
![ps y top](imagenes/03-ps-top.png)

- El proceso `server.py` (PID 94518, 28 hilos) carga el modelo.
- Memoria: 111.6 MB antes de cargar y 120.3 MB después.
- Puertos: 8000 (HTTP) y 50051 (gRPC), solo en la interfaz local.
- Recursos del sistema operativo: proceso, hilos, memoria, archivos, sockets y CPU.

## 3. Comunicación HTTP y gRPC

![Puertos, curl y cliente](imagenes/04-puertos-curl-grpc.png)

| Medida (mediana de 300 solicitudes) | Resultado |
|---|---|
| HTTP persistente | 5.07 ms |
| HTTP creando cliente y conexión cada vez | 15.33 ms |
| gRPC persistente | 6.74 ms |
| Tamaño JSON / Protobuf | 405 / 259 bytes |

- gRPC envió menos bytes, pero **no fue más rápido** en esta prueba local con mensajes pequeños.
- Reutilizar la conexión fue lo que más redujo la latencia (la cifra de 15.33 ms incluye también crear el cliente).
- Una llamada local comparte memoria. Una remota serializa, cruza sockets y puede fallar por separado.

`strace` del cliente: 21 538 llamadas al sistema, 1 066 con error, 41.5 s acumulados entre hilos.

![strace](imagenes/05-strace.png)

## 4. Concurrencia, planificación y batching

| Clientes | p50 (ms) | p95 (ms) | Solic./s | CPU servidor | Batch medio | Errores |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 8.0 | 12.8 | 116 | 41 % | 1.0 | 0 |
| 2 | 9.1 | 16.5 | 197 | 45 % | 1.9 | 0 |
| 5 | 17.0 | 38.7 | 250 | 70 % | 1.9 | 0 |

De 2 a 5 clientes el throughput subió solo 27 % y la latencia p95 más que se duplicó: las solicitudes empiezan a esperar. La captura no incluye el nivel de 10 clientes.

![Tabla de concurrencia](imagenes/06-concurrencia.png)
![htop 1](imagenes/07-htop-1.png)
![htop 2](imagenes/08-htop-2.png)

**Efecto del batching (medición de referencia en otra máquina: nube, 2 vCPU, modelo v2; no es nuestro equipo)**

| Clientes | Solic./s sin / con batching | p50 sin / con (ms) |
|---:|---:|---:|
| 1 | 368 / 201 | 2.6 / 4.9 |
| 5 | 588 / 636 | 8.3 / 7.8 |
| 10 | 599 / 840 | 16.5 / 11.2 |

El batching ayuda con muchos clientes y perjudica con uno solo, por la espera de hasta 2 ms.

**Cola llena (backpressure).** Con cola de 4 y sin batching, 200 solicitudes simultáneas dieron 5 respuestas `200` y 195 `503`.

![Cola llena](imagenes/11-cola-llena.png)

**Planificación.** La cola atiende en orden de llegada (FCFS) y puede sufrir efecto convoy. El *dynamic batching* ejecuta un lote completo. El *continuous batching* agrega y retira secuencias en cada paso, parecido a Round Robin.

## 5. Versionado, canary y rollback

Cada versión vive en `models/digits/<versión>/` y los clientes usan siempre el nombre `digits`. Se carga la nueva, se le envía 10 % del tráfico, se vigila y se sube o se revierte.

![Versiones](imagenes/09-versiones.png)

- Canary 90/10 sobre 100 solicitudes: 87 fueron a v1 y 13 a v2.
- Rollback: se volvió a 100 % en v1 sin cambiar los clientes.
- Memoria: el proceso pasó de unos 121 MB a 141 MB de RSS con v2.
- Al descargar v2 el RSS no bajó, porque el proceso puede retener la memoria.

![Repositorio y configuración](imagenes/16-repositorio-config.png)

`config.pbtxt` es la configuración para Triton; el prototipo no la usa.

## 6. Disponibilidad, escalabilidad y despliegue

![docker ps](imagenes/12-docker-ps.png)

Las capturas muestran también contenedores de otros proyectos; los de este caso son los `caso2-*`.

![docker stats](imagenes/13-docker-stats.png)
![Logs](imagenes/14-docker-logs.png)

En reposo, cada réplica usó unos 56 a 64 MiB (límite de 512 MiB). Dentro del contenedor el servidor es el PID 1, por el aislamiento con namespaces.

![Balanceo y parada de réplica](imagenes/15-nginx-balanceo.png)

Nginx respondió `200` a las 100 solicitudes con dos réplicas. Luego se detuvo `srv2`, pero no se repitieron las solicitudes. En una prueba de referencia en otra máquina (sin Docker), con una réplica caída las 100 solicitudes siguieron respondiendo `200`.

| Aspecto | Standalone | Containerizado | Orquestado |
|---|---|---|---|
| Administración | Proceso o `systemd` | Docker Compose | Kubernetes + KServe |
| Aislamiento | Usuarios y permisos | Namespaces y cgroups | Pods, cuotas, políticas de red |
| Balanceo | No hay | Nginx | Services e ingress |
| Escalado | Vertical | Réplicas manuales | Automático, scale to zero |
| Actualización | Manual | Réplica por réplica | Canary y rollback integrados |

Kubernetes mantiene servicios permanentes; Slurm encola trabajos y reserva CPU y GPU en entornos HPC.

## 7. Seguridad y observabilidad

- **Implementado:** API key, validación de entrada, cola acotada, puertos en la interfaz local y contenedor sin root.
- **Pendiente para producción:** TLS, identidad y roles, gestor de secretos, segmentación de red, cuotas, permisos de GPU y política sobre datos de entrada.

![Métricas](imagenes/10-metricas.png)

Se atendieron 19 357 solicitudes sin errores ni rechazos al momento de la captura. La latencia media en el servidor fue 4.7 ms y el batch medio 1.6. En producción se agregarían p95/p99, CPU, VRAM, uso de GPU, Prometheus y Grafana.

## 8. Preguntas de análisis

1. **Modelo, motor y servidor:** el modelo son los pesos; el motor los ejecuta; el servidor los expone por red y administra solicitudes.
2. **Funciones del SO al cargar:** llamadas al sistema, lectura de archivos, caché de páginas, memoria virtual, hilos y, con GPU, el driver y la copia a VRAM.
3. **RAM y VRAM con varias versiones:** el consumo se acumula. Aquí pasó de unos 121 a 141 MB de RAM. Si no cabe en VRAM, la carga falla.
4. **Similitud con un servidor web:** puertos, concurrencia, colas, balanceo, health checks y logs.
5. **Utilidad de gRPC:** contrato tipado, mensajes compactos, multiplexación HTTP/2 y streaming. No siempre reduce la latencia, como se vio.
6. **Qué resuelve el batching:** aprovecha el paralelismo y reparte costos fijos entre varias solicitudes.
7. **Dynamic vs. continuous:** el primero ejecuta lotes completos; el segundo cambia las secuencias del lote en cada paso.
8. **Batching y planificación:** ambos deciden quién usa el procesador y cuándo, equilibrando throughput, respuesta y equidad.
9. **Por qué no siempre Kubernetes:** para pocos modelos y usuarios, Compose basta y cuesta menos operar.
10. **Cuándo KServe:** con varios modelos o nodos, demanda variable, canary y autoscaling frecuentes.
11. **Ventajas de Slurm:** colas con prioridades, reparto justo, reserva de GPU y trabajos en varios nodos.
12. **Riesgos de compartir GPU:** falta de memoria, contención, fallos compartidos y exposición de datos. MIG ayuda a aislar.
13. **Métricas de saturación:** cola creciente, p95/p99, throughput estancado, rechazos `503` y memoria o GPU al límite.
14. **Actualizar sin interrumpir:** cargar junto a la anterior, canary, subir por porcentajes y conservar rollback.
15. **De prototipo a servicio:** TLS, autenticación, registro de modelos, monitoreo, respaldos, redundancia, CI/CD y políticas de uso.
