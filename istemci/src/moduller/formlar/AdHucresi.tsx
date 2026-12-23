// Form listelerinin ad hücresi: ad ve altında kısa satırlar. Telefonda kartın başlığı budur; numara da burada yazar.
export function AdHucresi({ ad, alt }: { ad: string; alt: readonly (string | null)[] }) {
  return (
    <div className="tc-frm-ad">
      <strong>{ad}</strong>
      {alt.filter((m): m is string => m !== null && m !== '').map((m) => <small key={m} className="tc-frm-alt-yazi">{m}</small>)}
    </div>
  );
}
