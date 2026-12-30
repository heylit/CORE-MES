import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ayriIlerleyenOrtami, IKI_ADIMLI } from './ayri-ilerleyen-ortak.test.ts';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5623. Öteki dalın ilk operasyonu (OP 27) fasondadır: sağlamı sayımdan değil dönüşten okunur, tam dönmüşse sonrakinin eksiğini saklamaz. Veriler uydurmadır.
describe('5623 bakılacak işler: öteki dalın bir operasyonu fasonda', { timeout: 280_000 }, () => {
  const f = fasonOrtami('stok_bakilacak_eksik_dal_fason'), t = ayriIlerleyenOrtami(f);
  const liste = (e: number) => t.o().vt.okumaTx(async (db) => (await bakilacakIsleriHesapla(db)).filter((s) => s.neden === 'eksik-dal' && s.emirId === e).map((s) => [s.opNo, Number(s.miktar)]));
  for (const [hurda, sayilan, beklenen] of [[0, 9, []], [0, 5, [[28, 4]]], [1, 8, []], [1, 5, [[28, 3]]]] as const) test(`OP 27 fasondan ${String(9 - hurda)} sağlam ${String(hurda)} hurda döndü, OP 28'de ${String(sayilan)} sayıldı`, async () => {
    const x = await f.isKur({ adet: 9, stok: '45', adimlar: IKI_ADIMLI, fasonOp: 27 }), e = x.k.id;
    t.kanalSec('terminal');
    await t.say(e, 9, 10);
    const kol = await t.ayir(e, 20, 4, 30);
    const gidis = await f.gidisYaz(x, 9);
    if (gidis.durum !== 200) assert.equal((await f.gidisYaz(x, 9, { onay: true, eksiyeOnay: true, stokOnayi: true })).durum, 200);
    const donus = await f.donus({ ...x, k: { ...x.k, ham: x.k.ikinci } }, 9 - hurda, hurda > 0 ? { fasonIsi: { isEmriId: x.isEmriId, hasarAdet: hurda } } : {});
    assert.equal(donus.durum, 200, JSON.stringify(donus.govde));
    await f.tamamla(x);
    assert.equal((await t.adimlari(e)).find((a) => a.op === 27)!.durum, 'tamam');
    await t.say(e, sayilan, 28);
    await t.plan(kol);
    await t.o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_onculu WHERE is_emri_id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30)', [kol]);
    assert.deepEqual(await liste(e), beklenen);
  });
});
