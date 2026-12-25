import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5090: aynı adımda iki hatalı kayıt, ikisi de hurda. 9 parça, 5 kg/parça, 45 kg stok; malzeme elle verilmemiş, bir kısmı ya da hepsi elle verilmiş.
// Veriler uydurmadır.
type Karar = Parameters<typeof hataliKarariVer>[3]['karar'];
const ELLE = [null, '10', '45'] as const;

describe('5090 aynı adımda iki kez hatalı ayrılan parça (gerçek PostgreSQL)', () => {
  const { basla, bitir, denkMi, hatali, kanalSec, kim, kur, o, say, tx, verildi } = hataliElleOrtami('stok_hatali_iki_kez');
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

  for (const [ad, gecilen] of [['ilk', 0], ['orta', 1]] as const) test(`5090 ${ad} adımda önce 5, sonra 3 parça hatalı, ikisi de hurda: elle verilenin kalanı ikinci ayrılana da geçer`, async () => {
    for (const elle of ELLE) {
      const k = await hazirla(elle, gecilen);
      await basla(k.id);
      for (const adet of [5, 3]) await kararVer((await hatali(k.id, adet)).kayit, 'hurda');
      await bitir(k.id);
      for (let e = await siradaki(k.id); e != null; e = await siradaki(k.id)) await say(e.id, 1);
      await denkMi(k);
    }
  });
});
