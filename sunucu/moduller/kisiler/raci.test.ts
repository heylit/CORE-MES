import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { RaciCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from './disari.ts';

const PAROLA = 'dogru-parola-1';

// 3974 b: sorumluluk matrisi bilgi amaçlıdır. Personeli gören okur; yalnız raci-yaz (yönetici, üretim müdürü) yazar.
// Tesis ana kaynaktır; kapsamda yalnız fark durur, '-' kapsamda boştur.
describe('sorumluluk matrisi (RACI; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerezler = new Map<string, string>();

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const rolId = async (kod: string): Promise<number> => {
    const rol = await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]);
    if (!rol) throw new Error(`rol yok: ${kod}`);
    return rol.id;
  };
  async function girisYap(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const yoneticiRolu = await rolId('yonetici');
    const hedef = await rolId(rolKodu);
    await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (yoneticiId === 0) yoneticiId = id;
      if (hedef !== yoneticiRolu) {
        await rolAta(db, yoneticiId, id, hedef);
        await rolAl(db, yoneticiId, id, yoneticiRolu);
      }
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  const cerez = async (rolKodu: string): Promise<string> => {
    const var_ = cerezler.get(rolKodu);
    if (var_ !== undefined) return var_;
    const yeni = await girisYap(`raci-${rolKodu.replaceAll('_', '-')}`, rolKodu);
    cerezler.set(rolKodu, yeni);
    return yeni;
  };
  const istek = (c: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: c }, ...(payload === undefined ? {} : { payload }) });
  const harf = (m: RaciCevabi, faaliyetId: number, rol: number) => m.hucreler.find((h) => h.faaliyetId === faaliyetId && h.rolId === rol);

  before(async () => {
    ortam = await testVeritabaniKur('kisiraci');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await cerez('yonetici');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('üç yazma ucu yalnız raci-yaz ile: üretim müdürü yazar; personeli okuyan ama raci-yaz\'ı olmayan müdür her birinde reddedilir, okur', async () => {
    const yuk = { surec: 'uretim', ad: 'Yetki deneme faaliyeti' };
    for (const rol of ['mudur', 'operator', 'kalite']) {
      const red = await istek(await cerez(rol), 'POST', '/raci/faaliyetler', yuk);
      assert.equal(red.statusCode, 403, `${rol}: ${red.body}`);
    }
    const kabul = await istek(await cerez('uretim_muduru'), 'POST', '/raci/faaliyetler', yuk);
    assert.equal(kabul.statusCode, 200, kabul.body);
    const f = kabul.json() as { id: number; surum: number };
    const kalite = await rolId('kalite');
    const kaydet = { degisiklikler: [{ faaliyetId: f.id, rolId: kalite, harf: 'A' }] };
    const guncelle = { surec: 'uretim', ad: 'Yetki deneme faaliyeti', aktif: true, surum: f.surum };
    for (const rol of ['mudur', 'operator', 'kalite']) {
      assert.equal((await istek(await cerez(rol), 'POST', '/raci/kaydet', kaydet)).statusCode, 403, `${rol} kaydet`);
      assert.equal((await istek(await cerez(rol), 'POST', `/raci/faaliyetler/${f.id}/guncelle`, guncelle)).statusCode, 403, `${rol} güncelle`);
    }
    assert.equal((await istek(await cerez('uretim_muduru'), 'POST', '/raci/kaydet', kaydet)).statusCode, 200);
    assert.equal((await istek(await cerez('uretim_muduru'), 'POST', `/raci/faaliyetler/${f.id}/guncelle`, guncelle)).statusCode, 200);
    // müdürde kisiler.oku var: yazma uçlarındaki 403 yalnız raci-yaz eksikliğinden gelir.
    assert.equal((await istek(await cerez('mudur'), 'GET', '/raci')).statusCode, 200);
    const okuma = await istek(await cerez('uretim_muduru'), 'GET', '/raci');
    assert.equal(okuma.statusCode, 200, okuma.body);
    assert.ok((okuma.json() as RaciCevabi).faaliyetler.some((f) => f.ad === 'Yetki deneme faaliyeti'));
    const ayni = await istek(await cerez('yonetici'), 'POST', '/raci/faaliyetler', { surec: 'plan', ad: ' yetki DENEME faaliyeti ' });
    assert.equal(ayni.statusCode, 409, ayni.body);
  });

  test('roller sütunu bayraklı rolü taşımaz, rolün aktif kişilerini adıyla verir', async () => {
    const m = (await istek(await cerez('yonetici'), 'GET', '/raci')).json() as RaciCevabi;
    const yonetici = await rolId('yonetici');
    const mudur = await rolId('uretim_muduru');
    assert.equal(m.roller.some((r) => r.id === yonetici), false);
    assert.deepEqual(m.roller.find((r) => r.id === mudur)?.kisiler.map((k) => k.ad), ['Deneme raci-uretim-muduru']);
  });

  test('kapsam: tesis ana kaynaktır; istasyonda yalnız fark durur, "-" orada boşaltır, tesisle aynı harf fark sayılmaz ve silinir', async () => {
    const y = await cerez('yonetici');
    const f = ((await istek(y, 'POST', '/raci/faaliyetler', { surec: 'kalite', ad: 'İlk parça onayı deneme' })).json() as { id: number }).id;
    const kalite = await rolId('kalite');
    const operator = await rolId('operator');
    const im = await vt().tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('RACI-IM', 'Deneme merkezi') RETURNING id");
    const ist = await vt().tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('RACI-01', 'Deneme istasyonu', $1, 'talasli') RETURNING id", [im?.id]);
    assert.ok(ist);

    const tesis = await istek(y, 'POST', '/raci/kaydet', { degisiklikler: [{ faaliyetId: f, rolId: kalite, harf: 'A' }, { faaliyetId: f, rolId: operator, harf: 'R' }] });
    assert.equal(tesis.statusCode, 200, tesis.body);

    const kapsam = await istek(y, 'POST', '/raci/kaydet', {
      istasyonId: ist.id,
      degisiklikler: [{ faaliyetId: f, rolId: kalite, harf: 'R' }, { faaliyetId: f, rolId: operator, harf: '-' }],
    });
    assert.equal(kapsam.statusCode, 200, kapsam.body);
    const m = kapsam.json() as RaciCevabi;
    assert.deepEqual(harf(m, f, kalite), { faaliyetId: f, rolId: kalite, harf: 'R', kaynak: 'kapsam' });
    assert.deepEqual(harf(m, f, operator), { faaliyetId: f, rolId: operator, harf: null, kaynak: 'kapsam' });

    const tesisGorunumu = (await istek(y, 'GET', '/raci')).json() as RaciCevabi;
    assert.deepEqual(harf(tesisGorunumu, f, kalite), { faaliyetId: f, rolId: kalite, harf: 'A', kaynak: 'tesis' });
    const merkez = (await istek(y, 'GET', `/raci?isMerkeziId=${im?.id}`)).json() as RaciCevabi;
    assert.equal(harf(merkez, f, kalite)?.kaynak, 'tesis');

    // Tesisle aynı harf: kapsamdaki fark silinir, hücre tesisten gelir.
    const geri = (await istek(y, 'POST', '/raci/kaydet', { istasyonId: ist.id, degisiklikler: [{ faaliyetId: f, rolId: kalite, harf: 'A' }] })).json() as RaciCevabi;
    assert.deepEqual(harf(geri, f, kalite), { faaliyetId: f, rolId: kalite, harf: 'A', kaynak: 'tesis' });
    const kalan = await vt().sorgu<{ harf: string }>('SELECT harf FROM raci_hucresi WHERE faaliyet_id = $1 AND istasyon_id = $2 ORDER BY rol_id', [f, ist.id]);
    assert.deepEqual(kalan.map((s) => s.harf), ['-']);

    // İstasyon silinince farkları da gider.
    await vt().sorgu('DELETE FROM istasyon WHERE id = $1', [ist.id]);
    assert.equal((await vt().sorgu('SELECT 1 FROM raci_hucresi WHERE istasyon_id = $1', [ist.id])).length, 0);
  });

  test('geçersiz kayıt reddedilir: tesiste "-", iki kapsam birden, olmayan istasyon ya da faaliyet, bayraklı rol', async () => {
    const y = await cerez('yonetici');
    const f = ((await istek(y, 'POST', '/raci/faaliyetler', { surec: 'tedarik', ad: 'Red deneme' })).json() as { id: number }).id;
    const kalite = await rolId('kalite');
    const durum = async (govde: object): Promise<number> => (await istek(y, 'POST', '/raci/kaydet', govde)).statusCode;
    assert.equal(await durum({ degisiklikler: [{ faaliyetId: f, rolId: kalite, harf: '-' }] }), 400);
    assert.equal(await durum({ isMerkeziId: 1, istasyonId: 1, degisiklikler: [{ faaliyetId: f, rolId: kalite, harf: 'R' }] }), 400);
    assert.equal(await durum({ istasyonId: 999999, degisiklikler: [{ faaliyetId: f, rolId: kalite, harf: 'R' }] }), 409);
    assert.equal(await durum({ degisiklikler: [{ faaliyetId: 999999, rolId: kalite, harf: 'R' }] }), 409);
    assert.equal(await durum({ degisiklikler: [{ faaliyetId: f, rolId: await rolId('yonetici'), harf: 'R' }] }), 400);
    const m = (await istek(y, 'GET', '/raci')).json() as RaciCevabi;
    assert.equal(m.hucreler.some((h) => h.faaliyetId === f), false);
  });

  test('faaliyet güncelleme sürümlüdür: eski sürüm 409, olmayan 404; pasife alınan listede kalır', async () => {
    const y = await cerez('yonetici');
    const f = (await istek(y, 'POST', '/raci/faaliyetler', { surec: 'finans', ad: 'Fatura deneme' })).json() as { id: number; surum: number };
    const yuk = { surec: 'finans', ad: 'Fatura onayı deneme', aktif: false, surum: f.surum };
    const ok = await istek(y, 'POST', `/raci/faaliyetler/${f.id}/guncelle`, yuk);
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal((await istek(y, 'POST', `/raci/faaliyetler/${f.id}/guncelle`, yuk)).statusCode, 409);
    assert.equal((await istek(y, 'POST', '/raci/faaliyetler/999999/guncelle', yuk)).statusCode, 404);
    const m = (await istek(y, 'GET', '/raci')).json() as RaciCevabi;
    assert.deepEqual(m.faaliyetler.filter((x) => x.id === f.id).map((x) => [x.ad, x.aktif]), [['Fatura onayı deneme', false]]);
  });
  test('4100 a: faaliyet sistem işlemlerine bağlanır; uyumsuzluk işaretlenir, rol yetkileri değişmez', async () => {
    const y = await cerez('yonetici');
    const kalite = await rolId('kalite');
    const operator = await rolId('operator');
    // Kalitede olup operatörde olmayan bir işlem: kalite I alır (uyumlu), operatör R alır (yetkisiz).
    const ortak = await vt().tek<{ islem: string }>(
      'SELECT islem FROM rol_islemi WHERE rol_id = $1 AND islem NOT IN (SELECT islem FROM rol_islemi WHERE rol_id = $2) ORDER BY islem LIMIT 1', [kalite, operator]);
    assert.ok(ortak, 'kalite rolünde operatörde olmayan işlem yok');
    const islem = ortak.islem;
    const yetkiOnce = await vt().sorgu<{ n: string }>('SELECT count(*) AS n FROM rol_islemi');

    assert.equal((await istek(y, 'POST', '/raci/faaliyetler', { surec: 'kalite', ad: 'Uyum bilinmeyen', islemler: ['yok.boyle-islem'] })).statusCode, 400);
    assert.equal((await istek(y, 'POST', '/raci/faaliyetler', { surec: 'kalite', ad: 'Uyum biçimsiz', islemler: ['Kalite Onay'] })).statusCode, 400);
    const eklenen = await istek(y, 'POST', '/raci/faaliyetler', { surec: 'kalite', ad: 'Uyum deneme', islemler: [islem, islem] });
    assert.equal(eklenen.statusCode, 200, eklenen.body);
    const f = eklenen.json() as { id: number; surum: number; islemler: string[] };
    assert.deepEqual(f.islemler, [islem]);

    const kayit = await istek(y, 'POST', '/raci/kaydet', { degisiklikler: [{ faaliyetId: f.id, rolId: kalite, harf: 'I' }, { faaliyetId: f.id, rolId: operator, harf: 'R' }] });
    assert.equal(kayit.statusCode, 200, kayit.body);
    const m = kayit.json() as RaciCevabi;
    const bu = (m.uyumsuzluklar ?? []).filter((u) => u.faaliyetId === f.id);
    assert.deepEqual(bu.filter((u) => u.tur === 'yetkisiz').map((u) => u.rolId), [operator]);
    assert.equal(bu.some((u) => u.rolId === kalite), false);
    // Harfsiz listesi, işlemi olup harfi olmayan bayraksız rollerin tamamıdır.
    const beklenenHarfsiz = (await vt().sorgu<{ id: number }>(
      'SELECT r.id FROM rol r JOIN rol_islemi ri ON ri.rol_id = r.id WHERE NOT r.yonetici AND ri.islem = $1 AND r.id <> $2 ORDER BY r.id', [islem, kalite])).map((r) => r.id);
    assert.deepEqual(bu.filter((u) => u.tur === 'harfsiz').map((u) => u.rolId).sort((a, b) => a - b), beklenenHarfsiz);
    assert.equal(m.faaliyetler.find((x) => x.id === f.id)?.islemler.join(), islem);

    // Bağsız güncelleme bağı korur; boş liste bağı kaldırır ve işaret kalkar.
    const ad = await istek(y, 'POST', `/raci/faaliyetler/${f.id}/guncelle`, { surec: 'kalite', ad: 'Uyum deneme 2', aktif: true, surum: f.surum });
    assert.equal(ad.statusCode, 200, ad.body);
    const f2 = ad.json() as { surum: number; islemler: string[] };
    assert.deepEqual(f2.islemler, [islem]);
    const bos = await istek(y, 'POST', `/raci/faaliyetler/${f.id}/guncelle`, { surec: 'kalite', ad: 'Uyum deneme 2', aktif: true, surum: f2.surum, islemler: [] });
    assert.equal(bos.statusCode, 200, bos.body);
    const sonra = (await istek(y, 'GET', '/raci')).json() as RaciCevabi;
    assert.equal((sonra.uyumsuzluklar ?? []).some((u) => u.faaliyetId === f.id), false);

    // Risk 4100 D1: uyumsuzluk rolün işlemlerini ele verir; rol-işlem matrisi gibi yalnız rol yönetene açık (kart #586).
    // Personeli okuyan ama rolleri yönetmeyen müdür ve raci-yaz'ı olan üretim müdürü listeyi almaz; yönetici alır.
    for (const rol of ['mudur', 'uretim_muduru']) {
      const yetki = await vt().tek('SELECT 1 FROM rol_islemi WHERE rol_id = $1 AND islem = $2', [await rolId(rol), 'kisiler.rol-yonet']);
      assert.equal(yetki, null, `${rol} rol-yonet taşımamalı (test ön koşulu)`);
      const okuma = await istek(await cerez(rol), 'GET', '/raci');
      assert.equal(okuma.statusCode, 200, okuma.body);
      assert.equal((okuma.json() as RaciCevabi).uyumsuzluklar, null, rol);
    }
    const geriYaz = await istek(await cerez('uretim_muduru'), 'POST', '/raci/kaydet', { degisiklikler: [{ faaliyetId: f.id, rolId: operator, harf: 'R' }] });
    assert.equal(geriYaz.statusCode, 200, geriYaz.body);
    assert.equal((geriYaz.json() as RaciCevabi).uyumsuzluklar, null);
    assert.ok(Array.isArray(((await istek(y, 'GET', '/raci')).json() as RaciCevabi).uyumsuzluklar));

    // Matris hiçbir rolün yetkisini değiştirmez.
    assert.deepEqual(await vt().sorgu<{ n: string }>('SELECT count(*) AS n FROM rol_islemi'), yetkiOnce);
  });
});
