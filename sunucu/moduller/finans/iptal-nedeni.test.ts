import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Belge, OnayTalebi, Odeme } from '#paylasilan/sozlesme/finans.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kanonikKomut } from './kurallar.ts';

// Firmalar, hesaplar ve tutarlar uydurmadır.
const PAROLA = 'dogru-parola-1';
const TARIH = '2026-11-10';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Liste<T> { satirlar: T[]; toplam: number }

describe('finans: belge ve ödeme iptalinde neden (5315, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const kisiler = new Map<string, number>();
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerez.get(kim) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const yaz = <T = unknown>(yol: string, govde: unknown, kim = 'muhasebe') => istek<T>(kim, 'POST', yol, govde);
  const oku = <T = unknown>(yol: string, kim = 'muhasebe') => istek<T>(kim, 'GET', yol);
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, `${c.durum} ${JSON.stringify(c.govde)}`); return c.govde; };

  let sayac = 0;
  const firma = async (): Promise<number> =>
    tamam(await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${(sayac += 1)}`, tur: 'ikisi' })).firma.id;
  const hesap = async (): Promise<number> =>
    tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme Hesap ${(sayac += 1)}`, tur: 'banka', paraBirimi: 'TRY', acilisBakiyesi: 100000, acilisTarihi: '2026-01-01' })).hesap.id;
  const satis = async (firmaId: number, tutar: number): Promise<Belge> =>
    tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', { yon: 'gelir', kategori: 'urun_satisi', firmaId, belgeTarihi: TARIH, vade: '2026-12-31', tutar, kdvOrani: 0 })).belge;
  const tahsilat = async (firmaId: number, hesapId: number, tutar: number, belgeId?: number): Promise<Odeme> =>
    tamam(await yaz<{ odeme: Odeme }>('/finans/odemeler/ekle', { yon: 'gelir', firmaId, tarih: TARIH, yontem: 'banka', hesapId, tutar, dagitimlar: belgeId === undefined ? [] : [{ belgeId, belgeTutari: tutar }] })).odeme;
  const liste = async <T>(yol: string, ek = ''): Promise<Liste<T>> => tamam(await oku<Liste<T>>(`${yol}?sayfaBoyu=200${ek}`));
  const belge = async (id: number): Promise<Belge | undefined> => (await liste<Belge>('/finans/belgeler', '&iptalDahil=true')).satirlar.find((x) => x.id === id);
  const odeme = async (id: number): Promise<Odeme | undefined> => (await liste<Odeme>('/finans/odemeler', '&iptalDahil=true')).satirlar.find((x) => x.id === id);
  const dagitimSayisi = async (odemeId: number): Promise<number | undefined> =>
    (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM finans_odeme_dagilimi WHERE odeme_id = $1 AND iptal_zamani IS NULL', [odemeId]))?.n;
  const esikIptal = async (esik: string | null): Promise<void> => {
    const { ayar } = tamam(await oku<{ ayar: { surum: number } }>('/finans/onay-ayari', 'yonetici'));
    tamam(await yaz('/finans/onay-ayari', { surum: ayar.surum, esikOdeme: null, esikIptal: esik, esikEsitleme: null }, 'yonetici'));
  };

  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error('rol');
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, i]);
    await vt().tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      kisiler.set(kullaniciAdi, k);
      await rolAta(db, yoneticiId, k, rol.id); await rolAl(db, yoneticiId, k, yr.id);
    });
    await girisYap(kullaniciAdi);
  }
  async function girisYap(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('finans_iptal_nedeni');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await girisYap('yonetici');
    await girisliKisi('muhasebe', ['sayfa.finans', 'finans.oku', 'finans.yaz', 'finans.iptal', 'finans.hesap-yonet', 'finans.cek-yonet', 'musteri-tedarikci.oku', 'musteri-tedarikci.yaz']);
    await girisliKisi('onayci', ['sayfa.finans', 'finans.oku', 'finans.onay']);
    await girisliKisi('firmaci', ['sayfa.finans', 'musteri-tedarikci.oku']);
  });
  after(async () => { await ortam?.kaldir(); });

  test('nedensiz, kısa, boşluktan ve 300 karakterden uzun nedenli iptal reddedilir; kayıt ve dağıtım değişmez; 3 ve 300 karakter geçer', async () => {
    const f = await firma(); const h = await hesap();
    const b = await satis(f, 1000);
    const o = await tahsilat(f, h, 400, b.id);
    const once = await belge(b.id);
    for (const [yol, surum] of [[`/finans/belgeler/${b.id}/iptal`, once!.surum], [`/finans/odemeler/${o.id}/iptal`, o.surum]] as const) {
      for (const ek of [{}, { neden: null }, { neden: '' }, { neden: '     ' }, { neden: ' ab ' }, { neden: 'x'.repeat(301) }]) {
        const c = await yaz(yol, { surum, ...ek });
        assert.equal(c.durum, 400, `${yol} ${JSON.stringify(ek).slice(0, 40)}`);
        assert.match(JSON.stringify(c.govde), /İptal nedeni/);
      }
    }
    assert.deepEqual(await belge(b.id), once);
    assert.equal((await odeme(o.id))?.iptal, false);
    assert.equal(await dagitimSayisi(o.id), 1);

    tamam(await yaz(`/finans/belgeler/${b.id}/iptal`, { surum: once!.surum, neden: ' abc ' }));
    assert.deepEqual([(await belge(b.id))?.durum, (await belge(b.id))?.iptalNedeni], ['iptal', 'abc']);
    const uzun = 'y'.repeat(300);
    tamam(await yaz(`/finans/odemeler/${o.id}/iptal`, { surum: (await odeme(o.id))!.surum, neden: uzun }));
    assert.deepEqual([(await odeme(o.id))?.iptal, (await odeme(o.id))?.iptalNedeni], [true, uzun]);
  });

  test('yalnizIptal yalnız iptalleri kendi nedeniyle verir; öteki listede iptal yoktur ve geçerli kayıtların toplamı değişmez', async () => {
    const f = await firma(); const h = await hesap();
    const kalan = await satis(f, 700);
    const b = await satis(f, 1000);
    const o = await tahsilat(f, h, 400, b.id);
    const firmaninki = async () => ({
      belgeler: (await liste<Belge>('/finans/belgeler')).satirlar.filter((x) => x.firmaId === f).map((x) => [x.id, x.toplamTl, x.kalan]),
      odemeler: (await liste<Odeme>('/finans/odemeler')).satirlar.filter((x) => x.firmaId === f).map((x) => [x.id, x.tutarTl, x.kalan]),
    });
    assert.deepEqual(await firmaninki(), { belgeler: [[kalan.id, '700.00', '700.00'], [b.id, '1000.00', '600.00']], odemeler: [[o.id, '400.00', '0.00']] });

    // Belgenin iptali ödemeyi iptal etmez: para avansa döner, listede yalnız belge vardır.
    tamam(await yaz(`/finans/belgeler/${b.id}/iptal`, { surum: (await belge(b.id))!.surum, neden: 'Yanlış müşteriye kesildi' }));
    assert.deepEqual(await firmaninki(), { belgeler: [[kalan.id, '700.00', '700.00']], odemeler: [[o.id, '400.00', '400.00']] });
    tamam(await yaz(`/finans/odemeler/${o.id}/iptal`, { surum: (await odeme(o.id))!.surum, neden: 'Banka geri çevirdi' }));
    assert.deepEqual(await firmaninki(), { belgeler: [[kalan.id, '700.00', '700.00']], odemeler: [] });

    const [ib, io] = [await liste<Belge>('/finans/belgeler', '&yalnizIptal=true'), await liste<Odeme>('/finans/odemeler', '&yalnizIptal=true')];
    assert.ok(ib.satirlar.length > 0 && ib.satirlar.every((x) => x.durum === 'iptal') && io.satirlar.every((x) => x.iptal));
    assert.deepEqual([ib.toplam, io.toplam], [ib.satirlar.length, io.satirlar.length]);
    assert.deepEqual(ib.satirlar.filter((x) => x.firmaId === f).map((x) => [x.id, x.iptalNedeni]), [[b.id, 'Yanlış müşteriye kesildi']]);
    assert.deepEqual(io.satirlar.filter((x) => x.firmaId === f).map((x) => [x.id, x.iptalNedeni]), [[o.id, 'Banka geri çevirdi']]);
    assert.equal((await oku('/finans/belgeler?yalnizIptal=true', 'firmaci')).durum, 403);
  });

  test('çekle gelen ödeme çek iptal edilince kendi nedeniyle görünür; çek, virman, mahsup ve dağıtım iptali neden istemez', async () => {
    const f = await firma(); const h = await hesap(); const h2 = await hesap();
    const c = tamam(await yaz<{ cek: { id: number; surum: number } }>('/finans/cekler/ekle', { yon: 'alinan', tur: 'cek', firmaId: f, duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 300 })).cek;
    tamam(await yaz(`/finans/cekler/${c.id}/iptal`, { surum: c.surum }));
    assert.deepEqual((await liste<Odeme>('/finans/odemeler', '&yalnizIptal=true')).satirlar.filter((x) => x.firmaId === f).map((x) => x.iptalNedeni), ['Çek iptal']);

    const v = tamam(await yaz<{ virman: { id: number; surum: number } }>('/finans/virmanlar/ekle', { kaynakHesapId: h, hedefHesapId: h2, tarih: TARIH, tutar: 50 })).virman;
    tamam(await yaz(`/finans/virmanlar/${v.id}/iptal`, { surum: v.surum }));
    const s = await satis(f, 200);
    const o = await tahsilat(f, h, 100, s.id);
    const d = await vt().tek<{ id: number }>('SELECT id FROM finans_odeme_dagilimi WHERE odeme_id = $1', [o.id]);
    tamam(await yaz(`/finans/dagitimlar/${d!.id}/iptal`, {}));
    const alis = tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: TARIH, vade: '2026-12-31', tutar: 100, kdvOrani: 0 })).belge;
    const m = tamam(await yaz<{ mahsup: { id: number; surum: number } }>('/finans/mahsuplar/ekle', { firmaId: f, satisBelgeId: s.id, alisBelgeId: alis.id, satisTutari: 100, tarih: TARIH })).mahsup;
    tamam(await yaz(`/finans/mahsuplar/${m.id}/iptal`, { surum: m.surum }));
  });

  test('onay: nedensiz ya da kısa nedenli talep açılmaz; onaylayan kayda yazılacak nedeni görür, uygulanınca o neden yazılır', async () => {
    const f = await firma(); const h = await hesap();
    const b = await satis(f, 9000);
    const o = await tahsilat(f, h, 8000);
    await esikIptal('5000');
    const talepAc = (hedef: string, govde: unknown) => yaz<{ talep: OnayTalebi }>('/finans/onay-talepleri/ac', { tur: 'iptal', hedef, govde, gerekce: 'Müşteri istedi' });
    for (const [hedef, surum] of [[`belge:${b.id}:iptal`, b.surum], [`odeme:${o.id}:iptal`, o.surum]] as const) {
      for (const ek of [{}, { neden: null }, { neden: 'ab' }]) assert.equal((await talepAc(hedef, { surum, ...ek })).durum, 400, hedef);
    }
    const t = tamam(await talepAc(`belge:${b.id}:iptal`, { surum: b.surum, neden: 'Fatura iki kez kesildi' })).talep;
    const gorulen = tamam(await oku<{ talepler: OnayTalebi[] }>('/finans/onay-talepleri', 'onayci')).talepler.find((x) => x.id === t.id);
    assert.deepEqual([gorulen?.gerekce, gorulen?.ayrinti.iptalNedeni], ['Müşteri istedi', 'Fatura iki kez kesildi']);
    const onayli = tamam(await yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${t.id}/onayla`, { surum: t.surum }, 'onayci')).talep;
    tamam(await yaz(`/finans/onay-talepleri/${t.id}/uygula`, { surum: onayli.surum }));
    assert.deepEqual([(await belge(b.id))?.durum, (await belge(b.id))?.iptalNedeni], ['iptal', 'Fatura iki kez kesildi']);
  });

  test('neden zorunlu olmadan önce açılmış nedensiz talep onaylanır ve uygulanır; kayıt nedensiz iptal olur', async () => {
    const f = await firma(); const h = await hesap();
    const b = await satis(f, 9000);
    const o = await tahsilat(f, h, 8000);
    await esikIptal('5000');
    for (const [hedef, surum, tutar] of [[`belge:${b.id}:iptal`, b.surum, '9000.00'], [`odeme:${o.id}:iptal`, o.surum, '8000.00']] as const) {
      const govde = kanonikKomut({ surum, neden: null });
      const ozet = createHash('sha256').update(`iptal|${hedef}|${govde}`).digest('hex');
      const eski = await vt().tek<{ id: number; surum: number }>(
        "INSERT INTO finans_onay (tur, hedef, ozet, govde, tutar_tl, gerekce, talep_eden_id) VALUES ('iptal', $1, $2, $3::jsonb, $4, 'Eski talep', $5) RETURNING id, surum",
        [hedef, ozet, govde, tutar, kisiler.get('muhasebe')]);
      const onayli = tamam(await yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${eski!.id}/onayla`, { surum: eski!.surum }, 'onayci')).talep;
      assert.equal(onayli.ayrinti.iptalNedeni, null);
      assert.equal(tamam(await yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${eski!.id}/uygula`, { surum: onayli.surum })).talep.durum, 'kullanildi');
    }
    assert.deepEqual([(await belge(b.id))?.durum, (await belge(b.id))?.iptalNedeni], ['iptal', null]);
    assert.deepEqual([(await odeme(o.id))?.iptal, (await odeme(o.id))?.iptalNedeni], [true, null]);
    await esikIptal(null);
  });
});
