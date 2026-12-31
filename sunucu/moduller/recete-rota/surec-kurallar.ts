import type { DurumEmirleri } from '#paylasilan/sozlesme/recete-rota.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { DurumRotaRevizyonu } from '../rota/disari.ts';
import { rotaYeri, type EmirKaydi } from './kurallar.ts';

// Süreçteki malzeme (stok değildir): açık emirlerde bir adımı geçmiş, sonraki bağımlı adımı bekleyen parça; ürün ve rotadaki OP başına.
// Stok Merkezi depodaki statülü miktarı bununla karşılaştırır (4967 RT-1). Rotanın son adımının ve
// çıktı kartı yazılmış adımın çıktısı statüsüz stoktur, burada yoktur.
// tasinan: parçanın stokta durduğu malzeme ve bir adet için miktarı. Statülü stok ham maddenin biriminde tutulur (kg olabilir), miktar ise
// adettir; stok bununla çevirir.
export interface TasinanGirdi { malzemeNo: number; miktar: string }
// miktar bekleyen adettir (uretilen eksi tuketilen). Stok üretimi, tüketimi ve hurdayı ayrı ayrı birikimli yuvarlar; çeviren bu yüzden üçünü
// ayrı ister. kok: ana emir ve ondan bölünen bütün emirler (bölünme yuvarlama payı bırakır; elle verilen girdi ana emirde kalır).
export interface SurecEmri { id: number; no: string; miktar: number; uretilen: number[]; tuketilen: number[]; tasinan: TasinanGirdi; kok: { id: number; emirler: readonly number[] } }
export interface SurecSatiri { malzemeNo: number; opNo: number; miktar: number; emirler: SurecEmri[] }
// Miktarı buradan hesaplanamayan ürün ve OP'ler: alt parçalı emir (alt düğüm kökün rotasında sayılmaz,
// kökte taşınan malzeme alt parçalara göre değişir) ve dallı rota (adet çarpanla büyür, taşınan malzeme birleşmede değişir). Sıfır yazılmaz.
export type SurecBilinmeyeni = 'alt-parca' | 'dal';
// Çıktısı kart olan adımın parçası statüsüz stoktadır, süreçteki satırlara girmez; işin payı buradadır (5026). uretilen: adımın verdiği (karar
// bekleyen dahil); elde: serbest stokta sayılıp sonraki adımın henüz kullanmadığı (karar bekleyen serbestte değildir); disaridan: sonraki
// adımın bu adımın verdiğinden fazla kullandığı, yani işin yapmadığı kart. Adım bittiyse eksiğini tamamlamaz.
export interface KartUretimi { emirId: number; opNo: number; kartNo: number; uretilen: number; elde: number; disaridan: number; bitti: boolean }
// ara: karttan sonraki adımların çıktısı olarak bekleyen (statülü) parça; statü yine o karttadır.
// belirsiz: miktarı buradan hesaplanamayan işin (dallı rota, alt parçalı emir) üretmeye başladığı kartlar.
export interface KartUretimleri { satirlar: KartUretimi[]; ara: { malzemeNo: number; opNo: number; miktar: number }[]; belirsiz: Set<number> }
export interface Surec { satirlar: SurecSatiri[]; bilinmeyen: Map<string, SurecBilinmeyeni>; kartlar: KartUretimleri }
export const surecAnahtari = (malzemeNo: number, opNo: number): string => `${String(malzemeNo)}|${String(opNo)}`;

type IsEmri = EmirKaydi['isEmirleri'][number];
type RotaAdimi = Pick<DurumRotaRevizyonu['adimlar'][number], 'opNo' | 'bagimlilik' | 'dal' | 'ciktiMalzemeId'>;
export interface SurecRevizyonu { id: number; malzemeId: number; durum: DurumRotaRevizyonu['durum']; adimlar: readonly RotaAdimi[] }

const ACIK: ReadonlySet<string> = new Set(['serbest', 'uretimde']);
const EPS = 1e-6;

export function surectekiMalzeme(d: {
  kayitlar: readonly EmirKaydi[]; tasinanlar: ReadonlyMap<number, TasinanGirdi>; orders: DurumEmirleri['orders']; revizyonlar: readonly SurecRevizyonu[]; adimAdetleri: NonNullable<DurumCevabi['adimAdetleri']>;
}): Surec {
  const satir = new Map<string, SurecSatiri>();
  const bilinmeyen: Surec['bilinmeyen'] = new Map();
  const kartlar: KartUretimleri = { satirlar: [], ara: [], belirsiz: new Set() };
  const kayit = new Map(d.kayitlar.map((e) => [e.id, e]));
  const rotasi = new Map(d.revizyonlar.map((r) => [r.id, r.adimlar]));
  // Emrin adımlarının rotadaki yeri. Bölünen emrin adımı ana emirdeki aynı OP numaralı adımın yerindedir: iş emri sırası ayrıldığı
  // adımdan ya da baştan başlayabilir, OP numarası ise kopyada değişmez.
  const yerleri = new Map<number, ReadonlyMap<number, IsEmri>>();
  const yerlestir = (e: EmirKaydi, yol: readonly number[] = []): ReadonlyMap<number, IsEmri> => {
    const hazir = yerleri.get(e.id);
    if (hazir !== undefined) return hazir;
    const ana = e.kaynakRotaRevizyonId === null || e.ustEmirId === null || yol.includes(e.ustEmirId) ? undefined : kayit.get(e.ustEmirId);
    const anaYeri = ana === undefined ? null : new Map([...yerlestir(ana, [...yol, e.id])].map(([y, i]) => [i.opNo, y]));
    const m = new Map(e.isEmirleri.flatMap((i) => {
      const y = anaYeri === null ? rotaYeri(e, i.sira) : (i.tur ?? 'rota') === 'rota' ? anaYeri.get(i.opNo) ?? null : null;
      return y === null ? [] : [[y, i] as const];
    }));
    yerleri.set(e.id, m);
    return m;
  };
  const kokId = (e: EmirKaydi, yol: readonly number[] = []): number => {
    const ust = e.ustEmirId === null || yol.includes(e.ustEmirId) ? undefined : kayit.get(e.ustEmirId);
    return ust === undefined ? e.id : kokId(ust, [...yol, e.id]);
  };
  const kokEmirleri = new Map<number, number[]>();
  for (const e of d.kayitlar) { const k = kokId(e); kokEmirleri.set(k, [...(kokEmirleri.get(k) ?? []), e.id]); }
  for (const o of d.orders) {
    const e = kayit.get(o.kayitNo);
    // Üst kaydın adedi partilerindedir; aynı parça iki kez sayılmasın.
    if (e === undefined || !ACIK.has(o.status) || o.ustKayit === true) continue;
    for (const i of e.isEmirleri) {
      if (i.dugum != null && i.dugum.ad !== '0' && i.tur !== 'ek' && (i.durum === 'calisiyor' || i.durum === 'tamam')) bilinmeyen.set(surecAnahtari(i.dugum.malzemeNo, i.dugum.kaynakOpNo), 'alt-parca');
    }
    const yerler = yerlestir(e);
    const n = o.kol?.n ?? 0;
    const rotasiz = e.kaynakRotaRevizyonId === null;
    // Rotasız emrin yeri kendi sırasıdır; kolu da kendi adımlarıyla baştan sayılır.
    const ilk = rotasiz ? 1 : n + 1;
    const adimlar: readonly RotaAdimi[] | undefined = rotasiz
      ? [...e.isEmirleri].sort((a, b) => a.sira - b.sira).map((i) => ({ opNo: i.opNo, bagimlilik: 'bekleyen' as const, dal: null, ciktiMalzemeId: null })) : rotasi.get(e.kaynakRotaRevizyonId!);
    if (adimlar === undefined) continue;
    const son = rotasiz || o.kol == null ? adimlar.length : Math.min(adimlar.length, o.kol.m - 1);
    const katilir = e.birlesmeOpNo !== null && o.kol != null && !rotasiz;

    const dalli = adimlar.some((a) => a.dal !== null);
    const katli = e.isEmirleri.some((i) => i.dugum != null);
    const ciktiKarti = (opNo: number): number | null => adimlar.find((a) => a.opNo === opNo)?.ciktiMalzemeId ?? null;
    const bolunmus = o.kol != null || d.kayitlar.some((x) => x.ustEmirId === e.id && x.durum !== 'iptal');
    const kartaEkle = (opNo: number, kartNo: number, uretilen: number, tuketilen: number, ek: { kararda: number; kullanilan: number; bitti: boolean }): void => {
      if (dalli || katli) { if (uretilen > EPS) kartlar.belirsiz.add(kartNo); return; }
      // Bölünen işte sonraki adım kolların parçasını da kullanır; fazlası dışarıdan sayılmaz.
      kartlar.satirlar.push({ emirId: e.id, opNo, kartNo, uretilen, elde: Math.max(0, uretilen - ek.kararda - tuketilen), disaridan: bolunmus ? 0 : Math.max(0, ek.kullanilan - uretilen), bitti: ek.bitti });
    };
    // Çıktı kartı yazılmış adımdan sonra parça o karttır; öncesinde emrin ilk girdisi, girdisi yoksa ürünün kendisi taşınır.
    const tasinanKart = (opNo: number): number | null =>
      adimlar.slice(0, adimlar.findIndex((a) => a.opNo === opNo) + 1).findLast((a) => a.ciktiMalzemeId !== null)?.ciktiMalzemeId ?? null;
    const tasinan = (opNo: number): TasinanGirdi => {
      const cikti = tasinanKart(opNo);
      if (cikti !== null) return { malzemeNo: cikti, miktar: '1' };
      return d.tasinanlar.get(e.id) ?? { malzemeNo: e.malzemeNo, miktar: '1' };
    };
    const ekle = (opNo: number, uretilen: number, tuketilen: readonly number[] = []): void => {
      const miktar = uretilen - tuketilen.reduce((t, x) => t + x, 0);
      if (dalli) { bilinmeyen.set(surecAnahtari(e.malzemeNo, opNo), 'dal'); return; }
      if (!(miktar > EPS) || ciktiKarti(opNo) !== null) return;
      if (katli) { bilinmeyen.set(surecAnahtari(e.malzemeNo, opNo), 'alt-parca'); return; }
      if (tasinanKart(opNo) !== null) kartlar.ara.push({ malzemeNo: e.malzemeNo, opNo, miktar });
      const k = surecAnahtari(e.malzemeNo, opNo);
      const s = satir.get(k) ?? { malzemeNo: e.malzemeNo, opNo, miktar: 0, emirler: [] };
      s.miktar += miktar;
      const kendi = s.emirler.find((x) => x.id === e.id);
      const kok = kokId(e);
      if (kendi) { kendi.miktar += miktar; kendi.uretilen.push(uretilen); kendi.tuketilen.push(...tuketilen); }
      else s.emirler.push({ id: e.id, no: e.emirNo, miktar, uretilen: [uretilen], tuketilen: [...tuketilen], tasinan: tasinan(opNo), kok: { id: kok, emirler: kokEmirleri.get(kok) ?? [e.id] } });
      satir.set(k, s);
    };
    // Çıktıyı tüketen adım bağımsız olmayan ilk adımdır (bağımsız adım önceki adımın parçasını beklemez).
    // Süren adım sağlam saydığını, karar bekleyeni, reddi ve hurdayı tüketmiştir; stok ilk üçünü birlikte, hurdayı ayrı yuvarlar.
    const tuketilen = (j: number, uretilen: number): number[] => {
      let t = j + 1;
      while (t <= son && adimlar[t - 1]?.bagimlilik === 'bagimsiz') t += 1;
      const i = t > son ? undefined : yerler.get(t);
      if (i === undefined) return [];
      if (i.durum === 'tamam') return [uretilen];
      if (i.durum !== 'calisiyor') return [];
      return [(i.canliAdet ?? 0) + (i.canliDiger?.kararBekliyor ?? 0) + (i.canliDiger?.red ?? 0), i.canliDiger?.hurda ?? 0].filter((x) => x > 0);
    };
    // Sonraki adımın kullandığı kart; adım bittiyse saydığı.
    const kullanilan = (j: number): number => {
      let t = j + 1;
      while (t <= son && adimlar[t - 1]?.bagimlilik === 'bagimsiz') t += 1;
      const i = t > son ? undefined : yerler.get(t);
      return i?.durum === 'tamam' ? i.saglamAdet ?? 0 : tuketilen(j, 0).reduce((t, x) => t + x, 0);
    };
    // Adımın işleyeceği adet (önceki adımların hurdası düşülmüş). Sahibi yalnız bitmemiş rotalı adım için verir, emir adedine eşitse vermez.
    const isleyecegi = (j: number): number | null => {
      const i = yerler.get(j);
      return rotasiz || i === undefined || i.durum === 'tamam' ? null : d.adimAdetleri[`${e.emirNo}|${String(i.opNo)}`] ?? e.adet;
    };
    // Bu adımda katılacak ama henüz katılmamış kolların adedi adımın işleyeceği adettedir; parçaları hâlâ kendi kolunda sayılır.
    const katilacak = (j: number): number => {
      const op = yerler.get(j)?.opNo;
      return op === undefined ? 0 : d.kayitlar.filter((x) => x.ustEmirId === e.id && x.birlesmeOpNo === op && x.birlestigiEmirId === null && x.durum !== 'iptal').reduce((t, x) => t + x.adet, 0);
    };
    const katilmis = (j: number): number => {
      const op = yerler.get(j)?.opNo;
      return op === undefined ? 0 : d.kayitlar.filter((x) => x.birlestigiEmirId === e.id && x.birlesmeOpNo === op).reduce((t, x) => t + x.adet, 0);
    };
    // Süren adımın statüye koyduğu: sağlam ve karar bekleyen (red statüde sayılmaz).
    const canli = (i: IsEmri): number => (i.canliAdet ?? 0) + (i.canliDiger?.kararBekliyor ?? 0);
    const uretilen = (j: number): number => {
      const i = yerler.get(j);
      if (i === undefined) return 0;
      if (i.durum === 'calisiyor') return canli(i);
      if (i.durum !== 'tamam') return 0;
      const hedef = isleyecegi(j + 1);
      if (hedef === null) return Math.min(i.saglamAdet ?? e.adet, e.adet);
      const eksik = i.saglamAdet === null ? 0 : Math.max(0, hedef - i.saglamAdet - katilmis(j + 1));
      return hedef - Math.min(eksik, katilacak(j + 1));
    };

    // Kolun ilk adımını bekleyen parçası ayrıldığı adımın çıktısıdır; ana emir onu saymaz.
    if (!rotasiz && n >= 1) {
      const ana = e.ustEmirId === null ? undefined : kayit.get(e.ustEmirId);
      const ayrildigi = ana === undefined ? undefined : yerlestir(ana).get(n);
      const a = adimlar[n - 1];
      if (a !== undefined && ayrildigi?.durum === 'tamam') {
        const u = isleyecegi(ilk) ?? e.adet, t = tuketilen(n, u), kart = ciktiKarti(a.opNo);
        if (kart !== null) kartaEkle(a.opNo, kart, u, t.reduce((x, y) => x + y, 0), { kararda: 0, kullanilan: 0, bitti: true });
        ekle(a.opNo, u, t);
      }
    }
    for (let j = ilk; j < son; j += 1) {
      const a = adimlar[j - 1];
      if (a === undefined) continue;
      const basladi = yerler.get(j)?.durum === 'calisiyor' || yerler.get(j)?.durum === 'tamam';
      const u = uretilen(j), kart = ciktiKarti(a.opNo);
      if (kart !== null) {
        const i = yerler.get(j);
        kartaEkle(a.opNo, kart, u, tuketilen(j, u).reduce((x, y) => x + y, 0), { kararda: i?.durum === 'calisiyor' ? i.canliDiger?.kararBekliyor ?? 0 : 0, kullanilan: kullanilan(j), bitti: i?.durum === 'tamam' });
      }
      if (basladi) ekle(a.opNo, u, tuketilen(j, u));
    }
    // Katılacak kolun son adımının çıktısı stok değildir: ana emre katılana kadar bekler.
    if (katilir && son >= ilk) {
      const a = adimlar[son - 1], i = yerler.get(son);
      if (a !== undefined && i !== undefined && (i.durum === 'calisiyor' || i.durum === 'tamam')) ekle(a.opNo, i.durum === 'tamam' ? i.saglamAdet ?? e.adet : canli(i));
    }
  }
  return { satirlar: [...satir.values()].map((s) => ({ ...s, emirler: s.emirler.toSorted((a, b) => a.id - b.id) })).sort((a, b) => a.malzemeNo - b.malzemeNo || a.opNo - b.opNo), bilinmeyen, kartlar };
}

// Statünün rotadaki adımı: kaynak adım `<ürün>-o<OP>`; adım ürünün iptal olmayan hiçbir revizyonunda yoksa null.
export function statuAdimi(revizyonlar: readonly SurecRevizyonu[], kaynakAdim: string): { malzemeNo: number; opNo: number } | null {
  const m = /^(\d+)-o(\d+)$/.exec(kaynakAdim);
  if (m === null) return null;
  const malzemeNo = Number(m[1]), opNo = Number(m[2]);
  return revizyonlar.some((r) => r.malzemeId === malzemeNo && r.durum !== 'iptal' && r.adimlar.some((a) => a.opNo === opNo)) ? { malzemeNo, opNo } : null;
}
