import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5091: aynı işte birden çok hatalı kayıt. 9 parça, 5 kg/parça, 45 kg stok; malzeme elle verilmemiş, bir kısmı ya da hepsi elle verilmiş.
// Veriler uydurmadır.
type Karar = Parameters<typeof hataliKarariVer>[3]['karar'];
const ELLE = [null, '10', '45'] as const;

describe('5091 kolunda yeniden hatalı ayrılan parça (gerçek PostgreSQL)', () => {
  const { basla, bitir, hataliylaBitir, hataliylaKolsuz, kanalSec, kim, kur, o, say, sayimYaz, stok, tx, verildi } = hataliElleOrtami('stok_hatali_yeniden');
  before(() => { kanalSec('ret'); });
  const kararVer = (kayit: number, karar: Karar, kismi?: { gorulen: number; adet?: number }) => tx((db) => hataliKarariVer(db, kim('yonetici'), kayit, {
    karar, not: 'ORN not', ncrKimlik: null, ...(kismi === undefined ? {} : { beklenenAdet: kismi.gorulen, ...(kismi.adet === undefined ? {} : { adet: kismi.adet }) }),
  }));
  const hazirla = async (elle: string | null, gecilen: number): Promise<Awaited<ReturnType<typeof kur>>> => {
    const k = await kur({ adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] });
    if (elle !== null) await verildi(k, elle);
    for (let i = 0; i < gecilen; i += 1) await say(k.id, 9);
    return k;
  };
  const siradaki = (id: number): Promise<{ id: number; adet: number } | null> => o().sahip.tek(
    `SELECT u.id, u.adet FROM uretim_emri u JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id AND i.durum = 'bekliyor'
      WHERE (u.id = $1 OR u.ust_emir_id = $1) AND u.durum NOT IN ('iptal', 'bitti') ORDER BY u.id DESC LIMIT 1`, [id]);
  // Kalan adımlar koldan üste doğru sayılır; iş biter, stokta ne eksi ne artan kalır.
  const bitirVeBak = async (k: Awaited<ReturnType<typeof kur>>): Promise<void> => {
    for (let e = await siradaki(k.id); e != null; e = await siradaki(k.id)) await say(e.id, e.adet);
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [k.id]))!.durum, 'bitti');
    assert.deepEqual(await stok(k.ham), {});
  };

  for (const ilk of ['kabul', 'rework'] as const) for (const sonraki of ['hurda', 'kabul', 'rework'] as const) {
    test(`5091 ${ilk} gören 8 parçanın kolunda son adımda 5'i yeniden ayrıldı, ${sonraki}: yeni kol parçayı geçtiği adımlarla ve elle verileniyle alır`, async () => {
      for (const [elle, hepsiAyrildi] of [[null, true], ['10', true], ['10', false]] as const) {
        const k = await hazirla(elle, 1);
        const h = (await hataliylaBitir(k.id, 1, 8))[0]!, ustte = (await hataliylaKolsuz(k.id, 1)).kayit;
        await kararVer(h.kayit, ilk);
        await kararVer(ustte, 'kabul');
        if (ilk === 'rework') { await say(h.kol, 8); await say(h.kol, 8); }
        if (hepsiAyrildi) {
          const { kalan } = await kararVer((await hataliylaKolsuz(h.kol, 8)).kayit, sonraki, { gorulen: 8, adet: 5 });
          await kararVer(kalan!.kayitId, 'kabul', { gorulen: 3 });
        } else await kararVer((await hataliylaBitir(h.kol, 3, 5))[0]!.kayit, sonraki);
        await bitirVeBak(k);
      }
    });
  }

  test('5091 kabul edilen parçanın kolu üstten geride kaldı, malzemenin bir kısmı elle: kol durmadan ilerler', async () => {
    for (const elle of ELLE) for (const ustSayildi of [true, false]) {
      const k = await hazirla(elle, 0);
      const h = (await hataliylaBitir(k.id, 1, 8))[0]!;
      if (ustSayildi) await say(k.id, 1); else { await basla(k.id); await sayimYaz(k.id, 0).catch(() => undefined); await bitir(k.id); }
      await kararVer(h.kayit, 'kabul');
      await bitirVeBak(k);
    }
  });
});
