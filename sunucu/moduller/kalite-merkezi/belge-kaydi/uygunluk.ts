import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KmBelgeCikarCevabi, KmUygunlukCevabi, KmUygunlukIcerigi, KmUygunlukSevki } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { uygunlukKagidi } from '#paylasilan/uygunluk-belgesi.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirlerinSevkleri, sevkIzleri } from '../../sevkiyat/disari.ts';
import { emirlerinGecerliLotlari } from '../../stok/disari.ts';
import { emirlerinParcaRevizyonlari, emirNolari, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { HATALI_NCR_KAYNAGI, HATALI_NCR_TANIM_ONEKI, serbestBirakanMrb } from '../kurallar.ts';
import { emreBagliNcrler } from '../sorgular.ts';
import { BELGE_ILETILERI, uygunlukEksikleri } from './kurallar.ts';
import { bekleyenler, belgeCikar, belgeKipi, belgeleriAdlandir, damgala, raporEmirleri } from './servis.ts';
import * as sorgular from './sorgular.ts';

async function sevkler(db: Db, uretimEmriId: number): Promise<KmUygunlukSevki[]> {
  const liste = (await emirlerinSevkleri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  const izler = await sevkIzleri(db, liste.map((s) => ({ anahtar: s.kalemId, kalemId: s.kalemId, isId: s.isId, uretimEmriId })));
  return liste.map((s) => ({
    kalemId: s.kalemId, tarih: s.tarih, adet: s.adet, musteri: s.firmaAdi, siparisNo: izler.get(s.kalemId)?.siparisNo ?? null, irsaliyeNo: izler.get(s.kalemId)?.belgeNo ?? null,
  }));
}

// Müşteriye bildirilecek sapmalar: ölçüsü sınır dışıyken kabul edilen numune ve parçası olduğu gibi ya da tamirle bırakılan uygunsuzluk.
async function sapmalar(db: Db, emirIdler: readonly number[]): Promise<string[]> {
  const ncrler = await emreBagliNcrler(db, emirIdler, [...(await emirNolari(db, emirIdler)).values()], { kaynak: HATALI_NCR_KAYNAGI, onek: HATALI_NCR_TANIM_ONEKI });
  const govdeler = new Map((await sorgular.ncrGovdeleri(db, ncrler.map((n) => n.kimlik))).map((n) => [n.kimlik, n.govde]));
  return [
    ...(await sorgular.sapmaliNumuneler(db, emirIdler)).map((n) => `Op ${String(n.opNo)}: ${String(n.adet)} numune sapmayla kabul edildi`),
    ...ncrler.sort((a, b) => a.no.localeCompare(b.no, 'tr')).flatMap((n) => {
      const mrb = serbestBirakanMrb(govdeler.get(n.kimlik) ?? {});
      return mrb === null ? [] : [`${n.no}: ${mrb}`];
    }),
  ];
}

async function icerikKur(db: Db, uretimEmriId: number, emirIdler: readonly number[]): Promise<KmUygunlukIcerigi> {
  const emir = (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId);
  if (emir === undefined) throw bulunamadi(BELGE_ILETILERI.emirYok);
  const parca = emir.malzemeNo === null ? undefined : (await malzemeOzetleri(db, [emir.malzemeNo])).get(emir.malzemeNo);
  const kurum = await sistemAyariOku(db, 'kabuk.kurum-adi');
  const raporlar = [await sorgular.emrinBelgeleri(db, uretimEmriId, 'olcum-raporu'), await sorgular.emrinBelgeleri(db, uretimEmriId, 'fai')];
  const icerik = {
    emirNo: emir.emirNo, parcaNo: parca?.kod ?? '', parcaAd: parca?.ad ?? '', revizyon: (await emirlerinParcaRevizyonlari(db, [uretimEmriId])).get(uretimEmriId)?.kod ?? null,
    kurum: typeof kurum === 'string' ? kurum : '',
    lotlar: await emirlerinGecerliLotlari(db, emirIdler),
    sevkler: await sevkler(db, uretimEmriId), sapmalar: await sapmalar(db, emirIdler), raporlar: raporlar.flatMap((r) => r.slice(0, 1).map((b) => b.no)),
  };
  return { ...icerik, eksikler: uygunlukEksikleri(icerik) };
}

export async function uygunluk(db: Db, uretimEmriId: number): Promise<KmUygunlukCevabi> {
  const emirIdler = await raporEmirleri(db, uretimEmriId);
  const icerik = await icerikKur(db, uretimEmriId, emirIdler);
  const bekleyen = await bekleyenler(db, uretimEmriId, emirIdler);
  return {
    icerik, bekleyen, kip: await belgeKipi(db), damga: damgala(icerik, bekleyen), belgeler: await belgeleriAdlandir(db, await sorgular.emrinBelgeleri(db, uretimEmriId, 'uygunluk')),
  };
}

export async function uygunlukCikar(db: Db, kullanici: Kullanici, uretimEmriId: number, g: { damga: string; neden: string | null; kalemId: number }): Promise<KmBelgeCikarCevabi> {
  const icerik = await icerikKur(db, uretimEmriId, await raporEmirleri(db, uretimEmriId));
  if (icerik.sevkler.length === 0) throw cakisma(BELGE_ILETILERI.sevkYok);
  const sevk = icerik.sevkler.find((s) => s.kalemId === g.kalemId);
  if (sevk === undefined) throw cakisma(BELGE_ILETILERI.degisti);
  return belgeCikar(db, kullanici, uretimEmriId, g, {
    tur: 'uygunluk', icerik, kayit: { ...icerik, kalemId: g.kalemId }, kagitlar: (b, bant, logo) => [uygunlukKagidi(icerik, sevk, b, bant, logo)],
  });
}
