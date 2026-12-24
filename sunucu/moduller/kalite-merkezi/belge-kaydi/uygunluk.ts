import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KmBelgeCikarCevabi, KmUygunlukCevabi, KmUygunlukIcerigi, KmUygunlukSevki } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { uygunlukKagidi } from '#paylasilan/uygunluk-belgesi.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirlerinSevkleri, sevkIzleri } from '../../sevkiyat/disari.ts';
import { emirlerinGecerliLotlari } from '../../stok/disari.ts';
import { bolunmeAileleri, emirlerinParcaRevizyonlari, emirNolari, isEmriOzetleri, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { HATALI_NCR_KAYNAGI, HATALI_NCR_TANIM_ONEKI, sapmaSayilanMrb } from '../kurallar.ts';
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

// Emrin ayrıldığı işler, yakından uzağa: parçalar bölünmeden önce onların adımlarından geçti.
async function atalar(db: Db, uretimEmriId: number): Promise<number[]> {
  const ust = new Map((await bolunmeAileleri(db, [uretimEmriId], true)).map((u) => [u.id, u.ustId]));
  const sonuc: number[] = [];
  for (let id = ust.get(uretimEmriId) ?? null; id !== null && !sonuc.includes(id); id = ust.get(id) ?? null) sonuc.push(id);
  return sonuc;
}

// Müşteriye bildirilecek sapmalar: ölçüsü sınır dışıyken kabul edilen numune ve ilk parça, parçası kabul ya da tamirle bırakılan uygunsuzluk.
// Başka emrin satırı onun numarasıyla başlar. Atanın bölünmeden sonraki sapması da girer: eksik bildirmek fazladan bildirmekten ağırdır.
async function sapmalar(db: Db, uretimEmriId: number, emirIdler: readonly number[]): Promise<string[]> {
  const nolar = await emirNolari(db, emirIdler);
  const idler = new Map([...nolar].map(([id, no]) => [no, id]));
  const on = (id: number | null): string => (id === null || id === uretimEmriId ? '' : `${nolar.get(id) ?? ''} `);
  const ilkParcalar = await sorgular.sinirDisiIlkParcalar(db, emirIdler);
  const adimlar = await isEmriOzetleri(db, ilkParcalar.flatMap((p) => p.isEmriId ?? []));
  const op = (isEmriId: number | null): string => { const a = isEmriId === null ? undefined : adimlar.get(isEmriId); return a === undefined ? '' : `Op ${String(a.opNo)}: `; };
  const ncrler = await emreBagliNcrler(db, emirIdler, [...nolar.values()], { kaynak: HATALI_NCR_KAYNAGI, onek: HATALI_NCR_TANIM_ONEKI });
  const govdeler = new Map((await sorgular.ncrGovdeleri(db, ncrler.map((n) => n.kimlik))).map((n) => [n.kimlik, n.govde]));
  return [
    ...(await sorgular.sapmaliNumuneler(db, emirIdler)).map((n) => `${on(n.emirId)}Op ${String(n.opNo)}: ${String(n.adet)} numune sapmayla kabul edildi`),
    ...ilkParcalar.map((p) => `${on(p.emirId)}${op(p.isEmriId)}ilk parça ${String(p.olcu)} sınır dışı ölçüyle onaylandı`),
    ...ncrler.sort((a, b) => a.no.localeCompare(b.no, 'tr')).flatMap((n) => {
      const mrb = sapmaSayilanMrb(govdeler.get(n.kimlik) ?? {});
      return mrb === null ? [] : [`${on(n.kaynakEmirId ?? idler.get(n.emirNo ?? n.eskiEmirNo ?? '') ?? null)}${n.no}: ${mrb}`];
    }),
  ];
}

async function icerikKur(db: Db, uretimEmriId: number, emirIdler: readonly number[]): Promise<KmUygunlukIcerigi> {
  const emir = (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId);
  if (emir === undefined) throw bulunamadi(BELGE_ILETILERI.emirYok);
  const parca = emir.malzemeNo === null ? undefined : (await malzemeOzetleri(db, [emir.malzemeNo])).get(emir.malzemeNo);
  const kurum = await sistemAyariOku(db, 'kabuk.kurum-adi');
  const ustler = await atalar(db, uretimEmriId);
  const sapmaEmirleri = new Set(emirIdler);
  for (const id of ustler) for (const e of await raporEmirleri(db, id)) sapmaEmirleri.add(e);
  const sonRaporlar = async (id: number): Promise<string[]> => {
    const turler = [await sorgular.emrinBelgeleri(db, id, 'olcum-raporu'), await sorgular.emrinBelgeleri(db, id, 'fai')];
    return turler.flatMap((r) => r.slice(0, 1).map((b) => b.no));
  };
  const kendiRaporlari = await sonRaporlar(uretimEmriId);
  const raporlar = [...kendiRaporlari];
  for (const id of ustler) raporlar.push(...await sonRaporlar(id));
  const icerik = {
    emirNo: emir.emirNo, parcaNo: parca?.kod ?? '', parcaAd: parca?.ad ?? '', revizyon: (await emirlerinParcaRevizyonlari(db, [uretimEmriId])).get(uretimEmriId)?.kod ?? null,
    kurum: typeof kurum === 'string' ? kurum : '',
    lotlar: await emirlerinGecerliLotlari(db, emirIdler),
    sevkler: await sevkler(db, uretimEmriId), sapmalar: await sapmalar(db, uretimEmriId, [...sapmaEmirleri]), raporlar,
  };
  return { ...icerik, eksikler: uygunlukEksikleri(icerik, kendiRaporlari.length > 0) };
}

export async function uygunluk(db: Db, uretimEmriId: number): Promise<KmUygunlukCevabi> {
  const emirIdler = await raporEmirleri(db, uretimEmriId);
  const icerik = await icerikKur(db, uretimEmriId, emirIdler);
  const bekleyen = await bekleyenler(db, uretimEmriId, emirIdler);
  const cikanlar = await belgeleriAdlandir(db, await sorgular.emrinBelgeleri(db, uretimEmriId, 'uygunluk'));
  const cikanSevkler = await sorgular.belgelerinSevkleri(db, uretimEmriId);
  return {
    icerik, bekleyen, kip: await belgeKipi(db), damga: damgala(icerik, bekleyen), belgeler: cikanlar.map((b) => ({ ...b, sevk: cikanSevkler.get(b.id) ?? null })),
  };
}

export async function uygunlukCikar(db: Db, kullanici: Kullanici, uretimEmriId: number, g: { damga: string; neden: string | null; kalemId: number }): Promise<KmBelgeCikarCevabi> {
  const icerik = await icerikKur(db, uretimEmriId, await raporEmirleri(db, uretimEmriId));
  if (icerik.sevkler.length === 0) throw cakisma(BELGE_ILETILERI.sevkYok);
  if (!icerik.sevkler.some((s) => s.kalemId === g.kalemId)) throw cakisma(BELGE_ILETILERI.degisti);
  const kayit = { ...icerik, kalemId: g.kalemId };
  return belgeCikar(db, kullanici, uretimEmriId, g, {
    tur: 'uygunluk', icerik, kayit, kagitlar: (b, bant, logo) => [uygunlukKagidi(kayit, b, bant, logo)],
  });
}
