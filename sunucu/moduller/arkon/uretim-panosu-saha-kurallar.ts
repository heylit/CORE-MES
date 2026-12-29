import type { PanoIsi, SahaBolumu } from '#paylasilan/sozlesme/uretim-panosu.ts';
import type { IsKatilimi, IsKullanimi } from '../uretim-emirleri/disari.ts';
import type { AndakiVardiya } from '../vardiya/disari.ts';
import { araliklariBirlestir, kesisimDakika } from './kurallar.ts';

// 5338: Üretim > Canlı'nın saf kuralları: kim hangi işte ve makinede, sayım ne zamandır yok. Bilinmeyen makine ya da kişi uydurulmaz.

/* ---------------- Sayım gecikti ---------------- */
const SAYIMSIZ_DK = 90;
// Uzun çevrimde bir çevrim ve payı beklenir.
const CEVRIM_PAYI = 1.25;
export interface SayimsizGirdisi {
  // Süren çalışmanın başladığı an: duraklatılıp yeni devam eden ya da yeni başlayan iş eski sayımıyla uyarılmaz.
  baslama: string; sonSayim: string | null; ayarDk: number | null; cevrimDk: number | null;
  planliDuruslar: readonly { bas: number; bit: number }[]; simdi: number;
}
// Uyarı varsa sayımsız sürenin başı, yoksa null. Planlı duruş süresi sayılmaz; sınır dakikası uyarıya girer.
export function sayimsizBeri(g: SayimsizGirdisi): string | null {
  const bas = Math.max(Date.parse(g.baslama), g.sonSayim === null ? 0 : Date.parse(g.sonSayim));
  const cevrim = g.cevrimDk ?? 0;
  const esik = Math.max(SAYIMSIZ_DK, cevrim * CEVRIM_PAYI, g.sonSayim === null ? (g.ayarDk ?? 0) + cevrim : 0);
  const durus = araliklariBirlestir(g.planliDuruslar).reduce((t, d) => t + kesisimDakika([d], bas, g.simdi), 0);
  return (g.simdi - bas) / 60_000 - durus >= esik ? new Date(bas).toISOString() : null;
}

/* ---------------- Kim hangi işte ---------------- */
type CalisanHali = SahaBolumu['makineler'][number]['calisanHali'];
export interface IsinKisileri { kisiler: number[]; hal: CalisanHali }
export interface KisiGirdisi {
  // Kapsamdaki açık işler.
  isler: ReadonlyMap<number, Pick<PanoIsi, 'istasyonId' | 'durum'>>;
  // Kapsamdaki makine ve istasyonlar.
  makineler: ReadonlySet<number>; istasyonlar: ReadonlySet<number>;
  katilimlar: readonly IsKatilimi[]; kullanimlar: readonly IsKullanimi[];
  // Makinede şu an süren iş.
  makinedeki: ReadonlyMap<number, number>;
  vardiyalar: ReadonlyMap<number, AndakiVardiya>;
  // Bugün kapsamdaki makine ya da istasyona atananlar.
  atamalar: ReadonlyMap<number, { makineler: readonly number[]; istasyonlar: readonly number[] }>;
}
const vardiyada = (v: AndakiVardiya | undefined): boolean => v === undefined || !v.tanimli || v.suruyor;

// Süren işin kişileri açık katılımlarıdır. Duran işte katılım işle birlikte kapanır: o anda işte olanlar, vardiyaları sürdükçe o işin kişisidir.
export function isinKisileri(isEmriId: number, g: Pick<KisiGirdisi, 'isler' | 'katilimlar' | 'kullanimlar' | 'vardiyalar'>): IsinKisileri {
  const katilim = g.katilimlar.filter((k) => k.isEmriId === isEmriId);
  const acik = katilim.filter((k) => k.cikis === null).map((k) => k.kisiId);
  if (acik.length > 0) return { kisiler: [...new Set(acik)], hal: 'belli' };
  const bas = Math.min(...g.kullanimlar.filter((k) => k.isEmriId === isEmriId).map((k) => Date.parse(k.baslama)));
  // Önceki çalışmanın katılımı bu çalışmanın kişisini söylemez.
  const buCalismada = katilim.filter((k) => k.cikis !== null && (!Number.isFinite(bas) || Date.parse(k.cikis) > bas));
  if (g.isler.get(isEmriId)?.durum === 'calisiyor') return { kisiler: [], hal: buCalismada.length > 0 ? 'yok' : 'bilinmiyor' };
  const birakan = [...new Set(buCalismada.filter((k) => k.kapanis === 'emir' && vardiyada(g.vardiyalar.get(k.kisiId))).map((k) => k.kisiId))];
  return { kisiler: birakan, hal: birakan.length > 0 ? 'belli' : null };
}

// Kişinin işteki makineleri. Katılım istasyonu yazar, makineyi değil: iş birden çok makinede sürüyor ve birden çok kişi varsa yalnız kullanımı
// kendi açanın makinesi bilinir; ötekinin boş kalır.
export function kisininMakineleri(isEmriId: number, kisiId: number, kisiSayisi: number, kullanimlar: readonly IsKullanimi[]): number[] {
  const l = kullanimlar.filter((k): k is IsKullanimi & { makineId: number } => k.isEmriId === isEmriId && k.makineId !== null);
  return (l.length === 1 || kisiSayisi === 1 ? l : l.filter((k) => k.kisiId === kisiId)).map((k) => k.makineId);
}

// Makinedeki işin kişileri. Makinesi bilinmeyen biri varsa kimse o makineye yazılamaz: işin bütün kişileri "belirsiz" diye gelir.
export function makinedekiKisiler(makineId: number, isEmriId: number, g: Pick<KisiGirdisi, 'isler' | 'katilimlar' | 'kullanimlar' | 'vardiyalar'>): IsinKisileri {
  const { kisiler, hal } = isinKisileri(isEmriId, g);
  const yerleri = kisiler.map((k) => ({ k, makineler: kisininMakineleri(isEmriId, k, kisiler.length, g.kullanimlar) }));
  if (yerleri.some((y) => y.makineler.length === 0)) return { kisiler, hal: 'belirsiz' };
  const burada = yerleri.filter((y) => y.makineler.includes(makineId)).map((y) => y.k);
  // İşin kişileri belli ama hepsi öteki makinede.
  return burada.length > 0 || kisiler.length === 0 ? { kisiler: burada, hal } : { kisiler: [], hal: g.isler.get(isEmriId)?.durum === 'calisiyor' ? 'yok' : null };
}

export type KisiSatiri = Pick<SahaBolumu['kisiler'][number], 'id' | 'hal' | 'isler'>;
// Listeye giren: kapsamda açık işi olan ve bugün kapsamda atanmış kişi. Hâli yukarıdan ilk uyan. Vardiyası sürmeyen ya da molada olan kişi, açık işi
// yoksa listede yoktur. İzin yalnız "bugün yok" der, nedeni okunmaz.
export function kisiSatirlari(g: KisiGirdisi): KisiSatiri[] {
  const isler = new Map<number, SahaBolumu['kisiler'][number]['isler']>();
  const ekle = (kisiId: number, l: SahaBolumu['kisiler'][number]['isler']): void => { isler.set(kisiId, [...(isler.get(kisiId) ?? []), ...l]); };
  const kisisiz = { makineler: new Set<number>(), istasyonlar: new Set<number>() };
  for (const [isEmriId, is] of g.isler) {
    if (is.durum === 'bekliyor' || is.durum === 'tamam' || is.istasyonId === null) continue;
    const { kisiler, hal } = isinKisileri(isEmriId, g);
    const suruyor = is.durum === 'calisiyor';
    if (hal === 'bilinmiyor') {
      kisisiz.istasyonlar.add(is.istasyonId);
      for (const k of g.kullanimlar) if (k.isEmriId === isEmriId && k.makineId !== null) kisisiz.makineler.add(k.makineId);
    }
    for (const k of kisiler) {
      const makineler = kisininMakineleri(isEmriId, k, kisiler.length, g.kullanimlar)
        .filter((m) => g.makineler.has(m) && (suruyor || g.makinedeki.get(m) === undefined));
      ekle(k, (makineler.length === 0 ? [null] : makineler).map((makineId) => ({ isEmriId, makineId, istasyonId: is.istasyonId!, suruyor })));
    }
  }
  // Listede olmayan işin katılımı: istasyonu kapsamdaysa kişi iştedir, değilse yalnız başka merkezde olduğu söylenir.
  const listeDisi = g.katilimlar.filter((k) => k.cikis === null && !g.isler.has(k.isEmriId));
  for (const k of listeDisi) if (g.istasyonlar.has(k.istasyonId)) ekle(k.kisiId, []);
  const baskaYerde = new Set(listeDisi.filter((k) => !g.istasyonlar.has(k.istasyonId)).map((k) => k.kisiId));

  return [...new Set([...isler.keys(), ...g.atamalar.keys()])].flatMap((id): KisiSatiri[] => {
    const kendi = isler.get(id);
    if (kendi !== undefined) return [{ id, hal: 'iste', isler: [...kendi].sort((a, b) => Number(b.suruyor) - Number(a.suruyor)) }];
    if (baskaYerde.has(id)) return [{ id, hal: 'baska-merkez', isler: [] }];
    const v = g.vardiyalar.get(id);
    if (v !== undefined && v.tanimli && !v.suruyor) return [];
    if (v?.izinli === true) return [{ id, hal: 'bugun-yok', isler: [] }];
    if (v?.molada === true) return [];
    const yer = g.atamalar.get(id)!;
    if (yer.makineler.some((m) => kisisiz.makineler.has(m)) || yer.istasyonlar.some((i) => kisisiz.istasyonlar.has(i))) return [{ id, hal: 'bilinmiyor', isler: [] }];
    return [{ id, hal: v?.tanimli === true ? 'acik-is-yok' : 'vardiya-yok', isler: [] }];
  });
}

/* ---------------- Terminalden haber ---------------- */
const HABER_ADIMI_MS = 5 * 60_000;
// Saat aşağı yuvarlandığı için gerçek sessizlik 15 ile 20 dakika arasında yazıya döner.
const SESSIZLIK_MS = 20 * 60_000;
// Tarayıcı verisi silinen tablet yeni kimlik alır; eskisinin susması uyarı değildir.
export const HABER_OMRU_MS = 7 * 24 * 60 * 60_000;
export const haberAni = (simdi: number): Date => new Date(Math.floor(simdi / HABER_ADIMI_MS) * HABER_ADIMI_MS);

// Açık işi olan istasyonun (değeri süren vardiyasının başı) bütün terminalleri susmuşsa. Vardiya başında tablet daha açılmamıştır: sessizlik vardiyadan önce başlamaz.
// Hiç haber vermemiş istasyon yazılmaz: orada terminal kullanılmıyor olabilir.
export function sessizIstasyonlar(acikIsli: ReadonlyMap<number, number>, haberler: readonly { istasyonId: number; sonGorulme: number }[], simdi: number): number[] {
  const son = new Map<number, number>();
  for (const h of haberler) if (simdi - h.sonGorulme <= HABER_OMRU_MS) son.set(h.istasyonId, Math.max(h.sonGorulme, son.get(h.istasyonId) ?? 0));
  return [...son].filter(([id, an]) => acikIsli.has(id) && simdi - Math.max(an, acikIsli.get(id)!) >= SESSIZLIK_MS).map(([id]) => id).sort((a, b) => a - b);
}
