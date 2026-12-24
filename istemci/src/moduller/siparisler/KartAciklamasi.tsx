import type { SecilenKart } from './MalzemeSecici.tsx';

// Kalemin kartındaki açıklamalar kendi sütununda, salt okunur; kartsız kalemde ne olacağı kısa yazılır, uzunu üstüne gelince okunur.
export function KartAciklamasi({ kart, kartsiz }: { kart: SecilenKart | null; kartsiz: string }) {
  if (kart === null) return <span className="tc-spk-aciklama" title={kartsiz}>Kartsız kalem</span>;
  const metin = kart.aciklamalar.join(' · ');
  return <span className="tc-spk-aciklama" title={metin === '' ? undefined : metin}>{metin === '' ? '—' : metin}</span>;
}
