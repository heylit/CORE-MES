import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { ApqpCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

describe('APQP kaydı ve faz kapısı (3845 dilim 3; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let planlama = '';
  let proses = '';
  let kalite = '';
  let mudur = '';
  let satinAlma = '';
  let operator = '';
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisYap(rolKodu: string | null, yonetenId: number | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `apqp-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null && yonetenId !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yonetenId, yeni, rol?.id ?? 0);
        await rolAl(db, yonetenId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  const apqp = async (p: number): Promise<ApqpCevabi> => {
    const c = await oku(yonetici, `/projeler/${p}/apqp`);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<ApqpCevabi>();
  };
  const surum = async (p: number): Promise<number> => (await apqp(p)).apqp?.surum ?? 0;
  const say = async (tablo: string): Promise<number> => (await vt().tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${tablo}`))?.n ?? -1;

  async function projeAc(durum = 'aktif'): Promise<number> {
    const satir = await vt().tek<{ id: number }>(
      'INSERT INTO projeler_proje (kod, ad, durum, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [`APQP.${(sayac += 1)}`, 'ORN- APQP projesi', durum, yoneticiId],
    );
    return satir?.id ?? 0;
  }
  async function apqpliProje(seviye = 3): Promise<number> {
    const p = await projeAc();
    const c = await gonder(yonetici, `/projeler/${p}/apqp/ac`, { seviye });
    assert.equal(c.statusCode, 200, c.body);
    return p;
  }
  const karar = async (cerez: string, p: number, faz: number, govde: Record<string, unknown>): Promise<LightMyRequestResponse> =>
    gonder(cerez, `/projeler/${p}/apqp/kapilar/${faz}/karar`, { surum: await surum(p), ...govde });

  before(async () => {
    ortam = await testVeritabaniKur('projeler_apqp');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null, null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    planlama = (await girisYap('planlama_proje', y.id)).cerez;
    proses = (await girisYap('proses_muhendisi', y.id)).cerez;
    kalite = (await girisYap('kalite', y.id)).cerez;
    mudur = (await girisYap('mudur', y.id)).cerez;
    satinAlma = (await girisYap('satin_alma', y.id)).cerez;
    operator = (await girisYap('operator', y.id)).cerez;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('PRJ-30 APQP açma: aktif projede bir kez, seviye 1-5; açılmamış projede kayıt null; kapanmış projede açılmaz; olmayan proje 404', async () => {
    const p = await projeAc();
    assert.deepEqual(await apqp(p), { apqp: null, kapilar: [], ogeler: [] });
    assert.equal((await gonder(yonetici, `/projeler/${p}/apqp/ac`, { seviye: 0 })).statusCode, 400);
    assert.equal((await gonder(yonetici, `/projeler/${p}/apqp/ac`, { seviye: 6 })).statusCode, 400);
    assert.equal((await gonder(yonetici, `/projeler/${p}/apqp/ac`, {})).statusCode, 400);
    const c = await gonder(planlama, `/projeler/${p}/apqp/ac`, { seviye: 3 });
    assert.equal(c.statusCode, 200, c.body);
    const a = c.json<ApqpCevabi>();
    assert.equal(a.apqp?.seviye, 3);
    assert.equal(a.apqp?.durdu, false);
    assert.equal(a.apqp?.pswDurumu, null);
    assert.equal(a.apqp?.gecilenFaz, 0);
    assert.equal(a.ogeler.length, 18);
    assert.ok(a.ogeler.every((o) => o.durum === null), 'elle işaretlenmemiş öğe null (sıfır uydurulmaz)');
    assert.equal((await gonder(planlama, `/projeler/${p}/apqp/ac`, { seviye: 2 })).statusCode, 409);

    const kapali = await projeAc('tamamlandi');
    assert.equal((await gonder(yonetici, `/projeler/${kapali}/apqp/ac`, { seviye: 3 })).statusCode, 400);
    assert.equal((await oku(yonetici, '/projeler/999999/apqp')).statusCode, 404);
    assert.equal((await gonder(yonetici, '/projeler/999999/apqp/ac', { seviye: 3 })).statusCode, 404);
  });

  test('yetki (3845 dilim 3 a): apqp-yaz planlama, proses, kalite, müdür; apqp-kapi yalnız müdür ve kalite; okuyan yazamaz; operatör okuyamaz; girişsiz 401', async () => {
    const p = await projeAc();
    // Okuyan (satın alma) APQP açamaz, öğe yazamaz, kapı kararı veremez; kayıt değişmez.
    assert.equal((await gonder(satinAlma, `/projeler/${p}/apqp/ac`, { seviye: 3 })).statusCode, 403);
    assert.equal((await apqp(p)).apqp, null);
    assert.equal((await gonder(proses, `/projeler/${p}/apqp/ac`, { seviye: 3 })).statusCode, 200);
    assert.equal((await oku(satinAlma, `/projeler/${p}/apqp`)).statusCode, 200);
    assert.equal((await gonder(satinAlma, `/projeler/${p}/apqp/ogeler/1`, { durum: 'tamam', surum: await surum(p) })).statusCode, 403);

    for (const yazan of [planlama, proses, kalite, mudur]) {
      assert.equal((await gonder(yazan, `/projeler/${p}/apqp/ogeler/5`, { durum: 'bekliyor', surum: await surum(p) })).statusCode, 200);
    }
    const onceKapi = await say('projeler_apqp_kapi');
    for (const kapisiz of [planlama, proses, satinAlma]) {
      assert.equal((await karar(kapisiz, p, 1, { karar: 'gec' })).statusCode, 403);
      assert.equal((await gonder(kapisiz, `/projeler/${p}/apqp/psw`, { durum: 'gonderildi', surum: await surum(p) })).statusCode, 403);
    }
    assert.equal(await say('projeler_apqp_kapi'), onceKapi);
    assert.equal((await apqp(p)).apqp?.pswDurumu, null);
    assert.equal((await karar(kalite, p, 1, { karar: 'gec' })).statusCode, 200);
    assert.equal((await karar(mudur, p, 2, { karar: 'gec' })).statusCode, 200);
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/psw`, { durum: 'hazirlaniyor', surum: await surum(p) })).statusCode, 200);

    assert.equal((await oku(operator, `/projeler/${p}/apqp`)).statusCode, 403);
    assert.equal((await gonder(operator, `/projeler/${p}/apqp/ogeler/1`, { durum: 'tamam', surum: await surum(p) })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/api/projeler/${p}/apqp` })).statusCode, 401);
  });

  test('PRJ-31 kapılar sırayla geçilir; fazda tek geçerli karar; şartlı geçiş açıklama ve şart maddesi ister; geçişte şart olmaz', async () => {
    const p = await apqpliProje();
    assert.equal((await karar(mudur, p, 2, { karar: 'gec' })).statusCode, 400, 'faz 1 geçilmeden faz 2');
    assert.equal((await karar(mudur, p, 6, { karar: 'gec' })).statusCode, 400, 'faz 1-5');
    assert.equal((await karar(mudur, p, 1, { karar: 'sartli', aciklama: 'ORN- açık madde var' })).statusCode, 400, 'şartsız şartlı');
    const sart = { metin: 'ORN- ölçü raporu eksik', sorumluKisiId: yoneticiId, sonGun: '2026-12-15' };
    assert.equal((await karar(mudur, p, 1, { karar: 'sartli', sartlar: [sart] })).statusCode, 400, 'açıklamasız şartlı');
    assert.equal((await karar(mudur, p, 1, { karar: 'gec', sartlar: [sart] })).statusCode, 400, 'şartlı geç');
    assert.equal(await say('projeler_apqp_kapi_sarti'), 0);

    const c = await karar(mudur, p, 1, { karar: 'sartli', aciklama: 'ORN- açık madde var', sartlar: [sart] });
    assert.equal(c.statusCode, 200, c.body);
    const a = c.json<ApqpCevabi>();
    assert.equal(a.apqp?.gecilenFaz, 1);
    const k = a.kapilar[0];
    assert.equal(k?.karar, 'sartli');
    assert.deepEqual(k?.sartlar.map((s) => [s.sira, s.metin, s.sorumluKisiId, s.sonGun]), [[1, sart.metin, yoneticiId, sart.sonGun]]);
    assert.ok(k?.kararVerenAd);
    assert.equal((await karar(kalite, p, 1, { karar: 'gec' })).statusCode, 400, 'fazda tek geçerli karar');
    assert.equal((await karar(kalite, p, 2, { karar: 'gec' })).statusCode, 200);
    assert.equal((await apqp(p)).apqp?.gecilenFaz, 2);
  });

  test('PRJ-32 dur kararı açıklama ister, APQP\'yi durdurur; durmuş APQP\'de sonraki kapıya karar verilmez', async () => {
    const p = await apqpliProje();
    assert.equal((await karar(mudur, p, 1, { karar: 'gec' })).statusCode, 200);
    assert.equal((await karar(mudur, p, 2, { karar: 'dur' })).statusCode, 400);
    const c = await karar(mudur, p, 2, { karar: 'dur', aciklama: 'ORN- müşteri resmi değişti' });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<ApqpCevabi>().apqp?.durdu, true);
    assert.equal(c.json<ApqpCevabi>().apqp?.gecilenFaz, 1);
    assert.equal((await karar(mudur, p, 3, { karar: 'gec' })).statusCode, 400);
  });

  test('PRJ-33 kapı yeniden açılır: gerekçe zorunlu, karar silinmez iz kalır; sonraki faz kararı varken önceki açılmaz; dur açılınca APQP sürer', async () => {
    const p = await apqpliProje();
    assert.equal((await karar(mudur, p, 1, { karar: 'gec' })).statusCode, 200);
    assert.equal((await karar(mudur, p, 2, { karar: 'dur', aciklama: 'ORN- bekleme' })).statusCode, 200);
    const ac = async (cerez: string, faz: number, govde: Record<string, unknown>) =>
      gonder(cerez, `/projeler/${p}/apqp/kapilar/${faz}/yeniden-ac`, { surum: await surum(p), ...govde });
    assert.equal((await ac(mudur, 2, {})).statusCode, 400);
    assert.equal((await ac(mudur, 1, { gerekce: 'ORN- yanlış karar' })).statusCode, 400, 'faz 2 kararı geçerli');
    assert.equal((await ac(mudur, 3, { gerekce: 'ORN- yanlış karar' })).statusCode, 400, 'kararı olmayan faz');
    assert.equal((await ac(planlama, 2, { gerekce: 'ORN- yanlış karar' })).statusCode, 403);
    const c = await ac(kalite, 2, { gerekce: 'ORN- müşteri onayladı' });
    assert.equal(c.statusCode, 200, c.body);
    const a = c.json<ApqpCevabi>();
    assert.equal(a.apqp?.durdu, false);
    const eski = a.kapilar.find((k) => k.faz === 2);
    assert.equal(eski?.karar, 'dur');
    assert.equal(eski?.yenidenAcmaGerekcesi, 'ORN- müşteri onayladı');
    assert.ok(eski?.yenidenAcanAd);
    assert.ok(eski?.yenidenAcmaAn);
    assert.equal((await karar(mudur, p, 2, { karar: 'gec' })).statusCode, 200);
    assert.equal((await apqp(p)).kapilar.filter((k) => k.faz === 2).length, 2, 'eski karar silinmez');
    // Veritabanı da korur: fazda ikinci geçerli karar ve şart satırı değişikliği reddedilir.
    await assert.rejects(vt().tek(
      "INSERT INTO projeler_apqp_kapi (proje_id, faz, karar, karar_veren_id) VALUES ($1, 2, 'gec', $2)", [p, yoneticiId],
    ), /projeler_apqp_kapi_gecerli_tek/);
  });

  test('PRJ-34 PPAP öğesi ve PSW: durum yazılır ve üstüne yazılır; seviye değişir öğe kalır; eski sürüm 409; geçersiz değer 400', async () => {
    const p = await apqpliProje(3);
    const s1 = await surum(p);
    const c = await gonder(kalite, `/projeler/${p}/apqp/ogeler/9`, { durum: 'tamam', aciklama: 'ORN- ölçü raporu Ortak Dosyalar > PPAP', surum: s1 });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<ApqpCevabi>().ogeler[8]?.durum, 'tamam');
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/9`, { durum: 'gerekmez', surum: s1 })).statusCode, 409);
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/19`, { durum: 'tamam', surum: await surum(p) })).statusCode, 400);
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/1`, { durum: 'bitti', surum: await surum(p) })).statusCode, 400);
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/9`, { durum: 'gerekmez', surum: await surum(p) })).statusCode, 200);

    const sv = await gonder(planlama, `/projeler/${p}/apqp/seviye`, { seviye: 2, surum: await surum(p) });
    assert.equal(sv.statusCode, 200, sv.body);
    assert.equal(sv.json<ApqpCevabi>().apqp?.seviye, 2);
    assert.equal(sv.json<ApqpCevabi>().ogeler[8]?.durum, 'gerekmez', 'seviye değişince öğe silinmez');

    assert.equal((await gonder(mudur, `/projeler/${p}/apqp/psw`, { durum: 'kabul', surum: await surum(p) })).statusCode, 400);
    const psw = await gonder(mudur, `/projeler/${p}/apqp/psw`, { durum: 'onaylandi', surum: await surum(p) });
    assert.equal(psw.statusCode, 200, psw.body);
    assert.equal(psw.json<ApqpCevabi>().apqp?.pswDurumu, 'onaylandi');

    const acilmamis = await projeAc();
    assert.equal((await gonder(kalite, `/projeler/${acilmamis}/apqp/ogeler/1`, { durum: 'tamam', surum: 1 })).statusCode, 404);
  });
});
