import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { ELLE_YAZILAN_STATULER, HAZIRLIK_MADDELERI, adimMatrisiCevabi, sonDurumGecmisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimMatrisiCevabi, HazirlikMaddesi, SonDurumGecmisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { SON_DURUM_EN_COK } from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hazirlikCozucusuKaydet } from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

// 4293: emir başına son durum notu (yalnız ekleyen defter, eşanlı yazım, temizle, yetki) ve Adım Durumu emir sütunları.
describe('uretim-emirleri son durum notu (4293, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function makineKur(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ADM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`ADI${sayac}`, `Deneme ${sayac}`, im?.id]);
    if (!ist) throw new Error('istasyon kurulamadı');
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`ADMK${sayac}`, 'Tezgah', ist.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }
  const adim = (sira: number, makineId: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (): Promise<{ id: number; ie: number[] }> => {
    const m = await makineKur();
    const r = await o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim(1, m), adim(2, m)], projeId,
    }));
    return { id: r.uretimEmriId, ie: r.isEmriIdleri };
  };
  // Kayıtlı gerçek çözücüler (yayın, rota, makine...) test boyunca kaldırılır: her test yalnız kendi koyduğu maddeyi görür.
  const gercekCozuculer = new Map<HazirlikMaddesi, HazirlikCozucusu | null>();
  before(async () => {
    for (const m of HAZIRLIK_MADDELERI) gercekCozuculer.set(m, hazirlikCozucusuKaydet(m, null));
    ortam = await testVeritabaniKur('uretim_son_durum');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.ADIM', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const r of ['planlama_proje', 'operator', 'kalite', 'mudur']) await kisiEkle(r, r);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('AD-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('AD-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ad-dnm-1', 'mamul', 'AD-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ad-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => {
    for (const [m, c] of gercekCozuculer) hazirlikCozucusuKaydet(m, c);
    await ortam?.kaldir();
  });
  const matrisEmri = async (id: number, kisi = 'planlama_proje'): Promise<AdimMatrisiCevabi['emirler'][number]> => {
    const c = await istek<AdimMatrisiCevabi>(kisi, 'GET', '/adimli-emirler/adim-matrisi');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const e = adimMatrisiCevabi.parse(c.govde).emirler.find((x) => x.emirId === id);
    assert.ok(e, 'emir matriste');
    return e;
  };
  const yaz = (id: number, govde: unknown, kisi = 'planlama_proje') => istek<SonDurumGecmisiCevabi & Hata>(kisi, 'POST', `/uretim-emirleri/${id}/son-durum`, govde);
  const gecmis = async (id: number, kisi = 'planlama_proje'): Promise<SonDurumGecmisiCevabi> => {
    const c = await istek<SonDurumGecmisiCevabi>(kisi, 'GET', `/uretim-emirleri/${id}/son-durum`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return sonDurumGecmisiCevabi.parse(c.govde);
  };
  const satirSayisi = async (id: number): Promise<number> =>
    (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri_son_durum WHERE emir_id = $1', [id]))?.n ?? 0;
  const statuDefteri = async (ie: readonly number[]): Promise<number> =>
    (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_adim_statusu WHERE is_emri_id = ANY($1::int[])', [[...ie]]))?.n ?? 0;

  test('matris emir sütunları: adet, revizyon, son güncelleme ve not yokken son durum null', async () => {
    const { id } = await ac();
    const e = await matrisEmri(id);
    assert.equal(e.adet, 4);
    assert.ok('revizyon' in e, 'revizyon alanı döner (yoksa null)');
    assert.equal(e.sonDurum, null, 'not yok = null');
    assert.ok(e.sonGuncelleme === null || typeof e.sonGuncelleme === 'string');
  });

  test('son güncelleme: elle statü, hazırlık onayı ve not kaynaklarının en yenisi; Rev. emrin parça revizyonu (Test 1-4)', async () => {
    const { id, ie } = await ac();
    const ilk = ie[0] ?? 0;
    const an = (z: string) => Date.parse(z);
    const guncel = async () => { const z = (await matrisEmri(id)).sonGuncelleme; return typeof z === 'string' ? Date.parse(z) : null; };
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_adim_statusu (is_emri_id, olay, statu, sistem_statusu, kisi_id, zaman) VALUES ($1, 'yaz', 'talep', 'baslayabilir', $2, '2026-01-01T10:00:00Z')", [ilk, yoneticiId]);
    assert.equal(await guncel(), an('2026-01-01T10:00:00Z'), 'elle statü');
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, kisi_id, zaman) VALUES ($1, 'malzeme', 'onay', 'eksik', $2, '2026-01-02T10:00:00Z')", [ilk, yoneticiId]);
    assert.equal(await guncel(), an('2026-01-02T10:00:00Z'), 'hazırlık onayı daha yeni');
    await o().sahip.sorgu("INSERT INTO uretim_emri_son_durum (emir_id, metin, kisi_id, zaman) VALUES ($1, 'Eski not', $2, '2025-12-01T10:00:00Z')", [id, yoneticiId]);
    assert.equal(await guncel(), an('2026-01-02T10:00:00Z'), 'eski not en yeniyi geri almaz (en yenisi)');
    await o().sahip.sorgu("INSERT INTO uretim_emri_son_durum (emir_id, onceki_id, metin, kisi_id, zaman) SELECT $1, max(id), 'Yeni not', $2, '2026-01-03T10:00:00Z' FROM uretim_emri_son_durum WHERE emir_id = $1", [id, yoneticiId]);
    assert.equal(await guncel(), an('2026-01-03T10:00:00Z'), 'not daha yeni');
    const belge = (await o().sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-4293', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, yoneticiId]);
    const rv = (await o().sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, \"not\", antet_rev, yukleyen_id) VALUES ($1, 1, $2, 'pdf', NULL, 'C', $3) RETURNING id", [belge, ozet, yoneticiId]))!.id;
    await o().sahip.sorgu("UPDATE uretim_emri SET parca_revizyon_kodu = 'C', parca_cizim_belge_id = $2, parca_cizim_revizyon_id = $3 WHERE id = $1", [id, belge, rv]);
    assert.equal((await matrisEmri(id)).revizyon, 'C');
  });

  test('yazım: kişi ve zaman sunucudan; matris son notu gösterir; adım statüleri değişmez; son güncelleme notun anına ilerler', async () => {
    const { id, ie } = await ac();
    const c = await yaz(id, { metin: '  Malzeme pazartesi gelecek ', etiket: 'malzeme', oncekiId: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ilk = sonDurumGecmisiCevabi.parse(c.govde).kayitlar[0];
    assert.deepEqual([ilk?.metin, ilk?.etiket, ilk?.kisiAdi], ['Malzeme pazartesi gelecek', 'malzeme', 'Deneme planlama_proje']);
    const e = await matrisEmri(id, 'kalite');
    assert.equal(e.sonDurum?.id, ilk?.id);
    assert.equal(e.sonDurum?.metin, 'Malzeme pazartesi gelecek');
    assert.ok(typeof e.sonGuncelleme === 'string' && ilk !== undefined && Date.parse(e.sonGuncelleme) >= Date.parse(ilk.zaman), 'son güncelleme notu kapsar');
    assert.deepEqual(e.adimlar.map((a) => a.elle), [null, null], 'elle adım statüsü yazılmadı');
    assert.equal(await statuDefteri(ie), 0, 'adım statü defterine satır yok');
    // Gövdeden kişi ya da zaman alınmaz (Risk s3).
    assert.equal((await yaz(id, { metin: 'x', etiket: null, oncekiId: ilk?.id ?? 0, kisiId: 1 })).durum, 400);
    assert.equal((await yaz(id, { metin: 'x', etiket: null, oncekiId: ilk?.id ?? 0, zaman: '2020-01-01T00:00:00Z' })).durum, 400);
  });

  test('doğrulama: boş, 300 üstü, bilinmeyen neden, metinsiz neden; reddedilen istek satır yazmaz', async () => {
    const { id } = await ac();
    assert.equal((await yaz(id, { metin: '   ', etiket: null, oncekiId: null })).durum, 400, 'boşluk');
    assert.equal((await yaz(id, { metin: 'a'.repeat(SON_DURUM_EN_COK + 1), etiket: null, oncekiId: null })).durum, 400, '300 üstü');
    assert.equal((await yaz(id, { metin: 'a'.repeat(SON_DURUM_EN_COK), etiket: null, oncekiId: null })).durum, 200, 'tam 300 geçer');
    const son = (await matrisEmri(id)).sonDurum?.id ?? 0;
    assert.equal((await yaz(id, { metin: 'x', etiket: 'bitti', oncekiId: son })).durum, 400, 'elle yazılmayan neden');
    const metinsiz = await yaz(id, { metin: null, etiket: 'malzeme', oncekiId: son });
    assert.equal(metinsiz.durum, 400);
    assert.equal(metinsiz.govde.mesaj, 'Not yoksa neden seçilmez.');
    assert.equal(await satirSayisi(id), 1);
  });

  test('yetki: yazma Adım Durumu yazma yetkisiyle; kalite okur yazamaz; operatör okumaz; olmayan emir 404', async () => {
    const { id } = await ac();
    for (const kisi of ['kalite', 'operator']) assert.equal((await yaz(id, { metin: 'x', etiket: null, oncekiId: null }, kisi)).durum, 403, `${kisi} yazmaz`);
    assert.equal((await yaz(id, { metin: 'Müdür notu', etiket: null, oncekiId: null }, 'mudur')).durum, 200);
    assert.equal((await gecmis(id, 'kalite')).kayitlar.length, 1);
    assert.equal((await istek('operator', 'GET', `/uretim-emirleri/${id}/son-durum`)).durum, 403);
    assert.equal((await istek('planlama_proje', 'GET', '/uretim-emirleri/99999999/son-durum')).durum, 404);
    assert.equal((await yaz(99999999, { metin: 'x', etiket: null, oncekiId: null })).durum, 404);
    assert.equal(await satirSayisi(id), 1);
  });

  test('bayat yazım 409 (gördüğü son kayıt değişmiş); temizle metinsiz satırdır; geçmiş en çok 10, yeniden eskiye', async () => {
    const { id } = await ac();
    const a = (await yaz(id, { metin: 'Bir', etiket: null, oncekiId: null })).govde.kayitlar[0]?.id ?? 0;
    const bayat = await yaz(id, { metin: 'Eski görüşle', etiket: null, oncekiId: null });
    assert.equal(bayat.durum, 409);
    assert.match(bayat.govde.mesaj, /başka biri/);
    const b = (await yaz(id, { metin: 'İki', etiket: 'cizim', oncekiId: a })).govde.kayitlar[0]?.id ?? 0;
    assert.equal((await yaz(id, { metin: 'Üç', etiket: null, oncekiId: a })).durum, 409, 'aradaki yazım');
    // Başka emrin son notu "önceki" diye verilemez: zincir emir başınadır.
    const baska = await ac();
    const yabanci = (await yaz(baska.id, { metin: 'Başka emir', etiket: null, oncekiId: null })).govde.kayitlar[0]?.id ?? 0;
    assert.equal((await yaz(id, { metin: 'Yabancı önceki', etiket: null, oncekiId: yabanci })).durum, 409, 'başka emrin kaydı');
    const t = await yaz(id, { metin: null, etiket: null, oncekiId: b });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const e = await matrisEmri(id);
    assert.deepEqual([e.sonDurum?.metin, e.sonDurum?.etiket], [null, null], 'temizlenmiş: son satır metinsiz');
    const tekrar = await yaz(id, { metin: null, etiket: null, oncekiId: e.sonDurum?.id ?? 0 });
    assert.equal(tekrar.durum, 400, 'temizlenecek not yok');
    assert.equal(tekrar.govde.mesaj, 'Temizlenecek not yok.');
    let onceki = e.sonDurum?.id ?? null;
    for (let i = 0; i < 9; i += 1) onceki = (await yaz(id, { metin: `Not ${i}`, etiket: null, oncekiId: onceki })).govde.kayitlar[0]?.id ?? null;
    const g = await gecmis(id);
    assert.equal(g.kayitlar.length, 10, 'geçmiş 10 ile sınırlı');
    assert.equal(g.kayitlar[0]?.metin, 'Not 8', 'en yeni başta');
    assert.equal(await satirSayisi(id), 12, 'hiçbir satır silinmez ya da değişmez');
  });

  test('eşanlı iki yazım aynı son kayıt üstüne: biri yazılır, öteki 409; defterde tek satır (Risk s1)', async () => {
    const { id } = await ac();
    const [x, y] = await Promise.all([
      yaz(id, { metin: 'Birinci', etiket: null, oncekiId: null }, 'planlama_proje'),
      yaz(id, { metin: 'İkinci', etiket: null, oncekiId: null }, 'mudur'),
    ]);
    assert.deepEqual([x.durum, y.durum].sort(), [200, 409]);
    assert.equal(await satirSayisi(id), 1);
  });

  test('not yalnız kendi emrinde görünür; başka emir etkilenmez (Risk s6)', async () => {
    const a = await ac();
    const b = await ac();
    assert.equal((await yaz(a.id, { metin: 'Yalnız A', etiket: null, oncekiId: null })).durum, 200);
    assert.equal((await matrisEmri(b.id)).sonDurum, null);
    assert.equal((await gecmis(b.id)).kayitlar.length, 0);
    // İlk not her emirde ayrı başlar: aynı "önceki yok" tekilliği emir başınadır.
    assert.equal((await yaz(b.id, { metin: 'Yalnız B', etiket: null, oncekiId: null })).durum, 200);
  });

  test('tablo kısıtları: metin-neden tutarlılığı, 300 sınırı, neden listesi, ilk not tekliği, satır değişmez ve tablo boşaltılmaz (Risk s2)', async () => {
    const { id } = await ac();
    const ekle = (metin: string | null, etiket: string | null, onceki: number | null = null) =>
      o().sahip.sorgu('INSERT INTO uretim_emri_son_durum (emir_id, onceki_id, metin, etiket, kisi_id) VALUES ($1, $2, $3, $4, $5)', [id, onceki, metin, etiket, yoneticiId]);
    await assert.rejects(ekle(null, 'malzeme'), /uretim_emri_son_durum_metin/);
    await assert.rejects(ekle('  ', null), /uretim_emri_son_durum_metin/);
    await assert.rejects(ekle('a'.repeat(301), null), /uretim_emri_son_durum_metin/);
    await assert.rejects(ekle('x', 'bitti'), /uretim_emri_son_durum_etiket/);
    // Tablodaki neden listesi sözleşmedekiyle aynı: elle yazılabilen her statü kabul edilir (Risk n1).
    for (const [i, etiket] of ELLE_YAZILAN_STATULER.entries()) {
      const baska = await ac();
      await o().sahip.sorgu('INSERT INTO uretim_emri_son_durum (emir_id, metin, etiket, kisi_id) VALUES ($1, $2, $3, $4)', [baska.id, `Neden ${String(i)}`, etiket, yoneticiId]);
    }
    await ekle('İlk', 'talep');
    await assert.rejects(ekle('Yine ilk', null), /uretim_emri_son_durum_sira/);
    await assert.rejects(o().sahip.sorgu("UPDATE uretim_emri_son_durum SET metin = 'değişti' WHERE emir_id = $1", [id]));
    await assert.rejects(o().sahip.sorgu('TRUNCATE uretim_emri_son_durum CASCADE'));
    assert.equal(await satirSayisi(id), 1);
  });
});
