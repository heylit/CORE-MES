import type { Db } from '#cekirdek/db.ts';
import type { UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { emirlerinBirlesmisKollari, emrinBirlesmisKollari } from '../uretim-emirleri/disari.ts';
import { DEPODAKI_ADIM_PARCASI, RAFA_HEDEF_TURLERI, akisDuzeltBilgisi, binde, bindenMetin, parcaninCiktigiAdim, refakatEtiketi, tamAdetSayisi } from './kurallar.ts';
import type { AkisDuzeltBilgisi } from './kurallar.ts';
import { devirNedeni } from './fason-devri-kurallar.ts';
import { emirNoDe, emirNoHaritasi } from './servis/ortak.ts';
import { adimRotaYerleri } from './servis/rota-yeri.ts';
import * as adimOkumasi from './servis/adim-okumasi.ts';
import { geriAlinmazKapanislar } from './servis/geri-alma-engeli.ts';
import { teslimRotasi } from './servis/teslim-rotasi.ts';
import * as servis from './servis/uretim.ts';
import * as sorgular from './sorgular.ts';
import { uretimGirdiKaynaklari, uretimGirdiKaynaklariToplu } from './servis/girdi-kaynaklari.ts';
import * as s from './sorgular/uretim-akisi/sorgular.ts';
import { uretimAkisiStokKayitlari } from './sorgular/uretim-akisi/sorgular.ts';
import type { AkisBaslatmaAnahtari, KartAkisKaynakSatiri, StokAkisKaynakSatiri, StokAkisKonumu } from './sorgular/uretim-akisi/sorgular.ts';

export { akisGonderilecek } from './servis/uretim.ts';
export type { StokAkisKaynakSatiri, StokAkisKonumu, StokAkisTuru } from './sorgular/uretim-akisi/sorgular.ts';
export interface StokAkisSatiri extends StokAkisKaynakSatiri {
  malzeme: { id: number; ad: string; birim: string | null };
  // 4500 D2: satırda açılabilen düzeltme (yoksa null: istek ve alınmamış teslim satırı). Emrin kapanış kilidi akışta eklenir.
  duzelt: AkisDuzeltBilgisi | null;
  // Fason devrinin parça adedi (alınanda alınan); öteki satırda null.
  adet: number | null;
}
export type { AkisDuzeltBilgisi } from './kurallar.ts';

// Teslimin taşıması transferdir; hareket satırında tür durum sütunundadır.
// Genel akışta olmayan satır (akisDisi) akıştan düzeltilmez: komut da onu akışta saymaz.
function satirDuzeltmesi(s: StokAkisKaynakSatiri, kapanislar: ReadonlySet<number>): AkisDuzeltBilgisi | null {
  if (s.akisDisi) return null;
  return akisDuzeltBilgisi({
    hareketId: s.hareketId, teslimId: s.teslimId, teslimDurumu: s.teslimDurumu,
    hareketTuru: s.tur === 'hareket' ? s.durum : s.hareketId !== null ? 'transfer' : null,
    cikisNedeni: s.cikisNedeni, girisKaynagi: s.girisKaynagi, statuDegisti: s.statuDegisti,
    geriAlindi: s.geriAlindi, malKabulSatiriMi: s.malKabulSatiriMi, kaliteKarari: s.kaliteKarari, eksiKapanisi: s.tur === 'hareket' && s.hareketId !== null && kapanislar.has(s.hareketId),
  });
}

// 4666: adıma bağlanmamış emirli teslim satırında Adım parçanın çıktığı adımdır (statüsünden; statüsüz parçada boş kalır). Nereden ve
// Nereye değişmez; kayıt değişmez, yalnız gösterilen adım.
async function ciktigiAdimlar(db: Db, satirlar: StokAkisKaynakSatiri[]): Promise<StokAkisKaynakSatiri[]> {
  const adimsiz = satirlar.filter((x) => x.teslimId !== null && x.isEmriId === null && x.emirId !== null && (x.tur === 'teslim_gonderildi' || x.tur === 'teslim_kapandi'));
  if (adimsiz.length === 0) return satirlar;
  const statu = new Map((await s.teslimStatuleri(db, [...new Set(adimsiz.map((x) => x.teslimId!))])).map((t) => [t.id, t.statuId]));
  const rotalar = new Map<number, Awaited<ReturnType<typeof teslimRotasi>>>();
  const adimi = new Map<number, number | null>();
  for (const x of adimsiz) {
    const st = statu.get(x.teslimId!) ?? null;
    if (st === null || adimi.has(x.teslimId!)) continue;
    let rota = rotalar.get(x.emirId!);
    if (rota === undefined) { rota = await teslimRotasi(db, x.emirId!); rotalar.set(x.emirId!, rota); }
    adimi.set(x.teslimId!, parcaninCiktigiAdim(rota, st)?.id ?? null);
  }
  return satirlar.map((x) => (adimsiz.includes(x) && adimi.get(x.teslimId!) != null ? { ...x, isEmriId: adimi.get(x.teslimId!)! } : x));
}

// 4248 G2: üretim akışının Malzeme ve Stok satırları; malzemenin adı katalogdan (kod, yoksa ad) okunur.
export async function stokAkisKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<StokAkisSatiri[]> {
  const satirlar = await ciktigiAdimlar(db, await uretimAkisiStokKayitlari(db, p));
  const kartlar = await malzemeOzetleri(db, satirlar.map((s) => s.malzemeId));
  const kapanislar = await geriAlinmazKapanislar(db, satirlar.flatMap((s) => (s.tur === 'hareket' && s.hareketId !== null ? [{ id: s.hareketId, aciklama: s.neden }] : [])));
  return satirlar.map((s) => {
    const k = kartlar.get(s.malzemeId);
    const adedi = (miktar: string): number | null => (s.birimMiktar === null ? null : Number(tamAdetSayisi(binde(miktar), s.birimMiktar, 1)));
    const [yazilan, adet] = [adedi(s.miktar), adedi(s.karsilanan ?? s.miktar)];
    return {
      ...s, adet, neden: s.tur === 'fason_devri' ? devirNedeni({ durum: s.durum, eksikAdet: (yazilan ?? 0) - (adet ?? 0), neden: s.neden }) : s.neden, malzeme: { id: s.malzemeId, ad: [k?.kod, k?.ad].filter(Boolean).join(' ') || `Malzeme ${String(s.malzemeId)}`, birim: k?.birim ?? null },
      duzelt: satirDuzeltmesi(s, kapanislar),
    };
  });
}

// 5425: listedeki satırların refakat kartı numarası; kart bulunamayan satır cevapta yoktur. sayimlar: kartı sayımda yazılı satırlar.
export interface AkisKartNo { id: number; no: string }
export async function akisKartNolari(db: Db, g: {
  baslatmalar: readonly AkisBaslatmaAnahtari[]; hareketler: readonly number[]; teslimler: readonly number[]; kartIdleri: readonly number[];
  devirler?: { birakmalar: readonly number[]; olaylar: readonly number[] };
}): Promise<{ baslatma: Map<string, AkisKartNo>; hareket: Map<number, AkisKartNo>; teslim: Map<number, AkisKartNo>; devir: Map<string, AkisKartNo>; kart: Map<number, AkisKartNo> }> {
  const baslatmalar = await s.baslatmaKartlari(db, g.baslatmalar);
  const hareketler = await s.hareketKartlari(db, g.hareketler);
  const teslimler = await s.teslimKartlari(db, g.teslimler);
  const devirler = await s.devirKartlari(db, g.devirler?.birakmalar ?? [], g.devirler?.olaylar ?? []);
  const kartlar = await s.kartNolari(db, [...baslatmalar, ...hareketler, ...teslimler, ...devirler].flatMap((x) => x.kartId ?? []).concat(g.kartIdleri));
  const nolar = await emirNoHaritasi(db, kartlar.map((k) => k.uretimEmriId));
  const kart = new Map(kartlar.map((k) => [k.id, { id: k.id, no: k.lotNo ?? refakatEtiketi(emirNoDe(nolar, k.uretimEmriId), k.uretimEmriId, k.sira) }]));
  const bagla = <A>(l: readonly { id: A; kartId: number | null }[]): Map<A, AkisKartNo> =>
    new Map(l.flatMap((x) => { const k = x.kartId === null ? undefined : kart.get(x.kartId); return k === undefined ? [] : [[x.id, k] as const]; }));
  return { baslatma: bagla(baslatmalar), hareket: bagla(hareketler), teslim: bagla(teslimler), devir: bagla(devirler), kart };
}

// 5425: refakat kartlarının doğumu, birleşmesi ve iptali ile teslim itirazları; kart yalnız numarasıyla.
export type KartAkisSatiri = Omit<KartAkisKaynakSatiri, 'kartId' | 'digerKartId'> & { kart: AkisKartNo | null; digerKart: AkisKartNo | null };
export async function kartAkisSatirlari(db: Db, p: UretimAkisiPenceresi): Promise<KartAkisSatiri[]> {
  const satirlar = await s.kartAkisKayitlari(db, p);
  const { kart } = await akisKartNolari(db, { baslatmalar: [], hareketler: [], teslimler: [], kartIdleri: satirlar.flatMap((x) => [x.kartId, x.digerKartId].filter((k) => k !== null)) });
  const no = (id: number | null): AkisKartNo | null => (id === null ? null : kart.get(id) ?? null);
  return satirlar.map(({ kartId, digerKartId, ...x }) => ({ ...x, kart: no(kartId), digerKart: no(digerKartId) }));
}

// ---- 4248 G5: adım düzeyinde Giren/Nereden/Nereye ---------------------------------------------------------------------------
export interface AdimAnahtari { isEmriId: number; uretimEmriId: number; istasyonId: number | null }
export interface AdimYerOzeti {
  // Adımın girdisi: rota girdisi, yoksa önceki adımdan taşınan parça (statüsüyle); miktar geri alınmamış net sarf (sarf yoksa null).
  giren: { malzemeId: number; ad: string; miktar: string | null; birim: string | null } | null;
  // Son düşüldüğü konum; sarf yoksa girdi istasyonda serbestse istasyonun konumu, değilse null (ekran "İstasyonda yok" der).
  nereden: StokAkisKonumu | null;
  // Girdi için emrin bu istasyona açtığı son istek (iptal edilmemiş).
  neredenIstek: { id: number; durum: 'istendi' | 'alindi'; kaynakIstasyonId: number | null } | null;
  // Akıştan gönderilen son teslimin hedefi; yoksa adımın istasyon konumu (çıktı orada kalır).
  nereye: StokAkisKonumu | null;
  nereyeTeslim: { id: number; durum: 'yolda' | 'alindi'; hareketId: number | null } | null;
  // Adımın istasyon konumu (rota yeri: R gelene kadar adımın kendi istasyonu).
  istasyonKonumId: number | null;
}
export interface AdimGirdisi { malzemeId: number; statuId: number | null }

async function istasyonKonumlariOku(db: Db, ids: readonly number[]): Promise<Map<number, number>> {
  if (ids.length === 0) return new Map();
  return new Map((await sorgular.istasyonKonumlari(db, ids)).map((r) => [r.istasyonId, r.konumId]));
}
// Rota girdisi önce (statüsüz); yoksa önceki adımın parçası, 562 taşıma kuralıyla aynı çözümle (dallıda ilk gelen parça).
export async function adimGirdisi(db: Db, a: { isEmriId: number; uretimEmriId: number }): Promise<AdimGirdisi | null> {
  const bilgi = await servis.adimBilgisi(db, a.isEmriId);
  if (bilgi === null) return null;
  const ilk = bilgi.girdiler[0]?.malzemeNo;
  if (ilk !== undefined) return { malzemeId: ilk, statuId: null };
  const emir = await adimOkumasi.emirOzeti(db, a.uretimEmriId);
  if (emir?.malzemeNo == null) return null;
  const p = (await servis.tasinanGirdileri(db, emir.malzemeNo, bilgi, a.uretimEmriId))[0];
  return p === undefined ? null : { malzemeId: p.malzemeId, statuId: p.statuId };
}
const malzemeAdi = (k: { kod?: string | null; ad?: string | null } | undefined, id: number): string =>
  [k?.kod, k?.ad].filter(Boolean).join(' ') || `Malzeme ${String(id)}`;

export async function adimYerOzetleri(db: Db, adimlar: readonly AdimAnahtari[]): Promise<Map<number, AdimYerOzeti>> {
  const tekil = [...new Map(adimlar.map((a) => [a.isEmriId, a])).values()];
  if (tekil.length === 0) return new Map();
  const ids = tekil.map((a) => a.isEmriId);
  const sarflar = await s.adimSarflari(db, ids);
  const teslimler = new Map((await s.adimAkisTeslimleri(db, ids)).filter((t) => !t.geriAlindi).map((t) => [t.isEmriId, t]));
  const istekler = await s.emirIstasyonIstekleri(db, [...new Set(tekil.map((a) => a.uretimEmriId))]);
  const istKonum = await istasyonKonumlariOku(db, [...new Set(tekil.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])))]);
  const konumu = (a: AdimAnahtari): number | null => (a.istasyonId === null ? null : istKonum.get(a.istasyonId) ?? null);
  const girdiler = new Map<number, AdimGirdisi | null>();
  await servis.adimlariHazirla(db, ids);
  for (const a of tekil) girdiler.set(a.isEmriId, await adimGirdisi(db, a));
  const sarfi = (a: AdimAnahtari, g: AdimGirdisi | null) => (g === null ? undefined : sarflar.find((x) => x.isEmriId === a.isEmriId && x.malzemeId === g.malzemeId));
  // Sarfı yazılmamış adımın girdisi adımın kendi istasyonunda serbestse Nereden odur.
  const neredenler = new Map<number, number | null>(tekil.map((a) => [a.isEmriId, sarfi(a, girdiler.get(a.isEmriId)!)?.sonKonumId ?? null]));
  const aranan = tekil.flatMap((a) => {
    const g = girdiler.get(a.isEmriId)!, konumId = konumu(a);
    return neredenler.get(a.isEmriId) !== null || g === null || konumId === null ? [] : [{ a, g, konumId }];
  });
  const kollar = await emirlerinBirlesmisKollari(db, [...new Set(aranan.map((x) => x.a.uretimEmriId))]);
  const kaynaklar = await uretimGirdiKaynaklariToplu(db, aranan.map(({ a, g, konumId }) => (
    { malzemeId: g.malzemeId, statuId: g.statuId, uretimEmriId: a.uretimEmriId, kollar: kollar.get(a.uretimEmriId) ?? [], istasyonKonumId: konumId })), 0, false, true);
  // 4866: başka emir için getirilen hammadde bu adımın yeri değildir.
  const ham = aranan.flatMap(({ a, g }, i) => (g.statuId === null ? [{ i, malzemeId: g.malzemeId, emirler: [a.uretimEmriId, ...(kollar.get(a.uretimEmriId) ?? [])], kaynaklar: kaynaklar[i]! }] : []));
  (await servis.emreDusenHammadde(db, ham)).forEach((l, n) => { kaynaklar[ham[n]!.i] = l; });
  aranan.forEach(({ a, konumId }, i) => {
    if (kaynaklar[i]!.some((k) => k.konumId === konumId && binde(k.serbest) > 0n)) neredenler.set(a.isEmriId, konumId);
  });
  const kartlar = await malzemeOzetleri(db, [...girdiler.values()].flatMap((g) => (g === null ? [] : [g.malzemeId])));
  const konumIdleri = [...neredenler.values(), ...[...teslimler.values()].map((t) => t.hedefKonumId), ...istKonum.values()];
  const konumlar = new Map((await s.akisKonumlari(db, konumIdleri.filter((x): x is number => x !== null))).map((k) => [k.id, k]));
  return new Map(tekil.map((a) => {
    const g = girdiler.get(a.isEmriId) ?? null;
    const sarf = sarfi(a, g);
    const istek = g === null || a.istasyonId === null ? undefined
      : istekler.find((x) => x.uretimEmriId === a.uretimEmriId && x.istasyonId === a.istasyonId && x.malzemeId === g.malzemeId);
    const teslim = teslimler.get(a.isEmriId);
    const neredenId = neredenler.get(a.isEmriId) ?? null;
    const istasyonKonumId = konumu(a);
    const nereyeId = teslim?.hedefKonumId ?? istasyonKonumId;
    const kart = g === null ? undefined : kartlar.get(g.malzemeId);
    return [a.isEmriId, {
      giren: g === null ? null : { malzemeId: g.malzemeId, ad: malzemeAdi(kart, g.malzemeId), miktar: sarf?.miktar ?? null, birim: kart?.birim ?? null },
      nereden: neredenId === null ? null : konumlar.get(neredenId) ?? null,
      neredenIstek: istek === undefined ? null : { id: istek.id, durum: istek.durum === 'teslim' ? 'alindi' : 'istendi', kaynakIstasyonId: istek.kaynakIstasyonId },
      nereye: nereyeId === null ? null : konumlar.get(nereyeId) ?? null,
      nereyeTeslim: teslim === undefined ? null : { id: teslim.teslimId, durum: teslim.durum === 'teslim' ? 'alindi' : 'yolda', hareketId: teslim.hareketId },
      istasyonKonumId,
    }];
  }));
}

// STK-UA1: girdinin serbest miktarı olan konumlar, konum başına toplanır; önce adımın seçili rota giriş yeri (4248 R), sonra istasyonu, sonra önceki
// adımın istasyonu (4338), sonra depo, sonra öteki istasyonlar.
// İstasyonda yalnız kalite bekleyen ya da red miktar varsa satır pasiftir (sayımda düşülmez). Başka emre ayrılmış parti sorguda zaten yoktur.
export interface StokAkisYeri { konum: StokAkisKonumu; serbest: string | null; pasif: string | null }
export async function adimNeredenYerleri(db: Db, a: AdimAnahtari, g: AdimGirdisi): Promise<StokAkisYeri[]> {
  const istasyonKonumId = a.istasyonId === null ? null : (await istasyonKonumlariOku(db, [a.istasyonId])).get(a.istasyonId) ?? null;
  // 4337: üste birleşmiş kolun partisi de bu emrin girdisidir (4335 D2 sarfıyla aynı küme).
  const kollar = await emrinBirlesmisKollari(db, a.uretimEmriId);
  let satirlar = await uretimGirdiKaynaklari(db, g.malzemeId, g.statuId, istasyonKonumId ?? 0, a.uretimEmriId, true, true, kollar);
  // 4248 R: adımın giriş yeri (rota) önde; yer istasyon değilse kalite bekleyen ve red de okunur (istasyondaki gibi), serbest satırı yinelenmez.
  // 4338: seçilmemiş giriş önceki adımın istasyonudur; tüketim önce adımın istasyonundan olduğu için liste de onu öne alır.
  const rota = (await adimRotaYerleri(db, [a])).get(a.isEmriId), onculde = rota?.oncekiIstasyonKonumlari ?? [];
  const giris = rota === undefined || onculde.includes(rota.girisKonumId ?? -1) ? null : rota.girisKonumId;
  if (giris !== null && giris !== istasyonKonumId) {
    satirlar = [...satirlar.filter((x) => x.konumId !== giris),
      ...(await uretimGirdiKaynaklari(db, g.malzemeId, g.statuId, giris, a.uretimEmriId, false, true, kollar)).filter((x) => x.konumId === giris)];
  }
  // 4866: istasyonda başka emir için duran hammadde bu emrin alabileceği yer değildir.
  if (g.statuId === null) satirlar = (await servis.emreDusenHammadde(db, [{ malzemeId: g.malzemeId, emirler: [a.uretimEmriId, ...kollar], kaynaklar: satirlar }]))[0]!;
  const toplam = new Map<number, { serbest: bigint; bekleyen: bigint; red: bigint }>();
  for (const x of satirlar) {
    const t = toplam.get(x.konumId) ?? { serbest: 0n, bekleyen: 0n, red: 0n };
    const m = binde(x.serbest);
    if (m > 0n) {
      if (x.kaliteDurumu === 'serbest') t.serbest += m;
      else if (x.kaliteDurumu === 'red') t.red += m;
      else t.bekleyen += m;
    }
    toplam.set(x.konumId, t);
  }
  const konumlar = new Map((await s.akisKonumlari(db, [...toplam.keys()])).map((k) => [k.id, k]));
  const grup = (k: StokAkisKonumu): number => (k.id === giris ? 0 : k.id === istasyonKonumId ? 1 : onculde.includes(k.id) ? 1.5 : k.tur === 'istasyon' || k.tur === 'uretim_cikisi' ? 3 : 2);
  const yerler: StokAkisYeri[] = [];
  for (const [id, t] of toplam) {
    const konum = konumlar.get(id);
    if (konum === undefined || (t.serbest === 0n && t.bekleyen === 0n && t.red === 0n)) continue;
    const depodaAdimParcasi = g.statuId !== null && (RAFA_HEDEF_TURLERI as readonly string[]).includes(konum.tur);
    const pasif = t.serbest > 0n ? (depodaAdimParcasi ? DEPODAKI_ADIM_PARCASI : null) : t.red > 0n ? 'Red (karantinada)' : 'Kalite kararı bekliyor';
    yerler.push({ konum, serbest: t.serbest > 0n ? bindenMetin(t.serbest) : null, pasif });
  }
  return yerler.sort((x, y) => grup(x.konum) - grup(y.konum));
}
// STK-UA2: çıktının gidebileceği iç yerler (aktif istasyon ve ara alan konumları); rota hedefini akış seçer ve öne alır.
export const akisHedefKonumlari = (db: Db): Promise<StokAkisKonumu[]> => s.akisHedefKonumlari(db);
// 4248 R: rota hedefi akış hedef listesinde yoksa (raf gözü, depo zemini) adı ve türü buradan.
export const akisKonumlariOku = (db: Db, idler: readonly number[]): Promise<StokAkisKonumu[]> => s.akisKonumlari(db, idler);
export { adimRotaYerleri, type AdimRotaYeri } from './servis/rota-yeri.ts';
export async function istasyonKonumuOku(db: Db, istasyonId: number): Promise<number | null> {
  return (await istasyonKonumlariOku(db, [istasyonId])).get(istasyonId) ?? null;
}
