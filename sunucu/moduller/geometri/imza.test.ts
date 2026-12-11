import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { benzerMalzemeler } from './disari.ts';
import { benzerlik, benzerlikNedenleri, IMZA_SURUMU, IMZA_TUR_BASINA, imzaUzakligi, sekilImzasi } from './kurallar.ts';
import type { DonelYuz, ImzaGirdisi } from './kurallar.ts';
import { imzaTuru } from './servis.ts';
import { imzaYaz } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
const BIRIM: readonly (readonly number[])[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const yuz = (tur: DonelYuz['tur'], alanMm2: number, ek: Partial<DonelYuz> = {}): DonelYuz =>
  ({ tur, ters: false, alanMm2, yaricapMm: null, eksen: null, konum: null, ...ek });
// a uzun kenar boyunca dönel mil: dış silindir ekseni a doğrultusunda, çapı öbür iki kenarı kaplar.
const mil = (boy: number, cap: number): ImzaGirdisi => ({
  obb: { a: boy, b: cap, c: cap, yon: BIRIM }, hacimMm3: Math.PI * (cap / 2) ** 2 * boy, alanMm2: Math.PI * cap * boy + 2 * Math.PI * (cap / 2) ** 2,
  yuzler: [yuz('silindir', Math.PI * cap * boy, { yaricapMm: cap / 2, eksen: [1, 0, 0], konum: [0, 0, 0] }), yuz('duzlem', Math.PI * (cap / 2) ** 2 * 2)],
  ozellikSayisi: { delik: 0, pah: 2, radyus: 0 },
});
const kutu = (a: number, b: number, c: number, delik = 0): ImzaGirdisi => ({
  obb: { a, b, c, yon: BIRIM }, hacimMm3: a * b * c, alanMm2: 2 * (a * b + b * c + a * c),
  yuzler: [yuz('duzlem', 2 * (a * b + b * c + a * c))], ozellikSayisi: { delik, pah: 0, radyus: 0 },
});

describe('geometri: şekil imzası kuralı (4405 D2; saf)', () => {
  test('ölçek: aynı oranlı iki kat büyük kutu yalnız boy boyutunda ayrılır; oranlar aynı', () => {
    const k = sekilImzasi(kutu(100, 50, 20))!, b = sekilImzasi(kutu(200, 100, 40))!;
    assert.deepEqual(k.vektor.filter((_, i) => i !== 2 && i !== 4), b.vektor.filter((_, i) => i !== 2 && i !== 4));
    assert.ok(Math.abs((b.vektor[2] ?? 0) - (k.vektor[2] ?? 0) - Math.log10(2) / 3) < 1e-5);
    assert.ok(benzerlik(k, b) < 1 && benzerlik(k, b) > 0.5);
  });

  test('dönel/prizmatik ayrımı; yüz özeti yok -> kaba, yalnız ölçüyle karşılaştırılır', () => {
    const m = sekilImzasi(mil(120, 40))!, p = sekilImzasi(kutu(120, 40, 40))!;
    assert.deepEqual([m.donel, m.kaba, p.donel, p.kaba], [true, false, false, false]);
    const kaba = sekilImzasi({ ...mil(120, 40), yuzler: null })!;
    assert.deepEqual([kaba.donel, kaba.kaba, kaba.vektor.slice(5).every((x) => x === 0)], [false, true, true]);
    assert.ok(imzaUzakligi(m, kaba) < imzaUzakligi(m, p), 'kaba karşılaştırmada şekil türü sayılmaz');
    assert.deepEqual(benzerlikNedenleri(m, kaba)[0], 'yalnız ölçüyle karşılaştırıldı');
    assert.deepEqual(benzerlikNedenleri(m, p)[0], 'şekil türü farklı (kaynak dönel)');
  });

  test('benzerlik sırası: aynı imza 1, yakın imza uzak imzadan büyük; kenarı sıfır kutu imzasız', () => {
    const k = sekilImzasi(kutu(100, 50, 20, 4))!;
    assert.equal(benzerlik(k, k), 1);
    const yakin = sekilImzasi(kutu(105, 50, 20, 4))!, uzak = sekilImzasi(kutu(300, 20, 5, 0))!;
    assert.ok(benzerlik(k, yakin) > benzerlik(k, uzak));
    assert.deepEqual(benzerlikNedenleri(k, yakin), ['ikisi de prizmatik', 'boyu yakın', 'en-boy oranları yakın', 'delik sayısı aynı (4)']);
    assert.equal(sekilImzasi(kutu(0, 0, 0)), null);
  });

  test('hacmi bilinmeyen (açık ağ) analiz imzalanır: doluluk ve yüzey yoğunluğu nötr', () => {
    const i = sekilImzasi({ ...kutu(100, 50, 20), hacimMm3: null })!;
    assert.deepEqual([i.vektor[3], i.vektor[4]], [0.5, 0.5]);
    assert.ok(i.vektor.every(Number.isFinite));
  });
});

// 4405 D1 (Risk k1): şekil imzası analizden türeyen veridir; analizi silmeyi ve yeniden analizi kilitlemez.
describe('geometri: şekil imzası tablosu (4405; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const analiz = (revizyonId: number): Promise<unknown> => o().sahip.sorgu(
    `INSERT INTO geometri_analiz (revizyon_id, belge_id, ozet, motor, kutu_x_mm, kutu_y_mm, kutu_z_mm, obb_a_mm, obb_b_mm, obb_c_mm, cap_mm, obb_yon,
       hacim_mm3, alan_mm2, govde_sayisi, kapali, ucgen_sayisi, hesap_suresi_ms)
     VALUES ($1, 1, $2, 'deneme', 40, 20, 10, 40, 20, 10, 22.3607, '{1,0,0,0,1,0,0,0,1}', 8000, 2800, 1, true, 12, 1)`,
    [revizyonId, 'a'.repeat(64)],
  );
  const imza = (revizyonId: number, surum: number | null = 1, vektor = '{0.5,0.25,1}'): Promise<unknown> => o().sahip.sorgu(
    `INSERT INTO geometri_sekil_imzasi (revizyon_id, imza_surumu, analiz_zamani, donel, kaba, vektor)
     SELECT revizyon_id, $2, hesap_zamani, false, false, $3::numeric[] FROM geometri_analiz WHERE revizyon_id = $1`,
    [revizyonId, surum, vektor],
  );
  const sayi = async (revizyonId: number): Promise<number> =>
    (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM geometri_sekil_imzasi WHERE revizyon_id = $1', [revizyonId]))!.n;

  before(async () => { ortam = await testVeritabaniKur('geometri_imza'); });
  after(async () => { await ortam?.kaldir(); });

  test('tablo boş başlar; analizsiz imza yazılamaz (yabancı anahtar)', async () => {
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM geometri_sekil_imzasi'))!.n, 0);
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO geometri_sekil_imzasi (revizyon_id, imza_surumu, analiz_zamani, donel, kaba, vektor) VALUES (9001, 1, now(), false, false, '{1}')",
    ), /geometri_sekil_imzasi_revizyon_id_fkey/);
  });

  test('analiz başına tek imza; sürüm boş ya da sıfır olamaz; vektör boş olamaz', async () => {
    await analiz(101);
    await imza(101);
    await assert.rejects(imza(101), /geometri_sekil_imzasi_pkey/);
    await analiz(102);
    await assert.rejects(imza(102, null), /imza_surumu/);
    await assert.rejects(imza(102, 0), /geometri_sekil_imzasi_surum/);
    await assert.rejects(imza(102, 1, '{}'), /geometri_sekil_imzasi_vektor/);
    assert.equal(await sayi(102), 0);
  });

  test('analiz silinince imzası da silinir; yeniden analiz (aynı revizyon) imzayı kilitlemez', async () => {
    await analiz(201);
    await imza(201);
    await o().sahip.sorgu("UPDATE geometri_analiz SET hesap_zamani = hesap_zamani + interval '1 second' WHERE revizyon_id = 201");
    const eski = await o().sahip.tek<{ eski: boolean }>(
      'SELECT i.analiz_zamani < a.hesap_zamani AS eski FROM geometri_sekil_imzasi i JOIN geometri_analiz a USING (revizyon_id) WHERE revizyon_id = 201',
    );
    assert.equal(eski!.eski, true, 'yeniden analiz imzayı eski gösterir');
    await o().sahip.sorgu('DELETE FROM geometri_analiz WHERE revizyon_id = 201');
    assert.equal(await sayi(201), 0);
  });
});

// 4405 D2: doldurma işi ve benzer malzemeler (Risk k2; Test 2, 5, 6. maddeler). Model gerçek Çizim Merkezi yayınıyla, analiz satırı elle.
describe('geometri: şekil imzası doldurma ve benzer malzemeler (4405 D2; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  const uyarilar: string[] = [];
  const gunluk: Gunluk = { uyar: (m) => { uyarilar.push(m); }, hata: () => undefined };
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: govde as object | undefined });
  const tamam = (r: LightMyRequestResponse): unknown => { assert.equal(r.statusCode, 200, r.body); return r.json(); };
  type Belge = { id: number; ad: string; surum: number; revizyonlar: { id: number }[] };
  async function model(malzemeNo: number, ad: string, icerikEki: string): Promise<{ revizyonId: number; belgeId: number; ozet: string }> {
    const icerik = Buffer.from(`ISO-10303-21;\n/* ${icerikEki} */\nEND-ISO-10303-21;\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    tamam(await istek('POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
    const c = tamam(await istek('POST', `/cizimler/malzemeler/${String(malzemeNo)}/belge-ekle`, { ad, tur: '3b-model', ozet, dosyaAdi: `${icerikEki}.step` })) as { belgeler: Belge[] };
    const b = c.belgeler.find((x) => x.ad === ad);
    assert.ok(b);
    const revizyonId = b.revizyonlar[0]?.id ?? 0;
    tamam(await istek('POST', `/cizimler/${String(b.id)}/revizyonlar/${String(revizyonId)}/yayinla`, { surum: b.surum }));
    return { revizyonId, belgeId: b.id, ozet };
  }
  const analiz = (m: { revizyonId: number; belgeId: number; ozet: string }, a: number, b: number, c: number): Promise<unknown> => o().sahip.sorgu(
    `INSERT INTO geometri_analiz (revizyon_id, belge_id, ozet, motor, kutu_x_mm, kutu_y_mm, kutu_z_mm, obb_a_mm, obb_b_mm, obb_c_mm, cap_mm, obb_yon,
       hacim_mm3, alan_mm2, govde_sayisi, kapali, ucgen_sayisi, hesap_suresi_ms)
     VALUES ($1, $2, $3, 'deneme', $4, $5, $6, $4, $5, $6, $5, '{1,0,0,0,1,0,0,0,1}', $4::numeric * $5 * $6, 2 * ($4::numeric * $5 + $5::numeric * $6 + $4::numeric * $6),
       1, true, 12, 1)`,
    [m.revizyonId, m.belgeId, m.ozet, a, b, c],
  );
  const imzaSayisi = async (): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM geometri_sekil_imzasi'))!.n;
  const benzer = (no: number) => o().vt.tx((db) => benzerMalzemeler(db, no, 10));
  let no: Record<'mil' | 'flans' | 'burc' | 'cubuk' | 'levha', number> = { mil: 0, flans: 0, burc: 0, cubuk: 0, levha: 0 };
  let a = { revizyonId: 0, belgeId: 0, ozet: '' };

  before(async () => {
    ortam = await testVeritabaniKur('geometri_imza_dolum');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const secilen = (await modulOrnekVerileriniKesfet()).filter((t) => t.modul === 'malzemeler' || t.modul === 'kisiler');
    assert.equal((await ornekVeriYukle(ortam.vt, secilen, { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerez = String(r.headers['set-cookie']).split(';')[0] ?? '';
    no = await o().vt.tx(async (db) => ({
      mil: (await ornekMalzemeNo(db, 'mil'))!, flans: (await ornekMalzemeNo(db, 'flans'))!, burc: (await ornekMalzemeNo(db, 'burc'))!,
      cubuk: (await ornekMalzemeNo(db, 'cubuk'))!, levha: (await ornekMalzemeNo(db, 'levha'))!,
    }));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('durumlar: model yok, analiz bekliyor, analiz hatalı, imza bekliyor; sonra tamam ve sıra', async () => {
    assert.deepEqual(await benzer(no.levha), { durum: 'model-yok', kaynak: null, adaylar: [] });
    a = await model(no.mil, 'ORN mil modeli', 'mil-a');
    assert.equal((await benzer(no.mil)).durum, 'analiz-bekliyor');
    const ayni = await model(no.flans, 'ORN aynı model', 'mil-a');
    const c = await model(no.burc, 'ORN burç modeli', 'burc-c');
    const d = await model(no.cubuk, 'ORN çubuk modeli', 'cubuk-d');
    await o().sahip.sorgu(
      "INSERT INTO geometri_is (revizyon_id, belge_id, ozet, dosya_turu, durum, deneme_sayisi, hata_metni) VALUES ($1, $2, $3, 'step', 'hata', 3, 'ORN okunamadı')",
      [d.revizyonId, d.belgeId, d.ozet],
    );
    assert.equal((await benzer(no.cubuk)).durum, 'analiz-hatali');
    await analiz(a, 120, 40, 40);
    await analiz(ayni, 120, 40, 40);
    await analiz(c, 60, 50, 50);
    assert.equal((await benzer(no.mil)).durum, 'imza-bekliyor');
    assert.equal(await imzaTuru(o().vt, gunluk), 3);
    const s = await benzer(no.mil);
    assert.equal(s.durum, 'tamam');
    assert.deepEqual(s.kaynak, { revizyonId: a.revizyonId, olcu: { aMm: 120, bMm: 40, cMm: 40, donel: null } });
    assert.deepEqual(s.adaylar.map((x) => [x.malzemeNo, x.ayniModel, x.benzerlik === 1, x.kaba]), [[no.flans, true, true, true], [no.burc, false, false, true]]);
    assert.ok(s.adaylar.every((x) => x.malzemeNo !== no.mil && x.malzemeNo !== no.cubuk), 'kendisi ve analizsiz kart aday değil');
    assert.equal(await imzaTuru(o().vt, gunluk), 0, 'güncel imza yeniden yazılmaz');
  });

  test('model seçimi: kapak yoksa son yayınlanan revizyon, kapak seçilince o (malzemeGeometrisi kuralı)', async () => {
    const yeni = await model(no.mil, 'ORN mil ikinci model', 'mil-e');
    await analiz(yeni, 200, 30, 30);
    await imzaTuru(o().vt, gunluk);
    assert.equal((await benzer(no.mil)).kaynak?.revizyonId, yeni.revizyonId);
    const l = tamam(await istek('GET', `/cizimler/malzemeler/${String(no.mil)}/belgeler`)) as { belgeler: Belge[] };
    const ilk = l.belgeler.find((b) => b.id === a.belgeId)!;
    tamam(await istek('POST', `/cizimler/malzemeler/${String(no.mil)}/belgeler/${String(ilk.id)}/kapak`, { surum: ilk.surum }));
    assert.equal((await benzer(no.mil)).kaynak?.revizyonId, a.revizyonId);
  });

  test('yeniden analiz ve sürüm: eski imza bir turda yeniden yazılır; yeni sürümlü imzanın üstüne yazılmaz', async () => {
    await o().sahip.sorgu("UPDATE geometri_analiz SET obb_a_mm = 130, hesap_zamani = hesap_zamani + interval '1 second' WHERE revizyon_id = $1", [a.revizyonId]);
    assert.equal((await benzer(no.mil)).durum, 'imza-bekliyor');
    assert.equal(await imzaTuru(o().vt, gunluk), 1);
    assert.equal((await benzer(no.mil)).kaynak?.olcu.aMm, 130);
    const eskiHesap = { donel: true, kaba: true, vektor: [9] };
    await o().vt.tx((db) => imzaYaz(db, a.revizyonId, IMZA_SURUMU, '2000-01-01T00:00:00Z', eskiHesap));
    const kalan = await o().sahip.tek<{ v: number[] }>('SELECT vektor::float8[] AS v FROM geometri_sekil_imzasi WHERE revizyon_id = $1', [a.revizyonId]);
    assert.notDeepEqual(kalan!.v, [9], 'eski analizden gelen geç yazma yeni imzayı ezmez');
    await o().sahip.sorgu('UPDATE geometri_sekil_imzasi SET imza_surumu = $2 WHERE revizyon_id = $1', [a.revizyonId, IMZA_SURUMU + 1]);
    assert.equal(await imzaTuru(o().vt, gunluk), 0, 'yeni sürümlü imza eski kural tarafından yeniden yazılmaz');
    assert.equal((await benzer(no.mil)).durum, 'imza-bekliyor', 'başka sürümün imzası bu kuralla karşılaştırılmaz');
    await o().sahip.sorgu('UPDATE geometri_sekil_imzasi SET imza_surumu = $2 WHERE revizyon_id = $1', [a.revizyonId, IMZA_SURUMU]);
  });

  test('tur sınırı, eşzamanlı iki tur ve bozuk satır (Risk k2)', async () => {
    const n = IMZA_TUR_BASINA + 7;
    await o().sahip.sorgu(
      `INSERT INTO geometri_analiz (revizyon_id, belge_id, ozet, motor, kutu_x_mm, kutu_y_mm, kutu_z_mm, obb_a_mm, obb_b_mm, obb_c_mm, cap_mm, obb_yon,
         hacim_mm3, alan_mm2, govde_sayisi, kapali, ucgen_sayisi, hesap_suresi_ms)
       SELECT 500000 + g, 1, repeat('b', 64), 'deneme', 10 + g, 10, 5, 10 + g, 10, 5, 11, '{1,0,0,0,1,0,0,0,1}', (10 + g) * 50, 100, 1, true, 12, 1
         FROM generate_series(1, $1) g`,
      [n],
    );
    const once = await imzaSayisi();
    await o().sahip.sorgu('ALTER TABLE geometri_sekil_imzasi ADD CONSTRAINT deneme_bozuk CHECK (revizyon_id <> 500001)');
    try {
      const [x, y] = await Promise.all([imzaTuru(o().vt, gunluk), imzaTuru(o().vt, gunluk)]);
      assert.ok(x <= IMZA_TUR_BASINA && y <= IMZA_TUR_BASINA, 'tur başına sınır');
      await imzaTuru(o().vt, gunluk);
      assert.equal(await imzaSayisi(), once + n - 1, 'bozuk satır dışında hepsi tek kez yazıldı');
      assert.ok(uyarilar.some((u) => u.includes('revizyon 500001')), 'bozuk satır günlüğe düştü');
    } finally {
      await o().sahip.sorgu('ALTER TABLE geometri_sekil_imzasi DROP CONSTRAINT deneme_bozuk');
    }
    await imzaTuru(o().vt, gunluk);
    assert.equal(await imzaSayisi(), once + n);
  });
});
