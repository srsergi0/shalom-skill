# shalom-skill: Shalom para agentes de IA

Pídele a tu agente de IA que rastree, cotice y registre tus envíos de [Shalom](https://shalom.com.pe) (Perú).

> "¿Dónde está mi paquete 12345678, código AB1C?"
> "¿Cuánto cuesta enviar un sobre de Huancayo a Magdalena?"
> "Registra un envío para el DNI 12345678 y dame el rótulo"

## Instalar

Copia una línea en tu terminal. No necesitas instalar nada más, solo tener Chrome o Edge.

**Windows** (PowerShell):

```powershell
irm https://raw.githubusercontent.com/srsergi0/shalom-skill/main/install.ps1 | iex
```

**Mac o Linux:**

```bash
curl -fsSL https://raw.githubusercontent.com/srsergi0/shalom-skill/main/install.sh | sh
```

Reinicia tu agente y dile: **"Inicia sesión en Shalom"**. Se abre una ventana: entra con tu cuenta de Shalom Pro y ciérrala. En Claude Code también puedes escribir `/shalom` y tu pedido. Para rastrear no hace falta cuenta.

Para actualizar, ejecuta la misma línea otra vez.

### En un servidor sin pantalla (Linux)

Instala Chrome y usa un usuario normal, no `root`. Todo funciona igual, salvo que `login` y `clave` no pueden abrir una ventana. Tu agente te dará un comando `ssh`: con él ves la página del servidor en el Chrome de tu computadora (`chrome://inspect`) y escribes ahí tu contraseña.

Usa un servidor solo tuyo: quien entre con tu usuario o como administrador puede usar tu sesión de Shalom. Mientras la página de login está abierta (máximo 15 minutos), también puede hacerlo cualquier otro usuario de ese servidor.

## ¿Con qué agentes funciona?

Con los que admiten [Agent Skills](https://agentskills.io) y pueden ejecutar comandos en tu computadora, como Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot u OpenCode.

**¿Tu agente no admite skills?** Si puede ejecutar comandos, dile:

> Lee `~/.agents/skills/shalom/SKILL.md` y úsalo para mis envíos de Shalom.

No funciona en chats web o de celular que no pueden ejecutar programas en tu computadora.

## Qué puede hacer

| Comando | Para qué |
|---|---|
| `rastrear` | Ver dónde está un envío |
| `agencias`, `tarifa` | Buscar agencias y precios |
| `registrar` | Crear un envío (sobre o cajas XXS a L) |
| `pendientes`, `eliminar` | Ver y borrar envíos aún no entregados en agencia |
| `envios` | Ver envíos en curso y entregados |
| `ticket`, `rotulo`, `comprobantes`, `comprobante` | Listar comprobantes y descargar los PDF |
| `clave` | Cambiar la clave de recojo |
| `logo` | Poner tu logo en los rótulos |
| `login`, `sesion` | Entrar a Shalom Pro y comprobar la sesión |

Aún no admite otras medidas, varios bultos, envío aéreo, garantía ni cobro contra entrega.

## Seguridad

- **Tu contraseña la escribes solo en la página de Shalom.** Ni el agente ni el CLI la piden.
- **Primero te muestra, después actúa.** Crear o borrar un envío exige una vista previa y una confirmación aparte.
- **Tu sesión queda en tu computadora**, en `~/.shalom-cli/perfil`. No compartas esa carpeta. Para cerrar la sesión, bórrala.
- **Los PDF contienen datos personales.** Bórralos cuando no los necesites.

## Problemas frecuentes

| Mensaje | Solución |
|---|---|
| `SIN_SESION` | Pide a tu agente que inicie sesión en Shalom |
| `PERFIL_EN_USO` | Cierra la ventana de Shalom que se abrió |
| `SIN_NAVEGADOR` | Instala Chrome o Edge |
| `USUARIO_ROOT` | En Linux, ejecuta tu agente con un usuario normal |
| `FORMULARIO_CAMBIO` | Shalom cambió su web; vuelve a ejecutar el instalador para actualizar |

## Desinstalar

Borra estas carpetas de tu usuario: `.shalom-cli`, `.agents/skills/shalom` y `.claude/skills/shalom`.

## Desarrollo

Requiere [Bun](https://bun.com) 1.5 o superior.

```bash
bun test
bun shalom.ts --help
bun run build --outfile dist/shalom   # compila para tu sistema
```

---

Proyecto no oficial, sin relación con Shalom Empresarial S.A.C. Usa su página web, así que puede dejar de funcionar si la cambian.
