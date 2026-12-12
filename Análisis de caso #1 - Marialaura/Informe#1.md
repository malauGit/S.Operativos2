# Análisis de Caso 1: Plataforma web institucional escalable con contenedores

**Autora:** Marialaura Calderón Herrera  
**Institución:** Universidad Latina de Costa Rica — Sede San Pedro, San José  
**Curso:** Sistemas Operativos II  
**Docente:** Carlos Andrés Méndez Rodríguez  
**Fecha:** Noviembre de 2026  
**Repositorio:** [malauGit/S.Operativos2](https://github.com/malauGit/S.Operativos2/tree/main)

---

## 1. Introducción

El objetivo de este caso fue implementar una plataforma web sencilla que simulara aspectos clave de un sitio institucional: atender múltiples visitas concurrentes, continuar operando ante la caída de uno de sus servidores y proteger la comunicación mediante cifrado.

Para ello se utilizaron tres tecnologías principales:
* **Docker:** ejecución de la aplicación en contenedores aislados.
* **HAProxy:** balanceo y distribución de solicitudes entre instancias.
* **HTTPS:** cifrado del tráfico entre cliente y servidor.

### Arquitectura implementada

```text
Cliente ──▶ HAProxy (Puertos 80 / 443) ──┬──▶ web1 (Puerto 3000) ──▶ Volumen: data_web1
                                         └──▶ web2 (Puerto 3000) ──▶ Volumen: data_web2
```

La aplicación consiste en una página de prueba desarrollada en **Node.js** que identifica qué contenedor atendió la solicitud y lleva el conteo de visitas registradas.

---

## 2. Contenedorización

Un contenedor empaqueta la aplicación junto con todas sus dependencias, manteniéndola aislada del sistema anfitrión.

### Estructura del `Dockerfile`

```dockerfile
FROM node:20-alpine       # Imagen ligera con Node.js
WORKDIR /app              # Carpeta de trabajo dentro del contenedor
COPY server.js .          # Copia el código fuente al contenedor
RUN mkdir -p /data        # Crea el directorio para almacenar el conteo de visitas
USER node                 # Ejecuta el proceso sin privilegios de administrador
EXPOSE 3000               # Documenta el puerto de escucha de la aplicación
CMD ["node", "server.js"] # Comando de inicio del servidor
```

### Aislamiento y control de recursos

Al ejecutar `ps aux` dentro del contenedor, el servidor Node.js aparece con **PID 1**. Sin embargo, al consultar los procesos desde el sistema anfitrión mediante `docker top`, se observa su identificador de proceso real en el host (`18689`), demostrando el aislamiento de espacios de nombres (*namespaces*) de procesos.

Mediante `docker stats` se verificó un consumo base aproximado de **8 MiB** de memoria RAM. Posteriormente, se desplegó una instancia con restricciones explícitas (`-m 64m --cpus 0.25`) y se validó la asignación de 64 MB (`67108864` bytes) con `docker inspect`:

![Aislamiento de procesos y control de recursos en Docker](img/aislamiento_recursos.png)

### Persistencia de datos

Durante las pruebas iniciales sin volúmenes, el contador de visitas incrementaba con cada petición; no obstante, al eliminar y recrear el contenedor, el contador regresaba a `1`. Esto evidencia que el almacenamiento interno del contenedor es efímero:

![Prueba de persistencia sin volumen](img/persistencia_datos.png)

Para garantizar la persistencia, se configuraron volúmenes independientes (`data_web1` y `data_web2`) mediante Docker Compose, desacoplando el ciclo de vida de los datos del de los contenedores.

---

## 3. Despliegue y Balanceo de Carga

El entorno completo (`haproxy`, `web1` y `web2`) se orquestó utilizando **Docker Compose**, construyendo las imágenes y creando la red interna correspondiente:

![Despliegue de contenedores con Docker Compose](img/despliegue_docker_compose.png)

HAProxy distribuye las peticiones entrantes entre `web1` y `web2` mediante tres componentes principales:
* **Frontend:** escucha en los puertos `80` (HTTP) y `443` (HTTPS).
* **Backend:** agrupa las instancias disponibles (`web1` y `web2`).
* **Health checks:** verifican periódicamente la disponibilidad de cada servidor en la ruta `/health`.

### Algoritmos de balanceo

* **`roundrobin` (utilizado):** asigna las solicitudes por turnos de forma equitativa entre instancias homogéneas.
* **`leastconn`:** enruta hacia el servidor con menor cantidad de conexiones activas (útil para sesiones de duración variable).
* **`source`:** asocia la IP del cliente a un servidor específico para mantener persistencia de sesión.

En el panel de estadísticas de HAProxy se verificó que ambos servidores estuvieran activos (`UP`):

![Panel de estadísticas de HAProxy con web1 y web2 activos](img/haproxy_stats_activo.png)

Al ejecutar seis peticiones consecutivas con `curl`, las respuestas alternaron de manera uniforme entre `web1` y `web2`:

![Distribución equitativa de peticiones entre web1 y web2](img/balanceo_carga_curl.png)

---

## 4. Alta Disponibilidad

La alta disponibilidad garantiza la continuidad operativa del servicio cuando ocurre una falla en alguno de los nodos de aplicación.

Para validar este comportamiento, se detuvo intencionalmente el contenedor `web1` (`docker compose stop web1`) y se enviaron cuatro solicitudes seguidas. El servicio respondió sin interrupciones y todas las peticiones fueron atendidas por `web2`:

![Respuesta continua del servicio a través de web2 tras detener web1](img/alta_disponibilidad_curl.png)

HAProxy realiza verificaciones cada **2 segundos** y marca un nodo como no disponible tras **2 fallos consecutivos**. En el panel de administración se reflejó `web1` en estado `DOWN` mientras `web2` permaneció `UP`:

![Panel de HAProxy reflejando web1 en estado DOWN y web2 activo](img/haproxy_stats_caida.png)

### Limitación identificada (Punto único de fallo)

Aunque existen dos servidores web, **HAProxy opera como una única instancia**. Si el balanceador falla, toda la plataforma queda inaccesible (*Single Point of Failure*). En un entorno de producción se recomienda desplegar una segunda instancia de HAProxy junto con **Keepalived** para gestionar una IP virtual compartida (VIP) y conmutación automática por error (*failover*).

---

## 5. Seguridad

### Cifrado HTTPS y Certificado Digital

Todo el tráfico recibido en el puerto `80` (HTTP) es redirigido automáticamente hacia el puerto `443` (HTTPS). Para habilitar el cifrado TLS se generó un certificado autofirmado con **OpenSSL** (`server.pem`):

![Generación del certificado digital autofirmado con OpenSSL](img/certificado_ssl.png)

> **Nota:** Para pruebas locales se utilizó `curl -k` debido a que el certificado es autofirmado. En un entorno público se debe emplear un certificado emitido por una autoridad certificadora reconocida (como **Let's Encrypt**).

### Firewall (UFW) y endurecimiento (*Hardening*)

Se definieron reglas en **UFW** para restringir el acceso por defecto, habilitar únicamente los puertos `80` y `443`, y bloquear el acceso externo al panel de estadísticas en el puerto `8404`:

![Configuración de reglas UFW y verificación de estado](img/firewall_ufw.png)

> **Observación importante:** Como se aprecia en la salida de `sudo ufw status`, las reglas quedaron definidas pero el servicio permaneció en estado `inactive` durante la prueba, por lo que su activación (`sudo ufw enable`) es un paso pendiente indispensable para producción.

Adicionalmente, se aplicaron buenas prácticas de seguridad a nivel de contenedor:
* Ejecución del proceso Node.js con el usuario sin privilegios `node`.
* Establecimiento de cuotas estrictas de CPU y memoria RAM.

---

## 6. Rendimiento, Escalabilidad y Producción

### Escalabilidad Horizontal

El diseño permite escalar horizontalmente añadiendo nuevas réplicas (por ejemplo, `web3`) y registrándolas en el bloque `backend` de HAProxy sin modificar el código de la aplicación. Para orquestación en múltiples nodos físicos o virtuales, herramientas como **Docker Swarm** permiten gestionar el estado deseado de réplicas y su recuperación automática.

*(Nota: En esta práctica no se realizaron pruebas de carga con herramientas como Apache JMeter, por lo que no se incluyen métricas de latencia promedio ni porcentajes de error bajo estrés).*

### Consideraciones para aplicaciones complejas (CMS)

En plataformas como **WordPress** o **Drupal**, escalar múltiples contenedores requiere externalizar el estado hacia servicios compartidos (bases de datos centralizadas, almacenamiento de objetos/archivos y gestión distribuida de sesiones) para evitar inconsistencias entre réplicas. Asimismo, un entorno productivo debe incorporar:
* **CI/CD:** automatización de pruebas y despliegues (ej. GitHub Actions).
* **Respaldos:** copias de seguridad periódicas de volúmenes y bases de datos.
* **Monitoreo:** observabilidad continua de métricas y alertas ante caídas.

---

## 7. Conclusiones

La implementación permitió validar en la práctica conceptos fundamentales de sistemas operativos aplicados a contenedores: aislamiento de procesos, limitación de recursos, gestión de redes/puertos y persistencia mediante volúmenes. Se comprobó que HAProxy equilibra la carga eficazmente bajo `roundrobin` y mantiene la disponibilidad del servicio cuando una de las réplicas falla. No obstante, para llevar esta arquitectura a producción es indispensable eliminar el punto único de fallo en el balanceador, activar las reglas del firewall UFW y sustituir el certificado autofirmado por uno emitido por una entidad certificadora válida.
