import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { ArtanHedefleriCevabi, ArtanParcalarCevabi, ArtanVerCevabi, ArtanVerKomutu } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  acikEmirKimlikleri, adimliEmirAyrintisi, emirlerinBaskiRevizyonlari, emirlerinParcaRevizyonlari, lotBirlesmesiIcinEmirleriKilitle, uretimEmriOzeti, uretimEmriOzetleri, ustleriyleStoktanOnceKilitle,
} from '../../uretim-emirleri/disari.ts';
import { artanDevirEngeli, artanYeriEngeli, CIZIMSIZ, devirdeAyrilacak, type DevirIsi } from '../artan-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { artanSatirlari } from './artan-kapisi.ts';
import { ilerleyinceEksiyiKapat } from './eksi-kapat.ts';
import { paylaraBol } from './kol-emri.ts';
import { emirNoDe, emirNoHaritasi, korumali, siraliKilitle } from './ortak.ts';
import { emrinStatuPayi } from './rezerv-emri.ts';
import { adimStatusu } from './uretim.ts';
import { lotuEmreBagla } from './uretim-lotu.ts';

const SON_DEVIR_SAYISI = 20;

// 4985: bitmiş ya da iptal edilmiş işten artan işlenmiş parçalar ve son onaylar.
export async function artanParcalar(db: Db): Promise<ArtanParcalarCevabi> {
  const satirlar = (await artanSatirlari(db, null)).filter((x) => x.artanlar.length > 0);
  const devirler = await sorgular.sonArtanDevirleri(db, SON_DEVIR_SAYISI);
  const kartlar = await malzemeOzetleri(db, [...new Set([...satirlar, ...devirler].map((x) => x.malzemeId))]);
  const nolar = await emirNoHaritasi(db, [...satirlar.flatMap((x) => x.artanlar.map((a) => a.emirId)), ...devirler.flatMap((d) => [d.eskiEmirId, d.yeniEmirId])]);
  const kisiler = await kisiAdlari(db, [...new Set(devirler.map((d) => d.kisiId))]);
  const kart = (id: number): { malzemeKod: string | null; malzemeAd: string | null } => ({ malzemeKod: kartlar.get(id)?.kod ?? null, malzemeAd: kartlar.get(id)?.ad ?? null });
  return {
    satirlar: satirlar.flatMap((x) => x.artanlar.map((a) => ({
      malzemeId: x.malzemeId, ...kart(x.malzemeId), statuId: x.statuId, konumId: x.konumId, konumKod: x.konumKod, partiId: x.partiId, lotNo: x.lotNo, kaliteDurumu: x.kaliteDurumu,
      eskiEmirId: a.emirId, eskiEmirNo: emirNoDe(nolar, a.emirId), miktar: bindenMetin(a.miktar), butun: x.partiEmriId !== null, engel: satirEngeli(x),
    }))),
    devirler: devirler.map((d) => ({
      id: d.id, malzemeId: d.malzemeId, ...kart(d.malzemeId), statuId: d.statuId, konumKod: d.konumKod, lotNo: d.lotNo, miktar: d.miktar,
      eskiEmirNo: emirNoDe(nolar, d.eskiEmirId), yeniEmirNo: emirNoDe(nolar, d.yeniEmirId), kisiAd: kisiler.get(d.kisiId) ?? null, zaman: d.zaman,
    })),
  };
}
// İşin kendi adına açılmış numarasız kartı başka işe geçemez: lot bağlama yalnız numaralı lotu taşır.
export const satirEngeli = (x: { konumTuru: string; partiEmriId: number | null; uretimLotuId: number | null }): string | null =>
  artanYeriEngeli(x.konumTuru) ?? (x.partiEmriId !== null && x.uretimLotuId === null ? 'Parça, eski işin numarasız malzeme kartında; başka işe verilemez.' : null);

async function devirIsleri(db: Db, emirler: readonly number[]): Promise<Map<number, DevirIsi>> {
  const ozetler = await uretimEmriOzetleri(db, emirler);
  const secilen = await emirlerinParcaRevizyonlari(db, emirler);
  const baskidaki = await emirlerinBaskiRevizyonlari(db, emirler);
  return new Map([...ozetler].map(([id, e]) => [id, {
    emirNo: e.emirNo, acik: (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum), ustKayit: e.ustKayit, malzemeNo: e.malzemeNo, rotaRevizyonuId: e.kaynakRotaRevizyonId,
    revizyon: secilen.get(id)?.kod ?? (secilen.get(id) == null && baskidaki.get(id) == null ? CIZIMSIZ : null),
  }]));
}
export async function artanHedefleri(db: Db, eskiEmirId: number): Promise<ArtanHedefleriCevabi> {
  const eski = (await uretimEmriOzetleri(db, [eskiEmirId])).get(eskiEmirId);
  if (eski === undefined) throw bulunamadi('Üretim emri bulunamadı.');
  if (eski.malzemeNo === null) return { isler: [] };
  const adaylar = (await acikEmirKimlikleri(db)).filter((e) => e.malzemeNo === eski.malzemeNo && e.id !== eskiEmirId).map((e) => e.id);
  if (adaylar.length === 0) return { isler: [] };
  const isler = await devirIsleri(db, [eskiEmirId, ...adaylar]);
  const ozetler = await uretimEmriOzetleri(db, adaylar);
  return { isler: adaylar.map((id) => ({ uretimEmriId: id, emirNo: ozetler.get(id)!.emirNo, adet: ozetler.get(id)!.adet, engel: artanDevirEngeli(isler.get(eskiEmirId)!, isler.get(id)!) })) };
}

const ayrilani = async (db: Db, y: { malzemeId: number; statuId: number }, emir: number): Promise<bigint> =>
  (await sorgular.rezerveler(db, [y.malzemeId])).filter((r) => r.statuId === y.statuId && r.uretimEmriId === emir).reduce((t, r) => t + binde(r.miktar), 0n);
async function rotasindaMi(db: Db, emir: number, malzemeNo: number, statuId: number): Promise<boolean> {
  if (adimStatusu === null) return false;
  const oplar = (await adimliEmirAyrintisi(db, emir)).isEmirleri.map((i) => i.opNo);
  for (const opNo of oplar) if ((await adimStatusu(db, { malzemeNo, opNo, uretimEmriId: emir })) === statuId) return true;
  // Kol ilk adımında, geldiği işin bir önceki operasyonundan çıkan parçayı bekler; o operasyon kolun kendi rotasında yoktur.
  for (let ust = (await uretimEmriOzeti(db, emir))?.ustEmirId ?? null; ust !== null; ust = (await uretimEmriOzeti(db, ust))?.ustEmirId ?? null) {
    const oncekiler = (await adimliEmirAyrintisi(db, ust)).isEmirleri.map((i) => i.opNo).filter((opNo) => opNo < Math.min(...oplar));
    if (oncekiler.length > 0) return (await adimStatusu(db, { malzemeNo, opNo: Math.max(...oncekiler), uretimEmriId: ust })) === statuId;
  }
  return false;
}

export async function artaniVer(db: Db, kisiId: number, g: ArtanVerKomutu): Promise<ArtanVerCevabi> {
  const yer = { malzemeId: g.malzemeId, konumId: g.konumId, partiId: g.partiId, statuId: g.statuId, kaliteDurumu: g.kaliteDurumu };
  const { eskiEmirId, uretimEmriId } = g;
  const miktar = binde(g.miktar);
  if (eskiEmirId === uretimEmriId) throw dogrulama('Parça zaten bu işin.', 'uretimEmriId');
  const satir = async (): Promise<Awaited<ReturnType<typeof artanSatirlari>>[number] | undefined> => (await artanSatirlari(db, [yer.malzemeId]))
    .find((s) => s.konumId === yer.konumId && s.partiId === yer.partiId && s.statuId === yer.statuId && s.kaliteDurumu === yer.kaliteDurumu);
  const artani = (s: Awaited<ReturnType<typeof satir>>): bigint => {
    const olan = s?.artanlar.find((a) => a.emirId === eskiEmirId)?.miktar ?? 0n;
    if (olan < miktar) throw cakisma(olan === 0n ? 'Bu işten burada artan parça kalmamış; listeyi yenileyin.' : `Bu işten burada artan ${bindenMetin(olan)}; daha fazlası verilemez.`);
    const engel = satirEngeli(s!);
    if (engel !== null) throw cakisma(engel);
    return olan;
  };
  return korumali(async () => {
    const lot = await satir();
    if (lot !== undefined && lot.partiEmriId !== null) {
      if (artani(lot) !== miktar) throw dogrulama('Üretim lotu bütün verilir; önce lotu bölün.', 'miktar');
      await lotuEmreBagla(db, kisiId, lot.uretimLotuId!, uretimEmriId, true);
      return { devirId: null, eksiKalan: false };
    }
    await ustleriyleStoktanOnceKilitle(db, [eskiEmirId, uretimEmriId]);
    await lotBirlesmesiIcinEmirleriKilitle(db, [eskiEmirId, uretimEmriId]);
    const isler = await devirIsleri(db, [eskiEmirId, uretimEmriId]);
    const [eski, yeni] = [isler.get(eskiEmirId), isler.get(uretimEmriId)];
    if (eski === undefined || yeni === undefined) throw bulunamadi('Üretim emri bulunamadı.');
    const engel = artanDevirEngeli(eski, yeni);
    if (engel !== null) throw cakisma(engel);
    if (!await rotasindaMi(db, uretimEmriId, yeni.malzemeNo!, yer.statuId)) throw cakisma(`${yeni.emirNo} bu operasyondan çıkan parçayı beklemiyor.`);
    await siraliKilitle(db, yer);
    await sorgular.rezerveKilidi(db, yer.malzemeId);
    artani(await satir());
    const once = { ayrilan: await ayrilani(db, yer, uretimEmriId), ...await emrinStatuPayi(db, yer.malzemeId, yer.statuId, uretimEmriId) };
    const devirId = await sorgular.artanDevriYaz(db, { ...yer, miktar: bindenMetin(miktar), eskiEmirId, yeniEmirId: uretimEmriId, kisiId });
    const ayrilacak = devirdeAyrilacak(miktar, once);
    if (ayrilacak > 0n) {
      const r = { malzemeId: yer.malzemeId, statuId: yer.statuId, uretimEmriId, miktar: bindenMetin(ayrilacak) };
      await sorgular.rezerveArtir(db, r);
      await sorgular.rezerveKaydiYaz(db, { ...r, tur: 'ayir', neden: `${eski.emirNo} işinden artan parça`, kisiId });
    }
    await ilerleyinceEksiyiKapat(db, kisiId, uretimEmriId, yer.malzemeId);
    return { devirId, eksiKalan: (await emrinStatuPayi(db, yer.malzemeId, yer.statuId, uretimEmriId)).eksi > 0n };
  });
}

// Parça yeni işin adıyla aynı satırda duruyorsa eski işin artanına döner.
export async function artanDevriGeriAl(db: Db, kisiId: number, id: number): Promise<ArtanVerCevabi> {
  const d = await sorgular.artanDevriBul(db, id);
  if (d === null) throw bulunamadi('Onay bulunamadı.');
  if (d.geriAlinanId !== null) throw cakisma('Geri alma geri alınmaz; parçayı yeniden verin.');
  const yer = { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.statuId, kaliteDurumu: d.kaliteDurumu };
  const miktar = binde(d.miktar);
  return korumali(async () => {
    await ustleriyleStoktanOnceKilitle(db, [d.eskiEmirId, d.yeniEmirId]);
    await lotBirlesmesiIcinEmirleriKilitle(db, [d.eskiEmirId, d.yeniEmirId]);
    await siraliKilitle(db, yer);
    await sorgular.rezerveKilidi(db, d.malzemeId);
    if ((await sorgular.artanDevriBul(db, id))!.geriAlindi) throw cakisma('Bu onay geri alınmış.');
    const nolar = await emirNoHaritasi(db, [d.yeniEmirId, d.eskiEmirId]);
    const yeniNo = emirNoDe(nolar, d.yeniEmirId) ?? '';
    const isinki = (await paylaraBol(db, await sorgular.yerdekiEmirNetleri(db, yer))).get(d.yeniEmirId) ?? 0n;
    if (isinki < miktar) {
      throw cakisma(`${yeniNo} bu parçayı kullandı ya da taşıdı: ${d.konumKod} yerinde ${bindenMetin(isinki)} parçası var, ${bindenMetin(miktar)} gerekir. Önce sayımı düşürün ya da parçayı geri getirin.`);
    }
    const serbest = (await sorgular.halliSatirlar(db, [d.malzemeId])).find((s) => s.konumId === yer.konumId && s.partiId === yer.partiId && s.statuId === yer.statuId && s.kaliteDurumu === yer.kaliteDurumu);
    if (serbest === undefined || binde(serbest.serbest) < miktar) throw cakisma('Parça yolda; önce teslimi geri çekin.');
    await sorgular.artanDevriYaz(db, { ...yer, miktar: d.miktar, eskiEmirId: d.yeniEmirId, yeniEmirId: d.eskiEmirId, geriAlinanId: id, kisiId });
    const r = { malzemeId: yer.malzemeId, statuId: yer.statuId, uretimEmriId: d.yeniEmirId };
    const dusen = await sorgular.rezerveAzalt(db, { ...r, miktar: d.miktar });
    if (binde(dusen) > 0n) await sorgular.rezerveKaydiYaz(db, { ...r, miktar: dusen, tur: 'kaldir', neden: `${emirNoDe(nolar, d.eskiEmirId) ?? ''} işinden verilen artan parça geri alındı`, kisiId });
    return { devirId: null, eksiKalan: false };
  });
}
