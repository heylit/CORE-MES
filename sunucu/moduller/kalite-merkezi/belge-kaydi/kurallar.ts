import type { KmBelgeKipi, KmFaiIcerigi, KmFaiSecimi, KmRaporSatiri, KmUygunlukIcerigi } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { OZEL_PROSES_BELGESI, emreBagliOzelProses } from '#paylasilan/fai-raporu.ts';
import { eskiRevizyonlar } from '../kurallar.ts';

export const BELGE_ILETILERI = {
  emirYok: 'Üretim emri bulunamadı.',
  belgeYok: 'Belge bulunamadı.',
  olcuYok: 'Bu parçanın balonlanmış resmi yok; belge çıkarılamaz.',
  olcumYok: 'Bu emirde ölçüm yok; ölçüm raporu çıkarılamaz.',
  ilkParcaYok: 'Bu emirde onaylanmış ilk parçanın ölçümü yok; FAI çıkarılamaz.',
  sevkYok: 'Bu emrin sevk kaydı yok; uygunluk belgesi sevkiyat işi açılınca çıkar.',
  degisti: 'Rapor açıldıktan sonra ölçümler ya da bekleyenler değişti. Rapor yenilendi, bakıp yeniden çıkarın.',
  neden: 'Karar bekleyen varken belge çıkarmak için neden yazın.',
  durdur: 'Emrin karar bekleyeni varken belge çıkarılamaz.',
} as const;

// Emirde ölçülmüş resimler, ölçüldükleri revizyonla; ölçülmemiş güncel resim de girer (ölçüleri "ölçülmedi" görünsün). Çizimin bir revizyonu
// ölçülmüşse ölçülmemiş öteki revizyonu girmez.
export function raporResimleri<T extends { id: number; merkezBelgeId: number; ozet: string; aktif: boolean; olculdu: boolean }>(resimler: readonly T[]): T[] {
  const eski = eskiRevizyonlar(resimler);
  const olculen = new Set(resimler.filter((r) => r.olculdu).map((r) => r.merkezBelgeId));
  return resimler.filter((r) => r.olculdu || (r.aktif && !eski.has(r.id) && !olculen.has(r.merkezBelgeId)));
}

export const FAI_BELGE_TURLERI = ['Malzeme sertifikası', OZEL_PROSES_BELGESI, 'Uygunluk sertifikası (CoC)', 'Test raporu'] as const;

export const raporSayilari = (satirlar: readonly Pick<KmRaporSatiri, 'son' | 'oncekiDisi'>[]): { olculmemis: number; sinirDisi: number; oncekiDisi: number } => ({
  olculmemis: satirlar.filter((s) => s.son === null).length, sinirDisi: satirlar.filter((s) => s.son?.uygun === false).length,
  oncekiDisi: satirlar.filter((s) => s.oncekiDisi > 0).length,
});

// Emrin altındaki, ona birleşmemiş ve iptal edilmemiş kollar: ölçümleri bu rapora girmez.
export function ayriRaporlananKollar(aile: readonly { id: number; ustId: number | null; iptal: boolean }[], emirId: number, raporda: readonly number[]): number[] {
  const alti = new Set([emirId]);
  for (let once = 0; once !== alti.size;) {
    once = alti.size;
    for (const u of aile) if (u.ustId !== null && alti.has(u.ustId)) alti.add(u.id);
  }
  return aile.filter((u) => alti.has(u.id) && !u.iptal && !raporda.includes(u.id)).map((u) => u.id).sort((a, b) => a - b);
}

// Hazırlık değişikliğinin raporu değişiklikten sonraki parçayı gösterir: adımın son onayı esastır.
export const sonOnayMi = (neden: KmFaiSecimi['faiNedeni'] | undefined): boolean => neden === 'proses' || neden === 'tedarikci' || neden === 'takim' || neden === 'uzun-ara';

// İlk onaylı ilk parça esastır; onda ölçülmemiş (ya da ölçümü düşürülmüş) balon sonraki onaylı ilk parçadan tamamlanır. Son onay istenince
// yalnız adımların esas onayı okunur: onda ölçülmemiş balon eski onaydan dolmaz, "Ölçülmedi" kalır. Seri ölçümü FAI'ye girmez.
export function ilkParcaninOlcumleri<T extends { balonId: number; kararId: number; esas: boolean; tamamlar: boolean; dustu: boolean }>(olcumler: readonly T[], sonOnay: boolean): Map<number, T> {
  const secilen = new Map<number, T>();
  for (const o of olcumler) {
    const onceki = secilen.get(o.balonId);
    if (o.dustu || !(sonOnay ? o.esas : o.tamamlar)) continue;
    if (onceki === undefined || (sonOnay ? o.kararId > onceki.kararId : o.kararId < onceki.kararId)) secilen.set(o.balonId, o);
  }
  return secilen;
}

// Uygunluk belgesinin boş kalacak yerleri; sevke bağlı olanlar (irsaliye, sipariş) sevk seçilince ekranda söylenir.
export function uygunlukEksikleri(f: Pick<KmUygunlukIcerigi, 'revizyon' | 'lotlar'>, kendiRaporuVar: boolean): string[] {
  return [f.revizyon === null ? 'Parçanın revizyonu emirde yok' : '', f.lotlar.length === 0 ? 'Üretim lotu yok' : '', !kendiRaporuVar ? 'Bu emre ölçüm raporu ya da FAI çıkarılmamış' : ''].filter(Boolean);
}

// Formlarda boş kalacak yerler. Belgeyi durdurmaz; çıkarmadan önce sayılır ve belgeyle saklanır.
export function faiEksikleri(f: Omit<KmFaiIcerigi, 'eksikler'>, bugun: string): string[] {
  const l: string[] = [];
  if (f.lotlar.length === 0) l.push('Form 1: üretim lotu yok');
  if (f.siparisNo === null) l.push('Form 1: müşteri siparişi bağlı değil');
  if (f.rapor.satirlar.some((s) => s.revizyon === null)) l.push('Form 1: resmin revizyonu yok');
  if (f.malzemeler.length === 0) l.push('Form 2: emre malzeme lotu çıkılmamış');
  for (const m of f.malzemeler) if (m.sertifikaNo === null && m.belgeler.length === 0) l.push(`Form 2: ${m.kod}${m.lotNo === null ? '' : ` ${m.lotNo}`} malzeme sertifikası yok`);
  if (f.lotsuzMalzeme > 0) l.push(`Form 2: ${String(f.lotsuzMalzeme)} malzeme çıkışının lotu yok`);
  if (f.ozelProsesler.length > 0 && !emreBagliOzelProses(f)) l.push('Form 2: özel proses sertifikası yok');
  for (const b of f.belgeler) if (b.gecerlilik !== null && b.gecerlilik < bugun) l.push(`Form 2: ${b.no} belgesinin geçerliliği bitmiş`);
  if (f.rapor.olculmemis > 0) l.push(`Form 3: ${String(f.rapor.olculmemis)} ölçü ilk parçada ölçülmemiş`);
  if (f.rapor.sinirDisi > 0) l.push(`Form 3: ${String(f.rapor.sinirDisi)} ölçü uygun değil`);
  return l;
}

export function cikarmaEngeli(bekleyen: readonly string[], kip: KmBelgeKipi, neden: string | null): 'neden' | 'durdur' | null {
  if (bekleyen.length === 0 || kip === 'gec') return null;
  if (kip === 'durdur') return 'durdur';
  return neden === null ? 'neden' : null;
}
