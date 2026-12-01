"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ClipboardList, ShoppingCart, Bookmark, BarChart3, MoreVertical, Plus, Minus, Check, Trash2 } from "lucide-react";
import { sb, SB_OK } from "../lib/supabase";

/* ───────── Tipos ───────── */
type P = {
  id: string; nombre: string; marca: string; bloque: string; subcategoria: string;
  precio: number; precio_anterior: number; cantidad: number; seleccionado: boolean;
  en_carrito: boolean; frecuencia: string; observacion: string; eliminado: boolean;
};
type Bl = { clave: string; nombre: string; emoji: string; color: string; frecuencia: string; orden: number; subs?: string[] };
type Pl = { id: number; nombre: string; items: { id: string; q: number }[] };
type Hi = { id: number; fecha: string; estimado: number; real: number; items: { id: string; q: number; p: number }[] };

const DEF: Bl[] = [
  { clave: "B", nombre: "Bebé", emoji: "🍼", color: "#ec4899", frecuencia: "Mensual", orden: 1 },
  { clave: "F", nombre: "Frescos y Refrigerados", emoji: "🥬", color: "#16a34a", frecuencia: "Semanal", orden: 2 },
  { clave: "D", nombre: "Despensa", emoji: "🫙", color: "#d97706", frecuencia: "Mensual", orden: 3 },
  { clave: "L", nombre: "Limpieza del Hogar", emoji: "🧽", color: "#0ea5e9", frecuencia: "Mensual", orden: 4 },
  { clave: "H", nombre: "Higiene y Farmacia", emoji: "🧴", color: "#8b5cf6", frecuencia: "Mensual", orden: 5 },
  { clave: "Z", nombre: "Bazar y Hogar", emoji: "🏠", color: "#64748b", frecuencia: "Ocasional", orden: 6 },
];
const COL = ["#14b8a6", "#f43f5e", "#84cc16", "#6366f1", "#f97316", "#06b6d4"];
const EMO = ["🛒", "🥩", "🍞", "🧃", "🧸", "🐶", "🌱", "🔧", "💊", "🎁", "👕", "📚"];
const FREQ = ["Semanal", "Mensual", "Ocasional"];
const SUPER_ORDER = ["Z", "L", "H", "B", "D"]; // Frescos siempre al final; categorías nuevas entre Despensa y Frescos

const fmt = (n: number) => "Gs. " + String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const num = (s: string) => parseInt(s.replace(/\D/g, "")) || 0;
const rank = (b: string) => (b === "F" ? 1000 : SUPER_ORDER.includes(b) ? SUPER_ORDER.indexOf(b) : 5);
const pricePatch = (p: P, n: number): Partial<P> =>
  p.precio > 0 && n !== p.precio ? { precio: n, precio_anterior: p.precio } : { precio: n };

/* ───────── Datos + Realtime ───────── */
function useData() {
  const [ps, setPs] = useState<Record<string, P>>({});
  const [bls, setBls] = useState<Bl[]>(DEF);
  const [pls, setPls] = useState<Pl[]>([]);
  const [his, setHis] = useState<Hi[]>([]);
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState("");
  const [sv, setSv] = useState(0);
  const tm = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mark = () => {
    tm.current.forEach(clearTimeout);
    setSv(1);
    tm.current = [setTimeout(() => setSv(2), 450), setTimeout(() => setSv(0), 2800)];
  };

  useEffect(() => {
    if (!SB_OK) { setReady(true); return; }
    let alive = true;
    let subs = 0;
    const load = async () => {
      const [a, b, c, d] = await Promise.all([
        sb.from("productos").select("*"),
        sb.from("bloques").select("*").order("orden"),
        sb.from("plantillas").select("*").order("id"),
        sb.from("historial_compras").select("*").order("fecha", { ascending: false }),
      ]);
      if (!alive) return;
      if (a.error) setErr(a.error.message);
      if (a.data) { const o: Record<string, P> = {}; (a.data as P[]).forEach((p) => { o[p.id] = p; }); setPs(o); }
      if (b.data && b.data.length) setBls(b.data as Bl[]);
      if (c.data) setPls(c.data as Pl[]);
      if (d.data) setHis(d.data as Hi[]);
      setReady(true);
    };
    load();
    const ch = sb
      .channel("compras-hogar")
      .on("postgres_changes", { event: "*", schema: "public", table: "productos" }, (e: any) => {
        if (e.eventType === "DELETE") setPs((s) => { const n = { ...s }; delete n[e.old.id]; return n; });
        else setPs((s) => ({ ...s, [e.new.id]: e.new as P }));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "bloques" }, (e: any) => {
        if (e.eventType !== "DELETE")
          setBls((s) => [...s.filter((x) => x.clave !== e.new.clave), e.new as Bl].sort((x, y) => x.orden - y.orden));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "plantillas" }, (e: any) => {
        if (e.eventType === "DELETE") setPls((s) => s.filter((x) => x.id !== e.old.id));
        else setPls((s) => [...s.filter((x) => x.id !== e.new.id), e.new as Pl]);
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "historial_compras" }, (e: any) => {
        setHis((s) => [e.new as Hi, ...s.filter((x) => x.id !== e.new.id)]);
      })
      .subscribe((st: string) => {
        setLive(st === "SUBSCRIBED");
        if (st === "SUBSCRIBED" && ++subs > 1) load(); // re-sincroniza tras una reconexión
      });
    return () => { alive = false; sb.removeChannel(ch); };
  }, []);

  const upd = async (id: string, o: Partial<P>) => {
    setPs((s) => ({ ...s, [id]: { ...s[id], ...o } }));
    mark();
    const { error } = await sb.from("productos").update(o).eq("id", id);
    if (error) setErr(error.message);
  };
  const updMany = async (m: Record<string, Partial<P>>) => {
    setPs((s) => { const n = { ...s }; for (const id in m) n[id] = { ...n[id], ...m[id] }; return n; });
    mark();
    const r = await Promise.all(Object.entries(m).map(([id, o]) => sb.from("productos").update(o).eq("id", id)));
    const bad = r.find((x) => x.error);
    if (bad?.error) setErr(bad.error.message);
  };
  const add = async (o: Partial<P>) => {
    const id = "n" + Date.now().toString(36);
    const row: P = {
      id, nombre: "", marca: "", bloque: "D", subcategoria: "Otros", precio: 0, precio_anterior: 0, cantidad: 0,
      seleccionado: false, en_carrito: false, frecuencia: "Mensual", observacion: "", eliminado: false, ...o,
    };
    setPs((s) => ({ ...s, [id]: row }));
    mark();
    const { error } = await sb.from("productos").insert(row);
    if (error) setErr(error.message);
  };
  const addBloque = async (nombre: string, emoji: string) => {
    const clave = "x" + Date.now().toString(36);
    const b: Bl = { clave, nombre, emoji, color: COL[bls.length % COL.length], frecuencia: "Mensual", orden: 100 + bls.length, subs: [] };
    setBls((s) => [...s, b]);
    await sb.from("bloques").insert(b);
    return clave;
  };
  const addSub = async (clave: string, sub: string) => {
    const b = bls.find((x) => x.clave === clave);
    const subs = Array.from(new Set([...(b?.subs || []), sub]));
    setBls((s) => s.map((x) => (x.clave === clave ? { ...x, subs } : x)));
    await sb.from("bloques").update({ subs }).eq("clave", clave);
  };
  const savePl = async (nombre: string, items: Pl["items"]) => {
    const { data } = await sb.from("plantillas").insert({ nombre, items }).select().single();
    if (data) setPls((s) => [...s.filter((x) => x.id !== (data as Pl).id), data as Pl]);
  };
  const delPl = async (id: number) => {
    setPls((s) => s.filter((x) => x.id !== id));
    await sb.from("plantillas").delete().eq("id", id);
  };
  const saveHi = async (estimado: number, real: number, items: Hi["items"]) => {
    const { data } = await sb.from("historial_compras").insert({ estimado, real, items }).select().single();
    if (data) setHis((s) => [data as Hi, ...s.filter((x) => x.id !== (data as Hi).id)]);
  };
  return { ps, bls, pls, his, live, ready, err, setErr, sv, upd, updMany, add, addBloque, addSub, savePl, delPl, saveHi };
}
type D = ReturnType<typeof useData>;

/* ───────── Componentes base ───────── */
function Modal({ close, children }: { close: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-t-3xl bg-white p-4 dark:bg-slate-800">{children}</div>
    </div>
  );
}

function PriceModal({ p, close, save }: { p: P; close: () => void; save: (n: number) => void }) {
  const [x, setX] = useState(p.precio ? String(p.precio) : "");
  return (
    <Modal close={close}>
      <div className="font-bold">Editando precio unitario de {p.nombre}</div>
      <div className="mu mb-3 text-sm">Precio por unidad en Gs. (actualiza el catálogo)</div>
      <input className="inp" autoFocus inputMode="numeric" placeholder="Gs." value={x} onChange={(e) => setX(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save(num(x))} />
      <div className="mt-4 flex gap-2">
        <button className="btn2 flex-1" onClick={close}>Cancelar</button>
        <button className="btn flex-1" onClick={() => save(num(x))}>Guardar</button>
      </div>
    </Modal>
  );
}

function EditModal({ p, d, close }: { p: P | null; d: D; close: () => void }) {
  const [f, setF] = useState<P>(p ?? ({ nombre: "", marca: "", observacion: "", precio: 0, bloque: "D", frecuencia: "Mensual", subcategoria: "" } as P));
  const [pr, setPr] = useState(p && p.precio ? String(p.precio) : "");
  const [nb, setNb] = useState(false), [ns, setNs] = useState(false), [dl, setDl] = useState(false);
  const [tb, setTb] = useState(""), [te, setTe] = useState("🛒"), [ts, setTs] = useState("");
  const u = (o: Partial<P>) => setF((s) => ({ ...s, ...o }));
  const subsOf = (b: string) =>
    Array.from(new Set([
      ...Object.values(d.ps).filter((x) => !x.eliminado && x.bloque === b).map((x) => x.subcategoria),
      ...(d.bls.find((x) => x.clave === b)?.subs || []),
    ])).sort();
  const subs = Array.from(new Set([...subsOf(f.bloque), ...(f.subcategoria ? [f.subcategoria] : [])]));
  const cs = f.subcategoria || subs[0] || "Otros";
  const save = async () => {
    if (!f.nombre.trim()) return;
    const precio = num(pr);
    const o: Partial<P> = { nombre: f.nombre.trim(), marca: (f.marca || "").trim(), observacion: (f.observacion || "").trim(), bloque: f.bloque, frecuencia: f.frecuencia, subcategoria: cs };
    if (p) d.upd(p.id, { ...o, ...pricePatch(p, precio) });
    else d.add({ ...o, precio });
    close();
  };
  const mkB = async () => {
    if (!tb.trim()) return;
    const c = await d.addBloque(tb.trim(), te);
    u({ bloque: c, frecuencia: "Mensual", subcategoria: "" });
    setNb(false); setTb("");
  };
  const mkS = () => {
    const n = ts.trim();
    if (!n) return;
    d.addSub(f.bloque, n);
    u({ subcategoria: n });
    setNs(false); setTs("");
  };
  const L = (t: string) => <div className="mu mt-2 mb-1 text-xs">{t}</div>;
  return (
    <Modal close={close}>
      <div className="mb-1 text-lg font-bold">{p ? "Editar producto" : "Nuevo producto"}</div>
      {L("Nombre")}
      <input className="inp" placeholder="Ej. Arroz - Tipo 1 Tío Nico" value={f.nombre} onChange={(e) => u({ nombre: e.target.value })} />
      {L("Marca (opcional)")}
      <input className="inp" value={f.marca || ""} onChange={(e) => u({ marca: e.target.value })} />
      {L("Categoría")}
      <select className="inp" value={nb ? "__new" : f.bloque} onChange={(e) => {
        const v = e.target.value;
        if (v === "__new") setNb(true);
        else { setNb(false); u({ bloque: v, frecuencia: d.bls.find((b) => b.clave === v)?.frecuencia || "Mensual", subcategoria: "" }); }
      }}>
        {d.bls.map((b) => <option key={b.clave} value={b.clave}>{b.emoji} {b.nombre}</option>)}
        <option value="__new">+ Crear nueva...</option>
      </select>
      {nb && (
        <div className="cd mt-2 grid gap-2 p-2.5">
          <div className="flex flex-wrap gap-1.5">{EMO.map((e) => <button key={e} className={te === e ? "chip-on" : "chip"} onClick={() => setTe(e)}>{e}</button>)}</div>
          <div className="flex gap-2">
            <input className="inp" placeholder="Nombre de la nueva categoría" value={tb} onChange={(e) => setTb(e.target.value)} />
            <button className="btn" disabled={!tb.trim()} onClick={mkB}>Crear</button>
          </div>
        </div>
      )}
      {L("Subcategoría")}
      <select className="inp" value={ns ? "__new" : f.subcategoria || subs[0] || ""} onChange={(e) => {
        const v = e.target.value;
        if (v === "__new") setNs(true); else { setNs(false); u({ subcategoria: v }); }
      }}>
        {subs.map((s) => <option key={s} value={s}>{s}</option>)}
        <option value="__new">+ Crear nueva...</option>
      </select>
      {ns && (
        <div className="mt-2 flex gap-2">
          <input className="inp" placeholder="Nombre de la nueva subcategoría" value={ts} onChange={(e) => setTs(e.target.value)} />
          <button className="btn" disabled={!ts.trim()} onClick={mkS}>Crear</button>
        </div>
      )}
      {L("Precio unitario en Gs.")}
      <input className="inp" inputMode="numeric" placeholder="0" value={pr} onChange={(e) => setPr(e.target.value)} />
      {L("Frecuencia")}
      <select className="inp" value={f.frecuencia} onChange={(e) => u({ frecuencia: e.target.value })}>{FREQ.map((x) => <option key={x}>{x}</option>)}</select>
      {L("Observaciones / notas")}
      <input className="inp" placeholder="Ej. tratar de comprar del abasto" value={f.observacion || ""} onChange={(e) => u({ observacion: e.target.value })} />
      <div className="mt-4 flex gap-2">
        <button className="btn2 flex-1" onClick={close}>Cancelar</button>
        <button className="btn flex-1" onClick={save}>{p ? "Guardar cambios" : "Agregar producto"}</button>
      </div>
      {p && !dl && <button className="mt-3 w-full py-1 text-sm text-red-600" onClick={() => setDl(true)}>Eliminar producto</button>}
      {p && dl && (
        <div className="mt-3 rounded-xl border border-red-600 p-3 text-center">
          <div className="mb-2 text-sm">¿Eliminar <b>{p.nombre}</b> del catálogo?</div>
          <div className="flex gap-2">
            <button className="btn2 flex-1" onClick={() => setDl(false)}>No</button>
            <button className="btn flex-1 !bg-red-600" onClick={() => { d.upd(p.id, { eliminado: true, seleccionado: false, en_carrito: false }); close(); }}>Sí, eliminar</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ───────── Pestaña 1: Catálogo ───────── */
function Catalogo({ d, go }: { d: D; go: () => void }) {
  const [q, setQ] = useState(""), [fl, setFl] = useState("T"), [op, setOp] = useState<Record<string, boolean>>({});
  const [pe, setPe] = useState<string | null>(null), [ed, setEd] = useState<string | null>(null);
  const all = Object.values(d.ps).filter((p) => !p.eliminado);
  const t = q.trim().toLowerCase();
  const ok = (p: P) => {
    if (t && !`${p.nombre} ${p.marca} ${p.observacion} ${p.subcategoria}`.toLowerCase().includes(t)) return false;
    if (fl === "M") return p.frecuencia === "Mensual";
    if (fl === "S") return p.frecuencia === "Semanal";
    if (fl === "B") return p.bloque === "B";
    if (fl === "X") return p.seleccionado;
    if (fl === "P") return !p.precio;
    return true;
  };
  const sel = all.filter((p) => p.seleccionado);
  const est = sel.reduce((a, p) => a + p.cantidad * p.precio, 0);
  const force = !!t || fl !== "T";
  const chips: [string, string][] = [["T", "Todos"], ["M", "Mensual"], ["S", "Semanal"], ["B", "Bebé"], ["X", `Seleccionados (${sel.length})`], ["P", "Sin precio"]];
  return (
    <div>
      <div className="sticky top-0 z-20 bg-slate-50 px-3 pb-2 pt-3 dark:bg-slate-900">
        <input className="inp" type="search" placeholder="🔎 Buscar producto…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">{chips.map(([k, l]) => <button key={k} className={fl === k ? "chip-on" : "chip"} onClick={() => setFl(k)}>{l}</button>)}</div>
        <div className="mt-1 flex items-center justify-between text-sm">
          <span className="mu">{sel.length} seleccionados · Estimado <b className="text-slate-900 dark:text-slate-100">{fmt(est)}</b></span>
          <span className={d.sv === 1 ? "animate-pulse font-bold text-emerald-600" : d.sv === 2 ? "font-bold text-emerald-600" : "mu"}>
            {d.sv === 1 ? "Guardando…" : d.sv === 2 ? "✓ Guardado" : "✓ Cambios guardados"}
          </span>
        </div>
        <button className="btn mt-2 w-full" onClick={go}>Guardar y ver lista →</button>
      </div>
      <div className="grid gap-3 px-3 pb-28">
        {d.bls.map((b) => {
          const L = all.filter((p) => p.bloque === b.clave && ok(p));
          if (!L.length) return null;
          const open = force || op[b.clave];
          const subs = Array.from(new Set(L.map((p) => p.subcategoria)));
          return (
            <div key={b.clave} className="cd overflow-hidden">
              <button className="flex w-full items-center gap-2 px-3 py-3 text-left" onClick={() => setOp((o) => ({ ...o, [b.clave]: !o[b.clave] }))}>
                <span className="text-xl">{b.emoji}</span>
                <span className="flex-1"><b>{b.nombre}</b><span className="mu text-sm"> · {b.frecuencia}</span></span>
                <span className="mu text-sm">{L.filter((p) => p.seleccionado).length}/{L.length}</span>
                <span className="mu">{open ? "▾" : "▸"}</span>
              </button>
              {open && subs.map((s) => (
                <div key={s}>
                  <div className="mu bg-slate-50 px-3 py-1 text-xs font-bold uppercase dark:bg-slate-900">{s}</div>
                  {L.filter((p) => p.subcategoria === s).map((p) => (
                    <div key={p.id} className="flex items-start gap-3 border-t border-slate-200 px-3 py-2.5 dark:border-slate-700">
                      <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 accent-emerald-600" checked={p.seleccionado}
                        onChange={(e) => d.upd(p.id, { seleccionado: e.target.checked, cantidad: e.target.checked && !p.cantidad ? 1 : p.cantidad, en_carrito: false })} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-1">
                          <div className="flex-1 leading-snug"><span className="font-semibold text-slate-900 dark:text-slate-100">{p.nombre}</span>{p.marca && <span className="ml-1 text-xs font-medium text-slate-500 dark:text-slate-400">· {p.marca}</span>}</div>
                          <button className="btn2 shrink-0 !px-2.5 !py-0.5" aria-label="Editar producto" onClick={() => setEd(p.id)}><MoreVertical size={18} /></button>
                        </div>
                        <button className={`mt-1 rounded-full border px-2.5 py-0.5 text-[13px] ${p.precio ? "border-slate-300 dark:border-slate-600" : "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"}`} onClick={() => setPe(p.id)}>
                          {p.precio ? fmt(p.precio) + " ✎" : "Agregar precio ✎"}
                        </button>
                        {p.observacion && <span className="bdg ml-1">{p.observacion}</span>}
                      </div>
                      <div className="flex w-28 shrink-0 items-center justify-between">
                        <button className="sb flex items-center justify-center" onClick={() => d.upd(p.id, { cantidad: Math.max(0, p.cantidad - 1), seleccionado: p.cantidad - 1 > 0 ? p.seleccionado : false })}><Minus size={16} /></button>
                        <span className="w-8 text-center font-semibold">{p.cantidad}</span>
                        <button className="sb flex items-center justify-center" onClick={() => d.upd(p.id, { cantidad: p.cantidad + 1, seleccionado: true })}><Plus size={16} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <button className="btn fixed right-4 z-20 !rounded-full shadow-lg" style={{ bottom: "calc(76px + env(safe-area-inset-bottom))" }} onClick={() => setEd("new")}>+ Nuevo producto</button>
      {pe && d.ps[pe] && <PriceModal p={d.ps[pe]} close={() => setPe(null)} save={(n) => { d.upd(pe, pricePatch(d.ps[pe], n)); setPe(null); }} />}
      {ed && <EditModal key={ed} p={ed === "new" ? null : d.ps[ed]} d={d} close={() => setEd(null)} />}
    </div>
  );
}

/* ───────── Pestaña 2: Modo Súper ───────── */
function SwipeRow({ children, onTap, onRemove }: { children: ReactNode; onTap: () => void; onRemove: () => void }) {
  const [x, setX] = useState(0), [drag, setDrag] = useState(false);
  const st = useRef({ x0: 0, y0: 0, base: 0, h: false, moved: false });
  return (
    <div className="relative overflow-hidden border-t border-slate-200 dark:border-slate-700">
      <button className="absolute inset-y-0 right-0 flex w-[88px] items-center justify-center bg-red-600 font-semibold text-white" onClick={onRemove}>Quitar</button>
      <div
        className="relative bg-white dark:bg-slate-800"
        style={{ transform: `translateX(${x}px)`, transition: drag ? "none" : "transform .2s", touchAction: "pan-y" }}
        onTouchStart={(e) => { const t = e.touches[0]; st.current = { x0: t.clientX, y0: t.clientY, base: x, h: false, moved: false }; }}
        onTouchMove={(e) => {
          const t = e.touches[0], s = st.current, dx = t.clientX - s.x0, dy = t.clientY - s.y0;
          if (!s.h && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { s.h = true; setDrag(true); }
          if (s.h) { s.moved = true; setX(Math.max(-88, Math.min(0, s.base + dx))); }
        }}
        onTouchEnd={() => { setDrag(false); if (st.current.h) setX((v) => (v < -44 ? -88 : 0)); }}
        onClick={() => { if (st.current.moved) { st.current.moved = false; return; } if (x < 0) setX(0); else onTap(); }}
      >
        {children}
      </div>
    </div>
  );
}

let WK: any = null;
let WANT = false;

function Super({ d }: { d: D }) {
  const [pe, setPe] = useState<string | null>(null), [fin, setFin] = useState(false), [done, setDone] = useState(true);
  const [sq, setSq] = useState(""), [qn, setQn] = useState(""), [qp, setQp] = useState(""), [qb, setQb] = useState("D");
  const [be, setBe] = useState(false), [bv, setBv] = useState(""), [bud, setBud] = useState(0), [wl, setWl] = useState(WANT);
  const [undo, setUndo] = useState<{ id: string; prev: Partial<P> } | null>(null);
  const ut = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quitar = (p: P) => {
    d.upd(p.id, { seleccionado: false, en_carrito: false });
    setUndo({ id: p.id, prev: { seleccionado: true, cantidad: p.cantidad, en_carrito: p.en_carrito } });
    if (ut.current) clearTimeout(ut.current);
    ut.current = setTimeout(() => setUndo(null), 5000);
  };
  useEffect(() => { try { setBud(parseInt(localStorage.getItem("compras_presupuesto") || "0") || 0); } catch {} }, []);
  useEffect(() => {
    const f = async () => { if (document.visibilityState === "visible" && WANT) { try { WK = await (navigator as any).wakeLock.request("screen"); } catch {} } };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  const saveBud = (n: number) => { setBud(n); try { localStorage.setItem("compras_presupuesto", String(n)); } catch {} };
  const tl = sq.trim().toLowerCase();
  const all = Object.values(d.ps).filter((p) => p.seleccionado && !p.eliminado);
  const view = all
    .filter((p) => !tl || `${p.nombre} ${p.marca}`.toLowerCase().includes(tl))
    .sort((a, b) => rank(a.bloque) - rank(b.bloque) || a.subcategoria.localeCompare(b.subcategoria) || a.nombre.localeCompare(b.nombre));
  const pend = view.filter((p) => !p.en_carrito), cart = view.filter((p) => p.en_carrito);
  const inCart = all.filter((p) => p.en_carrito);
  const est = all.reduce((a, p) => a + p.cantidad * p.precio, 0);
  const real = inCart.reduce((a, p) => a + p.cantidad * p.precio, 0);
  const ratio = bud > 0 ? real / bud : 0;
  const col = bud > 0 ? (real > bud ? "#dc2626" : ratio > 0.8 ? "#f59e0b" : "#059669") : "#059669";
  const pct = bud > 0 ? Math.min(100, ratio * 100) : all.length ? (inCart.length / all.length) * 100 : 0;
  const blk = (c: string) => d.bls.find((b) => b.clave === c);
  const addQ = () => {
    const n = qn.trim();
    if (!n) return;
    d.add({ nombre: n, bloque: qb, subcategoria: "Extras del súper", frecuencia: "Ocasional", precio: num(qp), cantidad: 1, seleccionado: true });
    setQn(""); setQp("");
  };
  const finish = async () => {
    await d.saveHi(est, real, inCart.map((p) => ({ id: p.id, q: p.cantidad, p: p.precio })));
    const m: Record<string, Partial<P>> = {};
    inCart.forEach((p) => { m[p.id] = { seleccionado: false, en_carrito: false, cantidad: 0 }; });
    await d.updMany(m);
    setFin(false);
  };
  const toggleWl = async () => {
    if (WANT) { WANT = false; try { await WK?.release(); } catch {} WK = null; setWl(false); return; }
    try { WK = await (navigator as any).wakeLock.request("screen"); WANT = true; setWl(true); } catch { WANT = false; setWl(false); }
  };
  const Row = (p: P, isCart: boolean) => (
    <SwipeRow key={p.id} onTap={() => d.upd(p.id, { en_carrito: !isCart })} onRemove={() => quitar(p)}>
      <div className="flex items-center gap-3 px-3 py-3">
        <input type="checkbox" className="pointer-events-none h-7 w-7 shrink-0 accent-emerald-600" checked={isCart} readOnly />
        <div className={`min-w-0 flex-1 ${isCart ? "opacity-55" : ""}`}>
          <div className="leading-snug">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{p.nombre}</span>
            {p.marca && <span className="ml-1 text-xs font-medium text-slate-500 dark:text-slate-400">· {p.marca}</span>}
          </div>
          <div className="mu text-sm">{p.cantidad} unid. · {p.precio ? <>Subtotal: <b className="font-semibold">{fmt(p.cantidad * p.precio)}</b></> : "sin precio"}</div>
          {p.observacion && <span className="bdg">{p.observacion}</span>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <button aria-label="Quitar de la lista" className="mu -mt-1 h-6 w-6 text-lg leading-none" onClick={(e) => { e.stopPropagation(); quitar(p); }}>×</button>
          <button className={`rounded-xl px-2.5 py-2 text-sm font-semibold ${p.precio ? "bg-slate-200 dark:bg-slate-700" : "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"}`}
            onClick={(e) => { e.stopPropagation(); setPe(p.id); }}>
            {p.precio ? fmt(p.precio) + " c/u ✎" : "Poner c/u ✎"}
          </button>
        </div>
      </div>
    </SwipeRow>
  );
  let last = "";
  return (
    <div>
      <div className="sticky top-0 z-20 bg-slate-50 px-3 pb-3 pt-3 dark:bg-slate-900">
        <div className="flex justify-between text-sm">
          <b>{inCart.length}/{all.length} en el carrito</b>
          <span className={d.live ? "text-emerald-600" : "mu"}>{d.live ? "● Sincronizado en vivo" : "○ Sin conexión en vivo"}</span>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className="h-full transition-all" style={{ width: pct + "%", background: col }} /></div>
        <div className="mu mt-2 flex justify-between text-sm">
          <span>Estimado: <b className="text-slate-900 dark:text-slate-100">{fmt(est)}</b></span>
          <span>En carrito: <b style={{ color: col }}>{fmt(real)}</b></span>
        </div>
        <button className="mt-1 text-sm" style={{ color: col }} onClick={() => { setBv(bud ? String(bud) : ""); setBe(true); }}>
          {bud > 0 ? `Presupuesto: ${fmt(bud)}${real > bud ? " · ¡te pasaste!" : ratio > 0.8 ? " · cerca del tope" : ""} ✎` : "+ Definir presupuesto tope"}
        </button>
        {bud > 0 && est > bud && real <= bud && <div className="text-xs text-amber-500">El estimado ya supera el presupuesto.</div>}
      </div>
      <div className="grid gap-3 px-3" style={{ paddingBottom: 120 }}>
        <div className="cd grid gap-2 p-3">
          <div className="text-sm font-semibold">+ Agregar olvido o producto extra</div>
          <div className="flex gap-2">
            <input className="inp flex-[2]" placeholder="Producto" value={qn} onChange={(e) => setQn(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addQ()} />
            <input className="inp flex-1" inputMode="numeric" placeholder="Gs." value={qp} onChange={(e) => setQp(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addQ()} />
          </div>
          <div className="flex gap-2">
            <select className="inp" value={qb} onChange={(e) => setQb(e.target.value)}>{d.bls.map((b) => <option key={b.clave} value={b.clave}>{b.emoji} {b.nombre}</option>)}</select>
            <button className="btn" disabled={!qn.trim()} onClick={addQ}>Agregar</button>
          </div>
        </div>
        <input className="inp" type="search" placeholder="🔎 Buscar en mi lista…" value={sq} onChange={(e) => setSq(e.target.value)} />
        {!all.length && <div className="cd mu p-6 text-center">No hay productos seleccionados.<br />Armá tu lista en Catálogo o agregá uno arriba.</div>}
        {pend.length > 0 && (
          <div className="cd overflow-hidden">
            {pend.map((p) => {
              const hd = p.bloque !== last; last = p.bloque;
              const b = blk(p.bloque);
              return (
                <div key={p.id}>
                  {hd && <div className="bg-slate-50 px-3 py-1.5 text-xs font-bold uppercase dark:bg-slate-900" style={{ color: b?.color }}>{b?.emoji} {b?.nombre}</div>}
                  {Row(p, false)}
                </div>
              );
            })}
          </div>
        )}
        {cart.length > 0 && (
          <div className="cd overflow-hidden">
            <button className="flex w-full justify-between px-3 py-3 font-semibold" onClick={() => setDone(!done)}><span>Ya en el carrito ({cart.length}/{all.length})</span><span>{done ? "▾" : "▸"}</span></button>
            {done && cart.map((p) => Row(p, true))}
          </div>
        )}
        <div className="cd grid gap-2 p-3">
          {"wakeLock" in (typeof navigator !== "undefined" ? navigator : {}) ? (
            <button className={wl ? "btn" : "btn2"} onClick={toggleWl}>{wl ? "☀️ Pantalla encendida (tocá para soltar)" : "Mantener pantalla encendida"}</button>
          ) : <div className="mu text-center text-xs">Este navegador no permite mantener la pantalla encendida.</div>}
          {all.length > 0 && <button className="btn" disabled={!inCart.length} onClick={() => setFin(true)}>✅ Finalizar compra · {fmt(real)}</button>}
        </div>
      </div>
      {pe && d.ps[pe] && <PriceModal p={d.ps[pe]} close={() => setPe(null)} save={(n) => { d.upd(pe, pricePatch(d.ps[pe], n)); setPe(null); }} />}
      {undo && (
        <div className="fixed inset-x-3 z-40 mx-auto flex max-w-xl items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg" style={{ bottom: "calc(76px + env(safe-area-inset-bottom))" }}>
          <span>Producto quitado</span>
          <button className="font-bold text-emerald-400" onClick={() => { d.upd(undo.id, undo.prev); setUndo(null); }}>Deshacer</button>
        </div>
      )}
      {be && (
        <Modal close={() => setBe(false)}>
          <div className="mb-3 font-bold">Presupuesto tope</div>
          <input className="inp" autoFocus inputMode="numeric" placeholder="Ej. 800000" value={bv} onChange={(e) => setBv(e.target.value)} />
          <div className="mt-4 flex gap-2">
            <button className="btn2 flex-1" onClick={() => { saveBud(0); setBe(false); }}>Quitar</button>
            <button className="btn flex-1" onClick={() => { saveBud(num(bv)); setBe(false); }}>Guardar</button>
          </div>
        </Modal>
      )}
      {fin && (
        <Modal close={() => setFin(false)}>
          <div className="mb-2 text-lg font-bold">¿Finalizar la compra?</div>
          <div className="mu">Estimado: {fmt(est)}<br />Real en carrito: <b className="text-slate-900 dark:text-slate-100">{fmt(real)}</b><br />{all.length - inCart.length > 0 ? `${all.length - inCart.length} producto(s) sin marcar quedan en la lista.` : ""}</div>
          <div className="mt-4 flex gap-2"><button className="btn2 flex-1" onClick={() => setFin(false)}>Volver</button><button className="btn flex-1" onClick={finish}>Guardar en historial</button></div>
        </Modal>
      )}
    </div>
  );
}

/* ───────── Pestaña 3: Plantillas e Historial ───────── */
function Plantillas({ d }: { d: D }) {
  const [nm, setNm] = useState("");
  const sel = Object.values(d.ps).filter((p) => p.seleccionado && !p.eliminado);
  const estOf = (it: { id: string; q: number }[]) => it.reduce((a, x) => a + (d.ps[x.id] ? x.q * d.ps[x.id].precio : 0), 0);
  const apply = (items: { id: string; q: number }[]) => {
    const S: Record<string, number> = {};
    items.forEach((x) => { S[x.id] = x.q; });
    const m: Record<string, Partial<P>> = {};
    Object.values(d.ps).forEach((p) => {
      if (p.eliminado) return;
      if (S[p.id] != null) m[p.id] = { seleccionado: true, cantidad: S[p.id] || 1, en_carrito: false };
      else if (p.seleccionado) m[p.id] = { seleccionado: false, en_carrito: false };
    });
    d.updMany(m);
  };
  const dt = (s: string) => new Date(s).toLocaleDateString("es-PY", { day: "numeric", month: "short", year: "numeric" });
  return (
    <div className="grid gap-5 px-3 pb-6 pt-4">
      <div className="text-xl font-bold">Plantillas</div>
      <div className="cd p-3">
        <div className="mu mb-2 text-sm">Guardar la selección actual ({sel.length} productos)</div>
        <div className="flex gap-2">
          <input className="inp" placeholder="Ej. Compra Mensual Base" value={nm} onChange={(e) => setNm(e.target.value)} />
          <button className="btn" disabled={!nm.trim() || !sel.length} onClick={() => { d.savePl(nm.trim(), sel.map((p) => ({ id: p.id, q: p.cantidad || 1 }))); setNm(""); }}>Guardar</button>
        </div>
      </div>
      {!d.pls.length && <div className="mu text-center text-sm">Todavía no guardaste plantillas.</div>}
      {d.pls.map((t) => (
        <div key={t.id} className="cd flex items-center gap-2 p-3">
          <div className="flex-1"><b>{t.nombre}</b><div className="mu text-sm">{t.items.length} productos · {fmt(estOf(t.items))}</div></div>
          <button className="btn2" aria-label="Borrar plantilla" onClick={() => d.delPl(t.id)}><Trash2 size={18} /></button>
          <button className="btn" onClick={() => apply(t.items)}>Cargar</button>
        </div>
      ))}
      <div className="mt-2 text-xl font-bold">Historial de compras</div>
      {!d.his.length && <div className="mu text-center text-sm">Las compras finalizadas aparecerán acá.</div>}
      {d.his.map((e) => {
        const df = e.real - e.estimado;
        return (
          <div key={e.id} className="cd p-3">
            <div className="flex justify-between"><b>{dt(e.fecha)}</b><span className="mu text-sm">{e.items.length} productos</span></div>
            <div className="mu mt-1 text-sm">Estimado {fmt(e.estimado)} · Real <b className="text-slate-900 dark:text-slate-100">{fmt(e.real)}</b></div>
            <div className={`text-sm ${df > 0 ? "text-red-500" : "text-emerald-600"}`}>{df === 0 ? "Igual a lo estimado" : `${df > 0 ? "+" : "−"}${fmt(Math.abs(df))} ${df > 0 ? "sobre" : "bajo"} lo estimado`}</div>
            <button className="btn2 mt-2 w-full" onClick={() => apply(e.items.map((x) => ({ id: x.id, q: x.q })))}>🔁 Repetir compra</button>
          </div>
        );
      })}
    </div>
  );
}

/* ───────── Pestaña 4: Resumen y Ajustes ───────── */
function Resumen({ d }: { d: D }) {
  const [mode, setMode] = useState<"L" | "H">("L"), [cp, setCp] = useState(false);
  const all = Object.values(d.ps).filter((p) => !p.eliminado);
  const T: Record<string, number> = {};
  if (mode === "L") all.forEach((p) => { if (p.seleccionado) T[p.bloque] = (T[p.bloque] || 0) + p.cantidad * p.precio; });
  else d.his.forEach((h) => h.items.forEach((x) => { const b = d.ps[x.id]?.bloque || "D"; T[b] = (T[b] || 0) + x.q * x.p; }));
  const tot = Object.values(T).reduce((a, b) => a + b, 0);
  const up = all.filter((p) => p.precio_anterior > 0 && p.precio > p.precio_anterior)
    .map((p) => ({ ...p, pc: Math.round((p.precio / p.precio_anterior - 1) * 100) })).sort((a, b) => b.pc - a.pc);
  const url = typeof window !== "undefined" ? window.location.origin : "";
  return (
    <div className="grid gap-4 px-3 pb-6 pt-4">
      <div className="text-xl font-bold">Resumen</div>
      <div className="flex gap-2">
        <button className={mode === "L" ? "chip-on" : "chip"} onClick={() => setMode("L")}>Lista actual</button>
        <button className={mode === "H" ? "chip-on" : "chip"} onClick={() => setMode("H")}>Compras pasadas</button>
      </div>
      <div className="cd p-4">
        <div className="mu text-sm">{mode === "L" ? "Estimado de la lista" : "Gastado en el historial"}</div>
        <div className="text-2xl font-bold">{fmt(tot)}</div>
        <div className="mt-3 grid gap-3">
          {tot === 0 ? <div className="mu text-sm">Sin datos todavía.</div> : d.bls.filter((b) => T[b.clave] > 0).sort((a, b) => T[b.clave] - T[a.clave]).map((b) => (
            <div key={b.clave}>
              <div className="flex justify-between text-sm"><span>{b.emoji} {b.nombre}</span><span><b>{fmt(T[b.clave])}</b> <span className="mu">{Math.round((T[b.clave] / tot) * 100)}%</span></span></div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className="h-full" style={{ width: (T[b.clave] / tot) * 100 + "%", background: b.color }} /></div>
            </div>
          ))}
        </div>
      </div>
      <div className="cd p-4">
        <div className="mb-2 font-bold">📈 Subieron de precio</div>
        {!up.length ? <div className="mu text-sm">Ningún producto subió desde la última actualización.</div> : up.map((p) => (
          <div key={p.id} className="flex justify-between border-t border-slate-200 py-1.5 text-sm dark:border-slate-700">
            <span className="flex-1 pr-2">{p.nombre}</span>
            <span className="text-right text-red-500">{fmt(p.precio_anterior)} → {fmt(p.precio)} (+{p.pc}%)</span>
          </div>
        ))}
      </div>
      <div className="cd p-4">
        <div className="mb-1 font-bold">🔗 Conexión en vivo</div>
        <div className={`text-sm ${d.live ? "text-emerald-600" : "mu"}`}>{d.live ? "● Conectado: los cambios se ven al instante en todos los celulares." : "○ Sin conexión en vivo. Revisá las variables de entorno y el SQL de Supabase."}</div>
        <div className="mu mt-2 text-sm">Los dos celulares abren la misma dirección de la app y comparten la misma lista.</div>
        <div className="mt-3 flex gap-2">
          <a className="btn flex-1" href={"https://wa.me/?text=" + encodeURIComponent("Nuestra lista de compras en vivo 🛒 " + url)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
          <button className="btn2 flex-1" onClick={() => { try { navigator.clipboard.writeText(url); setCp(true); setTimeout(() => setCp(false), 2000); } catch {} }}>{cp ? "¡Copiado!" : "Copiar link"}</button>
        </div>
      </div>
    </div>
  );
}

/* ───────── App ───────── */
export default function Page() {
  const d = useData();
  const [tab, setTab] = useState<"c" | "s" | "p" | "r">("c");
  const n = Object.values(d.ps).filter((p) => p.seleccionado && !p.eliminado).length;
  const tabs: [typeof tab, ReactNode, string][] = [
    ["c", <ClipboardList key="c" size={22} />, "Catálogo"],
    ["s", <ShoppingCart key="s" size={22} />, "Súper"],
    ["p", <Bookmark key="p" size={22} />, "Plantillas"],
    ["r", <BarChart3 key="r" size={22} />, "Resumen"],
  ];
  if (!SB_OK)
    return (
      <div className="mx-auto max-w-xl p-6">
        <div className="cd p-5">
          <div className="mb-2 text-lg font-bold">Falta conectar Supabase</div>
          <p className="mu text-sm">Definí <code>NEXT_PUBLIC_SUPABASE_URL</code> y <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> en <code>.env.local</code> (y en Vercel → Settings → Environment Variables) y volvé a desplegar.</p>
        </div>
      </div>
    );
  if (!d.ready) return <div className="mu p-10 text-center">Cargando lista…</div>;
  return (
    <div className="mx-auto max-w-xl" style={{ paddingBottom: 84 }}>
      {d.err && (
        <div className="m-3 flex items-center justify-between rounded-xl bg-red-100 px-3 py-2 text-sm text-red-900">
          <span>Error: {d.err}</span><button onClick={() => d.setErr("")}>✕</button>
        </div>
      )}
      {tab === "c" && <Catalogo d={d} go={() => setTab("s")} />}
      {tab === "s" && <Super d={d} />}
      {tab === "p" && <Plantillas d={d} />}
      {tab === "r" && <Resumen d={d} />}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="mx-auto flex max-w-xl">
          {tabs.map(([k, ic, l]) => (
            <button key={k} className={`relative flex flex-1 flex-col items-center gap-0.5 py-2 text-xs ${tab === k ? "font-bold text-emerald-600" : "mu"}`} onClick={() => setTab(k)}>
              {ic}{l}
              {k === "s" && n > 0 && <span className="absolute right-[22%] top-1 rounded-full bg-emerald-600 px-1.5 text-[10px] text-white">{n}</span>}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
