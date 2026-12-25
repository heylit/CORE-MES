import assert from 'node:assert/strict';
import { before } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5085: tekrar adımından ayrılan parçanın yan durumlarını koşan dosyaların (hatali-dar-op-kol, -malzeme, -bolunen, -numara) ortak kurulumu.
// İş 9 parça, parça başına 5 kg. describe içinde bir kez çağrılır. Veriler uydurmadır.
type Son = 'rework' | 'kabul' | 'hurda';
export const DUZ = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }];
export const hal = (elle: string | null): string => (elle === null ? 'elle malzeme yok' : `${elle} kg elle`);
export function tekrarOrtami(ad: string) {
  const t = hataliElleOrtami(ad);
  const { kur, verildi, say, basla, karar, hatali, tx, kim, o, istek } = t;
  before(() => { t.kanalSec('ret'); });
  const ac = async (e: number): Promise<void> => { await t.makineVer(e); await tx((db) => emirBaslat(db, kim('operator'), e)); };
  // Sıradaki adımda parçaların hepsi hatalı ayrılır, rework görür; tekrar adımı açılır ve bir parçası sayılır.
  const tekrardaBasla = async (e: number, adet: number): Promise<void> => { await ac(e); await karar(await hatali(e, adet), 'rework'); await say(e, adet); await basla(e); };
  const op20Tekrari = async (elle: string | null, adimlar: Parameters<typeof kur>[0] & object = { adimlar: DUZ }) => {
    const k = await kur(adimlar);
    if (elle !== null) await verildi(k, elle);
    await say(k.id, 9);
    await tekrardaBasla(k.id, 9);
    return k;
  };
  const kismi = (kayit: number, k: Son, beklenenAdet: number, adet?: number) =>
    tx((db) => hataliKarariVer(db, kim('yonetici'), kayit, { karar: k, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(adet === undefined ? {} : { adet }) }));
  const oplar = async (e: number): Promise<number[]> => (await o().sahip.sorgu<{ o: number }>('SELECT op_no AS o FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e])).map((x) => x.o);
  const kayitSayisi = async (e: number) => o().sahip.tek(
    `SELECT (SELECT count(*)::int FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1) AS emir, (SELECT count(*)::int FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1) AS adim,
      (SELECT count(*)::int FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1) AS kayit, (SELECT count(*)::int FROM stok_hareketi) AS hareket`, [e]);
  const retMi = async (e: number, adet: number, metin = /boş numara yok; planlamaya bildirin/): Promise<void> => {
    const once = await kayitSayisi(e);
    const c = await istek<{ mesaj: string }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(c.durum, 409);
    assert.match(c.govde.mesaj, metin);
    assert.deepEqual(await kayitSayisi(e), once);
  };
  return { ...t, ac, tekrardaBasla, op20Tekrari, kismi, oplar, kayitSayisi, retMi };
}
