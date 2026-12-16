import type { Kalite, TeslimDurumu } from '#paylasilan/sozlesme/satin-alma.ts';
import { DEGERLENDIRME_NOTU_SINIRI, SIPARIS_OLCUTLERI, SIPARIS_OLCUT_AGIRLIKLARI, type SiparisOlcutleri } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';

// 4509: teslim alınan siparişin elle değerlendirmesi. Saf kurallar; tarih parametreyle gelir.

export const DEGERLENDIRME_ILETILERI = {
  notGerekli: 'Uygun değil işaretlenen ölçüt varsa not yazılır.',
  notUzun: `Not en çok ${DEGERLENDIRME_NOTU_SINIRI} karakterdir.`,
  iptal: 'İptal edilen sipariş değerlendirilmez.',
  teslimYok: 'Teslim alınmamış sipariş değerlendirilmez.',
  yok: 'Sipariş bulunamadı.',
  silinemez: 'Değerlendirilmiş sipariş silinemez; önce değerlendirmesi olan siparişi kararda bırakın.',
} as const;

// Puan Uygun ölçütlerin ağırlık toplamıdır (0-100); hepsi Uygun değilse 0 (değerlendirilmiştir, null değil).
export function siparisPuani(o: SiparisOlcutleri): number {
  return SIPARIS_OLCUTLERI.reduce((t, k) => t + (o[k] ? SIPARIS_OLCUT_AGIRLIKLARI[k] : 0), 0);
}

export function degerlendirmeReddi(o: SiparisOlcutleri, notlar: string): string | null {
  if (notlar.length > DEGERLENDIRME_NOTU_SINIRI) return DEGERLENDIRME_ILETILERI.notUzun;
  if (SIPARIS_OLCUTLERI.some((k) => !o[k]) && notlar.trim() === '') return DEGERLENDIRME_ILETILERI.notGerekli;
  return null;
}

// Değerlendirme yalnız göçten sonra açılan (beklenir), iptal edilmemiş, henüz değerlendirilmemiş siparişte beklenir: teslim tamamsa ya da
// kalanı kapatılmış ve en az bir teslim varsa. Kısmi teslimde beklenmez.
export function degerlendirmeBekliyorMu(s: {
  beklenir: boolean; iptal: boolean; degerlendirildi: boolean; teslimDurumu: TeslimDurumu; kapatildi: boolean;
}): boolean {
  if (!s.beklenir || s.iptal || s.degerlendirildi) return false;
  if (s.teslimDurumu === 'tamam') return true;
  return s.kapatildi && s.teslimDurumu === 'kismi';
}

// Öneri: pencere dolu gelir, son karar elle. Termin ya da teslim yoksa öneri yok.
export function terminOnerisi(sonTeslim: string | null, termin: string | null): boolean | null {
  if (sonTeslim === null || termin === null) return null;
  return sonTeslim <= termin;
}
export function kaliteOnerisi(kalite: Kalite | null): boolean | null {
  return kalite === null ? null : kalite === 'sorunsuz';
}

// Dönem başı: bugünden ay kadar geri (ay sonu taşarsa ayın son günü). 'YYYY-MM-DD'.
export function donemBasi(bugun: string, ay: number): string {
  const [y, m, g] = bugun.split('-').map(Number) as [number, number, number];
  const toplam = y * 12 + (m - 1) - ay;
  const yy = Math.floor(toplam / 12);
  const mm = toplam - yy * 12 + 1;
  const sonGun = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${String(yy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(Math.min(g, sonGun)).padStart(2, '0')}`;
}

// Tedarikçinin anlık puanı: dönemdeki değerlendirmelerin ham ortalaması (yuvarlama yok) ve sayısı; değerlendirme yoksa null.
export function anlikPuan(kayitlar: readonly { puan: number; gun: string }[], bugun: string, ay: number): { puan: number; siparisSayisi: number } | null {
  const bas = donemBasi(bugun, ay);
  const icerde = kayitlar.filter((k) => k.gun > bas && k.gun <= bugun);
  if (icerde.length === 0) return null;
  return { puan: icerde.reduce((t, k) => t + k.puan, 0) / icerde.length, siparisSayisi: icerde.length };
}
