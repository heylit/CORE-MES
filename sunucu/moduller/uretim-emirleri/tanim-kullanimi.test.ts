import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { nedenKullanimiCevabi } from '#paylasilan/sozlesme/durus-nedenleri.ts';
import { istasyonAcikIsleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4967: tanım sayfalarının üretim kayıtlarından okudukları, gerçek kablolama ve uçlarla.
const PAROLA = 'dogru-parola-1';

describe('tanımların üretimdeki kullanımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kisiId = 0;
  let tipId = 0;
  let malzemeNo = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kimlik = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const oku = async (kim: string, yol: string) => {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerezler.get(kim)! } });
    return { durum: c.statusCode, govde: c.json() as unknown };
  };
  const giris = async (kullaniciAdi: string) => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  };
  let merkez = 0;
  let sayac = 0;
  const istasyon = () => kimlik('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $1, $2) RETURNING id', [`ORN-TK-I${String(sayac += 1)}`, merkez]);
  const emir = async (durum: 'taslak' | 'planli' | 'basladi' | 'bitti' | 'iptal' = 'planli', istasyonId: number | null = null): Promise<{ id: number; no: string }> => {
    const no = `ORN-TK-${String(sayac += 1)}`;
    const id = await kimlik(
      "INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, istasyon_id) VALUES ($1, 'ORN-P', 'ORN-Parça', 10, $2, $3, $4) RETURNING id",
      [no, kisiId, malzemeNo, istasyonId]);
    const ek = { taslak: '', planli: '', basladi: ', baslama = now()', bitti: ', baslama = now(), bitis = now(), saglam_adet = 10', iptal: ', iptal = now()' }[durum];
    await o().sahip.sorgu(`UPDATE uretim_emri SET durum = $2${ek} WHERE id = $1`, [id, durum]);
    return { id, no };
  };
  const adim = (emirId: number, sira: number, istasyonId: number, durum: 'bekliyor' | 'calisiyor' | 'tamam' = 'bekliyor') => kimlik(
    `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, durum, baslama, bitis, saglam_adet)
     VALUES ($1, $2, $2 * 10, $3, 'ORN adım', $4, $5, CASE WHEN $5 = 'bekliyor' THEN NULL ELSE now() END,
             CASE WHEN $5 = 'tamam' THEN now() END, CASE WHEN $5 = 'tamam' THEN 10 END) RETURNING id`, [emirId, sira, tipId, istasyonId, durum]);

  before(async () => {
    ortam = await testVeritabaniKur('tanim_kullanimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'Deneme Operatör', kullaniciAdi: 'operator', parola: PAROLA });
      const rol = await o().sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
      const kisi = await rolAta(db, kisiId, id, rol!.id);
      for (const r of kisi.roller) if (r.id !== rol!.id) await rolAl(db, kisiId, id, r.id);
    });
    await giris('operator');
    tipId = await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORN-TKT', 'ORN tipi', 'TAL') RETURNING id");
    merkez = await kimlik("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-TKM', 'ORN merkez') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TK-', 0) ON CONFLICT (onek) DO NOTHING");
    malzemeNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tk-1', 'mamul', 'TK-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'tk-1', com: { ad: 'ORN-Mamul' } }), kisiId]))!.no;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('istasyonun açık işleri: bekleyen ve süren adım gelir, süren üstte; biten adım, taslak, biten, iptal, arşivli emir ve üst kayıt gelmez', async () => {
    const [bu, baska] = [await istasyon(), await istasyon()];
    const a = await emir();
    await adim(a.id, 1, bu, 'tamam');
    await adim(a.id, 2, baska);
    await adim(a.id, 3, bu);
    const b = await emir('basladi', bu);
    await adim(b.id, 1, bu, 'calisiyor');
    // Adımlı emirde emrin kendi istasyonu sayılmaz: iş adımdadır.
    const adimsiz = await emir('planli', bu);
    for (const durum of ['taslak', 'bitti', 'iptal'] as const) await adim((await emir(durum, bu)).id, 1, bu);
    // Arşivlenen emir ve bağlı emirlerin üst kaydı atölyede yapılacak iş değildir.
    await o().sahip.sorgu('UPDATE uretim_emri SET arsiv = true, malzeme_no = NULL WHERE id = $1', [(await emir('planli', bu)).id]);
    const ust = await emir('planli', bu);
    await adim(ust.id, 1, bu);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [ust.id]);

    const { durum, govde } = await oku('yonetici', `/istasyonlar/acik-isler?idler=${String(bu)}`);
    assert.equal(durum, 200, JSON.stringify(govde));
    const c = istasyonAcikIsleriCevabi.parse(govde);
    assert.deepEqual(c, {
      toplam: 3,
      isler: [
        { istasyonId: bu, emirNo: b.no, opNo: 10, ad: 'ORN adım', suruyor: true },
        { istasyonId: bu, emirNo: a.no, opNo: 30, ad: 'ORN adım', suruyor: false },
        { istasyonId: bu, emirNo: adimsiz.no, opNo: null, ad: null, suruyor: false },
      ],
    });
    assert.equal(istasyonAcikIsleriCevabi.parse((await oku('yonetici', `/istasyonlar/acik-isler?idler=${String(bu)},${String(baska)}`)).govde).toplam, 4);
    assert.deepEqual((await oku('yonetici', `/istasyonlar/acik-isler?idler=${String(await istasyon())}`)).govde, { toplam: 0, isler: [] });
  });

  test('istasyonun açık işleri: 50 iş listelenir, sayı tamdır; kapatamayan okuyamaz, biçimsiz kimlik 400', async () => {
    const bu = await istasyon();
    for (let i = 0; i < 51; i += 1) await adim((await emir()).id, 1, bu);
    const c = istasyonAcikIsleriCevabi.parse((await oku('yonetici', `/istasyonlar/acik-isler?idler=${String(bu)}`)).govde);
    assert.deepEqual([c.toplam, c.isler.length], [51, 50]);
    assert.equal((await oku('operator', `/istasyonlar/acik-isler?idler=${String(bu)}`)).durum, 403);
    for (const kotu of ['', '1,', 'a', '1;2']) assert.equal((await oku('yonetici', `/istasyonlar/acik-isler?idler=${kotu}`)).durum, 400, kotu);
  });

  test('neden kullanımı: son 90 günün duruş kaydı ve net hurdası; eski kayıt ve sıfırlanan hurda gelmez', async () => {
    const ist = await istasyon();
    const neden = (kod: string) => kimlik("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ($1, $1, 'planli', 990) RETURNING id", [kod]);
    const hurda = (kod: string) => kimlik('INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ($1, $1, 990) RETURNING id', [kod]);
    const [d1, d2] = [await neden('ORN-TKD1'), await neden('ORN-TKD2')];
    const [h1, h2] = [await hurda('ORN-TKH1'), await hurda('ORN-TKH2')];
    const e = await emir('basladi', ist);
    const dur = (nedenId: number, gunOnce: number) => o().sahip.sorgu(
      "INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, durus_nedeni_id, zaman) VALUES ($1, $2, $3, 'durdur', $4, now() - make_interval(days => $5))",
      [e.id, kisiId, ist, nedenId, gunOnce]);
    await dur(d1, 1); await dur(d1, 88); await dur(d2, 95);
    const say = (nedenId: number, adet: number) => o().sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme) VALUES ($1, $2, $3, 'hurda', $4, $5, $4 < 0)`,
      [e.id, kisiId, ist, adet, nedenId]);
    await say(h1, 5); await say(h1, -2); await say(h2, 1); await say(h2, -1);

    const { durum, govde } = await oku('yonetici', '/neden-kullanimi');
    assert.equal(durum, 200, JSON.stringify(govde));
    assert.deepEqual(nedenKullanimiCevabi.parse(govde), { durus: [{ nedenId: d1, adet: 2 }], hurda: [{ nedenId: h1, adet: 3 }] });
    assert.equal((await oku('operator', '/neden-kullanimi')).durum, 403);
  });
});
