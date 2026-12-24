import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { epostaDefterSorgusu } from '#paylasilan/sozlesme/bildirim-eposta.ts';
import { bildirimYayinListeSorgusu } from '#paylasilan/sozlesme/bildirim.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { epostaDefteri } from './eposta.ts';
import { yayinListesi } from './yayin.ts';

describe('gönderim defteri ve duyuruların sıralaması (4814, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const kisiler: number[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  before(async () => {
    ortam = await testVeritabaniKur('bildirim_siralama');
    for (const [ad, kullaniciAdi] of [['Deneme Zeynep', 'bs-z'], ['Deneme Çınar', 'bs-c']] as const) {
      kisiler.push(await o().vt.tx((db) => yoneticiOlustur(db, { ad, kullaniciAdi, parola: 'dogru-parola-1' })));
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('gönderim defteri: kişi adı Türkçe, kayıt no sayı değeriyle, sonuç süzgecin sırasıyla; kişisiz ve numarasız kayıt sonda', async () => {
    const id: number[] = [];
    for (const [zaman, kisi, baslik, no, sonuc] of [
      ['2026-01-02T00:00:00Z', kisiler[0], 'Çizim yayınlandı', 'ORN-10', 'atlandi'],
      ['2026-01-03T00:00:00Z', kisiler[1], 'Zaman doldu', 'ORN-2', 'gonderildi'],
      ['2026-01-01T00:00:00Z', null, 'Deneme', null, 'gonderilemedi'],
    ]) {
      id.push((await o().sahip.tek<{ id: number }>(
        "INSERT INTO bildirim_eposta_defteri (zaman, kisi_id, tur, baslik, kayit_no, sonuc) VALUES ($1, $2, 'bildirim.deneme', $3, $4, $5) RETURNING id", [zaman, kisi, baslik, no, sonuc]))!.id);
    }
    const oku = (s: Record<string, unknown>) => o().vt.tx((db) => epostaDefteri(db, epostaDefterSorgusu.parse(s)));
    const sira = async (s: Record<string, unknown>) => (await oku(s)).satirlar.map((x) => id.indexOf(x.id));
    assert.deepEqual(await sira({}), [1, 0, 2]);
    assert.deepEqual(await sira({ sirala: 'zaman' }), [2, 0, 1]);
    assert.deepEqual(await sira({ sirala: 'kisi' }), [1, 0, 2]);
    assert.deepEqual(await sira({ sirala: 'kisi', yon: 'azalan' }), [0, 1, 2]);
    assert.deepEqual(await sira({ sirala: 'olay' }), [0, 2, 1]);
    assert.deepEqual(await sira({ sirala: 'kayit' }), [1, 0, 2]);
    assert.deepEqual(await sira({ sirala: 'kayit', yon: 'azalan' }), [0, 1, 2]);
    assert.deepEqual(await sira({ sirala: 'sonuc' }), [1, 2, 0]);
    await siralamaSayfalariniDene(epostaDefterSorgusu.shape.sirala.unwrap().options, id, oku);
  });

  test('duyurular: "Zaman" yayın zamanıdır; sıra istenmezse son yazılan üstte', async () => {
    const id: number[] = [];
    for (const [yazildi, yayin] of [['2026-01-01', '2026-01-09'], ['2026-01-02', '2026-01-05'], ['2026-01-03', '2026-01-07']]) {
      id.push((await o().sahip.tek<{ id: number }>(
        `INSERT INTO bildirim_yayini (yazan_kisi_id, tur, simge, baslik, hedef_turu, ortada, onay_istenir, yayin_zamani, olusturuldu)
         VALUES ($1, 'duyuru', 'bell', 'Deneme duyurusu', 'herkes', false, false, $3, $2) RETURNING id`, [kisiler[0], yazildi, yayin]))!.id);
    }
    const oku = (s: Record<string, unknown>) => o().vt.tx(async (db) => yayinListesi(db, (await kullaniciYukle(db, kisiler[0]!))!, bildirimYayinListeSorgusu.parse(s)));
    const sira = async (s: Record<string, unknown>) => (await oku(s)).satirlar.map((x) => id.indexOf(x.id));
    assert.deepEqual(await sira({}), [2, 1, 0]);
    assert.deepEqual(await sira({ sirala: 'zaman' }), [1, 2, 0]);
    assert.deepEqual(await sira({ sirala: 'zaman', yon: 'azalan' }), [0, 2, 1]);
    await siralamaSayfalariniDene(['zaman'] as const, id, oku);
  });
});
