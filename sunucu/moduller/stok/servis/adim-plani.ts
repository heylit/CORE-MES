// Adımın statüsü ve bilgisi, dallı taşıma, plan kurma, önceki sayım.
import type { Db } from '#cekirdek/db.ts';
import type { StatulerCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import {
  adimKararSayaclari,
  adimUretimBilgileri,
  adimUretimBilgisi,
  aralikAdetleri,
  type emirDugumleri,
  emirlerinDugumleri,
  emirlerinIsEmriIdleri,
} from '../../uretim-emirleri/disari.ts';
import {
  type GelenOrani,
  type MirasParca,
  type ReceteGirdisi,
  type TasimaKaynagi,
  type UretimAdimPlani,
  type ZincirAdimi,
  adetMiktari,
  dalliAdimPlani,
  gelenOrani,
  oranliGirdi,
  ondekiHurdaGirdisi,
  parcaliAdim,
  parcaMirasi,
  parcaOncekileri,
  tasimaKaynagi,
  uretimAdimPlani,
} from '../kurallar.ts';
import * as adimOkumasi from './adim-okumasi.ts';

export type AdimStatusuCozucusu = (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null }) => Promise<number | null>;
// Statü çözücüsü 'acilmamis' da döner: adım statü açar ama satırı henüz yoktur ve okuma (salt okunur işlem) satırı açamaz. O statüde
// stok olamaz; null (statüsüz) sayılırsa taşınan parça statüsüz stokla, örneğin depodaki mamulle eşlenir.
export type StatuCozumu = number | null | 'acilmamis';
export type AdimStatusuOkuyucusu = (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null }) => Promise<StatuCozumu>;
// 1476-C: çok katmanlı emirde alt düğümün adımı emrin ürününün rotasında değil, düğümün malzemesinin rotasında kaynak op numarasıyladır.
// Çözücüye düğümün malzemesi, rotadaki numarası ve emir gider; Reçete ve Rota alt parçanın revizyonunu emrin patlatmasında donmuş olandan
// okur (1558 a). Düğümün son adımının çıktısı düğümün malzemesidir: alt parça stoğa girmeden tüketen adıma akar (1482 a). Kök düğümde ve
// tek katmanlı emirde çağrı olduğu gibi geçer.
const dugumlu = <T,>(cozucu: (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null }) => Promise<T>, cikti: boolean) =>
  async (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null }): Promise<T | number> => {
  const d = g.uretimEmriId == null ? undefined : (await adimOkumasi.emirDugumleri(db, g.uretimEmriId)).get(g.opNo);
  if (d === undefined || d.dugum === '0') return cozucu(db, g);
  if (cikti && d.dugumSonu) return d.malzemeNo;
  return cozucu(db, { malzemeNo: d.malzemeNo, opNo: d.kaynakOpNo, uretimEmriId: g.uretimEmriId });
};
// tasinanStatusu taşınan parçanın stoğunu arayan yollar içindir ('acilmamis'ta parça aranmaz). adimStatusu öteki yollar içindir: yazma
// komutunda satır açıldığından 'acilmamis' gelmez; okumada statülü adımla eşleşme aranırken null zararsızdır (sepette statülü parça eşleşmez).
export let tasinanStatusu: AdimStatusuOkuyucusu | null = null;
export let adimStatusu: AdimStatusuCozucusu | null = null;
export function adimStatusuCozucusuKaydet(cozucu: AdimStatusuOkuyucusu): void {
  const okuyucu = dugumlu(cozucu, false) as AdimStatusuOkuyucusu;
  tasinanStatusu = okuyucu;
  adimStatusu = async (db, g) => { const s = await okuyucu(db, g); return s === 'acilmamis' ? null : s; };
}
// Çok emrin statüsünü ve çıktısını soran okuma emirleri çözücüye baştan bildirir; çözücü onları tek seferde okur. Kayıtsızken bir şey olmaz.
export type AdimCozumuHazirlayici = (db: Db, uretimEmriIdleri: readonly number[]) => Promise<void>;
let adimCozumunuHazirla: AdimCozumuHazirlayici | null = null;
export function adimCozumuHazirlayiciKaydet(hazirlayici: AdimCozumuHazirlayici): void { adimCozumunuHazirla = hazirlayici; }
export async function adimlariHazirla(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  const emirIdleri = await adimOkumasi.adimlariOku(db, isEmriIdleri);
  if (emirIdleri.length > 0) await adimCozumunuHazirla?.(db, emirIdleri);
}
// Adımın çıktı kartı da Reçete ve Rota'dadır (rotanın "çıkan" kalemi); kayıt yokken her adım çıktısız sayılır.
export let adimCiktisi: AdimStatusuCozucusu | null = null;
export function adimCiktisiCozucusuKaydet(cozucu: AdimStatusuCozucusu): void { adimCiktisi = dugumlu(cozucu, true); }
// Statü adları Reçete ve Rota'nındır; stok depocuya kendi ucundan verir (depocunun reçete-rota okuması yok). Kayıt yokken liste boştur
// (kablolama eksik bağda süreci zaten açmaz).
export type StatuListesiCozucusu = (db: Db) => Promise<StatulerCevabi['statuler']>;
let statuListesiCozucu: StatuListesiCozucusu | null = null;
export function statuListesiCozucusuKaydet(cozucu: StatuListesiCozucusu): void { statuListesiCozucu = cozucu; }
export async function statuler(db: Db): Promise<StatulerCevabi> {
  return { statuler: statuListesiCozucu ? await statuListesiCozucu(db) : [] };
}

// 1532 a (1333 a): dal adımında reçete miktarı mamul başınadır, adım mamul başına çarpan kadar parça işler; her girdi adımın kendi dal
// çarpanını bölen olarak taşır (adetMiktari). Çok katmanlı emirde (1476) alt düğümün bileşeni zaten alt parça başınadır: bölen yalnız
// düğümün kendi dal çarpanıdır (emirdeki çarpan / kök başına adet).
export type AdimBilgisi = Omit<NonNullable<Awaited<ReturnType<typeof adimUretimBilgisi>>>, 'girdiler' | 'emirAdimlari'> & {
  girdiler: ReceteGirdisi[];
  emirAdimlari: (Omit<NonNullable<Awaited<ReturnType<typeof adimUretimBilgisi>>>['emirAdimlari'][number], 'girdiler'> & { girdiler: ReceteGirdisi[] })[];
  // 5470: oncekiOpNolari ile aynı sırada, parça o adımda var mı (parcaOncekileri). Listeyi değiştiren ikisini birlikte değiştirir.
  oncekiParcali: boolean[];
};
export async function adimBilgisi(db: Db, isEmriId: number): Promise<AdimBilgisi | null> {
  let b = adimOkumasi.okunanAdim(db, isEmriId) ?? null;
  if (b === null) {
    b = await adimUretimBilgisi(db, isEmriId);
    if (b !== null) adimOkumasi.hesabaYaz(db, new Map([[isEmriId, b]]));
  }
  return b === null ? null : bolenliBilgi(b, await adimOkumasi.emirDugumleri(db, b.uretimEmriId), await oncekiParcalilar(db, b), await ciktiliDalBaslari(db, b));
}
// adimBilgisi'nin toplu biçimi (1868): iş emri sayısından bağımsız dört okuma.
export async function adimBilgileri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, AdimBilgisi>> {
  const okunan = new Map<number, AdimBilgisi>();
  // Hesabın belleğinden gelen de baştan okunan gibi kimlik sırasındadır.
  for (const id of adimOkumasi.hesaptaMi(db) ? [...isEmriIdleri].sort((x, y) => x - y) : isEmriIdleri) {
    const b = adimOkumasi.okunanAdim(db, id);
    if (b !== undefined) okunan.set(id, bolenliBilgi(b, await adimOkumasi.emirDugumleri(db, b.uretimEmriId), await oncekiParcalilar(db, b), await ciktiliDalBaslari(db, b)));
  }
  if (okunan.size > 0 && okunan.size === new Set(isEmriIdleri).size) return okunan;
  const ham = await adimUretimBilgileri(db, isEmriIdleri.filter((id) => !okunan.has(id)));
  adimOkumasi.hesabaYaz(db, ham);
  const dugumler = await emirlerinDugumleri(db, [...new Set([...ham.values()].map((b) => b.uretimEmriId))], true);
  for (const [id, b] of ham) okunan.set(id, bolenliBilgi(b, dugumler.get(b.uretimEmriId) ?? new Map(), await oncekiParcalilar(db, b), await ciktiliDalBaslari(db, b)));
  return new Map([...okunan].sort(([a], [b]) => a - b));
}
// Dallı emirde taşınan öncülden okunur, önceki listesi olduğu gibi kalır. Çıktı kartı yalnız baştaki malzemesiz adımlarda sorulur.
type OncekiBilgisi = Pick<NonNullable<Awaited<ReturnType<typeof adimUretimBilgisi>>>, 'uretimEmriId' | 'oncekiOpNolari' | 'oncekiMalzemeli' | 'onculOpNolari' | 'tasinan'>;
export async function oncekiParcalilar(db: Db, b: OncekiBilgisi): Promise<boolean[]> {
  if (b.onculOpNolari !== null || b.tasinan === null) return b.oncekiOpNolari.map(() => true);
  const sonuc = [...b.oncekiMalzemeli], bas = sonuc.indexOf(true);
  const malzemeNo = bas === 0 || sonuc.length === 0 || adimCiktisi === null ? null : (await adimOkumasi.emirOzeti(db, b.uretimEmriId))?.malzemeNo ?? null;
  if (malzemeNo === null) return sonuc;
  for (const [i, opNo] of b.oncekiOpNolari.slice(0, bas < 0 ? undefined : bas).entries()) {
    sonuc[i] = await adimCiktisi!(db, { malzemeNo, opNo, uretimEmriId: b.uretimEmriId }) !== null;
    if (sonuc[i]) break;
  }
  return sonuc;
}
// Dallı işte malzemesiz dal başlarından çıktı kartı olanlar (ZincirAdimi.ciktili). Malzemesi ilk operasyonunda olan dalda çıktı sorulmaz.
async function ciktiliDalBaslari(db: Db, b: Pick<NonNullable<Awaited<ReturnType<typeof adimUretimBilgisi>>>, 'uretimEmriId' | 'emirAdimlari'>): Promise<Set<number>> {
  const ciktililar = new Set<number>(), zincir: ZincirAdimi[] = [...b.emirAdimlari];
  for (const [i, a] of b.emirAdimlari.entries()) {
    // Yan dala ana hattın parçası geçmez: öncülün parçalı olması yetmez.
    if (a.onculOpNolari === null || parcaliAdim(zincir, a.opNo)) continue;
    const malzemeNo = adimCiktisi === null ? null : (await adimOkumasi.emirOzeti(db, b.uretimEmriId))?.malzemeNo ?? null;
    if (malzemeNo === null || await adimCiktisi!(db, { malzemeNo, opNo: a.opNo, uretimEmriId: b.uretimEmriId }) === null) continue;
    ciktililar.add(a.opNo);
    zincir[i] = { ...a, ciktili: true };
  }
  return ciktililar;
}
function bolenliBilgi(b: NonNullable<Awaited<ReturnType<typeof adimUretimBilgisi>>>, dugumler: Awaited<ReturnType<typeof emirDugumleri>>, oncekiParcali: boolean[], ciktililar: ReadonlySet<number>): AdimBilgisi {
  const bolenli = (opNo: number, carpan: number | null, girdiler: readonly { malzemeNo: number; miktar: string }[]): ReceteGirdisi[] => {
    const bolen = Math.round((carpan ?? 1) / Number(dugumler.get(opNo)?.birimCarpani ?? 1));
    return girdiler.map((g) => (bolen > 1 ? { ...g, bolen } : { ...g }));
  };
  const emirAdimlari = b.emirAdimlari.map((a) => ({ ...a, girdiler: bolenli(a.opNo, a.adetCarpani, a.girdiler), ...(ciktililar.has(a.opNo) ? { ciktili: true as const } : {}) }));
  const kendi = b.emirAdimlari.find((a) => a.opNo === b.opNo);
  return { ...b, oncekiParcali, emirAdimlari, girdiler: bolenli(b.opNo, kendi?.adetCarpani ?? null, b.girdiler) };
}
// Taşınan, en yakın çıktılı önceki adımın çıktısıdır (bir adet); çıktılı önceki adım yoksa ilk adımın ilk girdisi. Taşınan yoksa null:
// sayım eski yolla (yalnız ürün girişi) yansır.
// Çıktı emrin revizyonundan çözülür (1214 D-8): yürürlükteki rota sonradan değişse de açık emir statüsüyle aynı rotayı okur.
export async function adimTasinani(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number,
): Promise<{ oncekiOpNo: number | null; tasinan: ReceteGirdisi | null; cikti: (opNo: number) => Promise<number | null> }> {
  const cikti = async (opNo: number) => (adimCiktisi === null ? null : adimCiktisi(db, { malzemeNo, opNo, uretimEmriId }));
  const oncekiOpNo = parcaOncekileri(bilgi).at(-1) ?? null;
  let oncekiCikti: number | null = null;
  for (const op of [...parcaOncekileri(bilgi)].reverse()) {
    oncekiCikti = await cikti(op);
    if (oncekiCikti !== null) break;
  }
  return { oncekiOpNo, tasinan: oncekiCikti !== null ? { malzemeNo: oncekiCikti, miktar: '1' } : bilgi.tasinan, cikti };
}
// Dallı emirde (1348 a) adımın taşıdığı ve öncüllerinden gelen parçalar; öncül listesi olmayan emirde null (adimTasinani geçerli).
// Gelen parça öncülün çıktısıdır (statüsüz, bir adet) ya da öncülün taşıdığı malzemenin öncül statüsündeki hâli; adedi dal çarpanı oranıyla
// (1360): adımın bir adedine öncülden oran kadar parça gelir.
export interface GelenParca { opNo: number; malzemeId: number; statuId: number | null; miktar: string; bolen?: number; oran?: GelenOrani; miras?: MirasParca }
// 5348: adıma gelen parçanın geride bulunabileceği hâller, en yakını önce. Çıktı ya da girdi statüsüzdür (null) ve parçanın yolu orada başlar.
// Statü satırı açılmamış adım listede yoktur: o hâlde stok olamaz.
export interface GelenYolu { malzemeId: number; miktar: bigint; haller: (number | null)[] }
interface DalliTasima { kaynak: TasimaKaynagi; tasinan: ReceteGirdisi | null; gelenler: GelenParca[]; yollar: (adet: bigint) => Promise<GelenYolu[]>; ondeki: ReceteGirdisi | null }
export async function dalliTasima(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number,
): Promise<DalliTasima | null> {
  if (bilgi.onculOpNolari === null) return null;
  const dugumler = await adimOkumasi.emirDugumleri(db, uretimEmriId);
  const zincir = bilgi.emirAdimlari.map((a) => ({ ...a, dugum: dugumler.get(a.opNo)?.dugum ?? null }));
  const cikti = async (opNo: number) => (adimCiktisi === null ? null : adimCiktisi(db, { malzemeNo, opNo, uretimEmriId }));
  // Statü satırı açılmamış öncülün parçası (yalnız okumada) zincirde malzemesiyle kalır, gelenlerde aranmaz: o statüde stok yoktur.
  const acilmamis = new Set<number>();
  const statu = async (opNo: number) => {
    const s = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo, uretimEmriId });
    if (s !== 'acilmamis') return s;
    acilmamis.add(opNo);
    return null;
  };
  const adimi = (opNo: number) => zincir.find((a) => a.opNo === opNo) ?? {};
  const tasinanlar = new Map<number, ReceteGirdisi | null>();
  const parca = async (opNo: number): Promise<GelenParca | null> => {
    const c = await cikti(opNo);
    if (c !== null) return { opNo, malzemeId: c, statuId: null, miktar: '1' };
    const t = await tasinanOf(opNo);
    return t === null ? null : { opNo, malzemeId: t.malzemeNo, statuId: await statu(opNo), miktar: t.miktar, ...(t.bolen === undefined ? {} : { bolen: t.bolen }) };
  };
  const tasinanOf = async (opNo: number): Promise<ReceteGirdisi | null> => {
    if (tasinanlar.has(opNo)) return tasinanlar.get(opNo)!;
    const k = tasimaKaynagi(zincir, opNo);
    let t: ReceteGirdisi | null = null;
    if (k?.tur === 'ilk') t = k.girdi;
    else if (k?.tur === 'birlesme') t = { malzemeNo: dugumler.get(opNo)?.malzemeNo ?? malzemeNo, miktar: '1' };
    else if (k?.tur === 'oncul') {
      const p = await parca(k.opNo);
      t = p === null ? null : { malzemeNo: p.malzemeId, ...oranliGirdi(p, gelenOrani(adimi(k.opNo), adimi(opNo))) };
    }
    tasinanlar.set(opNo, t);
    return t;
  };
  const kaynak = tasimaKaynagi(zincir, bilgi.opNo);
  if (kaynak === null) return null;
  const oncul = kaynak.tur === 'oncul' ? [kaynak.opNo] : kaynak.tur === 'birlesme' ? kaynak.opNolari : [];
  const adim = zincir.find((a) => a.opNo === bilgi.opNo) ?? {};
  const ciktililar = new Set<number>();
  if (zincir.some((a) => a.miras !== undefined)) for (const a of zincir) if (await cikti(a.opNo) !== null) ciktililar.add(a.opNo);
  const mirasi = (opNo: number): { miras?: MirasParca } => { const m = parcaMirasi(zincir, opNo, (x) => ciktililar.has(x)); return m === undefined ? {} : { miras: m }; };
  const gelenler = (await Promise.all(oncul.map(parca))).filter((p): p is GelenParca => p !== null && !acilmamis.has(p.opNo))
    .map((p) => ({ ...p, ...mirasi(p.opNo), oran: gelenOrani(zincir.find((a) => a.opNo === p.opNo) ?? {}, adim) }));
  const yollar = async (adet: bigint): Promise<GelenYolu[]> => {
    const sonuc: GelenYolu[] = [];
    for (const ilkOp of oncul) {
      const p = await parca(ilkOp);
      if (p === null) continue;
      const haller: (number | null)[] = [];
      for (let op: number | null = ilkOp; op !== null;) {
        if (await cikti(op) !== null) { haller.push(null); break; }
        const s = await statu(op);
        if (!acilmamis.has(op)) haller.push(s);
        const k = tasimaKaynagi(zincir, op);
        if (k?.tur === 'ilk') haller.push(null);
        op = k?.tur === 'oncul' ? k.opNo : null;
      }
      const m = oranliGirdi(p, gelenOrani(adimi(ilkOp), adimi(bilgi.opNo)));
      sonuc.push({ malzemeId: p.malzemeId, miktar: adetMiktari(adet, m.miktar, m.bolen), haller });
    }
    return sonuc;
  };
  return { kaynak, tasinan: await tasinanOf(bilgi.opNo), gelenler, yollar, ondeki: ondekiHurdaGirdisi(zincir, bilgi.opNo) ?? await usttekiOndeki(db, malzemeNo, bilgi, uretimEmriId, zincir) };
}
// Malzemesiz dal başından bölünen kolda malzemeli adım yoktur (kapanan kolda da kalmaz): parçanın malzemesi üst işin aynı adımından okunur.
async function usttekiOndeki(db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number, zincir: readonly ZincirAdimi[]): Promise<ReceteGirdisi | null> {
  const ustId = parcaliAdim(zincir, bilgi.opNo) ? null : (await adimOkumasi.emirOzeti(db, uretimEmriId))?.ustEmirId ?? null;
  const ustteki = ustId === null ? bilgi : await emrindekiKarsiligi(db, ustId, bilgi);
  return ustteki === bilgi ? null : (await dalliTasima(db, malzemeNo, ustteki, ustId!))?.ondeki ?? null;
}
// 5348: adet kadar parçayı bu adıma getiren yollar; ilk adımda ve parça taşımayan adımda boş.
export async function adimGelenYollari(db: Db, uretimEmriId: number, isEmriId: number, adet: number): Promise<GelenYolu[]> {
  const malzemeNo = (await adimOkumasi.emirOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  const bilgi = await adimBilgisi(db, isEmriId);
  if (malzemeNo === null || bilgi === null) return [];
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  if (dalli !== null) return dalli.yollar(BigInt(adet) * 1000n);
  const { tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
  if (tasinan === null || parcaOncekileri(bilgi).length === 0) return [];
  const haller: (number | null)[] = [];
  for (const op of [...parcaOncekileri(bilgi)].reverse()) {
    if (await cikti(op) !== null) break;
    const s = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo: op, uretimEmriId });
    if (s !== 'acilmamis') haller.push(s);
  }
  return [{ malzemeId: tasinan.malzemeNo, miktar: adetMiktari(BigInt(adet) * 1000n, tasinan.miktar, tasinan.bolen), haller: [...haller, null] }];
}
export async function adimPlaniKur(
  db: Db, uretimEmriId: number, malzemeNo: number, statuId: number | null, bilgi: AdimBilgisi, adet: bigint, onceki = 0n,
): Promise<UretimAdimPlani | null> {
  const sayim = { uretimEmriId, opNo: bilgi.opNo, onceki, adet };
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  if (dalli !== null) {
    const cikti = bilgi.sonAdim || adimCiktisi === null ? null : await adimCiktisi(db, { malzemeNo, opNo: bilgi.opNo, uretimEmriId });
    // Malzemesi yazılmamış adımın çıktı kartı yine stoğa girer; sonraki adım onu arar.
    if (dalli.tasinan === null && dalli.gelenler.length === 0 && cikti === null) return null;
    const tasinan = dalli.tasinan ?? { malzemeNo, miktar: '1' };
    const plan = dalliAdimPlani({
      adet, sonAdim: bilgi.sonAdim, statuId, cikti, girdiler: bilgi.girdiler, tasinan, gelenler: dalli.gelenler, kaynak: dalli.kaynak.tur, onceki,
    });
    const oncekiTasinanlar = new Map<number, bigint>(dalli.kaynak.tur === 'ilk' ? [[tasinan.malzemeNo, 0n]] : dalli.gelenler.map((p) => [p.malzemeId, 0n]));
    return { ...plan, oncekiTasinanlar, sayim: { ...sayim, dalli: true } };
  }
  const { oncekiOpNo, tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
  if (tasinan === null) return null;
  const plan = uretimAdimPlani({
    adet, ilkAdim: oncekiOpNo === null, sonAdim: bilgi.sonAdim, statuId,
    oncekiStatuId: oncekiOpNo === null || adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: oncekiOpNo, uretimEmriId }),
    oncekiCiktili: oncekiOpNo !== null && (await cikti(oncekiOpNo)) !== null,
    cikti: bilgi.sonAdim ? null : await cikti(bilgi.opNo), girdiler: bilgi.girdiler, tasinan, onceki,
  });
  return { ...plan, oncekiTasinanlar: new Map([[tasinan.malzemeNo, adetMiktari(onceki, tasinan.miktar, tasinan.bolen)]]), sayim: { ...sayim, dalli: false } };
}

// adet: adımın adedi (emrin adedi değil; adimdakiAdet).
// 4620 D7c2: adımın adet kadar sayımında düşecek girdi (sarflar ve çevrilen taşınan parçanın kaynak statüsü); planı sayımla aynı kurar.
// Rework kararı -W'nin payını bununla taşır (Risk D7c2 koşul 1). Planı olmayan adımda null.
export async function adimGirdiPayi(db: Db, uretimEmriId: number, isEmriId: number, adet: number): Promise<{ malzemeId: number; statuId: number | null; miktar: bigint }[] | null> {
  const emir = await adimOkumasi.emirOzeti(db, uretimEmriId);
  const bilgi = await adimBilgisi(db, isEmriId);
  if (emir?.malzemeNo == null || bilgi === null) return null;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: emir.malzemeNo, opNo: bilgi.opNo, uretimEmriId });
  const plan = await adimPlaniKur(db, uretimEmriId, emir.malzemeNo, statuId, bilgi, BigInt(adet) * 1000n);
  if (plan === null) return null;
  const kalemler = plan.sarflar.map((x) => ({ malzemeId: x.malzemeId, statuId: x.statuId, miktar: x.miktar }));
  if (plan.cevirme !== null) kalemler.push({ malzemeId: plan.cevirme.malzemeId, statuId: plan.cevirme.kaynakStatuId, miktar: plan.cevirme.miktar });
  // 4641: statüsüz ilk adım taşıdığı hammaddeyi ne düşer ne çevirir (parça sonraki adımda düşer); hatalı parçanın payı yine odur.
  const tasinan = parcaOncekileri(bilgi).length === 0 ? bilgi.girdiler.find((x) => x.malzemeNo === bilgi.tasinan?.malzemeNo) : undefined;
  if (tasinan !== undefined && !kalemler.some((k) => k.malzemeId === tasinan.malzemeNo)) {
    kalemler.push({ malzemeId: tasinan.malzemeNo, statuId: null, miktar: adetMiktari(BigInt(adet) * 1000n, tasinan.miktar, tasinan.bolen) });
  }
  return kalemler;
}

// Adımın miktarı yuvarlanan girdileri: bir adedin miktarı ve sayımda geçeceği hâl.
export async function yuvarlananGirdiler(db: Db, uretimEmriId: number, isEmriId: number): Promise<{ malzemeId: number; statuId: number | null; hedefStatuId: number | null; birim: string }[]> {
  const emir = await adimOkumasi.emirOzeti(db, uretimEmriId), bilgi = await adimBilgisi(db, isEmriId);
  if (emir?.malzemeNo == null || bilgi === null) return [];
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: emir.malzemeNo, opNo: bilgi.opNo, uretimEmriId });
  const plan = await adimPlaniKur(db, uretimEmriId, emir.malzemeNo, statuId, bilgi, 1000n);
  if (plan === null) return [];
  const kalemler = plan.sarflar.flatMap((x) => (x.birim === undefined ? [] : [{ malzemeId: x.malzemeId, statuId: x.statuId, hedefStatuId: null, birim: x.birim }]));
  const c = plan.cevirme;
  return c?.birim === undefined ? kalemler : [...kalemler, { malzemeId: c.malzemeId, statuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId, birim: c.birim }];
}

// 1554 a: adımın bu sayımdan önceki toplam adedi (binde, adetMiktari'nin onceki'si). Sayım satırı olaydan önce aynı işlemde yazılır;
// okunan toplam bu sayımı içerir. Sağlam akışı sağlam, karar bekleyen ve red toplamıdır: kalite kararı karar bekleyenden düşüp sağlam ya da
// redde yazar, toplam değişmez (stok da kararda sarf yazmaz). Hurda akışı adımın net hurdasıdır. Artı farkta önceki toplamdan farkı
// düşülmüş hâl, eksi farkta (geri alma) sayım sonrası toplam; ikisinde de geri alınan aralık önce yazılanla aynıdır.
export async function oncekiSayilan(db: Db, uretimEmriId: number, isEmriId: number, akis: 'saglam' | 'hurda', fark: bigint): Promise<bigint> {
  const a = (await aralikAdetleri(db, 'is_emri', [isEmriId], '-infinity', 'infinity')).get(isEmriId);
  let toplam = akis === 'hurda' ? a?.hurda ?? 0 : a?.saglam ?? 0;
  if (akis === 'saglam') {
    const k = (await adimKararSayaclari(db, [uretimEmriId])).get(uretimEmriId)?.find((x) => x.isEmriId === isEmriId);
    toplam += (k?.kararBekliyor ?? 0) + (k?.red ?? 0);
  }
  const sonra = BigInt(toplam) * 1000n;
  const once = fark > 0n ? sonra - fark : sonra;
  return once > 0n ? once : 0n;
}
// Kabul edilen parçanın hatalı adımı üst işte, sayımı koldadır: elle verilenin hesabı kolun aynı op numaralı adımından okunur (karar sırasında
// tekrar adımı henüz durur). Kol açılmadıysa adım zaten bu işindir.
export async function emrindekiKarsiligi(db: Db, uretimEmriId: number, bilgi: AdimBilgisi): Promise<AdimBilgisi> {
  if (bilgi.uretimEmriId === uretimEmriId) return bilgi;
  const idler = (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  return [...(await adimBilgileri(db, idler)).values()].find((b) => b.opNo === bilgi.opNo && !b.zincirDisi) ?? bilgi;
}
