---
name: shalom
description: Gestiona envíos de Shalom (courier de Perú) desde la terminal. Rastrea paquetes, busca agencias, cotiza tarifas, registra y elimina envíos en Shalom Pro, y descarga tickets, rótulos y comprobantes. Úsala cuando el usuario mencione Shalom, un número de orden con código de 4 caracteres, enviar o recoger un paquete en una agencia Shalom, o pregunte dónde está su envío.
compatibility: Requiere Chrome o Edge, acceso a internet y un agente que pueda ejecutar comandos en la computadora del usuario.
---

# Shalom

Donde aquí o en los mensajes del CLI diga `shalom`, ejecuta `~/.shalom-cli/bin/shalom` (en Windows, `~/.shalom-cli/bin/shalom.exe`).

Empieza por `shalom --help`: lista todos los comandos, opciones y valores válidos.

Si ese archivo no existe, pide permiso al usuario y ejecuta el instalador:

- Windows (PowerShell): `irm https://raw.githubusercontent.com/srsergi0/shalom-skill/main/install.ps1 | iex`
- Mac o Linux: `curl -fsSL https://raw.githubusercontent.com/srsergi0/shalom-skill/main/install.sh | sh`

## Salida

Siempre un JSON en stdout: `{"ok":true,"data":...}` o `{"ok":false,"error":{"codigo","mensaje","sugerencia"}}`. Ante un error, sigue `sugerencia`.

## Qué usar

| El usuario quiere | Comando |
|---|---|
| Saber dónde está un paquete | `shalom rastrear <orden> <codigo>` (sin sesión) |
| Precio de un envío | `shalom agencias <texto>` para los id, luego `shalom tarifa <origen> <destino>` |
| Enviar un paquete | `shalom registrar`, ver abajo |
| Ver lo registrado sin entregar | `shalom pendientes` |
| Ver envíos en curso o entregados | `shalom envios`, `shalom envios --entregados` |
| Etiqueta o ticket | `shalom rotulo <ose_id>`, `shalom ticket <ose_id>` |
| Boleta o factura | `shalom comprobantes`, luego `shalom comprobante <numero>` |
| Cambiar la clave de recojo | `shalom clave <orden>` |
| Poner su logo en los rótulos | `shalom logo <imagen> --rubro <texto>` |

Todo menos `rastrear` necesita sesión. Con `SIN_SESION`: ejecuta `shalom login`, da al usuario los pasos que devuelve y espera a que termine. Luego comprueba con `shalom sesion`. En un servidor sin pantalla los pasos son por SSH.

## Registrar un envío

1. Pregunta lo que falte: origen, destino, producto, documento del destinatario, clave de 4 dígitos y qué declara enviar.
2. Busca los id con `shalom agencias`. Si hay varias agencias posibles, que elija el usuario.
3. Ejecuta `shalom registrar ...` **sin** `--confirmar`. No crea nada.
4. Muestra la vista previa completa, incluido el teléfono si el destinatario es nuevo, y espera un sí explícito.
5. Repite el mismo comando con `--confirmar <precio>`.
6. Entrega orden, código y rótulo. Avisa que caduca si no se lleva a la agencia en 24 horas.

## Reglas

- `registrar --confirmar` crea una orden real y `eliminar --confirmar` es irreversible. Nunca los ejecutes sin un sí del usuario para ese envío concreto.
- La declaración jurada tiene efecto legal y la clave permite recoger el paquete: las decide el usuario, no tú.
- Con `REGISTRO_SIN_CONFIRMAR` no reintentes: puede duplicar el envío. Revisa `shalom pendientes`.
- Nunca pidas ni escribas la contraseña de Shalom ni el código de verificación. El usuario los pone en la ventana.
- Ejecuta de uno en uno los comandos con sesión.
- No inventes documentos, teléfonos ni nombres: pueden ser de personas reales y Shalom los guarda.
