// 5427: hatalı parça kaliteye gider; geri verilmez, sonraki istasyona ya da başka işe geçmez. Saf; veritabanı ve saat yok.
import { HURDA_LOTU, kaliteLotu } from './uretim-lotu-kurallar.ts';

export const HATALI_EYLEMLERI = {
  'birleştirilemez': 'birleştirilir', 'gönderilemez': 'gönderilir', 'çekilemez': 'çekilir', 'alınamaz': 'alınır', 'ayrılamaz': 'ayrılır', 'bölünemez': 'bölünür', 'taşınamaz': 'taşınır', 'çıkarılamaz': 'çıkarılır', 'verilemez': 'verilir', 'değiştirilemez': 'değiştirilir',
} as const;
export type HataliEylem = keyof typeof HATALI_EYLEMLERI;

// yer: parça, ayrıldığı istasyonda mı duruyor. İstasyonsuz adımda (fason) ayrılan parça kaliteye teslim edilemez, kararını bekler.
export interface EngelHatalisi { lotNo: string; adet: number; karar: string | null; yer: 'burada' | 'istasyonsuz' | { istasyon: string } }
// yoldaki: hatalıyı da taşıyan yoldaki teslim. cikan: hatalı ayrıldıktan sonra aynı lottan ne yazıldığı; o parça hatalının kendisi olabilir.
export interface HataliEngelBilgisi { hatalilar: readonly EngelHatalisi[]; enCok: string | null; eylem: HataliEylem; yoldaki: string | null; cikan: 'sayim' | 'cikis' | null }

const KALITEYE = '"Kaliteye teslim et"e basın';
const buyuk = (m: string): string => m.charAt(0).toLocaleUpperCase('tr') + m.slice(1);
export function hataliEngeli(b: HataliEngelBilgisi): string {
  const adet = b.hatalilar.reduce((t, h) => t + h.adet, 0);
  const kararlar = new Set(b.hatalilar.map((h) => h.karar));
  const durum = !kararlar.has('red') ? 'kalite kararı bekliyor' : kararlar.size === 1 ? 'red kararı verildi' : 'kalite kararı bekliyor ya da red';
  const nerede = b.yoldaki === null ? 'Burada' : `Yoldaki teslimde (${b.yoldaki})`;
  const parcalar = [`${nerede} ${String(adet)} hatalı parça var (${b.hatalilar.map((h) => h.lotNo).join(', ')}), ${durum}.`];
  if (b.yoldaki !== null) return [...parcalar, `Önce teslimi geri çekin, sonra hatalı için ${KALITEYE}.`].join(' ');
  const burada = b.hatalilar.some((h) => h.yer === 'burada'), kalite = b.hatalilar.some((h) => h.yer === 'istasyonsuz');
  const istasyonlar = [...new Set(b.hatalilar.flatMap((h) => (typeof h.yer === 'object' ? [h.yer.istasyon] : [])))];
  const yol = [
    burada ? `hatalı için ${KALITEYE}` : null,
    istasyonlar.length > 0 ? `hatalıyı önce ${istasyonlar.join(' ve ')} istasyonuna geri gönderin, orada kaliteye teslim edin` : null,
    kalite ? 'kararı Kalite Merkezi verir' : null,
  ].filter((x) => x !== null).join('; ');
  parcalar.push(b.enCok === null ? `${buyuk(b.eylem)}; ${yol}.` : `En çok ${b.enCok} ${HATALI_EYLEMLERI[b.eylem]}; ${yol}.`);
  if (b.cikan === 'sayim') parcalar.push('Hatalılar sayımda sayılmadıysa sayımı onlarla birlikte düzeltin.');
  if (b.cikan === 'cikis') parcalar.push('Hatalı stoktan elle çıkarıldıysa önce o çıkışı geri alın.');
  return parcalar.join(' ');
}

// Hatalının kendi lotunun partisi elle hiçbir yere gitmez. Kabul edilen parça lotuna dönmüştür, burada bir şey kalmaz.
export function hataliLotEngeli(l: { lotNo: string; kaliteKarari: string | null; kayitli: boolean }): string | null {
  const hal = kaliteLotu(l.lotNo, l.kaliteKarari);
  if (hal === 'hurda') return `${l.lotNo}: ${HURDA_LOTU}`;
  if (hal !== 'kalitede' && !(hal === 'kapandi' && l.kaliteKarari === 'red')) return null;
  const durum = hal === 'kalitede' ? 'kalite kararı bekliyor' : 'red kararı verildi';
  return `${l.lotNo} hatalı parçanın lotu, ${durum}; ${l.kayitli ? `${KALITEYE}.` : 'kararı Kalite Merkezi verir.'}`;
}
