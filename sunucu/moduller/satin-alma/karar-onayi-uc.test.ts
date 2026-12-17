import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, DegerlendirmeCevabi, TalepKaydi as Talep, TalepGovdesi } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';

const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;

// 3401-1 a: fiyat kapısı. Fiyat görür = satin-alma.fiyat-oku, yaz ya da onayla; yalnız satin-alma.oku (planlama) talebi, kalemi, tedarikçiyi,
// termini ve durumu görür, fiyatı görmez. Talaş satış fiyatı yalnız finans.maliyet-oku'ya gelir. Hepsi gerçek giriş ve gerçek rollerle sınanır.
// 4557: fiyat kararının onayı ve reti tek komutla (Talepler tablosundaki pencere). Kurallar kaydet yolundakiyle aynıdır: yetki, sıra, ret notu, sürüm.
describe('satın alma karar onayı ucu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let firmaA = 0;
  const c: Record<'yonetici' | 'sa' | 'mudur', string> = { yonetici: '', sa: '', mudur: '' };
  const kisi: Record<string, number> = {};
  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez } });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  const kalem = (adi: string) => ({ id: randomUUID(), katalogId: null, ad: adi, ozellik: '', miktar: '10', birim: 'adet', kategori: '' });
  const yeniTalep = (): TalepGovdesi => ({
    id: randomUUID(), baslik: 'Deneme talep', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-10-30', notlar: '',
    durum: 'taslak', iptalNedeni: '', agirliklar: null, kalemler: [kalem('Deneme rulman')], teklifIstekleri: [],
    teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }],
    senaryolar: [],
  });
  const teklif = (kalemler: { id: string }[]) => ({
    id: randomUUID(), firmaId: firmaA, tedarikciAdi: 'Deneme Tedarik A', teklifTarihi: '2026-10-05', gecerlilik: null,
    paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7,
    vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0,
    fiyatlar: kalemler.map((k) => ({ kalemId: k.id, birimFiyat: '12' })),
  });
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t as unknown as Record<string, unknown>;
    return g as Record<string, unknown> & { id: string };
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const karar = (cerez: string, t: Talep, sonuc: 'onay' | 'ret', notlar = '', surum = t.surum) =>
    istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/karar-onayi`, { sonuc, notlar, surum });
  // Onaya gönderilmiş, kararı verilmiş talep.
  async function onaydaTalep(): Promise<Talep> {
    const t = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/ac', yeniTalep()));
    const a = teklif(t.kalemler);
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: [a] }));
    return tamam<Talep>(await kaydet(c.sa, {
      ...govde(deg), durum: 'onayda', teklifler: [a],
      karar: { mod: 'tek', teklifId: a.id, bolunme: [], gerekce: 'Deneme gerekçe', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-10-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
  }
  const acilisTalebi = async (id: string) => tamam<AcilisCevabi>(await istek(c.mudur, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === id)!;

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_karar_onayi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    firmaA = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Tedarik A', tur: 'tedarikci' })).firma.id;
    tamam(await istek(c.yonetici, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: firmaA, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
  });
  after(async () => { await ortam?.kaldir(); });

  test('onaylayan onaylar: karar onaylı, onay kaydı ve hareket yazılır; değerlendirme kararın tedarikçisini adıyla verir', async () => {
    const t = await onaydaTalep();
    const d = tamam<DegerlendirmeCevabi>(await istek(c.mudur, 'GET', `/satin-alma-talepleri/${t.id}/degerlendirme`));
    assert.deepEqual(d.karar?.firmalar, ['Deneme Tedarik A']);
    const sonra = tamam<Talep>(await karar(c.mudur, t, 'onay', 'Deneme uygun'));
    assert.equal(sonra.durum, 'onayda');
    assert.deepEqual(sonra.onaylar.map((o) => [o.sonuc, o.kisiId, o.notlar]), [['onay', kisi.mudur, 'Deneme uygun']]);
    assert.equal(sonra.hareketler.at(-1)?.metin, 'Onaylandı: Deneme uygun');
    assert.equal((await acilisTalebi(t.id)).onaylar.length, 1);
    // Onaylanmış kararda ikinci karar sıra dışıdır.
    const ikinci = await karar(c.mudur, sonra, 'onay');
    assert.equal(ikinci.statusCode, 422, ikinci.body);
    assert.equal((ikinci.json() as { kod: string }).kod, 'GECERSIZ');
  });

  test('ret notu zorunlu; notlu ret kararı değerlendirmeye döndürür', async () => {
    const t = await onaydaTalep();
    const notsuz = await karar(c.mudur, t, 'ret', '  ');
    assert.equal((notsuz.json() as { kod: string }).kod, 'DOGRULAMA', notsuz.body);
    const sonra = tamam<Talep>(await karar(c.mudur, t, 'ret', 'Deneme fiyat yüksek'));
    assert.equal(sonra.durum, 'degerlendirme');
    assert.deepEqual(sonra.onaylar.map((o) => [o.sonuc, o.notlar]), [['ret', 'Deneme fiyat yüksek']]);
  });

  test('onay işlemi olmayan yazamaz; eski sürüm reddedilir; onayda olmayan talepte sıra dışı', async () => {
    const t = await onaydaTalep();
    assert.equal((await karar(c.sa, t, 'onay')).statusCode, 403);
    const eski = await karar(c.mudur, t, 'onay', '', t.surum - 1);
    assert.equal(eski.statusCode, 409, eski.body);
    const taslak = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/ac', yeniTalep()));
    assert.equal((await karar(c.mudur, taslak, 'onay')).statusCode, 422);
    assert.equal((await acilisTalebi(t.id)).onaylar.length, 0);
  });
});
