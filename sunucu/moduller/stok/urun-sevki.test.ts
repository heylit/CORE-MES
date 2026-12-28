import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { bekleyenlerCevabi, tumIslerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { depoCikisCevabi, depoSevkCevabi, islerCevabi, partiIziCevabi, uretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { DisFirmalarCevabi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import type { PartiIziCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import type { SevkIsDurumu, UrunSevkSatiri } from '../sevkiyat/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { sevkKalemlerininLotlari, urunSevkiYansit } from './disari.ts';
import { binde } from './kurallar.ts';
import { bakiyeDegistir } from './servis/ortak.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 235 a: ürün sevki yola çıkınca müşterinin Yolda konumuna geçer, teslimde stoktan düşer; geri dönüşler geri alır. 147 b: karar
// bekleyen ve karantinadaki parça sevk edilmez, red parça açıklamasıyla çıkar.
describe('stok ürün sevki (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let sayac = 0;
  let isNo = 900000;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  // Emrin kaynak rotası gerçek bir revizyon olmalı; iptal durumunda açılır ki testin kendi rotasıyla tekil dizinlere çarpmasın.
  const revizyonlar = new Map<number, Promise<number>>();
  const revizyon = (malzemeNo: number): Promise<number> => {
    let id = revizyonlar.get(malzemeNo);
    if (!id) {
      id = o().sahip.tek<{ id: number }>(
        `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
         SELECT k.no, CASE WHEN k.tur = 'mamul' THEN 'mamul' ELSE 'yarimamul' END, 'ZZ', 'iptal', p.id, p.id, now()
           FROM malzeme_katalog_karti k, (SELECT min(id) AS id FROM kisi) p WHERE k.no = $1 RETURNING id`, [malzemeNo]).then((r) => r!.id);
      revizyonlar.set(malzemeNo, id);
    }
    return id;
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
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`USM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`USI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`USK${sayac}`, 'Tezgah', ist?.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }
  async function musteriKur(): Promise<number> {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`Deneme Alıcı ${sayac}`, yoneticiId]))!.id;
  }
  const adim = (kaynak: IsEmriGirdisi['kaynak']): IsEmriGirdisi => ({
    bilesenler: [], sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak, ayarSuresiDk: '10', birimSureDk: '1',
    terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  // Terminal komutlarının HTTP ucu yok (238 H3): terminal onları Arkon üzerinden uretim-emirleri/disari.ts ile yapar.
  const terminal = async (id: number, yol: string, govde?: unknown): Promise<Cevap<{ mesaj?: string }>> => {
    const k = kullanicilar.get('operator')!;
    try {
      await o().vt.tx((db) => {
        if (yol === 'baslat') return emirBaslat(db, k, id);
        if (yol === 'bitir') return emirBitir(db, k, id, (govde as { saglamAdet?: number } | undefined)?.saglamAdet);
        if (yol === 'sayim') return emirSayim(db, k, id, sayimGovdesi.parse(govde));
        throw new Error(`bilinmeyen komut ${yol}`);
      });
      return { durum: 200, govde: {} };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, govde: h.govde() };
      throw h;
    }
  };
  // Tek adımlı emir biter; sağlam sayım emrin ürününü istasyona koyar.
  async function bitenEmir(saglam: number): Promise<number> {
    const m = await makineKur();
    const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      projeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo), isEmirleri: [adim({ tur: 'makine', id: m })],
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: saglam })).durum, 200);
    // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; sevk serbest parçayla ölçülür.
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    return id;
  }
  const bakiye = async (kosul: string, deger: string | number, emirId: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE ${kosul} = $1 AND p.uretim_emri_id = $2`, [deger, emirId]))!.m);
  const sevkCikisi = async (emirId: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h
      WHERE h.cikis_nedeni = 'sevk' AND h.uretim_emri_id = $1 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [emirId]))!.m);
  const emirNumarasi = async (emirId: number): Promise<string> => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [emirId]))!.no;
  const gecis = (satir: UrunSevkSatiri, onceki: SevkIsDurumu, yeni: SevkIsDurumu) =>
    o().vt.tx((db) => urunSevkiYansit(db, { satirlar: [satir], onceki, yeni, kisiId: yoneticiId }));

  const eskiKayit = (emirId: number) => o().sahip.sorgu(
    `UPDATE sevkiyat_bekleyen SET serbest_zamani = hazir_zamani, tasima = 'biz', son_yazan_yer = 'otomatik', son_yazan_zamani = hazir_zamani
      WHERE kaynak = 'urun' AND uretim_emri_id = $1`, [emirId]);
  const bugun = async (): Promise<string> => (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
  const isGovdesi = (tarih: string, nokta: number) => ({
    tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 120, paletSayisi: 2, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
  });
  const kalemAsamasi = async (kalemId: number): Promise<string | undefined> => {
    const g = await bugun();
    const c = await istek('planlama_proje', 'GET', `/sevkiyat/tum-isler?baslangic=${g}&bitis=${g}`);
    return tumIslerCevabi.parse(c.govde).satirlar.find((x) => x.kalemId === kalemId)?.asama;
  };
  const depoListesi = async () => {
    const c = await istek('depo', 'GET', '/stok/depo-sevk');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return depoSevkCevabi.parse(c.govde).satirlar;
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_urun_sevki');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.SEVK', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['depo', 'depo'], ['mudur', 'mudur']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('US-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('US-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('us-dnm-1', 'mamul', 'US-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'us-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('yola çıkış Yolda konumuna taşır, teslim sevk çıkışı yazar, geri dönüşler parçayı geldiği yere koyar; aynı emrin başka işine dokunmaz', async () => {
    const id = await bitenEmir(6);
    const firmaId = await musteriKur();
    const yolda = `YLD-${String(firmaId)}`;
    assert.equal(await bakiye('k.tur', 'istasyon', id), 6);
    const a: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '4.0000', firmaId };
    const b: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '1.0000', firmaId };

    assert.deepEqual(await gecis(a, 'planlandi', 'yolda'), [], 'serbest parçada uyarı yok');
    await gecis(b, 'havuzda', 'yolda');
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await bakiye('k.kod', yolda, id)], [1, 5]);
    await gecis(a, 'yolda', 'planlandi');
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await bakiye('k.kod', yolda, id)], [5, 1], 'yalnız geri alınan işin parçası döner');

    await gecis(a, 'havuzda', 'yolda');
    await gecis(a, 'yolda', 'tamamlandi');
    assert.deepEqual([await bakiye('k.kod', yolda, id), await sevkCikisi(id)], [1, 4]);
    await gecis(a, 'tamamlandi', 'yolda');
    assert.deepEqual([await bakiye('k.kod', yolda, id), await sevkCikisi(id)], [5, 0], 'geri alınan teslim Yolda konumuna döner');
    // Havuzdan doğrudan teslim iki adımdır; tamamlanmış işin havuza dönüşü ikisini de geri alır.
    await gecis(a, 'yolda', 'havuzda');
    await gecis(a, 'havuzda', 'tamamlandi');
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await bakiye('k.kod', yolda, id), await sevkCikisi(id)], [1, 1, 4]);
    await gecis(a, 'tamamlandi', 'planlandi');
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await bakiye('k.kod', yolda, id), await sevkCikisi(id)], [5, 1, 0]);
    // Havuz ile planlandı arası stok yazmaz.
    const once = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1', [id]);
    await gecis(a, 'havuzda', 'planlandi');
    assert.deepEqual(await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1', [id]), once);
  });

  test('Soru 186 a: faturalı sevkin teslim çıkışı ne elle ne sevkiyatla geri alınır; kısmi iade yetmez, tam iade ya da iptal açar', async () => {
    const id = await bitenEmir(4);
    const firmaId = await musteriKur();
    const tek = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
    sayac += 1;
    const siparisId = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 30, 20, $3, $3, now()) RETURNING id`, [`SS-2026-${String(900 + sayac)}`, firmaId, yoneticiId]);
    const satirId = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 4, 250) RETURNING id', [siparisId, urunNo]);
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [id, satirId]);
    const nokta = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Alıcı Noktası', 'musteri', 40, 29, $1) RETURNING id", [firmaId]);
    const isId = await tek("INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi) VALUES (current_date, current_date, 'teslimat', $1, 10, 1) RETURNING id", [nokta]);
    // Biten emir bekleme listesine düşer; satır yoksa açılır.
    const bagli = await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE uretim_emri_id = $1 AND is_id IS NULL RETURNING id', [id, isId]);
    if (bagli.length === 0) await o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, is_id) VALUES ('urun', 'gidis', $1, 4, $2)", [id, isId]);
    const s: UrunSevkSatiri = { isId, uretimEmriId: id, adet: '4', firmaId };
    await gecis(s, 'planlandi', 'yolda');
    await gecis(s, 'yolda', 'tamamlandi');
    assert.equal(await sevkCikisi(id), 4);
    const belge = (g: { tur: 'fatura' | 'iade'; tutar: number; iade?: number; no?: string }) => tek(
      `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, belge_no, siparis_id, sevkiyat_isi_id, iade_belge_id, olusturan_id)
       VALUES ($1, $2, $3, $4, current_date, current_date, 'TRY', 1, $5, 20, $6, $7, $8, $9, $10) RETURNING id`,
      [g.tur === 'fatura' ? 'gelir' : 'gider', g.tur, g.tur === 'fatura' ? 'urun_satisi' : 'satis_iadesi', firmaId, g.tutar, g.tur === 'fatura' ? (g.no ?? 'DNM-FAT-186') : null,
        siparisId, g.tur === 'fatura' ? isId : null, g.iade ?? null, yoneticiId]);
    const fatura = await belge({ tur: 'fatura', tutar: 1000 });
    const cikis = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_hareketi WHERE cikis_nedeni = 'sevk' AND uretim_emri_id = $1", [id]))!.id;
    const engel = 'Sevk faturalandı (DNM-FAT-186); stok çıkışı geri alınmaz. Önce faturayı iptal edin ya da iade kesin.';

    // 1387 a: depo hareket geri alamaz. 1388 a: sevkin yazdığı çıkış Stok Merkezi'nden müdürce de geri alınmaz, yalnız sevkiyat geri alır.
    assert.equal((await istek('depo', 'POST', `/stok/hareketler/${String(cikis)}/geri-al`, {})).durum, 403);
    const elle = await istek<{ mesaj: string }>('mudur', 'POST', `/stok/hareketler/${String(cikis)}/geri-al`, {});
    assert.deepEqual([elle.durum, elle.govde.mesaj], [409, "Bu hareketi sevkiyat akışı yazdı; Stok Merkezi'nden geri alınmaz, yalnız o akış geri alır."]);
    assert.equal((await istek('mudur', 'POST', '/stok/hareketler/geri-al', { hareketIdler: [cikis] })).durum, 409);
    await assert.rejects(gecis(s, 'tamamlandi', 'yolda'), (h: { message: string }) => h.message === engel);
    await belge({ tur: 'iade', tutar: 500, iade: fatura });
    await assert.rejects(gecis(s, 'tamamlandi', 'yolda'), (h: { message: string }) => h.message === engel, 'kısmi iade yetmez');
    assert.equal(await sevkCikisi(id), 4);
    await belge({ tur: 'iade', tutar: 500, iade: fatura });
    await gecis(s, 'tamamlandi', 'yolda');
    assert.equal(await sevkCikisi(id), 0, 'tam iadeden sonra sevkiyat teslimi geri alır');

    // İptal edilen fatura da bağlamaz.
    await gecis(s, 'yolda', 'tamamlandi');
    // Aynı firmaya iptal edilmemiş iki fatura aynı numarayı taşıyamaz (finans_belge_no_tekil).
    const ikinci = await belge({ tur: 'fatura', tutar: 1000, no: 'DNM-FAT-186-2' });
    await assert.rejects(gecis(s, 'tamamlandi', 'yolda'), (h: { message: string }) => /DNM-FAT-186/.test(h.message));
    await o().sahip.sorgu("UPDATE finans_belge SET durum = 'iptal', iptal_zamani = now(), iptal_eden_id = $2 WHERE id = $1", [ikinci, yoneticiId]);
    const yeni = (await o().sahip.tek<{ id: number }>(
      "SELECT h.id FROM stok_hareketi h WHERE h.cikis_nedeni = 'sevk' AND h.uretim_emri_id = $1 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)", [id]))!.id;
    assert.equal((await istek('mudur', 'POST', `/stok/hareketler/${String(yeni)}/geri-al`, {})).durum, 409, 'sevk çıkışı elle geri alınmaz');
    await gecis(s, 'tamamlandi', 'yolda');
    assert.equal(await sevkCikisi(id), 0);
  });

  test('firmasız noktada Yolda adımı yok, teslim bulunduğu konumdan düşer; 1059 a: yetmeyen sevk lotu eksiye düşürür, adedi bilinmeyen ve parçasız sevk reddedilir', async () => {
    const id = await bitenEmir(3);
    const s: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '2', firmaId: null };
    await gecis(s, 'planlandi', 'yolda');
    assert.equal(await bakiye('k.tur', 'istasyon', id), 3, 'firmasız yola çıkış stok yazmaz');
    await gecis(s, 'yolda', 'tamamlandi');
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await sevkCikisi(id)], [1, 2]);

    const firmaId = await musteriKur();
    await assert.rejects(gecis({ isId: ++isNo, uretimEmriId: id, adet: null, firmaId }, 'planlandi', 'yolda'),
      (h: { kod?: string; message: string }) => h.kod === 'GECERSIZ' && /adedi bilinmiyor/.test(h.message));
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await bakiye('k.tur', 'yolda', id)], [1, 0], 'reddedilen sevk hiçbir şey yazmaz');

    const eksik: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '2', firmaId };
    assert.deepEqual(await gecis(eksik, 'planlandi', 'yolda'), [`Emir ${await emirNumarasi(id)}: 1 adet stokta yoktu, eksiye düştü; sonraki giriş tamamlar.`]);
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await bakiye('k.tur', 'yolda', id)], [-1, 2], 'başka lota geçilmez, aynı lot istasyonda eksiye düşer');
    assert.equal((await o().sahip.tek<{ e: boolean }>(
      "SELECT onayli_eksi AS e FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'transfer' ORDER BY id DESC LIMIT 1", [id]))!.e, true);
    await assert.rejects(gecis({ isId: ++isNo, uretimEmriId: id, adet: '1', firmaId }, 'planlandi', 'yolda'),
      (h: { kod?: string; message: string }) => h.kod === 'CAKISMA' && /Eksiye düşecek lot yok/.test(h.message));
    await gecis(eksik, 'yolda', 'planlandi');
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await bakiye('k.tur', 'yolda', id)], [1, 0], 'geri dönüş eksiyi kapatır');
  });

  test('1059 a: aynı lottan aynı anda iki sevk; ikincisi kilitte bekler, başka lota geçmez, lot eksiye düşer ve uyarı döner', async () => {
    const id = await bitenEmir(2);
    const ilk: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '1', firmaId: null };
    const ikinci: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '2', firmaId: null };
    let birak!: () => void;
    let kilitteCoz!: () => void;
    let ilkPid = 0;
    const tutuluyor = new Promise<void>((r) => { birak = r; });
    const kilitte = new Promise<void>((r) => { kilitteCoz = r; });
    const ilkIs = o().vt.tx(async (db) => {
      await urunSevkiYansit(db, { satirlar: [ilk], onceki: 'yolda', yeni: 'tamamlandi', kisiId: yoneticiId });
      ilkPid = (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!.p;
      kilitteCoz();
      await tutuluyor;
    });
    // Ret, döngü bitene kadar işlenmemiş kalıp unhandledRejection olmasın; ilk işlem kilidi alamazsa beklenti okunur hatayla düşer.
    const ilkSonuc = ilkIs.then(() => null, (h: unknown) => h);
    await Promise.race([kilitte, ilkSonuc]);
    const ikinciIs = gecis(ikinci, 'yolda', 'tamamlandi');
    let ikinciBitti = false;
    void ikinciIs.then(() => { ikinciBitti = true; }, () => { ikinciBitti = true; });
    // Süre değil koşul beklenir: yavaş makinede ikinci işlemin kilide varması uzar. İkinci sevk ilk işlemin kilidinde
    // bekleyene ya da kilitsiz bitene kadar bakılır; yalnız ilk işlemin engellediği bağlantı sayılır (koşan öteki testler karışmaz).
    let bekledi = false;
    for (let i = 0; i < 2000 && !bekledi && !ikinciBitti; i += 1) {
      bekledi = (await o().sahip.tek<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype IN ('transactionid', 'tuple') AND $1 = ANY(pg_blocking_pids(pid))", [ilkPid]))!.n > 0;
      if (!bekledi) await new Promise((r) => setTimeout(r, 10));
    }
    birak();
    assert.equal(await ilkSonuc, null, 'ilk sevk kilidi alıp tamamlanmalıydı');
    assert.ok(bekledi, 'ikinci sevk bakiye kilidinde beklemedi');
    assert.deepEqual(await ikinciIs, [`Emir ${await emirNumarasi(id)}: 1 adet stokta yoktu, eksiye düştü; sonraki giriş tamamlar.`]);
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await sevkCikisi(id)], [-1, 3]);
    const satirlar = await o().sahip.sorgu<{ e: boolean }>(
      "SELECT onayli_eksi AS e FROM stok_hareketi WHERE uretim_emri_id = $1 AND cikis_nedeni = 'sevk' ORDER BY id", [id]);
    assert.deepEqual(satirlar.map((x) => x.e), [false, true]);
  });

  test('147 b: karar bekleyen ve karantinadaki parça sevk edilmez; red parça çıkar, açıklaması söyler, geri alınır', async () => {
    const id = await bitenEmir(2);
    const firmaId = await musteriKur();
    const s: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '2', firmaId };
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const kaliteYap = (k: string) => o().sahip.sorgu(
      'UPDATE stok_bakiye b SET kalite_durumu = $1 FROM stok_parti p WHERE p.id = b.parti_id AND p.uretim_emri_id = $2', [k, id]);

    await kaliteYap('karar_bekliyor');
    await assert.rejects(gecis(s, 'planlandi', 'yolda'), (h: { message: string }) => /2 adet kalite kararı bekliyor ya da karantinada/.test(h.message));
    await kaliteYap('serbest');
    const konumYap = (konumId: number) => o().sahip.sorgu(
      'UPDATE stok_bakiye b SET konum_id = $1 FROM stok_parti p WHERE p.id = b.parti_id AND p.uretim_emri_id = $2', [konumId, id]);
    const istasyon = (await o().sahip.tek<{ id: number }>(
      'SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1', [id]))!.id;
    const karantina = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'US-KRN', 'karantina' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await konumYap(karantina);
    await assert.rejects(gecis(s, 'planlandi', 'yolda'), (h: { message: string }) => /karantinada/.test(h.message));
    await konumYap(istasyon);

    await kaliteYap('red');
    assert.deepEqual(await gecis(s, 'planlandi', 'yolda'), [`Emir ${emirNo}: 2 adet red parça sevk edildi.`]);
    assert.equal(await bakiye('k.tur', 'yolda', id), 2);
    const aciklama = await o().sahip.tek<{ a: string }>("SELECT aciklama AS a FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'transfer' ORDER BY id DESC LIMIT 1", [id]);
    assert.match(aciklama!.a, /yola çıktı · red parça$/);
    assert.deepEqual(await gecis(s, 'yolda', 'planlandi'), [], 'geri almada uyarı yok');
    assert.deepEqual([await bakiye('k.tur', 'yolda', id), await bakiye('k.id', istasyon, id)], [0, 2]);
  });

  test('sevkiyat işinin elle teslimi ve yeniden açılması bağ üzerinden stoğa yansır', async () => {
    const id = await bitenEmir(5);
    const firmaId = await musteriKur();
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('US Alıcı Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]))!.id;
    // Göçten önce düşmüş kayıt (otomatik): stok bugünkü gibi iş durumuyla oynar. Tüm işlerden bırakılanı depo çıkışı oynatır (962 a).
    await eskiKayit(id);
    const liste = await istek('planlama_proje', 'GET', '/sevkiyat/bekleyenler');
    const b = bekleyenlerCevabi.parse(liste.govde).bekleyenler.find((x) => x.kaynak === 'urun' && x.uretimEmriId === id)!;
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
    const c = await istek<{ is: { id: number } }>('depo', 'POST', `/sevkiyat/bekleyenler/${b.id}/ise-cevir`, {
      tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 120, paletSayisi: 2, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const durum = (d: string) => istek('depo', 'POST', `/sevkiyat/isler/${c.govde.is.id}/durum`, { durum: d, tarih, not: null });

    // 4707: müşteriye yoldaki parça haritada sevkiyattır, günü işin günüdür; teslimde kalkar.
    const disIsler = async () => (await istek<DisFirmalarCevabi>('depo', 'GET', '/stok/dis-firmalar')).govde.firmalar.find((x) => x.firmaId === firmaId)?.isler
      .map((i) => [i.yer, i.tur, Number(i.miktar), i.uretimEmriId, i.tarih, i.opNo]);
    const s: UrunSevkSatiri = { isId: c.govde.is.id, uretimEmriId: id, adet: '5', firmaId };
    await gecis(s, 'havuzda', 'yolda');
    assert.deepEqual(await disIsler(), [['yolda', 'sevkiyat', 5, id, null, null]], 'yola çıkmamış işin günü yazılmaz');
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda' WHERE id = $1", [c.govde.is.id]);
    assert.deepEqual(await disIsler(), [['yolda', 'sevkiyat', 5, id, tarih, null]]);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'havuzda' WHERE id = $1", [c.govde.is.id]);
    await gecis(s, 'yolda', 'havuzda');
    assert.equal((await durum('tamamlandi')).durum, 200);
    assert.equal(await disIsler(), undefined);
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await sevkCikisi(id)], [0, 5]);
    // İleri izlenebilirlik (Sevkiyat madde 4): ürün partisinin izi emrin sevklerini müşterisiyle verir.
    const parti = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_parti WHERE uretim_emri_id = $1', [id]))!.id;
    const iz = await istek<PartiIziCevabi>('depo', 'GET', `/stok/partiler/${parti}/iz`);
    assert.equal(iz.durum, 200, JSON.stringify(iz.govde));
    const firmaAdi = (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [firmaId]))!.ad;
    assert.deepEqual(partiIziCevabi.parse(iz.govde).sevkler.map((x) => [x.emirId, x.isId, x.gun, x.durum, Number(x.adet), x.firmaId, x.firmaAdi]),
      [[id, c.govde.is.id, tarih, 'tamamlandi', 5, firmaId, firmaAdi]]);
    assert.equal((await durum('havuzda')).durum, 200);
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await sevkCikisi(id)], [5, 0]);
  });

  test('962 a: Tüm işlerden bırakılan ürünü plan ve teslim değil depo çıkışı oynatır; çıkış geri alınır, kalem depoda yeniden bekler', async () => {
    const id = await bitenEmir(5);
    const firmaId = await musteriKur();
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('US Depo Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]))!.id;
    const b = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(id)}`], tasima: 'biz' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const kalemId = b.govde.kalemIdleri[0]!;
    const tarih = await bugun();
    const c = await istek<{ is: { id: number } }>('depo', 'POST', `/sevkiyat/bekleyenler/${kalemId}/ise-cevir`, isGovdesi(tarih, nokta));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const isId = c.govde.is.id;
    assert.match((await depoListesi()).find((x) => x.kalemId === kalemId)?.neden ?? '', /^Araca verilmesi bekleniyor/, 'araca verilmeden de listededir (5416); araç yüklemesinin çıkışı planı bekler');
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${kalemId}/cikis`)).durum, 409);

    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${isId}/tetikle`)).durum, 200);
    const satir = (await depoListesi()).find((x) => x.kalemId === kalemId);
    assert.deepEqual(satir && [satir.is, satir.kaynak, satir.adet, satir.firmaId, satir.malzemeId], ['cikis', 'urun', '5.0000', firmaId, urunNo]);
    assert.equal((await istek('operator', 'POST', `/stok/depo-sevk/${kalemId}/cikis`)).durum, 403);
    const cikis = await istek('depo', 'POST', `/stok/depo-sevk/${kalemId}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    assert.equal(depoCikisCevabi.parse(cikis.govde).hareketIdler.length, 1);
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await sevkCikisi(id), await kalemAsamasi(kalemId)], [0, 5, 'tamamlandi']);
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${kalemId}/cikis`)).durum, 409, 'ikinci çıkış yok');
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${isId}/durum`, { durum: 'tamamlandi', tarih, not: null })).durum, 200);
    assert.equal(await sevkCikisi(id), 5, 'teslim ikinci kez düşmez');

    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${kalemId}/geri-al`)).durum, 403, '1387 a: geri alma yalnız müdürde');
    const geri = await istek('mudur', 'POST', `/stok/depo-sevk/${kalemId}/geri-al`);
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual([await bakiye('k.tur', 'istasyon', id), await sevkCikisi(id), await kalemAsamasi(kalemId)], [5, 0, 'depoda']);
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${kalemId}/cikis`)).durum, 200);
    assert.equal(await sevkCikisi(id), 5);
  });

  // 5313: koli etiketinin lotu. İkinci lot, bölünmüş üretimdeki gibi emrin kendi refakat partisine bağlı lottur.
  const ikinciLot = async (emirId: number, adet: string): Promise<string> => {
    const lotNo = `ORN-LOT-B-${String(emirId)}`;
    const konumId = (await o().sahip.tek<{ id: number }>(
      'SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.miktar > 0', [emirId]))!.id;
    const refakat = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 90, $2, $3, $4, $5) RETURNING id::int AS id', [emirId, urunNo, yoneticiId, lotNo, Number(adet)]))!.id;
    const partiId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id', [urunNo, lotNo, emirId, yoneticiId, refakat]))!.id;
    await o().vt.tx(async (db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $4) RETURNING id),
           h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi, parti_id, parti_secimi)
                 VALUES (now(), 'giris', $1, $2, $3, $4, 'mal_kabul', $5, 'kisi') RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [urunNo, konumId, adet, yoneticiId, partiId]);
      await bakiyeDegistir(db, { malzemeId: urunNo, konumId, partiId, kaliteDurumu: 'serbest', fark: binde(adet) });
    });
    return lotNo;
  };
  const ilkLot = async (emirId: number): Promise<string> => (await o().sahip.tek<{ no: string }>(
    'SELECT lot_no AS no FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id LIMIT 1', [emirId, urunNo]))!.no;
  const etiketLotlari = async (kalem: { kalemId: number; isId?: number; uretimEmriId: number; adet: string | null }): Promise<string[]> =>
    (await o().vt.tx((db) => sevkKalemlerininLotlari(db, [{ isId: null, ...kalem }]))).get(kalem.kalemId)!.toSorted();
  const kaliteYap = (lotNo: string, k: string) => o().sahip.sorgu('UPDATE stok_bakiye b SET kalite_durumu = $1 FROM stok_parti p WHERE p.id = b.parti_id AND p.lot_no = $2', [k, lotNo]);

  test('5313: parçalı depo çıkışında her sevkin etiketi kendi lotunu verir; geri alınan çıkışın lotu sayılmaz', async () => {
    const id = await bitenEmir(6);
    const [a, b] = [await ilkLot(id), await ikinciLot(id, '4')];
    const birakma = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(id)}`], tasima: 'firma' });
    assert.equal(birakma.durum, 200, JSON.stringify(birakma.govde));
    const birinci = birakma.govde.kalemIdleri[0]!;
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 10 WHERE id = $1', [birinci]);
    assert.deepEqual(await etiketLotlari({ kalemId: birinci, uretimEmriId: id, adet: '10' }), [a, b].toSorted(), 'çıkmadan önce iki lot da konabilir');

    const cikis = await istek('depo', 'POST', `/stok/depo-sevk/${birinci}/cikis`, { adet: 6 });
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    const kalan = (await o().sahip.tek<{ id: number }>("SELECT id::int AS id FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND depo_zamani IS NULL AND kaldirildi IS NULL", [id]))!.id;
    assert.notEqual(kalan, birinci);
    const ikisi = () => Promise.all([etiketLotlari({ kalemId: birinci, uretimEmriId: id, adet: '6' }), etiketLotlari({ kalemId: kalan, uretimEmriId: id, adet: '4' })]);
    assert.deepEqual(await ikisi(), [[a], [b]], 'çıkan sevk kendi hareketinden, bekleyen sevk stokta kalandan okunur');
    // Kalan kalem yeniden bırakılınca depoya düşer.
    const kalaniBirak = await istek('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`kalem:${String(kalan)}`], tasima: 'firma' });
    assert.equal(kalaniBirak.durum, 200, JSON.stringify(kalaniBirak.govde));
    const ikinci = await istek('depo', 'POST', `/stok/depo-sevk/${kalan}/cikis`);
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    assert.deepEqual(await ikisi(), [[a], [b]], 'emrin bütün lotları değil, sevkin kendi çıkışı');

    const geri = await istek('mudur', 'POST', `/stok/depo-sevk/${kalan}/geri-al`);
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual(await ikisi(), [[a], [b]], 'geri alınan çıkışın lotu stokta durur');
    await kaliteYap(b, 'karar_bekliyor');
    assert.deepEqual(await ikisi(), [[a], []], 'geri alınan çıkışın lotu hareketten okunmaz; stokta uygun lot yoksa boş');
    await kaliteYap(b, 'red');
    assert.deepEqual((await ikisi())[1], []);
    const red = await istek('depo', 'POST', `/stok/depo-sevk/${kalan}/cikis`);
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    assert.deepEqual((await ikisi())[1], [b], 'red parça çıktıysa lotu yazılır');
  });

  test('5313: çıkıştan önce karar bekleyen lot yalnız serbest parça yetmiyorsa sayılır; iki lottan çıkan sevk ikisini de verir; stoğu ve lotu olmayan emir boştur', async () => {
    const id = await bitenEmir(6);
    const [a, b] = [await ilkLot(id), await ikinciLot(id, '4')];
    const kalem = { kalemId: 2147483001, uretimEmriId: id };
    assert.deepEqual(await etiketLotlari({ ...kalem, adet: '5' }), [a, b].toSorted());
    await kaliteYap(b, 'karar_bekliyor');
    const emrinki = (await o().sahip.tek<{ id: number }>('SELECT id::int AS id FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1', [id]))!.id;
    assert.deepEqual(await etiketLotlari({ kalemId: emrinki, uretimEmriId: id, adet: '6' }), [a]);
    assert.deepEqual(await etiketLotlari({ ...kalem, adet: '4' }), [a, b].toSorted(), 'iki sevk 10 adet bekliyor: eksik 4 adet kararı bekleyen lottan tamamlanabilir');
    await kaliteYap(b, 'serbest');
    const s: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '8', firmaId: await musteriKur() };
    await gecis(s, 'planlandi', 'yolda');
    assert.deepEqual(await etiketLotlari({ ...kalem, isId: s.isId, adet: '8' }), [a, b].toSorted(), 'eski düzende yola çıkış hareketinden');
    assert.deepEqual(await etiketLotlari({ ...kalem, isId: ++isNo, adet: '2' }), [b], 'aynı emrin başka sevki stokta kalanı görür');
    await gecis(s, 'yolda', 'tamamlandi');
    assert.deepEqual(await etiketLotlari({ ...kalem, isId: s.isId, adet: '8' }), [a, b].toSorted());
    assert.deepEqual(await etiketLotlari({ kalemId: 2147483002, uretimEmriId: 2147483003, adet: '1' }), []);
  });

  test('5313: aynı emrin iki sevki birlikte beklerken etiket, çıkışın almayacağı lotu tek lot diye yazmaz', async () => {
    const id = await bitenEmir(6);
    const [a, b] = [await ilkLot(id), await ikinciLot(id, '4')];
    // İlk lot sevkiyat alanında durur: çıkış önce onu alır, ikinci sevke öteki lot kalır.
    const alan = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'ORN-SEVK-5313', 'sevkiyat' FROM stok_depo RETURNING id::int AS id"))!.id;
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 FROM stok_parti p WHERE p.id = parti_id AND p.lot_no = $2', [alan, a]);
    const birakma = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(id)}`], tasima: 'firma' });
    assert.equal(birakma.durum, 200, JSON.stringify(birakma.govde));
    const birinci = birakma.govde.kalemIdleri[0]!;
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 10 WHERE id = $1', [birinci]);
    const bol = await istek<{ yeniId: number }>('planlama_proje', 'POST', `/sevkiyat/bekleyenler/${birinci}/bol`, { adet: '4' });
    assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
    const ikinci = bol.govde.yeniId;
    const ikisi = () => Promise.all([etiketLotlari({ kalemId: birinci, uretimEmriId: id, adet: '6' }), etiketLotlari({ kalemId: ikinci, uretimEmriId: id, adet: '4' })]);
    const once = await ikisi();
    for (const k of [birinci, ikinci]) assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${k}/cikis`)).durum, 200);
    assert.deepEqual(await ikisi(), [[a], [b]]);
    assert.ok(once[0].includes(a) && once[1].includes(b), `çıkıştan önce basılan: ${JSON.stringify(once)}`);
  });

  test('5313: çıkışı yazılmış ama stoktan parça almamış sevkin etiketine sonradan uygun olan lot yazılmaz', async () => {
    const id = await bitenEmir(6);
    const a = await ilkLot(id);
    await kaliteYap(a, 'karar_bekliyor');
    const birakma = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(id)}`], tasima: 'firma' });
    assert.equal(birakma.durum, 200, JSON.stringify(birakma.govde));
    const kalemId = birakma.govde.kalemIdleri[0]!;
    // Erken çıkışta eldeki kadarı çıkar; hiçbiri uygun değilse kalem hareketsiz çıkmış olur.
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = now(), depo_kisi_id = $2 WHERE id = $1", [kalemId, yoneticiId]);
    await kaliteYap(a, 'serbest');
    // Aynı emrin 2 adetlik öteki sevki hâlâ bekler: alandaki lot ona yeter, çıkmış sayılan 6 adet onun beklediğine katılmaz.
    const alan = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'ORN-SEVK-5313-B', 'sevkiyat' FROM stok_depo RETURNING id::int AS id"))!.id;
    await ikinciLot(id, '4');
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 FROM stok_parti p WHERE p.id = parti_id AND p.lot_no = $2', [alan, a]);
    assert.deepEqual(await etiketLotlari({ kalemId: 2147483006, uretimEmriId: id, adet: '2' }), [a]);
    const birlikte = await o().vt.tx((db) => sevkKalemlerininLotlari(db, [{ kalemId, isId: null, uretimEmriId: id, adet: '6' }, { kalemId: 2147483006, isId: null, uretimEmriId: id, adet: '2' }]));
    assert.deepEqual([...birlikte.values()], [[], [a]]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET depo_zamani = NULL, depo_kisi_id = NULL WHERE id = $1', [kalemId]);
    assert.deepEqual(await etiketLotlari({ kalemId, uretimEmriId: id, adet: '6' }), [a]);
  });

  test('5313: etikette yalnız emrin gerçekten bekleyen sevkleri toplanır: kaldırılan, işi iptal edilen, yola çıkmış ve başka emrin sevki sayılmaz; adedi bilinmeyen sayılır', async () => {
    const [id, baska] = [await bitenEmir(6), await bitenEmir(9)];
    const [a, b] = [await ilkLot(id), await ikinciLot(id, '4')];
    const alan = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'ORN-SEVK-5313-C', 'sevkiyat' FROM stok_depo RETURNING id::int AS id"))!.id;
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 FROM stok_parti p WHERE p.id = parti_id AND p.lot_no = $2', [alan, a]);
    const ana = (await o().sahip.tek<{ id: number }>("UPDATE sevkiyat_bekleyen SET adet = 6 WHERE kaynak = 'urun' AND uretim_emri_id = $1 RETURNING id", [id]))!.id;
    const etiket = async () => {
      const m = await o().vt.tx((db) => sevkKalemlerininLotlari(db, [{ kalemId: ana, isId: null, uretimEmriId: id, adet: '6' }, { kalemId: 2147483007, isId: null, uretimEmriId: baska, adet: '9' }]));
      return m.get(ana)!.toSorted();
    };
    assert.deepEqual(await etiket(), [a], 'öteki emrin 9 adedi bu emrin beklediğine katılmaz');
    const kalem = async (adet: string | null, isId: number | null = null, kaldiran: number | null = null) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO sevkiyat_bekleyen (kaynak, uretim_emri_id, adet, ust_bekleyen_id, yon, is_id, kaldiran_kisi_id, kaldirildi, serbest_zamani, tasima, son_yazan_yer, son_yazan_zamani)
       SELECT 'urun', $1, $2, $3, 'gidis', $4, $5::int, CASE WHEN $5::int IS NULL THEN NULL ELSE now() END, hazir_zamani, 'biz', 'otomatik', hazir_zamani FROM sevkiyat_bekleyen WHERE id = $3 RETURNING id`,
      [id, adet, ana, isId, kaldiran]))!.id;
    const nokta = (await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) SELECT 'ORN Nokta 5313', 'musteri', 39.95, 32.75, min(id) FROM musteri_tedarikci_firma RETURNING id"))!.id;
    const yeniIs = async () => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi) VALUES ('2026-11-10', '2026-11-10', 'teslimat', $1, 10, 1) RETURNING id", [nokta]))!.id;
    await kalem('4', null, yoneticiId);
    assert.deepEqual(await etiket(), [a], 'listeden kaldırılan');
    const iptalIs = await yeniIs();
    await kalem('4', iptalIs);
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET iptal_edildi = now() WHERE id = $1', [iptalIs]);
    assert.deepEqual(await etiket(), [a], 'işi iptal edilen');
    const son = await kalem(null);
    assert.deepEqual(await etiket(), [a, b].toSorted(), 'adedi bilinmeyen sevk');
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 4 WHERE id = $1', [son]);
    assert.deepEqual(await etiket(), [a, b].toSorted(), 'bekleyen ikinci sevk');
    // Eski düzende yola çıkan sevkin parçası hareketle çıkar, depo çıkışı yazılmaz.
    const yolaIs = await yeniIs();
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE id = $1', [son, yolaIs]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $1 FROM stok_parti p WHERE p.id = parti_id AND p.lot_no = $2', ['karar_bekliyor', a]);
    await gecis({ isId: yolaIs, uretimEmriId: id, adet: '3', firmaId: null }, 'planlandi', 'tamamlandi');
    await o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $1 FROM stok_parti p WHERE p.id = parti_id AND p.lot_no = $2', ['serbest', a]);
    assert.deepEqual(await etiket(), [a], 'hareketi olan sevk artık beklemez');
  });

  test('5313: yola çıkışta stok taşınmamış sevkin lotu teslim hareketinden okunur', async () => {
    const id = await bitenEmir(6);
    const [a, b] = [await ilkLot(id), await ikinciLot(id, '4')];
    const s: UrunSevkSatiri = { isId: ++isNo, uretimEmriId: id, adet: '6', firmaId: null };
    await gecis(s, 'planlandi', 'tamamlandi');
    assert.deepEqual(await etiketLotlari({ kalemId: 2147483004, uretimEmriId: id, isId: s.isId, adet: '6' }), [a]);
    assert.deepEqual(await etiketLotlari({ kalemId: 2147483005, uretimEmriId: id, isId: ++isNo, adet: '4' }), [b]);
  });

  test('5313: etiket lotlarının sorgu sayısı kalem sayısıyla artmaz', async () => {
    const emirler = [await bitenEmir(2), await bitenEmir(2), await bitenEmir(2)];
    const say = (kalemler: { kalemId: number; isId: number | null; uretimEmriId: number; adet: string }[]) => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad) => { const d: unknown = Reflect.get(h, ad); return typeof d === 'function' ? (...a: unknown[]): unknown => { n += 1; return Reflect.apply(d, h, a); } : d; } });
      const lotlar = await sevkKalemlerininLotlari(sayan, kalemler);
      return { n, lotlar };
    });
    const satir = (uretimEmriId: number, i: number) => ({ kalemId: 2147482000 + i, isId: null, uretimEmriId, adet: '2' });
    const [bir, uc] = [await say([satir(emirler[0]!, 0)]), await say(emirler.map(satir))];
    assert.equal(uc.n, bir.n);
    assert.deepEqual([...uc.lotlar.values()], await Promise.all(emirler.map(async (e) => [await ilkLot(e)])));
  });

  // Aynı iş iki listede: Depo işleri satırı ve Üretim emri işlerinde emrin altındaki satır.
  const ikiListede = async (emirId: number) => {
    const depo = islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde).satirlar.filter((x) => x.emir?.id === emirId);
    const emir = uretimEmriIsleriCevabi.parse((await istek('depo', 'GET', '/stok/uretim-emri-isleri')).govde).satirlar.find((x) => x.emirId === emirId);
    return { depo, isler: emir?.isler ?? [], konumlar: emir?.konumlar };
  };
  const urunKalemi = async (emirId: number) => (await o().sahip.tek<{ id: number }>("SELECT id::int AS id FROM sevkiyat_bekleyen WHERE kaynak = 'urun' AND uretim_emri_id = $1", [emirId]))!.id;
  const istasyonAdi = async (emirId: number) => (await o().sahip.tek<{ ad: string }>(
    'SELECT COALESCE(k.ad, k.kod) AS ad FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id WHERE p.uretim_emri_id = $1 AND b.miktar > 0', [emirId]))!.ad;

  test('4746, 5416: biten ürün çıkana kadar iki listede de yeriyle ve gönderme düğmesiyle durur; araca verilince neyi beklediği değişir, satır tek kalır', async () => {
    const id = await bitenEmir(5);
    const kalem = await urunKalemi(id);
    const yer = `${await istasyonAdi(id)} 5`;
    const once = await ikiListede(id);
    const alanlar = (l: typeof once.depo) => l.map((x) => [x.anahtar, x.durum, x.nereden, x.miktar, x.birak, x.eylemler.map((e) => e.anahtar)]);
    const birakilacak = [[`urun-sevki:${String(kalem)}`, 'Gidecek', yer, '5', `kalem:${String(kalem)}`, ['sevkiyata-birak']]];
    assert.deepEqual([alanlar(once.depo), alanlar(once.isler)], [birakilacak, birakilacak]);
    assert.deepEqual(once.konumlar, [{ yer: await istasyonAdi(id), adet: 5 }], 'lotsuz emirde de adetlerin yeri yazar');

    assert.equal((await istek('depo', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [once.depo[0]!.birak], tasima: 'biz' })).durum, 200);
    const sonra = await ikiListede(id);
    const bekleyen = [[`sevk:${String(kalem)}`, 'Gidecek', yer, '5.0000', undefined, ['sevk-et']]];
    assert.deepEqual([alanlar(sonra.depo), alanlar(sonra.isler)], [bekleyen, bekleyen]);
    assert.equal(sonra.depo[0]!.neden, 'Araca verilemiyor: firmanın haritada yeri yok. Beklenen: sevkiyat.');

    const firmaId = await musteriKur();
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('US İki Liste Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]))!.id;
    const c = await istek<{ is: { id: number } }>('depo', 'POST', `/sevkiyat/bekleyenler/${kalem}/ise-cevir`, isGovdesi(await bugun(), nokta));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const planli = await ikiListede(id);
    assert.deepEqual([planli.depo.length, planli.depo[0]!.neden], [1, 'Araca verilmesi bekleniyor. Beklenen: sevkiyat.']);
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${c.govde.is.id}/tetikle`)).durum, 200);
    const depoda = await ikiListede(id);
    const cikis = [[`sevk:${String(kalem)}`, yer, ['sevk-et']]];
    assert.deepEqual([depoda.depo, depoda.isler].map((l) => l.map((x) => [x.anahtar, x.nereden, x.eylemler.map((e) => e.anahtar)])), [cikis, cikis], 'aynı ürün iki satır olmaz');
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${kalem}/cikis`)).durum, 200);
    assert.deepEqual((await ikiListede(id)).depo, []);
  });

  test('4746: firmanın Yolda konumundaki ürün, depodan çıkacak ürünün yerine yazılmaz', async () => {
    const id = await bitenEmir(5);
    await gecis({ isId: ++isNo, uretimEmriId: id, adet: '2.0000', firmaId: await musteriKur() }, 'planlandi', 'yolda');
    const l = await ikiListede(id);
    const istasyondaki = (await o().sahip.tek<{ ad: string }>(
      "SELECT COALESCE(k.ad, k.kod) AS ad FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id WHERE p.uretim_emri_id = $1 AND b.miktar > 0 AND k.tur = 'istasyon'", [id]))!.ad;
    assert.deepEqual([l.depo, l.isler].map((x) => x.map((s) => s.nereden)), [[`${istasyondaki} 3`], [`${istasyondaki} 3`]]);
  });

  test('4746, 5416: iptal edilen emrin ürünü bırakılacak iş olmaz; araç bekleyen bırakılmış ürünü de depodan istenmez', async () => {
    for (const birakilmis of [false, true]) {
      const id = await bitenEmir(2);
      if (birakilmis) {
        const c = await istek<{ kalemIdleri: number[] }>('depo', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`kalem:${String(await urunKalemi(id))}`], tasima: 'biz' });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      assert.equal((await ikiListede(id)).depo.length, 1);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE id = $1", [id]);
      assert.deepEqual((await ikiListede(id)).depo, []);
    }
  });

  test('4746 Risk: iki listeden aynı anda "Sevkiyata bırak" tek kalem bırakır; ikincisi kilitte bekler ve reddedilir', async () => {
    const id = await bitenEmir(3);
    const kalem = await urunKalemi(id);
    const basis = (anahtar: string) => istek('depo', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima: 'firma' });
    const ikisi = await o().vt.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM sevkiyat_bekleyen WHERE id = $1 FOR UPDATE', [kalem]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const basilan = [basis(`kalem:${String(kalem)}`), basis(`urun:${String(id)}`)];
      await kilitteBekleyenler(o().sahip, pid, 2);
      return basilan;
    });
    assert.deepEqual((await Promise.all(ikisi)).map((c) => c.durum).sort(), [200, 409]);
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE kaynak = 'urun' AND uretim_emri_id = $1", [id]))!.n, 1);
    assert.deepEqual((await ikiListede(id)).depo.map((x) => x.anahtar), [`sevk:${String(kalem)}`], 'firma alır: doğrudan depo çıkışı');
  });

  test('945 a: erken çıkış eldeki kadarını uyarıyla çıkarır; firma taşımasında bırakma tetiktir; elle geliş mal kabulle kısmen, sonra tam kapanır', async () => {
    const m = await makineKur();
    const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanicilar.get('planlama_proje')!, {
      projeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo), isEmirleri: [adim({ tur: 'makine', id: m })],
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 3 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    const b = await istek<{ kalemIdleri: number[] }>('depo', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(id)}`], tasima: 'firma', erkenGerekce: 'Müşteri eldekini bugün istedi' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const kalemId = b.govde.kalemIdleri[0]!;
    assert.ok((await depoListesi()).some((x) => x.kalemId === kalemId && x.erken && x.tasima === 'firma'), 'firma taşımasında bırakma tetiktir');
    const cikis = await istek('depo', 'POST', `/stok/depo-sevk/${kalemId}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    assert.equal(await sevkCikisi(id), 3);

    const firmaId = await musteriKur();
    const tarih = await bugun();
    sayac += 1;
    const sarf = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'US-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`us-sarf-${sayac}`, 100 + sayac, JSON.stringify({ id: `us-sarf-${sayac}`, com: { ad: 'Deneme sarf' } }), yoneticiId]))!.no;
    const elle = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/elle', {
      tur: 'kalibrasyon', yon: 'gelis', firmaId, malzemeNo: sarf, adet: '5', istenenTarih: tarih, aciklama: 'Kalibrasyondan dönüş', tasima: 'firma', donusTarihi: null,
    });
    assert.equal(elle.durum, 200, JSON.stringify(elle.govde));
    const gelis = elle.govde.kalemIdleri[0]!;
    const kabul = (miktar: string, sevkKalemiId: number) => istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: sarf, miktar, sevkKalemiId }] });
    assert.equal((await kabul('1', kalemId)).durum, 409, 'gidiş kalemi kabul edilmez');
    const k1 = await kabul('2', gelis);
    assert.equal(k1.durum, 200, JSON.stringify(k1.govde));
    const s1 = (await depoListesi()).find((x) => x.kalemId === gelis);
    assert.deepEqual(s1 && [s1.is, s1.kabulAdet], ['kabul', '2.0000'], 'kısmi kabulde kalem açık');
    const k2 = await istek<{ belge: { id: number } }>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: sarf, miktar: '3', sevkKalemiId: gelis }] });
    assert.equal(k2.durum, 200, JSON.stringify(k2.govde));
    assert.equal(await kalemAsamasi(gelis), 'tamamlandi');
    assert.equal((await kabul('1', gelis)).durum, 409, 'kapanan kalem yeniden kabul edilmez');

    // B-4 (1405 a): mal kabul düzeltmesi satırın kabulünü kalemden geri alır; kalem depoda yeniden bekler, yeni satır ona yeniden bağlanır.
    const duzelt = (ad: string, satirlar: unknown[]) => istek(ad, 'POST', `/stok/mal-kabuller/${String(k2.govde.belge.id)}/duzelt`, { satirlar });
    assert.equal((await duzelt('operator', [])).durum, 403, 'geri alma işlemi olmayan düzeltemez');
    assert.equal(await kalemAsamasi(gelis), 'tamamlandi', 'reddedilen düzeltme kalemi değiştirmez');
    const d = await duzelt('mudur', [{ malzemeId: sarf, miktar: '1', sevkKalemiId: gelis }]);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    const s2 = (await depoListesi()).find((x) => x.kalemId === gelis);
    assert.deepEqual(s2 && [s2.is, s2.kabulAdet], ['kabul', '3.0000'], '2 + 3 kabul, 3 geri alındı, düzeltmede 1 yeniden kabul: kalem açık');
    assert.equal((await kabul('2', gelis)).durum, 200);
    assert.equal(await kalemAsamasi(gelis), 'tamamlandi');
  });
  test('3429-3 F4b (Risk K1): satış kaleminin depo çıkışı sevk bekleyen emrin partisine dokunmaz; eksik emirsiz bakiyede eksiye düşer', async () => {
    const id = await bitenEmir(5);
    const firmaId = await musteriKur();
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('US Satış Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]))!.id;
    const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    await o().vt.tx(async (db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
           h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi)
                 VALUES (now(), 'giris', $1, $2, 2, $3, 'mal_kabul') RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [urunNo, kabul, yoneticiId]);
      await bakiyeDegistir(db, { malzemeId: urunNo, konumId: kabul, partiId: null, kaliteDurumu: 'serbest', fark: binde('2') });
    });
    sayac += 1;
    const siparisId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 3, 20, $3, $3, now()) RETURNING id`, [`ORN-US-${String(sayac)}`, firmaId, yoneticiId]))!.id;
    const satirId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 4, 5, 'stok') RETURNING id",
      [siparisId, urunNo]))!.id;
    const b = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`siparis:${String(satirId)}`], tasima: 'biz' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const kalemId = b.govde.kalemIdleri[0]!;
    const c = await istek<{ is: { id: number } }>('depo', 'POST', `/sevkiyat/bekleyenler/${kalemId}/ise-cevir`, isGovdesi(await bugun(), nokta));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${c.govde.is.id}/tetikle`)).durum, 200);
    const emirStogu = async () => Number((await o().sahip.tek<{ m: string }>(
      'SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1', [id]))!.m);
    const emirsiz = async () => Number((await o().sahip.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL', [urunNo]))!.m);
    assert.deepEqual([await emirStogu(), await emirsiz()], [5, 2]);
    const cikis = await istek<{ uyarilar?: string[] }>('depo', 'POST', `/stok/depo-sevk/${kalemId}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    assert.deepEqual([await emirStogu(), await emirsiz()], [5, -2], 'sevk bekleyen emrin partisi müşterisine kalır');
    assert.ok(cikis.govde.uyarilar?.some((u) => u.includes('2 adet stokta yoktu')), JSON.stringify(cikis.govde));
  });
});
