import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Talebim, TaleplerimCevabi, TalepKaydi as Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { firmaAdListesi, talepFirmalari } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
const TALEP_AC = 'satin-alma.talep-ac';
// Kişi başına işlemleri; adları testlerdeki rolü anlatır.
const KISILER = {
  acan: [TALEP_AC], acan2: [TALEP_AC], okur: [TALEP_AC, 'satin-alma.oku'], onaylar: [TALEP_AC, 'satin-alma.onayla'], fiyatci: [TALEP_AC, 'satin-alma.fiyat-oku'],
  yazar: [TALEP_AC, 'satin-alma.oku', 'satin-alma.yaz'], projeci: [TALEP_AC, 'projeler.oku'],
} as const;
type Kim = keyof typeof KISILER;

describe('5449: Talepler\'de tedarikçi ve müşteri adı, eski taleplerin okunması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let yonetici = '';
  let sira = 0;
  const cerez = {} as Record<Kim, string>;
  const kisi = {} as Record<Kim, number>;
  const o = () => ortam!.sahip;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const tamam = <T>(r: { statusCode: number; body: string; json: () => unknown }): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const post = async <T>(c: string, url: string, payload: unknown): Promise<T> =>
    tamam<T>(await app.inject({ method: 'POST', url: `/api${url}`, payload: payload as object, headers: { cookie: c, 'istek-kimligi': randomUUID() } }));
  const iste = (kim: Kim, ek = '') => app.inject({ method: 'GET', url: `/api/satin-alma-taleplerim?sinir=500&kapsam=hepsi${ek}`, headers: { cookie: cerez[kim] } });
  const liste = async (kim: Kim, ek = '') => tamam<TaleplerimCevabi>(await iste(kim, ek));
  const satiri = async (kim: Kim, id: string): Promise<Talebim> => (await liste(kim)).talepler.find((x) => x.id === id)!;
  const firmalari = async (kim: Kim, id: string) => (await satiri(kim, id)).tedarikciler;

  const firma = async (ad: string, tur = 'tedarikci') => {
    const f = (await post<{ firma: { id: number } }>(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad, tur })).firma;
    if (tur === 'tedarikci') await post(yonetici, '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 3, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
    return f.id;
  };
  const talepYaz = async (alan: { durum?: string; projeId?: number | null; acan?: Kim } = {}) => {
    const [t, k] = [randomUUID(), randomUUID()];
    sira += 1;
    await o().sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, proje_id)
                     VALUES ($1, 2099, $2, 'ORN talep', $3, $3, $4, '', $5)`, [t, 91000 + sira, kisi[alan.acan ?? 'acan'], alan.durum ?? 'taslak', alan.projeId ?? null]);
    await o().sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'ORN kalem', 10, 'adet')", [t, k]);
    return { t, k };
  };
  const teklifYaz = async (t: string, k: string, firmaId: number | null, ad: string) => {
    const q = randomUUID();
    await o().sorgu(`INSERT INTO satin_alma_teklif (talep_id, id, firma_id, tedarikci_adi, para_birimi, teklif_tarihi, termin_gun) VALUES ($1, $2, $3, $4, 'TRY', '2099-01-05', 7)`, [t, q, firmaId, ad]);
    await o().sorgu("INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, 7319.25)", [t, q, k]);
    return q;
  };
  const istekYaz = (t: string, firmaId: number) => o().sorgu("INSERT INTO satin_alma_teklif_istegi (talep_id, firma_id, gonderim) VALUES ($1, $2, '2099-01-04')", [t, firmaId]);
  let [firmaA, firmaB, firmaC, musteri, proje] = [0, 0, 0, 0, 0];

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('sa_talep_arama_5449');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await o().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    yonetici = await giris('yonetici');
    for (const [ad, islemler] of Object.entries(KISILER) as [Kim, readonly string[]][]) {
      const rol = (await o().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`ta_${ad}`]))!.id;
      for (const islem of islemler) await o().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
      kisi[ad] = await ortam.vt.tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        const k = await rolAta(db, yoneticiId, id, rol);
        for (const r of k.roller) if (r.id !== rol) await rolAl(db, yoneticiId, id, r.id);
        return id;
      });
      cerez[ad] = await giris(ad);
    }
    firmaA = await firma('ORN Tedarik A');
    firmaB = await firma('ORN Tedarik B');
    firmaC = await firma('ORN Tedarik C');
    musteri = await firma('ORN Müşteri', 'musteri');
    proje = (await o().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, durum, firma_id, olusturan_id) VALUES ('ORN-P1', 'ORN proje', 'aktif', $1, $2) RETURNING id", [musteri, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('K1, K12: istenen, teklif veren, sipariş verilen ve siparişi iptal edilen firma; kartsız firma yazılan adıyla, kartlı olan bugünkü adıyla bir kez', async () => {
    const { t, k } = await talepYaz({ durum: 'siparis_verildi' });
    await istekYaz(t, firmaC);
    await istekYaz(t, firmaA);
    const q = await teklifYaz(t, k, firmaA, 'ORN Eski Ad A');
    await teklifYaz(t, k, null, 'ORN Kartsız Firma');
    await o().sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2099-01-06')", [t, q]);
    await o().sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_tarihi, beklenen_teslim) VALUES ($1, $2, 'SP-ORN-1', '2099-01-07', '2099-02-01')", [t, q]);
    await o().sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet')", [t, q, k]);
    await o().sorgu(`INSERT INTO satin_alma_siparis_iptal_izi (eski_siparis_id, talep_id, teklif_id, no, firma_id, tedarikci_adi, para_birimi, tutar, satirlar, gerekce, kisi_id)
                     VALUES (990001, $1, $2, 'SP-ORN-0', $3, 'ORN Tedarik B', 'TRY', 7319.25, '[]', 'ORN gerekçe', $4)`, [t, randomUUID(), firmaB, yoneticiId]);
    const beklenen = ['ORN Kartsız Firma', 'ORN Tedarik A', 'ORN Tedarik B', 'ORN Tedarik C'];
    assert.deepEqual(await firmalari('okur', t), beklenen, 'başkasının talebinde de gelir');
    // Risk Ş1: süreç penceresinde firmayı gören herkes aramada da bulur.
    assert.deepEqual([await firmalari('onaylar', t), await firmalari('fiyatci', t)], [beklenen, beklenen]);
    const { t: bos } = await talepYaz();
    assert.deepEqual(await firmalari('okur', bos), [], 'firması olmayan talepte boş liste');
  });

  test('K2, K7: yalnız talep açanın kendi talebinde de alan yoktur, cevapta firma adı geçmez; fiyat hiç kimseye gelmez', async () => {
    const { t, k } = await talepYaz({ durum: 'degerlendirme' });
    await istekYaz(t, firmaB);
    await teklifYaz(t, k, firmaA, 'ORN Tedarik A');
    for (const kim of ['acan', 'acan2', 'projeci'] as const) {
      const r = await iste(kim);
      const x = tamam<TaleplerimCevabi>(r).talepler.find((y) => y.id === t)!;
      assert.equal(x.benim, kim === 'acan');
      assert.equal('tedarikciler' in x, false, kim);
      assert.doesNotMatch(r.body, /ORN Tedarik|tedarikciler/, kim);
    }
    for (const kim of ['okur', 'yazar', 'fiyatci'] as const) assert.doesNotMatch((await iste(kim)).body, /7319|73192/, kim);
  });

  test('K3: müşteri yalnız projeleri okuyana gider; talebi düzenleyebilen satın almacıya da gitmez', async () => {
    const { t } = await talepYaz({ projeId: proje });
    const { t: projesiz } = await talepYaz();
    assert.equal((await satiri('projeci', t)).musteri, 'ORN Müşteri');
    assert.equal((await satiri('projeci', projesiz)).musteri, null);
    const yazarin = await satiri('yazar', t);
    assert.ok(yazarin.duzenleme, 'yazar talebi bütün alanlarıyla alır');
    assert.deepEqual(yazarin.proje, { id: proje, kod: 'ORN-P1', ad: 'ORN proje' }, 'projenin firması proje alanında da taşınmaz');
    for (const kim of ['acan', 'acan2', 'okur', 'onaylar', 'fiyatci', 'yazar'] as const) {
      const r = await iste(kim);
      assert.equal('musteri' in tamam<TaleplerimCevabi>(r).talepler.find((x) => x.id === t)!, false, kim);
      assert.doesNotMatch(r.body, /ORN Müşteri/, kim);
    }
  });

  test('K12: birleştirilmiş kaynakta firma birleşik talepten, yalnız kaynağın kalemine dokunan istekten gelir', async () => {
    const ac = () => post<Talep>(cerez.yazar, '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN birleşecek', kategori: 'Kalite', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
      kalemler: [{ id: randomUUID(), katalogId: null, ad: 'ORN kalem', ozellik: '', miktar: '1', birim: 'adet', kategori: '' }],
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    });
    const [a, b] = [await ac(), await ac()];
    const m = await post<Talep>(cerez.yazar, '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [a.id, b.id] });
    const kalemi = (id: string) => m.kaynaklar!.find((x) => x.talepId === id)!.kalemIdleri;
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = m;
    await post(cerez.yazar, `/satin-alma-talepleri/${m.id}/kaydet`, { ...g, durum: 'teklif_isteniyor', teklifIstekleri: [
      { firmaId: firmaA, gonderim: null, sonTarih: null, kalemIdleri: kalemi(a.id) }, { firmaId: firmaB, gonderim: null, sonTarih: null, kalemIdleri: null }] });
    assert.deepEqual([await firmalari('okur', a.id), await firmalari('okur', b.id), await firmalari('okur', m.id)],
      [['ORN Tedarik A', 'ORN Tedarik B'], ['ORN Tedarik B'], ['ORN Tedarik A', 'ORN Tedarik B']]);
  });

  test('K4, K5, K9, K13: eski sayfalar sırayla ve eksiksiz okunur; aynı anda açılanlar no ile sıralanır; sınırdaki talep silinse de gerisi gelir; daraltma ilk sayfadaki gibidir', async () => {
    await o().sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, notlar, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, olusturma)
                     SELECT gen_random_uuid(), 2001, n, 'ORN eski ' || n, 'ORN gizli not', $1, $1, 'taslak', '', timestamptz '2001-01-01 10:00:00.123456+03' + (n / 700) * interval '1 microsecond'
                       FROM generate_series(1, 1200) n`, [kisi.acan]);
    const hepsi = (await o().sorgu<{ id: string }>('SELECT id FROM satin_alma_talep ORDER BY olusturma DESC, no DESC')).map((x) => x.id);
    const ilk = await liste('acan2');
    assert.deepEqual([ilk.talepler.map((x) => x.id), ilk.toplam], [hepsi.slice(0, 500), hepsi.length]);
    // Birinci sayfadan sonra sınırdaki talep silinir ve yeni bir talep açılır.
    await o().sorgu('DELETE FROM satin_alma_talep WHERE id = $1', [hepsi[499]]);
    await talepYaz({ acan: 'acan2' });
    const eski: Talebim[] = [];
    let istek = 0;
    for (let sonra = ilk.sonraki; sonra !== undefined; istek += 1) {
      const s = await liste('acan2', `&sonra=${encodeURIComponent(sonra)}`);
      eski.push(...s.talepler);
      sonra = s.sonraki;
    }
    assert.deepEqual(eski.map((x) => x.id), hepsi.slice(500));
    assert.equal(istek, 2);
    const birinci = eski.find((x) => x.baslik === 'ORN eski 1')!;
    assert.deepEqual([birinci.benim, birinci.aciklama, birinci.kategori, birinci.surum, 'tedarikciler' in birinci], [false, undefined, null, undefined, false]);
    assert.doesNotMatch(JSON.stringify(eski), /ORN gizli not/);
  });

  test('kapsam "benim" sayfası başkasınınkini getirmez; okunamayan liste yeri 400', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/satin-alma-taleplerim?sinir=1&kapsam=benim', headers: { cookie: cerez.acan2 } });
    const s = tamam<TaleplerimCevabi>(r);
    assert.deepEqual([s.talepler.length, s.toplam, s.sonraki], [1, 1, undefined]);
    for (const yer of ['x', '|ORN-1', '2026-02-31T10:00:00Z|ORN-1', '2026-02-03T10:00:00Z|', '2026-02-03|ORN-1']) {
      assert.equal((await iste('acan', `&sonra=${encodeURIComponent(yer)}`)).statusCode, 400, yer);
    }
  });
});

describe('5449: talebin firmaları (saf kurallar)', () => {
  const teklif = (id: string, firmaId: number | null, tedarikciAdi: string, ...kalemler: string[]) => ({ id, firmaId, tedarikciAdi, fiyatlar: kalemler.map((kalemId) => ({ kalemId })) });
  test('birleştirilmiş kaynakta başka kalemin teklifi ve hangi kaynağa ait olduğu bilinmeyen iptal sayılmaz; fiyatsız teklif siparişiyle sayılır', () => {
    const t = {
      teklifIstekleri: [{ firmaId: 1, kalemIdleri: ['k2'] }, { firmaId: 2 }],
      teklifler: [teklif('q3', 3, '', 'k1'), teklif('q4', 4, '', 'k2'), teklif('q5', 5, '')],
      karar: { siparisler: [{ teklifId: 'q5', satirlar: [{ kalemId: 'k1' }] }] },
    };
    const iptal = [{ firmaId: 6, tedarikciAdi: '' }];
    assert.deepEqual(talepFirmalari(t, iptal, new Set(['k1'])).map((x) => x.firmaId), [2, 3, 5]);
    assert.deepEqual(talepFirmalari(t, iptal, null).map((x) => x.firmaId), [1, 2, 3, 4, 5, 6]);
  });
  test('ad listesi alfabetiktir, boş ve yinelenen ad yazılmaz', () => {
    const adlar = new Map([[1, 'ORN Çelik'], [2, 'ORN İnce']]);
    assert.deepEqual(firmaAdListesi([{ firmaId: 2, ad: 'eski' }, { firmaId: null, ad: ' orn ince ' }, { firmaId: 9, ad: '' }, { firmaId: 1, ad: '' }, { firmaId: null, ad: 'ORN Demir' }], adlar),
      ['ORN Çelik', 'ORN Demir', 'ORN İnce']);
  });
});
