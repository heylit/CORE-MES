import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { EksiklerCevabi, EksikSatiri } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { ORTAK_KAYIT_YOLU } from '../kurallar.ts';
import { eksikKaynagiKaydet } from './kaynaklar.ts';
import type { EksikKaynaklari } from './kaynaklar.ts';

const PAROLA = 'dogru-parola-1';

describe('GET /denetim-hazirlik/eksikler (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let kaliteci = '';
  let okur = '';
  let yetkisiz = '';
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const rol = (await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]))!.id;
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      for (const r of (await rolAta(db, yoneticiId, id, rol)).roller) if (r.id !== rol) await rolAl(db, yoneticiId, id, r.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  const oku = (cerez: string) => app.inject({ method: 'GET', url: '/api/denetim-hazirlik/eksikler', headers: { cookie: cerez } });
  const satirlar = async (cerez: string): Promise<EksikSatiri[]> => {
    const c = await oku(cerez);
    assert.equal(c.statusCode, 200, c.body);
    return (c.json() as EksiklerCevabi).satirlar;
  };
  const bul = (l: readonly EksikSatiri[], anahtar: string) => l.find((s) => s.anahtar === anahtar);

  // Üst kattaki kaynaklar kablolamayla gelir; burada sahteleri kaydedilir.
  const SAGLAM: EksikKaynaklari = {
    dofler: () => Promise.resolve([{ kimlik: 'capa_1', no: 'ORN-DOF-1', termin: '2020-01-01' }]),
    ncrler: () => Promise.resolve([]),
    tarihsizler: () => Promise.resolve({ dofler: [], ncrler: [] }),
    firmalar: () => Promise.resolve([
      { id: 1, ad: 'Örnek Kaplama', aktif: true, tur: 'tedarikci' }, { id: 2, ad: 'Örnek Müşteri', aktif: true, tur: 'musteri' }, { id: 3, ad: 'Örnek Pasif', aktif: false, tur: 'ikisi' },
      { id: 4, ad: 'Örnek Isıl İşlem', aktif: true, tur: 'ikisi' },
    ]),
    degerlendirmeler: (_db, idler) => Promise.resolve(new Map(idler.map((id) => [id, { durum: 'onayli', kaynak: 'degerlendirme', sonrakiDegerlendirme: '2020-01-01' }]))),
  };
  const kaynaklariKur = (k: EksikKaynaklari): void => {
    eksikKaynagiKaydet.dofler(k.dofler); eksikKaynagiKaydet.ncrler(k.ncrler); eksikKaynagiKaydet.tarihsizler(k.tarihsizler);
    eksikKaynagiKaydet.firmalar(k.firmalar); eksikKaynagiKaydet.degerlendirmeler(k.degerlendirmeler);
  };

  before(async () => {
    ortam = await testVeritabaniKur('denetim_eksikler');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    kaliteci = await kisi('kaliteci', ['denetim-hazirlik.oku', 'kalite-merkezi.oku', 'kalite-merkezi.tedarikci-gor', 'sayfa.kalite-merkezi', 'sayfa.kalibrasyon']);
    okur = await kisi('okur', ['denetim-hazirlik.oku']);
    yetkisiz = await kisi('yetkisiz', ['sayfa.denetim-hazirlik']);
  });
  beforeEach(() => { kaynaklariKur(SAGLAM); });
  after(async () => { await ortam?.kaldir(); });

  test('K1: kalibrasyon kaydı olmayan alet eksiktir, yeni kayıt girilince sonraki okumada kalkar', async () => {
    const tur = (await vt().tek<{ id: number }>("INSERT INTO olcu_aleti_turu (ad) VALUES ('ORN-Kumpas') RETURNING id"))!.id;
    const alet = (await vt().tek<{ id: number }>("INSERT INTO olcu_aleti (no, tur_id) VALUES ('ORN-KMP-1', $1) RETURNING id", [tur]))!.id;
    const once = bul(await satirlar(kaliteci), 'kalibrasyon-kayitsiz');
    assert.deepEqual(once?.kayitlar, [{ ad: 'ORN-KMP-1', aciklama: 'kayıt yok', yol: `/kalibrasyon?alet=${String(alet)}` }]);
    await vt().sorgu("INSERT INTO kalibrasyon_kaydi (alet_id, tarih, sonuc, kisi_id) VALUES ($1, current_date, 'uygun', $2)", [alet, yoneticiId]);
    const sonra = await satirlar(kaliteci);
    assert.equal(bul(sonra, 'kalibrasyon-kayitsiz'), undefined);
    assert.equal(bul(sonra, 'kalibrasyon-gecerli')?.durum, 'tamam');
  });

  test('K2: veritabanı hatası veren kaynak "okunamadı" olur, ötekiler gelir; istek düşmez', async () => {
    kaynaklariKur({ ...SAGLAM, dofler: (db) => db.sorgu('SELECT olmayan_sutun FROM kisi') });
    const l = await satirlar(kaliteci);
    assert.equal(bul(l, 'faaliyet-okunamadi')?.durum, 'okunamadi');
    assert.equal(l.some((s) => s.anahtar === 'faaliyet-suresinde'), false);
    assert.equal(bul(l, 'uygunsuzluk-kararli')?.durum, 'tamam');
    assert.equal(bul(l, 'tedarikci-gecmis')?.durum, 'eksik');
  });

  test('K2: bozuk denetim kaydı "okunamadı"; düzelince denetim tarihi gelir', async () => {
    const yaz = (deger: string) => vt().sorgu(
      `INSERT INTO denetim_hazirlik_belge (yol, ust, kimlik, veri, surum, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'yerel', 'kalite-denetim-v4', jsonb_build_object('deger', $2::text), nextval('denetim_hazirlik_surum'), $3, $3)
       ON CONFLICT (yol) DO UPDATE SET veri = EXCLUDED.veri`, [ORTAK_KAYIT_YOLU, deger, yoneticiId]);
    await yaz('{bozuk');
    const bozukken = await satirlar(kaliteci);
    assert.equal(bul(bozukken, 'eski-okunamadi')?.durum, 'okunamadi');
    assert.ok(bul(bozukken, 'ic-denetim-plansiz'), 'yeni kayıtlar eski kayıt bozukken de okunur');
    await yaz(JSON.stringify({ data: { p: { audits: [{ id: 'e1', prog: 'iso9001', kind: 'audit', type: '1. gözetim', date: '2099-05-01', end: '', status: 'plan' }] } } }));
    const c = (await oku(kaliteci)).json() as EksiklerCevabi;
    assert.equal(bul(c.satirlar, 'eski-okunamadi'), undefined);
    assert.equal(c.belgeler.find((b) => b.belge === 'iso9001')?.denetim?.tarih, '2099-05-01');
  });

  test('K4: kalite yetkisi olmayan okur sayıyı görür, kayıt ve firma adını görmez; giriş işlemi yetmeyen 403', async () => {
    const tam = await satirlar(kaliteci);
    assert.equal(bul(tam, 'faaliyet-gecmis')?.kayitlar[0]?.ad, 'ORN-DOF-1');
    assert.deepEqual(bul(tam, 'tedarikci-gecmis')?.kayitlar.map((k) => k.ad), ['Örnek Isıl İşlem', 'Örnek Kaplama']);
    const c = await oku(okur);
    assert.equal(c.statusCode, 200);
    assert.equal(/ORN-DOF-1|Örnek Kaplama|Örnek Isıl İşlem/.test(c.body), false);
    assert.match(bul((c.json() as EksiklerCevabi).satirlar, 'faaliyet-gecmis')?.metin ?? '', /^1 /);
    assert.equal((await oku(yetkisiz)).statusCode, 403);
  });

  test('satırlar duruma göre sıralı: eksik, okunamadı, yaklaşan, görülemeyen, tamam', async () => {
    kaynaklariKur({ ...SAGLAM, ncrler: () => Promise.reject(new Error('deneme')) });
    const durumlar = [...new Set((await satirlar(kaliteci)).map((s) => s.durum))];
    assert.deepEqual(durumlar, ['eksik', 'okunamadi', 'gorulemiyor', 'tamam']);
  });
});
