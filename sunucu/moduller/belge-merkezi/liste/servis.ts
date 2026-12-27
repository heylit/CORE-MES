import type { Db } from '#cekirdek/db.ts';
import { aramaSade, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import type { SuzgecSutunu, SutunSecimi } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import type { GrupSayilariCevabi, GrupSuzgeci, SuzgecDegerleriCevabi, SuzgecDegerleriSuzgeci } from '#paylasilan/sozlesme/belge-listesi.ts';
import { ADLI_BAGLAR, BAGSIZ_ADI, BAG_ADI, REVIZYON_GORUNUMLERI } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import { BAG_MODULLERI, BELGE_TURLERI, KULLANIMLAR } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { BagModulu } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { turkceKarsilastir } from '#paylasilan/siralama.ts';
import { defterdeOlmayanlar, sonDuzenlenenler, sonDuzenleyenler } from '../../denetim/disari.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { kisiAdlari, kisiAdSirasi } from '../../kisiler/disari.ts';
import { kodVeAdlaKartlar, malzemeKodSirasi, malzemeOzetleri } from '../../malzemeler/disari.ts';
import type { ListeKosulu } from '../sorgular.ts';
import { bagDegeri, degerleriKes, grupSayilari as sayilariKur, kisiSayilari, secimdenBagKosulu } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { BagKosulu, KisiKosulu, TekListeSuzgeci } from './sorgular.ts';

const BELGE_TABLOSU = 'belge_merkezi_belge';
const ADSIZ_BAGLAR = BAG_MODULLERI.filter((m) => !(ADLI_BAGLAR as readonly BagModulu[]).includes(m));
const dolu = (metin: string | undefined): metin is string => metin !== undefined && metin !== '';
const metindeGecen = (metin: string) => { const aranan = aramaSade(metin); return (ad: string): boolean => aramaSade(ad).includes(aranan); };
const makineAdi = (ad: string): string => `${BAG_ADI.istasyonlar} ${ad}`;

async function metindenBagKosulu(db: Db, metin: string): Promise<BagKosulu> {
  const uyar = metindeGecen(metin);
  const istasyonlar = await istasyonAdlari(db, await sorgular.bagliIstasyonlar(db));
  return {
    haric: false, malzemeler: await kodVeAdlaKartlar(db, metin), istasyonlar: [...istasyonlar].filter(([, ad]) => uyar(makineAdi(ad))).map(([id]) => id),
    moduller: ADSIZ_BAGLAR.filter((m) => uyar(BAG_ADI[m])), bagsiz: uyar(BAGSIZ_ADI),
  };
}

const metindekiKisiler = async (db: Db, metin: string): Promise<number[]> =>
  [...await kisiAdlari(db, await kisiAdSirasi(db))].filter(([, ad]) => metindeGecen(metin)(ad)).map(([id]) => id);

// Düzenleyen defterden ya da (defterde satırı olmayan belgede) revizyon zamanından: listede yazan kişiyle aynı tanım.
async function kisiKosulu(db: Db, kisiler: readonly number[]): Promise<KisiKosulu> {
  const defterden = await sonDuzenlenenler(db, BELGE_TABLOSU, kisiler);
  const zamandan = await defterdeOlmayanlar(db, BELGE_TABLOSU, (await sorgular.zamandanDuzenlenenler(db, kisiler)).map((id) => ({ id })));
  return { kisiler, duzenledikleri: [...defterden, ...zamandan].map((a) => Number(a.id)) };
}

async function secilenKisiler(db: Db, s: SutunSecimi): Promise<number[]> {
  const secili = new Set(s.degerler.map(Number));
  return s.haric ? (await kisiAdSirasi(db)).filter((k) => !secili.has(k)) : [...secili];
}

// `haric`: değer listesi istenen sütunun kendi süzgeci uygulanmaz, yoksa ikinci değer seçilemez.
async function suzgeciCoz(db: Db, s: GrupSuzgeci, haric: SuzgecSutunu | null): Promise<TekListeSuzgeci> {
  const baglar: BagKosulu[] = [];
  const kisiler: KisiKosulu[] = [];
  if (haric !== 'malzeme') {
    if (s.baglar) baglar.push(secimdenBagKosulu(s.baglar));
    if (dolu(s.bagMetni)) baglar.push(await metindenBagKosulu(db, s.bagMetni));
  }
  if (haric !== 'kisi') {
    if (s.kisiler) kisiler.push(await kisiKosulu(db, await secilenKisiler(db, s.kisiler)));
    if (dolu(s.kisiMetni)) kisiler.push(await kisiKosulu(db, await metindekiKisiler(db, s.kisiMetni)));
  }
  return {
    grup: s.grup, alt: s.alt ?? null, ara: dolu(s.ara) ? { desen: icindeDeseni(s.ara), malzemeler: await kodVeAdlaKartlar(db, s.ara) } : null,
    turler: haric === 'tur' ? null : s.turler ?? null, revizyonlar: haric === 'revizyon' ? null : s.revizyonDurumu ?? null, baglar, kisiler,
  };
}

// Önce uyan belgeler bulunur, sayı ve satırlar bu kimliklerle okunur: süzgeç ifadelerinden satır sayısı kestirilemediği için ikisi tek
// sorguda olunca planlayıcı bir satır bekler ve birleşimleri her belgede baştan tarar (20.000 belgede zaman aşımı).
export const grupKosulu = async (db: Db, s: GrupSuzgeci): Promise<ListeKosulu> =>
  sorgular.kimliklerKosulu(await sorgular.uyanBelgeler(db, sorgular.tekListeKosulu(await suzgeciCoz(db, s, null))));

export async function grupSayilari(db: Db, s: GrupSuzgeci): Promise<GrupSayilariCevabi> {
  const suzgec = await suzgeciCoz(db, s, null);
  return sayilariKur(await sorgular.grupSatirlari(db, sorgular.tekListeKosulu({ ...suzgec, grup: null, alt: null })));
}

type Sayilan = { deger: string; sayi: number }[];
type Degerler = Pick<SuzgecDegerleriCevabi, 'degerler' | 'fazla'>;

const TUR_DEGERLERI = BELGE_TURLERI.flatMap((t) => [t, ...KULLANIMLAR.map((k) => `${t}:${k}`)]);
const listeSirasinda = (sayilan: Sayilan, sira: readonly string[]): Degerler =>
  ({ degerler: [...sayilan].sort((a, z) => sira.indexOf(a.deger) - sira.indexOf(z.deger)).map((d) => ({ ...d, ad: null })), fazla: 0 });

async function bagDegerleri(db: Db, kosul: ListeKosulu, secili: readonly string[], metin: string | undefined): Promise<Degerler> {
  const satirlar = await sorgular.bagDegerleri(db, kosul);
  const makineler = await istasyonAdlari(db, satirlar.flatMap((s) => (s.modul === 'istasyonlar' && s.id !== null ? [s.id] : [])));
  const kartSirasi = new Map((await malzemeKodSirasi(db)).map((no, i) => [no, i]));
  // Bağsız ve adı yazılmayan bağlar başta (az), sonra stok koduna göre malzemeler, sonra makineler.
  const yer = (s: (typeof satirlar)[number]): number => (s.modul === null ? 0 : s.modul === 'malzemeler' ? 2 : s.modul === 'istasyonlar' ? 3 : 1);
  const sirali = [...satirlar].sort((a, z) => yer(a) - yer(z)
    || (a.modul === 'malzemeler' ? (kartSirasi.get(a.id ?? 0) ?? Infinity) - (kartSirasi.get(z.id ?? 0) ?? Infinity) : 0)
    || (a.modul === 'istasyonlar' ? turkceKarsilastir(makineler.get(a.id ?? 0) ?? '', makineler.get(z.id ?? 0) ?? '') : 0)
    || turkceKarsilastir(a.modul === null ? '' : BAG_ADI[a.modul], z.modul === null ? '' : BAG_ADI[z.modul]) || (a.id ?? 0) - (z.id ?? 0));
  const k = dolu(metin) ? await metindenBagKosulu(db, metin) : null;
  const uyanlar = k && new Set([...k.malzemeler.map((id) => bagDegeri('malzemeler', id)), ...k.istasyonlar.map((id) => bagDegeri('istasyonlar', id)), ...k.moduller, ...(k.bagsiz ? [bagDegeri(null, null)] : [])]);
  const { gosterilen, fazla } = degerleriKes(sirali.map((s) => ({ deger: bagDegeri(s.modul, s.id), sayi: s.sayi })), secili, (d) => uyanlar?.has(d) ?? true);

  const kimlikleri = (m: BagModulu): number[] => gosterilen.flatMap((d) => (d.deger.startsWith(`${m}:`) ? [Number(d.deger.slice(m.length + 1))] : []));
  const [kartlar, istasyonlar] = [await malzemeOzetleri(db, kimlikleri('malzemeler')), await istasyonAdlari(db, kimlikleri('istasyonlar'))];
  const ad = (deger: string): string => {
    const [modul = '', id] = deger.split(':', 2);
    if (id === undefined) return BAG_ADI[modul as BagModulu] ?? BAGSIZ_ADI;
    const kart = modul === 'malzemeler' ? kartlar.get(Number(id)) : undefined;
    if (kart !== undefined) return kart.ad === null ? kart.kod : `${kart.kod} ${kart.ad}`;
    return modul === 'istasyonlar' && istasyonlar.has(Number(id)) ? makineAdi(istasyonlar.get(Number(id)) ?? '') : BAG_ADI[modul as BagModulu];
  };
  return { degerler: gosterilen.map((d) => ({ ...d, ad: ad(d.deger) })), fazla };
}

async function kisiDegerleri(db: Db, kosul: ListeKosulu, secili: readonly string[], metin: string | undefined): Promise<Degerler> {
  const defter = new Map((await sonDuzenleyenler(db, BELGE_TABLOSU)).map((d) => [Number(d.anahtar.id), d.duzenleyenId]));
  const sayilar = kisiSayilari(await sorgular.belgeKisileri(db, kosul), defter);
  const sirali = (await kisiAdSirasi(db)).flatMap((id) => { const sayi = sayilar.get(id); return sayi === undefined ? [] : [{ deger: String(id), sayi }]; });
  const uyanlar = dolu(metin) ? new Set((await metindekiKisiler(db, metin)).map(String)) : null;
  const { gosterilen, fazla } = degerleriKes(sirali, secili, (d) => uyanlar?.has(d) ?? true);
  const adlar = await kisiAdlari(db, gosterilen.map((d) => Number(d.deger)));
  return { degerler: gosterilen.map((d) => ({ ...d, ad: adlar.get(Number(d.deger)) ?? null })), fazla };
}

// CZ-46: sütunun değerleri ve belge sayıları; çip, arama ve öteki sütunların süzgeci uygulanır, sütunun kendisininki uygulanmaz. Sütunun
// metni listeyi daraltır.
export async function suzgecDegerleri(db: Db, s: SuzgecDegerleriSuzgeci): Promise<SuzgecDegerleriCevabi> {
  const uyanlar = await sorgular.uyanBelgeler(db, sorgular.tekListeKosulu(await suzgeciCoz(db, s, s.sutun)));
  const kosul = sorgular.kimliklerKosulu(uyanlar);
  const toplam = uyanlar.length;
  switch (s.sutun) {
    case 'tur': return { ...listeSirasinda(await sorgular.turDegerleri(db, kosul), TUR_DEGERLERI), toplam };
    case 'revizyon': return { ...listeSirasinda(await sorgular.revizyonDegerleri(db, kosul), REVIZYON_GORUNUMLERI), toplam };
    case 'malzeme': return { ...await bagDegerleri(db, kosul, s.baglar?.degerler ?? [], s.bagMetni), toplam };
    case 'kisi': return { ...await kisiDegerleri(db, kosul, s.kisiler?.degerler ?? [], s.kisiMetni), toplam };
  }
}
