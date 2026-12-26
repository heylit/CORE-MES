import { useEffect, useRef, useState } from 'react';
import { KART_BOSLUGU_MS } from './KisiGuvencesi.tsx';

const YOKLAMA_MS = 400;
// Kişi kartı kuralı "Uyarır" iken bir başlatmanın geçiş izi bir kez yazılır: soruların her cevabı başlatmayı yeniden çağırır, kişi yine
// sorulmaz. Başlatma yazılınca, vazgeçilince (açık soru ve süren sorgu kalmayınca) ya da iş değişince sıradaki başlatma yeni iz yazar.
export function useBaslatmaIzi(pencereAcik: boolean, mesgul: () => boolean) {
  const iz = useRef<{ is: string; an: number } | null>(null);
  const [bekliyor, bekliyorYaz] = useState(false);
  const mesgulRef = useRef(mesgul);
  mesgulRef.current = mesgul;
  const sil = () => { iz.current = null; bekliyorYaz(false); };
  useEffect(() => {
    if (!bekliyor || pencereAcik) return undefined;
    const t = setInterval(() => { if (!mesgulRef.current()) sil(); }, YOKLAMA_MS);
    return () => { clearInterval(t); };
  }, [bekliyor, pencereAcik]);
  return {
    yazildi: (is: string) => { iz.current = { is, an: Date.now() }; bekliyorYaz(true); },
    gecerli: (is: string): boolean => iz.current !== null && iz.current.is === is && Date.now() - iz.current.an < KART_BOSLUGU_MS,
    sil,
  };
}
