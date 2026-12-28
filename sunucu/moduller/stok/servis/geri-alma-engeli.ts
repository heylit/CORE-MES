import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { islemleriTasiyanRoller } from '../../kisiler/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { bolunmeAilesi, sayimDusmeYolu } from '../../uretim-emirleri/disari.ts';
import { ELLE_CIKIS_DURUYOR, binde, bindenMetin, donenKapanisEngeli, donenTeslimEngeli, eksiKapanisiEngeli, eksiKapanisiMi, kapatanTeslimNo, parcaninCiktigiAdim, sayilmisTeslimEngeli, teslimdenEksilen, type SayimDusmesi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { HareketHam } from '../sorgular/depo/sorgular.ts';
import { teslimRotasi } from './teslim-rotasi.ts';

// 5007: kişinin geri aldığı ya da düzelttiği hareket, duran bir sayımın dayanağı olmasın. Sayım doğruysa parça gerçekten gelmiştir; yanlışsa
// önce sayım düşer (parça yerine döner), sonra teslim geri alınır. Tek başına geri alınan hareket parçayı iki yerde sayardı.
const TERMINAL_ISLEMLERI: readonly Islem[] = ['uretim-emirleri.sayim-duzelt'];
const AKIS_ISLEMLERI: readonly Islem[] = ['uretim-emirleri.uretim-ekle', 'uretim-emirleri.sayim-duzelt'];
const SAYIM_YERLERI = ['istasyon', 'ara_alan'];

async function dusurmeYolu(db: Db, emirler: readonly number[], istasyonId: number | null, statuId: number | null): Promise<SayimDusmesi | null> {
  const yol = await sayimDusmeYolu(db, emirler, { istasyonId, oncekiOpNo: async (id) => parcaninCiktigiAdim(await teslimRotasi(db, id), statuId)?.opNo ?? null });
  return yol === null ? null : { ...yol, roller: await islemleriTasiyanRoller(db, yol.yer === 'terminal' ? TERMINAL_ISLEMLERI : AKIS_ISLEMLERI) };
}

const okunur = (l: readonly sorgular.DonenHam[]) => l.map((x) => ({ ...x, miktar: bindenMetin(binde(x.miktar)) }));
const olcusu = async (db: Db, malzemeId: number, statuId: number | null): Promise<{ parca: boolean; birim: string | null }> => (
  statuId === null ? { parca: false, birim: (await malzemeOzeti(db, malzemeId))?.birim ?? null } : { parca: true, birim: null });

// Kişinin elle yazdığı çıkışın kapanışında düşecek sayım yoktur: çıkış lotuyla geri alınır, lotu getiren taşıma ondan sonra.
export async function geriAlinmazKapanislar(db: Db, satirlar: readonly { id: number; aciklama: string | null }[]): Promise<Set<number>> {
  const kapanislar = satirlar.filter((x) => eksiKapanisiMi(x.aciklama)).map((x) => x.id);
  const elle = new Set((await sorgular.elleCikisKapanislari(db, kapanislar)).filter((x) => x.cikisId === x.id || !x.duruyor).map((x) => x.id));
  return new Set(kapanislar.filter((id) => !elle.has(id)));
}

export async function eksiKapanisiDenetle(db: Db, h: HareketHam): Promise<void> {
  if (!eksiKapanisiMi(h.aciklama)) return;
  const [elle] = await sorgular.elleCikisKapanislari(db, [h.id]);
  if (elle !== undefined) {
    if (elle.cikisId === h.id || !elle.duruyor) return;
    throw cakisma(ELLE_CIKIS_DURUYOR);
  }
  const no = kapatanTeslimNo(h.aciklama);
  const donenler = no === null ? [] : okunur(await sorgular.teslimdenDonen(db, no));
  if (no !== null && donenler.some((x) => x.konumId === (h.hedefKonumId ?? h.kaynakKonumId))) throw cakisma(donenKapanisEngeli(no, { donenler, ...await olcusu(db, h.malzemeId, donenler[0]!.statuId) }));
  const istasyonId = (await sorgular.teslimUclari(db, [h.hedefKonumId, h.kaynakKonumId].filter((x) => x !== null))).find((x) => x.istasyonId !== null)?.istasyonId ?? null;
  throw cakisma(eksiKapanisiEngeli(h.aciklama, istasyonId === null || h.uretimEmriId === null ? null : await dusurmeYolu(db, [h.uretimEmriId], istasyonId, null)));
}

// Teslimin satırı kilitliyken çağrılır: sayım da aynı satırı kilitler, biri ötekinin yazdığını görür.
// yalnizNedenli: eksiği dönen, sayılan ya da elle çıkan parça açıklıyorsa reddeder; açıklayan yoksa çağıran kendi nedenini söyler.
export async function teslimParcasiDenetle(db: Db, h: HareketHam, yalnizNedenli = false): Promise<void> {
  if (h.tur !== 'transfer' || h.hedefKonumId === null) return;
  const t = await sorgular.hareketinTeslimi(db, h.id);
  if (t === null) return;
  if (!SAYIM_YERLERI.includes((await sorgular.konumBul(db, h.hedefKonumId))?.tur ?? '')) return;
  const satir = { malzemeId: h.malzemeId, konumId: h.hedefKonumId, partiId: h.hedefPartiId ?? h.partiId, statuId: h.hedefStatuId, kaliteDurumu: h.hedefKaliteDurumu ?? 'serbest' as const };
  const bakiye = binde((await sorgular.bakiyeKilitle(db, satir.malzemeId, satir.konumId, satir.partiId, satir.statuId, satir.kaliteDurumu))?.miktar ?? '0');
  const aile = h.uretimEmriId === null ? [] : [...new Set([h.uretimEmriId, ...(await bolunmeAilesi(db, h.uretimEmriId)).map((x) => x.emirId)])];
  const netler = (await sorgular.yerdekiEmirNetleri(db, satir)).map((n) => ({ isin: aile.includes(n.uretimEmriId), net: binde(n.net) }));
  const topla = (x: readonly bigint[]) => x.reduce((a, b) => a + b, 0n);
  const yolda = binde(await sorgular.yoldaAyrilan(db, satir.malzemeId, satir.konumId, satir.partiId, satir.statuId, satir.kaliteDurumu));
  const eksik = teslimdenEksilen({
    miktar: binde(h.miktar), bakiye, oteki: satir.partiId === null ? topla(netler.map((n) => (n.isin || n.net >= 0n ? 0n : -n.net))) : 0n,
    net: h.uretimEmriId === null ? null : topla(netler.map((n) => (n.isin ? n.net : 0n))), emirsiz: bakiye - yolda - topla(netler.map((n) => n.net)),
  });
  if (eksik === 0n) return;
  const olcu = await olcusu(db, h.malzemeId, satir.statuId);
  const donenler = okunur(await sorgular.satirdanDonen(db, { ...satir, hareketId: h.id }));
  const donen = topla(donenler.map((x) => binde(x.miktar)));
  const gonderilen = donen === 0n ? 0n : binde(await sorgular.cikisYerineGonderilen(db, { ...satir, hareketId: h.id }));
  // Eksiğin hepsi dönenle (ve sonradan geri gönderilenle) açıklanıyorsa düşecek sayım yoktur.
  if (donen > 0n && eksik <= donen + gonderilen) throw cakisma(donenTeslimEngeli({ donenler, ...olcu, kalanVar: eksik < binde(h.miktar) }));
  const kullananlar = aile.length === 0 ? [] : await sorgular.satirdanSayanlar(db, { ...satir, emirler: aile });
  if (yalnizNedenli && kullananlar.length === 0) return;
  // Elle yazılan çıkış eksiği açıklıyorsa sayım doğrudur: önce o çıkış geri alınır.
  const elle = topla(kullananlar.filter((x) => x.elle).map((x) => binde(x.miktar)));
  const sayanlar = elle >= eksik - donen ? [] : kullananlar.filter((x) => !x.elle);
  const [uc] = await sorgular.teslimUclari(db, [satir.konumId]);
  const yol = await dusurmeYolu(db, sayanlar.map((x) => x.uretimEmriId), uc?.istasyonId ?? null, satir.statuId);
  const [sayilan, kalan] = [topla(sayanlar.map((x) => binde(x.miktar))), eksik - donen - elle];
  throw cakisma(sayilmisTeslimEngeli({
    miktar: bindenMetin(yol === null ? eksik - donen : sayilan < kalan ? sayilan : kalan), ...olcu, yol, donenler,
  }));
}
