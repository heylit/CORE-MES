import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { projeListesiSorgusu } from '#paylasilan/sozlesme/projeler.ts';
import type { ProjeListesiSorgusu } from '#paylasilan/sozlesme/projeler.ts';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { projeListesi } from './servis.ts';

// 4814 D2a: proje listesi her izinli sütunda sunucuda, bütün listede sıralanır.
describe('projeler listesinin sıralaması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const idler: number[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };

  before(async () => {
    ortam = await testVeritabaniKur('projeler_siralama');
    const kisi = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yazan', kullaniciAdi: 'proje-siralama', parola: 'dogru-parola-1' }));
    const firma = async (ad: string, aktif: boolean): Promise<number> => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, aktif, olusturan_id) VALUES ($1, 'musteri', $2, $3) RETURNING id", [ad, aktif, kisi]))!.id;
    const zimba = await firma('ORN Zımba', true);
    const celik = await firma('ORN Çelik', false);
    for (const [kod, ad, firmaId, bitis] of [['ORN-10', 'ORN Şase', zimba, null], ['ORN-2', 'ORN Sac', celik, '2027-01-02'], ['ORN-1', 'ORN Cıvata', null, '2026-12-31']] as const) {
      idler.push((await o().sahip.tek<{ id: number }>(
        "INSERT INTO projeler_proje (kod, ad, firma_id, bitis, olusturan_id) VALUES ($1, $2, $3, $4, $5) RETURNING id", [kod, ad, firmaId, bitis, kisi]))!.id);
    }
  });
  after(async () => { await ortam?.kaldir(); });

  const kodlar = (s: ProjeListesiSorgusu) => o().vt.tx(async (db) => (await projeListesi(db, projeListesiSorgusu.parse(s), false)).satirlar.map((p) => p.kod));

  test('kod doğal sayı, ad Türkçe harf, müşteri görünen ada göre; müşterisiz ve bitişsiz proje iki yönde de sonda', async () => {
    assert.deepEqual(await kodlar({ sirala: 'kod' }), ['ORN-1', 'ORN-2', 'ORN-10']);
    assert.deepEqual(await kodlar({ sirala: 'ad' }), ['ORN-1', 'ORN-2', 'ORN-10'], 'Cıvata, Sac, Şase');
    assert.deepEqual(await kodlar({ sirala: 'firma' }), ['ORN-2', 'ORN-10', 'ORN-1']);
    assert.deepEqual(await kodlar({ sirala: 'firma', yon: 'azalan' }), ['ORN-10', 'ORN-2', 'ORN-1']);
    assert.deepEqual(await kodlar({ sirala: 'bitis', yon: 'azalan' }), ['ORN-2', 'ORN-1', 'ORN-10']);
  });

  test('5047: liste açanı ve son düzenleyeni adıyla verir; düzenlenmemiş projede düzenleyen null', async () => {
    const duzenleyen = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Düzenleyen', kullaniciAdi: 'proje-duzenleyen', parola: 'dogru-parola-1' }));
    await o().sahip.sorgu("UPDATE projeler_proje SET guncelleyen_id = $1, guncelleme = now() + interval '1 hour', surum = surum + 1 WHERE kod = 'ORN-2'", [duzenleyen]);
    const satirlar = await o().vt.tx(async (db) => (await projeListesi(db, projeListesiSorgusu.parse({ sirala: 'kod' }), false)).satirlar);
    assert.deepEqual(satirlar.map((p) => [p.kod, p.iz?.acan.ad, p.iz?.duzenleyen?.ad ?? null]), [
      ['ORN-1', 'Deneme Yazan', null], ['ORN-2', 'Deneme Yazan', 'Deneme Düzenleyen'], ['ORN-10', 'Deneme Yazan', null],
    ]);
    assert.equal(satirlar[1]?.iz?.acan.zaman, satirlar[1]?.olusturma);
    assert.equal(satirlar[1]?.iz?.duzenleyen?.zaman, satirlar[1]?.guncelleme);
  });

  test('her izinli alan iki yönde sayfalanınca satır yinelenmez ve kaybolmaz', async () => {
    await siralamaSayfalariniDene(projeListesiSorgusu.shape.sirala.unwrap().options, idler,
      (s) => o().vt.tx((db) => projeListesi(db, projeListesiSorgusu.parse(s), false)));
  });
});
