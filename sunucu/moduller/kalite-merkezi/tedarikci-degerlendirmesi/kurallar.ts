import type { KmTedarikciDurumu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { TdCevap, TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import type { TdDurumu, TdFirmaDurumu, TdMuafiyetTuru } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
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
  bosVar: 'Boş soru varken onaya gönderilemez.',
  onayBeklemiyor: 'Değerlendirme onay beklemiyor.',
  dortGoz: 'Değerlendirmeyi yapan ya da onaya gönderen onaylayamaz.',
  muafiyetBitis: 'EYDEP muafiyetinde geçerlilik bitişi zorunludur ve bugünden önce olamaz.',
  muafiyetBitisFazla: 'Geçerlilik bitişi yalnız EYDEP muafiyetinde yazılır.',
  muafiyetAcik: 'Bu firmanın karar bekleyen bir muafiyet önerisi var.',
  muafiyetYok: 'Muafiyet önerisi bulunamadı.',
  muafiyetKapali: 'Muafiyet önerisi karara bağlanmış.',
  muafiyetDortGoz: 'Muafiyeti öneren karar veremez.',
  kanitYok: 'Kanıt dosyası bu firmaya yüklenmemiş.',
  listedenCikarildi: 'Firma listeden çıkarılmış; önce yönetici yeniden açmalı.',
  zatenBoyle: 'Firma zaten bu durumda.',
  yenidenAcilamaz: 'Yalnız listeden çıkarılan firma yeniden açılır.',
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

// TDK-5 (karar 4513 madde 4): ay ekleme ay sonuna sabitlenir (31.08 + 18 ay = şubat sonu; taşma yok).
export function ayEkle(gun: string, ay: number): string {
  const [y, a, g] = gun.split('-').map(Number) as [number, number, number];
  const toplam = y * 12 + (a - 1) + ay;
  const yeniYil = Math.floor(toplam / 12);
  const yeniAy = (toplam % 12) + 1;
  const ayinSonu = new Date(Date.UTC(yeniYil, yeniAy, 0)).getUTCDate();
  return `${String(yeniYil).padStart(4, '0')}-${String(yeniAy).padStart(2, '0')}-${String(Math.min(g, ayinSonu)).padStart(2, '0')}`;
}
export function gunEkle(gun: string, n: number): string {
  return new Date(Date.parse(`${gun}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

// TDK-6: onayda sonuç ve tarihler. Onaylı +18 ay, Şartlı onaylı +12 ay ve DF 30 gün; Uygun değil tarihsiz.
export function onayKarari(puan: number, kaliteRiskli: boolean, bugun: string): {
  sonuc: 'onayli' | 'sartli_onayli' | 'uygun_degil'; sonraki: string | null; dfBitis: string | null;
} {
  const sonuc = tdSonuc(puan, kaliteRiskli)!;
  if (sonuc === 'onayli') return { sonuc, sonraki: ayEkle(bugun, 18), dfBitis: null };
  if (sonuc === 'sartli_onayli') return { sonuc, sonraki: ayEkle(bugun, 12), dfBitis: gunEkle(bugun, 30) };
  return { sonuc, sonraki: null, dfBitis: null };
}

// TDK-7 (4511 a, Risk 6): değerlendiren (cevap yazan her kişi ve onaya gönderen) onaylayamaz; yönetici dahil.
export const dortGozReddi = (onaylayanId: number, gonderenId: number | null, yazanlar: readonly number[]): boolean =>
  onaylayanId === gonderenId || yazanlar.includes(onaylayanId);

// TDK-8 (D3): değerlendirme tablosunda durum satırı olan firmada durum oradan okunur; olmayanda eski Kalite kaydından (geri düşme D6'da
// kalkar). İlk puan son onaylanan değerlendirmenin puanıdır; anlık puan 4509 ile gelir (null).
export function tablodanDurum(d: { durum: string; sonraki: string | null }, ilkPuan: number | null): TdFirmaDurumu {
  return { durum: d.durum as TdDurumu, kaynak: 'degerlendirme', ilkPuan, anlikPuan: null, sonrakiDegerlendirme: d.sonraki };
}

// TDK-9 (D4): muafiyet önerisi ret nedeni; yoksa null. EYDEP bitişsiz ya da geçmiş bitişle önerilmez; öteki türlerde bitiş yazılmaz.
export function muafiyetReddi(tur: TdMuafiyetTuru, bitis: string | null, bugun: string): string | null {
  if (tur === 'eydep') return bitis === null || bitis < bugun ? TD_ILETILERI.muafiyetBitis : null;
  return bitis === null ? null : TD_ILETILERI.muafiyetBitisFazla;
}

// TDK-10 (KURGU madde 5, Ay sonu satırı): onaylanan muafiyette sonraki değerlendirme. EYDEP kendi bitişi, kurum tarihsiz; müşteri
// yönlendirmeli Onaylı gibi +18 ay (VARSAYIM, kartta).
export function muafiyetSonrakisi(tur: TdMuafiyetTuru, bitis: string | null, bugun: string): string | null {
  if (tur === 'eydep') return bitis;
  if (tur === 'kurum') return null;
  return ayEkle(bugun, 18);
}

// TDK-11 (D4): elle durum geçişi ret nedeni; yoksa null. Askıya alma ve listeden çıkarma listeden çıkarılmış firmada yapılmaz (önce
// yeniden açma); aynı duruma yeniden geçilmez. Yeniden açma yalnız listeden çıkarılandan Aday'a.
export type ElleGecis = 'askiya_al' | 'listeden_cikar' | 'yeniden_ac';
export function elleGecisReddi(gecis: ElleGecis, simdiki: TdDurumu | null): string | null {
  if (gecis === 'yeniden_ac') return simdiki === 'listeden_cikarildi' ? null : TD_ILETILERI.yenidenAcilamaz;
  const hedef: TdDurumu = gecis === 'askiya_al' ? 'askida' : 'listeden_cikarildi';
  if (simdiki === hedef) return TD_ILETILERI.zatenBoyle;
  if (simdiki === 'listeden_cikarildi') return TD_ILETILERI.listedenCikarildi;
  return null;
}
export const ELLE_HEDEF: Readonly<Record<ElleGecis, TdDurumu>> = { askiya_al: 'askida', listeden_cikar: 'listeden_cikarildi', yeniden_ac: 'aday' };
