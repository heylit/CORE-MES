import { operasyonunTipi } from '../kurallar/cekirdek/ym-tipleri.ts';
import type { KatalogKarti } from '../tipler.ts';
import type { Taslak } from './durum.ts';

// 4352: Reçete ve Rota'nın "YM kartı oluştur" düğmesi Malzeme Ekle'yi `?tur=yarimamul&ad&mamul&op&donus` ile açar.
// Dönüş yalnız uygulama içi Reçete ve Rota adresidir: yol parçaları yalnız küçük harf, rakam ve tire, böylece başka site ("//",
// "http:"), üst klasör ("..") ya da ters bölü yolda geçemez.
const ROTA_ADRESI = /^\/recete-rota(?:\/[a-z0-9-]+)*(?:\?[^#\s]*)?$/;
export const rotayaDonus = (donus: string | null): string | null => (donus !== null && ROTA_ADRESI.test(donus) ? donus : null);
export const donusAdresi = (donus: string, kod: string): string => `${donus}${donus.includes('?') ? '&' : '?'}ciktiKod=${encodeURIComponent(kod)}`;

// Önden doldurma yalnız yarı mamul taslağında; kullanıcı her alanı değiştirebilir. Ürünün kartı katalogdaysa adı, teknik resmi, revizyonu ve
// müşteri numarası oradan gelir, kart yoksa ad adresten; boş değer alanı doldurmaz. Yarı mamulün kart adı resim ve revizyonu da
// taşıdığından ondan parça adı alınır. Parça tipi adımın operasyon kodundan (`op`) gelir; ayarda gizlenmiş tip seçilmez. Ad sınırını (200) sunucu denetler; uzun ad kayıtta alan iletisiyle döner.
export function ymOnDolgu(d: Taslak, arama: URLSearchParams, kartlar: readonly KatalogKarti[], tipler: readonly string[]): void {
  if (d.tur !== 'yarimamul') return;
  const mamul = arama.get('mamul')?.trim() ?? '';
  const urun = mamul === '' ? undefined : kartlar.find((k) => k.kayit.com.kod === mamul)?.kayit;
  const g = (urun?.g ?? {}) as Record<string, unknown>;
  const ad = (urun?.tur === 'yarimamul' ? g['ad'] : urun?.com.ad) || arama.get('ad');
  const tip = operasyonunTipi(arama.get('op') ?? '');
  const degerler = { ad, tip: tip !== null && tipler.includes(tip) ? tip : null, mamul, resim: g['resim'], rev: g['rev'], musteri: g['musteri'] };
  d.g = { ...d.g, ...Object.fromEntries(Object.entries(degerler).map(([k, v]) => [k, String(v ?? '').trim()]).filter(([, v]) => v !== '')) };
}
