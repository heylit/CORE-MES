import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Belge, DuzenliFaturaAdayi, KayitUyarisi, OnayTalebi } from '#paylasilan/sozlesme/finans.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// Firmalar, hesaplar ve tutarlar uydurmadır.
const PAROLA = 'dogru-parola-1';
const TARIH = '2026-11-10';
interface Cevap<T = unknown> { durum: number; govde: T }
interface AyarCevabi { ayar: { esikOdeme: string | null; esikIptal: string | null; esikEsitleme: string | null; surum: number } }

// 5001: fatura önce kaydedilir, sonra aynı ayın düzenli ödemesine "Ödendi" denir; gider bir kez yazılır.
describe('kayıtlı faturanın düzenli ödemeye bağlanması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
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
  async function firma(): Promise<number> {
    return tamam(await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${(sayac += 1)}`, tur: 'ikisi' })).firma.id;
  }
  async function hesap(paraBirimi = 'TRY'): Promise<number> {
    return tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme Hesap ${(sayac += 1)}`, tur: 'banka', paraBirimi, acilisBakiyesi: 1000000, acilisTarihi: '2026-01-01' })).hesap.id;
  }
  const esikleriYaz = async (esikOdeme: string | null, esikIptal: string | null, esikEsitleme: string | null, kim = 'yonetici') => {
    const { ayar } = tamam(await oku<AyarCevabi>('/finans/onay-ayari', 'yonetici'));
    return yaz<AyarCevabi>('/finans/onay-ayari', { surum: ayar.surum, esikOdeme, esikIptal, esikEsitleme }, kim);
  };
  const talepAc = (tur: string, hedef: string, govde: unknown, kim = 'muhasebe') => yaz<{ talep: OnayTalebi }>('/finans/onay-talepleri/ac', { tur, hedef, govde, gerekce: 'Tedarikçi ödemesi' }, kim);
  const onayla = (t: OnayTalebi, kim = 'onayci') => yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${t.id}/onayla`, { surum: t.surum }, kim);
  const uyarilar = (c: Cevap): KayitUyarisi[] => (c.govde as { ayrinti?: { uyarilar?: KayitUyarisi[] } }).ayrinti?.uyarilar ?? [];
  const fatura = (firmaId: number, ek: Record<string, unknown> = {}) => ({ yon: 'gider', kategori: 'mal_alimi', firmaId, belgeTarihi: TARIH, vade: '2026-12-10', tutar: 100, kdvOrani: 0, ...ek });

  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error('rol');
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, i]);
    await vt().tx(async (db) => { const k = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }); await rolAta(db, yoneticiId, k, rol.id); await rolAl(db, yoneticiId, k, yr.id); });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('duzenli_fatura');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez.set('yonetici', String(c.headers['set-cookie']).split(';')[0] ?? '');
    const firmaIslemleri = ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz'];
    await girisliKisi('muhasebe', ['sayfa.finans', 'finans.oku', 'finans.yaz', 'finans.iptal', 'finans.cek-yonet', 'finans.hesap-yonet', 'finans.duzenli-odeme', ...firmaIslemleri]);
    await girisliKisi('onayci', ['sayfa.finans', 'finans.oku', 'finans.onay']);
  });
  after(async () => { await ortam?.kaldir(); });

  const adaylar = (c: Cevap): DuzenliFaturaAdayi[] => (c.govde as { ayrinti?: { duzenliFaturalar?: DuzenliFaturaAdayi[] } }).ayrinti?.duzenliFaturalar ?? [];
  const duzenli = async (firmaId: number | null, ek: Record<string, unknown> = {}): Promise<number> =>
    tamam(await yaz<{ duzenli: { id: number } }>('/finans/duzenli-odemeler/ekle', { ad: 'ORN Kira', kategori: 'kira', firmaId, tutar: 120, kdvOrani: 20, ayinGunu: 10, ...ek })).duzenli.id;
  const ode = (id: number, hesapId: number, ek: Record<string, unknown> = {}) => yaz<{ belge: Belge }>(`/finans/duzenli-odemeler/${id}/odendi`, { tarih: TARIH, hesapId, yontem: 'banka', ...ek });
  const kaydet = async (firmaId: number, ek: Record<string, unknown> = {}) => tamam(await yaz<{ belge: Belge }>('/finans/belgeler/ekle', fatura(firmaId, ek))).belge;
  const bakiye = async (id: number) => (await vt().tek<{ b: string }>('SELECT finans_hesap_bakiyesi($1)::text AS b', [id]))!.b;
  const toplamGider = async (firmaId: number) => (await vt().tek<{ t: string }>("SELECT coalesce(sum(toplam), 0)::text AS t FROM finans_belge WHERE firma_id = $1 AND durum <> 'iptal'", [firmaId]))!.t;

  test('aynı ayda kayıtlı fatura varken "Ödendi" durur, hiçbir şey yazılmaz; fatura seçilince ikinci gider açılmaz, kalanı ödenir ve ay kapanır', async () => {
    const f = await firma(), h = await hesap(), d = await duzenli(f);
    const b = await kaydet(f, { kategori: 'diger_gider', belgeNo: 'ORN-10', belgeTarihi: '2026-11-03', tutar: 130 });
    const c = await ode(d, h);
    assert.equal(c.durum, 400);
    assert.deepEqual(adaylar(c), [{ id: b.id, belgeNo: 'ORN-10', aciklama: null, belgeTarihi: '2026-11-03', vade: '2026-12-10', paraBirimi: 'TRY', toplam: '130.00', kalan: '130.00', engel: null }]);
    assert.match(uyarilar(c)[0]?.ileti ?? '', /ORN-10, 03\.11\.2026, 130,00 TRY.*iki kez/);
    assert.deepEqual([await toplamGider(f), await bakiye(h)], ['130.00', '1000000.00']);

    const s = tamam(await ode(d, h, { fatura: { id: b.id, kalan: 130 } })).belge;
    assert.deepEqual([s.id, s.belgeNo, s.duzenliOdemeId, s.durum, s.kategori], [b.id, 'ORN-10', d, 'kapandi', 'diger_gider']);
    assert.deepEqual([await toplamGider(f), await bakiye(h)], ['130.00', '999870.00'], 'tanımın 120 lirası değil, faturanın kalanı ödenir');
    assert.equal((await ode(d, h)).durum, 409, 'ay kapanmıştır');
    const ek = await vt().tek<{ ek: unknown }>("SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol LIKE '%/odendi' ORDER BY id DESC LIMIT 1");
    assert.match(JSON.stringify(ek?.ek), new RegExp(`duzenliOdemeId.*belge:${b.id}"`));
  });

  test('ödenmiş fatura yalnız bağlanır, para ikinci kez çıkmaz; kısmen ödenmişin yalnız kalanı çıkar', async () => {
    const h = await hesap();
    const f = await firma(), d = await duzenli(f);
    const b = await kaydet(f, { belgeTarihi: '2026-11-05', pesin: { yontem: 'banka', hesapId: h, tarih: '2026-11-05' } });
    assert.equal(adaylar(await ode(d, h))[0]?.kalan, '0.00');
    const s = tamam(await ode(d, h, { fatura: { id: b.id, kalan: 0 } })).belge;
    assert.deepEqual([s.id, s.duzenliOdemeId, s.durum, await bakiye(h)], [b.id, d, 'kapandi', '999900.00']);

    const g = await firma(), e = await duzenli(g), y = await kaydet(g);
    tamam(await yaz('/finans/odemeler/ekle', { yon: 'gider', firmaId: g, tarih: TARIH, yontem: 'banka', hesapId: h, tutar: 40, dagitimlar: [{ belgeId: y.id, belgeTutari: 40 }] }));
    const eski = await ode(e, h, { fatura: { id: y.id, kalan: 100 } });
    assert.equal(eski.durum, 409);
    assert.match(JSON.stringify(eski.govde), /şimdi 60,00 TL/, 'kişinin görmediği tutar ödenmez');
    assert.equal(tamam(await ode(e, h, { fatura: { id: y.id, kalan: 60 } })).belge.durum, 'kapandi');
    assert.equal(await bakiye(h), '999800.00');
  });

  test('ayrı gider olduğu onaylanınca eskisi gibi yazılır; onay görülen faturalara verilir, arada yeni fatura girerse yeniden sorulur', async () => {
    const f = await firma(), h = await hesap(), d = await duzenli(f);
    await kaydet(f, { belgeNo: 'ORN-20' });
    const gorulen = uyarilar(await ode(d, h)).map((u) => u.anahtar);
    await kaydet(f, { belgeNo: 'ORN-21', tutar: 119 });
    const yeni = await ode(d, h, { onaylananUyarilar: gorulen });
    assert.deepEqual(adaylar(yeni).map((a) => a.belgeNo), ['ORN-21', 'ORN-20'], 'tutarı yakın olan önde');
    const s = tamam(await ode(d, h, { onaylananUyarilar: uyarilar(yeni).map((u) => u.anahtar) })).belge;
    assert.deepEqual([s.belgeNo, s.toplam, s.duzenliOdemeId], [null, '120.00', d]);
    assert.equal(await toplamGider(f), '339.00');
  });

  test('iptal, iade, gelir, başka firma, başka ay ve başka ödemeye bağlı belge sorulmaz; firmasız ödeme sorulmaz', async () => {
    const f = await firma(), h = await hesap(), d = await duzenli(f);
    const iptal = await kaydet(f);
    tamam(await yaz(`/finans/belgeler/${iptal.id}/iptal`, { surum: iptal.surum, neden: 'deneme' }));
    await kaydet(f, { yon: 'gelir', kategori: 'urun_satisi', tutar: 90 });
    await kaydet(await firma());
    const eskiAy = await kaydet(f, { belgeTarihi: '2026-10-20', vade: '2026-10-30' });
    tamam(await yaz('/finans/belgeler/ekle', { yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', firmaId: f, belgeTarihi: TARIH, vade: TARIH, tutar: 10, kdvOrani: 0, iadeBelgeId: eskiAy.id }));
    tamam(await ode(await duzenli(f, { ad: 'ORN Aidat', kategori: 'diger_gider' }), h));
    tamam(await ode(d, h));
    await kaydet(f, { belgeNo: 'ORN-30', tutar: 77 });
    tamam(await ode(await duzenli(null, { ad: 'ORN Maaş', kategori: 'personel', kdvOrani: 0 }), h));
  });

  test('vadesi bu aya düşen başka ay faturası ve dövizli fatura gösterilir ama bağlanmaz; nedeni yazar', async () => {
    const f = await firma(), h = await hesap(), d = await duzenli(f);
    tamam(await yaz('/finans/kur-ciftleri/ekle', { paraBirimi: 'USD', tarih: TARIH, alis: 40, satis: 40.2 }, 'yonetici'));
    const onceki = await kaydet(f, { belgeTarihi: '2026-10-28', vade: TARIH }), usd = await kaydet(f, { paraBirimi: 'USD', kur: 40, tutar: 3 });
    const liste = adaylar(await ode(d, h));
    assert.match(liste.find((a) => a.id === onceki.id)?.engel ?? '', /Başka ayın/);
    assert.match(liste.find((a) => a.id === usd.id)?.engel ?? '', /Dövizli/);
    assert.equal((await ode(d, h, { fatura: { id: onceki.id, kalan: 100 } })).durum, 400);
    assert.equal((await ode(d, h, { fatura: { id: usd.id, kalan: 3 } })).durum, 400);
    const yabanci = await kaydet(await firma());
    assert.equal((await ode(d, h, { fatura: { id: yabanci.id, kalan: 100 } })).durum, 400, 'başka firmanın faturası seçilemez');
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM finans_belge WHERE duzenli_odeme_id = $1', [d]))?.n, 0);
  });

  test('bir fatura tek düzenli ödemeye bağlanır; aynı anda iki ödemeye bağlanamaz', async () => {
    const f = await firma(), h = await hesap(), d = await duzenli(f), e = await duzenli(f, { ad: 'ORN Aidat' }), b = await kaydet(f);
    const c = await Promise.all([d, e].map((id) => ode(id, h, { fatura: { id: b.id, kalan: 100 } })));
    assert.deepEqual(c.map((x) => x.durum === 200).sort(), [false, true]);
    assert.equal(await bakiye(h), '999900.00');
  });

  test('geç ödenen ayda o ayın faturası sorulur ve bağlanır, para ödeme gününde çıkar; ileri günlü ödeme ve kilitli aya bağlama hiçbir şey yazmaz', async () => {
    const f = await firma(), h = await hesap(), d = await duzenli(f), EKIM = '2026-10-31';
    const ekim = await kaydet(f, { belgeTarihi: '2026-10-12', vade: '2026-10-30' });
    await kaydet(f, { belgeNo: 'ORN-40' });
    assert.deepEqual(adaylar(await ode(d, h, { donemGunu: EKIM })).map((a) => [a.id, a.engel]), [[ekim.id, null]], 'ödeme gününün değil, dönemin faturası');
    const secim = { donemGunu: EKIM, fatura: { id: ekim.id, kalan: 100 } };
    const ileri = await ode(d, h, { ...secim, tarih: '2099-01-05' });
    assert.equal(ileri.durum, 400, JSON.stringify(ileri.govde));
    tamam(await yaz('/finans/donem-kilitle', { donem: '2026-10', neden: 'deneme' }));
    const kilitli = await ode(d, h, secim);
    assert.match(JSON.stringify(kilitli.govde), /kilitli/);
    assert.deepEqual([await bakiye(h), (await vt().tek<{ d: number | null }>('SELECT duzenli_odeme_id AS d FROM finans_belge WHERE id = $1', [ekim.id]))?.d], ['1000000.00', null]);
    tamam(await yaz('/finans/donem-ac', { donem: '2026-10', neden: 'deneme' }, 'yonetici'));
    const s = tamam(await ode(d, h, secim)).belge;
    assert.deepEqual([s.id, s.belgeTarihi, s.durum, await bakiye(h)], [ekim.id, '2026-10-12', 'kapandi', '999900.00']);
    assert.equal((await vt().tek<{ t: string }>('SELECT tarih::text AS t FROM finans_odeme WHERE hesap_id = $1', [h]))?.t, TARIH);
    assert.equal(adaylar(await ode(d, h)).length, 1, 'kasım hâlâ açıktır');
  });

  test('onay sınırı: seçim onaydan önce sorulur, talep faturanın kalanını taşır ve onaylanınca o faturayı öder', async () => {
    tamam(await esikleriYaz('150', null, null));
    try {
      const f = await firma(), h = await hesap(), d = await duzenli(f), b = await kaydet(f, { tutar: 200 });
      const govde = { tarih: TARIH, hesapId: h, yontem: 'banka' };
      assert.equal(adaylar(await talepAc('odeme', `duzenli:${d}:odendi`, govde)).length, 1);
      const secim = { ...govde, fatura: { id: b.id, kalan: 200 } };
      assert.match(JSON.stringify((await ode(d, h, { fatura: secim.fatura })).govde), /ikinci kişinin onayını/);
      const t = tamam(await talepAc('odeme', `duzenli:${d}:odendi`, secim)).talep;
      assert.deepEqual([t.tutarTl, t.ayrinti.tutar], ['200.00', '200.00 TRY']);
      const o = tamam(await onayla(t)).talep;
      tamam(await yaz(`/finans/onay-talepleri/${o.id}/uygula`, { surum: o.surum }));
      assert.deepEqual([await toplamGider(f), await bakiye(h)], ['200.00', '999800.00']);
    } finally { tamam(await esikleriYaz(null, null, null)); }
  });
});
