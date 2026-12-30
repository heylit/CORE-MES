import type { Db } from '#cekirdek/db.ts';
import { siparisDepoCikislari } from '../../sevkiyat/disari.ts';
import { sevkEdilecekKalemler } from '../../siparisler/disari.ts';
import { malzemeyiIsteyenEmirler } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { kullanilabilirStatu } from './rezerve.ts';
import { hamIhtiyaclari } from './verilen.ts';

// 5666: yeni açılacak emrin güvenebileceği stok. Kullanılabilir (statüsüz, başka işe ayrılmamış) stoktan iki söz daha düşülür: öteki açık ve taslak
// emirlerin henüz ayrılmamış ihtiyacı ile onaylı siparişlerin "stoktan" kaleminin sevk edilmemiş kalanı. Böylece iki sipariş aynı stoğa güvenmez.
export interface YeniIsSerbesti { serbest: number; bekleyen: number }
export interface StoktanKalem { satirId: number; malzemeNo: number; miktar: number }
const SINIRSIZ = 10n ** 15n;

// Kilit almaz; aynı anda açılan siparişleri çağıran sıraya sokar. haricEmirler: iptal edilecek ya da çağıranın kendi emri. ekKalemler: henüz onaylanmamış siparişin stoktan kalemleri.
export async function yeniIseSerbest(
  db: Db, malzemeNolari: readonly number[], g: { haricEmirler?: readonly number[]; ekKalemler?: readonly StoktanKalem[] },
): Promise<Map<number, YeniIsSerbesti>> {
  const nolar = [...new Set(malzemeNolari)].sort((a, b) => a - b);
  if (nolar.length === 0) return new Map();
  const emirler = (await malzemeyiIsteyenEmirler(db, nolar)).filter((e) => g.haricEmirler?.includes(e.id) !== true);
  const taslak = new Set(emirler.filter((e) => e.taslak).map((e) => e.id));
  const bekleyen = new Map<number, bigint>();
  const ekle = (m: number, n: bigint): void => { if (n > 0n) bekleyen.set(m, (bekleyen.get(m) ?? 0n) + n); };
  if (emirler.length > 0) {
    for (const x of await hamIhtiyaclari(db, emirler.map((e) => e.id))) {
      // Taslağa ayrılan, kullanılabilir stoktan düşülmez (yalnız açık emrinki düşülür); ihtiyacının tamamı burada sayılır.
      if (nolar.includes(x.malzemeId)) ekle(x.malzemeId, taslak.has(x.emirId) ? x.istenen : x.istenen - x.ayrilan);
    }
  }
  const kalemler = new Map((g.ekKalemler ?? []).map((k) => [k.satirId, { malzemeNo: k.malzemeNo, miktar: k.miktar }]));
  for (const k of await sevkEdilecekKalemler(db)) if (k.karsilama === 'stok') kalemler.set(k.siparisSatiriId, { malzemeNo: k.malzemeNo, miktar: Number(k.miktar) });
  const ilgili = [...kalemler].filter(([, k]) => nolar.includes(k.malzemeNo));
  const cikan = new Map<number, number>();
  for (const c of ilgili.length === 0 ? [] : await siparisDepoCikislari(db, ilgili.map(([id]) => id), [])) {
    if (c.satisSiparisSatiriId !== null) cikan.set(c.satisSiparisSatiriId, (cikan.get(c.satisSiparisSatiriId) ?? 0) + Number(c.adet));
  }
  for (const [id, k] of ilgili) ekle(k.malzemeNo, binde(Math.max(0, k.miktar - (cikan.get(id) ?? 0)).toFixed(3)));
  const sonuc = new Map<number, YeniIsSerbesti>();
  for (const m of nolar) {
    const eldeki = await kullanilabilirStatu(db, m, null, null, SINIRSIZ);
    const b = bekleyen.get(m) ?? 0n;
    const kalan = (eldeki > 0n ? eldeki : 0n) - b;
    sonuc.set(m, { serbest: Number(bindenMetin(kalan > 0n ? kalan : 0n)), bekleyen: Number(bindenMetin(b)) });
  }
  return sonuc;
}
