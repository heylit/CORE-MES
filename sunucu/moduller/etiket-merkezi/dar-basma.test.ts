import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { bul } from './bul.ts';

// 4404 tur 3 a (Risk k6): Etiket Merkezi okuması olmayan, yalnız basma işlemi olan kişi (operatör) yalnız malzeme etiketini (teslim kaydı)
// ve hatalı parça etiketini (4891 a) basar, indirir, yazdırır ve atlar; başka kayıt türü ve kayıtsız deneme etiketi 403 alır. "Çıkmadı" yalnız kendi baskısında.
// Okuması olan kişinin davranışı değişmez. Veriler ORN-/Deneme.
const PAROLA = 'dogru-parola-1';

describe('etiket-merkezi: yalnız basma işlemi olan kişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const kisi = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  let teslimId = 0;
  let yaziciId = 0;
  let uretimEtiketiId = 0;
  let hataliId = 0;
  let uretimEtiketiAc: (no: string, gunOnce?: number) => Promise<number> = () => Promise.reject(new Error('kurulmadı'));

  const yaz = (kim: string, url: string, payload: object) =>
    app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: cerez.get(kim) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload });
  async function kisiEkle(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]);
    for (const islem of islemler) await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol!.id, islem]);
    kisi.set(kullaniciAdi, await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'Deneme Kişi', kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerez.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('etiket_merkezi_dar');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await kisiEkle('dar', ['etiket-merkezi.bas']);
    await kisiEkle('okur', ['etiket-merkezi.bas', 'etiket-merkezi.oku']);
    // Malzeme etiketinin kaydı: depodan istasyona yoldaki bir teslim (SQL ile; teslim akışı bu testin konusu değil).
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EDB-', 0)");
    const malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('edb-1', 'hammadde', 'EDB-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'edb-1', com: { ad: 'Örnek çubuk' } }), yoneticiId]))!.no;
    const kabul = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const hedef = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod <> 'KABUL' ORDER BY id LIMIT 1"))!.id;
    teslimId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, gonderim, durum)
       VALUES ('TS-900001', 'orn-edb-1', $1, 4, $2, $3, $4, '2026-10-14T08:00:00Z', 'yolda') RETURNING id`, [malzeme, kabul, hedef, yoneticiId]))!.id;
    // 4570: teslimsiz üretim etiketi kaydı (fason hedefli); basılan değerler yalnız bu satırdan kurulur.
    const ist = (await ortam.sahip.tek<{ id: number }>(
      "WITH m AS (INSERT INTO is_merkezi (kod, ad) VALUES ('EDB-IM', 'Deneme') RETURNING id) INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) SELECT 'EDB-IS', 'ORN-Torna 1', id, true FROM m RETURNING id"))!.id;
    const emir = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-P1', 'Deneme', 10, $1, $2) RETURNING id", [ist, yoneticiId]))!.id;
    uretimEtiketiId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
       VALUES ('ET-900001', 'orn-edb-ue-1', $1, $2, $3, 20, 30, 'ORN-Isıl işlem', true, 7, $4) RETURNING id`, [hedef, malzeme, emir, yoneticiId]))!.id;
    const tip = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    const isEmri = async (sira: number) => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [emir, sira, sira * 10, tip, `ORN-Adım ${String(sira)}`, ist]))!.id;
    const neden = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('EDB-H1', 'ORN-Ölçü dışı', 951) RETURNING id"))!.id;
    hataliId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id, zaman)
       VALUES ($1, $2, $1, $3, $4, 2, $5, now()) RETURNING id`, [emir, await isEmri(1), await isEmri(2), neden, yoneticiId]))!.id;
    // Tablo yalnız eklenir: eski etiket açılış zamanıyla eklenir.
    uretimEtiketiAc = async (no: string, gunOnce = 0) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id, zaman)
       VALUES ($1, $2, $3, $4, $5, 20, 30, 'ORN-Isıl işlem', true, 5, $6, now() - make_interval(days => $7)) RETURNING id`, [no, `orn-${no}`, hedef, malzeme, emir, yoneticiId, gunOnce]))!.id;
    yaziciId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO etiket_merkezi_yazici (ad, dil, dpi, baglanti, adres, degistiren_kisi_id) VALUES ('ORN-DOSYA', 'pplb', 203, 'dosya', NULL, $1) RETURNING id", [yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('malzeme etiketi açık: yazdırma 200, indirme 200, atlama 200', async () => {
    const yd = await yaz('dar', '/etiket-merkezi/sablonlar/teslim-100x50/yazdir', { adet: 1, kayit: { tur: 'teslim', idler: [teslimId] } });
    assert.equal(yd.statusCode, 200, yd.body);
    const ind = await yaz('dar', '/etiket-merkezi/sablonlar/teslim-100x50/indir', { yaziciId, adet: 1, kayit: { tur: 'teslim', idler: [teslimId] } });
    assert.equal(ind.statusCode, 200, ind.body);
    const at = await yaz('dar', '/etiket-merkezi/bekleyenler/atla', { tur: 'teslim', idler: [teslimId] });
    assert.equal(at.statusCode, 200, at.body);
  });

  test('4570 üretim etiketi: yalnız basma işlemi olan kişi var olan kaydı basar, kayıt açamaz; basılan hedef kayıttan', async () => {
    const yd = await yaz('dar', '/etiket-merkezi/sablonlar/teslim-100x50/yazdir', { adet: 1, kayit: { tur: 'uretim-etiketi', idler: [uretimEtiketiId] } });
    assert.equal(yd.statusCode, 200, yd.body);
    assert.match(yd.body, /FASON · OP 30/);
    assert.match(yd.body, /OP 20 · /);
    assert.match(yd.body, /"satirlar":\["7"\]/, 'adet kayıttan');
    assert.match(yd.body, /ORN-Isıl işlem/);
    assert.match(yd.body, /ET-900001/);
    const ac = await yaz('dar', '/stok/uretim-etiketleri', { istasyonId: 1, malzemeId: 1, partiId: null, statuId: null, uretimEmriId: 1, kaynakKimligi: 'orn-dar-1' });
    assert.equal(ac.statusCode, 403, ac.body);
    assert.equal((await app.inject({ method: 'GET', url: '/api/etiket-merkezi/bekleyenler', headers: { cookie: cerez.get('dar') ?? '' } })).statusCode, 403);
  });

  test('4891 a: hatalı parça etiketi operatöre açık: yazdırma ve indirme 200; listeden düşürme ve Etiket Merkezi okumaları 403', async () => {
    const kayit = { tur: 'hatali-parca', idler: [hataliId] };
    const yd = await yaz('dar', '/etiket-merkezi/sablonlar/hatali-parca-100x100/yazdir', { adet: 1, kayit });
    assert.equal(yd.statusCode, 200, yd.body);
    assert.match(yd.body, /KRR:BEKLIYOR/);
    const ind = await yaz('dar', '/etiket-merkezi/sablonlar/hatali-parca-100x100/indir', { yaziciId, adet: 1, kayit });
    assert.equal(ind.statusCode, 200, ind.body);
    // Doğrudan basma yetkide takılmaz: okuması olan kişiyle aynı cevabı alır (dosya yazıcısı ağa bağlanmaz).
    const bas = async (kim: string) => (await yaz(kim, '/etiket-merkezi/sablonlar/hatali-parca-100x100/bas', { yaziciId, adet: 1, kayit })).statusCode;
    const kod = await bas('dar');
    assert.notEqual(kod, 403);
    assert.equal(kod, await bas('okur'));
    const at = await yaz('dar', '/etiket-merkezi/bekleyenler/atla', kayit);
    assert.equal(at.statusCode, 403, at.body);
    for (const yol of ['/etiket-merkezi/bekleyenler', '/etiket-merkezi/bul?q=TS-1', `/etiket-merkezi/sablonlar/hatali-parca-100x100/kayit-cikti?dil=zpl&dpi=203&tur=hatali-parca&id=${String(hataliId)}`]) {
      assert.equal((await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez.get('dar') ?? '' } })).statusCode, 403, yol);
    }
    assert.equal((await yaz('okur', '/etiket-merkezi/bekleyenler/atla', kayit)).statusCode, 200);
  });

  test('4871: emri göremeyen kişi emrin etiketlerini ne numarayla ne okutarak bulur; emri gören bulur', async () => {
    const h = (await o().vt.tek<{ emir: number; no: string }>('SELECT h.uretim_emri_id AS emir, e.emir_no AS no FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emri e ON e.id = h.uretim_emri_id WHERE h.id = $1', [hataliId]))!;
    const ara = async (islemler: string[], q: string) => (await o().vt.tx((db) => bul(db, { id: 1, ad: 'Örnek', islemler } as unknown as Kullanici, q))).kayitlar.map((k) => k.tur);
    for (const q of [h.no, `UE:${String(h.emir)}`]) {
      assert.deepEqual(await ara(['etiket-merkezi.oku'], q), [], q);
      assert.ok((await ara(['etiket-merkezi.oku', 'sayfa.uretim-emirleri'], q)).includes('hatali-parca'), q);
    }
  });

  test('başka kayıt türü ve kayıtsız deneme: bas, indir, yazdır ve atla 403; okuması olan aynı istekte 403 almaz', async () => {
    const kayit = { tur: 'mal-kabul', idler: [1] };
    for (const [yol, govde] of [
      ['/etiket-merkezi/sablonlar/lot-100x50/bas', { yaziciId, adet: 1, kayit }],
      ['/etiket-merkezi/sablonlar/lot-100x50/indir', { yaziciId, adet: 1, kayit }],
      ['/etiket-merkezi/sablonlar/lot-100x50/yazdir', { adet: 1, kayit }],
      ['/etiket-merkezi/sablonlar/deneme-50x25/bas', { yaziciId, adet: 1 }],
      ['/etiket-merkezi/sablonlar/deneme-50x25/yazdir', { adet: 1 }],
      ['/etiket-merkezi/bekleyenler/atla', { tur: 'mal-kabul', idler: [1] }],
    ] as const) {
      const c = await yaz('dar', yol, govde);
      assert.equal(c.statusCode, 403, `${yol} ${c.body}`);
      assert.match(c.body, /Yalnız malzeme ve hatalı parça etiketini basabilirsiniz/);
      assert.notEqual((await yaz('okur', yol, govde)).statusCode, 403, `okur ${yol}`);
    }
    assert.equal((await yaz('okur', '/etiket-merkezi/sablonlar/deneme-50x25/yazdir', { adet: 1 })).statusCode, 200);
  });

  test('4652 D2: basılmamış üretim etiketi Basılacaklar\'da bir kez; basılınca düşer, hatalı baskıda kalır, çıkmadı deyince döner, basılmayacak işareti düşürür', async () => {
    const [a, b] = [await uretimEtiketiAc('ET-900002'), await uretimEtiketiAc('ET-900003')];
    // Üretim etiketinin kodu kendi numarasını taşımaz: malzeme kodu etiketi değil, emrin üretim etiketleri listelenir; emri göremeyene hiçbiri.
    const e = (await o().vt.tek<{ emir: number; m: number }>('SELECT uretim_emri_id AS emir, malzeme_id AS m FROM stok_uretim_etiketi WHERE id = $1', [a]))!;
    const okut = async (islemler: string[], m = e.m) => (await o().vt.tx((db) => bul(db, { id: 1, ad: 'Örnek', islemler } as unknown as Kullanici, `CM1/MLZ:${String(m)}/UE:${String(e.emir)}/ADT:5/OP:20`)));
    const gorulen = (await okut(['etiket-merkezi.oku', 'sayfa.uretim-emirleri'])).kayitlar;
    assert.ok(gorulen.every((k) => k.tur === 'uretim-etiketi') && [a, b].every((id) => gorulen.some((k) => k.id === id)), JSON.stringify(gorulen));
    assert.deepEqual(await okut(['etiket-merkezi.oku']), { kayitlar: [], neden: 'Üretim etiketinin üstündeki ET numarasını yazın.' });
    const bekleyen = async () => {
      const c = await app.inject({ method: 'GET', url: '/api/etiket-merkezi/bekleyenler', headers: { cookie: cerez.get('okur') ?? '' } });
      assert.equal(c.statusCode, 200, c.body);
      return (c.json() as { bekleyenler: { tur: string; id: number; baslik: string; ayrinti: string; etiketSayisi: number }[] }).bekleyenler.filter((x) => x.tur === 'uretim-etiketi');
    };
    const ilk = await bekleyen();
    assert.deepEqual(ilk.filter((x) => x.id === a), [{ tur: 'uretim-etiketi', id: a, baslik: 'ET-900002', ayrinti: 'Örnek çubuk · 5 adet · UE-000001 · sonraki OP 30 ORN-Isıl işlem (fason)', etiketSayisi: 1, zaman: (ilk.find((x) => x.id === a) as { zaman?: string } | undefined)?.zaman }]);
    // Liste BEKLEYEN_GUN (30) geriye bakar: 31 gün önce açılmış basılmamış etiket görünmez, 29 gün önce açılmış görünür.
    const [eski, sinirda] = [await uretimEtiketiAc('ET-900004', 31), await uretimEtiketiAc('ET-900005', 29)];
    const pencere = await bekleyen();
    assert.ok(!pencere.some((x) => x.id === eski), 'BEKLEYEN_GUN dışında kalan eski etiket listede yok');
    assert.ok(pencere.some((x) => x.id === sinirda), 'pencere içindeki eski etiket listede');
    // Hatalı baskı (yazıcıya ulaşmadı) basılmış sayılmaz.
    const hata = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO etiket_merkezi_baski (yazici_id, sablon_anahtar, adet, kisi_id, sonuc, hata) VALUES ($1, 'teslim-100x50', 1, $2, 'hata', 'ORN yazıcıya ulaşılamadı') RETURNING id", [yaziciId, kisi.get('dar')]))!.id;
    await o().sahip.sorgu("INSERT INTO etiket_merkezi_baski_kaydi (baski_id, kaynak_tur, kaynak_id) VALUES ($1, 'uretim-etiketi', $2)", [hata, a]);
    assert.ok((await bekleyen()).some((x) => x.id === a), 'hatalı baskıda listede kalır');
    const ind = await yaz('okur', '/etiket-merkezi/sablonlar/teslim-100x50/indir', { yaziciId, adet: 1, kayit: { tur: 'uretim-etiketi', idler: [a] } });
    assert.equal(ind.statusCode, 200, ind.body);
    assert.ok(!(await bekleyen()).some((x) => x.id === a), 'basılınca düşer');
    const baski = (await o().sahip.tek<{ id: number }>("SELECT max(baski_id) AS id FROM etiket_merkezi_baski_kaydi WHERE kaynak_tur = 'uretim-etiketi' AND kaynak_id = $1", [a]))!.id;
    const cik = await yaz('okur', `/etiket-merkezi/baskilar/${String(baski)}/cikmadi`, { neden: 'cikmadi' });
    assert.equal(cik.statusCode, 200, cik.body);
    assert.ok((await bekleyen()).some((x) => x.id === a), '"Çıkmadı" işaretlenen baskı listeye döner');
    const at = await yaz('dar', '/etiket-merkezi/bekleyenler/atla', { tur: 'uretim-etiketi', idler: [b] });
    assert.equal(at.statusCode, 200, at.body);
    assert.ok(!(await bekleyen()).some((x) => x.id === b), 'basılmayacak işareti düşürür, geri gelmez');
  });

  test('çıkmadı: okuması olmayan kişi yalnız kendi baskısını işaretler', async () => {
    const baski = async (kisiId: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO etiket_merkezi_baski (yazici_id, sablon_anahtar, adet, kisi_id, sonuc) VALUES ($1, 'teslim-100x50', 1, $2, 'gonderildi') RETURNING id", [yaziciId, kisiId]))!.id;
    const baskasinin = await baski(kisi.get('okur')!);
    const c = await yaz('dar', `/etiket-merkezi/baskilar/${String(baskasinin)}/cikmadi`, { neden: 'cikmadi' });
    assert.equal(c.statusCode, 403, c.body);
    // Kendi baskısında yetki engeli yoktur (kayıtsız baskı listede olmadığından kural iletisiyle döner).
    const kendi = await yaz('dar', `/etiket-merkezi/baskilar/${String(await baski(kisi.get('dar')!))}/cikmadi`, { neden: 'cikmadi' });
    assert.notEqual(kendi.statusCode, 403, kendi.body);
    assert.notEqual((await yaz('okur', `/etiket-merkezi/baskilar/${String(baskasinin)}/cikmadi`, { neden: 'cikmadi' })).statusCode, 403);
  });
});
