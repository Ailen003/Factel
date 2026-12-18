# Prueba local de AMI

Este listener mantiene una conexión persistente con Asterisk, hace login,
solicita los canales activos y muestra eventos AMI de llamadas. No guarda datos
en una base ni implementa tarifas.

## Configuración local

Crea o completa `.env` en la raíz del proyecto. Ese archivo está ignorado por Git.

```dotenv
AMI_HOST=192.168.2.194
AMI_PORT=5038
AMI_USERNAME=admin
AMI_SECRET=pon-el-secreto-solo-aqui

# Opcionales
AMI_CONNECT_TIMEOUT_MS=10000
AMI_RECONNECT_MAX_MS=30000
# 0 = listar canales una vez después del login
AMI_LIST_INTERVAL_MS=0

# CDR: ruta visible desde el equipo/contenedor que ejecuta el programa
# Usa CDR_CSV_PATTERN si Asterisk rota por mes, por ejemplo Master.csv-202607
CDR_CSV_PATTERN=/var/log/asterisk/cdr-custom/Master.csv-*
CDR_COLUMNS=accountcode,src,dst,dcontext,clid,channel,dstchannel,lastapp,lastdata,start,answer,end,duration,billsec,disposition,amaflags,uniqueid,userfield
CDR_HAS_HEADER=false
CDR_SEPARATOR=,
CDR_QUOTE="
CDR_POLL_INTERVAL_MS=1000
CDR_STATE_FILE=.asterisk/cdr-cursor.json
REDIS_URL=redis://:secreto@localhost:6379/0
```

Ejecuta:

```bash
pnpm asterisk:ami
```

Déjalo ejecutándose y realiza una llamada. Deberías ver el login, la acción
`CoreShowChannels` y eventos como `Newchannel`, `DialBegin`, `BridgeEnter`,
`DialEnd` y `Hangup`. Finaliza con `Ctrl+C`.

## Ejecutar AMI y CDR juntos

```bash
pnpm asterisk:monitor
```

También puedes ejecutar cada parte por separado:

```bash
pnpm asterisk:ami
pnpm asterisk:cdr
```

El lector CDR solo procesa registros terminados en salto de línea. Si Asterisk
está escribiendo una llamada, conserva la parte incompleta y la procesa en la
siguiente lectura. Guarda el offset en `CDR_STATE_FILE`, por lo que no vuelve a
leer todo el archivo después de reiniciar. Si detecta rotación o truncamiento,
reinicia el cursor de forma segura.

La salida llama `billsec_asterisk` al valor original de Asterisk. No lo llama
"facturable" todavía: una llamada con `NO ANSWER` puede conservar un `billsec`
distinto de cero cuando el canal de origen ya fue contestado, aunque el canal
de destino no haya contestado.

`CDR_CSV_PATH` sirve para un archivo fijo. `CDR_CSV_PATTERN` sirve para
archivos rotados por mes como `Master.csv-202607`; el lector selecciona el
nombre más reciente y cambia automáticamente cuando aparece el siguiente.
La ruta debe ser accesible desde donde corre el proceso. Una ruta del servidor
Asterisk no es automáticamente visible desde tu PC local: para Docker Swarm
habrá que montar el directorio, compartirlo o copiar los CDR a un volumen
accesible.

## Configuración AMI en Asterisk

El usuario necesita recibir eventos de llamadas y ejecutar únicamente la acción
de consulta de canales:

```ini
[factel_reader]
secret = usa-un-secreto-nuevo
read = call
write = call
permit = IP_DEL_EQUIPO_QUE_EJECUTA_FACTEL/255.255.255.255
```

Después de modificar `manager.conf`, recarga AMI:

```bash
asterisk -rx "manager reload"
asterisk -rx "manager show user factel_reader"
```

No expongas el puerto 5038 a Internet. Usa una red privada, VPN, túnel SSH o
una regla de firewall limitada al equipo que ejecuta el listener.

## Docker Swarm más adelante

El proceso debe ejecutarse como un servicio de larga duración con las mismas
variables de entorno como secretos de Docker/Swarm. La imagen necesita salida
TCP hacia `192.168.2.194:5038` y acceso de lectura al CSV si ese archivo se
monta en el contenedor. El primer paso local no necesita Docker.
