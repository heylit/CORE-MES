import type { Db } from '#cekirdek/db.ts';
import { type GeriDonen, type GeriDonenNotu, karariBekleyenHataliLotlar, partiKaliteDurumuYap, uygunsuzlukAyirmalari } from '../stok/disari.ts';
import { kaydaSayilir, sayilanKirmizilar } from './etkilenen-parca-kurallar.ts';
import { geriDonenMetni, katilanlar } from './geri-donen-kurallar.ts';
import { ayrilacakMiktar, bindeMetni, ncrKarantinaMiktari, serbestBirakanMrb, UYGUNSUZLUK_KAPALI } from './kurallar.ts';
import { iadeKarariBekleyenPartiler, lotundaSayilan, metinAlani, ncrNo, ncrPartileri } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { deftereYaz } from './tutan-defteri.ts';
import { uretimParcalari } from './uretimdeki-parca.ts';

// 5488: elle geri alınan çıkışın malzemesi, lotuna ya da işine uyan açık uygunsuzluğa katılır: kırmızı olur ve kaydın defterine yazılır, kapanışta öteki
// parçasıyla birlikte sorulur. Defterde olmayan kırmızıyı hiçbir kapanış bırakmazdı. Stok çağırır ve lotları kilitler (bağ sunucu/kablolama).
// Miktarı yazılı kayıt yalnız eksiğini alır; miktarı boş kayıt lotun hepsidir, daha önce ne ayırdıysa da. Dönen: lot başına söylenecek metin.

type Govde = Record<string, unknown>;
interface Uyan { partiler: readonly number[]; uretimEmriId: number | null; istenen: bigint | null; uyar: (d: GeriDonen) => boolean }
async function kaydaUyanlar(db: Db, kimlik: string, govde: Govde): Promise<Uyan | null> {
  const anahtar = { lotNo: metinAlani(govde.lot), emirNo: metinAlani(govde.emir), parcaNo: metinAlani(govde.parcaNo) };
  const { partiler: lotun, uretimEmriId } = await ncrPartileri(db, anahtar);
  const ayirmalar = await uygunsuzlukAyirmalari(db, await sorgular.karantinaHareketleri(db, kimlik)), miktarBos = ncrKarantinaMiktari(govde.miktar) === null;
  const uretimdeki = await uretimParcalari(db, anahtar, uretimEmriId, lotun, [...ayirmalar, ...sayilanKirmizilar(govde)]);
  if (lotun.length === 0 && (miktarBos || uretimdeki.emirler.length === 0)) return null;
  const partiler = [...lotun, ...uretimdeki.lotlar];
  const sayilir = (x: { partiId: number; uretimEmriId?: number | null }): boolean => partiler.includes(x.partiId) && kaydaSayilir(x, { lotun, emirler: uretimdeki.emirler });
  const yapilan = [...ayirmalar, ...await lotundaSayilan(db, sayilanKirmizilar(govde), partiler, anahtar.lotNo)].filter(sayilir).reduce((t, x) => t + x.miktar, 0n);
  // Hammaddenin lotunda duran işlenmiş parça kayda işin adıyla uyar; miktarı boş kayıt onu ayırmaz.
  const isin = (d: GeriDonen): boolean => !miktarBos && d.statuId !== null && d.uretimEmriId !== null && uretimdeki.emirler.includes(d.uretimEmriId) && (anahtar.lotNo === null || d.lotNo === anahtar.lotNo);
  return { partiler, uretimEmriId, istenen: miktarBos ? null : ayrilacakMiktar(govde.miktar, yapilan), uyar: (d) => lotun.includes(d.partiId) || isin(d) };
}

async function kaydaKat(db: Db, kisiId: number, kayit: { kimlik: string; govde: Govde }, uretimEmriId: number | null, donenler: readonly GeriDonen[]): Promise<void> {
  for (const d of donenler) {
    const yazilan = await partiKaliteDurumuYap(db, kisiId, {
      partiId: d.partiId, hedef: 'red', aciklama: `Uygunsuzluk ${ncrNo(kayit.kimlik, kayit.govde)} karantinası`, uretimEmriId: (d.statuId === null ? null : d.uretimEmriId) ?? uretimEmriId,
      satirlar: [{ konumId: d.konumId, statuId: d.statuId, kaliteDurumu: d.kalite, miktar: bindeMetni(d.miktar) }],
    });
    for (const y of yazilan) await deftereYaz(db, kayit.kimlik, y.hareketId, kisiId);
  }
}

// Çıkıştan sonra, parçasını bırakmayan bir kararla kapanmış son uygunsuzluk: dönen malzemenin karara girip girmediği kayıttan bilinmez. Kapanmış kayıt
// yeniden açılamadığından ona yazılmaz, yazılsa kırmızının çıkış yolu kalmazdı.
async function kapananKayit(db: Db, donenler: readonly GeriDonen[]): Promise<{ no: string; karar: string } | null> {
  const lot = donenler[0]!, kapananlar = (await sorgular.lotlarinKapanmisNcrleri(db, [lot.lotNo], UYGUNSUZLUK_KAPALI)).filter((k) => serbestBirakanMrb(k.govde) === null);
  const anlar = new Map(kapananlar.length === 0 ? [] : (await sorgular.kapanisAnlari(db, kapananlar.map((k) => k.kimlik), UYGUNSUZLUK_KAPALI)).map((a) => [a.kimlik, BigInt(a.an)]));
  const cikis = BigInt(Date.parse(lot.cikisZamani)) * 1000n;
  for (const { kimlik, govde } of kapananlar.toReversed()) {
    if ((anlar.get(kimlik) ?? 0n) < cikis) continue;
    const { partiler } = await ncrPartileri(db, { lotNo: metinAlani(govde.lot), emirNo: metinAlani(govde.emir), parcaNo: metinAlani(govde.parcaNo) });
    if (partiler.includes(lot.partiId)) return { no: ncrNo(kimlik, govde), karar: metinAlani(govde.mrb) ?? 'kararsız' };
  }
  return null;
}

export async function geriDoneniAyir(db: Db, kisiId: number, donenler: readonly GeriDonen[]): Promise<ReadonlyMap<number, GeriDonenNotu>> {
  const partiler = [...new Set(donenler.map((d) => d.partiId))];
  // Kararı müşteri iadesinde ya da hatalı parça kaydında bekleyen lotun kararı oradadır.
  const iadeler = await iadeKarariBekleyenPartiler(db, partiler), hatalilar = await karariBekleyenHataliLotlar(db, partiler);
  let kalan = donenler.filter((d) => !iadeler.has(d.partiId) && !hatalilar.has(d.partiId));
  const katilan: { no: string; donenler: GeriDonen[] }[] = [], dolu: { no: string; uyar: Uyan['uyar'] }[] = [];
  for (const kayit of kalan.length === 0 ? [] : await sorgular.acikNcrKayitlari(db, UYGUNSUZLUK_KAPALI)) {
    const uyan = await kaydaUyanlar(db, kayit.kimlik, kayit.govde), buna = uyan === null ? [] : kalan.filter(uyan.uyar);
    if (uyan === null || buna.length === 0) continue;
    const no = ncrNo(kayit.kimlik, kayit.govde), sonuc = katilanlar(buna, uyan.istenen);
    if (sonuc.katilan.length > 0) {
      await kaydaKat(db, kisiId, kayit, uyan.uretimEmriId, sonuc.katilan);
      katilan.push({ no, donenler: sonuc.katilan });
    }
    if (sonuc.kalan.length > 0) dolu.push({ no, uyar: uyan.uyar });
    kalan = [...kalan.filter((d) => !buna.includes(d)), ...sonuc.kalan];
    if (kalan.length === 0) break;
  }
  const notlar = new Map<number, GeriDonenNotu>();
  for (const partiId of partiler) {
    const lotun = donenler.filter((d) => d.partiId === partiId), kalani = kalan.filter((d) => d.partiId === partiId);
    const not = geriDonenMetni({
      lotNo: lotun[0]!.lotNo, kalan: kalani, dolu: dolu.filter((x) => kalani.some(x.uyar)).map((x) => x.no),
      katilan: katilan.map((k) => ({ no: k.no, donenler: k.donenler.filter((d) => d.partiId === partiId) })).filter((k) => k.donenler.length > 0),
      kapanan: kalani.length === 0 ? null : await kapananKayit(db, kalani),
    });
    if (not !== null) notlar.set(partiId, not);
  }
  return notlar;
}
