import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5106: fazla sayanın eksiği hatalı parça koluna, katılmış kolun kardeşine ya da aynı satırdaki başka işe geçmez. Üst iş 9 parça, 5 kg/parça:
// üst 4, kol 3, kardeş 2; terminal kanalı.
const PAY = { ust: 4, kol: 3, kardes: 2 } as const;
type Ad = keyof typeof PAY;
describe('5106 bölünmüş işte fazla sayım: hatalı parça, katılmış kol, bağımsız iş (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { kanalSec, o, kim, tx, kur, verildi, kolAyir, makineVer, uyarilar, sayimYaz, basla, bitir, say, karar, kalaniSay, hataliylaBitir, adim } = hataliElleOrtami('stok_elle_payi_fazla_aile');
  before(() => { kanalSec('terminal'); });
  const aileKur = async (elle: string | null, stok = '45', once?: (k: { id: number; ham: number }) => Promise<void>): Promise<Record<Ad, number> & { ham: number }> => {
    const k = await kur({ stok });
    if (elle !== null) await verildi(k, elle);
    await say(k.id, 9);
    await once?.(k);
    uyarilar.splice(0);
    return { ham: k.ham, ust: k.id, kol: await kolAyir(k.id, 2, PAY.kol), kardes: await kolAyir(k.id, 2, PAY.kardes) };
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
});
