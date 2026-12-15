import type { KmTedarikciDurumu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { TdCevap, TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import type { TdDurumu, TdFirmaDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { TD_SORULAR, tdPuanla, tdSonuc, type TdPuan } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';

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

export const TD_ILETILERI = {
  firma: 'Firma aktif bir tedarikçi değil.',
  acikVar: 'Bu firmanın açık bir değerlendirmesi var.',
  degerlendirmeYok: 'Değerlendirme bulunamadı.',
  kapali: 'Onaya gönderilmiş ya da onaylanmış değerlendirmenin cevabı değişmez.',
  belgeYok: 'Belge bu değerlendirmeye yüklenmemiş.',
} as const;

// TDK-3 (TL.002): cevap ret nedeni; yoksa null. U/D seçilemeyen soruda U/D, gerekçesiz U/D, belge sorusunda dosyasız ya da bitişsiz
// Evet reddedilir. Belge yalnız belge sorusunda, bitiş yalnız belgeyle yazılır.
export function cevapReddi(c: TdCevap): string | null {
  const soru = TD_SORULAR.find((s) => s.no === c.soruNo);
  if (soru === undefined) return `${c.soruNo}: böyle bir soru yok.`;
  if (c.cevap === 'ud' && soru.udOlmaz === true) return `${c.soruNo}: bu soruda U/D seçilemez.`;
  if (c.cevap === 'ud' && c.gerekce === null) return `${c.soruNo}: U/D için gerekçe yazın.`;
  if (soru.belge !== true && (c.belgeKimligi !== null || c.gecerlilikBitis !== null)) return `${c.soruNo}: bu soruda belge istenmez.`;
  if (soru.belge === true && c.cevap === 'evet' && (c.belgeKimligi === null || c.gecerlilikBitis === null)) {
    return `${c.soruNo}: Evet için belge ve geçerlilik bitişi gerekir.`;
  }
  if (c.belgeKimligi === null && c.gecerlilikBitis !== null) return `${c.soruNo}: geçerlilik bitişi belgeyle yazılır.`;
  return null;
}

// TDK-4: puan TL.002 hesabıdır (paylaşılan, ekranla aynı); `bugun` tesis günüdür (belge bitişi için).
export function puanla(cevaplar: readonly Pick<TdCevap, 'soruNo' | 'cevap' | 'gecerlilikBitis'>[], bugun: string): TdPuan {
  return tdPuanla(new Map(cevaplar.map((c) => [c.soruNo, { cevap: c.cevap, gecerlilikBitis: c.gecerlilikBitis }])), bugun);
}
export { tdSonuc as sonucHesapla };
