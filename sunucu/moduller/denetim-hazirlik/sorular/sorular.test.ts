import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Soru, SoruListeleriCevabi, SoruListesiCevabi } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { departmanKaynagiKaydet } from './kaynaklar.ts';

const PAROLA = 'dogru-parola-1';
const soru = (metin: string, maddeler: Soru['maddeler'] = []): Soru => ({ metin, maddeler });

describe('denetim soru listeleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let yazar = '';
  let okur = '';
  let departmanNo = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const rol = (await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]))!.id;
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      for (const r of (await rolAta(db, yoneticiId, id, rol)).roller) if (r.id !== rol) await rolAl(db, yoneticiId, id, r.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  const KOK = '/api/denetim-hazirlik/soru-listeleri';
  const oku = (yol = '', cerez = yazar) => app.inject({ method: 'GET', url: KOK + yol, headers: { cookie: cerez } });
  const yaz = (yol: string, govde: object, cerez = yazar, kimlik: string = crypto.randomUUID()) =>
    app.inject({ method: 'POST', url: KOK + yol, headers: { cookie: cerez, 'istek-kimligi': kimlik }, payload: govde });
  type Cevap = Awaited<ReturnType<typeof yaz>>;
  const liste = (c: Cevap): SoruListesiCevabi => { assert.equal(c.statusCode, 200, c.body); return c.json(); };
  const ac = async (ad: string): Promise<SoruListesiCevabi> => liste(await yaz('', { ad, departmanNo }));
  const taslak = (l: SoruListesiCevabi, sorular: Soru[]) => yaz(`/${String(l.id)}/taslak`, { sorular, surum: l.surum });
  const yayimla = (l: SoruListesiCevabi) => yaz(`/${String(l.id)}/yayimla`, { surum: l.surum });

  before(async () => {
    ortam = await testVeritabaniKur('denetim_sorulari');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yazar = await kisi('yazar', ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz']);
    okur = await kisi('okur', ['denetim-hazirlik.oku']);
    departmanNo = (await ortam.vt.tek<{ no: number }>("INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('orn-1', 'Örnek Satın Alma', $1, $1) RETURNING no", [yoneticiId]))!.no;
    departmanKaynagiKaydet((db) => db.sorgu<{ no: number; ad: string }>('SELECT no, ad FROM ik_departman WHERE NOT iptal ORDER BY no'));
  });
  after(async () => { await ortam?.kaldir(); });

  test('A6: taslak yayımlanır, soruları değişmez; yeni taslak ikinci sürümü açar, eskisi kayıtta kalır', async () => {
    const acilan = await ac('Örnek liste');
    assert.deepEqual([acilan.departman, acilan.yayinda, acilan.taslak?.no, acilan.taslak?.soruSayisi], [{ no: departmanNo, ad: 'Örnek Satın Alma' }, null, 1, 0]);
    const ilk = [soru('Birinci örnek soru', [{ belge: 'iso9001', madde: '8.4' }, { belge: 'eydep', madde: 'Altyapı' }]), soru('İkinci örnek soru')];
    const yazilan = liste(await taslak(acilan, ilk));
    assert.deepEqual([yazilan.taslakSorular, yazilan.surum], [ilk, 2]);
    const yayin = liste(await yayimla(yazilan));
    assert.deepEqual([yayin.yayinda?.no, yayin.taslak, yayin.yayindakiSorular], [1, null, ilk]);
    assert.ok(yayin.yayinda?.yayim);
    const ikinci = liste(await taslak(yayin, [soru('Yeni örnek soru')]));
    assert.deepEqual([ikinci.yayindakiSorular, ikinci.taslakSorular, ikinci.taslak?.no], [ilk, [soru('Yeni örnek soru')], 2]);
    const son = liste(await yayimla(ikinci));
    assert.deepEqual([son.yayinda?.no, son.yayindakiSorular], [2, [soru('Yeni örnek soru')]]);
    const kayitta = await vt().sorgu<{ no: number; durum: string; n: number }>(
      'SELECT v.no, v.durum, count(s.id)::int AS n FROM denetim_hazirlik_soru_surumu v JOIN denetim_hazirlik_soru s ON s.surum_id = v.id WHERE v.liste_id = $1 GROUP BY v.id ORDER BY v.no', [son.id]);
    assert.deepEqual(kayitta.map((k) => [k.no, k.durum, k.n]), [[1, 'eski', 2], [2, 'yayinda', 1]]);
  });

  test('veritabanı yayımlanmış sürümü ve sorusunu doğrudan yazmaya da kapatır; taslak açıktır', async () => {
    const l = liste(await yayimla(liste(await taslak(await ac('Kilit listesi'), [soru('Kilitli soru')]))));
    const surumId = (await vt().tek<{ id: number }>('SELECT id FROM denetim_hazirlik_soru_surumu WHERE liste_id = $1', [l.id]))!.id;
    const kapali = [
      "UPDATE denetim_hazirlik_soru SET metin = 'x' WHERE surum_id = $1", 'DELETE FROM denetim_hazirlik_soru WHERE surum_id = $1',
      "INSERT INTO denetim_hazirlik_soru (surum_id, sira, metin) VALUES ($1, 9, 'x')", 'DELETE FROM denetim_hazirlik_soru_surumu WHERE id = $1',
      "UPDATE denetim_hazirlik_soru_surumu SET durum = 'taslak', yayim = NULL, yayimlayan_id = NULL WHERE id = $1",
      'UPDATE denetim_hazirlik_soru_surumu SET yayim = now() WHERE id = $1',
      "UPDATE denetim_hazirlik_soru_surumu SET durum = 'eski', yayim = yayim - interval '1 day' WHERE id = $1",
    ];
    for (const sql of kapali) await assert.rejects(vt().sorgu(sql, [surumId]), { code: '23514' }, sql);
    await assert.rejects(vt().sorgu('TRUNCATE denetim_hazirlik_soru'));
    const acik = liste(await taslak(l, [soru('Taslak soru')]));
    const taslakId = (await vt().tek<{ id: number }>("SELECT id FROM denetim_hazirlik_soru_surumu WHERE liste_id = $1 AND durum = 'taslak'", [acik.id]))!.id;
    await vt().sorgu("UPDATE denetim_hazirlik_soru SET metin = 'Değişen' WHERE surum_id = $1", [taslakId]);
    // Taslağın sorusu yayımlanmış sürüme taşınamaz.
    await assert.rejects(vt().sorgu('UPDATE denetim_hazirlik_soru SET surum_id = $2, sira = 9 WHERE surum_id = $1', [taslakId, surumId]), { code: '23514' });
  });

  test('kısaltılan taslakta çıkarılan soru kalmaz; yayımlayan kişi kayda geçer', async () => {
    const uc = liste(await taslak(await ac('Kısalan liste'), [soru('A'), soru('B'), soru('C')]));
    const kisa = liste(await taslak(uc, [soru('C')]));
    assert.deepEqual([kisa.taslakSorular, kisa.taslak?.soruSayisi], [[soru('C')], 1]);
    liste(await yayimla(kisa));
    const y = await vt().tek<{ ad: string }>('SELECT k.ad FROM denetim_hazirlik_soru_surumu v JOIN kisi k ON k.id = v.yayimlayan_id WHERE v.liste_id = $1', [kisa.id]);
    assert.equal(y?.ad, 'Deneme yazar');
  });

  test('iki kişi aynı taslağı aynı anda kaydederse biri yazar, öteki "eski sürüm" alır', async () => {
    const l = await ac('Yarış listesi');
    const [a, b] = await Promise.all([taslak(l, [soru('A')]), taslak(l, [soru('B')])]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 409]);
    assert.equal((a.statusCode === 409 ? a : b).json<{ ayrinti: { neden: string } }>().ayrinti.neden, 'eski-surum');
    const son = liste(await oku(`/${String(l.id)}`));
    assert.deepEqual(son.taslakSorular, [soru(a.statusCode === 200 ? 'A' : 'B')]);
    const [c, d] = await Promise.all([yayimla(son), yayimla(son)]);
    assert.deepEqual([c.statusCode, d.statusCode].sort(), [200, 409]);
  });

  test('yayımlama sürerken doğrudan eklenen, silinen ya da taşınan soru yayındaki sürümü değiştiremez', async () => {
    const l = liste(await taslak(await ac('Sızma listesi'), [soru('Birinci soru'), soru('İkinci soru')]));
    const baska = liste(await taslak(await ac('Taşınacak liste'), [soru('Başka soru')]));
    const surumu = async (id: number) => (await vt().tek<{ id: number }>('SELECT id FROM denetim_hazirlik_soru_surumu WHERE liste_id = $1', [id]))!.id;
    const surumId = await surumu(l.id);
    const baskaId = await surumu(baska.id);
    let yazmalar: Promise<unknown>[] = [];
    await vt().tx(async (db) => {
      await db.sorgu("UPDATE denetim_hazirlik_soru_surumu SET durum = 'yayinda', yayim = now(), yayimlayan_id = $2 WHERE id = $1", [surumId, yoneticiId]);
      yazmalar = [
        vt().sorgu("INSERT INTO denetim_hazirlik_soru (surum_id, sira, metin) VALUES ($1, 3, 'Geç')", [surumId]),
        vt().sorgu('DELETE FROM denetim_hazirlik_soru WHERE surum_id = $1 AND sira = 1', [surumId]),
        vt().sorgu('UPDATE denetim_hazirlik_soru SET surum_id = $2, sira = 9 WHERE surum_id = $1 AND sira = 2', [surumId, baskaId]),
      ].map((y) => assert.rejects(y, { code: '23514' }));
      // Üçü de sürüm satırının kilidini beklesin. İşlemin dışından bakılır: açık işlem içinde pg_stat_activity ilk okunduğu hâliyle kalır.
      for (let i = 0; i < 250; i++) {
        if ((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ~ '(INTO|FROM|UPDATE) denetim_hazirlik_soru '"))?.n === 3) return;
        await vt().sorgu('SELECT pg_sleep(0.02)');
      }
      assert.fail('yazmalar kilitte beklemedi');
    });
    await Promise.all(yazmalar);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM denetim_hazirlik_soru WHERE surum_id = $1', [surumId]))!.n, 2);
  });

  test('boş taslak yayımlanmaz; reddedilen yayım sürümü ilerletmez', async () => {
    const l = await ac('Boş liste');
    const c = await yayimla(l);
    assert.equal(c.statusCode, 422);
    assert.match(c.body, /Yayımlanacak soru yok/);
    assert.equal(liste(await oku(`/${String(l.id)}`)).surum, l.surum);
  });

  test('ad tekildir (büyük küçük harf, Türkçe i ve boşluk fark etmez); düzenleme ad, departman ve kullanımı değiştirir', async () => {
    const l = await ac('Tekil liste');
    for (const ad of ['  TEKIL LISTE ', 'TEKİL LİSTE']) {
      const ayni = await yaz('', { ad, departmanNo: null });
      assert.deepEqual([ayni.statusCode, /Bu adda bir soru listesi var/.test(ayni.body)], [409, true], ad);
    }
    const d = liste(await yaz(`/${String(l.id)}/duzenle`, { ad: 'Yeni ad', departmanNo: null, aktif: false, surum: l.surum }));
    assert.deepEqual([d.ad, d.departman, d.aktif], ['Yeni ad', null, false]);
    assert.equal((await yaz(`/${String(l.id)}/duzenle`, { ad: 'Eski sürümle', departmanNo: null, aktif: true, surum: l.surum })).statusCode, 409);
    assert.equal((await yaz('', { ad: 'Yanlış departman', departmanNo: 999_999 })).statusCode, 400);
    assert.equal((await yaz('/999999/taslak', { sorular: [], surum: 1 })).statusCode, 404);
  });

  test('kapanan departmana bağlı liste okunur ve düzenlenir; yeni liste ona bağlanamaz', async () => {
    const no = (await vt().tek<{ no: number }>("INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('orn-2', 'Örnek Kapanan', $1, $1) RETURNING no", [yoneticiId]))!.no;
    const l = liste(await yaz('', { ad: 'Kapanan liste', departmanNo: no }));
    await vt().sorgu('UPDATE ik_departman SET iptal = true, surum = surum + 1 WHERE no = $1', [no]);
    assert.deepEqual(liste(await oku(`/${String(l.id)}`)).departman, { no, ad: 'Kapanmış departman' });
    assert.equal(liste(await yaz(`/${String(l.id)}/duzenle`, { ad: 'Kapanan liste 2', departmanNo: no, aktif: true, surum: l.surum })).ad, 'Kapanan liste 2');
    assert.equal((await yaz('', { ad: 'Kapanana yeni', departmanNo: no })).statusCode, 400);
  });

  test('aynı istek kimliğiyle yinelenen açma ikinci liste açmaz', async () => {
    const kimlik = crypto.randomUUID();
    const [a, b] = [await yaz('', { ad: 'Yinelenen', departmanNo: null }, yazar, kimlik), await yaz('', { ad: 'Yinelenen', departmanNo: null }, yazar, kimlik)];
    assert.equal(liste(a).id, liste(b).id);
  });

  test('şema: boş soru, aynı belge iki kez ve 200 üstü soru reddedilir', async () => {
    const l = await ac('Şema listesi');
    const iki = [{ belge: 'iso9001' as const, madde: '8.4' }, { belge: 'iso9001' as const, madde: '8.5' }];
    for (const s of [[soru('  ')], [soru('Soru', iki)], Array.from({ length: 201 }, (_, i) => soru(`S${String(i)}`))]) assert.equal((await taslak(l, s)).statusCode, 400);
    assert.equal(liste(await taslak(l, Array.from({ length: 200 }, (_, i) => soru(`S${String(i)}`)))).taslakSorular[199]?.metin, 'S199');
  });

  test('A11: okuyan kişi listeleri görür, hiçbir yazma ucu açık değildir', async () => {
    const l = await ac('Yetki listesi');
    const c = await oku('', okur);
    assert.equal(c.statusCode, 200);
    assert.ok(c.json<SoruListeleriCevabi>().listeler.some((x) => x.id === l.id && x.taslak?.no === 1));
    const id = `/${String(l.id)}`;
    for (const [yol, govde] of [
      ['', { ad: 'Okur listesi', departmanNo: null }], [`${id}/duzenle`, { ad: 'x', departmanNo: null, aktif: true, surum: 1 }],
      [`${id}/taslak`, { sorular: [], surum: 1 }], [`${id}/yayimla`, { surum: 1 }],
    ] as const) assert.equal((await yaz(yol, govde, okur)).statusCode, 403, yol);
  });
});
