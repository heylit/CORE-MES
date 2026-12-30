import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';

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

// Girişte reddedilen kısım stoktan çıkar; kırmızı duran satır kararını bekleyen hatalıdır. Etiketi "RED" yazar, karar verilmeden basılmaz.
export const girisinSatirlari = <S extends { kaliteDurumu: KaliteDurumu }>(satirlar: readonly S[]): S[] => satirlar.filter((s) => s.kaliteDurumu !== 'red');
