import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../../kisiler/disari.ts';
import { dfSuresiDolanlariAskiyaAl, liste } from './servis.ts';

// 4513 D5: liste uyarıları (sabit bugün) ve DF süresi işi: 30. gün değişmez, 31. gün Askıda, tekrar koşu bir şey değiştirmez.
describe('Tedarikçi değerlendirme listesi uyarıları ve DF süresi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonId = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const firmaAc = async (ad: string) =>
    (await vt().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'tedarikci', $2) RETURNING id", [ad, yonId]))!.id;
  const sartli = (firma: number, dfBitis: string) => vt().sorgu(
    `INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, sonraki_degerlendirme, df_bitis, kisi_id)
     VALUES ($1, 'sartli_onayli', 'degerlendirme', '2027-12-14', $2, $3)`, [firma, dfBitis, yonId]);

  before(async () => {
    ortam = await testVeritabaniKur('km_td_liste');
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tdl-yon', parola: 'dogru-parola-1' }));
  });
  after(async () => { await ortam?.kaldir(); });

  test('DF bitiş günü değişmez; ertesi gün Askıda, gerekçe geçmişte; ikinci koşu bir şey değiştirmez', async () => {
    const firma = await firmaAc('Deneme DF');
    await sartli(firma, '2026-12-14');
    assert.equal(await vt().tx((db) => dfSuresiDolanlariAskiyaAl(db, '2026-12-14')), 0);
    assert.equal(await vt().tx((db) => dfSuresiDolanlariAskiyaAl(db, '2026-12-15')), 1);
    assert.equal(await vt().tx((db) => dfSuresiDolanlariAskiyaAl(db, '2026-12-16')), 0);
    const d = await vt().tek<{ durum: string; df: string | null }>('SELECT durum, df_bitis::text AS df FROM kalite_merkezi_td_durum WHERE firma_id = $1', [firma]);
    assert.deepEqual(d, { durum: 'askida', df: null });
    const g = await vt().sorgu<{ onceki: string; durum: string; gerekce: string }>(
      'SELECT onceki_durum AS onceki, durum, gerekce FROM kalite_merkezi_td_durum_gecmisi WHERE firma_id = $1', [firma]);
    assert.deepEqual(g, [{ onceki: 'sartli_onayli', durum: 'askida', gerekce: 'DF süresi doldu (otomatik).' }]);
  });

  test('liste: DF işliyor, form 10 iş günü dönmedi, sonraki değerlendirme yakın; uyarısız firma boş', async () => {
    const df = await firmaAc('Deneme Liste DF');
    await sartli(df, '2027-01-10');
    const form = await firmaAc('Deneme Liste Form');
    await vt().sorgu(
      "INSERT INTO kalite_merkezi_td_degerlendirme (firma_id, tur, olusturan_id, olusturma) VALUES ($1, 'ilk', $2, '2026-12-01T10:00:00+03:00')", [form, yonId]);
    const yakin = await firmaAc('Deneme Liste Yakin');
    await vt().sorgu(
      "INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, sonraki_degerlendirme, kisi_id) VALUES ($1, 'onayli', 'degerlendirme', '2027-01-10', $2)", [yakin, yonId]);
    const sakin = await firmaAc('Deneme Liste Sakin');
    const l = await vt().tx((db) => liste(db, '2026-12-15'));
    const bul = (id: number) => l.firmalar.find((f) => f.id === id)!;
    assert.deepEqual(bul(df).uyarilar, ['df_acik']);
    assert.equal(bul(df).dfBitis, '2027-01-10');
    assert.deepEqual(bul(form).uyarilar, ['form_donmedi']);
    assert.deepEqual(bul(yakin).uyarilar, ['degerlendirme_yakin']);
    assert.deepEqual(bul(sakin).uyarilar, []);
    assert.deepEqual((await vt().tx((db) => liste(db, '2026-12-14'))).firmalar.find((f) => f.id === form)!.uyarilar, []);
  });

  test('Test D5 bilgisi: belge bitişi yalnız onaylanan son değerlendirmeden; DF işi yalnız şartlı onaylıda', async () => {
    const b = await firmaAc('Deneme Belge Onayli');
    const deg = async (asama: string) => (await vt().tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_td_degerlendirme (firma_id, tur, asama, olusturan_id, onaylayan_id, sonuc, puan)
       VALUES ($1, 'ilk', $2, $3, $4, $5, $6) RETURNING id`,
      [b, asama, yonId, asama === 'onaylandi' ? yonId : null, asama === 'onaylandi' ? 'onayli' : null, asama === 'onaylandi' ? 80 : null]))!.id;
    const cevap = (id: number, bitis: string) => vt().sorgu(
      "INSERT INTO kalite_merkezi_td_cevap (degerlendirme_id, soru_no, cevap, gecerlilik_bitis, kisi_id) VALUES ($1, '1.1', 'evet', $2, $3)", [id, bitis, yonId]);
    await cevap(await deg('onaylandi'), '2027-06-30');
    await cevap(await deg('taslak'), '2026-11-01');
    assert.equal((await vt().tx((db) => liste(db, '2026-12-15'))).firmalar.find((f) => f.id === b)!.belgeBitis, '2027-06-30');
    const o = await firmaAc('Deneme DF Onayli');
    await vt().sorgu(
      "INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, df_bitis, kisi_id) VALUES ($1, 'onayli', 'degerlendirme', '2026-12-01', $2)", [o, yonId]);
    assert.equal(await vt().tx((db) => dfSuresiDolanlariAskiyaAl(db, '2026-12-15')), 0);
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM kalite_merkezi_td_durum WHERE firma_id = $1', [o]))?.durum, 'onayli');
  });
});
