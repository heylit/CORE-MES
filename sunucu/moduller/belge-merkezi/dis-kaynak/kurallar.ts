// 4886 D4b: mevzuat ve standart kaydının saf kuralları; veritabanı ve saat yok.
import type { Islem } from '#paylasilan/islemler.ts';
import { DIS_KAYNAK_TURLERI, type DisKaynakTuru } from '#paylasilan/sozlesme/dis-kaynak-sabitleri.ts';

export const ILETILER = {
  yok: 'Kayıt bulunamadı.',
  bolumYok: 'Bölüm bulunamadı.',
  numaraDolu: 'Bu numara aynı türde başka bir kayıtta var.',
  kaldirildi: 'Kayıt kaldırıldı; değiştirilmez.',
  gelecek: 'Kontrol tarihi bugünden sonra olamaz.',
  oncekinden: 'Kontrol tarihi son kontrolden önce olamaz.',
  neDegisti: 'Ne değiştiğini yazın.',
  etkiYok: 'Değerlendirilecek değişiklik yok; sayfayı yenileyin.',
} as const;

// 5357: müşteri şartnamesini projeleri okuyabilen ve kaydı hazırlayan görür; öteki türler herkese açıktır. Liste, tek kayıt, arama ve takip günleri bu kümeyi kullanır.
export function gorulenTurler(islemler: readonly Islem[]): readonly DisKaynakTuru[] {
  const hepsi = islemler.includes('projeler.oku') || islemler.includes('belge-merkezi.yonetim-yaz');
  return hepsi ? DIS_KAYNAK_TURLERI : DIS_KAYNAK_TURLERI.filter((t) => t !== 'musteri-sartnamesi');
}

// Ayın son günü taşmaz: 31 Ocak + 1 ay, şubatın son günüdür.
export function ayEkle(gun: string, ay: number): string {
  const [y, a, g] = gun.split('-').map(Number) as [number, number, number];
  const sonGun = new Date(Date.UTC(y, a + ay, 0)).getUTCDate();
  return new Date(Date.UTC(y, a - 1 + ay, Math.min(g, sonGun))).toISOString().slice(0, 10);
}

export interface Takip { aralikAy: number | null; sonKontrol: string | null; kayitGunu: string; kaldirildi: boolean }
// Hiç bakılmamış kayıtta süre kayıt gününden sayılır. Aralık yoksa gün de yoktur; uydurulmaz.
export const sonrakiKontrol = (t: Takip): string | null => (t.kaldirildi || t.aralikAy === null ? null : ayEkle(t.sonKontrol ?? t.kayitGunu, t.aralikAy));
export const kontrolGecti = (sonraki: string | null, bugun: string): boolean => sonraki !== null && sonraki < bugun;

export function kontrolReddi(k: { sonuc: 'ayni' | 'degismis'; tarih: string; aciklama: string | null }, sonKontrol: string | null, bugun: string): { ileti: string; alan: 'tarih' | 'aciklama' } | null {
  if (k.tarih > bugun) return { ileti: ILETILER.gelecek, alan: 'tarih' };
  if (sonKontrol !== null && k.tarih < sonKontrol) return { ileti: ILETILER.oncekinden, alan: 'tarih' };
  return k.sonuc === 'degismis' && k.aciklama === null ? { ileti: ILETILER.neDegisti, alan: 'aciklama' } : null;
}
