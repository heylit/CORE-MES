import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { cm1Coz } from '#paylasilan/etiket-kodu.ts';
import { aramaSade, basDeseni, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import { kodTuru, okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';
import { BUL_SINIRI, type BulCevabi, type Bulunan, type KayitTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { malzemeAra, malzemeOzetleri } from '../malzemeler/disari.ts';
import { koliKalemleri } from '../sevkiyat/disari.ts';
import { etiketAdaylari, malzemeKartiEngelleri, malzemeKartlari, partininKarti, refakatPartisi, teslimEtiketleri, type EtiketAdayi, type MalzemeKartiEngeli } from '../stok/disari.ts';
import { emirNolari, hataliKaydi, hataliKayitlari, kayitAramaKaynaklari as emirKaynaklari } from '../uretim-emirleri/disari.ts';
import { bulmaNedeni, defterTuru, hataliAdayi, onekliKodMu } from './kurallar.ts';
import { rafSecenekleri } from './servis.ts';
import { sonBasimlar } from './sorgular.ts';

type Aday = Omit<Bulunan, 'basim'>;
const birlestir = (...p: readonly (string | null | undefined)[]): string => p.filter((x) => x !== null && x !== undefined && x !== '').join(' · ');

// 4871: Etiket Merkezi'nin tek arama ve okutma kutusu. Önekli (okutulan) kod yalnız gösterdiği kaydı bulur; elle yazılan metin her türde
// aranır ve uyanların hepsi döner. Hiçbir şey basılmaz.
export async function bul(db: Db, kullanici: Kullanici, ham: string): Promise<BulCevabi> {
  const q = okutmaDuzelt(ham.trim());
  const { adaylar, neden } = onekliKodMu(q) ? await okutulan(db, kullanici, q) : await yazilan(db, kullanici, q);
  const basimlar = new Map<KayitTuru, Map<number, string>>();
  for (const tur of new Set(adaylar.map((a) => a.tur))) basimlar.set(tur, await sonBasimlar(db, defterTuru(tur), adaylar.filter((a) => a.tur === tur).map((a) => a.id)));
  return {
    kayitlar: adaylar.map((a) => ({ ...a, basim: basimlar.get(a.tur)?.get(a.id) ?? null })),
    neden: adaylar.length > 0 ? null : neden ?? bulmaNedeni(q),
  };
}

interface Bulma { adaylar: Aday[]; neden?: string }
async function okutulan(db: Db, kullanici: Kullanici, q: string): Promise<Bulma> {
  const ozet = cm1Coz(q);
  // Hatalı parça ve koli kodunda etiketin kendi kaydı ayrı alandadır (HP, KOL); ilk alan emri gösterebilir.
  const alan = (anahtar: string): number | null => { const d = ozet?.alanlar.find((a) => a.anahtar === anahtar)?.deger ?? ''; return /^\d{1,9}$/.test(d) ? Number(d) : null; };
  const hataliId = alan('HP');
  if (hataliId !== null) { const h = await hataliKaydi(db, hataliId); return { adaylar: h ? [hataliAdayi(h)] : [] }; }
  const koliId = alan('KOL');
  if (koliId !== null) {
    const kalemler = await koliKalemleri(db, [koliId]);
    return { adaylar: kalemler.map((k) => ({ tur: 'sevk-koli', id: k.kalemId, baslik: birlestir(k.firmaAdi, k.belgeNo) || `Kalem ${String(k.kalemId)}`, ayrinti: 'Sevk kolisi' })) };
  }
  const t = kodTuru(q);
  const turde = async (metin: string, ...turler: KayitTuru[]): Promise<Bulma> =>
    kartlariAyikla(db, (await numarayla(db, metin, [])).filter((a) => turler.includes(a.tur) && aramaSade(a.baslik) === aramaSade(metin)));
  switch (t.tur) {
    case 'lot': {
      const l = await turde(t.deger, 'lot', 'malzeme-karti');
      const kart = l.adaylar.length > 0 || l.neden !== undefined ? null : await partininKarti(db, t.deger);
      return kart === null ? l : kartla(db, kart);
    }
    case 'konum': return turde(t.deger, 'konum', 'istasyon');
    case 'raf': return { adaylar: (await rafAdaylari(db, t.deger)).filter((r) => aramaSade(r.baslik) === aramaSade(t.deger)) };
    case 'refakat-partisi': return kartla(db, Number(t.deger));
    case 'teslim': {
      if (t.bicim === 'no') return turde(t.deger, 'teslim');
      const [x] = await teslimEtiketleri(db, [Number(t.deger)]);
      if (x === undefined) return { adaylar: [] };
      return x.durum === 'iptal' ? { adaylar: [], neden: `${x.no} iptal edildi.` } : { adaylar: [{ tur: 'teslim', id: x.id, baslik: x.no, ayrinti: birlestir(x.malzemeKod, x.malzemeAd, x.emirNo) }] };
    }
    case 'malzeme': {
      const emirId = alan('UE');
      if (emirId !== null) return uretimEtiketleri(db, kullanici, Number(t.deger), emirId);
      return { adaylar: [...(await malzemeOzetleri(db, [Number(t.deger)])).values()].map(malzemeAdayi) };
    }
    case 'uretim-emri': {
      return emrinkiler(db, t.bicim === 'kimlik' ? await gorulenEmir(db, kullanici, Number(t.deger)) : await gorulenEmirler(db, kullanici, t.deger));
    }
    case 'komut': case 'bilinmiyor': return { adaylar: [] };
  }
}
// Hatalı parçanın lotunda basılacak kâğıt hatalı parça etiketidir; öteki engelde neden yazılır.
async function engelli(db: Db, engel: MalzemeKartiEngeli): Promise<Bulma> {
  const h = engel.hataliKaydiId === null ? null : await hataliKaydi(db, engel.hataliKaydiId);
  return h === null ? { adaylar: [], neden: `${engel.no} ${engel.neden}.` } : { adaylar: [hataliAdayi(h)] };
}
// Kartı basılamayan lot adaylardan düşer; bir kayıt iki yoldan geldiyse bir kez kalır.
async function kartlariAyikla(db: Db, adaylar: readonly Aday[]): Promise<Bulma> {
  const engeller = await malzemeKartiEngelleri(db, adaylar.flatMap((a) => (a.tur === 'malzeme-karti' ? [a.id] : [])));
  const kalan = new Map<string, Aday>();
  let neden: string | undefined;
  for (const a of adaylar) {
    const engel = a.tur === 'malzeme-karti' ? engeller.get(a.id) : undefined;
    const b = engel === undefined ? { adaylar: [a] } : await engelli(db, engel);
    neden ??= b.neden;
    for (const x of b.adaylar) kalan.set(`${x.tur}:${String(x.id)}`, x);
  }
  return { adaylar: [...kalan.values()], ...(neden === undefined ? {} : { neden }) };
}
// RP kodu üretim lotunda malzeme kartını, eski kartta refakat kartını gösterir; basılamayan kartın nedeni yazılır.
async function kartla(db: Db, id: number): Promise<Bulma> {
  const [k] = await malzemeKartlari(db, [id]);
  if (k) return { adaylar: [{ tur: 'malzeme-karti', id, baslik: k.no, ayrinti: birlestir(k.malzemeKod, k.malzemeAd, k.emirNo) }] };
  const engel = (await malzemeKartiEngelleri(db, [id])).get(id);
  if (engel) return engelli(db, engel);
  const r = await refakatPartisi(db, id);
  if (r === null) return { adaylar: [] };
  return r.durum === 'iptal' ? { adaylar: [], neden: `${r.etiket} iptal edildi.` } : { adaylar: [{ tur: 'refakat-partisi', id, baslik: r.etiket, ayrinti: 'Refakat kartı' }] };
}

// Emrin arama yetkisi kaynağın kendi kuralıdır: kişinin göremediği emrin kayıtları emirle bulunmaz.
async function gorulenEmirler(db: Db, kullanici: Kullanici, q: string): Promise<number[]> {
  const istek = { q, sade: aramaSade(q), icindeDeseni: icindeDeseni(q), basDeseni: basDeseni(q), sinir: BUL_SINIRI, kullanici: { id: kullanici.id, islemler: kullanici.islemler } };
  const emirler: number[] = [];
  for (const k of emirKaynaklari) if (k.yetki.some((i) => kullanici.islemler.includes(i))) emirler.push(...(await k.ara(db, istek)).map((e) => Number(e.anahtar)));
  return emirler;
}

// Kimliği okutulan emir, kişi görebiliyorsa.
async function gorulenEmir(db: Db, kullanici: Kullanici, id: number): Promise<number[]> {
  const no = (await emirNolari(db, [id])).get(id);
  return no === undefined ? [] : (await gorulenEmirler(db, kullanici, no)).filter((e) => e === id);
}
// Üretim etiketinin kodu malzemesini ve emrini taşır, kendi numarasını taşımaz: emrin o malzemedeki etiketleri listelenir, kişi seçer.
async function uretimEtiketleri(db: Db, kullanici: Kullanici, malzemeId: number, emirId: number): Promise<Bulma> {
  const emirler = await gorulenEmir(db, kullanici, emirId);
  const l = emirler.length === 0 ? [] : await etiketAdaylari(db, { sade: '', desen: '', emirIdler: emirler, sinir: BUL_SINIRI });
  return { adaylar: await adaylariAdlandir(db, l.filter((a) => a.tur === 'uretim-etiketi' && a.malzemeId === malzemeId)), neden: 'Üretim etiketinin üstündeki ET numarasını yazın.' };
}

// Tam tutan numara her zaman önce gelir; tür başına en çok BUL_SINIRI kayıt.
async function yazilan(db: Db, kullanici: Kullanici, q: string): Promise<Bulma> {
  const emirler = await gorulenEmirler(db, kullanici, q);
  return kartlariAyikla(db, [
    ...await numarayla(db, q, emirler),
    ...await hatalilar(db, emirler),
    ...await rafAdaylari(db, q),
    ...(await malzemeAra(db, { metin: q, sayfa: 1, sayfaBoyu: BUL_SINIRI })).satirlar.map((m) => malzemeAdayi(m)),
  ]);
}
const emrinkiler = async (db: Db, idler: number[]): Promise<Bulma> => kartlariAyikla(db, [...await adaylariAdlandir(db, await etiketAdaylari(db, { sade: '', desen: '', emirIdler: idler, sinir: BUL_SINIRI })), ...await hatalilar(db, idler)]);
const numarayla = async (db: Db, metin: string, emirIdler: readonly number[]): Promise<Aday[]> =>
  adaylariAdlandir(db, await etiketAdaylari(db, { sade: aramaSade(metin), desen: icindeDeseni(metin), emirIdler, sinir: BUL_SINIRI }));

async function hatalilar(db: Db, emirIdler: readonly number[]): Promise<Aday[]> {
  const l = new Map<number, Aday>();
  for (const emirId of emirIdler) for (const h of (await hataliKayitlari(db, { acik: false, emirId })).slice(0, BUL_SINIRI)) l.set(h.id, hataliAdayi(h));
  return [...l.values()].slice(0, BUL_SINIRI);
}
async function rafAdaylari(db: Db, metin: string): Promise<Aday[]> {
  const aranan = aramaSade(metin);
  return (await rafSecenekleri(db)).raflar.filter((r) => aramaSade(r.kod).includes(aranan) || aramaSade(r.ad).includes(aranan)).slice(0, BUL_SINIRI)
    .map((r) => ({ tur: 'raf', id: r.id, baslik: r.kod, ayrinti: birlestir('Raf', r.ad === r.kod ? null : r.ad) }));
}
const malzemeAdayi = (m: { id: number; kod: string; ad: string | null }): Aday => ({ tur: 'malzeme', id: m.id, baslik: m.kod, ayrinti: m.ad ?? '' });

async function adaylariAdlandir(db: Db, l: readonly EtiketAdayi[]): Promise<Aday[]> {
  const malzemeler = await malzemeOzetleri(db, [...new Set(l.flatMap((a) => (a.malzemeId === null ? [] : [a.malzemeId])))]);
  const nolar = await emirNolari(db, [...new Set(l.flatMap((a) => (a.uretimEmriId === null ? [] : [a.uretimEmriId])))]);
  return l.map((a) => {
    const m = a.malzemeId === null ? undefined : malzemeler.get(a.malzemeId);
    const emirNo = a.uretimEmriId === null ? null : nolar.get(a.uretimEmriId) ?? null;
    return {
      tur: a.tur, id: a.id, baslik: a.tur === 'refakat-partisi' ? `${emirNo ?? ''}-P${String(a.sira ?? '')}` : a.no ?? String(a.id),
      ayrinti: birlestir(a.ad, m?.kod, m?.ad, a.tur === 'refakat-partisi' ? a.no : emirNo),
    };
  });
}
