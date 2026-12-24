// Eksiye düşmüş işlem görmüş satırın sayımını ölçen testlerin (sayim-eksi, sayim-eksi-aile, sayim-eksi-yaris) ortak kurulumu. Rota: OP 10 torna,
// OP 20 freze, OP 30. OP 10 hâli frezede teslim alınmadan sayılınca lotsuz eksiye düşer. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { konumAyrintiCevabi, type KaliteDurumu, type KonumAyrintiCevabi, type SayimCevabi, type SayimFarklariCevabi, type TopluSayimOnayCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

export type Satir = [op: 10 | 20 | null, partiId: number | null, sayilan: string, kalite?: KaliteDurumu];
export function sayimEksisiOrtami(onek: string) {
  const ortak = kapaliEmirOrtami(onek);
  const { durumYaz, emirAc, basla, ekle, makineEkle, istek, o, olur, op10, say, statu, yer } = ortak;

  const gozOku = async (): Promise<KonumAyrintiCevabi> => konumAyrintiCevabi.parse(await olur(istek('yonetici', 'GET', `/stok/konumlar/${String(yer.freze.konum)}`)));
  // Ekranın gönderdiği gövde: göz okunur, her satır okunan miktarla gider.
  const govde = (g: KonumAyrintiCevabi, l: readonly Satir[]) => ({
    konumId: g.konum.id, okunanHareketId: g.sonHareketId, satirlar: l.map(([op, partiId, sayilanMiktar, kaliteDurumu = 'serbest']) => {
      const statuId = op === null ? null : statu.get(op)!;
      const b = g.bakiyeler.find((x) => x.malzemeId === yer.hm && x.partiId === partiId && x.statuId === statuId && x.kaliteDurumu === kaliteDurumu);
      return { malzemeId: yer.hm, partiId, statuId, kaliteDurumu, sayilanMiktar, beklenenMiktar: b?.miktar ?? '0', beklenenYolda: b?.yolda ?? '0' };
    }),
  });
  const yolla = (g: KonumAyrintiCevabi, ...l: Satir[]) => istek<SayimCevabi>('yonetici', 'POST', '/stok/sayim', govde(g, l));
  const saydir = async (...l: Satir[]) => yolla(await gozOku(), ...l);
  const bekleyenler = async () => (await olur(istek<SayimFarklariCevabi>('yonetici', 'GET', '/stok/sayim-farklari'))).farklar.filter((f) => f.malzemeId === yer.hm && f.durum === 'bekliyor');
  const onayla = (f: { id: number; surum: number }) => istek('yonetici', 'POST', `/stok/sayim-farklari/${String(f.id)}/onayla`, { surum: f.surum });
  const topluOnay = (l: readonly { id: number; surum: number }[]) => istek<TopluSayimOnayCevabi>('yonetici', 'POST', '/stok/sayim-farklari/toplu-onayla', { farklar: l.map((f) => ({ id: f.id, surum: f.surum })) });
  const reddet = (f: { id: number; surum: number }) => olur(istek('yonetici', 'POST', `/stok/sayim-farklari/${String(f.id)}/reddet`, { surum: f.surum, neden: 'ORN ret' }));
  const sayVeOnayla = async (...l: Satir[]): Promise<void> => {
    await olur(saydir(...l));
    for (const f of await bekleyenler()) await olur(onayla(f));
  };
  // Frezede OP 10 hâlinin eksi satırı ekranda: 'yok', 'sayilir' ya da neden sayılmadığı.
  const ekranda = async (): Promise<string> => {
    const b = (await gozOku()).bakiyeler.find((x) => x.malzemeId === yer.hm && x.statuId === statu.get(10) && Number(x.miktar) < 0);
    return b === undefined ? 'yok' : b.sayilmazNedeni === undefined ? 'alan yok' : b.sayilmazNedeni ?? 'sayilir';
  };
  // Frezedeki satırlar: [op, lotlu mu, miktar].
  const frezede = async () => (await o().vt.sorgu<{ s: number | null; l: boolean; m: number }>(
    `SELECT statu_id AS s, parti_id IS NOT NULL AS l, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 GROUP BY 1, 2 ORDER BY 1 NULLS FIRST, 2`,
    [yer.hm, yer.freze.konum])).map((x) => [[...statu].find(([, s]) => s === x.s)?.[0] ?? null, x.l ? 'lotlu' : 'lotsuz', x.m]);
  const emirNo = async (id: number): Promise<string> => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
  // Bitmiş OP 10'un sayımı sürüyor: iş büyümüş, adım yeniden açılmıştır.
  const op10Surer = async (id: number, adet: number): Promise<void> => {
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL WHERE uretim_emri_id = $1 AND op_no = 10", [id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [id, adet]);
  };
  const tornadaki = async (e: Emir): Promise<number> => ortak.bakiye(e.ist.konum, e.parti);
  // OP 10'u bitmiş işin parçası frezede alınmadan OP 20'de sayılmış: freze -sayilan. Parça tornada durur.
  const eksili = async (adet = 3, sayilan = adet): Promise<Emir> => {
    const e = await emirAc(adet);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no IN (20, 30)', [e.id, await makineEkle(yer.freze.id)]);
    await op10(e, adet);
    await basla(e.id);
    await say(e.id, sayilan);
    return e;
  };
  // Aynısı, iş bitmiş: eksinin kendiliğinden kapanma yolu kalmamıştır.
  const kapali = async (adet = 3): Promise<Emir> => { const e = await eksili(adet); await durumYaz(e.id, 'bitti'); return e; };
  const uyar = (c: { durum: number; govde: { mesaj?: string } }, durum: number, metin: RegExp): void => { assert.equal(c.durum, durum, JSON.stringify(c.govde)); assert.match(c.govde.mesaj ?? '', metin); };
  const isEmri = (id: number, op: number) => ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, op]);
  return { ...ortak, bekleyenler, ekranda, eksili, emirNo, frezede, gozOku, isEmri, kapali, onayla, op10Surer, reddet, saydir, sayVeOnayla, topluOnay, tornadaki, uyar, yolla };
}
