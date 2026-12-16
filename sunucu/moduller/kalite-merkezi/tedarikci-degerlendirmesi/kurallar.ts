import type { KmTedarikciDurumu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import type { TdDurumu, TdFirmaDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';

// TDK-1: değerlendirme kaydı olmayan firmada durum Kalite Merkezi tedarikçi kaydının "Onay durumu"ndan okunur (236 a). Eski dört değer
// yeni listede aynı anlamla vardır; puan ve sonraki değerlendirme tarihi bu kaynakta yoktur (null).
const ESKI_DURUMDAN: Readonly<Record<KmTedarikciDurumu, TdDurumu>> = {
  'Onaylı': 'onayli',
  'Şartlı onaylı': 'sartli_onayli',
  'Aday': 'aday',
  'Askıda': 'askida',
};

export function kaliteKaydindanDurum(eski: KmTedarikciDurumu): TdFirmaDurumu {
  return { durum: ESKI_DURUMDAN[eski], kaynak: 'kalite_kaydi', ilkPuan: null, anlikPuan: null, sonrakiDegerlendirme: null };
}

// TDK-2: liste satırı. Durumu olmayan firmada durum, kaynak, puan ve tarih null ("Değerlendirme yok"); sıfır uydurulmaz.
export function listeSatiri(f: { id: number; kod: string | null; ad: string }, d: TdFirmaDurumu | null): TdListeSatiri {
  return {
    id: f.id, kod: f.kod, ad: f.ad, durum: d?.durum ?? null, kaynak: d?.kaynak ?? null, ilkPuan: d?.ilkPuan ?? null, anlikPuan: d?.anlikPuan ?? null,
    sonrakiDegerlendirme: d?.sonrakiDegerlendirme ?? null,
  };
}
