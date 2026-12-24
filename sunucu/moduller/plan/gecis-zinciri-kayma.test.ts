import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DK, ms, ortam, saatiSabitle, satirlari, siraDogru, ustUsteYok } from './gecis-zinciri-ortak.test.ts';

// 4821: kayma, kaynağı paylaşan, bölünmüş ve akışlı adımda. Kurulum gecis-zinciri-ortak içindedir. Veriler uydurmadır.

describe('plan (gerçek PostgreSQL): kayma kaynak paylaşan ve bölünmüş adımda (4821)', () => {
  const { planKur, bol, planiKaydet, kur, baslat, geriAl, adimlari, onizle, taslakYaz } = ortam();
  saatiSabitle();
  test('iki emir aynı tezgâhları ve kişiyi paylaşır: sıra tutar, üst üste binme yok', async () => {
    const k = await kur('GZO', 4, { emir: 2 });
    await baslat(k);
    const surum = await planiKaydet(geriAl(await planKur(), k, 20));
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const t = await taslakYaz(surum);
    for (const e of k.emirler) siraDogru(satirlari(t, e));
    ustUsteYok(t);
  });
  test('bölünmüş tezgâh adımının her payı öncülünün, ardılı son payın bitişini bekler', async () => {
    const k = await kur('GZB', 4);
    await baslat(k);
    const [m, y] = k.m.get(2)!;
    const ilk = await planKur();
    await planiKaydet(ilk);
    const [op] = adimlari(ilk, String(m));
    const elleBol = { [op!]: [{ adet: 10, m: String(m) }, { adet: 20, m: String(y) }] };
    const surum = await planiKaydet(geriAl(await bol(elleBol), k, 20), { elleBol, bekleyen: [] });
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const t = await taslakYaz(surum);
    const l = satirlari(t, k.b);
    assert.equal(l[2]!.parcalar?.length, 2, JSON.stringify(l[2]));
    siraDogru(l);
    ustUsteYok(t);
  });
});

describe('plan (gerçek PostgreSQL): kayma akışlı adımda (4821)', () => {
  const { planKur, planiKaydet, kur, baslat, geriAl, onizle, taslakYaz } = ortam();
  saatiSabitle();
  test('akışlı adım devir partisinden sonra başlar ve öncülünden önce bitmez', async () => {
    // Kişi adımı öncülünden kısa: kendi süresiyle dizilse öncülünden önce biterdi.
    const k = await kur('GZA', 4, { bag: (n) => ({ bagimlilik: 'akisli', devirAdedi: 5, birimSureDk: n % 2 === 1 ? 1 : 4 }) });
    await baslat(k);
    const surum = await planiKaydet(geriAl(await planKur(), k, 20));
    const oz = await onizle(surum);
    assert.deepEqual([oz.ihlaller, oz.uyarilar], [[], undefined]);
    const l = satirlari(await taslakYaz(surum), k.b);
    for (let n = 1; n < l.length; n += 1) {
      const [o, a] = [l[n - 1]!, l[n]!];
      assert.ok(ms(a.baslangic) >= ms(o.baslangic) + 35 * DK - DK, `OP ${String(a.opNo)} devirden önce: ${a.baslangic}, öncülü ${o.baslangic}`);
      assert.ok(ms(a.bitis) >= ms(o.bitis) - DK, `OP ${String(a.opNo)} öncülünden önce bitiyor: ${a.bitis} < ${o.bitis}`);
    }
    assert.ok(l.some((a, n) => n > 0 && ms(a.baslangic) < ms(l[n - 1]!.bitis)), 'akış korunur: en az bir adım öncülü bitmeden başlar');
  });
});
