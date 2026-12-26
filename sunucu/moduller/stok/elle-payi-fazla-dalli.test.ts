import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { fazlaAileOrtami } from './elle-payi-fazla-aile-ortak.test.ts';
import { PAY } from './elle-payi-fazla-ortak.test.ts';

// 5106: fazla sayanın eksiği aynı satırdaki başka işe ya da dallı işin öteki partisine geçmez.
describe('5106 bölünmüş işte fazla sayım: bağımsız iş ve dallı iş (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { o, kim, tx, kur, verildi, dagit, makineVer, uyarilar, sayimYaz, basla, say, adim, aileKur, payiSay, fazlaSay, eksi } = fazlaAileOrtami('stok_elle_payi_fazla_dalli');

  for (const elle of [null, '45'] as const) test(`L15: aynı satırdaki bağımsız iş kendi payını alır, elle ${elle ?? 'yok'}`, async () => {
    let bagimsiz = 0;
    const a = await aileKur(elle, '60', async (k) => {
      const u = await o().sahip.tek<{ malzeme: number; rev: number; proje: number }>('SELECT malzeme_no::int AS malzeme, kaynak_rota_revizyonu_id AS rev, proje_id AS proje FROM uretim_emri WHERE id = $1', [k.id]);
      const makineler = await o().sahip.sorgu<{ makine_id: number }>('SELECT makine_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [k.id]);
      bagimsiz = (await tx((db) => uretimEmriAc(db, kim('planlama'), {
        malzemeNo: u!.malzeme, adet: 3, teslim: null, kaynakRotaRevizyonId: u!.rev, projeId: u!.proje, isEmirleri: makineler.map((m, i) => adim(i + 1, m.makine_id)),
      }))).uretimEmriId;
      await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 5 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [bagimsiz, k.ham]);
      await say(bagimsiz, 3);
    });
    await makineVer(bagimsiz, true);
    await payiSay(a.kol, PAY.kol, 'kol');
    await fazlaSay(a.kol);
    await payiSay(bagimsiz, 3, 'bağımsız iş');
    for (const ad of ['ust', 'kardes'] as const) await payiSay(a[ad], PAY[ad], ad);
    assert.equal(await eksi(a.ham), -5);
  });

  // Dallı işte elle verilenin karşıladığı fazla stoktan düşmez; haklı parti onun yerine olmayan parçayı çekmez. 3 mamul, 6 kg/mamul, partiler 2 ve 1.
  for (const carpan of [1, 3]) for (const ilk of [0, 1] as const) test(`dallı iş, mamulde ${carpan} parça, 18 kg'ın 6 kg'ı elle: ${ilk === 0 ? 'büyük' : 'küçük'} parti fazla sayar; ötekinin sayımı stoğu eksiye düşürmez`, async () => {
    const k = await kur({ adet: 3, stok: '18', adimlar: [
      { op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham: '6', carpan }, { op: 12, dal: 'A', oncul: [10], carpan }, { op: 30, oncul: [5, 12] },
    ] });
    await verildi(k, '6');
    await say(k.id, 3, 0, 5);
    await say(k.id, 3 * carpan, 0, 10);
    const kollar = await dagit(k.id, [2, 1]);
    uyarilar.splice(0);
    for (const i of [ilk, 1 - ilk]) {
      const pay = (i === 0 ? 2 : 1) * carpan;
      await basla(kollar[i]!, 12);
      if (pay > 1) await sayimYaz(kollar[i]!, pay - 1);
      assert.deepEqual(uyarilar.splice(0), [], 'parti payını uyarısız sayar');
      if (i !== ilk) continue;
      await sayimYaz(kollar[i]!, 1);
      assert.match(uyarilar.splice(0).join(), /1 fazla/);
    }
    assert.equal(await eksi(k.ham), 0);
    assert.equal((await o().sahip.tek<{ m: number }>('SELECT sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1', [k.ham]))!.m, 12);
  });
});
