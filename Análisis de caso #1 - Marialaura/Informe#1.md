# Análisis de caso 1: Plataforma web institucional escalable con contenedores

* **Autora:** Marialaura Calderón Herrera
* **Institución:** Universidad Latina de Costa Rica
* **Curso:** Sistemas Operativos II
* **Docente:** Carlos Andrés Méndez Rodríguez
* **Ubicación:** San Pedro, San José
* **Fecha:** Noviembre de 2026

---

## Introducción

El objetivo de este caso fue implementar una plataforma web sencilla que simulara algunos aspectos de un sitio institucional: atender varias visitas, continuar funcionando si uno de sus servidores falla y proteger la comunicación.

Para esto se utilizaron tres herramientas principales:
* **Docker:** para ejecutar la aplicación en contenedores.
* **HAProxy:** para distribuir las solicitudes entre varias instancias.
* **HTTPS:** para cifrar la comunicación.

La arquitectura implementada sigue este flujo:

```text
Cliente ──▶ HAProxy (80/443) ──▶ web1 / web2 ──▶ volúmenes
```

La aplicación consiste en una página de prueba desarrollada con Node.js. Esta muestra cuál contenedor atendió la solicitud y cuántas visitas ha recibido.

---

## Contenedorización

Un contenedor permite ejecutar una aplicación junto con los elementos que necesita, manteniéndola aislada del resto del sistema.

El `Dockerfile` utilizado incluye las siguientes instrucciones:

* `FROM node:20-alpine`: utiliza una imagen ligera que incluye Node.js.
* `WORKDIR /app`: establece la carpeta de trabajo.
* `COPY server.js`: copia el programa al contenedor.
* `RUN mkdir -p /data`: crea la carpeta para almacenar los datos de visitas.
* `USER node`: ejecuta la aplicación con un usuario sin privilegios de administrador.
* `EXPOSE 3000`: documenta el puerto en el que escucha la aplicación.
* `CMD ["node", "server.js"]`: inicia el servidor.

### Aislamiento y recursos

Al ejecutar `ps aux` dentro del contenedor, el servidor aparece con el **PID 1**. Sin embargo, al consultar los procesos desde el host con `docker top`, se observa que tiene otro PID. Esto demuestra que el contenedor mantiene una vista aislada de los procesos.

También se utilizó `docker stats` para observar el consumo de recursos. En la prueba, el contenedor utilizó aproximadamente **8 MiB** de memoria. Además, se creó otro contenedor con un límite de **64 MB** de memoria y una cuarta parte de CPU (`0.25`). La configuración se verificó mediante `docker inspect`.

### Persistencia de datos

Durante la prueba, el contador de visitas aumentó. Después se eliminó el contenedor y se creó uno nuevo, por lo que el contador volvió a iniciar. Esto demuestra que los datos guardados únicamente dentro del contenedor se pierden al eliminarlo.

Para conservarlos se configuraron volúmenes independientes para cada instancia (`data_web1` y `data_web2`). Los volúmenes permanecen fuera del ciclo de vida del contenedor y permiten conservar la información.

---

## Balanceo de carga

Un balanceador de carga distribuye las solicitudes entre varios servidores para evitar que uno reciba todo el trabajo. En este proyecto, HAProxy dirige las visitas hacia `web1` y `web2`.

La configuración de HAProxy contiene tres elementos principales:
* **Frontend:** recibe las solicitudes por los puertos 80 (HTTP) y 443 (HTTPS).
* **Backend:** define los servidores disponibles (`web1` y `web2`).
* **Health checks:** comprueban periódicamente que los servidores respondan correctamente en la ruta `/health`.

Se utilizó el método `roundrobin`, que distribuye las solicitudes por turnos. Al realizar seis peticiones consecutivas con `curl`, las respuestas alternaron entre `web1` y `web2`. El panel de estadísticas de HAProxy también mostró ambos servidores disponibles.

Otros métodos comunes son:
* `leastconn`: dirige las solicitudes al servidor con menos conexiones activas. Puede ser útil cuando las conexiones tienen duraciones diferentes.
* `source`: utiliza la dirección IP del cliente para mantenerlo asociado al mismo servidor.

En este caso se utilizó `roundrobin` porque las dos instancias ejecutan la misma aplicación.

---

## Alta disponibilidad

La alta disponibilidad busca mantener el servicio funcionando cuando uno de sus componentes falla.

Para comprobarla, se detuvo el contenedor `web1` con el comando:

```bash
docker compose stop web1
```

Después se realizaron cuatro solicitudes y todas fueron atendidas por `web2`. La página continuó respondiendo. En el panel de HAProxy, `web1` apareció como `DOWN`, mientras que `web2` permaneció disponible.

HAProxy revisa los servidores cada dos segundos y los marca como caídos después de dos fallos consecutivos. Cuando `web1` vuelve a estar activo, HAProxy lo detecta y puede incorporarlo nuevamente al balanceo.

### Limitación identificada

Aunque existen dos servidores web, HAProxy es una única instancia. Si este componente falla, el sitio deja de estar disponible. Esto se conoce como **punto único de fallo (SPOF)**.

En una implementación real, podría utilizarse una segunda instancia de HAProxy junto con una herramienta como **Keepalived** para compartir una dirección IP virtual y permitir que el segundo balanceador asuma el servicio si el primero falla.

---

## Seguridad

### HTTP y HTTPS
HTTP transmite la información sin cifrar. HTTPS, en cambio, cifra la comunicación para dificultar que terceros puedan leer o modificar los datos transmitidos.

En el proyecto, HAProxy recibe las solicitudes HTTPS por el puerto 443 y redirige el tráfico del puerto 80 hacia HTTPS.

### Certificado digital
Se generó un certificado autofirmado mediante OpenSSL y se realizaron pruebas con `curl -k`. Este tipo de certificado permite cifrar la comunicación, pero los navegadores muestran una advertencia porque no está firmado por una entidad certificadora reconocida.

Para un sitio público se recomienda utilizar un certificado válido, por ejemplo, uno emitido por **Let's Encrypt**.

### Firewall y otras medidas
Se definieron reglas de UFW para:
* Bloquear las conexiones entrantes por defecto.
* Permitir los puertos `80` y `443`.
* Bloquear el puerto `8404`, utilizado por el panel de estadísticas de HAProxy.

> **Importante:** Durante la comprobación, `sudo ufw status` mostró el estado `inactive`. Por lo tanto, las reglas estaban configuradas, pero el firewall todavía no se encontraba activo.

También se aplicaron otras medidas: la aplicación se ejecuta con el usuario `node`, sin privilegios de administrador, y se establecieron límites de memoria y CPU para los contenedores.

---

## Rendimiento y escalabilidad

Al utilizar dos instancias de la aplicación, las solicitudes pueden distribuirse entre ambas. Esto permite atender varias visitas sin depender de un único contenedor. En este caso no se incluyeron mediciones comparativas de rendimiento con herramientas como JMeter, por lo que no se presentan tiempos promedio ni porcentajes de error.

### Escalabilidad horizontal
La escalabilidad horizontal consiste en agregar más instancias de una aplicación en lugar de aumentar los recursos de una sola máquina. En este proyecto se podría agregar un tercer contenedor, `web3`, y registrarlo en la configuración de HAProxy.

**Docker Swarm** permite administrar servicios distribuidos en varias máquinas y definir la cantidad de réplicas que deben ejecutarse. También puede ayudar a mantener la cantidad deseada de instancias cuando alguna falla.

### Aplicaciones más completas
Una plataforma desarrollada con herramientas como Drupal o WordPress necesita más componentes que la página de prueba utilizada en este caso. Por ejemplo, puede requerir una base de datos, sesiones de usuario y almacenamiento de archivos.

Cuando existen varias réplicas, estos datos deben mantenerse en servicios compartidos. De lo contrario, cada contenedor podría manejar información diferente y el usuario podría recibir resultados distintos según el servidor que atienda su solicitud.

Para el mantenimiento de una plataforma de este tipo también serían útiles:
* **CI/CD:** automatizar la construcción y publicación de nuevas versiones, por ejemplo, mediante GitHub Actions.
* **Respaldos:** crear copias de seguridad de los volúmenes y de la información importante.
* **Monitoreo:** observar el estado de los servicios y detectar fallos.

---

## Conclusiones

Este caso permitió aplicar conceptos de sistemas operativos mediante una plataforma web ejecutada con contenedores. Se comprobó el aislamiento de procesos, el control de recursos, el uso de puertos y la persistencia mediante volúmenes.

También se observó cómo HAProxy distribuye las solicitudes entre dos instancias y cómo el servicio puede continuar funcionando cuando una de ellas deja de estar disponible. La prueba de detener `web1` mostró que `web2` podía atender las solicitudes por sí solo.

Finalmente, se identificaron algunas limitaciones de la implementación. HAProxy representa un punto único de fallo y el firewall quedó configurado, pero inactivo. Para un entorno real sería necesario fortalecer la disponibilidad y completar las medidas de seguridad, incluyendo el uso de certificados válidos.

---

## Anexos (Evidencias de pruebas)

A continuación se documentan las evidencias de las pruebas realizadas durante el laboratorio *(Nota: Puedes enlazar tus imágenes subiéndolas a una carpeta `/img` o `/assets` en este repositorio)*:

1. **Captura 1:** Aislamiento de procesos (`ps aux` y `docker top`), consumo de recursos (`docker stats`) y contenedor con límites de memoria y CPU (`docker inspect`).
   ```bash
   docker exec solo ps aux
   docker top solo
   docker stats --no-stream solo
   docker run -d --name limitado -m 64m --cpus 0.25 -p 8081:3000 holamundo
   docker inspect limitado --format '{{.HostConfig.Memory}}'
   ```
2. **Captura 2:** Prueba de persistencia: el contador de visitas vuelve a 1 al recrear el contenedor sin volumen.
3. **Captura 3:** Generación del certificado autofirmado con OpenSSL (`openssl req -x509 -newkey rsa:2048...`).
4. **Captura 4:** Despliegue con Docker Compose: imágenes, red y contenedores de `web1`, `web2` y `HAProxy` (`docker compose ps`).
5. **Captura 5:** Panel de estadísticas de HAProxy con `web1` y `web2` disponibles.
6. **Captura 6:** Balanceo de carga: seis peticiones con `curl` que alternan entre `web1` y `web2`.
7. **Captura 7:** Detención de `web1` (`docker compose stop web1`): las cuatro peticiones siguientes son atendidas por `web2`.
8. **Captura 8:** Panel de HAProxy con `web1` en estado `DOWN` y `web2` disponible.
9. **Captura 9:** Reglas de UFW definidas (`deny incoming`, `allow 443/tcp`, `deny 8404/tcp`) y estado del firewall (`inactive`).

---

## Repositorio

El código y los archivos de configuración del proyecto se encuentran disponibles en:
* [Repositorio de GitHub - S.Operativos2](#) *(Reemplaza `#` con el enlace directo a tu repositorio)*