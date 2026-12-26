import { expect, test } from "bun:test";
import { receiptItem, searchAgencies, shipmentItem, summarize, validateLogo, validateOrder, validateShipment } from "./shalom";

test("validateOrder normalizes the code and rejects bad input", () => {
  expect(validateOrder("12345678", " ab1c ")).toEqual({ orden: "12345678", codigo: "AB1C" });
  expect(() => validateOrder("9560819", "C7P9")).toThrow("8 y 10");
  expect(() => validateOrder("12345678", "ABC")).toThrow("4 letras");
});

test("summarize keeps only reached steps and drops everything else", () => {
  const r = summarize({
    status: "En tránsito",
    state: { origen: { fecha: "a" }, transito: { fecha: "b", carguero: "x" }, destino: null, mudanza: false },
    order: { ose_id: 5, numero_orden: "12345678", fecha_emision: "z", monto: "1" } as any,
  });
  expect(r).toEqual({
    orden: "12345678",
    ose_id: 5,
    estado: "En tránsito",
    emision: "z",
    pasos: [{ paso: "origen", fecha: "a" }, { paso: "transito", fecha: "b" }],
  });
});

test("searchAgencies ignores accents and needs every word", () => {
  const rows = [
    { ter_id: 1, departamento: "JUNÍN", provincia: "HUANCAYO", zona: "HUANCAYO", lugar_over: "JR. ICA", direccion: "x", origen: 1, destino: 1, ter_habilitado_OS: 0 },
    { ter_id: 2, departamento: "ICA", provincia: "ICA", zona: "ICA", lugar_over: "ICA", direccion: "y", origen: 1, destino: 1, ter_habilitado_OS: 1 },
  ];
  const r = searchAgencies(rows, "junin ica");
  expect(r.map(a => a.id)).toEqual([1]);
  expect(r[0]!.puede_recibir).toBe(false);
});

const ok = { origen: "181", destino: "186", producto: "sobre", documento: "12345678", clave: "4071" };

test("validateShipment previews unless a price is confirmed", () => {
  expect(validateShipment(ok).confirmar).toBeNull();
  expect(validateShipment({ ...ok, confirmar: "8.00" }).confirmar).toBe(8);
  expect(validateShipment({ ...ok, documento: "20123456789" }).tipo_documento).toBe("RUC");
});

test.each([
  [{ clave: "1111" }, "repetida"],
  [{ clave: "3456" }, "consecutiva"],
  [{ confirmar: "si" }, "precio"],
  [{ producto: "toString" }, "--producto"],
  [{ documento: "1234567" }, "--documento"],
  [{ origen: "lima" }, "--origen"],
  [{ declaracion: "otra cosa" }, "--declaracion"],
])("validateShipment rejects %p", (bad, message) => {
  expect(() => validateShipment({ ...ok, ...bad })).toThrow(message);
});

test("shipmentItem strips HTML and leaves out documents and phones", () => {
  const r = shipmentItem({ id: 7, guideNumber: 12345678, code: "AB1C", msg: "<b>Queda</b> 3 horas", price: "8.00", receiver: { name: "X", document: "12345678", phone: 9 } });
  expect(r).toMatchObject({ id: 7, orden: "12345678", estado: "Queda 3 horas", precio: 8, destinatario: "X" });
  expect(r).not.toHaveProperty("documento");
});

test("receiptItem builds the number and translates codes, leaving out the document", () => {
  const r = receiptItem({ cop_serie: "B001", cop_numero: "0000012", cop_tipo: "BV", cop_estado_pago: "CA", cop_montoTotal: "8.00", cop_clientedoc: "12345678" });
  expect(r).toMatchObject({ numero: "B001-0000012", tipo: "Boleta", estado_pago: "Cancelado", monto: 8 });
  expect(Object.values(r)).not.toContain("12345678");
});

test("validateLogo checks the real file type, size and rubro", () => {
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  expect(validateLogo(png, " Ropa ")).toEqual({ rubro: "Ropa", type: "png" });
  expect(validateLogo(Buffer.from("ffd8ffe0", "hex"), "Ropa").type).toBe("jpg");
  expect(() => validateLogo(png)).toThrow("--rubro");
  expect(() => validateLogo(png, "x".repeat(31))).toThrow("--rubro");
  expect(() => validateLogo(Buffer.from("%PDF-1.4"), "Ropa")).toThrow("PNG o JPG");
  expect(() => validateLogo(Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]), "Ropa")).toThrow("2 MB");
});
