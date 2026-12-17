import type { ChampFormulaire as ChampFormDef } from "@/types";

interface ChampFormulaireProps {
  champ: ChampFormDef;
  valeur: string | boolean | undefined;
  onChange: (v: string | boolean) => void;
  required?: boolean;
}

export default function ChampFormulaire({ champ, valeur, onChange, required = false }: ChampFormulaireProps) {
  if (champ.type === "select") {
    return (
      <div>
        <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4 }}>{champ.label}{required && <span aria-hidden="true" style={{ color: "#B91C1C" }}> *</span>}</label>
        <select required={required} aria-required={required} value={(valeur as string) || ""} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Sélectionner…</option>
          {champ.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    );
  }
  if (champ.type === "bool") {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "3px 0" }}>
        <span style={{ fontSize: 12, fontWeight: 500 }}>{champ.label}</span>
        <button
          onClick={() => onChange(!valeur)}
          aria-pressed={!!valeur}
          style={{ width: 40, height: 22, borderRadius: 11, background: valeur ? "#1E3A5F" : "#D8D5C8", border: "none", cursor: "pointer", position: "relative", transition: "background .2s" }}
        >
          <span style={{ position: "absolute", top: 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", transition: "transform .2s", transform: valeur ? "translateX(20px)" : "translateX(2px)" }} />
        </button>
      </div>
    );
  }
  if (champ.type === "datetime") {
    return (
      <div>
        <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4 }}>{champ.label}{required && <span aria-hidden="true" style={{ color: "#B91C1C" }}> *</span>}</label>
        <input required={required} aria-required={required} type="datetime-local" value={(valeur as string) || ""} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  if (champ.type === "adresse") {
    return (
      <div>
        <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, fontWeight: 500, marginBottom: 4 }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#1E3A5F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
          {champ.label}{required && <span aria-hidden="true" style={{ color: "#B91C1C" }}> *</span>}
          <span style={{ fontSize: 10, color: "#6B6A60", fontWeight: 400 }}>· visible sur la carte</span>
        </label>
        <input required={required} aria-required={required} type="text" placeholder={champ.placeholder || ""} value={(valeur as string) || ""} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  return (
    <div>
      <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4 }}>{champ.label}{required && <span aria-hidden="true" style={{ color: "#B91C1C" }}> *</span>}</label>
      <input required={required} aria-required={required} type="text" placeholder={champ.placeholder || ""} value={(valeur as string) || ""} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
