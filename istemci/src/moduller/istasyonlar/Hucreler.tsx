// Seçim değişince hemen kaydedilir.
export function SecimHucresi({ etiket, deger, secenekler, kaydet, disabled, bos }: {
  etiket: string; disabled?: boolean; deger: string; secenekler: readonly { deger: string; baslik: string }[]; kaydet: (d: string) => void; bos?: string;
}) {
  return (
    <select
      className="tc-alan-kutu tc-ist-hucre"
      aria-label={etiket}
      value={deger}
      disabled={disabled}
      onChange={(o) => { if (o.target.value !== deger) kaydet(o.target.value); }}
    >
      {bos !== undefined && <option value="">{bos}</option>}
      {secenekler.map((s) => <option key={s.deger} value={s.deger}>{s.baslik}</option>)}
    </select>
  );
}

export function SatirHatasi({ ileti }: { ileti: string | undefined }) {
  if (!ileti) return null;
  return <p className="tc-ist-hata tc-ist-satir-hata" role="alert">{ileti}</p>;
}
