/**
 * Carrega as viaturas do Stock de Venda do dashboard Vianta (Supabase, tabela `carros`).
 *
 * Fonte única: as mesmas viaturas que aparecem em Stock → Venda no dashboard.
 * A função `stock-venda-publico` do dashboard já filtra as viaturas e só devolve
 * campos de montra (sem preços de compra, margens ou dados de clientes).
 */
import type { Vehicle, Fuel, Transmission, Availability } from "@/data/vehicles";

const STOCK_URL =
  import.meta.env.VITE_STOCK_URL ||
  "https://vianta-dashboard.netlify.app/.netlify/functions/stock-venda-publico";

interface CarroPublico {
  id: number;
  marca: string | null;
  marca_modelo: string | null;
  versao: string | null;
  ano: string | number | null;
  combustivel: string | null;
  combustivel_principal: string | null;
  combustivel_secundario: string | null;
  plug_in: boolean | null;
  kms_atuais: string | number | null;
  estado: string | null;
  preco_venda: string | number | null;
  credito_120_meses: string | number | null;
  data_previsao_pronto: string | null;
  cor: string | null;
  caixa: string | null;
  autonomia_km: string | number | null;
  categorias_tvde: string | null;
  fim_elegibilidade_tvde: string | null;
  garantia_viatura: string | null;
  garantia_bateria: string | null;
  cavalos: string | number | null;
  bateria_kwh: string | number | null;
  volume_bagageira: string | number | null;
  estado_bateria_pct: string | number | null;
  foto_url: string | null;
  fotos: string[] | null;
}

/** Texto vazio, "--", "-" ou "n/a" = sem valor. */
function txt(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = String(v).trim();
  if (!s || /^(-{1,2}|n\/?a)$/i.test(s)) return undefined;
  return s;
}

/** "22000" | "22 000" | "24.500" | "414,33€" → número; vazio ou 0 → undefined. */
function num(v: unknown): number | undefined {
  const s = txt(v);
  if (!s) return undefined;
  let t = s.replace(/[€\s]/g, "").replace(/[^\d.,-]/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "");
  t = t.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

const norm = (v: unknown) =>
  String(v ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** A marca vem em `marca` nos registos novos e dentro de `marca_modelo` nos antigos. */
function nomeCompleto(c: CarroPublico): string {
  let modelo = (c.marca_modelo ?? "").trim();
  const marca = (c.marca ?? "").trim();
  if (/^[a-z]/.test(modelo)) modelo = modelo[0].toUpperCase() + modelo.slice(1);
  if (!marca) return modelo;
  if (modelo.toLowerCase().startsWith(marca.toLowerCase())) return modelo;
  return `${marca} ${modelo}`.trim();
}

function mapFuel(v: string): Fuel {
  const x = norm(v);
  if (x.includes("hibrid")) return "Híbrido";
  if (x.startsWith("eletr") || x.startsWith("elec")) return "Elétrico";
  if (x.includes("diesel") || x.includes("gasoleo")) return "Diesel";
  if (x.includes("gpl") || x.includes("glp") || x.includes("lpg")) return "GPL";
  return "Gasolina";
}

/** Igual ao dashboard: "Híbrido Plug-in (Gasolina + Elétrico)". */
function fuelLabel(c: CarroPublico): string | undefined {
  const base = txt(c.combustivel);
  if (!base || !norm(base).includes("hibrid")) return base;
  const partes = [c.combustivel_principal, c.combustivel_secundario].map((x) => txt(x)).filter(Boolean) as string[];
  const nome = partes.some((p) => norm(p).includes("eletric")) && c.plug_in === true ? "Híbrido Plug-in" : "Híbrido";
  return partes.length ? `${nome} (${partes.join(" + ")})` : nome;
}

function mapTransmission(v: unknown): Transmission {
  return norm(v).startsWith("manual") ? "Manual" : "Automático";
}

/** Estado no dashboard → selo no site. */
function mapAvailability(estado: string | null): Availability {
  if (estado === "Acordo Verbal") return "reserved";
  if (estado === "Em Preparação" || estado === "Manutenção") return "soon";
  return "stock";
}

/** "2026-12-14" → "14/12/2026" */
function dataPt(v: string | null): string | undefined {
  const m = (v ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : undefined;
}

/** No dashboard a garantia às vezes vem só em meses ("18") → "18 meses". */
function garantia(v: unknown): string | undefined {
  const s = txt(v);
  return s && /^\d+$/.test(s) ? `${s} meses` : s;
}

function slugify(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const ORDER: Record<Availability, number> = { stock: 0, order: 0, soon: 1, reserved: 2, sold: 3 };

function mapCarro(c: CarroPublico): Vehicle | null {
  const model = nomeCompleto(c);
  if (!model) return null;

  const fotos = Array.isArray(c.fotos) ? c.fotos.filter(Boolean) : [];
  const capa = txt(c.foto_url) || fotos[0];
  const imageUrl = capa || "/placeholder.svg";
  const gallery = capa ? [capa, ...fotos.filter((f) => f !== capa)] : [imageUrl];

  const availability = mapAvailability(c.estado);
  const categorias = (c.categorias_tvde ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const mensal = num(c.credito_120_meses);
  const bateria = num(c.bateria_kwh);
  const saudeBateria = num(c.estado_bateria_pct);
  const label = fuelLabel(c);

  return {
    id: `${slugify(model)}-${c.id}`,
    model,
    version: txt(c.versao),
    year: txt(c.ano) ?? "",
    transmission: mapTransmission(c.caixa),
    fuel: mapFuel(label ?? ""),
    fuelLabel: label,
    salePrice: num(c.preco_venda) ?? 0,
    monthlyPrice: mensal ? Math.round(mensal) : undefined,
    realRange: num(c.autonomia_km),
    mileage: num(c.kms_atuais) ?? 0,
    imageUrl,
    specs: [],
    seats: 5,
    categories: categorias.length ? categorias : undefined,
    availability,
    availableFrom: availability === "soon" ? dataPt(c.data_previsao_pronto) : undefined,
    horsepower: txt(c.cavalos),
    battery: bateria ? `${bateria} kWh` : undefined,
    bootVolume: txt(c.volume_bagageira),
    batteryHealth: saudeBateria ? `${Math.round(saudeBateria)}%` : undefined,
    warrantyVehicle: garantia(c.garantia_viatura),
    warrantyBattery: garantia(c.garantia_bateria),
    color: txt(c.cor),
    tvdeEligibleUntil: txt(c.fim_elegibilidade_tvde),
    gallery,
  };
}

export async function fetchVehicles(): Promise<Vehicle[]> {
  const res = await fetch(STOCK_URL, { cache: "no-store" });
  if (!res.ok) throw new Error(`Stock HTTP ${res.status}`);
  const carros = (await res.json()) as CarroPublico[];
  const vehicles = carros.map(mapCarro).filter((v): v is Vehicle => v !== null);
  vehicles.sort((a, b) => ORDER[a.availability ?? "stock"] - ORDER[b.availability ?? "stock"]);
  return vehicles;
}
