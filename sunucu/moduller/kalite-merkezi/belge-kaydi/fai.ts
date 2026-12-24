import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { faiKagitlari } from '#paylasilan/fai-raporu.ts';
import type { KmBelgeCikarCevabi, KmFaiCevabi, KmFaiIcerigi, KmFaiSecimi } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { emirSiparisSatirlari } from '../../satin-alma/disari.ts';
import { siparisSatiriOzetleri } from '../../siparisler/disari.ts';
import { emirlerinGecerliLotlari, emrinPartiBelgeleri, emrinPartileri, partiKimlikleri } from '../../stok/disari.ts';
import { emirAdimlari, emirNolari, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { HATALI_NCR_KAYNAGI, HATALI_NCR_TANIM_ONEKI } from '../kurallar.ts';
import { sarfAyir } from '../ppap/kurallar.ts';
import { emreBagliNcrler } from '../sorgular.ts';
import { BELGE_ILETILERI, FAI_BELGE_TURLERI, faiEksikleri, ilkParcaninOlcumleri, sonOnayMi } from './kurallar.ts';
import { bekleyenler, belgeCikar, belgeKipi, belgeleriAdlandir, damgala, raporEmirleri, raporuKur } from './servis.ts';
import * as sorgular from './sorgular.ts';

// Yeniden ilk parça isteği terminal modülündedir ve o modül kalite-merkezi'ni ithal eder; okuyucu kablolamada bağlanır.
type YenidenIlkParcaCozucusu = (db: Db, isEmriIdler: readonly number[]) => Promise<(string | null)[]>;
let yenidenIlkParca: YenidenIlkParcaCozucusu | null = null;
export const yenidenIlkParcaCozucusuKaydet = (c: YenidenIlkParcaCozucusu | null): void => { yenidenIlkParca = c; };

type Adim = Awaited<ReturnType<typeof emirAdimlari>>[number];

// Sarf malzemesi parçada kalmaz, girmez. Birleşmiş kolların kaydı ana işindir: ölçü, malzeme, dış işlem ve NCR bütün emirlerden okunur.
async function malzemeler(db: Db, emirIdler: readonly number[]): Promise<Pick<KmFaiIcerigi, 'malzemeler' | 'lotsuzMalzeme'>> {
  const sarflar: Awaited<ReturnType<typeof emrinPartileri>> = [];
  const belgeler: Awaited<ReturnType<typeof emrinPartiBelgeleri>> = [];
  for (const id of emirIdler) { sarflar.push(...await emrinPartileri(db, id)); belgeler.push(...await emrinPartiBelgeleri(db, id)); }
  const kartlar = await malzemeOzetleri(db, [...new Set(sarflar.map((p) => p.malzemeId))]);
  const { partili, partisiz } = sarfAyir(sarflar.filter((p) => kartlar.get(p.malzemeId)?.tur !== 'sarf'));
  const tekil = [...new Map(partili.map((p) => [p.partiId, p])).values()];
  const kimlik = await partiKimlikleri(db, tekil.map((p) => p.partiId));
  return {
    malzemeler: tekil.map((p) => ({
      kod: kartlar.get(p.malzemeId)?.kod ?? '', ad: kartlar.get(p.malzemeId)?.ad ?? '', lotNo: p.lotNo, partiNo: p.tedarikciPartiNo, dokumNo: p.dokumNo,
      sertifikaNo: kimlik.get(p.partiId)?.sertifikaNo ?? null, belgeler: [...new Set(belgeler.filter((b) => b.partiId === p.partiId).map((b) => b.ad))],
    })),
    lotsuzMalzeme: partisiz,
  };
}

async function ozelProsesler(db: Db, adimlar: readonly Adim[]): Promise<KmFaiIcerigi['ozelProsesler']> {
  const fason = adimlar.filter((a) => a.fason);
  const siparisler = await emirSiparisSatirlari(db, [], fason.map((a) => a.isEmriId));
  return fason.flatMap((a) => {
    const bagli = siparisler.filter((s) => s.isEmriId === a.isEmriId);
    return bagli.length === 0
      ? [{ opNo: a.opNo, ad: a.ad, firma: null, siparisNo: null }]
      : bagli.map((s) => ({ opNo: a.opNo, ad: a.ad, firma: s.tedarikciAdi, siparisNo: s.siparisNo }));
  });
}

async function icerikKur(db: Db, uretimEmriId: number, faiNedeni: KmFaiSecimi['faiNedeni'] | undefined): Promise<KmFaiIcerigi> {
  const emirIdler = await raporEmirleri(db, uretimEmriId);
  const adimlar: Adim[] = [];
  const olcumler: sorgular.IlkParcaOnayOlcumu[] = [];
  for (const id of emirIdler) {
    const emrin = await emirAdimlari(db, [id]);
    adimlar.push(...emrin);
    olcumler.push(...await sorgular.ilkParcaOnayOlcumleri(db, id, emrin, await yenidenIlkParca?.(db, emrin.map((a) => a.isEmriId)) ?? emrin.map(() => null)));
  }
  const rapor = await raporuKur(db, uretimEmriId, emirIdler, () => Promise.resolve(new Map(
    [...ilkParcaninOlcumleri(olcumler, sonOnayMi(faiNedeni))].map(([balonId, o]) => [balonId, { ...o, adet: 1, enAz: null, enCok: null, disi: 0, yanlis: 0 }]),
  )));
  const emir = (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId)!;
  const siparis = emir.siparisSatiriId === null ? undefined : (await siparisSatiriOzetleri(db, [emir.siparisSatiriId])).get(emir.siparisSatiriId);
  const nolar = await emirNolari(db, emirIdler);
  const kurum = await sistemAyariOku(db, 'kabuk.kurum-adi');
  const icerik = {
    rapor, kurum: typeof kurum === 'string' ? kurum : '',
    musteri: siparis === undefined ? null : (await firmaAdlari(db, [siparis.firmaId])).get(siparis.firmaId) ?? null,
    siparisNo: siparis?.siparisNo ?? null,
    lotlar: await emirlerinGecerliLotlari(db, emirIdler),
    ...await malzemeler(db, emirIdler),
    ozelProsesler: await ozelProsesler(db, adimlar),
    belgeler: await sorgular.faiBelgeleri(db, { emirKimlikleri: emirIdler.map((id) => `ue-${String(id)}`), emirNolari: [...nolar.values()], parcaNo: rapor.parcaNo }, FAI_BELGE_TURLERI),
    ncrler: (await emreBagliNcrler(db, emirIdler, [...nolar.values()], { kaynak: HATALI_NCR_KAYNAGI, onek: HATALI_NCR_TANIM_ONEKI })).map((n) => n.no).sort((a, b) => a.localeCompare(b, 'tr')),
  };
  return { ...icerik, eksikler: faiEksikleri(icerik, tesisGunu(new Date())) };
}

export async function fai(db: Db, uretimEmriId: number, faiNedeni?: KmFaiSecimi['faiNedeni']): Promise<KmFaiCevabi> {
  const icerik = await icerikKur(db, uretimEmriId, faiNedeni);
  const bekleyen = await bekleyenler(db, uretimEmriId, await raporEmirleri(db, uretimEmriId));
  return {
    icerik, bekleyen, kip: await belgeKipi(db), damga: damgala(icerik, bekleyen), belgeler: await belgeleriAdlandir(db, await sorgular.emrinBelgeleri(db, uretimEmriId, 'fai')),
  };
}

export async function faiCikar(db: Db, kullanici: Kullanici, uretimEmriId: number, g: KmFaiSecimi & { damga: string; neden: string | null }): Promise<KmBelgeCikarCevabi> {
  const icerik = await icerikKur(db, uretimEmriId, g.faiNedeni);
  if (icerik.rapor.satirlar.length === 0) throw cakisma(BELGE_ILETILERI.olcuYok);
  if (icerik.rapor.satirlar.every((s) => s.son === null)) throw cakisma(BELGE_ILETILERI.ilkParcaYok);
  const secim: KmFaiSecimi = { faiNedeni: g.faiNedeni, kapsam: g.kapsam };
  return belgeCikar(db, kullanici, uretimEmriId, g, {
    tur: 'fai', icerik, kayit: { ...icerik, ...secim }, kagitlar: (b, bant, logo) => faiKagitlari(icerik, secim, b, bant, logo),
  });
}
