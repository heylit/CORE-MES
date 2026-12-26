import { useEffect, useState } from 'react';

export const TUS_KILIDI_MS = 900;
export const DUZELT_KILIDI_MS = 500;
// Tuşun işi değişince kısa süre basılmaz: hızlı ikinci dokunuş önceki tuş içindir, sayım ya da başka işe kayıt yazmaz. Anahtar tuşun
// eylemini ve ekrandaki işi birlikte taşır. Kilit yeni yazıyla aynı çizimde kurulur; arada basılabilen kare yoktur.
// basta: tuş, basılan başka bir düğmenin yerine yeni çizildi; ilk çizimi de kilitlidir.
export function useTusKilidi(anahtar: string, ms = TUS_KILIDI_MS, basta = false): boolean {
  const [d, yaz] = useState({ anahtar, kilitli: basta });
  if (d.anahtar !== anahtar) yaz({ anahtar, kilitli: true });
  useEffect(() => {
    if (!d.kilitli) return undefined;
    const z = setTimeout(() => { yaz((e) => (e === d ? { ...e, kilitli: false } : e)); }, ms);
    return () => { clearTimeout(z); };
  }, [d, ms]);
  return d.kilitli || d.anahtar !== anahtar;
}
