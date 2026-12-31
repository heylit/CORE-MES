import type { Db } from '#cekirdek/db.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { GoturulecekCevabi, MalzemeIstegi, SepetCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { TAKIPTE_BASKA_SINIRI, type MalzemeninIstekleri, type MalzemeTakibi, type MalzemeTakibiCevabi, type TakipEki, type TakipKisisi, type TakipParcasi } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { acikIstasyon, emirlerinAdimIstasyonlari, emirlerinMalzemeIhtiyaci, emirMalzemeleri, hedefAdimlari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, DEPODA_RAF_BEKLER, partiEtiketi, rafaBirakilanMi } from '../kurallar.ts';
import { ISTEK_ACIK, KAYNAK_ONAYI_YOK, istegiAcanOplar, istegiGorurMu, kaynaktakiOp, opMetni, teslimHali, zincirinBekleyeni, type TakipAdimi } from '../malzeme-takibi-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';
import { atananIstasyonlar, istasyonKapsamiIdleri, kapsamOku } from './teslim.ts';

const TAKIP_SINIRI = 200;
const dolu = (l: readonly (number | null | undefined)[]): number[] => [...new Set(l.filter((x): x is number => x !== null && x !== undefined))];

interface Gorus extends sorgular.GorusSuzgeci { kendi: readonly number[] }
async function gorusu(db: Db, k: Kullanici): Promise<Gorus> {
  const kapsam = await istasyonKapsamiIdleri(db, await kapsamOku(db, k.id));
  const kendi = dolu([...(await atananIstasyonlar(db, k.id)), await acikIstasyon(db, k.id)]);
  return { kisiId: k.id, hepsi: islemVarMi(k, 'stok.transfer'), istasyonlar: kapsam === null ? null : dolu([...kapsam, ...kendi]), kendi };
}

interface Izler { istek: ReadonlyMap<number, TakipEki>; teslim: ReadonlyMap<number, TakipEki>; sepet: ReadonlyMap<number, TakipEki> }
// Verilen isteklerin, teslimlerin ve sepet satırlarının izleri. Sorgu sayısı satırla büyümez. İsteği kişinin görüşü dışında kalan teslimin izi
// yalnız o teslimden kurulur; isteğin kendisi cevapta olmaz.
async function izleriOku(db: Db, g: Gorus, s: { istekler: readonly number[]; teslimler: readonly number[]; sepet: readonly number[] }): Promise<Izler> {
  const tekTeslimler = await sorgular.takipTeslimleri(db, { istekIdler: [], idler: s.teslimler });
  const tekSepetler = await sorgular.takipSepetleri(db, { istekIdler: [], idler: s.sepet });
  const zincirler = new Map<number, sorgular.ZincirHam[]>();
  for (const x of await sorgular.istekZincirleri(db, dolu([...s.istekler, ...tekTeslimler.map((t) => t.istekId), ...tekSepetler.map((x) => x.istekId)]))) zincirler.set(x.kok, [...(zincirler.get(x.kok) ?? []), x]);
  const kapsam = { kisiId: g.kisiId, hepsi: g.hepsi, istasyonlar: g.istasyonlar === null ? null : new Set(g.istasyonlar) };
  const gorunen = [...zincirler.values()].filter((u) => istegiGorurMu(kapsam, u[0]!));
  const zinciri = new Map(gorunen.flatMap((u) => u.map((x) => [x.id, u] as const)));
  const uyeIdler = [...zinciri.keys()];
  const uyeTeslimleri = await sorgular.takipTeslimleri(db, { istekIdler: uyeIdler, idler: [] });
  const uyeSepetleri = await sorgular.takipSepetleri(db, { istekIdler: uyeIdler, idler: [] });
  const ayriTeslimler = tekTeslimler.filter((t) => t.istekId === null || !zinciri.has(t.istekId)), ayriSepetler = tekSepetler.filter((x) => x.istekId === null || !zinciri.has(x.istekId));
  const teslimler = [...uyeTeslimleri, ...ayriTeslimler], sepetler = [...uyeSepetleri, ...ayriSepetler], istekler = gorunen.flat();

  const malzemeler = dolu([...istekler, ...teslimler, ...sepetler].map((x) => x.malzemeId));
  const baskalari = await sorgular.malzemeninAcikIstekleri(db, g, malzemeler);
  const emirler = dolu([...istekler.map((i) => i.uretimEmriId), ...teslimler.map((t) => t.uretimEmriId), ...sepetler.map((x) => x.kartEmirId)]);
  const urunler = await emirMalzemeleri(db, emirler);
  const kartlar = await malzemeOzetleri(db, dolu([...malzemeler, ...[...urunler.values()].map((u) => u.malzemeNo)]));
  const nolar = await emirNoHaritasi(db, [...emirler, ...baskalari.map((b) => b.uretimEmriId), ...teslimler.map((t) => t.partiEmirId), ...sepetler.map((x) => x.partiEmirId)]);
  const kisiler = await kisiAdlari(db, dolu([...istekler.flatMap((i) => [i.kisiId, i.kapatanKisiId]), ...teslimler.flatMap((t) => [t.gonderenKisiId, t.kapatanKisiId, t.hareketKisiId]), ...sepetler.map((x) => x.kisiId), ...baskalari.map((b) => b.kisiId)]));
  const istasyonlar = await istasyonAdlari(db, dolu([
    ...istekler.flatMap((i) => [i.istasyonId, i.kaynakIstasyonId]), ...teslimler.flatMap((t) => [t.kaynak.istasyonId, t.hedef.istasyonId]), ...sepetler.flatMap((x) => [x.kaynak?.istasyonId, x.hedef?.istasyonId]), ...baskalari.map((b) => b.istasyonId)]));
  const adimlar = await hedefAdimlari(db, dolu(teslimler.map((t) => t.isEmriId)));
  const belirsiz = dolu(gorunen.filter((u) => kaynaktakiOp(u[0]!) === null).map((u) => u[0]!.uretimEmriId));
  const ihtiyaclar = belirsiz.length === 0 ? new Map<number, null>() : await emirlerinMalzemeIhtiyaci(db, belirsiz);
  const adimIstasyonlari = belirsiz.length === 0 ? new Map<number, never>() : await emirlerinAdimIstasyonlari(db, belirsiz);
  const receteAdimlari = (emirId: number | null): TakipAdimi[] => (emirId === null ? [] : (adimIstasyonlari.get(emirId)?.adimlar ?? []).map((a) => ({
    opNo: a.opNo, istasyonId: a.istasyon?.id ?? null, malzemeler: (ihtiyaclar.get(emirId) ?? []).filter((m) => m.opNo === a.opNo).map((m) => m.malzemeNo) })));

  const kisi = (id: number | null): TakipKisisi | null => (id === null ? null : { ad: kisiler.get(id) ?? '', ben: id === g.kisiId });
  type Uc = sorgular.TakipTeslimiHam['kaynak'];
  const yer = (u: Uc): string => (u.istasyonId === null ? u.ad ?? u.kod : istasyonlar.get(u.istasyonId) ?? u.ad ?? u.kod);
  const lot = (x: { partiId: number | null; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; partiEmirId: number | null }): string | null =>
    (x.partiId === null ? null : partiEtiketi({ lotNo: x.lotNo, tedarikciPartiNo: x.tedarikciPartiNo, dokumNo: x.dokumNo, uretimEmriId: x.partiEmirId }, emirNoDe(nolar, x.partiEmirId)));
  const adimi = (isEmriId: number | null): string | null => { const a = isEmriId === null ? undefined : adimlar.get(isEmriId); return a === undefined ? null : `OP ${String(a.opNo)} ${a.ad}`; };
  const metin = (m: string): string => bindenMetin(binde(m));

  const teslimParcasi = (t: sorgular.TakipTeslimiHam): TakipParcasi => {
    const hal = teslimHali(t), alinmis = t.hareketId !== null;
    const onaysiz = !t.okutarak ? null : (t.aciklama ?? '').includes(KAYNAK_ONAYI_YOK) ? 'okutarak' as const : 'birakti' as const;
    return {
      id: t.id, no: t.no, hal, miktar: metin(hal === 'alindi' ? t.alinan ?? t.miktar : t.miktar), nereden: yer(t.kaynak),
      ...(hal === 'alindi' && t.alinan !== null && binde(t.alinan) !== binde(t.miktar) ? { gonderilen: metin(t.miktar) } : {}), op: adimi(t.isEmriId),
      lot: lot(t), partiId: t.partiId, goturen: onaysiz === 'okutarak' ? null : kisi(t.gonderenKisiId), sepet: null, gonderim: onaysiz === 'okutarak' ? null : t.gonderim,
      alan: onaysiz === 'birakti' ? null : alinmis ? kisi(t.hareketKisiId ?? t.kapatanKisiId) : hal === 'red' ? kisi(t.kapatanKisiId) : null,
      // Süresi dolanda kapatan alanında gönderen yazılıdır; kimsenin yaptığı iş değildir.
      kapatan: hal === 'geri' || hal === 'geri_alindi' || hal === 'duzeltildi' ? kisi(t.kapatanKisiId) : null,
      kapanis: t.kapanis, neden: t.redNedeni, surum: t.surum, onaysiz, itiraz: t.itirazli ? { iadeNo: t.iadeNo } : null,
    };
  };
  const sepetParcasi = (x: sorgular.TakipSepetiHam): TakipParcasi => ({
    id: x.id, no: null, hal: 'sepette', miktar: metin(x.miktar), nereden: x.kaynak === null ? 'Depo' : yer(x.kaynak), op: null, lot: lot(x), partiId: x.partiId, goturen: kisi(x.kisiId), sepet: x.eklenme,
    gonderim: null, alan: null, kapatan: null, kapanis: null, neden: null, surum: null, onaysiz: null, itiraz: null,
  });
  const malzeme = (id: number) => { const o = kartlar.get(id); return { malzemeAd: o?.ad ?? o?.kod ?? `#${String(id)}`, tur: o?.tur ?? null, birim: o?.birim ?? null }; };
  const isi = (emirId: number | null) => { const no = emirId === null ? null : urunler.get(emirId)?.malzemeNo ?? null, u = no === null ? undefined : kartlar.get(no); return { emirNo: emirNoDe(nolar, emirId), urun: u?.ad ?? u?.kod ?? null }; };
  const malzemeninIstekleri = new Map<number, sorgular.BaskaIstekHam[]>();
  for (const b of baskalari) malzemeninIstekleri.set(b.malzemeId, [...(malzemeninIstekleri.get(b.malzemeId) ?? []), b]);
  const baskasi = (malzemeId: number, istasyonId: number | null, haric: readonly { id: number }[]): Pick<MalzemeTakibi, 'baskalari' | 'baskaSayisi'> => {
    const l = (malzemeninIstekleri.get(malzemeId) ?? []).filter((b) => !haric.some((x) => x.id === b.id));
    return { baskaSayisi: l.length, baskalari: l.slice(0, TAKIPTE_BASKA_SINIRI).map((b) => ({
      id: b.id, no: b.no, kisi: kisi(b.kisiId)!, nereye: b.istasyonId === null ? null : istasyonlar.get(b.istasyonId) ?? null, ayniYer: b.istasyonId !== null && b.istasyonId === istasyonId, emirNo: emirNoDe(nolar, b.uretimEmriId),
      miktar: metin(b.miktar), acilis: b.acilis })) };
  };

  const istekIzi = (uyeler: readonly sorgular.ZincirHam[]): MalzemeTakibi => {
    const kok = uyeler[0]!, acik = uyeler.filter((u) => ISTEK_ACIK.includes(u.durum)), no = (acik.at(-1) ?? kok).no;
    const benim = teslimler.filter((t) => uyeler.some((u) => u.id === t.istekId)), sepette = uyeSepetleri.filter((x) => uyeler.some((u) => u.id === x.istekId));
    const giden = (id: number, durum: 'yolda' | 'teslim'): bigint => benim.filter((t) => t.istekId === id && t.durum === durum).reduce((n, t) => n + binde(durum === 'yolda' ? t.miktar : t.alinan ?? '0'), 0n);
    // Teslim kaydı açılmadan verilen kısım: depo istasyonsuz isteği doğrudan karşılar.
    const elden = uyeler.flatMap((u): TakipParcasi[] => {
      const m = u.durum === 'teslim' ? binde(u.karsilanan ?? '0') - giden(u.id, 'teslim') : 0n;
      return m <= 0n ? [] : [{ id: null, no: null, hal: 'alindi', miktar: bindenMetin(m), nereden: 'Depo', op: null, lot: null, partiId: null, goturen: kisi(u.kapatanKisiId), sepet: null, gonderim: null, alan: null, kapatan: null,
        kapanis: u.guncelleme, neden: null, surum: null, onaysiz: null, itiraz: null }];
    });
    const parcalar = [...benim.map(teslimParcasi), ...elden, ...sepette.map(sepetParcasi)];
    const iptal = uyeler.every((u) => u.durum === 'iptal') && !parcalar.some((p) => p.hal === 'alindi' || p.hal === 'yolda' || p.hal === 'sepette');
    const son = acik.at(-1)?.durum;
    const kapananlar = uyeler.filter((u) => u.durum === 'iptal');
    const bekleyen = zincirinBekleyeni(uyeler.map((u) => ({ durum: u.durum, miktar: u.miktar, gonderilen: giden(u.id, 'yolda') + giden(u.id, 'teslim') })), sepette.reduce((n, x) => n + binde(x.miktar), 0n));
    // Alma geri alınınca sistem kalanın ya da ilk isteğin kaydını kapatır, miktarı zincirin öteki isteği bekler; o iptal kişinin iptali değildir.
    const karsiliksiz = parcalar.reduce((n, p) => (p.hal === 'alindi' || p.hal === 'yolda' || p.hal === 'sepette' ? n - binde(p.miktar) : n), binde(kok.miktar) - bekleyen);
    const kapanan = iptal ? 0n : kapananlar.reduce((n, u) => { const k = binde(u.miktar) - giden(u.id, 'yolda') - giden(u.id, 'teslim'); return k > 0n ? n + k : n; }, 0n);
    const iptalKalan = kapanan < karsiliksiz ? kapanan : karsiliksiz;
    return {
      anahtar: `i${String(kok.id)}`, no, ...malzeme(kok.malzemeId), istenen: metin(kok.miktar),
      bekleyen: bindenMetin(bekleyen),
      stokYok: son === 'stok_yok', hazirlik: son === 'hazirlaniyor' || son === 'hazirlandi' ? son : null, isteyen: kisi(kok.kisiId), acilis: kok.acilis,
      nereden: kok.kaynakIstasyonId === null ? 'Depo' : istasyonlar.get(kok.kaynakIstasyonId) ?? '', nereye: kok.istasyonId === null ? kisiler.get(kok.kisiId) ?? '' : istasyonlar.get(kok.istasyonId) ?? '',
      depodan: kok.kaynakIstasyonId === null, depoya: false, ...isi(kok.uretimEmriId), op: kok.uretimEmriId === null ? null : opMetni(istegiAcanOplar(kok, kok, receteAdimlari(kok.uretimEmriId))),
      parcalar, ...baskasi(kok.malzemeId, kok.istasyonId, uyeler), iptal, iptalNedeni: kapananlar.find((u) => u.redNedeni !== null)?.redNedeni ?? null,
      ...(iptalKalan > 0n ? { iptalKalan: bindenMetin(iptalKalan) } : {}),
    };
  };
  const isteksiz = (anahtar: string, x: { malzemeId: number; kaynak: Uc | null; hedef: Uc | null }, emirId: number | null, op: string | null, parca: TakipParcasi, nereye: string | null): MalzemeTakibi => ({
    anahtar, no: null, ...malzeme(x.malzemeId), istenen: null, bekleyen: '0', stokYok: false, hazirlik: null, isteyen: null, acilis: null,
    nereden: x.kaynak === null ? 'Depo' : yer(x.kaynak), nereye: nereye ?? '', depodan: x.kaynak === null || x.kaynak.istasyonId === null, depoya: x.hedef !== null && x.hedef.istasyonId === null,
    ...isi(emirId), op, parcalar: [parca], ...baskasi(x.malzemeId, x.hedef?.istasyonId ?? null, []), iptal: false, iptalNedeni: null,
  });

  const izi = new Map(gorunen.map((u) => [u[0]!.id, istekIzi(u)]));
  const ek = (t: MalzemeTakibi, parcaId?: number): TakipEki => (parcaId === undefined || t.parcalar.length < 2 ? { t } : { t, parcaId });
  const istegin = (id: number | null): MalzemeTakibi | undefined => (id === null ? undefined : izi.get(zinciri.get(id)?.[0]!.id ?? 0));
  return {
    istek: new Map(uyeIdler.map((id) => [id, ek(istegin(id)!)])),
    teslim: new Map(teslimler.map((t) => {
      const ist = istegin(t.istekId), rafa = rafaBirakilanMi({ okutarak: t.okutarak, urun: t.uretimEmriId !== null && urunler.get(t.uretimEmriId)?.malzemeNo === t.malzemeId, kaynakIstasyonId: t.kaynak.istasyonId, hedefTuru: t.hedef.tur });
      return [t.id, ist === undefined ? ek(isteksiz(`t${String(t.id)}`, t, t.uretimEmriId, adimi(t.isEmriId), teslimParcasi(t), rafa ? DEPODA_RAF_BEKLER : yer(t.hedef))) : ek(ist, t.id)];
    })),
    sepet: new Map(sepetler.map((x) => { const ist = istegin(x.istekId); return [x.id, ist === undefined ? ek(isteksiz(`s${String(x.id)}`, x, x.kartEmirId, null, sepetParcasi(x), x.hedef === null ? null : yer(x.hedef))) : ek(ist, x.id)]; })),
  };
}

export async function malzemeninIstekleri(db: Db, k: Kullanici, malzemeId: number): Promise<MalzemeninIstekleri> {
  const g = await gorusu(db, k);
  const l = await sorgular.malzemeninAcikIstekleri(db, g, [malzemeId]), ilk = l.slice(0, TAKIPTE_BASKA_SINIRI);
  const kisiler = await kisiAdlari(db, dolu(ilk.map((b) => b.kisiId)));
  const istasyonlar = await istasyonAdlari(db, dolu(ilk.map((b) => b.istasyonId)));
  const nolar = await emirNoHaritasi(db, ilk.map((b) => b.uretimEmriId));
  return { baskaSayisi: l.length, baskalari: ilk.map((b) => ({
    id: b.id, no: b.no, kisi: { ad: kisiler.get(b.kisiId) ?? '', ben: b.kisiId === g.kisiId }, nereye: b.istasyonId === null ? null : istasyonlar.get(b.istasyonId) ?? null,
    emirNo: emirNoDe(nolar, b.uretimEmriId), miktar: bindenMetin(binde(b.miktar)), acilis: b.acilis })) };
}

export async function malzemeTakibi(db: Db, k: Kullanici): Promise<MalzemeTakibiCevabi> {
  const g = await gorusu(db, k);
  // Kapsamı sınırsız olan ama bir istasyonda çalışan kişinin listesine yalnız kendi istasyonları girer; öteki istasyonların isteği onun işi değildir.
  const istekler = await sorgular.takiptekiIstekler(db, g.istasyonlar === null && g.kendi.length > 0 ? { ...g, istasyonlar: g.kendi } : g, TAKIP_SINIRI);
  const teslimler = await sorgular.takiptekiTeslimler(db, k.id, TAKIP_SINIRI);
  const sepet = (await sorgular.sepetSatirlari(db, k.id)).map((x) => x.id);
  const iz = await izleriOku(db, g, { istekler: istekler.slice(0, TAKIP_SINIRI), teslimler: teslimler.slice(0, TAKIP_SINIRI).map((t) => t.id), sepet });
  const satirlar = new Map([...iz.istek.values(), ...iz.teslim.values(), ...iz.sepet.values()].map(({ t }) => [t.anahtar, t]));
  const adlar = new Set((await istasyonAdlari(db, [...g.kendi])).values());
  const zaman = (t: MalzemeTakibi): string => [t.acilis, ...t.parcalar.flatMap((p) => [p.sepet, p.gonderim, p.kapanis])].filter((x): x is string => x !== null).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? '';
  return {
    satirlar: [...satirlar.values()].map((t) => ({ ...t, istasyonuma: adlar.has(t.nereye) })).sort((a, b) => Date.parse(zaman(b)) - Date.parse(zaman(a))),
    sinirda: istekler.length > TAKIP_SINIRI || teslimler.length > TAKIP_SINIRI,
  };
}

// Var olan listelere izin eklenmesi: satırlar ve sırası değişmez. Kişinin kendi kutusundaki ve deponun listesindeki istekte iz her zaman vardır;
// istek listesinde kişinin görüşü dışındaki istekte, sepette ve teslimde de satır arada kapandıysa gelmez.
type Izsiz<T> = T extends { takip: TakipEki } ? Omit<T, 'takip'> : T;
export type IzsizGoturulecek = Omit<GoturulecekCevabi, 'istekler'> & { istekler: Izsiz<GoturulecekCevabi['istekler'][number]>[] };
export type IzsizKutu = Omit<TeslimKutusuCevabi, 'isteklerim' | 'bendenIstenenler'> & { isteklerim: MalzemeIstegi[]; bendenIstenenler: MalzemeIstegi[] };
const ekle = <T extends { id: number }>(l: readonly T[], m: ReadonlyMap<number, TakipEki>): (T & { takip?: TakipEki })[] => l.map((x) => { const takip = m.get(x.id); return takip === undefined ? x : { ...x, takip }; });
const istegeEkle = <T extends { id: number }>(l: readonly T[], m: ReadonlyMap<number, TakipEki>): (T & { takip: TakipEki })[] => l.map((x) => ({ ...x, takip: m.get(x.id)! }));
export async function kutuyaTakipEkle(db: Db, k: Kullanici, c: IzsizKutu): Promise<TeslimKutusuCevabi> {
  const iz = await izleriOku(db, await gorusu(db, k), { istekler: [...c.isteklerim, ...c.bendenIstenenler].map((i) => i.id), teslimler: [...c.gelenler, ...c.gonderdiklerim, ...(c.okutarakAlinanlar ?? [])].map((t) => t.id), sepet: [] });
  return { ...c, gelenler: ekle(c.gelenler, iz.teslim), gonderdiklerim: ekle(c.gonderdiklerim, iz.teslim), isteklerim: istegeEkle(c.isteklerim, iz.istek), bendenIstenenler: istegeEkle(c.bendenIstenenler, iz.istek),
    ...(c.okutarakAlinanlar === undefined ? {} : { okutarakAlinanlar: ekle(c.okutarakAlinanlar, iz.teslim) }) };
}
export async function goturulecegeTakipEkle(db: Db, k: Kullanici, c: IzsizGoturulecek): Promise<GoturulecekCevabi> {
  return { ...c, istekler: istegeEkle(c.istekler, (await izleriOku(db, await gorusu(db, k), { istekler: c.istekler.map((i) => i.id), teslimler: [], sepet: [] })).istek) };
}
export async function sepeteTakipEkle(db: Db, k: Kullanici, c: SepetCevabi): Promise<SepetCevabi> {
  return { ...c, satirlar: ekle(c.satirlar, (await izleriOku(db, await gorusu(db, k), { istekler: [], teslimler: [], sepet: c.satirlar.map((x) => x.id) })).sepet) };
}
export async function isteklereTakipEkle<T extends { id: number }>(db: Db, k: Kullanici, l: readonly T[]): Promise<(T & { takip?: TakipEki })[]> {
  return ekle(l, (await izleriOku(db, await gorusu(db, k), { istekler: l.map((i) => i.id), teslimler: [], sepet: [] })).istek);
}
