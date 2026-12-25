import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { sayimFarkiOnayla, sayimYap } from './servis/hareket.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5106: fazla sayanın eksiği hatalı parça koluna, katılmış kolun kardeşine ya da aynı satırdaki başka işe geçmez. Üst iş 9 parça, 5 kg/parça:
// üst 4, kol 3, kardeş 2; terminal kanalı.
const PAY = { ust: 4, kol: 3, kardes: 2 } as const;
type Ad = keyof typeof PAY;
describe('5106 bölünmüş işte fazla sayım: hatalı parça, katılmış kol, bağımsız iş (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { kanalSec, o, kim, tx, kur, verildi, dagit, kolAyir, makineVer, uyarilar, sayimYaz, basla, bitir, say, karar, kalaniSay, hataliylaBitir, adim } = hataliElleOrtami('stok_elle_payi_fazla_aile');
  before(() => { kanalSec('terminal'); });
  const aileKur = async (elle: string | null, stok = '45', once?: (k: { id: number; ham: number }) => Promise<void>, pay: { kol: number; kardes: number } = PAY): Promise<Record<Ad, number> & { ham: number }> => {
    const k = await kur({ stok });
    if (elle !== null) await verildi(k, elle);
    await say(k.id, 9);
    await once?.(k);
    uyarilar.splice(0);
    return { ham: k.ham, ust: k.id, kol: await kolAyir(k.id, 2, pay.kol), kardes: await kolAyir(k.id, 2, pay.kardes) };
  };
  const payiSay = async (emir: number, adet: number, ad: string): Promise<void> => {
    await basla(emir, 20);
    if (adet > 1) await sayimYaz(emir, adet - 1);
    assert.deepEqual(uyarilar.splice(0), [], `${ad} payını uyarısız sayar`);
  };
  const fazlaSay = async (emir: number): Promise<void> => {
    await sayimYaz(emir, 1);
    assert.match(uyarilar.splice(0).join(), /5 eksik/, 'fazla sayan uyarı alır');
  };
  const eksi = async (ham: number): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [ham]))!.m;

  for (const fazla of ['kol', 'ust'] as const) test(`L16: hepsi elle verilmişken ${fazla} fazla sayar; reworke ayrılmış parçanın payı durur`, async () => {
    const a = await aileKur('45');
    const [h] = await hataliylaBitir(a.kardes, 1, 1);
    await karar(h!, 'rework');
    uyarilar.splice(0);
    await payiSay(a[fazla], PAY[fazla], fazla);
    await fazlaSay(a[fazla]);
    const oteki = fazla === 'kol' ? 'ust' : 'kol';
    await payiSay(a[oteki], PAY[oteki], oteki);
    await kalaniSay(h!.kol, 1);
    assert.doesNotMatch(uyarilar.splice(0).join(), /eksik/, 'rework kolu');
    assert.equal(await eksi(a.ham), -5);
  });

  for (const elle of [null, '10'] as const) test(`L3: sayıp katılan koldan sonra üst fazla sayar, elle ${elle ?? 'yok'}; son sayan kardeş payını alır`, async () => {
    const a = await aileKur(elle);
    await payiSay(a.kol, PAY.kol, 'kol');
    await bitir(a.kol);
    uyarilar.splice(0);
    await payiSay(a.ust, PAY.ust, 'ust');
    await fazlaSay(a.ust);
    await payiSay(a.kardes, PAY.kardes, 'kardes');
    assert.equal(await eksi(a.ham), -5);
  });

  test('L3: fazla sayıp katılan kolun fazlası bir kez sayılır; üst ve kardeş payını alır', async () => {
    const a = await aileKur(null);
    await payiSay(a.kol, PAY.kol, 'kol');
    await sayimYaz(a.kol, 1);
    await bitir(a.kol);
    uyarilar.splice(0);
    await payiSay(a.ust, PAY.ust, 'ust');
    await payiSay(a.kardes, PAY.kardes, 'kardes');
    assert.equal(await eksi(a.ham), -5);
  });

  for (const katil of [true, false]) test(`L3: fazla sayan kol ${katil ? 'katılmışken' : 'açıkken'} stok sayımı 5 kg eksik bulur; kardeş yalnız gerçek eksiği görür`, async () => {
    const a = await aileKur(null, '45', undefined, { kol: 2, kardes: 3 });
    await payiSay(a.kol, 2, 'kol');
    await sayimYaz(a.kol, 1);
    if (katil) await bitir(a.kol);
    uyarilar.splice(0);
    await payiSay(a.ust, PAY.ust, 'ust');
    await payiSay(a.kardes, 1, 'kardes');
    const satirlar = await o().sahip.sorgu<{ konum: number; statuId: number; miktar: string }>("SELECT konum_id AS konum, statu_id AS \"statuId\", miktar::text FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 ORDER BY statu_id", [a.ham]);
    await tx((db) => sayimYap(db, kim('yonetici'), { konumId: satirlar[0]!.konum, satirlar: satirlar.map((x, i) => ({
      malzemeId: a.ham, partiId: null, statuId: x.statuId, kaliteDurumu: 'serbest', sayilanMiktar: String(Number(x.miktar) - (i === 0 ? 5 : 0)), beklenenMiktar: x.miktar, beklenenYolda: '0',
    })) }));
    const fark = await o().sahip.tek<{ id: number; surum: number }>('SELECT id, surum FROM stok_sayim_farki WHERE malzeme_id = $1', [a.ham]);
    await tx((db) => sayimFarkiOnayla(db, kim('planlama').id, fark!.id, { surum: fark!.surum }));
    await sayimYaz(a.kardes, 2);
    assert.match(uyarilar.splice(0).join(), / 5 eksik/);
    assert.equal(await eksi(a.ham), -10);
  });

  test('L3: iki fazla sayıp katılan kol, payı bir parça olan üst; son sayan kardeş payını alır', async () => {
    const a = await aileKur(null, '45', undefined, { kol: 3, kardes: 5 });
    await payiSay(a.kol, 3, 'kol');
    await sayimYaz(a.kol, 2);
    await bitir(a.kol);
    uyarilar.splice(0);
    await payiSay(a.ust, 1, 'ust');
    await payiSay(a.kardes, 5, 'kardes');
    assert.equal(await eksi(a.ham), -10);
  });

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
