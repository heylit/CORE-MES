import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { teslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kablola } from '../../kablolama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { cncTakimCikisi, takimTasi } from '../stok/disari.ts';
import { canliPlanOkuyucusu } from './disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';

// 3613 Takımhane (Dilim 1-2): bakiye Stok'ta tek defterdir; takım kartı TKM koduyla katalogda, çıkış kişi konumuna ya da istasyona gider.
// Risk koşulları: K1 kişideki takım stok önerisine girmez (kurallar.test.ts), K2 CNC değişimi önce tezgâhtan düşer, K3 kişi teslimini yalnız o kişi alır.
describe('takimhane (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let rafKonumu = 0; let araAlan = 0; let hurdaKonumu = 0; let istasyonId = 0; let sira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const istek = async <T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> => {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez.get(kim) ?? '', 'istek-kimligi': randomUUID() },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body === '' ? undefined : c.json()) as T };
  };
  async function kart(): Promise<number> {
    sira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TKM-', 0) ON CONFLICT (onek) DO NOTHING");
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'TKM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`tkm-${sira}`, sira, JSON.stringify({ id: `tkm-${sira}`, com: { ad: `Deneme takım ${sira}`, birim: 'adet' } }), kisiler.get('depo')],
    );
    return r!.no;
  }
  // Giriş mal kabulle, raf konumuna taşıma Stok'un taşıma ucuyla: bakiye defteri Stok'un kendi yolundan yazılır.
  async function rafaKoy(malzemeId: number, miktar: string): Promise<void> {
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1"))!.id;
    const g = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const t = await istek('depo', 'POST', '/stok/tasima', { malzemeId, kaynakKonumId: kabul, hedefKonumId: rafKonumu, miktar });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
  }
  const refakatSayisi = async (emirId: number): Promise<number> =>
    (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1', [emirId]))!.n;
  const bakiye = async (malzemeId: number, konumId: number): Promise<number> =>
    Number((await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [malzemeId, konumId]))?.m ?? 0);
  const kisiKonumu = async (kisi: string): Promise<number> =>
    (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kisi_id = $1', [kisiler.get(kisi)]))!.id;
  const istasyonKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [istasyonId]))!.id;
  const turKonumu = async (tur: string): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE tur = $1 AND aktif ORDER BY kod, id LIMIT 1', [tur]))!.id;
  async function cikis(kartKimlik: number, adet: number, alan: { kisiId: number | null; istasyonId: number | null }) {
    const c = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik, adet, uretimEmriId: null, istekKimligi: randomUUID(), ...alan });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return teslimCevabi.parse(c.govde).teslim;
  }
  async function teslimAl(kim: string, t: { id: number; surum: number }, alinan: string) {
    return istek(kim, 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan });
  }

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('takimhane');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const ad of ['depo', 'kisi-a', 'kisi-b']) {
      kisiler.set(ad, await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA })));
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerez.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    // Takımhane operatörü: yönetici rolünü bırakıp yalnız kendi rolünü taşır (rol x işlem satırlarını sınar).
    const operatorId = await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'Deneme operatör', kullaniciAdi: 'takimci', parola: PAROLA });
      const rolId = (await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'takimhane_operatoru'"))!.id;
      const kisi = await rolAta(db, kisiler.get('depo')!, id, rolId);
      for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, kisiler.get('depo')!, id, rol.id);
      return id;
    });
    kisiler.set('takimci', operatorId);
    const gt = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'takimci', parola: PAROLA } });
    assert.equal(gt.statusCode, 200);
    cerez.set('takimci', String(gt.headers['set-cookie']).split(';')[0] ?? '');
    const depo = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_depo WHERE kod = 'ANA'"))!.id;
    const konumAc = async (kod: string, tur: string) =>
      (await ortam!.sahip.tek<{ id: number }>(
        `INSERT INTO stok_konum (depo_id, kod, tur, ad, bolme_no, kat_no) VALUES ($1, $2, $3, $2, ${tur === 'raf_gozu' ? '1, 1' : 'NULL, NULL'}) RETURNING id`, [depo, kod, tur]))!.id;
    rafKonumu = await konumAc('TKR-1', 'raf_gozu');
    araAlan = await konumAc('TKA-1', 'ara_alan');
    hurdaKonumu = await konumAc('TKH-1', 'hurda');
    const im = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TKM-IM', 'Deneme merkezi') RETURNING id"))!.id;
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('TKM-IST', 'Deneme tezgâhı', $1, true) RETURNING id", [im]))!.id;
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) VALUES ($1, 'IST-TKM', 'istasyon', 'Deneme tezgâhı', $2)", [depo, istasyonId]);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('takım listesi konuma göre dağılır; özelliği ve sipariş noktası yoksa null kalır, eşiksiz ayrı sayılır', async () => {
    const k = await kart();
    await rafaKoy(k, '5');
    const l = await istek<{ takimlar: { kartKimlik: number; konumlar: Record<string, number | null>; toplam: number; kritikSeviye: number | null; sinif: string; capMm: string | null }[] }>('depo', 'GET', '/takimhane/takimlar');
    assert.equal(l.durum, 200);
    const s = l.govde.takimlar.find((t) => t.kartKimlik === k)!;
    assert.deepEqual(s.konumlar, { raf: 5, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null });
    assert.equal(s.toplam, 5);
    assert.equal(s.kritikSeviye, null);
    assert.equal(s.capMm, null);
    const oz = await istek<{ esiksiz: number; kalem: number }>('depo', 'GET', '/takimhane/ozet');
    assert.equal(oz.durum, 200);
    assert.ok(oz.govde.esiksiz >= 1);
    // Takım kartı olmayan kalem listede çıkmaz.
    sira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DGR-', 0) ON CONFLICT (onek) DO NOTHING");
    const d = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dgr-1', 'sarf', 'DGR-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'dgr-1', com: { ad: 'Takım değil' } }), kisiler.get('depo')]))!.no;
    assert.ok(!(await istek<{ takimlar: { kartKimlik: number }[] }>('depo', 'GET', '/takimhane/takimlar')).govde.takimlar.some((t) => t.kartKimlik === d));
  });

  test('özellik yazılır ve tekrar yazılınca güncellenir; olmayan takım kartı bulunamaz', async () => {
    const k = await kart();
    const govde = { sinif: 'freze', capMm: 12, kesiciSayisi: 4, isoKodu: 'ISO-1', malzemeGruplari: ['P', 'M'], yenidenBilenir: true, izleme: 'adet' };
    assert.equal((await istek('depo', 'POST', `/takimhane/takimlar/${k}/ozellik`, govde)).durum, 200);
    assert.equal((await istek('depo', 'POST', `/takimhane/takimlar/${k}/ozellik`, { ...govde, capMm: 16 })).durum, 200);
    const s = (await istek<{ takimlar: { kartKimlik: number; capMm: string; sinif: string; malzemeGruplari: string[] }[] }>('depo', 'GET', '/takimhane/takimlar')).govde.takimlar.find((t) => t.kartKimlik === k)!;
    assert.deepEqual([s.sinif, Number(s.capMm), s.malzemeGruplari], ['freze', 16, ['P', 'M']]);
    assert.equal((await istek('depo', 'POST', '/takimhane/takimlar/2147483000/ozellik', govde)).durum, 404);
  });

  test('K3: kişiye çıkış yolda açılır; yalnız o kişi alır, gönderen ve başka kişi alamaz; alınca kişide görünür', async () => {
    const k = await kart();
    await rafaKoy(k, '5');
    const t = await cikis(k, 3, { kisiId: kisiler.get('kisi-a')!, istasyonId: null });
    assert.equal(t.durum, 'yolda');
    assert.equal(await bakiye(k, rafKonumu), 5, 'gönderim stok yazmaz');
    assert.equal((await teslimAl('depo', t, '3')).durum, 403, 'gönderen alamaz');
    assert.equal((await teslimAl('kisi-b', t, '3')).durum, 403, 'başka kişi alamaz');
    const al = await teslimAl('kisi-a', t, '3');
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.equal(await bakiye(k, rafKonumu), 2);
    assert.equal(await bakiye(k, await kisiKonumu('kisi-a')), 3);
    const d = (await istek<{ teslimler: { kartKimlik: number; adet: number; alanTuru: string; alan: string }[] }>('depo', 'GET', '/takimhane/teslimdekiler')).govde.teslimler.filter((x) => x.kartKimlik === k);
    assert.deepEqual(d.map((x) => [x.adet, x.alanTuru]), [[3, 'kisi']]);
  });

  test('geçmiş (4090): kartın hareketleri yeniden eskiye, uçlar kod, ad ve türüyle; başka kartın hareketi gelmez; olmayan kart bulunamaz', async () => {
    const k = await kart();
    const baska = await kart();
    await rafaKoy(k, '4');
    await rafaKoy(baska, '2');
    const t = await cikis(k, 1, { kisiId: kisiler.get('kisi-a')!, istasyonId: null });
    assert.equal((await teslimAl('kisi-a', t, '1')).durum, 200);
    type H = { id: number; tur: string; adet: number; kaynak: { kod: string; ad: string | null; tur: string } | null; hedef: { kod: string; ad: string | null; tur: string } | null };
    const r = await istek<{ hareketler: H[] }>('depo', 'GET', `/takimhane/takimlar/${String(k)}/gecmis`);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const h = r.govde.hareketler;
    assert.ok(h.length >= 2, JSON.stringify(h));
    assert.deepEqual(h.map((x) => x.id), [...h.map((x) => x.id)].sort((a, b) => b - a), 'yeniden eskiye');
    assert.equal(h[0]!.hedef?.tur, 'kisi', 'en yeni: kabulle kişiye geçiş');
    assert.equal(h[0]!.hedef?.ad, 'Deneme kisi-a');
    assert.equal(h[0]!.adet, 1);
    assert.ok(h.some((x) => x.hedef?.kod === 'TKR-1' && x.hedef.tur === 'raf_gozu'), 'rafa giriş raf gözü koduyla');
    const b = (await istek<{ hareketler: H[] }>('depo', 'GET', `/takimhane/takimlar/${String(baska)}/gecmis`)).govde.hareketler;
    assert.ok(b.every((x) => !h.some((y) => y.id === x.id)), 'başka kartın hareketi karışmaz');
    assert.equal((await istek('takimci', 'GET', `/takimhane/takimlar/${String(k)}/gecmis`)).durum, 200, 'takımhane operatörü okur');
    // Emre bağlı çıkış emir noyla, yapan kişi adıyla; geri alınan hareket işaretli gelir.
    const emir = (await o().sahip.tek<{ id: number; no: string }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-GCM', 'Deneme parça', 1, $1, $2) RETURNING id, emir_no AS no", [istasyonId, kisiler.get('depo')]))!;
    const ec = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: kisiler.get('kisi-b')!, istasyonId: null, uretimEmriId: emir.id, istekKimligi: randomUUID() });
    assert.equal(ec.durum, 200, JSON.stringify(ec.govde));
    assert.equal((await teslimAl('kisi-b', teslimCevabi.parse(ec.govde).teslim, '1')).durum, 200);
    const goz = await bosGoz(`TKR-G${String(sira)}`);
    assert.equal((await istek('depo', 'POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: rafKonumu, hedefKonumId: goz, miktar: '1' })).durum, 200);
    const tasima = (await o().vt.tek<{ id: string }>('SELECT max(id)::text AS id FROM stok_hareketi WHERE malzeme_id = $1', [k]))!.id;
    assert.equal((await istek('depo', 'POST', `/stok/hareketler/${tasima}/geri-al`, {})).durum, 200);
    type H2 = H & { emirNo: string | null; kisiAd: string | null; geriAlindi: boolean };
    const h2 = (await istek<{ hareketler: H2[] }>('depo', 'GET', `/takimhane/takimlar/${String(k)}/gecmis`)).govde.hareketler;
    const emirli = h2.find((x) => x.hedef?.ad === 'Deneme kisi-b');
    assert.equal(emirli?.emirNo, emir.no, 'emre bağlı hareket emir noyla');
    assert.equal(emirli?.kisiAd, 'Deneme kisi-b', 'yapan kişi adıyla');
    assert.equal(h2.find((x) => String(x.id) === tasima)?.geriAlindi, true, 'geri alınan hareket işaretli');
    assert.equal(h2.find((x) => x.id === h[0]!.id)?.geriAlindi, false);
    assert.equal((await istek('depo', 'GET', '/takimhane/takimlar/2147483000/gecmis')).durum, 404);
  });

  test('iade: yeri sonuç belirler (sağlam raf, bilenecek bileme bekleyen, hurda); aşınmış ve kırık nedensiz ya da sonuçsuz olmaz; konumdan fazlası iade edilmez', async () => {
    const k = await kart();
    await rafaKoy(k, '6');
    const t = await cikis(k, 6, { kisiId: kisiler.get('kisi-a')!, istasyonId: null });
    assert.equal((await teslimAl('kisi-a', t, '6')).durum, 200);
    const konum = await kisiKonumu('kisi-a');
    const iade = (govde: Record<string, unknown>) => istek('depo', 'POST', '/takimhane/iade', { kartKimlik: k, konumKimligi: konum, istekKimligi: randomUUID(), neden: null, ...govde });
    for (const durum of ['asinmis', 'kirik']) {
      assert.equal((await iade({ adet: 1, durum, sonuc: 'bileme' })).durum, 400, `${durum}: nedensiz olmaz`);
      assert.equal((await iade({ adet: 1, durum, neden: 'Çarpma' })).durum, 400, `${durum}: sonuçsuz olmaz`);
    }
    assert.equal(await bakiye(k, konum), 6, 'reddedilen iade bir şey yazmaz');
    assert.equal((await iade({ adet: 7, durum: 'saglam' })).durum, 400, 'konumdakinden fazlası iade edilmez');
    { const r = await iade({ adet: 3, durum: 'saglam' }); assert.equal(r.durum, 200, JSON.stringify(r.govde)); }
    assert.equal((await iade({ adet: 2, durum: 'asinmis', neden: ' Normal aşınma ', sonuc: 'bileme' })).durum, 200);
    assert.equal((await iade({ adet: 1, durum: 'kirik', neden: 'Mandren çarpması', sonuc: 'hurda' })).durum, 200);
    assert.equal(await bakiye(k, rafKonumu), 3);
    assert.equal(await bakiye(k, araAlan), 0, 'başka işin ara alanına gitmez');
    assert.equal(await bakiye(k, await turKonumu('bileme_bekler')), 2);
    assert.equal(await bakiye(k, hurdaKonumu), 1);
    assert.equal(await bakiye(k, konum), 0);
    const kayit = await o().vt.sorgu<{ iade_durumu: string; iade_nedeni: string | null; iade_sonucu: string | null }>(
      'SELECT iade_durumu, iade_nedeni, iade_sonucu FROM stok_teslim WHERE malzeme_id = $1 AND iade_durumu IS NOT NULL ORDER BY id', [k]);
    assert.deepEqual(kayit.map((r) => [r.iade_durumu, r.iade_nedeni, r.iade_sonucu]), [['saglam', null, null], ['asinmis', 'Normal aşınma', 'bileme'], ['kirik', 'Mandren çarpması', 'hurda']]);
  });

  test('K2: CNC takım değişimi önce istasyondaki bakiyeden düşer (raf 5, istasyona 1, değişim 1 -> raf 4, istasyon 0)', async () => {
    const k = await kart();
    await rafaKoy(k, '5');
    const t = await cikis(k, 1, { kisiId: null, istasyonId });
    assert.equal((await teslimAl('kisi-a', t, '1')).durum, 200);
    const ist = await istasyonKonumu();
    assert.equal(await bakiye(k, ist), 1);
    const r = await o().vt.tx((db) => cncTakimCikisi(db, kisiler.get('depo')!, { malzemeId: k, miktar: '1', aciklama: 'CNC kurulum: T3 değişti', istasyonId }));
    assert.equal(r.yeterli, true);
    assert.equal(await bakiye(k, ist), 0);
    assert.equal(await bakiye(k, rafKonumu), 4);
    // İstasyonda yoksa raftan düşer; ikisi toplamda yetmezse hiç düşmez.
    const r2 = await o().vt.tx((db) => cncTakimCikisi(db, kisiler.get('depo')!, { malzemeId: k, miktar: '1', aciklama: 'CNC', istasyonId }));
    assert.equal(r2.yeterli, true);
    assert.equal(await bakiye(k, rafKonumu), 3);
    assert.deepEqual(await o().vt.tx((db) => cncTakimCikisi(db, kisiler.get('depo')!, { malzemeId: k, miktar: '9', aciklama: 'CNC', istasyonId })), { yeterli: false, mevcut: '3' });
  });

  test('N1: istasyon bilinmeyen CNC değişimi başka tezgâhın bakiyesine dokunmaz, yalnız raftan düşer', async () => {
    const k = await kart();
    await rafaKoy(k, '3');
    const t = await cikis(k, 1, { kisiId: null, istasyonId });
    assert.equal((await teslimAl('kisi-a', t, '1')).durum, 200);
    const ist = await istasyonKonumu();
    const r = await o().vt.tx((db) => cncTakimCikisi(db, kisiler.get('depo')!, { malzemeId: k, miktar: '1', aciklama: 'CNC' }));
    assert.equal(r.yeterli, true);
    assert.equal(await bakiye(k, ist), 1, 'tezgâh bakiyesi yerinde');
    assert.equal(await bakiye(k, rafKonumu), 1);
  });

  test('çıkış yalnız takım kartıyla, iade yalnız kişi ya da istasyondaki takımla yapılır', async () => {
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('MLZ-', 0) ON CONFLICT (onek) DO NOTHING");
    const diger = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('mlz-s2', 'sarf', 'MLZ-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'mlz-s2', com: { ad: 'Takım olmayan kart', birim: 'adet' } }), kisiler.get('depo')],
    ))!.no;
    await rafaKoy(diger, '3');
    const c = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: diger, adet: 1, kisiId: kisiler.get('kisi-a')!, istasyonId: null, uretimEmriId: null, istekKimligi: randomUUID() });
    assert.equal(c.durum, 404, 'takım olmayan kart takımhane çıkışına girmez');
    assert.equal(await bakiye(diger, rafKonumu), 3);
    // Raf konumunda duran takım "iade" ile oradan alınmaz: iade yalnız kişi ya da istasyon konumundan başlar.
    const k = await kart();
    await rafaKoy(k, '2');
    const i = await istek('depo', 'POST', '/takimhane/iade', { kartKimlik: k, konumKimligi: rafKonumu, adet: 1, durum: 'saglam', neden: null, istekKimligi: randomUUID() });
    assert.equal(i.durum, 400, JSON.stringify(i.govde));
    assert.equal(await bakiye(k, rafKonumu), 2);
  });

  test('takımhane operatörü: görür, takım verir ve iade alır; özellik, başlangıç stoğu ve tanım yazamaz', async () => {
    const k = await kart();
    await rafaKoy(k, '4');
    assert.equal((await istek('takimci', 'GET', '/takimhane/ozet')).durum, 200);
    const c = await istek('takimci', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: kisiler.get('kisi-a')!, istasyonId: null, uretimEmriId: null, istekKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    // S2: operatör takım verir ve geri alır, ama genel stok.transfer taşımaz: işlem listesi yalnız takıma özgü işlemi içerir.
    const t = teslimCevabi.parse(c.govde).teslim;
    assert.equal((await teslimAl('kisi-a', t, '1')).durum, 200);
    const iade = await istek('takimci', 'POST', '/takimhane/iade', { kartKimlik: k, konumKimligi: await kisiKonumu('kisi-a'), adet: 1, durum: 'saglam', neden: null, istekKimligi: randomUUID() });
    assert.equal(iade.durum, 200, JSON.stringify(iade.govde));
    assert.equal(await bakiye(k, rafKonumu), 4, 'iade rafa döndü (mal kabul alanına düşmedi)');
    const rol = await o().sahip.tek<{ var: boolean; yok: boolean }>(
      "SELECT bool_or(ri.islem = 'takimhane.cikis-iade') AS var, NOT bool_or(ri.islem = 'stok.transfer') AS yok FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id WHERE r.kod = 'takimhane_operatoru'");
    assert.deepEqual(rol, { var: true, yok: true });
    assert.equal((await istek('takimci', 'POST', '/stok/sepet/teslim-et', {})).durum, 403);
    assert.equal((await istek('takimci', 'POST', '/stok/tasima', {})).durum, 403);
    assert.equal((await istek('takimci', 'POST', '/stok/teslimler/gonder', {})).durum, 403);
    assert.equal((await istek('takimci', 'POST', `/takimhane/takimlar/${k}/ozellik`, { sinif: 'freze', capMm: 1, kesiciSayisi: 1, isoKodu: null, malzemeGruplari: [], yenidenBilenir: false, izleme: 'adet' })).durum, 403);
    assert.equal((await istek('takimci', 'POST', '/takimhane/giris', { kartKimlik: k, konumKimligi: rafKonumu, adet: 1, istekKimligi: randomUUID() })).durum, 403);
    assert.equal((await istek('takimci', 'POST', `/takimhane/takimlar/${k}/kutuphane`, { kimlik: 'tm_x' })).durum, 403);
  });

  test('aynı gözde iki lot: emre bağlı çıkış lotlara bölünür, hiçbir parça emre refakat kartı açmaz (4177)', async () => {
    const k = await kart();
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1"))!.id;
    for (const no of ['TP-ORN-4177-A', 'TP-ORN-4177-B']) {
      const mk = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k, miktar: '1', parti: { tedarikciPartiNo: no, dokumNo: null, sertifikaNo: null } }] });
      assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
      assert.equal((await istek('depo', 'POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: kabul, hedefKonumId: rafKonumu, miktar: '1' })).durum, 200);
    }
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(DISTINCT parti_id)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar > 0', [k, rafKonumu]))!.n, 2, 'gözde iki lot');
    const emir = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-4177', 'Deneme parça', 5, $1, $2) RETURNING id", [istasyonId, kisiler.get('depo')]))!.id;
    assert.equal((await istek('depo', 'POST', `/takimhane/emirler/${String(emir)}/takimlar`, { satirlar: [{ cep: 'T1', kartKimlik: k, adet: 2 }] })).durum, 200);
    const h = await istek<{ hazirlik: { surum: number } | null }>('depo', 'POST', `/takimhane/emirler/${String(emir)}/hazirla`, {});
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const g = await istek('depo', 'POST', `/takimhane/emirler/${String(emir)}/tezgaha-gonder`, { surum: h.govde.hazirlik!.surum, istekKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(DISTINCT parti_id)::int AS n FROM stok_teslim WHERE uretim_emri_id = $1', [emir]))!.n, 2, 'çıkış iki lota bölündü');
    assert.equal(await refakatSayisi(emir), 0, 'bölünen çıkış refakat kartı açmaz');
  });

  test('emir takım listesi: yetmeyen takım eksik görünür, liste hazır olmaz; aynı cepte aynı takım iki kez yazılmaz', async () => {
    const k = await kart();
    await rafaKoy(k, '2');
    const emir = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-TKM', 'Deneme parça', 5, $1, $2) RETURNING id", [istasyonId, kisiler.get('depo')]))!.id;
    const yaz = (satirlar: unknown[]) => istek<{ hazir: boolean; satirlar: { cep: string; adet: number; durum: string; eksik: number }[] }>('depo', 'POST', `/takimhane/emirler/${emir}/takimlar`, { satirlar });
    assert.equal((await yaz([{ cep: 'T01', kartKimlik: k, adet: 1 }, { cep: 'T01', kartKimlik: k, adet: 2 }])).durum, 400);
    const y = await yaz([{ cep: 'T01', kartKimlik: k, adet: 3 }]);
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.equal(y.govde.hazir, false);
    assert.deepEqual(y.govde.satirlar.map((s) => [s.cep, s.durum, s.eksik]), [['T01', 'eksik', 1]]);
    const y2 = await yaz([{ cep: 'T01', kartKimlik: k, adet: 2 }]);
    assert.equal(y2.govde.hazir, true);
    assert.equal((await istek('depo', 'GET', `/takimhane/emirler/${emir}/takimlar`)).durum, 200);
  });

  test('Hazırla (4090-5): göz en doludan; eksikte hazırlanmaz; işaret bir kez; gönderim emre bağlı çıkış açar, bir kez; liste değişince gönderilmemiş işaret düşer', async () => {
    type Liste = { hazir: boolean; satirlar: { cep: string; durum: string; eksik: number; gozler: { kod: string; adet: number }[] }[];
      hazirlik: { hazirlayan: string | null; teslimEden: string | null; teslimEdildi: string | null; surum: number } | null };
    const a = await kart(); const b = await kart();
    await rafaKoy(a, '5');
    const goz2 = await bosGoz(`TKR-H${String(sira)}`);
    assert.equal((await istek('depo', 'POST', '/stok/tasima', { malzemeId: a, kaynakKonumId: rafKonumu, hedefKonumId: goz2, miktar: '4' })).durum, 200);
    await rafaKoy(b, '1');
    const emirAc = async () => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-HZR', 'Deneme parça', 5, $1, $2) RETURNING id", [istasyonId, kisiler.get('depo')]))!.id;
    const emir = await emirAc();
    const yaz = (e: number, satirlar: unknown[]) => istek<Liste>('depo', 'POST', `/takimhane/emirler/${String(e)}/takimlar`, { satirlar });
    const hazirla = (kim: string, e: number) => istek<Liste>(kim, 'POST', `/takimhane/emirler/${String(e)}/hazirla`, {});
    const gonder = (e: number, surum: number) => istek<Liste>('depo', 'POST', `/takimhane/emirler/${String(e)}/tezgaha-gonder`, { surum, istekKimligi: randomUUID() });
    const hazirlanacak = async () => (await istek<{ emirler: { id: number; kartlar: number[] }[] }>('takimci', 'GET', '/takimhane/hazirlanacaklar')).govde.emirler.find((x) => x.id === emir);

    const eksikli = await yaz(emir, [{ cep: 'T1', kartKimlik: a, adet: 3 }, { cep: 'T2', kartKimlik: a, adet: 2 }, { cep: 'T3', kartKimlik: b, adet: 2 }]);
    assert.equal(eksikli.durum, 200, JSON.stringify(eksikli.govde));
    // Aynı kart iki cepte: ikinci cep ilkinin aldığından kalanı alır (en dolu göz önce).
    assert.deepEqual(eksikli.govde.satirlar.map((x) => [x.cep, x.gozler.map((g) => `${g.kod}:${String(g.adet)}`).join(',')]),
      [['T1', `TKR-H${String(sira)}:3`], ['T2', `TKR-H${String(sira)}:1,TKR-1:1`], ['T3', 'TKR-1:1']]);
    assert.equal((await hazirla('depo', emir)).durum, 400);
    assert.equal(eksikli.govde.hazirlik, null);
    assert.deepEqual((await hazirlanacak())?.kartlar, [a, b].sort((x, y) => x - y));

    assert.equal((await yaz(emir, [{ cep: 'T1', kartKimlik: a, adet: 3 }, { cep: 'T2', kartKimlik: a, adet: 2 }, { cep: 'T3', kartKimlik: b, adet: 1 }])).durum, 200);
    // Sayfayı gören ama takım verme yetkisi olmayan hazırlayamaz ve gönderemez (403); satır açılmaz.
    await o().vt.tx(async (db) => {
      const rolId = (await db.tek<{ id: number }>("INSERT INTO rol (kod, ad, yerlesik, yonetici) VALUES ('tkm_okuyucu', 'Deneme okuyucu', false, false) RETURNING id"))!.id;
      await db.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.takimhane')", [rolId]);
      const id = await yoneticiOlustur(db, { ad: 'Deneme okuyucu', kullaniciAdi: 'okuyucu', parola: PAROLA });
      const kisi = await rolAta(db, kisiler.get('depo')!, id, rolId);
      for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, kisiler.get('depo')!, id, rol.id);
    });
    const og = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'okuyucu', parola: PAROLA } });
    assert.equal(og.statusCode, 200);
    cerez.set('okuyucu', String(og.headers['set-cookie']).split(';')[0] ?? '');
    assert.equal((await hazirla('okuyucu', emir)).durum, 403);
    assert.equal((await istek('okuyucu', 'POST', `/takimhane/emirler/${String(emir)}/tezgaha-gonder`, { surum: 1, istekKimligi: randomUUID() })).durum, 403);
    assert.equal((await istek('okuyucu', 'GET', '/takimhane/hazirlanacaklar')).durum, 200, 'sayfayı gören hazırlanacakları okur');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM takimhane_emir_hazirligi WHERE uretim_emri_id = $1', [emir]))!.n, 0);
    // Listesiz emir hazırlanmaz.
    assert.equal((await hazirla('depo', await emirAc())).durum, 400);
    // Hazırlanmamış emir gönderilmez; hiçbir çıkış açılmaz.
    assert.equal((await gonder(emir, 1)).durum, 400);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE uretim_emri_id = $1', [emir]))!.n, 0);
    const h = await hazirla('takimci', emir);
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.equal(h.govde.hazirlik?.hazirlayan, 'Deneme operatör');
    assert.equal(h.govde.hazirlik?.teslimEdildi, null);
    assert.equal((await hazirla('depo', emir)).durum, 409);

    assert.equal((await gonder(emir, h.govde.hazirlik!.surum + 1)).durum, 409);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE uretim_emri_id = $1', [emir]))!.n, 0, 'eski sürümle gönderim hiçbir çıkış bırakmaz');
    const g = await gonder(emir, h.govde.hazirlik!.surum);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.hazirlik?.teslimEden, 'Deneme depo');
    assert.notEqual(g.govde.hazirlik?.teslimEdildi, null);
    const teslimler = await o().vt.sorgu<{ m: number; k: number; h: number; miktar: string; durum: string }>(
      'SELECT malzeme_id AS m, kaynak_konum_id AS k, hedef_konum_id AS h, miktar::text, durum FROM stok_teslim WHERE uretim_emri_id = $1 ORDER BY malzeme_id, kaynak_konum_id', [emir]);
    const ist = await istasyonKonumu();
    assert.deepEqual(teslimler.map((t) => [t.m, t.k, t.h, Number(t.miktar), t.durum]),
      [[a, rafKonumu, ist, 1, 'yolda'], [a, goz2, ist, 4, 'yolda'], [b, rafKonumu, ist, 1, 'yolda']].sort((x, y) => (x[0] as number) - (y[0] as number) || (x[1] as number) - (y[1] as number)));
    assert.equal((await gonder(emir, g.govde.hazirlik!.surum)).durum, 409);
    assert.equal(await hazirlanacak(), undefined);
    // Takım parça malzemesi değildir: emre bağlı gönderim emre refakat kartı (lotlu ya da istisna) açmaz.
    assert.equal(await refakatSayisi(emir), 0, 'takım gönderimi refakat kartı açmaz');

    // Liste değişince gönderilmemiş işaret düşer; gönderilmiş kayıt kalır.
    const emir2 = await emirAc();
    await rafaKoy(b, '2');
    assert.equal((await yaz(emir2, [{ cep: 'T1', kartKimlik: b, adet: 1 }])).durum, 200);
    assert.equal((await hazirla('depo', emir2)).durum, 200);
    assert.equal((await yaz(emir2, [{ cep: 'T1', kartKimlik: b, adet: 2 }])).govde.hazirlik, null);
    assert.notEqual((await yaz(emir, [{ cep: 'T1', kartKimlik: a, adet: 1 }])).govde.hazirlik?.teslimEdildi, null);
    // Hazırlıktan sonra raftaki adet düşerse gönderim reddedilir ve hiçbir çıkış yazılmaz.
    const emir4 = await emirAc();
    const c = await kart();
    await rafaKoy(c, '2');
    assert.equal((await yaz(emir4, [{ cep: 'T1', kartKimlik: c, adet: 2 }])).durum, 200);
    const h4 = await hazirla('depo', emir4);
    assert.equal(h4.durum, 200, JSON.stringify(h4.govde));
    assert.equal((await istek('depo', 'POST', '/stok/tasima', { malzemeId: c, kaynakKonumId: rafKonumu, hedefKonumId: araAlan, miktar: '1' })).durum, 200);
    assert.equal((await gonder(emir4, h4.govde.hazirlik!.surum)).durum, 400);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE uretim_emri_id = $1', [emir4]))!.n, 0);
    // Kapanmış emir ne hazırlanır ne gönderilir; hazırlanacaklardan düşer.
    const listede = async (e: number) => (await istek<{ emirler: { id: number }[] }>('depo', 'GET', '/takimhane/hazirlanacaklar')).govde.emirler.some((x) => x.id === e);
    assert.equal(await listede(emir4), true);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [emir4]);
    assert.equal(await listede(emir4), false, 'iptal emir hazırlanacaklardan düşer');
    assert.equal((await hazirla('depo', emir4)).durum, 404);
    assert.equal((await gonder(emir4, h4.govde.hazirlik!.surum)).durum, 404);
    // Kısıt: gönderen ve gönderim zamanı birlikte yazılır; gönderim hazırlıktan önce olamaz.
    const emir3 = await emirAc();
    await assert.rejects(o().sahip.sorgu('INSERT INTO takimhane_emir_hazirligi (uretim_emri_id, hazirlayan_kisi_id, teslim_eden_kisi_id) VALUES ($1, $2, $2)', [emir3, kisiler.get('depo')]),
      /takimhane_emir_hazirligi_teslim_butun/);
    await assert.rejects(o().sahip.sorgu("INSERT INTO takimhane_emir_hazirligi (uretim_emri_id, hazirlayan_kisi_id, teslim_eden_kisi_id, teslim_edildi) VALUES ($1, $2, $2, now() - interval '1 hour')", [emir3, kisiler.get('depo')]),
      /takimhane_emir_hazirligi_sira/);
    await o().sahip.sorgu('INSERT INTO takimhane_emir_hazirligi (uretim_emri_id, hazirlayan_kisi_id, teslim_eden_kisi_id, teslim_edildi) VALUES ($1, $2, $2, now())', [emir3, kisiler.get('depo')]);
  });

  // ---- 3762: tek kütüphane, raf gözü, açılış ve kör sayım ---------------------------------------------------------------------------
  async function bagliKart(kimlik: string, durum = 'aktif'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SRF-K-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, cnc_kutuphane_kimligi)
       VALUES ($1, 'sarf', 'SRF-K-', $2, $3, $4, $5, $5, $6) RETURNING no`,
      [`srfk-${sira}`, sira, durum, JSON.stringify({ id: `srfk-${sira}`, com: { ad: `ORN kütüphane takımı ${sira}`, birim: 'adet' } }), kisiler.get('depo'), kimlik],
    ))!.no;
  }
  async function bosGoz(kod: string): Promise<number> {
    const depo = (await o().vt.tek<{ depo: number }>('SELECT depo_id AS depo FROM stok_konum WHERE id = $1', [rafKonumu]))!.depo;
    return (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad, bolme_no, kat_no) VALUES ($1, $2, 'raf_gozu', $2, 1, 1) RETURNING id", [depo, kod]))!.id;
  }
  type Giris = { tur: string; belgeNo: string | null; onayaGiden: number };
  const giris = (kim: string, kartKimlik: number, konumKimligi: number, adet: number) =>
    istek<Giris>(kim, 'POST', '/takimhane/giris', { kartKimlik, konumKimligi, adet, istekKimligi: randomUUID() });

  describe('4958: emir yalnız kendi tezgâhındaki ve gerçekten rafta duran takımı sayar', () => {
    type Satir = { cep: string; durum: string; eksik: number; gozler: { kod: string; adet: number }[]; baskaYerde: { yer: string; adet: number }[] };
    type Liste = { hazir: boolean; satirlar: Satir[]; hazirlik: { teslimEdildi: string | null; surum: number } | null };
    let baskaIstasyon = 0;
    const emirAc = async (istasyon: number, satirlar: [cep: string, kart: number, adet: number][]): Promise<number> => {
      const e = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-ORN-4958', 'Deneme parça', 5, $1, $2) RETURNING id", [istasyon, kisiler.get('depo')]))!.id;
      const y = await istek('depo', 'POST', `/takimhane/emirler/${String(e)}/takimlar`, { satirlar: satirlar.map(([cep, kartKimlik, adet]) => ({ cep, kartKimlik, adet })) });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
      return e;
    };
    const oku = async (e: number): Promise<Liste> => (await istek<Liste>('depo', 'GET', `/takimhane/emirler/${String(e)}/takimlar`)).govde;
    const ozet = async (e: number) => (await oku(e)).satirlar.map((x) => [x.cep, x.durum, x.eksik, x.gozler.reduce((t, g) => t + g.adet, 0)]);
    const hazirla = (e: number) => istek<Liste>('depo', 'POST', `/takimhane/emirler/${String(e)}/hazirla`, {});
    const gonder = (e: number, surum: number) => istek<Liste>('depo', 'POST', `/takimhane/emirler/${String(e)}/tezgaha-gonder`, { surum, istekKimligi: randomUUID() });
    const yoldakiler = (k: number) => o().vt.sorgu<{ id: number; surum: number }>("SELECT id, surum FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'yolda' ORDER BY id", [k]);

    before(async () => {
      baskaIstasyon = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) SELECT 'TKM-IST2', 'Deneme tezgâhı 2', is_merkezi_id, true FROM istasyon WHERE id = $1 RETURNING id", [istasyonId]))!.id;
      await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT depo_id, 'IST-TKM2', 'istasyon', 'Deneme tezgâhı 2', $1 FROM stok_konum WHERE istasyon_id = $2", [baskaIstasyon, istasyonId]);
    });

    test('başka istasyonda duran takım bu emre eksiktir ve yeri yazılır; o istasyonun emrinde tezgâhtadır', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      const t = await cikis(k, 1, { kisiId: null, istasyonId: baskaIstasyon });
      assert.equal((await teslimAl('kisi-a', t, '1')).durum, 200);
      const bu = await emirAc(istasyonId, [['T1', k, 1]]);
      const oteki = await emirAc(baskaIstasyon, [['T1', k, 1]]);
      const l = await oku(bu);
      assert.equal(l.hazir, false);
      assert.deepEqual(l.satirlar.map((x) => [x.durum, x.eksik, x.baskaYerde.map((b) => b.adet)]), [['eksik', 1, [1]]]);
      assert.match(l.satirlar[0]!.baskaYerde[0]!.yer, /Deneme tezgâhı 2/);
      assert.equal((await hazirla(bu)).durum, 400);
      assert.deepEqual(await ozet(oteki), [['T1', 'tezgahta', 0, 0]]);
      assert.deepEqual((await oku(oteki)).satirlar[0]!.baskaYerde, []);
      // Hepsi tezgâhtaysa toplanacak bir şey yoktur; boş hazırlık açılmaz.
      assert.equal((await hazirla(oteki)).durum, 400);
      assert.equal((await oku(oteki)).hazirlik, null);
    });

    test('verilip alınmamış takım rafta görünmez: kendi istasyonuna yolda, başka emre eksik; alınınca tezgâhta, iptal edilince yine rafta', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      const bu = await emirAc(istasyonId, [['T1', k, 1]]);
      const oteki = await emirAc(baskaIstasyon, [['T1', k, 1]]);
      assert.deepEqual(await ozet(bu), [['T1', 'rafta', 0, 1]]);
      const ilk = await cikis(k, 1, { kisiId: null, istasyonId });
      assert.equal(await bakiye(k, rafKonumu), 1, 'alınana dek bakiye rafta kalır');
      assert.deepEqual(await ozet(bu), [['T1', 'yolda', 0, 0]]);
      assert.deepEqual(await ozet(oteki), [['T1', 'eksik', 1, 0]]);
      assert.equal((await istek('depo', 'POST', `/stok/teslimler/${String(ilk.id)}/iptal-et`, { surum: ilk.surum })).durum, 200);
      assert.deepEqual(await ozet(oteki), [['T1', 'rafta', 0, 1]]);
      const ikinci = await cikis(k, 1, { kisiId: null, istasyonId });
      assert.equal((await teslimAl('kisi-a', ikinci, '1')).durum, 200);
      assert.deepEqual(await ozet(bu), [['T1', 'tezgahta', 0, 0]]);
      assert.deepEqual(await ozet(oteki), [['T1', 'eksik', 1, 0]]);
    });

    test('tezgâhtaki tek takım iki cebe birden sayılmaz; bir kısmı tezgâhtaysa yalnız kalanı gönderilir', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      assert.equal((await teslimAl('kisi-a', await cikis(k, 1, { kisiId: null, istasyonId }), '1')).durum, 200);
      const ikiCep = await emirAc(istasyonId, [['T1', k, 1], ['T2', k, 1]]);
      assert.deepEqual(await ozet(ikiCep), [['T1', 'tezgahta', 0, 0], ['T2', 'eksik', 1, 0]]);
      await rafaKoy(k, '5');
      const kismi = await emirAc(istasyonId, [['T1', k, 3]]);
      assert.deepEqual(await ozet(kismi), [['T1', 'rafta', 0, 2]]);
      const h = await hazirla(kismi);
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      assert.equal((await gonder(kismi, h.govde.hazirlik!.surum)).durum, 200);
      assert.equal((await o().vt.tek<{ m: number }>("SELECT sum(miktar)::int AS m FROM stok_teslim WHERE uretim_emri_id = $1", [kismi]))!.m, 2);
    });

    test('gönderilen çıkış iptal edilince set yeniden hazırlanıp gönderilir; başka emir için yolda olan takım bu emre sayılmaz', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      const e = await emirAc(istasyonId, [['T1', k, 1]]);
      const h = await hazirla(e);
      const g = await gonder(e, h.govde.hazirlik!.surum);
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.deepEqual(await ozet(e), [['T1', 'yolda', 0, 0]]);
      assert.equal((await hazirla(e)).durum, 400, 'hepsi yoldayken yeni tur açılmaz');
      const komsu = await emirAc(istasyonId, [['T1', k, 1]]);
      assert.deepEqual(await ozet(komsu), [['T1', 'eksik', 1, 0]], 'aynı istasyondaki öteki emir');
      const [t] = await yoldakiler(k);
      assert.equal((await istek('depo', 'POST', `/stok/teslimler/${String(t!.id)}/iptal-et`, { surum: t!.surum })).durum, 200);
      const h2 = await hazirla(e);
      assert.equal(h2.durum, 200, JSON.stringify(h2.govde));
      assert.equal(h2.govde.hazirlik!.teslimEdildi, null);
      assert.equal((await hazirla(e)).durum, 409);
      assert.equal((await gonder(e, g.govde.hazirlik!.surum)).durum, 409, 'ilk turun sürümü geçmez');
      assert.equal((await gonder(e, h2.govde.hazirlik!.surum)).durum, 200);
      assert.equal((await yoldakiler(k)).length, 1);
    });

    test('kararı bekleyen ya da reddedilen raf adedi toplanmaz; hepsi elden verildiyse boş gönderim reddedilir', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      const e = await emirAc(istasyonId, [['T1', k, 1]]);
      for (const durum of ['karar_bekliyor', 'red']) {
        await o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $2 WHERE malzeme_id = $1', [k, durum]);
        assert.deepEqual(await ozet(e), [['T1', 'eksik', 1, 0]], durum);
      }
      await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'serbest' WHERE malzeme_id = $1", [k]);
      const h = await hazirla(e);
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      await cikis(k, 1, { kisiId: null, istasyonId });
      assert.equal((await gonder(e, h.govde.hazirlik!.surum)).durum, 400);
      assert.equal((await oku(e)).hazirlik!.teslimEdildi, null, 'boş gönderim gönderildi yazmaz');
    });

    test('raftaki tek takım için iki emir aynı anda gönderilirse yalnız biri gider', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      const emirler = [await emirAc(istasyonId, [['T1', k, 1]]), await emirAc(baskaIstasyon, [['T1', k, 1]])];
      const surumler: number[] = [];
      for (const e of emirler) { const h = await hazirla(e); assert.equal(h.durum, 200, JSON.stringify(h.govde)); surumler.push(h.govde.hazirlik!.surum); }
      const sonuc = await Promise.all(emirler.map((e, i) => gonder(e, surumler[i]!)));
      assert.deepEqual(sonuc.map((x) => x.durum).sort((a, b) => a - b), [200, 400], JSON.stringify(sonuc.map((x) => x.govde)));
      assert.equal((await yoldakiler(k)).length, 1);
      const kaybeden = emirler[sonuc.findIndex((x) => x.durum === 400)]!;
      assert.equal((await oku(kaybeden)).hazirlik?.teslimEdildi, null, 'gidemeyen emir gönderildi görünmez');
    });

    const istasyonunKonumu = async (id: number) => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [id]))!.id;
    const yolaCikar = async (k: number, kaynak: number, hedef: number, emirId: number | null) => {
      sira += 1;
      await o().sahip.sorgu(
        `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, uretim_emri_id) VALUES ($1, $1, $2, 1, $3, $4, $5, $6)`,
        [`ORN-4968-${String(sira)}`, k, kaynak, hedef, kisiler.get('depo'), emirId]);
    };

    test('4968: istasyondan istasyona yoldaki takım tek yerde sayılır; başka istasyona ya da başka emir için yoldaki yer yazılır', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      assert.equal((await teslimAl('kisi-a', await cikis(k, 1, { kisiId: null, istasyonId }), '1')).durum, 200);
      const cikan = await emirAc(istasyonId, [['T1', k, 1]]);
      // Reddedilmiş takımın yola çıkması sağlam olanı eksiltmez.
      await yolaCikar(k, await istasyonunKonumu(istasyonId), await istasyonunKonumu(baskaIstasyon), null);
      await o().sahip.sorgu("UPDATE stok_teslim SET kalite_durumu = 'red' WHERE malzeme_id = $1 AND durum = 'yolda'", [k]);
      assert.deepEqual(await ozet(cikan), [['T1', 'tezgahta', 0, 0]]);
      await o().sahip.sorgu("DELETE FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'yolda'", [k]);
      const alan = await emirAc(baskaIstasyon, [['T1', k, 1]]);
      const komsu = await emirAc(baskaIstasyon, [['T1', k, 1]]);
      const [bu, oteki] = [await istasyonunKonumu(istasyonId), await istasyonunKonumu(baskaIstasyon)];
      await yolaCikar(k, bu, oteki, alan);
      assert.deepEqual(await ozet(cikan), [['T1', 'eksik', 1, 0]], 'çıktığı istasyonda artık sayılmaz');
      assert.deepEqual(await ozet(alan), [['T1', 'yolda', 0, 0]]);
      const yerler = async (e: number) => (await oku(e)).satirlar[0]!.baskaYerde;
      assert.deepEqual(await yerler(cikan), [{ yer: 'Deneme tezgâhı 2 (yolda)', adet: 1 }]);
      assert.deepEqual(await yerler(komsu), [{ yer: 'Deneme tezgâhı 2 (başka emir için yolda)', adet: 1 }]);
      assert.deepEqual(await yerler(alan), []);
    });

    test('4968: raftan toplanacak takımı kalmayan emir Envanter düğmesine girmez, aynı kartı bekleyen sonraki emir girer', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      assert.equal((await teslimAl('kisi-a', await cikis(k, 1, { kisiId: null, istasyonId }), '1')).durum, 200);
      await rafaKoy(k, '1');
      const tezgahta = await emirAc(istasyonId, [['T1', k, 1]]);
      const sonraki = await emirAc(baskaIstasyon, [['T1', k, 1]]);
      const listede = async () => (await istek<{ emirler: { id: number; kartlar: number[] }[] }>('depo', 'GET', '/takimhane/hazirlanacaklar')).govde.emirler.filter((x) => x.kartlar.includes(k)).map((x) => x.id);
      assert.deepEqual(await listede(), [sonraki]);
      const h = await hazirla(sonraki);
      assert.deepEqual(await listede(), [sonraki], 'hazırlanmış ama gönderilmemiş emir kalır');
      assert.equal((await gonder(sonraki, h.govde.hazirlik!.surum)).durum, 200);
      assert.deepEqual(await listede(), []);
      assert.deepEqual(await ozet(tezgahta), [['T1', 'tezgahta', 0, 0]]);
    });

    const listeDurumu = async (e: number) => (await istek<{ emirler: { id: number; durum: string }[] }>('depo', 'GET', '/takimhane/emirler')).govde.emirler.find((x) => x.id === e)?.durum;

    test('4968: gönderildikten sonra listesi büyüyen emir yeniden "toplanacak" olur', async () => {
      const [ilk, sonradan] = [await kart(), await kart()];
      await rafaKoy(ilk, '1');
      await rafaKoy(sonradan, '1');
      const e = await emirAc(istasyonId, [['T1', ilk, 1]]);
      const h = await hazirla(e);
      assert.equal(await listeDurumu(e), 'hazirlandi');
      assert.equal((await gonder(e, h.govde.hazirlik!.surum)).durum, 200);
      assert.equal(await listeDurumu(e), 'yolda');
      const y = await istek('depo', 'POST', `/takimhane/emirler/${String(e)}/takimlar`, { satirlar: [{ cep: 'T1', kartKimlik: ilk, adet: 1 }, { cep: 'T2', kartKimlik: sonradan, adet: 1 }] });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
      assert.equal(await listeDurumu(e), 'toplanacak');
    });

    test('4968: istasyonda kararı bekleyen ve rafa dönmek üzere yola çıkan takım tezgâhta sayılmaz', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      assert.equal((await teslimAl('kisi-a', await cikis(k, 1, { kisiId: null, istasyonId }), '1')).durum, 200);
      const e = await emirAc(istasyonId, [['T1', k, 1]]);
      const kalite = (durum: string) => o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $2 WHERE malzeme_id = $1', [k, durum]);
      await kalite('karar_bekliyor');
      assert.deepEqual(await ozet(e), [['T1', 'eksik', 1, 0]], 'kararı bekleyen');
      await kalite('serbest');
      assert.deepEqual(await ozet(e), [['T1', 'tezgahta', 0, 0]]);
      await yolaCikar(k, await istasyonunKonumu(istasyonId), rafKonumu, null);
      assert.deepEqual(await ozet(e), [['T1', 'eksik', 1, 0]], 'rafa dönen');
    });

    test('4968: gönderim sürerken basılan "Hazırlandı" bitmesini bekler, giden seti yeniden hazırlandı yazmaz', async () => {
      const k = await kart();
      await rafaKoy(k, '1');
      const e = await emirAc(istasyonId, [['T1', k, 1]]);
      assert.equal((await hazirla(e)).durum, 200);
      let ikinci: ReturnType<typeof hazirla> | null = null;
      await o().sahip.tx(async (db) => {
        await db.sorgu('UPDATE takimhane_emir_hazirligi SET teslim_eden_kisi_id = $2, teslim_edildi = now(), surum = surum + 1 WHERE uretim_emri_id = $1', [e, kisiler.get('depo')]);
        ikinci = hazirla(e);
        // İkinci istek kilitte bekleyene kadar gönderim bitmez.
        for (let i = 0; i < 200; i += 1) {
          if ((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n > 0) break;
          await new Promise((c) => { setTimeout(c, 25); });
        }
        await db.sorgu(
          `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, uretim_emri_id)
           VALUES ('ORN-4968-K', 'ORN-4968-K', $1, 1, $2, $3, $4, $5)`, [k, rafKonumu, await istasyonunKonumu(istasyonId), kisiler.get('depo'), e]);
      });
      assert.equal((await ikinci!).durum, 400);
      assert.notEqual((await oku(e)).hazirlik!.teslimEdildi, null);
    });

    test('4968: emir listesi durumu ve eksik cepleri yazar, planda önce başlayan üstte; sayfayı gören okur, görmeyen 403 alır', async () => {
      const [dolu, bos] = [await kart(), await kart()];
      await rafaKoy(dolu, '9');
      const [listesiz, eksik, hazir, toplanacak] = [
        await emirAc(istasyonId, []), await emirAc(istasyonId, [['T1', dolu, 1], ['T7', bos, 1]]), await emirAc(istasyonId, [['T1', dolu, 1]]), await emirAc(istasyonId, [['T1', dolu, 1]]),
      ];
      assert.equal((await hazirla(hazir)).durum, 200);
      const tip = (await o().sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
      const isEmri = async (e: number, no: number) => (await o().sahip.tek<{ id: number }>(
        'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $2 * 10, $3, $4, $5) RETURNING id', [e, no, tip, `OP${String(no)}0`, istasyonId]))!.id;
      const plan = new Map([[await isEmri(toplanacak, 1), '2026-12-02T08:00:00Z'], [await isEmri(eksik, 1), '2026-12-03T08:00:00Z'], [await isEmri(eksik, 2), '2026-12-01T08:00:00+03:00'], [await isEmri(eksik, 3), '2026-12-04T08:00:00Z']]);
      canliPlanOkuyucusu(async (_db, idler) => idler.flatMap((i) => { const b = plan.get(i); return b === undefined ? [] : [{ isEmriId: i, baslangic: b, bitis: '2026-12-09T08:00:00Z' }]; }));
      try {
        type Ozet = { id: number; istasyon: string; baslangic: string | null; durum: string; takim: number; eksikCepler: string[] };
        const c = await istek<{ emirler: Ozet[] }>('okuyucu', 'GET', '/takimhane/emirler');
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const benim = c.govde.emirler.filter((x) => [listesiz, eksik, hazir, toplanacak].includes(x.id));
        assert.deepEqual(benim.map((x) => [x.id, x.durum, x.takim, x.eksikCepler, x.baslangic]), [
          [eksik, 'eksik', 2, ['T7'], '2026-12-01T08:00:00+03:00'], [toplanacak, 'toplanacak', 1, [], '2026-12-02T08:00:00Z'],
          [listesiz, 'liste-yok', 0, [], null], [hazir, 'hazirlandi', 1, [], null],
        ]);
      } finally { canliPlanOkuyucusu(null); }
      await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'sayfa.takimhane' AND rol_id = (SELECT id FROM rol WHERE kod = 'tkm_okuyucu')");
      assert.equal((await istek('okuyucu', 'GET', '/takimhane/emirler')).durum, 403);
    });
  });

  test('3762: kütüphaneye bağlı kart TKM kodu olmadan da takım listesindedir; gözleri ve kütüphane kimliği gelir', async () => {
    const k = await bagliKart('ORN_tm_10');
    const goz = await bosGoz('ORN-TH-L1');
    assert.equal((await giris('depo', k, goz, 4)).durum, 200);
    const l = await istek<{ takimlar: { kartKimlik: number; kutuphaneKimligi: string | null; kartDurumu: string; gozler: { kod: string; adet: number }[]; konumlar: { raf: number | null } }[] }>('depo', 'GET', '/takimhane/takimlar');
    const t = l.govde.takimlar.find((x) => x.kartKimlik === k);
    assert.ok(t, 'bağlı kart listede');
    assert.equal(t.kutuphaneKimligi, 'ORN_tm_10');
    assert.equal(t.kartDurumu, 'aktif');
    assert.deepEqual(t.gozler.map((g) => [g.kod, g.adet]), [['ORN-TH-L1', 4]]);
    assert.equal(t.konumlar.raf, 4);
  });

  test('3762: boş göz açılıştır (başlangıç belgesi), dolu göz kör sayımdır; tür sunucuda gözden belirlenir', async () => {
    const k = await bagliKart('ORN_tm_11');
    const goz = await bosGoz('ORN-TH-L2');
    const a = await giris('depo', k, goz, 6);
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    assert.equal(a.govde.tur, 'acilis');
    assert.ok(a.govde.belgeNo);
    assert.equal(await bakiye(k, goz), 6);
    const belge = await o().vt.tek<{ tur: string }>('SELECT tur FROM stok_mal_kabul WHERE no = $1', [a.govde.belgeNo]);
    assert.equal(belge?.tur, 'baslangic');
    const s = await giris('depo', k, goz, 5);
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    assert.equal(s.govde.tur, 'sayim');
    assert.equal(s.govde.belgeNo, null);
    assert.ok(s.govde.onayaGiden > 0 || (await bakiye(k, goz)) === 5, 'fark ya onayda ya da yazıldı');
  });

  // İstekler üst üste binerse ikincisi kilitte bekler ve 409 alır; binmezse göz dolu görünür ve kör sayıma gider. İki sonuç da doğrudur;
  // ölçü, gözde tek açılışın kalmasıdır (tek başlangıç belgesi, bakiye bir kat).
  test('3762: aynı boş göze aynı anda iki açılış gelirse yalnız biri açılış olur, öteki reddedilir ya da sayıma gider', async () => {
    const k = await bagliKart('ORN_tm_20');
    const goz = await bosGoz('ORN-TH-L8');
    const sonuc = await Promise.all([giris('depo', k, goz, 3), giris('depo', k, goz, 3)]);
    const ozet = sonuc.map((r) => (r.durum === 200 ? r.govde.tur : String(r.durum))).sort();
    assert.ok(['409|acilis', 'acilis|sayim'].includes(ozet.join('|')), JSON.stringify(sonuc.map((r) => [r.durum, r.govde])));
    assert.equal(await bakiye(k, goz), 3);
    const belge = await o().vt.tek<{ n: number }>(
      `SELECT count(DISTINCT s.mal_kabul_id)::int AS n FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id AND m.tur = 'baslangic'
        WHERE s.malzeme_id = $1 AND s.konum_id = $2`, [k, goz]);
    assert.equal(belge?.n, 1);
  });

  test('3762: yalnız sayım yetkisi olan boş göze açılış yazamaz (403), dolu gözü sayabilir', async () => {
    const k = await bagliKart('ORN_tm_21');
    const bos = await bosGoz('ORN-TH-L9');
    const dolu = await bosGoz('ORN-TH-L10');
    assert.equal((await giris('depo', k, dolu, 2)).durum, 200);
    await o().vt.tx(async (db) => {
      const rolId = (await db.tek<{ id: number }>("INSERT INTO rol (kod, ad, yerlesik, yonetici) VALUES ('tkm_sayimci', 'Deneme sayımcı', false, false) RETURNING id"))!.id;
      for (const islem of ['sayfa.takimhane', 'sayfa.stok', 'stok.sayim']) await db.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rolId, islem]);
      const id = await yoneticiOlustur(db, { ad: 'Deneme sayımcı', kullaniciAdi: 'sayimci', parola: PAROLA });
      const kisi = await rolAta(db, kisiler.get('depo')!, id, rolId);
      for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, kisiler.get('depo')!, id, rol.id);
    });
    const g = await app!.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'sayimci', parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerez.set('sayimci', String(g.headers['set-cookie']).split(';')[0] ?? '');
    assert.equal((await giris('sayimci', k, bos, 1)).durum, 403);
    assert.equal(await bakiye(k, bos), 0);
    const s = await giris('sayimci', k, dolu, 2);
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    assert.equal(s.govde.tur, 'sayim');
  });

  test('3762: aktif olmayan karta, raf gözü olmayan yere ve açılışta sıfır adede giriş yapılmaz', async () => {
    const onayda = await bagliKart('ORN_tm_12', 'onayda');
    const goz = await bosGoz('ORN-TH-L3');
    assert.equal((await giris('depo', onayda, goz, 1)).durum, 400);
    const k = await bagliKart('ORN_tm_13');
    assert.equal((await giris('depo', k, araAlan, 1)).durum, 400);
    assert.equal((await giris('depo', k, goz, 0)).durum, 400);
  });

  test('3762: toplu giriş satır satır denetlenir; engel varken hiçbir şey yazılmaz, engelsizde açılış ve sayım birlikte yazılır', async () => {
    const k1 = await bagliKart('ORN_tm_14');
    const k2 = await bagliKart('ORN_tm_15');
    const g1 = await bosGoz('ORN-TH-L4');
    assert.equal((await giris('depo', k2, g1, 2)).durum, 200);
    const satirlar = [
      { sira: 2, kartKimlik: k1, gozKodu: 'orn-th-l4', adet: 3 },
      { sira: 3, kartKimlik: k2, gozKodu: 'ORN-TH-L4', adet: 2 },
      { sira: 4, kartKimlik: k1, gozKodu: 'ORN-TH-YOK', adet: 1 },
    ];
    const ozet = 'a'.repeat(64);
    const d = await istek<{ satirlar: { sira: number; tur: string | null; hata: string | null }[]; yazildi: boolean }>('depo', 'POST', '/takimhane/toplu', { satirlar, dosyaOzeti: ozet, dosyaAdi: 'ornek-acilis.xlsx' });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(d.govde.yazildi, false);
    assert.deepEqual(d.govde.satirlar.map((s) => [s.sira, s.tur, s.hata !== null]), [[2, 'acilis', false], [3, 'sayim', false], [4, null, true]]);
    assert.equal(await bakiye(k1, g1), 0, 'engel varken açılış yazılmadı');
    const y = await istek<{ yazildi: boolean; belgeNo: string | null; sayim: number }>('depo', 'POST', '/takimhane/toplu', { satirlar: satirlar.slice(0, 2), dosyaOzeti: ozet, dosyaAdi: 'ornek-acilis.xlsx' });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.equal(y.govde.yazildi, true);
    assert.ok(y.govde.belgeNo);
    assert.equal(y.govde.sayim, 1);
    assert.equal(await bakiye(k1, g1), 3);
  });

  test('4815: dört göz açıkken onay yetkilisinin takım sayımı tek ve toplu girişte onaya gider; bekleyen farkı olan göz toplu ön denetimde yazar', async () => {
    const sahip = o().sahip;
    const mudur = await o().vt.tx(async (db) => {
      const rolId = (await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'"))!.id;
      const id = await yoneticiOlustur(db, { ad: 'Deneme müdür', kullaniciAdi: 'mudur4815', parola: PAROLA });
      const kisi = await rolAta(db, kisiler.get('depo')!, id, rolId);
      for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, kisiler.get('depo')!, id, rol.id);
      return id;
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'mudur4815', parola: PAROLA } });
    cerez.set('mudur', String(g.headers['set-cookie']).split(';')[0] ?? '');
    const depo = (await o().vt.tek<{ depo: number; esik: string }>('SELECT d.id AS depo, d.sayim_esik_yuzde::text AS esik FROM stok_konum k JOIN stok_depo d ON d.id = k.depo_id WHERE k.id = $1', [rafKonumu]))!;
    const dortGoz = (acik: boolean) => sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.sayim-dort-goz', $1::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [JSON.stringify(acik), mudur]);
    const bekleyen = async (k: number) => (await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_sayim_farki WHERE malzeme_id = $1 AND durum = 'bekliyor'", [k]))!.n;
    type Toplu = { satirlar: { sira: number; tur: string | null; hata: string | null }[]; yazildi: boolean; belgeNo: string | null; sayim: number; onayaGiden: number };
    const toplu = async (kim: string, satirlar: { sira: number; kartKimlik: number; gozKodu: string; adet: number }[], ozet: string, yol = '/takimhane/toplu') => {
      const c = await istek<Toplu>(kim, 'POST', yol, yol.endsWith('denetle') ? { satirlar } : { satirlar, dosyaOzeti: ozet.repeat(64), dosyaAdi: 'ornek-sayim.xlsx' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    await sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = 100 WHERE id = $1', [depo.depo]);
    await dortGoz(true);
    try {
      const [k1, k2, k3] = [await bagliKart('ORN_tm_4815a'), await bagliKart('ORN_tm_4815b'), await bagliKart('ORN_tm_4815c')];
      const goz = await bosGoz('ORN-TH-4815');
      // Açılış fark değildir: müdürün boş göze girişi yine hemen yazılır.
      for (const k of [k1, k2]) assert.deepEqual([(await giris('mudur', k, goz, 10)).govde.tur, await bakiye(k, goz)], ['acilis', 10]);
      const tek = await giris('mudur', k1, goz, 9);
      assert.deepEqual([tek.durum, tek.govde.tur, tek.govde.onayaGiden, await bakiye(k1, goz)], [200, 'sayim', 1, 10]);

      const satirlar = [
        { sira: 2, kartKimlik: k3, gozKodu: 'ORN-TH-4815', adet: 4 },
        { sira: 3, kartKimlik: k2, gozKodu: 'ORN-TH-4815', adet: 9 },
        { sira: 4, kartKimlik: k1, gozKodu: 'ORN-TH-4815', adet: 10 },
      ];
      // k1'in farkı bekliyor: adet sisteme eşit olsa da satır engellidir ve dosyadan hiçbir şey yazılmaz.
      const on = await toplu('mudur', satirlar, 'b', '/takimhane/toplu/denetle');
      assert.deepEqual(on.satirlar.map((s) => [s.sira, s.tur, s.hata]), [[2, 'acilis', null], [3, 'sayim', null], [4, 'sayim', 'Gözün önceki sayımı onay bekliyor.']]);
      assert.equal((await toplu('mudur', satirlar, 'b')).yazildi, false);
      assert.deepEqual([await bakiye(k3, goz), await bekleyen(k2)], [0, 0]);

      const y = await toplu('mudur', satirlar.slice(0, 2), 'b');
      assert.deepEqual([y.yazildi, y.sayim, y.onayaGiden, y.belgeNo !== null], [true, 1, 1, true]);
      assert.deepEqual([await bakiye(k3, goz), await bakiye(k2, goz), await bekleyen(k2)], [4, 10, 1]);

      // Karara bağlanan fark engel değildir: göz yeniden sayılır.
      const f = (await o().vt.tek<{ id: number; surum: number }>("SELECT id, surum FROM stok_sayim_farki WHERE malzeme_id = $1 AND durum = 'bekliyor'", [k1]))!;
      await dortGoz(false);
      assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: f.surum, neden: 'Yeniden say' })).durum, 200);
      assert.equal((await toplu('mudur', satirlar.slice(2), 'd', '/takimhane/toplu/denetle')).satirlar[0]!.hata, null);

      // Dört göz kapalı: aynı müdürün eşik içi farkı yazılır, cevap onaya giden göstermez.
      const kapali = await toplu('mudur', [{ sira: 2, kartKimlik: k3, gozKodu: 'ORN-TH-4815', adet: 3 }], 'c');
      assert.deepEqual([kapali.yazildi, kapali.sayim, kapali.onayaGiden, await bakiye(k3, goz)], [true, 1, 0, 3]);
    } finally {
      await dortGoz(false);
      await sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = $2 WHERE id = $1', [depo.depo, depo.esik]);
    }
  });

  test('3762: çıkış seçilen raf gözünden yapılır; takımın olmadığı göz seçilemez', async () => {
    const k = await bagliKart('ORN_tm_16');
    const ga = await bosGoz('ORN-TH-L5');
    const gb = await bosGoz('ORN-TH-L6');
    assert.equal((await giris('depo', k, ga, 5)).durum, 200);
    assert.equal((await giris('depo', k, gb, 1)).durum, 200);
    const c = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: kisiler.get('kisi-a'), istasyonId: null, uretimEmriId: null, konumKimligi: gb, istekKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await teslimAl('kisi-a', teslimCevabi.parse(c.govde).teslim, '1')).durum, 200);
    assert.equal(await bakiye(k, gb), 0, 'seçilen gözden çıktı');
    assert.equal(await bakiye(k, ga), 5);
    const bos = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: kisiler.get('kisi-a'), istasyonId: null, uretimEmriId: null, konumKimligi: rafKonumu, istekKimligi: randomUUID() });
    assert.equal(bos.durum, 400);
  });

  test('3762: kartı olmayan kütüphane kalemine kesici takım kartı açılır; onay akışına uyar, kod SF-TKM- olur, aynı kaleme ikinci kart açılmaz', async () => {
    type Acilan = { kartKimlik: number; stokKodu: string; onayDurumu: string };
    const govde = { kimlik: 'ORN_tm_30', ad: 'Deneme freze Ø10', takimTuru: 'Parmak freze', isoKodu: 'ORN-ISO-1', capMm: 10 };
    assert.equal((await istek('takimci', 'POST', '/takimhane/kutuphane/kart-ac', govde)).durum, 403);
    const a = await istek<Acilan>('depo', 'POST', '/takimhane/kutuphane/kart-ac', govde);
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    assert.match(a.govde.stokKodu, /^SF-TKM-\d+$/);
    const kart = await o().vt.tek<{ durum: string; kimlik: string | null; kat: string; tur: string }>(
      `SELECT onay_durumu AS durum, cnc_kutuphane_kimligi AS kimlik, kayit->'g'->>'kat' AS kat, kayit->'g'->>'tur' AS tur, kayit->'g'->>'cap' AS cap
         FROM malzeme_katalog_karti WHERE no = $1`, [a.govde.kartKimlik]);
    assert.deepEqual(kart, { durum: a.govde.onayDurumu, kimlik: 'ORN_tm_30', kat: 'takim', tur: 'Parmak freze', cap: '10' });
    const l = await istek<{ takimlar: { kartKimlik: number; kutuphaneKimligi: string | null }[] }>('depo', 'GET', '/takimhane/takimlar');
    assert.equal(l.govde.takimlar.find((t) => t.kartKimlik === a.govde.kartKimlik)?.kutuphaneKimligi, 'ORN_tm_30');
    assert.equal((await istek('depo', 'POST', '/takimhane/kutuphane/kart-ac', { ...govde, ad: 'Deneme freze ikinci' })).durum, 409);
    // İptal edilen kartın bağı yeni karta geçer: kalem listede yine kartsızdır, yeniden kart açılır.
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'iptal' WHERE no = $1", [a.govde.kartKimlik]);
    const yeniden = await istek<Acilan>('depo', 'POST', '/takimhane/kutuphane/kart-ac', { ...govde, isoKodu: 'ORN-ISO-1B' });
    assert.equal(yeniden.durum, 200, JSON.stringify(yeniden.govde));
    assert.equal((await o().vt.tek<{ k: string | null }>('SELECT cnc_kutuphane_kimligi AS k FROM malzeme_katalog_karti WHERE no = $1', [a.govde.kartKimlik]))?.k, null);
    // Aynı tür ve kod, başka çap: ayrı kart.
    assert.equal((await istek('depo', 'POST', '/takimhane/kutuphane/kart-ac', { ...govde, kimlik: 'ORN_tm_35', ad: 'Deneme freze Ø12', capMm: 12 })).durum, 200);
    assert.equal((await istek('depo', 'POST', '/takimhane/kutuphane/kart-ac', { ...govde, kimlik: 'ORN_tm_31', takimTuru: ' ' })).durum, 400);
  });

  test('3762: onay akışı kapalıyken açılan kart aktiftir ve hemen açılış girilir; açıkken onaydadır, açılış onaydan sonra', async () => {
    const onayAkisi = (acik: boolean) => o().sahip.sorgu(`INSERT INTO malzeme_katalog_ayari (anahtar, deger, guncelleyen_kisi_id) VALUES ('genel', jsonb_build_object('onayAkisi', $1::boolean), $2)
      ON CONFLICT (anahtar) DO UPDATE SET deger = malzeme_katalog_ayari.deger || jsonb_build_object('onayAkisi', $1::boolean)`, [acik, kisiler.get('depo')]);
    const ac = (kimlik: string, isoKodu: string | null = `ORN-${kimlik}`) => istek<{ kartKimlik: number; onayDurumu: string }>('depo', 'POST', '/takimhane/kutuphane/kart-ac',
      { kimlik, ad: `Deneme matkap ${kimlik}`, takimTuru: 'Matkap', isoKodu, capMm: null });
    await onayAkisi(true);
    const onayda = await ac('ORN_tm_33');
    assert.equal(onayda.govde.onayDurumu, 'onayda');
    // Kart kimliği Malzemeler'in kuralıyla tür ve özelliklerden kurulur: aynı türde ayırt eden kod yoksa aynı kart sayılır.
    assert.equal((await ac('ORN_tm_34', 'ORN-ORN_tm_33')).durum, 409);
    assert.equal((await giris('depo', onayda.govde.kartKimlik, await bosGoz('ORN-TH-L12'), 2)).durum, 400);
    await onayAkisi(false);
    try {
      const aktif = await ac('ORN_tm_32');
      assert.equal(aktif.durum, 200, JSON.stringify(aktif.govde));
      assert.equal(aktif.govde.onayDurumu, 'aktif');
      assert.equal((await giris('depo', aktif.govde.kartKimlik, await bosGoz('ORN-TH-L11'), 2)).durum, 200);
    } finally {
      await onayAkisi(true);
    }
  });

  test('3762: eski TKM kartı kütüphane kalemine bağlanır; bağlı kalem ikinci karta bağlanmaz; göz seçici adet vermeden dolu ya da boş der', async () => {
    const eski = await kart();
    const yeni = await bagliKart('ORN_tm_17');
    assert.equal((await istek('depo', 'POST', `/takimhane/takimlar/${eski}/kutuphane`, { kimlik: 'ORN_tm_17' })).durum, 400);
    const b = await istek('depo', 'POST', `/takimhane/takimlar/${eski}/kutuphane`, { kimlik: 'ORN_tm_18' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal((await istek('depo', 'POST', `/takimhane/takimlar/${eski}/kutuphane`, { kimlik: 'ORN_tm_19' })).durum, 400);
    const goz = await bosGoz('ORN-TH-L7');
    assert.equal((await giris('depo', yeni, goz, 2)).durum, 200);
    const r = await istek<{ gozler: { kod: string; dolu: boolean }[] }>('depo', 'GET', `/takimhane/raf-gozleri?q=ORN-TH-L&kart=${yeni}`);
    assert.equal(r.durum, 200);
    assert.equal(r.govde.gozler.some((g) => 'adet' in g), false);
    assert.equal(r.govde.gozler.find((g) => g.kod === 'ORN-TH-L7')?.dolu, true);
    assert.equal(r.govde.gozler.find((g) => g.kod === 'ORN-TH-L1')?.dolu, false);
  });

  // ---- 3651 aparat: ayırma yazılmaz, canlı plan penceresi ile rotadaki istekten türetilir ------------------------------------------
  describe('aparat ayırma (3651)', () => {
    const pencere = new Map<number, { baslangic: string; bitis: string }>();
    interface EmirAp { emirId: number; isEmriId: number }
    let operasyonTipi = 0;
    async function aparatKarti(): Promise<number> {
      sira += 1;
      await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('APR-', 0) ON CONFLICT (onek) DO NOTHING");
      return (await o().sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($1, 'demirbas', 'APR-', $2, 'aktif', $3, $4, $4) RETURNING no`,
        [`apr-${sira}`, sira, JSON.stringify({ id: `apr-${sira}`, com: { ad: `ORN-Aparat ${sira}`, birim: 'adet' } }), kisiler.get('depo')]))!.no;
    }
    async function emirAc(kart: number, adet: number, bas: string, bit: string): Promise<EmirAp> {
      operasyonTipi ||= (await o().sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
      sira += 1;
      const emirId = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ($1, 'ORN-Parça', 5, $2, $3, 'planli') RETURNING id", [`P-APR-${sira}`, istasyonId, kisiler.get('depo')]))!.id;
      const isEmriId = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, 1, 10, $2, 'OP10', $3) RETURNING id", [emirId, operasyonTipi, istasyonId]))!.id;
      await o().sahip.sorgu("INSERT INTO rota_is_emri_ekipmani (is_emri_id, sira, tur, malzeme_id, adet, asama) VALUES ($1, 1, 'aparat', $2, $3, 'isleme')", [isEmriId, kart, adet]);
      if (bas !== '') pencere.set(isEmriId, { baslangic: bas, bitis: bit });
      return { emirId, isEmriId };
    }
    type Cevap = { satirlar: { kartKimlik: number; konumlar: Record<string, number | null>; ayrilan: number; serbest: number; bekleyenIade: number }[]; karsilastirma: { kartKimlik: number; durum: string; kartPlanToplami: number; stokta: number }[] };
    type EmirCevap = { hazir: boolean; satirlar: { durum: string; eksik: number; disarida: number; konum: string | null }[] };
    const apr = async (): Promise<Cevap> => { const r = await istek<Cevap>('depo', 'GET', '/takimhane/aparat'); assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
    const emirApr = async (id: number): Promise<EmirCevap> => { const r = await istek<EmirCevap>('depo', 'GET', `/takimhane/emirler/${id}/aparat`); assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };

    test('örtüşen iki emir rafı paylaşır, sonraki eksik görünür; plan işi kaldırınca ayırma kalkar; ayrık pencere eksik göstermez', async () => {
      canliPlanOkuyucusu(async (_db, idler) => idler.flatMap((i) => { const p = pencere.get(i); return p === undefined ? [] : [{ isEmriId: i, ...p }]; }));
      const k = await aparatKarti();
      await rafaKoy(k, '3');
      await o().sahip.sorgu("INSERT INTO istasyonlar_aparat_kapasitesi (aparat_karti_id, istasyon_id, adet, degistiren_kisi_id) VALUES ($1, $2, 2, $3)", [k, istasyonId, kisiler.get('depo')]);
      const a = await emirAc(k, 2, '2026-11-26T08:00:00Z', '2026-11-26T14:00:00Z');
      const b = await emirAc(k, 2, '2026-11-26T10:00:00Z', '2026-11-26T16:00:00Z');
      const c1 = await apr();
      const s = c1.satirlar.find((x) => x.kartKimlik === k)!;
      assert.deepEqual([s.konumlar.raf, s.ayrilan, s.serbest], [3, 3, 0]);
      assert.deepEqual(c1.karsilastirma.filter((x) => x.kartKimlik === k).map((x) => [x.durum, x.kartPlanToplami, x.stokta]), [['uyumlu', 2, 3]]);
      assert.deepEqual((await emirApr(a.emirId)).satirlar.map((x) => [x.durum, x.eksik]), [['ayrildi', 0]]);
      const eb = await emirApr(b.emirId);
      assert.deepEqual(eb.satirlar.map((x) => [x.durum, x.eksik]), [['eksik', 1]]);
      assert.equal(eb.hazir, false);
      // Plan B'yi kaldırır: ayırma kalkar, emir plan bekler.
      pencere.delete(b.isEmriId);
      const bekleyen = await emirApr(b.emirId);
      assert.deepEqual(bekleyen.satirlar.map((x) => x.durum), ['plan-bekliyor']);
      assert.equal(bekleyen.hazir, false, 'plan yerleştirmemiş emir aparat hazır sayılmaz');
      assert.equal((await apr()).satirlar.find((x) => x.kartKimlik === k)!.ayrilan, 2);
      // Plan B'yi A'dan sonraya kaydırır: pencereler ayrık, aynı adetler yeniden kullanılır.
      pencere.set(b.isEmriId, { baslangic: '2026-11-26T14:00:00Z', bitis: '2026-11-26T18:00:00Z' });
      assert.deepEqual((await emirApr(b.emirId)).satirlar.map((x) => x.durum), ['ayrildi']);
    });
    test('aparat çıkışı emre bağlıdır: tezgâhta görünür, rafı düşer; iade emre yazılır ve emrin dışarıdaki adedini düşürür; kırık iade neden ister', async () => {
      canliPlanOkuyucusu(async (_db, idler) => idler.flatMap((i) => { const p = pencere.get(i); return p === undefined ? [] : [{ isEmriId: i, ...p }]; }));
      const k = await aparatKarti();
      await rafaKoy(k, '3');
      const a = await emirAc(k, 2, '2026-11-27T08:00:00Z', '2026-11-27T14:00:00Z');
      const r = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 2, kisiId: null, istasyonId, uretimEmriId: a.emirId, istekKimligi: randomUUID() });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.deepEqual((await emirApr(a.emirId)).satirlar.map((x) => [x.durum, x.disarida]), [['yolda', 0]]);
      assert.equal((await teslimAl('kisi-a', teslimCevabi.parse(r.govde).teslim, '2')).durum, 200);
      const e = await emirApr(a.emirId);
      assert.deepEqual(e.satirlar.map((x) => [x.durum, x.disarida]), [['tezgahta', 2]]);
      assert.equal(e.hazir, true);
      const s1 = (await apr()).satirlar.find((x) => x.kartKimlik === k)!;
      assert.deepEqual([s1.konumlar.raf, s1.konumlar.tezgah, s1.ayrilan], [1, 2, 0]);
      const ist = await istasyonKonumu();
      const iade = (govde: Record<string, unknown>) => istek('depo', 'POST', '/takimhane/iade', { kartKimlik: k, konumKimligi: ist, istekKimligi: randomUUID(), neden: null, ...govde });
      assert.equal((await iade({ adet: 1, durum: 'kirik' })).durum, 400, 'kırık iade nedensiz olmaz');
      assert.equal((await iade({ adet: 1, durum: 'kirik', neden: 'ORN-neden', sonuc: 'hurda' })).durum, 200);
      assert.equal(await bakiye(k, hurdaKonumu), 1);
      assert.deepEqual((await emirApr(a.emirId)).satirlar.map((x) => [x.durum, x.disarida, x.eksik]), [['ayrildi', 1, 0]], 'iade emre yazıldı: dışarıdaki adet düştü, kalan yeniden ayrıldı');
      assert.equal((await iade({ adet: 1, durum: 'saglam' })).durum, 200);
      assert.deepEqual((await emirApr(a.emirId)).satirlar.map((x) => [x.durum, x.disarida]), [['ayrildi', 0]], 'saglam iade rafa döndü: raf 2, emir 2 ister');
      assert.equal((await apr()).satirlar.find((x) => x.kartKimlik === k)!.bekleyenIade, 0);
      assert.equal(await refakatSayisi(a.emirId), 0, 'aparat çıkışı ve iadesi emre refakat kartı açmaz');
    });

    test('plan ertelendi: aparat plan saatinden bir günden fazla önce çıktıysa işaretlenir, yakın pencerede işaretlenmez', async () => {
      canliPlanOkuyucusu(async (_db, idler) => idler.flatMap((i) => { const p = pencere.get(i); return p === undefined ? [] : [{ isEmriId: i, ...p }]; }));
      const sonra = (saat: number) => new Date(Date.now() + saat * 3_600_000).toISOString();
      const k = await aparatKarti();
      await rafaKoy(k, '2');
      const yakin = await emirAc(k, 1, sonra(2), sonra(6));
      const uzak = await emirAc(k, 1, sonra(72), sonra(76));
      for (const e of [yakin, uzak]) {
        const r = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: null, istasyonId, uretimEmriId: e.emirId, istekKimligi: randomUUID() });
        assert.equal(r.durum, 200, JSON.stringify(r.govde));
        assert.equal((await teslimAl('kisi-a', teslimCevabi.parse(r.govde).teslim, '1')).durum, 200);
      }
      const planKaydi = async (id: number) => ((await istek<{ satirlar: { planKaydi: boolean }[] }>('depo', 'GET', `/takimhane/emirler/${id}/aparat`)).govde.satirlar.map((x) => x.planKaydi));
      assert.deepEqual(await planKaydi(yakin.emirId), [false]);
      assert.deepEqual(await planKaydi(uzak.emirId), [true]);
    });

    test('ölçü aleti kartı: emrin istediği tür ve geçerli alet durumu; stok konusu değildir', async () => {
      canliPlanOkuyucusu(async () => []);
      const kk = await aparatKarti();
      const a = await emirAc(kk, 1, '', '');
      const tur = (await o().sahip.tek<{ id: number }>("INSERT INTO olcu_aleti_turu (ad) VALUES ('ORN-Mastar') RETURNING id"))!.id;
      await o().sahip.sorgu("INSERT INTO rota_is_emri_ekipmani (is_emri_id, sira, tur, alet_turu_id) VALUES ($1, 2, 'olcu_aleti', $2)", [a.isEmriId, tur]);
      const oku = async () => (await istek<{ olcuAletleri: { turKimlik: number; ad: string; gecerli: boolean | null }[] }>('depo', 'GET', `/takimhane/emirler/${a.emirId}/aparat`)).govde.olcuAletleri;
      assert.deepEqual(await oku(), [{ turKimlik: tur, ad: 'ORN-Mastar', gecerli: null }], 'türde alet kaydı yok');
      await o().sahip.sorgu("INSERT INTO olcu_aleti (no, tur_id, ad) VALUES ('ORN-MST-1', $1, 'ORN-Mastar 1')", [tur]);
      assert.deepEqual((await oku()).map((x) => x.gecerli), [false], 'alet var, kalibrasyon kaydı yok');
    });

    test('teslimdekiler aparatı da taşır; aparat olmayan kart çıkış ve iadede bulunamaz', async () => {
      const k = await aparatKarti();
      await rafaKoy(k, '1');
      const t = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: null, istasyonId, uretimEmriId: null, istekKimligi: randomUUID() });
      assert.equal(t.durum, 404, 'rotada ve kapasitede yok, kişide de durmuyor: aparat kümesinde değil');
      await o().sahip.sorgu("INSERT INTO istasyonlar_aparat_kapasitesi (aparat_karti_id, istasyon_id, adet, degistiren_kisi_id) VALUES ($1, $2, 1, $3)", [k, istasyonId, kisiler.get('depo')]);
      const t2 = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: null, istasyonId, uretimEmriId: null, istekKimligi: randomUUID() });
      assert.equal(t2.durum, 200, JSON.stringify(t2.govde));
      assert.equal((await teslimAl('kisi-a', teslimCevabi.parse(t2.govde).teslim, '1')).durum, 200);
      const d = (await istek<{ teslimler: { kartKimlik: number; adet: number }[] }>('depo', 'GET', '/takimhane/teslimdekiler')).govde.teslimler.filter((x) => x.kartKimlik === k);
      assert.deepEqual(d.map((x) => x.adet), [1]);
      // Kapasite satırı silinse de kişide/tezgâhta duran aparatın iadesi alınır.
      await o().sahip.sorgu('DELETE FROM istasyonlar_aparat_kapasitesi WHERE aparat_karti_id = $1', [k]);
      const ist = await istasyonKonumu();
      assert.equal((await istek('depo', 'POST', '/takimhane/iade', { kartKimlik: k, konumKimligi: ist, adet: 1, durum: 'saglam', neden: null, istekKimligi: randomUUID() })).durum, 200);
    });

    test('teslimdekiler emre bağlı çıkışın emirlerini sırayla yazar; emir bitince ya da iptalde kapandı; iade edilen emir satırdan düşer; emirsiz çıkış boş liste (4090 Yerleşim)', async () => {
      canliPlanOkuyucusu(async (_db, idler) => idler.flatMap((i) => { const p = pencere.get(i); return p === undefined ? [] : [{ isEmriId: i, ...p }]; }));
      const k = await aparatKarti();
      await rafaKoy(k, '4');
      // Kapasite satırı aparatı kümede tutar: emirler kapanıp hepsi iade edildikten sonra emirsiz çıkış yazılabilsin.
      await o().sahip.sorgu('INSERT INTO istasyonlar_aparat_kapasitesi (aparat_karti_id, istasyon_id, adet, degistiren_kisi_id) VALUES ($1, $2, 2, $3)', [k, istasyonId, kisiler.get('depo')]);
      const a = await emirAc(k, 1, '2026-11-28T08:00:00Z', '2026-11-28T14:00:00Z');
      const b = await emirAc(k, 1, '2026-11-28T15:00:00Z', '2026-11-28T18:00:00Z');
      const emreCikis = async (emirId: number | null): Promise<void> => {
        const r = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: null, istasyonId, uretimEmriId: emirId, istekKimligi: randomUUID() });
        assert.equal(r.durum, 200, JSON.stringify(r.govde));
        assert.equal((await teslimAl('kisi-a', teslimCevabi.parse(r.govde).teslim, '1')).durum, 200);
      };
      // İkinci emir önce çıkar: liste emir kimliğine göre sıralıdır, çıkış sırasına göre değil.
      await emreCikis(b.emirId);
      await emreCikis(a.emirId);
      type T = { kartKimlik: number; alanTuru: string; emirler: { id: number; no: string; kapandi: boolean }[] };
      const oku = async (): Promise<T[]> => (await istek<{ teslimler: T[] }>('depo', 'GET', '/takimhane/teslimdekiler')).govde.teslimler.filter((x) => x.kartKimlik === k);
      const no = async (id: number): Promise<string> => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
      assert.deepEqual((await oku()).map((x) => [x.alanTuru, x.emirler]), [['istasyon', [{ id: a.emirId, no: await no(a.emirId), kapandi: false }, { id: b.emirId, no: await no(b.emirId), kapandi: false }]]]);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now() - interval '2 hours', bitis = now(), saglam_adet = 5 WHERE id = $1", [a.emirId]);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [b.emirId]);
      assert.deepEqual((await oku()).map((x) => x.emirler.map((e) => [e.id, e.kapandi])), [[[a.emirId, true], [b.emirId, true]]], 'emir bitti ya da iptal: kapandı');
      // İade edilen emir konumda kalan başka takımın satırına geçmez.
      const ist = await istasyonKonumu();
      assert.equal((await istek('depo', 'POST', '/takimhane/iade', { kartKimlik: k, konumKimligi: ist, adet: 2, durum: 'saglam', neden: null, istekKimligi: randomUUID() })).durum, 200);
      await emreCikis(null);
      assert.deepEqual((await oku()).map((x) => [x.alanTuru, x.emirler]), [['istasyon', []]], 'iade edilen emir düşer; emirsiz çıkış boş liste');
      // Kabul edilmemiş teslim konuma girmiş sayılmaz: C kabul edildi, D yolda; satır yalnız C'yi taşır.
      const c = await emirAc(k, 1, '2026-11-29T08:00:00Z', '2026-11-29T12:00:00Z');
      const d = await emirAc(k, 1, '2026-11-29T13:00:00Z', '2026-11-29T16:00:00Z');
      await emreCikis(c.emirId);
      const yolda = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: null, istasyonId, uretimEmriId: d.emirId, istekKimligi: randomUUID() });
      assert.equal(yolda.durum, 200, JSON.stringify(yolda.govde));
      assert.deepEqual((await oku()).map((x) => x.emirler.map((e) => e.id)), [[c.emirId]], 'yoldaki teslimin emri satıra yazılmaz');
    });

    test('4968 K22: emre bağlı aparat bakıma ayrılınca emrin dışarıdaki adedi düşer, bakım bekler; rafa alınınca serbest adet artar', async () => {
      canliPlanOkuyucusu(async (_db, idler) => idler.flatMap((i) => { const p = pencere.get(i); return p === undefined ? [] : [{ isEmriId: i, ...p }]; }));
      const k = await aparatKarti();
      await rafaKoy(k, '1');
      const a = await emirAc(k, 1, '2026-12-20T08:00:00Z', '2026-12-20T14:00:00Z');
      const c = await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 1, kisiId: null, istasyonId, uretimEmriId: a.emirId, istekKimligi: randomUUID() });
      assert.equal((await teslimAl('kisi-a', teslimCevabi.parse(c.govde).teslim, '1')).durum, 200);
      assert.equal((await istek('depo', 'POST', '/takimhane/iade', {
        kartKimlik: k, konumKimligi: await istasyonKonumu(), adet: 1, durum: 'asinmis', neden: 'Normal aşınma', sonuc: 'bileme', istekKimligi: randomUUID(),
      })).durum, 200);
      assert.deepEqual((await emirApr(a.emirId)).satirlar.map((x) => [x.durum, x.disarida]), [['eksik', 0]]);
      const s1 = (await apr()).satirlar.find((x) => x.kartKimlik === k)! as Cevap['satirlar'][number] & { tasinabilir: { konumKimligi: number; yer: string; adet: number }[] };
      assert.deepEqual([s1.konumlar['bekler'], s1.serbest, s1.tasinabilir.map((t) => [t.yer, t.adet])], [1, 0, [['bekler', 1]]]);
      assert.equal((await istek('depo', 'POST', '/takimhane/tasima', { kartKimlik: k, konumKimligi: s1.tasinabilir[0]!.konumKimligi, adet: 1, hedef: 'raf', istekKimligi: randomUUID() })).durum, 200);
      pencere.delete(a.isEmriId);
      assert.equal((await apr()).satirlar.find((x) => x.kartKimlik === k)!.serbest, 1);
    });

    test('yazma ucu yoktur: ayırma plandan türetilir', async () => {
      assert.equal((await istek('depo', 'POST', '/takimhane/aparat', {})).durum, 404);
    });
  });

  describe('4968: kritik uyarısı raftaki adede bakar; aşınan takım bileme yolundan döner', () => {
    type Satir = {
      kartKimlik: number; toplam: number; kullanilabilir: number; saglam: number; kritikSeviye: number | null;
      konumlar: Record<string, number | null>; tasinabilir: { konumKimligi: number; yer: string; adet: number }[];
    };
    const satir = async (k: number): Promise<Satir> => (await istek<{ takimlar: Satir[] }>('depo', 'GET', '/takimhane/takimlar')).govde.takimlar.find((t) => t.kartKimlik === k)!;
    const ozetSayilari = async (): Promise<{ kritik: number; sifir: number; esiksiz: number }> => {
      const { kritik, sifir, esiksiz } = (await istek<{ kritik: number; sifir: number; esiksiz: number }>('depo', 'GET', '/takimhane/ozet')).govde;
      return { kritik, sifir, esiksiz };
    };
    const esikYaz = (k: number, n: number) => o().sahip.sorgu(
      'INSERT INTO stok_malzeme_ayari (malzeme_id, kritik_seviye) VALUES ($1, $2) ON CONFLICT (malzeme_id) DO UPDATE SET kritik_seviye = $2', [k, n]);
    const tezgahaVer = async (k: number, adet: number): Promise<void> => {
      const t = await cikis(k, adet, { kisiId: null, istasyonId });
      assert.equal((await teslimAl('kisi-a', t, String(adet))).durum, 200);
    };
    const iade = async (k: number, adet: number, g: Record<string, unknown> = {}, kim = 'depo') => istek(kim, 'POST', '/takimhane/iade', {
      kartKimlik: k, konumKimligi: await istasyonKonumu(), adet, durum: 'asinmis', neden: 'Normal aşınma', sonuc: 'bileme', istekKimligi: randomUUID(), ...g,
    });
    const tasi = async (k: number, yer: string, hedef: string, adet: number, g: Record<string, unknown> = {}, kim = 'depo') => istek<{ mesaj?: string }>(kim, 'POST', '/takimhane/tasima', {
      kartKimlik: k, konumKimligi: await turKonumu(yer), adet, hedef, istekKimligi: randomUUID(), ...g,
    });
    // Takım tezgâha verilir, aşınıp döner: `adet` kadarı bileme bekler.
    const bilemeBekleyen = async (adet: number): Promise<number> => {
      const k = await kart();
      await rafaKoy(k, String(adet));
      await tezgahaVer(k, adet);
      assert.equal((await iade(k, adet)).durum, 200);
      return k;
    };

    test('K1, K5: rafı boş, beşi tezgâhta olan takım eşikliyse kritiktir, eşiksizse eşiksiz kalır', async () => {
      const k = await kart();
      await rafaKoy(k, '5');
      await tezgahaVer(k, 5);
      const once = await ozetSayilari();
      await esikYaz(k, 4);
      const s = await satir(k);
      assert.deepEqual([s.kullanilabilir, s.saglam, s.toplam, s.kritikSeviye], [0, 5, 5, 4]);
      assert.deepEqual(await ozetSayilari(), { ...once, kritik: once.kritik + 1, esiksiz: once.esiksiz - 1 });
    });

    test('K2, K3: karantinadaki ve gönderilip alınmamış adet kullanılabilir sayılmaz; gönderim iptal edilince geri gelir', async () => {
      const k = await kart();
      await rafaKoy(k, '5');
      await esikYaz(k, 4);
      const once = await ozetSayilari();
      const t = await cikis(k, 2, { kisiId: null, istasyonId });
      assert.deepEqual([(await satir(k)).kullanilabilir, (await satir(k)).saglam], [3, 5]);
      assert.equal((await ozetSayilari()).kritik, once.kritik + 1);
      assert.equal((await istek('depo', 'POST', `/stok/teslimler/${t.id}/iptal-et`, { surum: t.surum })).durum, 200);
      assert.deepEqual(await ozetSayilari(), once);
      await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'red' WHERE malzeme_id = $1", [k]);
      assert.deepEqual([(await satir(k)).kullanilabilir, (await satir(k)).saglam, (await satir(k)).toplam], [0, 0, 5], 'rafta yalnız red varsa sağlam adet yoktur');
      assert.equal((await ozetSayilari()).sifir, once.sifir + 1);
    });

    test('raftaki son adetler yoldayken takım yok sayılmaz, kritiktir', async () => {
      const k = await kart();
      await rafaKoy(k, '2');
      await esikYaz(k, 1);
      const once = await ozetSayilari();
      await cikis(k, 2, { kisiId: null, istasyonId });
      assert.deepEqual([(await satir(k)).kullanilabilir, (await satir(k)).saglam], [0, 2]);
      assert.deepEqual(await ozetSayilari(), { ...once, kritik: once.kritik + 1 });
    });

    test('K4, K7, K11: bilenecek takım kendi yerinde bekler, bilemeye gider, rafa dönünce uyarı kalkar', async () => {
      const k = await kart();
      await rafaKoy(k, '3');
      await esikYaz(k, 1);
      await tezgahaVer(k, 3);
      const once = await ozetSayilari();
      assert.equal((await iade(k, 3)).durum, 200);
      assert.equal(await bakiye(k, araAlan), 0);
      let s = await satir(k);
      assert.deepEqual([s.konumlar['bekler'], s.saglam, s.toplam], [3, 0, 3]);
      assert.deepEqual(s.tasinabilir.map((t) => [t.yer, t.adet]), [['bekler', 3]]);
      assert.deepEqual(await ozetSayilari(), { ...once, kritik: once.kritik - 1, sifir: once.sifir + 1 });
      assert.equal((await tasi(k, 'bileme_bekler', 'bileme', 2)).durum, 200);
      s = await satir(k);
      assert.deepEqual([s.konumlar['bekler'], s.konumlar['bileme'], s.saglam], [1, 2, 0]);
      assert.equal((await tasi(k, 'bilemede', 'raf', 2)).durum, 200);
      s = await satir(k);
      assert.deepEqual([s.konumlar['raf'], s.kullanilabilir, s.saglam, s.konumlar['bileme']], [2, 2, 2, null]);
      assert.deepEqual(await ozetSayilari(), { ...once, kritik: once.kritik - 1 });
    });

    test('K9, K24: aynı takım üç iadede ayrı sonuçlarla döner; aynı istek farklı sonuçla gelirse ilk kayıt değişmez', async () => {
      const k = await kart();
      await rafaKoy(k, '5');
      await tezgahaVer(k, 5);
      assert.equal((await iade(k, 1, { durum: 'saglam', neden: null, sonuc: null })).durum, 200);
      assert.equal((await iade(k, 1, { sonuc: 'hurda' })).durum, 200);
      const ayni = randomUUID();
      assert.equal((await iade(k, 3, { durum: 'kirik', neden: 'Çarpma', istekKimligi: ayni })).durum, 200);
      assert.equal((await iade(k, 3, { durum: 'asinmis', neden: 'Başka', sonuc: 'hurda', istekKimligi: ayni })).durum, 200, 'tekrar ilk kaydı döndürür');
      assert.deepEqual([await bakiye(k, rafKonumu), await bakiye(k, await turKonumu('bileme_bekler')), await bakiye(k, hurdaKonumu)], [1, 3, 1]);
      const r = await istek<{ hareketler: { iade: { durum: string; neden: string | null; sonuc: string | null } | null }[] }>('depo', 'GET', `/takimhane/takimlar/${String(k)}/gecmis`);
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.deepEqual(r.govde.hareketler.flatMap((h) => (h.iade === null ? [] : [[h.iade.durum, h.iade.neden, h.iade.sonuc]])),
        [['kirik', 'Çarpma', 'bileme'], ['asinmis', 'Normal aşınma', 'hurda'], ['saglam', null, null]]);
    });

    test('K17: sonucu yazılmamış eski iade geçmişte boş sonuçla okunur; ara alanda kalan eski takım da taşınır', async () => {
      const k = await kart();
      await rafaKoy(k, '2');
      const t = await istek('depo', 'POST', '/stok/teslimler/gonder', {
        malzemeId: k, miktar: '2', statuId: null, kaynak: { konumId: rafKonumu }, hedef: { konumId: araAlan }, birak: true, kaynakKimligi: `eski-${randomUUID()}`,
      });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      await o().sahip.sorgu("UPDATE stok_teslim SET iade_durumu = 'asinmis' WHERE id = $1", [teslimCevabi.parse(t.govde).teslim.id]);
      const r = await istek<{ hareketler: { iade: unknown }[] }>('depo', 'GET', `/takimhane/takimlar/${String(k)}/gecmis`);
      assert.deepEqual(r.govde.hareketler[0]!.iade, { durum: 'asinmis', neden: null, sonuc: null });
      assert.equal((await istek('depo', 'POST', '/takimhane/tasima', { kartKimlik: k, konumKimligi: araAlan, adet: 2, hedef: 'bekler', istekKimligi: randomUUID() })).durum, 200);
      assert.deepEqual([(await satir(k)).konumlar['ara'], (await satir(k)).konumlar['bekler']], [null, 2]);
    });

    test('K20: yanlış hurda seçimi ters yöne taşımayla döner; Stok\'un kendi hurdası bu yoldan çıkmaz', async () => {
      const k = await bilemeBekleyen(2);
      await rafaKoy(k, '3');
      assert.equal((await istek('depo', 'POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: rafKonumu, hedefKonumId: hurdaKonumu, miktar: '3' })).durum, 200);
      assert.deepEqual((await satir(k)).tasinabilir.map((t) => t.yer), ['bekler'], 'Stok hurdaya attıysa Takımhane geri alamaz');
      assert.equal((await tasi(k, 'hurda', 'raf', 1)).durum, 400);
      assert.equal((await tasi(k, 'bileme_bekler', 'hurda', 2)).durum, 200);
      assert.deepEqual((await satir(k)).tasinabilir.map((t) => [t.yer, t.adet]), [['hurda', 2]]);
      assert.equal((await tasi(k, 'hurda', 'bekler', 3)).durum, 400, 'gönderdiğinden fazlası dönmez');
      let ikinci: ReturnType<typeof tasi> | null = null;
      const depocu: Kullanici = { id: kisiler.get('depo')!, ad: 'ORN Depocu', islemler: ['takimhane.cikis-iade'] };
      await o().vt.tx(async (db) => {
        await takimTasi(db, depocu, { malzemeId: k, konumId: hurdaKonumu, adet: 2, hedef: 'bileme_bekler', hedefKonumId: null, kaynakKimligi: `tkm:tasi:${randomUUID()}` });
        ikinci = tasi(k, 'hurda', 'raf', 2);
        // İlk dönüş yazılmış ama bitmemişken ikincisi kilitte bekler.
        for (let i = 0; i < 200; i += 1) {
          if ((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n > 0) break;
          await new Promise((c) => { setTimeout(c, 25); });
        }
      });
      // Neden de denetlenir: sıraya girmese Stok'un bakiye kilidi onu başka iletiyle, rastlantıyla durdururdu.
      const sonuc = await ikinci!;
      assert.deepEqual([sonuc.durum, sonuc.govde.mesaj], [400, 'Bu yerde taşınacak takım yok.'], 'aynı anda iki dönüş sınırı aşmaz');
      assert.equal(await bakiye(k, hurdaKonumu), 3);
      assert.deepEqual((await satir(k)).tasinabilir.filter((t) => t.yer === 'hurda'), []);
    });

    test('K12: olandan fazla, sıfır, kesirli ve aynı yere taşıma reddedilir; aynı istek tek kayıt olur', async () => {
      const k = await bilemeBekleyen(2);
      for (const adet of [0, 1.5, 3]) assert.equal((await tasi(k, 'bileme_bekler', 'bileme', adet)).durum, 400, String(adet));
      const yerinde = await tasi(k, 'bileme_bekler', 'bekler', 1);
      assert.deepEqual([yerinde.durum, yerinde.govde.mesaj], [400, 'Takım zaten bu yerde.']);
      const ayni = randomUUID();
      assert.equal((await tasi(k, 'bileme_bekler', 'bileme', 1, { istekKimligi: ayni })).durum, 200);
      assert.equal((await tasi(k, 'bileme_bekler', 'bileme', 1, { istekKimligi: ayni })).durum, 200);
      assert.deepEqual([(await satir(k)).konumlar['bekler'], (await satir(k)).konumlar['bileme']], [1, 1]);
    });

    test('K16: rafı bilinmeyen takım bilemeden dönerken göz sorulur; seçilen yer raf gözü değilse reddedilir', async () => {
      const k = await kart();
      const kabul = await turKonumu('kabul');
      assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k, miktar: '1' }] })).durum, 200);
      const v = await istek('depo', 'POST', '/stok/teslimler/gonder', {
        malzemeId: k, miktar: '1', statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId }, birak: true, kaynakKimligi: `rafsiz-${randomUUID()}`,
      });
      assert.equal(v.durum, 200, JSON.stringify(v.govde));
      assert.equal((await iade(k, 1)).durum, 200);
      const r = await tasi(k, 'bileme_bekler', 'raf', 1);
      assert.equal(r.durum, 400);
      assert.match(JSON.stringify(r.govde), /gözü seçin/);
      assert.equal((await tasi(k, 'bileme_bekler', 'raf', 1, { hedefKonumKimligi: araAlan })).durum, 400);
      assert.equal((await tasi(k, 'bileme_bekler', 'raf', 1, { hedefKonumKimligi: rafKonumu })).durum, 200);
      assert.equal(await bakiye(k, rafKonumu), 1);
    });

    test('K8, K15: hurda yeri yokken ve bileme yeri pasifken iade alınır; aynı anda gelen iki iade tek yer açar', async () => {
      const a = await kart(); const b = await kart();
      for (const k of [a, b]) { await rafaKoy(k, '2'); await tezgahaVer(k, 2); }
      // Stoğu olan yer pasife alınamaz; var olan yerler geçici olarak başka türe çevrilir, yerlerine pasif olanlar konur.
      const eskiler = (await o().sahip.sorgu<{ id: number }>("UPDATE stok_konum SET tur = 'oda' WHERE tur = 'hurda' RETURNING id")).map((r) => r.id);
      await o().sahip.sorgu("UPDATE stok_konum SET tur = 'oda', kod = 'ORN-ESKI-BEKLER' WHERE tur = 'bileme_bekler'");
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, aktif) SELECT id, v.kod, v.tur, v.kod, false
        FROM stok_depo, (VALUES ('ORN-KAPALI-HURDA', 'hurda'), ('ORN-KAPALI-BEKLER', 'bileme_bekler')) v (kod, tur) WHERE stok_depo.kod = 'ANA'`);
      try {
        const kirik = { durum: 'kirik', neden: 'Çarpma', sonuc: 'hurda' };
        assert.deepEqual((await Promise.all([iade(a, 1, kirik), iade(b, 1, kirik)])).map((r) => r.durum), [200, 200]);
        const yerler = await o().vt.sorgu<{ id: number; kod: string }>("SELECT id, kod FROM stok_konum WHERE tur = 'hurda' AND aktif");
        assert.deepEqual(yerler.map((y) => y.kod), ['TKM-HURDA'], 'kapatılmış hurda yeri açılmaz');
        assert.deepEqual([await bakiye(a, yerler[0]!.id), await bakiye(b, yerler[0]!.id), await bakiye(a, hurdaKonumu)], [1, 1, 0]);
        assert.deepEqual((await Promise.all([iade(a, 1), iade(b, 1)])).map((r) => r.durum), [200, 200]);
        assert.equal(await bakiye(a, await turKonumu('bileme_bekler')), 1);
      } finally {
        await o().sahip.sorgu("UPDATE stok_konum SET tur = 'hurda' WHERE id = ANY($1::int[])", [eskiler]);
      }
      await assert.rejects(o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, 'ORN-IKINCI', 'bileme_bekler', 'İkinci' FROM stok_konum WHERE tur = 'bileme_bekler'"), /stok_konum_takim_yeri_tek/);
    });

    test('K13: çıkış ve iade işlemi olmayan kişi taşıyamaz; Takımhane operatörü taşır', async () => {
      const k = await bilemeBekleyen(1);
      const id = await o().vt.tx(async (db) => {
        const y = await yoneticiOlustur(db, { ad: 'Deneme yetkisiz', kullaniciAdi: 'yetkisiz', parola: PAROLA });
        const rolId = (await db.tek<{ id: number }>("SELECT r.id FROM rol r WHERE r.kod = 'operator'"))!.id;
        for (const rol of (await rolAta(db, kisiler.get('depo')!, y, rolId)).roller) if (rol.id !== rolId) await rolAl(db, kisiler.get('depo')!, y, rol.id);
        return y;
      });
      assert.ok(id > 0);
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yetkisiz', parola: PAROLA } });
      cerez.set('yetkisiz', String(g.headers['set-cookie']).split(';')[0] ?? '');
      assert.equal((await tasi(k, 'bileme_bekler', 'bileme', 1, {}, 'yetkisiz')).durum, 403);
      assert.equal((await tasi(k, 'bileme_bekler', 'bileme', 1, {}, 'takimci')).durum, 200);
    });

    test('K14, K19, K26, K27: bu yerlerdeki takımı Stok\'un kendi yolları göremez ve oynatamaz, emir hazırlığı saymaz; geri alma iadeyi bozar', async () => {
      const k = await bilemeBekleyen(5);
      assert.equal((await tasi(k, 'bileme_bekler', 'bileme', 2)).durum, 200);
      const bekler = await turKonumu('bileme_bekler');
      const cikisDene = await istek('depo', 'POST', '/stok/cikis', { malzemeId: k, konumId: bekler, miktar: '1', cikisNedeni: 'diger' });
      const ret = [
        cikisDene,
        await istek('depo', 'POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: bekler, hedefKonumId: rafKonumu, miktar: '1' }),
        await istek('depo', 'POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: rafKonumu, hedefKonumId: bekler, miktar: '1' }),
        await istek('depo', 'POST', '/stok/teslimler/gonder', { malzemeId: k, miktar: '1', statuId: null, kaynak: { konumId: bekler }, hedef: { istasyonId }, kaynakKimligi: `g-${randomUUID()}` }),
        await istek('depo', 'POST', '/stok/teslimler/gonder', { malzemeId: k, miktar: '1', statuId: null, kaynak: { istasyonId }, hedef: { konumId: bekler }, kaynakKimligi: `g-${randomUUID()}` }),
      ];
      for (const r of ret) { assert.ok(r.durum >= 400 && r.durum < 500, JSON.stringify(r)); assert.match(JSON.stringify(r.govde), /Takımhane ekranından taşınır/); }
      const emir = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-ORN-4968', 'Deneme parça', 5, $1, $2) RETURNING id", [istasyonId, kisiler.get('depo')]))!.id;
      assert.equal((await istek('depo', 'POST', `/takimhane/emirler/${String(emir)}/takimlar`, { satirlar: [{ cep: 'T1', kartKimlik: k, adet: 1 }] })).durum, 200);
      const l = await istek<{ satirlar: { durum: string; eksik: number }[] }>('depo', 'GET', `/takimhane/emirler/${String(emir)}/takimlar`);
      assert.deepEqual(l.govde.satirlar.map((x) => [x.durum, x.eksik]), [['eksik', 1]]);
      const o1 = await istek<{ oneriler: unknown[] }>('depo', 'GET', `/stok/malzemeler/${String(k)}/cikis-onerisi?miktar=1`);
      assert.equal(o1.durum, 200, JSON.stringify(o1.govde));
      assert.deepEqual(o1.govde.oneriler, [], 'çıkış önerisi bileme yerlerini göstermez');
      // Stok'un hareket geri alması iade kaydını iptal eder; takım tezgâha döner, iade geçmişte geri alındı diye okunur.
      const h = (await o().vt.tek<{ id: number }>("SELECT hareket_id::int AS id FROM stok_teslim WHERE malzeme_id = $1 AND iade_sonucu = 'bileme'", [k]))!.id;
      const g = await istek('depo', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
      assert.equal(g.durum, 409, 'ikisi bilemedeyken beşi birden geri alınamaz');
      assert.equal((await tasi(k, 'bilemede', 'bekler', 2)).durum, 200);
      const g2 = await istek('depo', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
      assert.equal(g2.durum, 200, JSON.stringify(g2.govde));
      const son = await satir(k);
      assert.deepEqual([son.konumlar['bekler'], son.konumlar['tezgah'], son.tasinabilir], [null, 5, []]);
    });

    test('K23: iki lotlu takım taşınırken lotlar ve toplam korunur, kısmi adet en eski girişten düşer', async () => {
      const k = await kart();
      const kabul = await turKonumu('kabul');
      for (const [no, miktar] of [['TP-ORN-4968-A', '2'], ['TP-ORN-4968-B', '1']] as const) {
        assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k, miktar, parti: { tedarikciPartiNo: no, dokumNo: null, sertifikaNo: null } }] })).durum, 200);
        assert.equal((await istek('depo', 'POST', '/stok/tasima', { malzemeId: k, kaynakKonumId: kabul, hedefKonumId: rafKonumu, miktar })).durum, 200);
      }
      const c = teslimCevabi.parse((await istek('depo', 'POST', '/takimhane/cikis', { kartKimlik: k, adet: 3, kisiId: null, istasyonId, uretimEmriId: null, istekKimligi: randomUUID() })).govde);
      for (const t of [c.teslim, ...c.ekTeslimler ?? []]) assert.equal((await teslimAl('kisi-a', t, t.miktar)).durum, 200);
      const lotlar = async (tur: string) => (await o().vt.sorgu<{ no: string; m: number }>(
        `SELECT p.tedarikci_parti_no AS no, b.miktar::int AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
          WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.miktar > 0 ORDER BY 1`, [k, await turKonumu(tur)])).map((r) => [r.no.slice(-1), r.m]);
      assert.equal((await iade(k, 3)).durum, 200);
      assert.deepEqual(await lotlar('bileme_bekler'), [['A', 2], ['B', 1]]);
      assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_teslim WHERE malzeme_id = $1 AND iade_sonucu = 'bileme' AND iade_nedeni = 'Normal aşınma'", [k]))!.n, 2, 'her lot parçası nedeni ve sonucu taşır');
      assert.equal((await tasi(k, 'bileme_bekler', 'bileme', 2)).durum, 200);
      assert.deepEqual([await lotlar('bileme_bekler'), await lotlar('bilemede')], [[['B', 1]], [['A', 2]]]);
    });
  });
});
