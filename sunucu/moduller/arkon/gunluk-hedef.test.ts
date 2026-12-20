import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { gunlukHedefCevabi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import type { GunlukHedefCevabi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';

const PAROLA = 'dogru-parola-1';
// Saate bağlı olmasın: sabit, geçmiş bir gün; plan yeri o günün 09:00-11:00'ı (tesis saati).
const TARIH = '2026-03-10';

interface Cevap<T = unknown> { durum: number; govde: T }

// 4640: Üretim > Günlük hedef okuma ucu. Plan yeri olan makine satırında iş görünür; Pano yetkisi olmayan 403, oturumsuz 401.
describe('arkon günlük hedef (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  let yonetici = '';
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sahip = (): TestVeritabani['sahip'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam.sahip;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  async function istek<T = unknown>(cerez: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const cevap = await app.inject({
      method: yontem, url: `/api${yol}`, headers: cerez ? { cookie: cerez } : {}, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: cevap.statusCode, govde: (cevap.body ? cevap.json() : undefined) as T };
  }

  async function kisiKur(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const gecici = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]);
    if (!yoneticiRolu || !gecici) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, gecici.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
    });
    return girisCerezi(kullaniciAdi);
  }

  async function makineKur(): Promise<{ id: number; kod: string }> {
    const merkez = await istek<{ id: number }>(yonetici, 'POST', '/is-merkezleri', { kod: `GM${(sayac += 1)}`, ad: 'Hedef merkezi' });
    const ist = await istek<{ id: number }>(yonetici, 'POST', '/istasyonlar', { kod: `GI${(sayac += 1)}`, ad: 'Hedef istasyonu', isMerkeziId: merkez.govde.id, tip: 'talasli' });
    assert.equal(ist.durum, 200, JSON.stringify(ist.govde));
    const kod = `GK${(sayac += 1)}`;
    return { id: (await sahip().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'Tezgah', ist.govde.id]))!.id, kod };
  }

  async function emirKur(makineId: number): Promise<{ isEmriId: number; emirNo: string }> {
    sayac += 1;
    const tip = (await sahip().tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [`GT${sayac}`, 'Deneme tipi', 'TAL']))!.id;
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GHD-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'GHD-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ghd-${sayac}`, sayac, JSON.stringify({ id: `ghd-${sayac}`, com: { ad: `Hedef ${sayac}` } }), yoneticiId],
    ))!.no;
    await sahip().sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2)", [kart, yoneticiId]);
    const revizyon = (await sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const { uretimEmriId } = await vt().tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId: denemeProjeId, malzemeNo: kart, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Freze', operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '30', birimSureDk: '5',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    const isEmriId = (await sahip().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [uretimEmriId]))!.id;
    await sahip().sorgu(
      `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id)
       VALUES ($1, $2, NULL, $3::timestamptz, $4::timestamptz, $5)`,
      [isEmriId, makineId, `${TARIH}T09:00:00+03:00`, `${TARIH}T11:00:00+03:00`, yoneticiId],
    );
    const emirNo = (await sahip().tek<{ emir_no: string }>('SELECT emir_no FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.emir_no;
    return { isEmriId, emirNo };
  }

  const hedefler = (cerez: string | null, tarih = TARIH): Promise<Cevap<GunlukHedefCevabi>> =>
    istek<GunlukHedefCevabi>(cerez, 'GET', `/arkon/gunluk-hedefler?tarih=${tarih}`);

  before(async () => {
    ortam = await testVeritabaniKur('arkongunlukhedef');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ARKON.GH', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    yonetici = await girisCerezi('yonetici');
  });

  after(async () => {
    await ortam?.kaldir();
  });

  test('plan yeri olan makine satırında iş görünür; başka günde görünmez; cevap sözleşmeye uyar', async () => {
    const makine = await makineKur();
    const bos = await makineKur();
    const is = await emirKur(makine.id);

    const r = await hedefler(yonetici);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(gunlukHedefCevabi.safeParse(r.govde).success, true);
    assert.equal(r.govde.tarih, TARIH);
    const satir = r.govde.kaynaklar.find((k) => k.tur === 'makine' && k.id === makine.id);
    assert.ok(satir, 'aktif makine satırı gelir');
    assert.equal(satir.kod, makine.kod);
    assert.equal(satir.istasyon, 'Hedef istasyonu');
    assert.deepEqual(satir.isler.map((x) => [x.isEmriId, x.emirNo, x.opNo, x.durum, x.planDisi]), [[is.isEmriId, is.emirNo, 10, 'bekliyor', false]]);
    assert.equal(satir.isler[0]!.planBaslangic, new Date(`${TARIH}T09:00:00+03:00`).toISOString());
    assert.equal(satir.yapilan, 0);
    assert.equal(satir.kesin, null, 'başlamamış işte kesin hedef yoktur');
    const bosSatir = r.govde.kaynaklar.find((k) => k.tur === 'makine' && k.id === bos.id);
    assert.ok(bosSatir);
    assert.deepEqual(bosSatir.isler, []);
    assert.notEqual(bosSatir.neden, null, 'işi olmayan makinede neden yazılır, sıfır uydurulmaz');
    assert.equal(bosSatir.planlanan, null);

    const ertesi = await hedefler(yonetici, '2026-03-11');
    assert.equal(ertesi.durum, 200);
    assert.deepEqual(ertesi.govde.kaynaklar.find((k) => k.tur === 'makine' && k.id === makine.id)?.isler, []);
  });

  test('reddedilen: Pano yetkisi olmayan 403; oturumsuz 401; geçersiz tarih 400', async () => {
    const yetkisiz = await kisiKur(`ghy${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);
    assert.equal((await hedefler(yetkisiz)).durum, 403);
    const amir = await kisiKur(`gha${(sayac += 1)}`, ['arkon.amir']);
    assert.equal((await hedefler(amir)).durum, 200, 'Pano rolü olan okur');
    assert.equal((await hedefler(null)).durum, 401);
    assert.equal((await hedefler(yonetici, '2026-13-40')).durum, 400);
  });
});
