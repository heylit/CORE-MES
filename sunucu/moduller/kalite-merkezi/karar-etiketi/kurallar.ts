import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';

export interface DegisenSatir { bakiyeId: number; lotNo: string; konumKod: string; reddedilenKayitId: number | null }

// Reddi duran hatalı lotun kâğıdı hatalı parça etiketidir (Basılacaklar ile aynı ayrım); lot birden çok yerde dursa da etiketi tektir: kaydın etiketidir.
export function kararinEtiketleri(satirlar: readonly DegisenSatir[], once: readonly KararEtiketi[] = []): KararEtiketi[] {
  const sonuc = new Map(once.map((e) => [`${e.tur}:${String(e.id)}`, e]));
  for (const s of satirlar) {
    const e: KararEtiketi = s.reddedilenKayitId !== null ? { tur: 'hatali-parca', id: s.reddedilenKayitId, ad: s.lotNo } : { tur: 'kalite-durum', id: s.bakiyeId, ad: `${s.lotNo} ${s.konumKod}` };
    sonuc.set(`${e.tur}:${String(e.id)}`, e);
  }
  return [...sonuc.values()];
}
