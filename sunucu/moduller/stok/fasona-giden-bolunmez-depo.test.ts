import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { type Cevap, type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5701, depodan gönderim: "gitmiş" gidişi yazılmış adettir. Depodan henüz çıkmamış ya da çıkışı geri alınmış parça da sayılır; gidişi yazılmamış
// açık sevk kalemi sayılmaz. Veriler uydurmadır (ORN-).
describe('fasona giden parça bölünmez, depodan gönderim (gerçek PostgreSQL)', () => {
  const { o, istek, uretilen, firma, denge } = sartliFasonOrtami('stok_giden_bolunmez_depo');
  const tamam = <T>(c: Cevap<T>): Cevap<T>['govde'] => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const sayi = async (sql: string, d: unknown[]): Promise<number> => Number((await o().vt.tek<{ n: number }>(sql, d))!.n);
  const plana = async (e: Emir) => tamam(await istek<{ kalemId: number }>('yonetici', 'POST', '/stok/depo-gonderim', { birak: `fason:${String(e.op20)}`, tasima: 'biz', eylem: 'plana-birak' })).kalemId;
  const gonder = (kalemId: number, adet: number) => istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/depo-gonderim', { kalemId, tasima: 'firma', eylem: 'gonder', adet });
  const akistan = (e: { id: number; op20: number }, adet: number) => istek<{ tasinamayan: number | null }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.op20)}/fason-gidis`, { adet });
  const dagit = async (e: Emir, adetler: readonly number[]) => istek<{ altEmirIdleri: number[]; mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, {
    surum: await sayi('SELECT surum AS n FROM uretim_emri WHERE id = $1', [e.id]), partiler: adetler.map((adet) => ({ adet })),
  });
  const partisi = async (id: number) => ({ id, op20: await sayi('SELECT id AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [id]) });
  const giden = (idler: readonly number[]) => sayi("SELECT COALESCE(sum(f.adet), 0) AS n FROM uretim_emirleri_fason_hareketi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id WHERE f.yon = 'gidis' AND i.uretim_emri_id = ANY($1)", [idler]);

  test('çıkışı geri alınmış 3 parçanın gidişi durur: 4 dağıtılır, kalem yeniden çıkar, toplam 7', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0), kalemId = await plana(e);
    tamam(await gonder(kalemId, 3));
    tamam(await istek('yonetici', 'POST', `/stok/depo-sevk/${String(kalemId)}/geri-al`));
    const red = await dagit(e, [4, 3]);
    assert.match(String(red.govde.mesaj), /3 adet fasona gönderildi, ana işte kalır; partilerin toplamı 4 olmalı/);
    const p = tamam(await dagit(e, [2, 2])).altEmirIdleri;
    tamam(await gonder(kalemId, 3));
    for (const id of p) tamam(await akistan(await partisi(id), 2));
    assert.equal(await giden([e.id, ...p]), 7);
    assert.notEqual((await akistan(e, 1)).durum, 200);
    await denge();
  });
  test('gidişi yazılmamış açık kalem bölmeyi sınırlamaz; bölündükten sonra kalem ana işten fazla parça çıkaramaz', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0), kalemId = await plana(e);
    const p = tamam(await dagit(e, [4, 3])).altEmirIdleri;
    const bilgi = await istek<DepoGonderimBilgisi>('yonetici', 'GET', `/stok/depo-gonderim?kalemId=${String(kalemId)}`);
    assert.equal(bilgi.durum, 409, 'kalem gönderilecek işler arasından düşer');
    assert.equal((await gonder(kalemId, 7)).durum, 409);
    for (const [i, id] of p.entries()) tamam(await akistan(await partisi(id), [4, 3][i]!));
    assert.equal(await giden([e.id, ...p]), 7);
    await denge();
  });
});
