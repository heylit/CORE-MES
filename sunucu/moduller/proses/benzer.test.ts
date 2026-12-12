import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { benzerParcalarCevabi, type BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import { onRotaAktarCevabi, type OnRotaEkleGovdesi, type OnRotaOperasyonGirdisi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
// Geometri modülünün imza kuralı sürümü (kurallar.ts IMZA_SURUMU); test imzayı doğrudan yazar, geometri iç dosyası ithal edilmez.
const IMZA_SURUMU = 1;

// 4405: benzer parçadan ön rota ucu. Okuma proses.oku; rota bilgisi recete-rota.oku ister (Risk k3). Aday rotası proses aktarımıyla kurulur:
// ön rota -> rota -> benzer cevabı aynı operasyon zincirini verir (gidiş-dönüş).
describe('proses: benzer parçalar ucu (4405; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let istasyon = 0;
  let makine1 = 0;
  let makine2 = 0;
  let sayac = 0;
  const cerez: Record<string, string> = {};
  const kart: Record<string, number> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez[kim] ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  async function tamam<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek(kim, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yontem} ${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde as T;
  }
  const oku = (kim: string, malzemeNo: number) => istek(kim, 'GET', `/proses/benzer-parcalar?malzemeNo=${String(malzemeNo)}`);
  const benzer = async (kim: string, malzemeNo: number): Promise<BenzerParcalarCevabi> => benzerParcalarCevabi.parse(await tamam(kim, 'GET', `/proses/benzer-parcalar?malzemeNo=${String(malzemeNo)}`));
  async function giris(ad: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez[ad] = String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
    });
    await giris(ad);
  }
  async function kartAc(ad: string): Promise<number> {
    sayac += 1;
    const no = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-BP-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`bp-${String(sayac)}`, sayac, JSON.stringify({ id: `bp-${String(sayac)}`, com: { ad } }), yoneticiId]))!.no;
    kart[ad] = no;
    return no;
  }
  type Belge = { id: number; ad: string; surum: number; revizyonlar: { id: number }[] };
  // Çizim Merkezi'nde yayınlanmış 3B model; analiz ve imza satırı geometri'nin yazacağı biçimde doğrudan konur.
  const yayinli = new Map<number, { belgeId: number; ozet: string }>();
  // vektor null: yalniz yayinli model (analiz yok); 'imzasiz': analiz var, imza henuz yazilmamis.
  async function model(malzemeNo: number, dosya: string, vektor: number[] | 'imzasiz' | null): Promise<number> {
    const icerik = Buffer.from(`ISO-10303-21;\n/* ${dosya} */\nEND-ISO-10303-21;\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await tamam('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const ad = `ORN model ${String(malzemeNo)}`;
    const c = await tamam<{ belgeler: Belge[] }>('yonetici', 'POST', `/cizimler/malzemeler/${String(malzemeNo)}/belge-ekle`, { ad, tur: '3b-model', ozet, dosyaAdi: `${dosya}.step` });
    const b = c.belgeler.find((x) => x.ad === ad)!;
    const rev = b.revizyonlar[0]!.id;
    await tamam('yonetici', 'POST', `/cizimler/${String(b.id)}/revizyonlar/${String(rev)}/yayinla`, { surum: b.surum });
    yayinli.set(rev, { belgeId: b.id, ozet });
    if (vektor === null) return rev;
    await o().sahip.sorgu(
      `INSERT INTO geometri_analiz (revizyon_id, belge_id, ozet, motor, kutu_x_mm, kutu_y_mm, kutu_z_mm, obb_a_mm, obb_b_mm, obb_c_mm, cap_mm, obb_yon,
         hacim_mm3, alan_mm2, govde_sayisi, kapali, ucgen_sayisi, hesap_suresi_ms)
       VALUES ($1, $2, $3, 'deneme', 120, 40, 40, 120, 40, 40, 40, '{1,0,0,0,1,0,0,0,1}', 192000, 22400, 1, true, 12, 1)`, [rev, b.id, ozet]);
    if (vektor === 'imzasiz') return rev;
    await o().sahip.sorgu(
      `INSERT INTO geometri_sekil_imzasi (revizyon_id, imza_surumu, analiz_zamani, donel, kaba, vektor)
       SELECT revizyon_id, $2, hesap_zamani, true, false, $3::numeric[] FROM geometri_analiz WHERE revizyon_id = $1`, [rev, IMZA_SURUMU, vektor]);
    return rev;
  }
  const v = (fark: number): number[] => [0.3 + fark, 0.3, 0.5, 0.8, 0.3, 1, 0.2, 0.8, 0, 0, 0, 0.2, 0];
  const op = (ek: Partial<OnRotaOperasyonGirdisi> & Pick<OnRotaOperasyonGirdisi, 'opNo' | 'sinif'>): OnRotaOperasyonGirdisi => ({
    operasyonTipiId: null, tanim: null, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null, takim: null, takimNotu: null,
    olcumAleti: null, ayarDk: null, birimDk: null, onerilenAyarDk: null, onerilenBirimDk: null, ...ek,
  });
  const govde = (malzemeNo: number, operasyonlar: OnRotaOperasyonGirdisi[]): OnRotaEkleGovdesi => ({
    tanim: `ORN ${String(malzemeNo)}`, malzemeNo, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null,
    teminTipi: 'uretim', sertifikalar: [], notlar: null, operasyonlar,
  });
  let tipTorna = 0;
  let hammadde = 0;
  let tipKaplama = 0;
  const zincir = (): OnRotaOperasyonGirdisi[] => [
    op({ opNo: 10, sinif: 'torna', operasyonTipiId: tipTorna, tanim: 'ORN kaba torna', istasyonId: istasyon, makineIdleri: [makine1, makine2], ayarDk: 30, birimDk: 4.5 }),
    op({ opNo: 20, sinif: 'dis', operasyonTipiId: tipKaplama, disIslem: 'ORN eloksal', disTur: 'yuzey-kaplama' }),
  ];
  // Ön rota -> onay -> rotaya aktar -> onaya gönder -> onayla ve yürürlüğe al.
  async function rotaKur(malzemeNo: number): Promise<void> {
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde(malzemeNo, zincir()));
    const yol = `/proses/on-rotalar/${String(e.id)}`;
    const onay = await tamam<{ surum: number }>('proses', 'POST', `${yol}/onayla`, { surum: e.surum });
    const a = onRotaAktarCevabi.parse(await tamam('proses', 'POST', `${yol}/aktar`, { surum: onay.surum }));
    // Aktarım süre taşımaz (1195 c) ve giren seçmez; onay eksikleri rota ekranında doldurulur, burada rota sahibinin tablosuna doğrudan yazılır.
    await o().sahip.sorgu(
      `UPDATE rota_adimi SET ayar_suresi_dk = COALESCE(hazirlik_dk, 0) + CASE WHEN ayar THEN COALESCE(ayar_dk, 0) ELSE 0 END, birim_sure_dk = 3, islem_suresi_dk = 3
        WHERE revizyon_id = $1 AND fason_firma_id IS NULL AND NOT fason_firmasiz AND NOT kontrol_disi`, [a.revizyonId]);
    await o().sahip.sorgu(
      `UPDATE rota_aday_kaynagi SET ayar_suresi_dk = 0, birim_sure_dk = 3, islem_suresi_dk = 3
        WHERE adim_id IN (SELECT id FROM rota_adimi WHERE revizyon_id = $1)`, [a.revizyonId]);
    await o().sahip.sorgu(
      `INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar, fire_yuzde)
       SELECT id, $2, 1, 0 FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira LIMIT 1`, [a.revizyonId, hammadde]);
    const s = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM rota_revizyonu WHERE id = $1', [a.revizyonId]))!.surum;
    const g = await tamam<{ surum: number }>('yonetici', 'POST', `/rota/revizyonlar/${String(a.revizyonId)}/onaya-gonder`, { surum: s });
    await tamam('yonetici', 'POST', `/rota/revizyonlar/${String(a.revizyonId)}/onayla`, { surum: g.surum, yururlugeAl: true });
  }

  before(async () => {
    ortam = await testVeritabaniKur('proses_benzer');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('operator', 'operator');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-BP-', 0) ON CONFLICT (onek) DO NOTHING");
    const merkez = await tamam<{ id: number }>('yonetici', 'POST', '/is-merkezleri', { kod: 'BP-IM', ad: 'Deneme merkez', aciklama: null });
    istasyon = (await tamam<{ id: number }>('yonetici', 'POST', '/istasyonlar', { kod: 'BP-TORNA', ad: 'Deneme torna', isMerkeziId: merkez.id })).id;
    makine1 = (await tamam<{ id: number }>('yonetici', 'POST', '/makineler', { kod: 'ORN-BP-01', ad: 'Deneme torna 1', istasyonId: istasyon })).id;
    makine2 = (await tamam<{ id: number }>('yonetici', 'POST', '/makineler', { kod: 'ORN-BP-02', ad: 'Deneme torna 2', istasyonId: istasyon })).id;
    const tipler = await ortam.sahip.sorgu<{ id: number; kod: string }>("SELECT id, kod FROM istasyonlar_operasyon_tipi WHERE kod IN ('TRN', 'BM')");
    tipTorna = tipler.find((t) => t.kod === 'TRN')!.id;
    tipKaplama = tipler.find((t) => t.kod === 'BM')!.id;
    await kartAc('kaynak');
    hammadde = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('bp-hm', 'hammadde', 'ORN-BP-', 900, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'bp-hm', com: { ad: 'Deneme hammadde' } }), yoneticiId]))!.no;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki: proses.oku olmayan rol 403, oturumsuz 401; olmayan kart 404; modelsiz kart model-yok, analizsiz analiz-bekliyor', async () => {
    assert.equal((await oku('operator', kart.kaynak!)).durum, 403);
    assert.equal((await oku('yok', kart.kaynak!)).durum, 401);
    assert.equal((await oku('proses', 2147483000)).durum, 404);
    const b = await benzer('proses', kart.kaynak!);
    assert.deepEqual([b.durum, b.rotaGorunur, b.kaynak.malzeme.id, b.adaylar], ['model-yok', true, kart.kaynak, []]);
    const rev = await model(kart.kaynak!, 'kaynak', null);
    assert.equal((await benzer('proses', kart.kaynak!)).durum, 'analiz-bekliyor');
    await o().sahip.sorgu(
      "INSERT INTO geometri_is (revizyon_id, belge_id, ozet, dosya_turu, durum, deneme_sayisi, hata_metni) VALUES ($1, $2, $3, 'step', 'hata', 3, 'ORN okunamadı')",
      [rev, yayinli.get(rev)!.belgeId, yayinli.get(rev)!.ozet]);
    assert.equal((await benzer('proses', kart.kaynak!)).durum, 'analiz-hatali');
    const imzasiz = await kartAc('imzasiz');
    await model(imzasiz, 'imzasiz', 'imzasiz');
    assert.equal((await benzer('proses', imzasiz)).durum, 'imza-bekliyor');
  });

  test('tamam + boş aday: imzalı benzer var ama hiçbirinin rotası yürürlükte değil', async () => {
    const yalniz = await kartAc('yalniz');
    await model(yalniz, 'yalniz', v(0.5));
    await model(await kartAc('rotasiz-0'), 'rotasiz-0', v(0.52));
    const b = await benzer('proses', yalniz);
    assert.deepEqual([b.durum, b.adaylar, b.kaynak.olcu !== null], ['tamam', [], true]);
  });

  test('tamam: rotalı en çok 5 aday, benzerlik azalan; aynı model %100; rotasız ve kendisi yok; operasyonlar ön rotadan aktarılan zincir, süre yok', async () => {
    await model(await kartAc('kaynak-2'), 'kaynak-2', v(0));
    const k2 = kart['kaynak-2']!;
    const ayni = await kartAc('ayni');
    await model(ayni, 'kaynak-2', v(0));
    await rotaKur(ayni);
    for (const [i, ad] of ['b1', 'b2', 'b3', 'b4', 'b5'].entries()) {
      const no = await kartAc(ad);
      await model(no, ad, v(0.05 * (i + 1)));
      await rotaKur(no);
    }
    const rotasiz = await kartAc('rotasiz');
    await model(rotasiz, 'rotasiz', v(0.01));
    const b = await benzer('proses', k2);
    assert.equal(b.durum, 'tamam');
    assert.deepEqual(b.kaynak.olcu, { aMm: 120, bMm: 40, cMm: 40, donel: true });
    assert.deepEqual(b.adaylar.map((a) => a.malzeme.id), [ayni, kart.b1, kart.b2, kart.b3, kart.b4], 'rotasız elendi, en çok 5, azalan');
    assert.deepEqual([b.adaylar[0]!.ayniModel, b.adaylar[0]!.benzerlik], [true, 1]);
    assert.ok(b.adaylar.slice(1).every((a, i, l) => !a.ayniModel && a.benzerlik < 1 && (i === 0 || l[i - 1]!.benzerlik >= a.benzerlik)));
    const a1 = b.adaylar[1]!;
    assert.deepEqual([a1.rota?.harf, a1.rota?.adimSayisi, a1.olculenBirimDk], ['A', 2, null]);
    assert.deepEqual(a1.operasyonlar.map((x) => [x.opNo, x.operasyonTipi?.id, x.tanim, x.disarida, x.istasyonId, x.makineIdleri, x.dusenMakine, x.olculenBirimDk]), [
      [10, tipTorna, 'ORN kaba torna', false, istasyon, [makine1, makine2], 0, null],
      [20, tipKaplama, 'ORN eloksal', true, null, [], 0, null],
    ], 'ön rotadan aktarılan zincir geri gelir');
    assert.ok(a1.operasyonlar.every((x) => !('ayarDk' in x) && !('birimDk' in x)), 'süre gelmez (1195 c)');
  });

  test('ölçülen süre gösterilir; pasif operasyon tipi aktif false ile gelir, pasif makine düşer', async () => {
    const no = kart.b1!;
    for (const x of [5, 6, 7]) {
      await o().sahip.sorgu("INSERT INTO rota_gerceklesen_sure (malzeme_id, op_no, tur, makine_id, sure_dk, kaynak, kisi_id) VALUES ($1, 10, 'islem', NULL, $2, 'elle', $3)", [no, x, yoneticiId]);
    }
    await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE id = $1', [tipKaplama]);
    await o().sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [makine2]);
    try {
      const a = (await benzer('proses', kart['kaynak-2']!)).adaylar.find((x) => x.malzeme.id === no)!;
      assert.equal(a.olculenBirimDk, 6);
      assert.deepEqual(a.operasyonlar.map((x) => [x.opNo, x.operasyonTipi?.aktif, x.makineIdleri, x.dusenMakine, x.olculenBirimDk]),
        [[10, true, [makine1], 1, 6], [20, false, [], 0, null]]);
    } finally {
      await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET aktif = true WHERE id = $1', [tipKaplama]);
      await o().sahip.sorgu('UPDATE makine SET aktif = true WHERE id = $1', [makine2]);
    }
  });

  test('Risk k3: proses.oku var, recete-rota.oku yok -> aday ve benzerlik görünür, rota, operasyonlar ve süre boş', async () => {
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'recete-rota.oku' AND rol_id = (SELECT id FROM rol WHERE kod = 'proses_muhendisi')");
    try {
      await giris('proses');
      const b = await benzer('proses', kart['kaynak-2']!);
      assert.equal(b.rotaGorunur, false);
      assert.equal(b.adaylar.length, 5);
      assert.ok(b.adaylar.every((a) => a.rota === null && a.operasyonlar.length === 0 && a.olculenBirimDk === null && a.benzerlik > 0));
    } finally {
      await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'recete-rota.oku' FROM rol WHERE kod = 'proses_muhendisi' ON CONFLICT DO NOTHING");
      await giris('proses');
    }
  });
});
