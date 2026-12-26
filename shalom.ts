#!/usr/bin/env bun
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, readlink, rm, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const PRO = "https://pro.shalom.pe";
const PROFILE = join(homedir(), ".shalom-cli", "perfil"); // holds the Shalom Pro session: treat as a secret

const STEPS = ["registrado", "origen", "transito", "destino", "reparto", "entregado"] as const;
// index = position in the site's product carousel
const PRODUCTS = {
  sobre: { index: 0, title: "Sobre", tariff: "sobre" },
  xxs: { index: 1, title: "Caja Paquete XXS", tariff: "cajapaquetexxs" },
  xs: { index: 2, title: "Caja Paquete XS", tariff: "cajapaquetexs" },
  s: { index: 3, title: "Caja Paquete S", tariff: "cajapaquetes" },
  m: { index: 4, title: "Caja Paquete M", tariff: "cajapaquetem" },
  l: { index: 5, title: "Caja Paquete L", tariff: "cajapaquetel" },
};
const DECLARATIONS = [
  "Documentos (Uso personal)",
  "Ropa (Uso personal)",
  "Electrodomésticos (Uso personal)",
  "Calzado (Uso personal)",
  "Repuestos (Uso personal)",
  "Juguetes (Uso personal)",
  "Cosméticos / Bisutería (Uso personal)",
  "Herramientas / Ferretería (Uso personal)",
  "Artículos en General (Uso personal)",
];
const DOC_TYPES: Record<number, string> = { 8: "DNI", 9: "CE", 11: "RUC" };

const HELP = `shalom - envíos de Shalom (Perú) para agentes LLM

SALIDA: siempre un JSON en stdout. No hay prompts interactivos.
  éxito  {"ok":true,"data":...}                                      exit 0
  error  {"ok":false,"error":{"codigo","mensaje","sugerencia"}}      exit 1

COMANDOS
  rastrear <orden> <codigo>        Estado de un envío. No requiere sesión.
  login                            Abre una ventana para que el USUARIO inicie sesión. Vuelve al instante.
  sesion                           Comprueba si hay sesión en Shalom Pro.
  agencias <texto>                 Busca agencias; devuelve los id que usan tarifa y registrar.
  tarifa <id_origen> <id_destino>  Precio en soles por tipo de paquete.
  registrar <opciones>             Sin --confirmar: vista previa, NO crea nada.
                                   Con --confirmar <precio>: CREA una orden real.
  pendientes                       Envíos registrados sin entregar en agencia. Caducan a las 24 h, pero
                                   siguen en la lista con estado "Eliminado por tiempo": no están activos.
  eliminar <id>                    id de pendientes. Sin --confirmar: vista previa, NO borra nada.
                                   Con --confirmar <orden>: BORRA ese pendiente. Irreversible.
  envios [--entregados]            Envíos en curso de la cuenta Pro; con --entregados, el historial.
                                   Puede omitir envíos (p. ej. hechos en mostrador): usa rastrear para esos.
  comprobantes                     Boletas y facturas de la cuenta.
  comprobante <numero> [archivo.pdf]  Descarga una; numero sale de comprobantes (p. ej. B001-1234567).
  clave <orden>                    Cambia la clave de recojo de un envío de pendientes. Abre una ventana en ese
                                   paso: ahí el USUARIO pide el código de verificación, lo escribe y pone la
                                   clave nueva. Nunca le pidas ese código.
  ticket <ose_id> [archivo.pdf]    Descarga el ticket. Por defecto: ./ticket-<ose_id>.pdf
  rotulo <ose_id> [archivo.pdf]    Descarga la etiqueta para pegar al paquete; pensada para envíos pendientes.
                                   ose_id sale de rastrear, pendientes o registrar. Nunca sobrescribe archivos.
  logo                             Muestra el logo y rubro que salen en los rótulos.
  logo <imagen> --rubro <texto>    Sube un logo PNG o JPG (máx. 2 MB) y su rubro (máx. 30 letras). Es de la CUENTA,
                                   no de un pedido: sale en todos los rótulos y reemplaza al anterior.
                                   Usa formato horizontal (~3:2): el rótulo recorta lo que sobra.

OPCIONES DE registrar
  --origen <id>  --destino <id>    id de agencia
  --producto <p>                   ${Object.keys(PRODUCTS).join(" | ")}
  --documento <n>                  destinatario: DNI (8), CE (9) o RUC (11 dígitos)
  --clave <4 dígitos>              clave de recojo; no repetida (1111) ni consecutiva (1234)
  --declaracion <texto>            declaración jurada; obligatoria si ninguna parte usa RUC. Una de:
${DECLARATIONS.map(d => `                                     "${d}"`).join("\n")}
  --confirmar <precio>             precio exacto devuelto por la vista previa
  Solo si el destinatario no existe en Shalom:
  --nombre  --apellido-paterno  --apellido-materno  --telefono

SERVIDOR SIN PANTALLA (Linux)
  Todo funciona igual. login y clave devuelven los pasos para que el usuario use la página desde su computadora por SSH.

REGLAS PARA EL AGENTE
  0. Antes de subir un logo, confirma con el usuario la imagen y el rubro.
  1. Ejecuta registrar o eliminar sin --confirmar, muestra la vista previa al usuario y espera su sí explícito.
  2. --clave y --declaracion las decide el usuario. La declaración tiene efecto legal: no la elijas tú.
  3. Si recibes REGISTRO_SIN_CONFIRMAR no reintentes: puede duplicar el envío. Verifica con pendientes.
  4. Ejecuta los comandos con sesión de uno en uno: comparten perfil de navegador.

EJEMPLO
  shalom agencias "huancayo ica"
  shalom registrar --origen 181 --destino 186 --producto sobre --documento 12345678 --clave 4071 --declaracion "Documentos (Uso personal)"
`;

export class CliError extends Error {
  constructor(public codigo: string, mensaje: string, public sugerencia?: string) {
    super(mensaje);
  }
}
const usage = (mensaje: string) => new CliError("USO_INVALIDO", mensaje, "Ejecuta: shalom --help");

// ---------- pure logic ----------

type Raw = { status: string; state: Record<string, any>; order: { ose_id: number; numero_orden: string; fecha_emision: string } };

export function validateOrder(orden = "", codigo = "") {
  codigo = codigo.trim().toUpperCase();
  if (!/^\d{8,10}$/.test(orden)) throw usage("El N° de orden debe tener entre 8 y 10 dígitos.");
  if (!/^[A-Z0-9]{4}$/.test(codigo)) throw usage("El código debe tener 4 letras o números.");
  return { orden, codigo };
}

// Only what the public page shows: names and other details stay behind Shalom Pro login.
export function summarize({ status, state, order }: Raw) {
  return {
    orden: order.numero_orden,
    ose_id: order.ose_id,
    estado: status,
    emision: order.fecha_emision,
    pasos: STEPS.flatMap(paso => (state[paso]?.fecha ? [{ paso, fecha: state[paso].fecha as string }] : [])),
  };
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function searchAgencies(rows: any[], text: string) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return rows
    .filter(r => {
      const hay = plain([r.departamento, r.provincia, r.distrito, r.zona, r.lugar_over, r.direccion].join(" "));
      return words.every(w => hay.includes(w));
    })
    .map(agency);
}

const agency = (r: any) => ({
  id: Number(r.ter_id),
  nombre: r.lugar_over as string,
  ubicacion: `${r.departamento} / ${r.provincia} / ${r.zona}`,
  direccion: r.direccion as string,
  puede_enviar: Number(r.origen) === 1,
  puede_recibir: Number(r.destino) === 1 && Number(r.ter_habilitado_OS) === 1,
});

export const shipmentItem = (i: any) => ({
  id: i.id as number,
  orden: String(i.guideNumber),
  ose_id: i.serviceOrderIdEmpresarial as number,
  codigo: i.code as string,
  estado: String(i.msg ?? i.status ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
  registrado: i.createdAt as string,
  origen: i.origin?.name as string,
  destino: i.destination?.name as string,
  remitente: i.sender?.name as string,
  destinatario: i.receiver?.name as string,
  producto: i.product?.name as string,
  bultos: i.packages as number,
  precio: Number(i.price),
});

export const receiptItem = (c: any) => ({
  numero: `${c.cop_serie}-${c.cop_numero}`,
  tipo: ({ BV: "Boleta", FA: "Factura", NC: "Nota de crédito" } as Record<string, string>)[c.cop_tipo] ?? c.cop_tipo,
  orden: String(c.ose_nroguiacliente),
  ose_id: c.ose_id as number,
  emision: c.cop_fechaemision as string,
  monto: Number(c.cop_montoTotal),
  estado_pago: ({ CA: "Cancelado", CR: "No cancelado", AN: "Anulado" } as Record<string, string>)[c.cop_estado_pago] ?? c.cop_estado_pago,
  forma_pago: c.cop_tipopago as string,
  cliente: c.cop_clientenomb as string,
});

export function validateLogo(image: Buffer, rubro = "") {
  rubro = rubro.trim();
  if (!rubro || rubro.length > 30) throw usage("--rubro es obligatorio y admite hasta 30 letras.");
  if (image.length > 2 * 1024 * 1024) throw usage("La imagen supera 2 MB.");
  const type = image.subarray(0, 4).toString("hex") === "89504e47" ? "png" : image.subarray(0, 3).toString("hex") === "ffd8ff" ? "jpg" : null;
  if (!type) throw usage("La imagen debe ser PNG o JPG.");
  return { rubro, type };
}

function agencyId(v: string | undefined, name: string) {
  if (!/^\d+$/.test(v ?? "")) throw usage(`${name} debe ser un id de agencia (búscalo con: shalom agencias <texto>).`);
  return Number(v);
}

export function validateShipment(o: Record<string, string | undefined>) {
  const origen = agencyId(o.origen, "--origen");
  const destino = agencyId(o.destino, "--destino");
  if (!Object.hasOwn(PRODUCTS, o.producto ?? "")) throw usage(`--producto debe ser: ${Object.keys(PRODUCTS).join(", ")}.`);
  const documento = o.documento ?? "";
  if (!/^\d+$/.test(documento) || !DOC_TYPES[documento.length]) throw usage("--documento debe ser DNI (8), CE (9) o RUC (11 dígitos).");
  const clave = o.clave ?? "";
  if (!/^\d{4}$/.test(clave)) throw usage("--clave debe tener 4 dígitos.");
  if (/^(\d)\1{3}$/.test(clave) || "0123456789".includes(clave)) throw usage("--clave no puede ser repetida ni consecutiva.");
  if (o.declaracion !== undefined && !DECLARATIONS.includes(o.declaracion)) throw usage(`--declaracion debe ser una de: ${DECLARATIONS.join("; ")}.`);
  if (o.telefono !== undefined && !/^9\d{8}$/.test(o.telefono)) throw usage("--telefono debe tener 9 dígitos y empezar con 9.");
  if (o.confirmar !== undefined && !/^\d+(\.\d{1,2})?$/.test(o.confirmar)) throw usage("--confirmar necesita el precio de la vista previa, por ejemplo 8.00.");
  return {
    origen,
    destino,
    producto: PRODUCTS[o.producto as keyof typeof PRODUCTS],
    documento,
    tipo_documento: DOC_TYPES[documento.length]!,
    clave,
    declaracion: o.declaracion ?? "",
    nuevo: { name: o.nombre ?? "", firstname: o["apellido-paterno"] ?? "", lastname: o["apellido-materno"] ?? "", phone: o.telefono ?? "" },
    confirmar: o.confirmar === undefined ? null : Number(o.confirmar),
  };
}

// ---------- browser ----------

// A server: nobody can see a window, so the user drives the page from their own Chrome through an SSH tunnel.
const NO_SCREEN = process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
const PORT_FILE = join(PROFILE, "DevToolsActivePort");

function browserPath() {
  if (process.platform === "linux" && process.getuid?.() === 0)
    throw new CliError("USUARIO_ROOT", "Chrome no funciona como root.", "Pide al usuario ejecutar el agente y este CLI con un usuario normal, no root.");
  const { BUN_CHROME_PATH, ProgramFiles, LOCALAPPDATA } = process.env;
  const x86 = process.env["ProgramFiles(x86)"];
  const found = [
    BUN_CHROME_PATH,
    ...[ProgramFiles, x86, LOCALAPPDATA].map(d => d && join(d, "Google/Chrome/Application/chrome.exe")),
    ...[x86, ProgramFiles].map(d => d && join(d, "Microsoft/Edge/Application/msedge.exe")),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ...["google-chrome-stable", "google-chrome", "chromium", "microsoft-edge"].map(n => Bun.which(n)),
  ].find(p => p && existsSync(p));
  if (!found) throw new CliError("SIN_NAVEGADOR", "No encontré Chrome ni Edge.", "Define BUN_CHROME_PATH con la ruta del navegador.");
  return found;
}

const openView = (directory?: string) =>
  new Bun.WebView({
    width: 1280,
    height: 900,
    backend: { type: "chrome", path: browserPath() }, // `path` also means: never attach to the user's own Chrome
    dataStore: directory ? { directory } : "ephemeral",
  });

// Runs fn inside the page. JSON round-trip because Vue proxies serialize as {}.
function inPage<A extends any[], R>(view: Bun.WebView, fn: (...args: A) => R, ...args: A): Promise<Awaited<R>> {
  return view.evaluate(`(async () => JSON.parse(JSON.stringify((await (${fn})(...${JSON.stringify(args)})) ?? null)))()`);
}

const profileBusy = () =>
  new CliError("PERFIL_EN_USO", "El perfil está abierto en otra ventana o comando.", NO_SCREEN ? "Si el usuario ya terminó en la página de login o clave, ejecuta: shalom sesion. Si no, espera." : "Pide al usuario cerrar la ventana de Shalom que abrió el CLI, o espera a que termine el otro comando.");

async function withSession<T>(use: (view: Bun.WebView) => Promise<T>): Promise<T> {
  await using view = openView(PROFILE);
  try {
    await view.navigate(`${PRO}/registroindividual`);
  } catch (e) {
    if (!/closed|pipe|exited/i.test((e as Error).message)) throw e;
    throw profileBusy();
  }
  await api(view, "GET", "/auth/me");
  return await use(view); // await: otherwise the view is disposed before use() finishes
}

async function api(view: Bun.WebView, method: string, path: string, body?: object) {
  const r = await inPage(
    view,
    async (method, path, body) => {
      const xsrf = document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? "";
      const res = await fetch("/api/v1" + path, {
        method,
        headers: { Accept: "application/json", "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", "X-XSRF-TOKEN": decodeURIComponent(xsrf) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    method,
    path,
    body ?? null,
  );
  if (r.status === 401) throw new CliError("SIN_SESION", "No hay sesión en Shalom Pro.", "Ejecuta: shalom login, y sigue los pasos que devuelve.");
  const failed = [r.json, r.json?.data].find(j => j?.success === false); // some routes nest their own envelope
  if (r.status !== 200 || !r.json || failed) throw new CliError("ERROR_SHALOM", (failed ?? r.json)?.message || `Shalom respondió HTTP ${r.status}.`);
  return r.json;
}

// ---------- commands ----------

async function rastrear(orden: string, codigo: string) {
  await using view = openView();
  await view.navigate("https://shalom.com.pe/rastrea/");
  await view.click('input[placeholder="N° de Orden"]');
  await view.type(orden);
  await view.click('input[placeholder="Código de Orden"]');
  await view.type(codigo);
  await view.click('button[type="submit"]');

  // The site signs, sends and decrypts its own requests; we read the result from its Pinia store.
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const r = await inPage(view, () => {
      const app = (document.querySelector("#app") as any).__vue_app__;
      const s = app.config.globalProperties.$pinia.state.value.service_order_rastrea;
      return {
        raw: s?.status ? { status: s.status, state: s.state, order: s.service_order } : null,
        error: document.querySelector(".swal2-title")?.textContent?.trim(),
      };
    });
    if (r.raw) return summarize(r.raw);
    if (r.error) throw new CliError("ERROR_SHALOM", r.error);
    await Bun.sleep(200);
  }
  throw new CliError("TIEMPO_AGOTADO", "Shalom no respondió en 30 segundos.");
}

async function login() {
  if (NO_SCREEN) return inWindow(async view => {
    await view.navigate(`${PRO}/login`);
    return { estado: "esperando_usuario", siguiente: "Pide al usuario que inicie sesión en esa página. Nunca le pidas la contraseña." };
  });
  spawn(browserPath(), [`--user-data-dir=${PROFILE}`, "--no-first-run", "--no-default-browser-check", `${PRO}/login`], { detached: true, stdio: "ignore" }).unref();
  return { estado: "esperando_usuario", siguiente: "Pide al usuario que inicie sesión en la ventana abierta y la CIERRE. Luego ejecuta: shalom sesion" };
}

// [port, path] of a Chrome started by inWindow, or undefined if it never wrote its port file.
async function debugAddress(waitMs = 0) {
  for (const end = Date.now() + waitMs; ; await Bun.sleep(100)) {
    const [port, path] = (await readFile(PORT_FILE, "utf8").catch(() => "")).split("\n");
    if (port && path) return [port, path] as const;
    if (Date.now() >= end) return;
  }
}

// On a server the user has no window to close, so `shalom sesion` (and a new launch) closes it for them.
async function closeServerWindow() {
  const address = NO_SCREEN && (await debugAddress());
  if (!address) return;
  const ws = new WebSocket(`ws://127.0.0.1:${address[0]}${address[1]}`); // WebView.cdp() needs a page first
  let alive = false;
  ws.onopen = () => {
    alive = true;
    ws.send('{"id":1,"method":"Browser.close"}');
  };
  await new Promise(done => (ws.onclose = done)); // also fires if it can't connect: stale port file
  // Chrome removes its lock (a dangling symlink, so existsSync can't see it) once the cookies are on disk.
  for (const end = Date.now() + 10_000; alive && Date.now() < end && (await readlink(join(PROFILE, "SingletonLock")).catch(() => "")); ) await Bun.sleep(100);
  await rm(PORT_FILE, { force: true });
}

// A window the user can see and we can prepare. Left open on success: the user finishes there.
async function inWindow<T extends object>(use: (view: Bun.WebView) => Promise<T>) {
  await closeServerWindow();
  await rm(PORT_FILE, { force: true });
  const command = [browserPath(), `--user-data-dir=${PROFILE}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "about:blank"];
  // `timeout`: an abandoned server window must not leave its debugging port open.
  if (NO_SCREEN) command.unshift("timeout", "15m"), command.splice(3, 0, "--headless=new", "--window-size=1280,900");
  spawn(command[0]!, command.slice(1), { detached: true, stdio: "ignore" }).unref();
  const address = await debugAddress(15_000);
  if (!address) throw profileBusy(); // an already open window swallows the launch and never writes the file
  const view = new Bun.WebView({ width: 1280, height: 900, backend: { type: "chrome", url: `ws://127.0.0.1:${address[0]}${address[1]}` } });
  try {
    const result = await use(view);
    // Drop the blank launch window: left behind, it would keep the profile busy after the user closes ours.
    const { targetInfos } = (await view.cdp("Target.getTargets")) as any;
    for (const t of targetInfos) if (t.type === "page" && t.url === "about:blank") await view.cdp("Target.closeTarget", { targetId: t.targetId });
    await view.cdp("Page.bringToFront");
    return NO_SCREEN ? { ...result, ...remoteSteps(address[0]) } : result;
  } catch (e) {
    await view.cdp("Browser.close").catch(() => {});
    throw e;
  }
}

const remoteSteps = (port: string) => ({
  servidor_sin_pantalla: {
    aviso: "No hay ventana en este equipo. Da estos pasos al usuario; caduca en 15 minutos.",
    pasos: [
      `En su computadora, dejar abierto: ssh -N -L 9222:127.0.0.1:${port} ${userInfo().username}@<servidor>`,
      "En el Chrome de su computadora, abrir chrome://inspect/#devices y esperar a que aparezca la página de Shalom.",
      "Pulsar 'inspect' y completar el paso en la imagen de la página.",
      "Avisar al terminar. Entonces ejecuta: shalom sesion (cierra esa página y comprueba la sesión).",
    ],
  },
});

async function clave(orden: string) {
  return inWindow(async view => {
    await view.navigate(`${PRO}/enviospendientes/list`);
    await api(view, "GET", "/auth/me");
    const r = await inPage(
      view,
      async orden => {
        const until = async (get: () => any) => {
          for (const end = Date.now() + 10_000; Date.now() < end; await new Promise(r => setTimeout(r, 100))) {
            const v = get();
            if (v) return v;
          }
        };
        const row = () => [...document.querySelectorAll(".shipment-row")].find(r => r.querySelector(".order-number")?.textContent?.trim() === orden);
        const button = () => [...document.querySelectorAll("button")].find(b => b.offsetParent && b.innerText.trim() === "Actualizar clave de seguridad");
        await until(() => document.querySelector(".shipment-row"));
        const store = (document.querySelector("#app") as any).__vue_app__.config.globalProperties.$pinia._s.get("pendingShipments");
        for (let page = 2; !row() && page <= store.meta.last_page; page++) {
          await store.fetchPendingShipments(page);
          await new Promise(r => setTimeout(r, 100));
        }
        if (!row()) return "NO_ENCONTRADO";
        row()!.querySelector<HTMLElement>(".link-detail")?.click();
        (await until(button))?.click();
        return (await until(() => document.querySelector("#updateSecurityModal.show"))) ? "" : "FORMULARIO_CAMBIO";
      },
      orden,
    );
    if (r === "NO_ENCONTRADO") throw new CliError(r, `La orden ${orden} no está en pendientes.`, `Si ya está en curso, el usuario puede usar ${PRO}/key-update/search`);
    if (r) throw new CliError(r, "No pude abrir el cambio de clave. Puede que Shalom cambiara su web.");
    return { estado: "esperando_usuario", orden, siguiente: "Pide al usuario que en la ventana solicite el código de verificación, lo escriba, ponga la clave nueva y CIERRE la ventana (en un servidor, que avise). No le pidas el código." };
  });
}

const terminals = async (view: Bun.WebView): Promise<any[]> => (await api(view, "POST", "/envia_ya/terminals", {})).Map;

async function tarifa(origin: number, destiny: number) {
  return withSession(async view => {
    const r = await api(view, "POST", "/envia_ya/tariff/calculate", { origin, destiny, width: "", height: "", length: "", weight: "" });
    const t = r.data?.data?.tariff;
    if (!t) throw new CliError("ERROR_SHALOM", r.data?.message || "Shalom no devolvió tarifa para esa ruta.");
    return { origen: origin, destino: destiny, moneda: "PEN", precios: Object.fromEntries(Object.entries(PRODUCTS).map(([k, p]) => [k, t[p.tariff]])) };
  });
}

async function listShipments(view: Bun.WebView, kind: "pending-approval" | "tracking" | "history") {
  const items: ReturnType<typeof shipmentItem>[] = [];
  for (let page = 1, last = 1; page <= last; page++) {
    const { data } = (await api(view, "GET", `/service-orders/shipments/${kind}?page=${page}`)).data;
    items.push(...data.items.map(shipmentItem));
    last = data.meta.last_page;
  }
  return kind === "history" ? items.map(i => ({ ...i, estado: "Entregado" })) : items;
}

async function listReceipts(view: Bun.WebView) {
  const items: (ReturnType<typeof receiptItem> & { page: number })[] = [];
  for (let page = 1, last = 1; page <= last; page++) {
    const { data } = await api(view, "POST", "/voucher", { page, per_page: 20 }); // 20: same paging as the site's table
    items.push(...(data.data ?? []).map((c: any) => ({ ...receiptItem(c), page })));
    last = data.total_pages ?? 1;
  }
  return items;
}

async function eliminar(id: number, confirmar?: string) {
  return withSession(async view => {
    const find = async () => (await listShipments(view, "pending-approval")).find(i => i.id === id);
    const item = await find();
    if (!item) throw new CliError("NO_ENCONTRADO", `No hay un envío pendiente con id ${id}.`, "Consulta los id con: shalom pendientes");
    if (confirmar === undefined)
      return { eliminado: false, envio: item, siguiente: `Irreversible. Muestra esto al usuario. Si acepta, ejecuta: shalom eliminar ${id} --confirmar ${item.orden}` };
    if (confirmar !== item.orden) throw new CliError("CONFIRMACION_INCORRECTA", `El id ${id} es la orden ${item.orden}, no ${confirmar}. No se borró nada.`, "Repite la vista previa sin --confirmar.");
    await api(view, "DELETE", `/service-orders/${id}`); // never without id: that route deletes several at once
    if (await find()) throw new CliError("NO_ELIMINADO", `Shalom aceptó la petición, pero la orden ${item.orden} sigue pendiente.`);
    return { eliminado: true, envio: item };
  });
}

const PDFS = {
  ticket: { token: "/ticket-pdf/token", file: "/ticket-pdf/" },
  rotulo: { token: "/rotulo/token", file: "/rotulo/pdf/" },
};

const taken = (archivo: string) => new CliError("ARCHIVO_EXISTE", `Ya existe ${archivo}.`, "Indica otro nombre de archivo.");

function newFile(file: string) {
  const archivo = resolve(file);
  if (existsSync(archivo)) throw taken(archivo);
  return archivo;
}

async function savePdf(archivo: string, pdf: Buffer) {
  if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new CliError("ERROR_SHALOM", "Shalom no generó el PDF.");
  await writeFile(archivo, pdf, { flag: "wx" }).catch(e => {
    throw e.code === "EEXIST" ? taken(archivo) : new CliError("NO_SE_PUDO_GUARDAR", e.message, "Revisa la ruta del archivo.");
  });
  return { archivo, bytes: pdf.length };
}

async function comprobante(numero: string, file = `comprobante-${numero}.pdf`) {
  const archivo = newFile(file);
  return withSession(async view => {
    const item = (await listReceipts(view)).find(c => c.numero === numero);
    if (!item) throw new CliError("NO_ENCONTRADO", `No hay un comprobante ${numero}.`, "Consulta los números con: shalom comprobantes");
    await view.navigate(`${PRO}/comprobantes`);
    // Click the site's own link and keep the URL it would have opened in a new tab.
    const r = await inPage(
      view,
      async (numero, page) => {
        const until = async (get: () => any) => {
          for (const end = Date.now() + 15_000; Date.now() < end; await new Promise(r => setTimeout(r, 100))) {
            const v = get();
            if (v) return v;
          }
        };
        const link = () =>
          [...document.querySelectorAll(".custom-table tbody tr")]
            .find(tr => tr.querySelector(".document-number")?.textContent?.trim() === numero)
            ?.querySelector<HTMLElement>(".col-action a");
        if (page > 1) {
          await until(() => document.querySelector(".custom-table .document-number"));
          (document.querySelector("#app") as any).__vue_app__.config.globalProperties.$pinia._s.get("comprobantes").fetchVouchers({ page });
        }
        const a = await until(link);
        if (!a) return { error: "No encontré el comprobante en la página de Shalom." };
        let url = "";
        window.open = ((u: string) => ((url = String(u)), null)) as any;
        a.click();
        await until(() => url || document.querySelector(".swal2-container"));
        return { url, error: (document.querySelector(".swal2-container") as HTMLElement | null)?.innerText.trim() };
      },
      numero,
      item.page,
    );
    if (!r.url) throw new CliError("ERROR_SHALOM", r.error || "Shalom no entregó el comprobante.");
    const res = await fetch(r.url);
    return savePdf(archivo, Buffer.from(await res.arrayBuffer()));
  });
}

async function descargar(kind: keyof typeof PDFS, ose_id: number, file = `${kind}-${ose_id}.pdf`) {
  const archivo = newFile(file);
  return withSession(async view => {
    const { data } = await api(view, "POST", PDFS[kind].token, { ose_id });
    const base64 = await inPage(
      view,
      async url => {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        return new Promise<string>(done => {
          const reader = new FileReader();
          reader.onload = () => done((reader.result as string).split(",")[1] ?? "");
          reader.readAsDataURL(blob);
        });
      },
      `/api/v1${PDFS[kind].file}${ose_id}?token=${encodeURIComponent(data?.token ?? "")}`,
    );
    return savePdf(archivo, Buffer.from(base64 ?? "", "base64"));
  });
}

async function getLogo(view: Bun.WebView) {
  const logo = (await api(view, "GET", "/rotulo")).data?.data;
  return logo ? { rubro: logo.entry as string, imagen: logo.file as string } : null;
}

async function subirLogo(file: string, rubroText?: string) {
  const image = await readFile(file).catch(e => {
    throw usage(`No pude leer la imagen: ${e.message}`);
  });
  const { rubro, type } = validateLogo(image, rubroText);
  return withSession(async view => {
    const anterior = await getLogo(view);
    const uploaded = await inPage(
      view,
      async (base64, type) => {
        const mime = type === "png" ? "image/png" : "image/jpeg";
        const form = new FormData();
        form.append("files", new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], `logo.${type}`, { type: mime }));
        const xsrf = document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? "";
        const res = await fetch("/api/v1/file", {
          method: "POST",
          headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest", "X-XSRF-TOKEN": decodeURIComponent(xsrf) },
          body: form,
        });
        const json = await res.json().catch(() => null);
        return { status: res.status, url: json?.data?.url ?? json?.url, message: json?.message };
      },
      image.toString("base64"),
      type,
    );
    if (!uploaded.url) throw new CliError("ERROR_SHALOM", uploaded.message || `Shalom no aceptó la imagen (HTTP ${uploaded.status}).`);
    await api(view, "POST", "/rotulo", { entry: rubro, file: `https://fileserver.shalomcontrol.com/file-view/${uploaded.url}`, disabled: true }); // same body as the site
    const logo = await getLogo(view);
    if (logo?.rubro !== rubro) throw new CliError("ERROR_SHALOM", "Shalom aceptó el logo, pero no aparece en la cuenta.");
    return { ...logo, anterior };
  });
}

type Shipment = ReturnType<typeof validateShipment>;

// Runs in the page and drives Shalom's own form, so every rule of theirs (agency limits, sizes...) applies.
// Steps: 1 product, 2 route, 3 extras, 4 people, 5 collection, 6 key + declaration (its button CREATES the order), 7 done.
async function driveForm(s: Shipment) {
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  const until = async (ok: () => any, ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return true;
    return false;
  };
  const toast = () => (document.querySelector(".swal2-container") as HTMLElement | null)?.innerText.trim();
  const clearToast = () => document.querySelector(".swal2-container")?.remove();

  const find = (name: string) => {
    let hit: any;
    const walk = (v: any): void => {
      if (!v || hit) return;
      if (Array.isArray(v)) return v.forEach(walk);
      if (v.component) {
        if (v.component.type.__name === name) hit = v.component;
        walk(v.component.subTree);
      }
      if (Array.isArray(v.children)) v.children.forEach(walk);
      if (v.suspense) walk(v.suspense.activeBranch);
    };
    walk((document.querySelector("#app") as any)._vnode);
    return hit;
  };
  const fail = (codigo: string, mensaje: string, sugerencia?: string) => ({ error: { codigo, mensaje, sugerencia } });
  const broken = (what: string) => fail("FORMULARIO_CAMBIO", `${what}. Puede que Shalom cambiara su web.`);

  if (!(await until(() => find("SelectProductView") && find("SelectRouteView"), 15_000))) return broken("No apareció el formulario");
  const product = find("SelectProductView");
  const route = find("SelectRouteView");
  const store = product.props.store;

  const next = async (ms = 15_000) => {
    const from = store.status;
    const button = [...document.querySelectorAll("button")].find(b => b.offsetParent && !b.disabled && b.innerText.trim() === "Continuar");
    if (!button) return broken(`Falta el botón Continuar en el paso ${from}`);
    clearToast();
    button.click();
    await until(() => store.status !== from || toast(), ms);
    return store.status > from ? null : fail("RECHAZADO", toast() || `El paso ${from} no avanzó.`);
  };

  // Both lists load asynchronously, so ask again until the form reflects the choice.
  const chosen = async (apply: () => any, ok: () => boolean) => {
    for (let i = 0; i < 10; i++) {
      try { await apply(); } catch {}
      if (await until(ok, 1500)) return true;
    }
    return false;
  };
  if (!(await chosen(() => product.exposed.selectProduct(s.producto.index), () => store.typeProduct.title === s.producto.title))) return broken("No pude elegir el producto");
  let error = await next();
  if (error) return error;

  if (!(await chosen(() => route.exposed.setOriginDestiny(s.origen, s.destino), () => Number(store.origin?.id) === s.origen && Number(store.destiny?.id) === s.destino)))
    return fail("RUTA_NO_DISPONIBLE", "Shalom no permite esa combinación de origen y destino.");
  if (!(await until(() => Number(store.price) > 0, 10_000))) return fail("SIN_TARIFA", toast() || "No hay tarifa para ese producto en esa ruta.");
  if ((error = (await next()) ?? (await next()))) return error;

  if (!store.sender.validate) return fail("REMITENTE_INCOMPLETO", "Faltan datos del remitente en la cuenta.", "Pide al usuario completar su perfil en Shalom Pro.");
  if (store.receiver.type_document !== s.tipo_documento) {
    store.receiver = { ...store.receiver, type_document: s.tipo_documento, document: "" };
    await sleep(300);
  }
  clearToast();
  store.receiver = { ...store.receiver, document: s.documento }; // triggers the site's own recipient lookup
  await until(() => store.receiver_uuid || toast(), 15_000);
  const existing = !!store.receiver_uuid;
  if (!existing) {
    const n = s.nuevo;
    if (!n.name || !n.phone || (s.tipo_documento !== "RUC" && (!n.firstname || !n.lastname)))
      return fail("DESTINATARIO_NO_ENCONTRADO", toast() || "Shalom no encontró al destinatario.", "Verifica el documento. Si es nuevo, agrega --nombre --apellido-paterno --apellido-materno --telefono.");
    store.receiver = { ...store.receiver, ...n };
    await sleep(300);
  }

  const needsDeclaration = String(store.sender.document).length !== 11 && s.documento.length !== 11;
  if (needsDeclaration && !s.declaracion) return fail("FALTA_DECLARACION", "Este envío requiere declaración jurada.", "Pregunta al usuario qué declara enviar y usa --declaracion.");

  const preview = {
    creado: false,
    origen: store.origin.value,
    destino: store.destiny.value,
    producto: store.typeProduct.title,
    cantidad: store.quantity,
    precio: Number(store.price),
    moneda: "PEN",
    paga: store.whoPay.username,
    destinatario: {
      documento: s.documento,
      nombre: existing ? [store.receiver.name_masked, store.receiver.lastname_masked, store.receiver.surname_masked].filter(Boolean).join(" ") : [s.nuevo.name, s.nuevo.firstname, s.nuevo.lastname].filter(Boolean).join(" "),
      ya_registrado: existing,
    },
    declaracion: needsDeclaration ? s.declaracion : null,
  };
  if (s.confirmar === null) return { data: { ...preview, siguiente: `Muestra esto al usuario. Si acepta, repite el comando con --confirmar ${preview.precio.toFixed(2)}` } };
  if (s.confirmar !== preview.precio) return fail("PRECIO_CAMBIO", `El precio actual es ${preview.precio.toFixed(2)}, no ${s.confirmar.toFixed(2)}.`, "Consulta de nuevo al usuario con el precio actual.");

  if ((error = (await next()) ?? (await next()))) return error;
  if (store.status !== 6) return broken("El formulario no llegó al paso final");
  store.code = s.clave;
  if (needsDeclaration) store.declaracion_jurada.tipo = s.declaracion;
  await sleep(300);
  error = await next(40_000);
  if (error) return fail("REGISTRO_SIN_CONFIRMAR", error.error.mensaje, "NO reintentes: el envío pudo crearse. Verifica con: shalom pendientes");
  return { data: { ...preview, creado: true, precio: Number(store.price), orden: String(store.guide), serie: store.series, codigo: store.code_guide, ose_id: store.ose_id } };
}

async function registrar(s: Shipment) {
  let submitted = false;
  try {
    return await withSession(async view => {
      submitted = s.confirmar !== null;
      const r: any = await inPage(view, driveForm, s);
      if (r.error) {
        submitted = false;
        throw new CliError(r.error.codigo, r.error.mensaje, r.error.sugerencia);
      }
      return r.data;
    });
  } catch (e) {
    if (!submitted) throw e;
    // The browser died or the page navigated while confirming: we cannot know whether the order exists.
    throw new CliError("REGISTRO_SIN_CONFIRMAR", (e as Error).message, "NO reintentes: el envío pudo crearse. Verifica con: shalom pendientes");
  }
}

async function main(argv: string[]) {
  const str = { type: "string" } as const;
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h" },
        entregados: { type: "boolean" },
        origen: str, destino: str, producto: str, documento: str, clave: str, declaracion: str, confirmar: str,
        nombre: str, "apellido-paterno": str, "apellido-materno": str, telefono: str, rubro: str,
      },
    });
  } catch (e) {
    throw usage((e as Error).message);
  }
  const { values: { help, entregados, ...options }, positionals: [command, ...args] } = parsed;
  if (help || !command) return void console.log(HELP);
  const allowed = command === "registrar" ? Object.keys(options).filter(o => o !== "rubro") : command === "eliminar" ? ["confirmar"] : command === "logo" ? ["rubro"] : [];
  if (entregados && command !== "envios") throw usage(`${command} no acepta --entregados.`);
  const extra = Object.keys(options).find(o => !allowed.includes(o));
  if (extra) throw usage(`${command} no acepta --${extra}.`);
  const arity = (n: number) => {
    if (args.length !== n) throw usage(`${command} espera ${n} argumento(s) y recibió ${args.length}.`);
  };

  switch (command) {
    case "rastrear": {
      arity(2);
      const o = validateOrder(args[0], args[1]);
      return rastrear(o.orden, o.codigo);
    }
    case "login":
      arity(0);
      return login();
    case "sesion":
      arity(0);
      await closeServerWindow();
      return withSession(async () => ({ activa: true }));
    case "agencias": {
      const text = args.join(" ");
      if (!text.trim()) throw usage("agencias necesita un texto de búsqueda.");
      return withSession(async view => searchAgencies(await terminals(view), text));
    }
    case "tarifa":
      arity(2);
      return tarifa(agencyId(args[0], "origen"), agencyId(args[1], "destino"));
    case "registrar":
      arity(0);
      return registrar(validateShipment(options));
    case "pendientes":
      arity(0);
      return withSession(view => listShipments(view, "pending-approval"));
    case "eliminar":
      arity(1);
      if (!/^[1-9]\d*$/.test(args[0]!)) throw usage("eliminar necesita el id numérico que da: shalom pendientes.");
      return eliminar(Number(args[0]), options.confirmar);
    case "envios":
      arity(0);
      return withSession(view => listShipments(view, entregados ? "history" : "tracking"));
    case "comprobantes":
      arity(0);
      return withSession(async view => (await listReceipts(view)).map(({ page, ...c }) => c));
    case "comprobante":
      if (args.length < 1 || args.length > 2) throw usage("comprobante espera <numero> [archivo.pdf].");
      if (!/^[A-Z0-9]{4}-\d+$/.test(args[0]!)) throw usage("numero debe ser como B001-1234567; sale de comprobantes.");
      return comprobante(args[0]!, args[1]);
    case "clave":
      arity(1);
      if (!/^\d{8,10}$/.test(args[0]!)) throw usage("La orden debe tener entre 8 y 10 dígitos.");
      return clave(args[0]!);
    case "logo":
      if (args.length > 1) throw usage("logo espera <imagen> --rubro <texto>, o nada para ver el actual.");
      if (args[0]) return subirLogo(args[0], options.rubro);
      if (options.rubro !== undefined) throw usage("--rubro necesita también la imagen.");
      return withSession(async view => ({ logo: await getLogo(view) }));
    case "ticket":
    case "rotulo":
      if (args.length < 1 || args.length > 2) throw usage(`${command} espera <ose_id> [archivo.pdf].`);
      if (!/^[1-9]\d*$/.test(args[0]!)) throw usage("ose_id debe ser numérico; sale de rastrear, pendientes o registrar.");
      return descargar(command, Number(args[0]), args[1]);
    default:
      throw usage(`Comando desconocido: ${command}.`);
  }
}

if (import.meta.main) {
  try {
    const data = await main(Bun.argv.slice(2));
    if (data !== undefined) console.log(JSON.stringify({ ok: true, data }));
  } catch (e) {
    const { codigo = "ERROR_INTERNO", message: mensaje, sugerencia } = e as CliError;
    console.log(JSON.stringify({ ok: false, error: { codigo, mensaje, sugerencia } }));
    process.exitCode = 1;
  }
}
