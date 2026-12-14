# WD My Cloud

Supervise un NAS Western Digital **My Cloud** (My Cloud OS 5: EX2 Ultra, PR2100,
PR4100, EX4100, DL2100, DL4100, Mirror Gen 2…) en Gladys: espacio usado, discos
y su temperatura, volúmenes y alertas del NAS. Todo se queda en su red local: la
integración habla con la interfaz web del NAS, la nube mycloud.com no es
necesaria ni se contacta. Solo lectura: nunca se modifica nada en el NAS.

> **Desarrollada sin el hardware: se agradecen los comentarios.** La integración
> sigue lo que el proyecto libre wdnas_client lee en un My Cloud EX2 Ultra;
> cuéntenos cómo funciona con el suyo en
> [GitHub](https://github.com/guim31/gladys-wd-mycloud/issues).

No afiliada a Western Digital. My Cloud es una marca de Western Digital.

## Lo que obtiene

Un dispositivo, el NAS, propuesto en la pestaña **Descubrir** de la integración.

### El NAS

- **En línea**: 1 mientras el NAS responde.
- **Espacio usado** y **Espacio libre**, en % del conjunto de volúmenes.
- **Procesador** y **Memoria**: carga, en %.
- **Firmware**: la versión de My Cloud OS.

### Volúmenes

Para cada volumen (aquí `Volume_1`): **Estado Volume_1** (Montado, Bloqueado, No
montado) y **Alerta Volume_1** (1 cuando está bloqueado o no montado).

### Discos

Para cada bahía: **Temperatura disco 1**, **Estado disco 1** y
**Alerta disco 1**. Los estados son Correcto, En reposo, Demasiado caliente, No detectado,
Defectuoso y Averiado; la alerta vale 1 para los cuatro últimos. Un disco en
reposo no envía temperatura: se mantiene la última. Las funciones siguen la
bahía, no el disco: un disco sustituido conserva el historial.

## Antes de empezar

### La cuenta de administrador

La API local de My Cloud OS exige una cuenta de **administrador**: la de la
interfaz web (a menudo `admin`), con su contraseña local (no la de mycloud.com).

### Una sesión a la vez

My Cloud OS mantiene una sola sesión web para la cuenta de administrador.
Gladys conserva su sesión entre lecturas y por eso inicia sesión pocas veces;
pero mientras usted trabaja en la interfaz web, cada lado puede cerrar la sesión
del otro. Cuando la sesión de Gladys vuelve a cerrarse poco después de iniciarla,
Gladys deja de iniciar sesión durante 15 minutos para que usted trabaje con
calma. Un intervalo más largo también ayuda.

## Configuración

1. **Dirección del NAS**: la dirección que escribe en el navegador,
   `192.168.1.50` o el nombre del NAS. Si el NAS solo acepta HTTPS, escriba
   `https://192.168.1.50` (se acepta su certificado autofirmado).
2. **Usuario administrador** y **Contraseña**.
3. **Intervalo de actualización**: cada 1, 2 (por defecto), 5 o 10 minutos.
4. **Idioma de los nombres y estados**: el idioma de los nombres de las
   funciones, de los estados y de las variables de escena (Gladys no lo
   transmite a la integración). Los nombres se fijan al añadir el dispositivo.

Abra después la pestaña **Descubrir** y añada el NAS. Un disco o un volumen
añadido más tarde aparece allí como una actualización del dispositivo.

## Escenas

Cuatro disparadores, emitidos por la integración tanto si el NAS está añadido a
Gladys como si no:

- **Problema de disco**: un disco pasa a Demasiado caliente, No detectado,
  Defectuoso o Averiado; de nuevo si empeora. Filtro: la **Bahía**. Variables:
  NAS, Disco, Modelo, Estado, Temperatura (°C).
- **Problema de volumen**: un volumen pasa a Bloqueado o No montado. Variables:
  NAS, Volumen, Estado.
- **Alerta del NAS**: aparece una nueva alerta en las notificaciones de My Cloud
  OS (fallo del ventilador, temperatura, volumen casi lleno, disco,
  firmware…). Filtro: el **Nivel** (Crítica, Advertencia, Información).
  Variables: NAS, Nivel, Mensaje, Detalles, Código de alerta. Las alertas ya
  presentes al iniciar la integración no se anuncian.
- **NAS inaccesible**: el NAS no respondió a dos lecturas seguidas (con unos 20
  segundos de diferencia); una vez, hasta que vuelva a responder.

Ejemplo: «Cuando llegue una **Alerta del NAS** de nivel Crítica, envíeme su
Mensaje».

## Widget del panel

El widget **WD My Cloud** muestra el espacio usado, la carga del procesador y de
la memoria y el disco más caliente, luego los discos y volúmenes, problemas
primero, y el firmware. El botón **Actualizar** lee el NAS al instante. El
ajuste **Ocultar** omite el procesador, la memoria, el disco más caliente, la
lista o el botón.

## Probar la conexión

La acción **Probar la conexión** de la página de la integración lee el NAS al
instante e indica lo que encontró (modelo, firmware, volúmenes, discos), o por
qué falló. También vuelve a probar una contraseña rechazada.

## Límites

- Ni velocidad del ventilador ni temperatura del sistema: la API utilizada no
  las da. Un fallo del ventilador o un sobrecalentamiento llega igualmente como
  **Alerta del NAS**.
- Sin información de «actualización disponible» en OS 5: se muestra la versión
  del firmware, y My Cloud OS anuncia las nuevas versiones con sus alertas.
- El espacio es el total de todos los volúmenes: esta API no da la ocupación de
  cada volumen.
- Los My Cloud Home y los My Cloud de una bahía (OS 3, sin soporte) no son el
  objetivo: se prueba OS 3, sin garantía.
- El nivel de una alerta viene de su código de My Cloud OS (0xxx crítica, 1xxx
  advertencia, 2xxx información) cuando el NAS no lo nombra.

## Solución de problemas

- **no responde**: compruebe la dirección en un navegador de la misma red, y que
  el NAS esté encendido.
- **nombre de usuario o contraseña rechazados**: use la cuenta de administrador
  y su contraseña local, y guarde la configuración. Gladys no vuelve a probar
  sola una contraseña rechazada, para no bloquear la cuenta.
- **el NAS solo acepta HTTPS**: escriba `https://` delante de la dirección.
- **sesión de administrador en uso en la interfaz web**: tiene una sesión
  abierta en la interfaz web; Gladys vuelve a intentarlo 15 minutos después, o
  al instante con **Probar la conexión**.
- Registros detallados: configure `LOG_LEVEL=debug` en la integración.

## Comentarios

Desarrollada sin el hardware, según la API que documenta
[J-shw/wdnas_client](https://github.com/J-shw/wdnas_client) (MIT). Preguntas,
respuestas de su NAS (anonimizadas) y modelos que funcionan:
[issues de GitHub](https://github.com/guim31/gladys-wd-mycloud/issues).
