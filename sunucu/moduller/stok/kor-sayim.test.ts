import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { sayimCevabi, sayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { SayimCevabi, SayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { sayimYap } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// Kör sayım ve sayım farkı onayı (1279 a, 1691 teyit). Roller göçlerden gelir: depo sayar, müdür sayım farkını onaylar.
describe('stok kör sayım ve sayım farkı onayı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      const yonetici = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    await girisYap(ad);
  }
  async function girisYap(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  let kartSira = 0;
  async function kart(): Promise<number> {
    kartSira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['KS-DNM-']);
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'KS-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ks-dnm-${kartSira}`, kartSira, JSON.stringify({ id: `ks-dnm-${kartSira}`, com: { ad: `Deneme sarf ${kartSira}` } }), kisiler.get('yonetici')],
    );
    return r!.no;
  }
  const kabul = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  async function malKabul(malzemeId: number, miktar: string): Promise<number> {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
  }
  const bakiye = async (malzemeId: number): Promise<string | null> =>
    (await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [malzemeId]))?.m ?? null;
  const hareketSayisi = async (malzemeId: number): Promise<number> =>
    Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1', [malzemeId]))!.n);
  const esikYaz = async (yuzde: string): Promise<void> => { await o().sahip.sorgu("UPDATE stok_depo SET sayim_esik_yuzde = $1 WHERE kod = 'ANA'", [yuzde]); };
  const sayim = (kim: string, konumId: number, malzemeId: number, partiId: number, sayilan: string) =>
    istek<SayimCevabi & { mesaj?: string }>(kim, 'POST', '/stok/sayim', { konumId, satirlar: [{ malzemeId, partiId, sayilanMiktar: sayilan }] });
  const farklar = async (kim = 'mudur'): Promise<SayimFarklariCevabi> => {
    const c = await istek<SayimFarklariCevabi>(kim, 'GET', '/stok/sayim-farklari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return sayimFarklariCevabi.parse(c.govde);
  };
  const dortGoz = async (acik: boolean): Promise<void> => {
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.sayim-dort-goz', $1::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
      [JSON.stringify(acik), kisiler.get('yonetici')]);
  };
  const bekleyen = async (malzemeId: number) => (await farklar()).farklar.find((f) => f.malzemeId === malzemeId && f.durum === 'bekliyor');

  before(async () => {
    ortam = await testVeritabaniKur('stok_kor_sayim');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await girisYap('yonetici');
    for (const [ad, rol] of [['depo', 'depo'], ['mudur', 'mudur'], ['mudur2', 'mudur'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('1279 a kör sayım: beklenen verilmez; eşik 0 iken fark stoğa yazılmaz, onaya gider; aynı gözde ikinci sayım 409; depo onaylayamaz, müdür onaylar', async () => {
    await esikYaz('0');
    const k = await kart();
    const p = await malKabul(k, '10');
    const z = await kabul();
    const once = await hareketSayisi(k);
    const c = await sayim('depo', z, k, p, '7');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(sayimCevabi.parse(c.govde), { hareketIdler: [], farkSayisi: 0, onayaGiden: 1 });
    assert.equal(await bakiye(k), '10.000', 'onaydan önce stok değişmez');
    assert.equal(await hareketSayisi(k), once);
    assert.equal((await sayim('depo', z, k, p, '8')).durum, 409, 'bekleyen fark varken ikinci sayım');
    const f = (await bekleyen(k))!;
    assert.equal(f.sistemMiktar, '10.000');
    assert.equal(f.sayilanMiktar, '7.000');
    assert.equal(f.fark, '-3');
    assert.equal(f.sayanAd, 'Deneme depo');
    // Sayan listeyi görür; onaylayamaz (işlem yok), işlemsiz rol listeyi de göremez.
    assert.equal((await istek('depo', 'GET', '/stok/sayim-farklari')).durum, 200);
    assert.equal((await istek('depo', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum })).durum, 403);
    assert.equal((await istek('operator', 'GET', '/stok/sayim-farklari')).durum, 403);
    const onay = await istek<SayimFarklariCevabi>('mudur', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum });
    assert.equal(onay.durum, 200, JSON.stringify(onay.govde));
    assert.equal(await bakiye(k), '7.000');
    const kayit = (await farklar()).farklar.find((x) => x.id === f.id)!;
    assert.equal(kayit.durum, 'onaylandi');
    assert.equal(kayit.kararAd, 'Deneme mudur');
    const h = await o().vt.tek<{ tur: string; kisi: number }>('SELECT tur, kisi_id AS kisi FROM stok_hareketi WHERE id = $1', [kayit.hareketId]);
    assert.deepEqual(h, { tur: 'sayim_eksik', kisi: kisiler.get('mudur') });
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: kayit.surum })).durum, 409, 'karara bağlanan fark yeniden onaylanmaz');
    assert.deepEqual((await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db))).filter((x) => x.malzemeId === k), [], 'DEP-11');
  });

  // Dört göz ayarına dokunmayan ilk denemedir: yeni kurulumun varsayılanını sınar.
  test('4745 varsayılan (dört göz kapalı): sayım onay yetkisi olan kendi farkını onaylar ve nedenle reddeder; kayıt dört gözsüz işaretlenir; yetkisiz sayan 403', async () => {
    await esikYaz('0');
    const z = await kabul();
    assert.equal((await o().vt.tek<{ n: string }>("SELECT count(*)::text AS n FROM ayar WHERE anahtar = 'stok.sayim-dort-goz'"))!.n, '0');
    assert.equal((await farklar()).dortGoz, false);
    const k = await kart();
    const p = await malKabul(k, '10');
    assert.equal((await sayim('mudur', z, k, p, '12')).durum, 200);
    const f = (await bekleyen(k))!;
    assert.equal(f.dortGozsuz, false, 'bekleyen fark işaretsizdir; onay kendiliğinden verilmez');
    assert.equal(await bakiye(k), '10.000');
    assert.equal((await istek('depo', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum })).durum, 403);
    const onay = await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum });
    assert.equal(onay.durum, 200, JSON.stringify(onay.govde));
    assert.equal(await bakiye(k), '12.000');
    const kayit = (await farklar()).farklar.find((x) => x.id === f.id)!;
    assert.deepEqual({ durum: kayit.durum, tek: kayit.dortGozsuz, karar: kayit.kararAd }, { durum: 'onaylandi', tek: true, karar: 'Deneme mudur' });
    assert.equal((await o().vt.tek<{ a: string }>('SELECT aciklama AS a FROM stok_hareketi WHERE id = $1', [kayit.hareketId]))!.a, `Sayım farkı #${f.id} onayı (dört gözsüz)`);

    const k2 = await kart();
    const p2 = await malKabul(k2, '10');
    assert.equal((await sayim('mudur', z, k2, p2, '4')).durum, 200);
    const f2 = (await bekleyen(k2))!;
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f2.id}/reddet`, { surum: f2.surum, neden: '' })).durum, 400);
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f2.id}/reddet`, { surum: f2.surum, neden: 'Yeniden say' })).durum, 200);
    const red = (await farklar()).farklar.find((x) => x.id === f2.id)!;
    assert.deepEqual({ durum: red.durum, tek: red.dortGozsuz, not: red.kararNotu }, { durum: 'reddedildi', tek: true, not: 'Yeniden say' });
    assert.equal(await bakiye(k2), '10.000');

    // Yetkisi olmayan sayanın kendi farkı ayar kapalıyken de 403'tür; başkasının kararı işaretsiz yazılır.
    const k3 = await kart();
    const p3 = await malKabul(k3, '10');
    assert.equal((await sayim('depo', z, k3, p3, '9')).durum, 200);
    const f3 = (await bekleyen(k3))!;
    assert.equal((await istek('depo', 'POST', `/stok/sayim-farklari/${f3.id}/onayla`, { surum: f3.surum })).durum, 403);
    assert.equal((await istek('depo', 'POST', `/stok/sayim-farklari/${f3.id}/reddet`, { surum: f3.surum, neden: 'Yeniden say' })).durum, 403);
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f3.id}/onayla`, { surum: f3.surum })).durum, 200);
    const baskasi = (await farklar()).farklar.find((x) => x.id === f3.id)!;
    assert.equal(baskasi.dortGozsuz, false);
    assert.equal((await o().vt.tek<{ a: string }>('SELECT aciklama AS a FROM stok_hareketi WHERE id = $1', [baskasi.hareketId]))!.a, `Sayım farkı #${f3.id} onayı`);
  });

  test('4745 karar anındaki ayar geçerlidir: açıkken gönderilen fark ayar kapanınca sayana açılır, kapalıyken gönderilen ayar açılınca kapanır', async () => {
    await esikYaz('0');
    const z = await kabul();
    const gonder = async (acik: boolean) => {
      await dortGoz(acik);
      const k = await kart();
      const p = await malKabul(k, '10');
      assert.equal((await sayim('mudur', z, k, p, '8')).durum, 200);
      return (await bekleyen(k))!;
    };
    const f1 = await gonder(true);
    assert.equal((await farklar()).dortGoz, true);
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f1.id}/onayla`, { surum: f1.surum })).durum, 403);
    await dortGoz(false);
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f1.id}/onayla`, { surum: f1.surum })).durum, 200);
    const f2 = await gonder(false);
    await dortGoz(true);
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f2.id}/onayla`, { surum: f2.surum })).durum, 403);
    assert.equal(await bakiye(f2.malzemeId), '10.000');
    assert.equal((await istek('mudur2', 'POST', `/stok/sayim-farklari/${f2.id}/onayla`, { surum: f2.surum })).durum, 200);
    await dortGoz(false);
  });

  test('4745 göç kısıtı: sayanın kendi kararı işaretsiz, başkasının kararı işaretli yazılamaz', async () => {
    await esikYaz('0');
    const z = await kabul();
    const k = await kart();
    const p = await malKabul(k, '10');
    assert.equal((await sayim('mudur', z, k, p, '8')).durum, 200);
    const f = (await bekleyen(k))!;
    const yaz = (kisi: string, isaret: boolean) => o().sahip.sorgu(
      "UPDATE stok_sayim_farki SET durum = 'reddedildi', karar_kisi_id = $2, karar_zamani = now(), karar_notu = 'Deneme', dort_gozsuz = $3 WHERE id = $1", [f.id, kisiler.get(kisi), isaret]);
    await assert.rejects(yaz('mudur', false), /stok_sayim_farki_ikinci_kisi/);
    await assert.rejects(yaz('mudur2', true), /stok_sayim_farki_ikinci_kisi/);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_sayim_farki SET dort_gozsuz = true WHERE id = $1', [f.id]), /stok_sayim_farki_ikinci_kisi/);
    await yaz('mudur', true);
  });

  test('1279 a ikinci yetkili (dört göz açık): sayan kendi farkını onaylayamaz ve reddedemez; red nedensiz olmaz, stok değişmez', async () => {
    await dortGoz(true);
    await esikYaz('0');
    const k = await kart();
    const p = await malKabul(k, '10');
    const z = await kabul();
    assert.equal((await sayim('mudur', z, k, p, '12')).durum, 200);
    const f = (await bekleyen(k))!;
    const kendi = await istek<{ mesaj?: string }>('mudur', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum });
    assert.equal(kendi.durum, 403);
    assert.match(kendi.govde.mesaj ?? '', /kendi farkını onaylayamaz; ikinci yetkili onaylar/);
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: f.surum, neden: 'Yeniden say' })).durum, 403);
    assert.equal((await istek('mudur2', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: f.surum, neden: '' })).durum, 400);
    assert.equal((await istek('mudur2', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: f.surum + 5, neden: 'Yeniden say' })).durum, 409, 'eski sürüm');
    const red = await istek('mudur2', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: f.surum, neden: 'Yeniden say' });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    assert.equal(await bakiye(k), '10.000');
    const kayit = (await farklar()).farklar.find((x) => x.id === f.id)!;
    assert.equal(kayit.durum, 'reddedildi');
    assert.equal(kayit.kararNotu, 'Yeniden say');
    assert.equal(kayit.dortGozsuz, false);
    assert.equal(kayit.hareketId, null);
    // Red bekleyeni kapatır: göz yeniden sayılabilir.
    assert.equal((await sayim('depo', z, k, p, '11')).durum, 200);
    await dortGoz(false);
  });

  test('1279 a eşik: eşik içi fark hemen yazılır, aşan onaya gider; sistemde stok yoksa her fark onaya gider; eşiği yalnız onaylayan değiştirir', async () => {
    const z = await kabul();
    const esikler = (await farklar()).esikler;
    const ana = esikler.find((e) => e.depoKod === 'ANA')!;
    assert.equal((await istek('depo', 'POST', `/stok/depolar/${ana.depoId}/sayim-esigi`, { surum: ana.surum, esikYuzde: '10' })).durum, 403);
    assert.equal((await istek('mudur', 'POST', `/stok/depolar/${ana.depoId}/sayim-esigi`, { surum: ana.surum, esikYuzde: '101' })).durum, 400);
    const c = await istek<SayimFarklariCevabi>('mudur', 'POST', `/stok/depolar/${ana.depoId}/sayim-esigi`, { surum: ana.surum, esikYuzde: '10' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.esikler.find((e) => e.depoId === ana.depoId)?.esikYuzde, '10.00');
    assert.equal((await istek('mudur', 'POST', `/stok/depolar/${ana.depoId}/sayim-esigi`, { surum: ana.surum, esikYuzde: '5' })).durum, 409, 'eski sürüm');

    const k1 = await kart();
    const p1 = await malKabul(k1, '10');
    const ic = await sayim('depo', z, k1, p1, '9');
    assert.deepEqual({ yazilan: ic.govde.farkSayisi, onay: ic.govde.onayaGiden }, { yazilan: 1, onay: 0 }, 'yüzde 10 eşiğe eşit fark yazılır');
    assert.equal(await bakiye(k1), '9.000');
    const k2 = await kart();
    const p2 = await malKabul(k2, '10');
    const asan = await sayim('depo', z, k2, p2, '8.5');
    assert.deepEqual({ yazilan: asan.govde.farkSayisi, onay: asan.govde.onayaGiden }, { yazilan: 0, onay: 1 });
    assert.equal(await bakiye(k2), '10.000');
    // Sistemde stoğu olmayan partide oran tanımsızdır: fark onaya gider.
    const k3 = await kart();
    const p3 = await malKabul(k3, '4');
    assert.equal((await istek('depo', 'POST', '/stok/cikis', { malzemeId: k3, konumId: z, miktar: '4', cikisNedeni: 'numune' })).durum, 200);
    const sifir = await sayim('depo', z, k3, p3, '1');
    assert.equal(sifir.govde.onayaGiden, 1, JSON.stringify(sifir.govde));
    await esikYaz('0');
  });

  test('1279 a onay sayımdaki farkı yazar: sayım ile onay arasındaki çıkış korunur; beklenen verilen eski sayım 409 kuralını sürdürür', async () => {
    await esikYaz('0');
    const k = await kart();
    const p = await malKabul(k, '10');
    const z = await kabul();
    assert.equal((await istek('depo', 'POST', '/stok/sayim', { konumId: z, satirlar: [{ malzemeId: k, partiId: p, beklenenMiktar: '9', sayilanMiktar: '7' }] })).durum, 409);
    assert.equal((await sayim('depo', z, k, p, '7')).durum, 200);
    // 4470: Sayım ve düzeltme menü maddesi kalktı; onay bekleyen fark İşler tablosunun satırı olur (D2), menü sayacı taşımaz.
    assert.equal((await istek<Record<string, number | null>>('mudur', 'GET', '/stok/menu-sayaclari')).govde['sayim-duzeltme'], undefined);
    // Sayımdan sonra aynı partiden çıkış: onay yalnız sayım farkını (-3) yazar, çıkışı ezmez (10 - 2 - 3).
    assert.equal((await istek('depo', 'POST', '/stok/cikis', { malzemeId: k, konumId: z, miktar: '2', cikisNedeni: 'numune' })).durum, 200);
    const f = (await bekleyen(k))!;
    assert.equal(f.guncelMiktar, '8.000');
    const onay = await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum, not: 'Kontrol edildi' });
    assert.equal(onay.durum, 200, JSON.stringify(onay.govde));
    assert.equal(await bakiye(k), '5.000');
    assert.deepEqual((await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db))).filter((x) => x.malzemeId === k), [], 'DEP-11');
  });

  // ---- 4815 (karar a): eşiği değiştirebilen kişi kendi sayımını eşikten geçiremez ----
  const ozet = (c: Cevap<SayimCevabi>) => ({ durum: c.durum, yazilan: c.govde.farkSayisi, onay: c.govde.onayaGiden });
  const YAZILIR = { durum: 200, yazilan: 1, onay: 0 };
  const ONAYA = { durum: 200, yazilan: 0, onay: 1 };
  const stoklu = async (miktar: string) => { const k = await kart(); return { k, p: await malKabul(k, miktar), z: await kabul() }; };

  test('4815 açığın kendisi (dört göz açık): müdür eşiği 100 yapıp kendi sayımını yazamaz; fark ikinci yetkiliyi bekler (yasak)', async () => {
    await dortGoz(true);
    try {
      const ana = (await farklar()).esikler.find((e) => e.depoKod === 'ANA')!;
      assert.equal((await istek('mudur', 'POST', `/stok/depolar/${ana.depoId}/sayim-esigi`, { surum: ana.surum, esikYuzde: '100' })).durum, 200);
      const { k, p, z } = await stoklu('10');
      const once = await hareketSayisi(k);
      assert.deepEqual(ozet(await sayim('mudur', z, k, p, '5')), ONAYA);
      assert.deepEqual([await bakiye(k), await hareketSayisi(k)], ['10.000', once]);
      const f = (await bekleyen(k))!;
      assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum })).durum, 403);
      assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: f.surum, neden: 'Yeniden say' })).durum, 403);
      assert.equal((await sayim('mudur', z, k, p, '6')).durum, 409, 'bekleyen fark varken göz yeniden sayılmaz');
      // Onaydan önce 2 çıkar: onay yalnız sayımdaki farkı (-5) yazar.
      assert.equal((await istek('depo', 'POST', '/stok/cikis', { malzemeId: k, konumId: z, miktar: '2', cikisNedeni: 'numune' })).durum, 200);
      assert.equal((await istek('mudur2', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum })).durum, 200);
      assert.equal(await bakiye(k), '3.000');
      assert.equal((await farklar()).farklar.find((x) => x.id === f.id)!.dortGozsuz, false);
      assert.deepEqual((await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db))).filter((x) => x.malzemeId === k), [], 'DEP-11');
    } finally { await dortGoz(false); await esikYaz('0'); }
  });

  test('4815 kime ve ne zaman: dört göz açıkken müdür ve yöneticinin eşik içi farkı onaya, depocununki stoğa; kapalıyken herkesinki eşiğe göre', async () => {
    await esikYaz('10');
    try {
      const say = async (kim: string, sayilan: string) => { const { k, p, z } = await stoklu('100'); return ozet(await sayim(kim, z, k, p, sayilan)); };
      await dortGoz(true);
      for (const kim of ['mudur', 'yonetici']) {
        assert.deepEqual(await say(kim, '95'), ONAYA, kim);
        assert.deepEqual(await say(kim, '100.001'), ONAYA, `${kim}: en küçük fazla`);
        assert.deepEqual(await say(kim, '100'), { durum: 200, yazilan: 0, onay: 0 }, `${kim}: fark yok`);
      }
      assert.deepEqual(await say('depo', '95'), YAZILIR);
      assert.deepEqual(await say('depo', '50'), ONAYA);
      await dortGoz(false);
      for (const kim of ['mudur', 'yonetici', 'depo']) {
        assert.deepEqual(await say(kim, '95'), YAZILIR, kim);
        assert.deepEqual(await say(kim, '50'), ONAYA, kim);
      }
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.sayim-dort-goz'");
      assert.deepEqual(await say('mudur', '95'), YAZILIR, 'ayar hiç kaydedilmemiş: kapalı');
    } finally { await dortGoz(false); await esikYaz('0'); }
  });

  test('4815 vekâletle onay yetkisi taşıyanın eşik içi farkı da onaya gider; vekâlet bitince hemen yazılır', async () => {
    await esikYaz('10');
    await dortGoz(true);
    try {
      const depocu = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('depo')!)))!;
      const vekil = { ...depocu, islemler: [...depocu.islemler, 'stok.sayim-onayla' as const], vekaletIslemleri: ['stok.sayim-onayla' as const] };
      const say = async (kim: typeof depocu) => {
        const { k, p, z } = await stoklu('100');
        const c = await o().vt.tx((db) => sayimYap(db, kim, { konumId: z, satirlar: [{ malzemeId: k, partiId: p, sayilanMiktar: '95' }] }));
        return [c.farkSayisi, c.onayaGiden];
      };
      assert.deepEqual(await say(vekil), [0, 1]);
      assert.deepEqual(await say(depocu), [1, 0]);
    } finally { await dortGoz(false); await esikYaz('0'); }
  });

  test('4815 çok satırlı sayım: farklı her satır onaya gider, farksız gitmez; satırlardan birinin bekleyeni varsa hiçbiri yazılmaz (409)', async () => {
    await esikYaz('100');
    await dortGoz(true);
    try {
      const [a, b, c] = [await stoklu('10'), await stoklu('10'), await stoklu('10')];
      const satir = (x: { k: number; p: number }, sayilanMiktar: string) => ({ malzemeId: x.k, partiId: x.p, sayilanMiktar });
      const gonder = (satirlar: ReturnType<typeof satir>[]) => istek<SayimCevabi>('mudur', 'POST', '/stok/sayim', { konumId: a.z, satirlar });
      assert.deepEqual(ozet(await gonder([satir(a, '9'), satir(b, '10'), satir(c, '11')])), { durum: 200, yazilan: 0, onay: 2 });
      assert.deepEqual([(await bekleyen(a.k))?.fark, await bekleyen(b.k), (await bekleyen(c.k))?.fark], ['-1', undefined, '1']);
      assert.equal((await gonder([satir(b, '9'), satir(a, '8')])).durum, 409);
      assert.equal(await bekleyen(b.k), undefined, 'öteki satır da geri döner');
      assert.deepEqual(await Promise.all([a, b, c].map((x) => bakiye(x.k))), ['10.000', '10.000', '10.000']);
    } finally { await dortGoz(false); await esikYaz('0'); }
  });

  test('4815 aynı istek iki kez gelirse tek fark; iki müdür aynı gözü birlikte sayarsa biri 200, öteki 409', async () => {
    await esikYaz('100');
    await dortGoz(true);
    try {
      const { k, p, z } = await stoklu('10');
      const say = (kim: string, malzemeId: number, partiId: number, sayilanMiktar: string, kimlik: string = randomUUID()) => app.inject({
        method: 'POST', url: '/api/stok/sayim', headers: { cookie: cerezler.get(kim)!, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: { konumId: z, satirlar: [{ malzemeId, partiId, sayilanMiktar }] },
      });
      const adet = async (malzemeId: number) => (await farklar()).farklar.filter((f) => f.malzemeId === malzemeId).length;
      const kimlik = randomUUID();
      const [ilk, yine] = [await say('mudur', k, p, '9', kimlik), await say('mudur', k, p, '9', kimlik)];
      assert.deepEqual([ilk.statusCode, yine.statusCode, yine.json()], [200, 200, ilk.json()]);
      assert.equal(await adet(k), 1);
      const y = await stoklu('10');
      const ikisi = await Promise.all([say('mudur', y.k, y.p, '9'), say('mudur2', y.k, y.p, '8')]);
      assert.deepEqual(ikisi.map((c) => c.statusCode).sort(), [200, 409]);
      assert.equal(await adet(y.k), 1);
      assert.equal(await bakiye(y.k), '10.000');
    } finally { await dortGoz(false); await esikYaz('0'); }
  });

  test('4815 eşik içi fark beklerken ayar kapanırsa sayan karar verir ve kayıt dört gözsüz işaretlenir', async () => {
    await esikYaz('100');
    await dortGoz(true);
    try {
      const { k, p, z } = await stoklu('10');
      assert.deepEqual(ozet(await sayim('mudur', z, k, p, '9')), ONAYA);
      const f = (await bekleyen(k))!;
      await dortGoz(false);
      assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum })).durum, 200);
      assert.equal(await bakiye(k), '9.000');
      assert.equal((await farklar()).farklar.find((x) => x.id === f.id)!.dortGozsuz, true);
    } finally { await dortGoz(false); await esikYaz('0'); }
  });

  // Ayar, sayım bakiye kilidini beklerken açılır: kilitten önce okunan eski değerle yazılmamalı.
  test('4815 sayım kilitte beklerken dört göz açılırsa yeni ayar geçerlidir', async () => {
    await esikYaz('100');
    await dortGoz(false);
    try {
      const { k, p, z } = await stoklu('10');
      const bekleyenSayim = await o().vt.tx(async (db) => {
        await sorgular.bakiyeKilitle(db, k, z, p);
        const istegi = sayim('mudur', z, k, p, '9');
        for (let i = 0; ; i += 1) {
          const n = (await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n;
          if (n > 0) break;
          assert.ok(i < 200, 'sayım kilitte beklemedi');
          await new Promise((coz) => { setTimeout(coz, 25); });
        }
        await dortGoz(true);
        return { istegi };
      });
      assert.deepEqual(ozet(await bekleyenSayim.istegi), ONAYA);
      assert.equal(await bakiye(k), '10.000');
    } finally { await dortGoz(false); await esikYaz('0'); }
  });
});
