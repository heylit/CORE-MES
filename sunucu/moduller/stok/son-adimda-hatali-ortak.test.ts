import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emirBaslat, emirBitir, emirDevam, emirSayim, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { DALLI, DUZ as DORT, gecKararOrtami, ONCULLU as DORT_ONCULLU } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5509: son operasyona gelen parçaların hepsi hatalı ayrılınca iş bölünmez, kalite ve tekrar adımı aynı işin arkasına eklenir. Sonradan gelen
// sağlam parça yine rotanın son operasyonunda mamul olur. Veriler uydurmadır.
const uc = (r: Rota): Rota => ({ ...r, adimlar: r.adimlar.slice(0, 3) });
const DUZ = uc(DORT), ONCULLU = uc(DORT_ONCULLU);
// Öncüllü rotanın denemeleri iki dosyaya bölünür; böylece her dosya süre sınırının içinde kalır.
export type SonAdimKumesi = 'duz' | 'onculu-karar' | 'onculu-kalan';
type Karar = 'kabul' | 'sartli_kabul' | 'rework' | 'hurda' | 'red';
export function sonAdimdaHataliDenemeleri(sema: string, lotlu: boolean, kume: SonAdimKumesi): void {
  const t = gecKararOrtami(sema, lotlu);
  const adimi = async (e: number, op: number): Promise<number> => (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
  const kim = () => t.kim('operator');
  const ac = async (e: number, ie: number) => { await t.makineVer(e); await t.yolla((db) => emirBaslat(db, kim(), e, undefined, undefined, ie)); };
  const yaz = async (e: number, ie: number, adet: number, tur: 'saglam' | 'hurda' = 'saglam') => {
    const neden = tur === 'hurda' ? { hurdaNedeniId: (await t.o().sahip.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'EP-H'"))!.id } : {};
    const c = await t.yolla((db) => emirSayim(db, kim(), e, { tur, adet, ...neden }, { isEmriId: ie }));
    // Hatalı parçanın lotu ana lotla aynı istasyondadır; okutulmadan sayılınca seçilen lotun izi yazılır, eksik değildir.
    if (c.uyari !== null && !c.uyari.startsWith('Sayımın lotu bilinmiyordu')) t.uyarilar.push(c.uyari);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
  };
  const kapat = (e: number, ie: number) => t.yolla((db) => emirBitir(db, kim(), e, undefined, undefined, ie));
  const ayir = async (e: number, ie: number, adet: number) => {
    const h = await t.istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${String(e)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet, isEmriId: ie });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return { kayit: h.govde.kayitId, kol: h.govde.hedefEmir.id, kolAcildi: h.govde.kolAcildi };
  };
  const karar = (kayit: number, k: Karar) => t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar: k, not: 'ORN not', ncrKimlik: null }));
  const geriAc = async (e: number, ie: number) => {
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(e)}/is-emirleri/${String(ie)}/bitisi-geri-al`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.yolla((db) => emirDevam(db, kim(), e, undefined, undefined, ie));
  };
  const arttir = async (e: number, op: number, adet: number) => { const ie = await adimi(e, op); await geriAc(e, ie); await yaz(e, ie, adet); await kapat(e, ie); };
  // Önceki operasyon eksik biter, son operasyona gelenlerin hepsi hatalı ayrılır: iş bölünmez.
  const hepsiHatali = async (e: number, adet: number, [onceki, son]: [number, number] = [20, 30]) => {
    const ie = await adimi(e, onceki);
    await ac(e, ie); await yaz(e, ie, adet); await kapat(e, ie);
    const sonuncu = await adimi(e, son);
    await ac(e, sonuncu);
    const h = await ayir(e, sonuncu, adet);
    assert.equal(h.kolAcildi, false);
    return h;
  };
  // Karardan sonra aynı işe eklenen rework ve tekrar adımları.
  const ekleriSay = async (e: number, adet: number, sonuncu: (ie: number) => Promise<void> = async (ie) => { await yaz(e, ie, adet); await kapat(e, ie); }) => {
    const bekleyen = await t.o().sahip.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira", [e]);
    for (const [i, b] of bekleyen.entries()) { await ac(e, b.id); if (i === bekleyen.length - 1) await sonuncu(b.id); else { await yaz(e, b.id, adet); await kapat(e, b.id); } }
  };
  const urunu = async (x: Is): Promise<Record<string, number>> => Object.fromEntries((await t.o().sahip.sorgu<{ k: string; m: number }>(
    'SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1 GROUP BY 1 HAVING sum(b.miktar) <> 0', [x.id])).map((s) => [s.k, s.m]));

  for (const r of kume === 'duz' ? [DUZ] : kume === 'onculu-karar' ? [ONCULLU] : []) {
    for (const [k, urun, kalan] of [['hurda', { serbest: 6 }, 0], ['red', { serbest: 6 }, 15], ['kabul', { serbest: 9 }, 0], ['sartli_kabul', { serbest: 6, sartli: 3 }, 0], ['rework', { serbest: 6 }, 15]] as const) for (const once of [true, false]) {
      test(`${r.ad} rota: ${k}, karar ${once ? 'kalanlar sayılmadan' : 'kalanlar sayılınca'}: sayılan sağlam mamule girer`, async () => {
        const x = await t.isAc(r, once ? 'ret' : 'terminal');
        await t.say(x.id, 10, 9);
        const h = await hepsiHatali(x.id, 3);
        if (once) await karar(h.kayit, k);
        await arttir(x.id, 20, 6);
        await arttir(x.id, 30, 6);
        if (!once) await karar(h.kayit, k);
        await t.urun(x, urun);
        // Kalan yalnız kararın bekleyen parçasıdır; ham malzeme satırına dönmez.
        assert.deepEqual(Object.keys(await t.stok(x.ham)).includes('null') ? (await t.stok(x.ham))['null'] : 0, 0);
        assert.equal(await t.toplam(x.ham), kalan);
      });
    }
    for (const [ad, urun] of [['sağlam', { serbest: 9 }], ['hurda', { serbest: 6 }], ['yeniden hatalı, sonra kabul', { serbest: 9 }]] as const) test(`${r.ad} rota: rework, tekrar operasyonunda ${ad}`, async () => {
      const x = await t.isAc(r, 'ret');
      await t.say(x.id, 10, 9);
      await karar((await hepsiHatali(x.id, 3)).kayit, 'rework');
      await arttir(x.id, 20, 6);
      await arttir(x.id, 30, 6);
      await ekleriSay(x.id, 3, ad === 'sağlam' ? undefined : async (ie) => {
        if (ad === 'hurda') { await yaz(x.id, ie, 3, 'hurda'); await kapat(x.id, ie); }
        else await karar((await ayir(x.id, ie, 3)).kayit, 'kabul');
      });
      await t.bitti(x, urun);
    });
  }
  for (const r of kume === 'duz' ? [DUZ] : kume === 'onculu-kalan' ? [ONCULLU] : []) {
    for (const [k, adet] of [['kabul', 9], ['hurda', 6]] as const) test(`${r.ad} rota: ara operasyonda hepsi hatalı, ${k}: o operasyon mamul yazmaz`, async () => {
      const x = await t.isAc(r, 'terminal');
      const h = await hepsiHatali(x.id, 3, [10, 20]);
      await karar(h.kayit, k);
      await arttir(x.id, 10, 6);
      await arttir(x.id, 20, 6);
      assert.deepEqual(await urunu(x), {});
      await t.say(x.id, 30, adet);
      await t.bitti(x, { serbest: adet });
    });
    // Düz rotada ilk kayıt karar almışsa aynı operasyonda yeni parça ayrılamaz (sonraki adım başlamıştır).
    for (const [ilk, iki, once] of [['hurda', 'kabul', true], ['kabul', 'kabul', true], ['hurda', 'rework', true], ['hurda', 'kabul', false], ['kabul', 'sartli_kabul', false], ['rework', 'rework', false]] as const) if (r === ONCULLU || !once) {
      test(`${r.ad} rota: ilk gelenlerin hepsi (${ilk}), sonra gelenlerin ikisi (${iki}) hatalı, ilk karar ${once ? 'önce' : 'sonra'}: hepsi mamule girer`, async () => {
        const x = await t.isAc(r, once || iki === 'rework' ? 'ret' : 'terminal');
        await t.say(x.id, 10, 9);
        const h = await hepsiHatali(x.id, 3);
        if (once) await karar(h.kayit, ilk);
        await arttir(x.id, 20, 6);
        const son = await adimi(x.id, 30);
        await geriAc(x.id, son);
        const kol = await ayir(x.id, son, 2);
        assert.equal(kol.kolAcildi, true);
        await yaz(x.id, son, 4);
        await kapat(x.id, son);
        if (!once) await karar(h.kayit, ilk);
        await karar(kol.kayit, iki);
        if (iki === 'rework') await ekleriSay(kol.kol, 2);
        if (ilk === 'rework') await ekleriSay(x.id, 3);
        await t.bitti(x, iki === 'sartli_kabul' ? { serbest: 7, sartli: 2 } : { serbest: ilk === 'hurda' ? 6 : 9 });
      });
    }
    test(`${r.ad} rota: son operasyonun sayımı azaltılır ve yeniden artırılır, mamul aynı adetle gider gelir`, async () => {
      const x = await t.isAc(r, 'ret');
      await t.say(x.id, 10, 9);
      await karar((await hepsiHatali(x.id, 3)).kayit, 'hurda');
      await arttir(x.id, 20, 6);
      await arttir(x.id, 30, 6);
      await t.duzelt(x, 30, -2);
      await t.urun(x, { serbest: 4 });
      await arttir(x.id, 30, 2);
      await t.bitti(x, { serbest: 6 });
    });
  }
  if (kume !== 'onculu-kalan') return;
  test('partilere dağıtılmış iş: partinin son operasyonunda hepsi hatalı', async () => {
    const x = await t.isAc(DUZ, 'terminal');
    const [a, b] = await t.dagit(x.id, [5, 4]) as [number, number];
    if (lotlu) t.kanalSec('terminal');
    await t.say(a, 10, 5);
    await karar((await hepsiHatali(a, 2)).kayit, 'hurda');
    await arttir(a, 20, 3);
    await arttir(a, 30, 3);
    await t.kalaniSay(b, 4);
    assert.deepEqual(await urunu(x), { serbest: 7 });
  });
  test('dallı rota: birleşmeden sonraki son operasyonda hepsi hatalı', async () => {
    const x = await t.isAc(DALLI, 'terminal');
    await t.say(x.id, 10, 9);
    await t.say(x.id, 25, 9);
    await karar((await hepsiHatali(x.id, 3)).kayit, 'hurda');
    await arttir(x.id, 20, 6);
    await arttir(x.id, 30, 6);
    await t.bitti(x, { serbest: 6 });
  });
}
