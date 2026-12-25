import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { type Ayrilan, hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5085: op numaraları 10 aralıklı işte tekrar işlenen parça yeniden hatalı çıkınca da ayrılır; iş biter, malzeme bir kez düşer. Her dosya bir
// adımı (OP 10, 20, 30) kendi veritabanıyla koşar; describe içinde bir kez çağrılır. Veriler uydurmadır.
export function darOpTestleri(ad: string, adim: 1 | 2 | 3): void {
  const t = hataliElleOrtami(ad);
  const { kur, verildi, say, denkMi, karar, hatali, kalaniSay, basla } = t;
  before(() => { t.kanalSec('ret'); });
  const ac = async (e: number) => { await t.makineVer(e); await t.tx((db) => emirBaslat(db, t.kim('operator'), e)); };
  const siraliMi = async (e: number): Promise<void> => {
    const l = (await t.o().sahip.sorgu<{ o: number }>('SELECT op_no AS o FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e])).map((x) => x.o);
    assert.ok(l.every((x, i) => i === 0 || x > l[i - 1]!), JSON.stringify(l));
  };
  // İş verilen adıma kadar sayılmış açılır; elle: işe elle verilen hammadde (iş 45 kg ister).
  const yereGel = async (elle: string | null) => {
    const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
    if (elle !== null) await verildi(k, elle);
    for (let i = 1; i < adim; i += 1) await say(k.id, 9);
    return k;
  };
  const hepsiRework = async (e: number, adet: number): Promise<void> => { await ac(e); await karar(await hatali(e, adet), 'rework'); await say(e, adet); };

  for (const elle of [null, '10', '45']) {
    const hal = elle === null ? 'elle malzeme yok' : `${elle} kg elle`;
    test(`KN-1 ${hal}: hepsi üç kez hatalı ayrılır`, async () => {
      const k = await yereGel(elle);
      for (let i = 0; i < 3; i += 1) await hepsiRework(k.id, 9);
      await siraliMi(k.id);
      await kalaniSay(k.id, 9);
      await denkMi(k);
    });
    for (const son of ['rework', 'kabul', 'hurda'] as const) test(`KN-2 ${hal}: tekrar adımında 9'un 4'ü hatalı, ${son}`, async () => {
      const k = await yereGel(elle);
      await hepsiRework(k.id, 9);
      await basla(k.id);
      const h = await hatali(k.id, 4);
      assert.equal(h.kolAcildi, true);
      await karar(h, son);
      if (son === 'rework') await kalaniSay(h.kol, 4);
      await t.sayimYaz(k.id, 4); await t.bitir(k.id);
      await kalaniSay(k.id, son === 'hurda' ? 5 : 9);
      await denkMi(k);
    });
  }

  test('KN-3: ayrılan partide beş kez bir kısmı hatalı', async () => {
    const k = await yereGel('10');
    await basla(k.id);
    const kollar: Ayrilan[] = [await hatali(k.id, 6)];
    for (let adet = 5; adet >= 1; adet -= 1) {
      const h = kollar.at(-1)!;
      await karar(h, 'rework'); await say(h.kol, adet + 1);
      await ac(h.kol);
      kollar.push(await hatali(h.kol, adet));
    }
    await karar(kollar.at(-1)!, 'rework');
    for (const h of kollar) await siraliMi(h.kol);
    await t.sayimYaz(k.id, 2);
    // Her partide bir sağlam kalır; son ayrılan rework ve tekrar adımından geçer.
    for (const h of kollar.slice(0, -1)) { await t.sayimYaz(h.kol, 1); await t.bitir(h.kol); }
    await kalaniSay(kollar.at(-1)!.kol, 1);
    await t.bitir(k.id);
    await kalaniSay(k.id, 9);
    await denkMi(k);
  });

  for (const son of ['rework', 'hurda'] as const) test(`KN-4: ikinci kez hepsi hatalı, kararı ikiye bölünür: 4'ü ${son}, 5'i kabul`, async () => {
    const k = await yereGel('45');
    await hepsiRework(k.id, 9);
    await ac(k.id);
    const h = await hatali(k.id, 9);
    const bir = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar: son, not: 'ORN not', ncrKimlik: null, adet: 4, beklenenAdet: 9 }));
    assert.equal(bir.kalan?.adet, 5);
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar: 'kabul', not: 'ORN not', ncrKimlik: null, beklenenAdet: 5 }));
    if (son === 'rework') await kalaniSay(bir.kayit.hedefEmir.id, 4);
    await kalaniSay(k.id, son === 'rework' ? 9 : 5);
    await denkMi(k);
  });

  for (const elle of [null, '45']) test(`KN-5 ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}: ayrılan parti kendi içinde hepsiyle, sonra bir kısmıyla yine hatalı`, async () => {
    const k = await yereGel(elle);
    await basla(k.id);
    const h = await hatali(k.id, 5);
    await karar(h, 'rework'); await say(h.kol, 5);
    await hepsiRework(h.kol, 5);
    await basla(h.kol);
    const ic = await hatali(h.kol, 2);
    await karar(ic, 'rework'); await kalaniSay(ic.kol, 2);
    await t.sayimYaz(h.kol, 2); await t.bitir(h.kol);
    await t.sayimYaz(k.id, 3); await t.bitir(k.id);
    await kalaniSay(k.id, 9);
    await denkMi(k);
  });
}
