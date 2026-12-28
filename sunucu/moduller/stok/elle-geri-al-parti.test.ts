import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5070: ilk adımı sayılıp bütünüyle partilere dağıtılmış işte elle verilen geri alınamaz; parçaları partilerdedir. 9 parça, 5 kg/parça. K
// numaraları kabul maddeleridir. Veriler uydurmadır.
interface Sonuc { mesaj?: string }

describe('5070 dağıtılmış işte sayılmış elle malzemenin geri alınması (gerçek PostgreSQL)', () => {
  const { basla, dagit, denkMi, istek, kanalSec, kolAyir, kur, o, say, sayimYaz, stok, surum, toplam, verildi } = ellePayiOrtami('stok_elle_geri_al_parti');
  const geriAl = (id: number) => istek<Sonuc>('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, {});
  const duzelt = (id: number, miktar: string) => istek<Sonuc>('yonetici', 'POST', `/stok/hareketler/${String(id)}/akis-duzelt`, { eylem: 'miktar', miktar, neden: 'ORN düzeltme' });
  const tamam = (c: { durum: number; govde: unknown }): void => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const uyar = (c: { durum: number; govde: Sonuc }, metin: RegExp): void => { assert.equal(c.durum, 409, JSON.stringify(c.govde)); assert.match(c.govde.mesaj ?? '', metin); };
  const iptalEt = async (id: number): Promise<void> => { tamam(await istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/iptal`, { surum: await surum(id) })); };
  const sayilipDagitildi = async (elle: string, stoktaki?: string): Promise<{ k: Dizi; h: number; a: number; b: number }> => {
    const k = await kur(stoktaki === undefined ? {} : { stok: stoktaki });
    const h = await verildi(k, elle);
    await say(k.id, 9);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    return { k, h, a, b };
  };
  const bitir = async (partiler: readonly (readonly [number, number])[]): Promise<void> => { for (let op = 20; op <= 30; op += 10) for (const [e, adet] of partiler) await say(e, adet); };

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    for (const elle of ['45', '10']) test(`K1, K2: elle ${elle} kg; geri alma reddedilir, stok değişmez, partiler biter`, async () => {
      const { k, h, a, b } = await sayilipDagitildi(elle);
      const once = await stok(k.ham);
      uyar(await geriAl(h), new RegExp(`^Bu malzemenin ${elle} kg kadarı sayımda kullanıldı; geri alınamaz\\. İş partilere dağıtılmış`));
      assert.deepEqual(await stok(k.ham), once);
      await bitir([[a, 5], [b, 4]]);
      await denkMi(k);
    });

    test('K3: doğru lot önce partilere verilir, sonra ana işinki geri alınır', async () => {
      const { k, h, a, b } = await sayilipDagitildi('45', '90');
      await verildi(k, '25', a); await verildi(k, '20', b);
      tamam(await geriAl(h));
      await bitir([[a, 5], [b, 4]]);
      await denkMi(k, 45);
    });

    test('K4: partilere bir kısmı verilince yalnız o kadarı geri alınır; iletideki miktar gerçekten alınır', async () => {
      const { k, h, a, b } = await sayilipDagitildi('45', '90');
      await verildi(k, '20', b);
      uyar(await geriAl(h), /en çok 20 kg geri alınabilir/);
      uyar(await duzelt(h, '24'), /en çok 20 kg/);
      tamam(await duzelt(h, '25'));
      await bitir([[a, 5], [b, 4]]);
      await denkMi(k, 45);
    });

    test('K5: iptal edilen partinin payı geri alınır; hepsi iptalse tamamı', async () => {
      const { k, h, a, b } = await sayilipDagitildi('45');
      await iptalEt(b);
      uyar(await geriAl(h), /25 kg kadarı .* en çok 20 kg geri alınabilir/);
      tamam(await duzelt(h, '25'));
      await bitir([[a, 5]]);
      await denkMi(k, 20);
      const y = await sayilipDagitildi('45');
      await iptalEt(y.a); await iptalEt(y.b);
      tamam(await geriAl(y.h));
      assert.equal(await toplam(y.k.ham), 45);
    });

    for (const kayip of ['hurda', 'red'] as const) test(`K5: ${kayip} parçanın malzemesi ana işte kalır; bütün partiler iptalse de geri alınmaz`, async () => {
      const k = await kur();
      const h = await verildi(k, '45');
      await say(k.id, 7, 2);
      // Kontrol adımında reddedilmiş parça.
      if (kayip === 'red') await o().sahip.tx(async (db) => {
        await db.sorgu('ALTER TABLE uretim_sayimi DISABLE TRIGGER USER');
        await db.sorgu("UPDATE uretim_sayimi SET tur = 'red', hurda_nedeni_id = NULL WHERE emir_id = $1 AND tur = 'hurda'", [k.id]);
        await db.sorgu('ALTER TABLE uretim_sayimi ENABLE TRIGGER USER');
      });
      const [a, b] = await dagit(k.id, [4, 3]) as [number, number];
      uyar(await geriAl(h), /45 kg kadarı .* geri alınamaz/);
      await iptalEt(b);
      uyar(await geriAl(h), /30 kg kadarı .* en çok 15 kg geri alınabilir/);
      await iptalEt(a);
      uyar(await geriAl(h), /10 kg kadarı .* en çok 35 kg geri alınabilir/);
      tamam(await duzelt(h, '10'));
      assert.equal(await toplam(k.ham), 35);
    });

    test('K5: iptal edilen partiye verilmiş malzeme öteki partinin yerini tutmaz', async () => {
      const { k, h, a, b } = await sayilipDagitildi('45', '90');
      await verildi(k, '20', b);
      await iptalEt(b);
      uyar(await geriAl(h), /25 kg kadarı .* en çok 20 kg geri alınabilir/);
      tamam(await duzelt(h, '25'));
      await bitir([[a, 5]]);
      assert.equal((await stok(k.ham)).null, 45);
    });

    test('K10: parti sayımda kullandıysa ileti partiyi ve geri alınabilecek en çok miktarı söyler', async () => {
      const k = await kur({ stok: '50' });
      const h = await verildi(k, '50');
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await say(a, 5);
      const c = await geriAl(h);
      uyar(c, /bölünen işlerin sayımında kullanıldı .* en çok [\d.]+ kg geri alınabilir/);
      const enCok = Number(/en çok ([\d.]+) kg/.exec(c.govde.mesaj ?? '')?.[1]);
      uyar(await duzelt(h, String(Math.round((50 - enCok) * 1000 - 1) / 1000)), /geri alınabilir/);
      tamam(await duzelt(h, String(Math.round((50 - enCok) * 1000) / 1000)));
      await say(b, 4);
      await bitir([[a, 5], [b, 4]]);
      await denkMi(k, 5);
    });

    test('K10: partinin sayımı geri alınınca verilen de geri alınır', async () => {
      const k = await kur();
      const h = await verildi(k, '45');
      const [a] = await dagit(k.id, [5, 4]) as [number, number];
      await basla(a); await sayimYaz(a, 2);
      uyar(await geriAl(h), /bölünen işlerin sayımında kullanıldı .*: 15\); en çok 30 kg geri alınabilir/);
      await sayimYaz(a, -3);
      tamam(await geriAl(h));
      assert.equal(await toplam(k.ham), 45);
    });

    test('K12, K13: yalnız bir partiye verilmiş; fazlası öteki partinin yerini tutmaz', async () => {
      for (const verilen of ['25', '45']) {
        const { k, h, a, b } = await sayilipDagitildi('45', '90');
        await verildi(k, verilen, a);
        uyar(await geriAl(h), /en çok 25 kg geri alınabilir\. İş partilere dağıtılmış/);
        uyar(await duzelt(h, '19'), /en çok 25 kg/);
        tamam(await duzelt(h, '20'));
        await bitir([[b, 4], [a, 5]]);
        await denkMi(k, 25 + 45 - Number(verilen));
      }
    });

    test('K14: üç partiye küsuratlı bölünen payda iletideki miktar geri alınır, binde bir fazlası alınmaz', async () => {
      const k = await kur({ adet: 7, stok: '45' });
      const h = await verildi(k, '10');
      await say(k.id, 7);
      const [a, b, c] = await dagit(k.id, [3, 2, 2]) as [number, number, number];
      await verildi(k, '5', a);
      uyar(await geriAl(h), /en çok 4\.286 kg geri alınabilir/);
      uyar(await duzelt(h, '5.713'), /en çok 4\.286 kg/);
      tamam(await duzelt(h, '5.714'));
      await bitir([[a, 3], [b, 2], [c, 2]]);
      await denkMi(k, 9.286);
    });

    test('K15: ana işin hurdası, partilere hepsi verilse de geri alınmaz', async () => {
      const k = await kur({ stok: '90' });
      const h = await verildi(k, '45');
      await say(k.id, 8, 1);
      const [a, b] = await dagit(k.id, [5, 3]) as [number, number];
      await verildi(k, '25', a); await verildi(k, '15', b);
      uyar(await geriAl(h), /en çok 40 kg geri alınabilir/);
      tamam(await duzelt(h, '5'));
      await bitir([[a, 5], [b, 3]]);
      await denkMi(k, 45);
    });

    test('K16: ana işte kullanılmamış fire payı geri alınır', async () => {
      const k = await kur({ stok: '60' });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fire_payi_yuzde = 10 WHERE uretim_emri_id = $1', [k.id]);
      const h = await verildi(k, '49.5');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      uyar(await geriAl(h), /45 kg kadarı .* en çok 4\.5 kg geri alınabilir/);
      tamam(await duzelt(h, '45'));
      await bitir([[a, 5], [b, 4]]);
      await denkMi(k, 15);
    });

    test('K17: ikinci malzeme henüz kullanılmamış; toplu geri alma hiçbirini yazmaz, tek başına geri alınır', async () => {
      const k = await kur({ ikinciOp: 20 });
      const h = await verildi(k, '45'), i = await verildi(k, '18', k.id, k.ikinci);
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      const once = [await stok(k.ham), await stok(k.ikinci)];
      uyar(await istek<Sonuc>('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler: [h, i] }), /45 kg kadarı/);
      assert.deepEqual([await stok(k.ham), await stok(k.ikinci)], once);
      uyar(await geriAl(h), /geri alınamaz/);
      tamam(await geriAl(i));
      await bitir([[a, 5], [b, 4]]);
      await denkMi(k); await denkMi(k, 0, k.ikinci);
    });

    test('K18: ana işin çıkışı aynı kuralla azaltılır, artırma serbesttir', async () => {
      const { k, h, a, b } = await sayilipDagitildi('45', '50');
      uyar(await duzelt(h, '40'), /geri alınamaz/);
      tamam(await duzelt(h, '50'));
      await bitir([[a, 5], [b, 4]]);
      await denkMi(k);
    });

    test('K19: parti bittikten sonra da geri alınamaz', async () => {
      const { k, h, a, b } = await sayilipDagitildi('45');
      await bitir([[a, 5]]);
      uyar(await geriAl(h), /geri alınamaz/);
      await bitir([[b, 4]]);
      uyar(await geriAl(h), /geri alınamaz/);
      await denkMi(k);
    });

    test('K20: partiden ayrılıp geri katılan kolun payı bir kez sayılır', async () => {
      const { k, h, a, b } = await sayilipDagitildi('45', '90');
      const kol = await kolAyir(a, 2, 2);
      uyar(await geriAl(h), /45 kg kadarı .* geri alınamaz/);
      await say(kol, 2); await say(a, 3);
      uyar(await geriAl(h), /kullanıldı .*: 15, .*: 10\); geri alınamaz/);
      await say(a, 5); await bitir([[b, 4]]);
      uyar(await geriAl(h), /geri alınamaz/);
      await denkMi(k, 45);
    });

    test('K21: önceden açığı olan işte ilgisiz çıkış geri alınır, açığı büyüten alınmaz', async () => {
      const k = await kur({ stok: '90', ikinciOp: 20 });
      const h = await verildi(k, '45'), i = await verildi(k, '18', k.id, k.ikinci);
      await say(k.id, 9);
      await dagit(k.id, [5, 4]);
      await o().sahip.tx(async (db) => {
        await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
        await db.sorgu('UPDATE stok_hareketi SET miktar = 30 WHERE id = $1', [h]);
        await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
      });
      tamam(await geriAl(i));
      uyar(await duzelt(h, '29'), /geri alınamaz/);
      tamam(await duzelt(h, '31'));
    });

    test('K23: dallı rotada dağıtılmış iş', async () => {
      const k = await kur({ dalli: true });
      const h = await verildi(k, '45');
      await say(k.id, 9, 0, 10);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      uyar(await geriAl(h), /geri alınamaz/);
      await say(a, 5); await say(b, 4); await say(a, 5); await say(b, 4);
      await denkMi(k);
    });

    test('K6: bölünmüş partinin payı alt partilerinden okunur', async () => {
      const { k, h, a, b } = await sayilipDagitildi('45');
      const [c, d] = await dagit(a, [3, 2]) as [number, number];
      uyar(await geriAl(h), /45 kg kadarı .* geri alınamaz/);
      await iptalEt(d);
      uyar(await geriAl(h), /35 kg kadarı .* en çok 10 kg geri alınabilir/);
      tamam(await duzelt(h, '35'));
      await bitir([[c, 3], [b, 4]]);
      await denkMi(k, 10);
    });

    test('K7: sayımdan artan geri alınır, kullanılan alınmaz', async () => {
      const { k, h, a, b } = await sayilipDagitildi('50', '50');
      uyar(await duzelt(h, '44'), /en çok 5 kg geri alınabilir/);
      tamam(await duzelt(h, '45'));
      await bitir([[a, 5], [b, 4]]);
      await denkMi(k, 5);
    });
  });
});
