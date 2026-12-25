import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5091: aynı işte birden çok hatalı kayıt. 9 parça, 5 kg/parça, 45 kg stok; malzeme elle verilmemiş, bir kısmı ya da hepsi elle verilmiş.
// Veriler uydurmadır.
type Karar = Parameters<typeof hataliKarariVer>[3]['karar'];
const ELLE = [null, '10', '45'] as const;

describe('5091 son adımda da hatalı ayrılan parça (gerçek PostgreSQL)', () => {
  const { denkMi, hataliylaBitir, hataliylaKolsuz, kanalSec, kim, kur, o, say, tx, verildi } = hataliElleOrtami('stok_hatali_son_adim');
  before(() => { kanalSec('ret'); });
  const kararVer = (kayit: number, karar: Karar) => tx((db) => hataliKarariVer(db, kim('yonetici'), kayit, { karar, not: 'ORN not', ncrKimlik: null }));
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
    await denkMi(k);
  };

  for (const once of ['kol', 'üst'] as const) for (const [kol, ust] of [['kabul', 'kabul'], ['rework', 'kabul'], ['kabul', 'hurda'], ['hurda', 'kabul']] as const) {
    test(`5091 orta adımda 8 parça ayrıldı, kalan parça son adımda ayrıldı; önce ${once} işin kararı (8'i ${kol}, kalanı ${ust}): bitenin malzemesi stokta kalmaz`, async () => {
      for (const elle of ELLE) {
        const k = await hazirla(elle, 1);
        const kolda = (await hataliylaBitir(k.id, 1, 8))[0]!.kayit, ustte = (await hataliylaKolsuz(k.id, 1)).kayit;
        for (const [kayit, karar] of once === 'kol' ? [[kolda, kol], [ustte, ust]] as const : [[ustte, ust], [kolda, kol]] as const) await kararVer(kayit, karar);
        await bitirVeBak(k);
      }
    });
  }
});
