import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KayitUyarisi, OnayTalebi } from '#paylasilan/sozlesme/finans.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// Firmalar, hesaplar ve tutarlar uydurmadır.
const PAROLA = 'dogru-parola-1';
const TARIH = '2026-11-10';
interface Cevap<T = unknown> { durum: number; govde: T }
interface AyarCevabi { ayar: { esikOdeme: string | null; esikIptal: string | null; esikEsitleme: string | null; surum: number } }

describe('finans kayıt uyarıları ve günlük onay sınırı (gerçek PostgreSQL)', () => {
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
  const ileti = (c: Cevap): string => String((c.govde as { ileti?: string }).ileti ?? JSON.stringify(c.govde));

  let sayac = 0;
  async function firma(): Promise<number> {
    return tamam(await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${(sayac += 1)}`, tur: 'ikisi' })).firma.id;
  }
  async function hesap(paraBirimi = 'TRY'): Promise<number> {
    return tamam(await yaz<{ hesap: { id: number } }>('/finans/hesaplar/ekle', { ad: `Deneme Hesap ${(sayac += 1)}`, tur: 'banka', paraBirimi, acilisBakiyesi: 1000000, acilisTarihi: '2026-01-01' })).hesap.id;
  }
  const odemeGovdesi = (firmaId: number, hesapId: number, tutar: number) => ({ yon: 'gider', firmaId, tarih: TARIH, yontem: 'banka', hesapId, tutar, dagitimlar: [] });
  const esikleriYaz = async (esikOdeme: string | null, esikIptal: string | null, esikEsitleme: string | null, kim = 'yonetici') => {
    const { ayar } = tamam(await oku<AyarCevabi>('/finans/onay-ayari', 'yonetici'));
    return yaz<AyarCevabi>('/finans/onay-ayari', { surum: ayar.surum, esikOdeme, esikIptal, esikEsitleme }, kim);
  };
  const talepAc = (tur: string, hedef: string, govde: unknown, kim = 'muhasebe') => yaz<{ talep: OnayTalebi }>('/finans/onay-talepleri/ac', { tur, hedef, govde, gerekce: 'Tedarikçi ödemesi' }, kim);
  const onayla = (t: OnayTalebi, kim = 'onayci') => yaz<{ talep: OnayTalebi }>(`/finans/onay-talepleri/${t.id}/onayla`, { surum: t.surum }, kim);
  const uyarilar = (c: Cevap): KayitUyarisi[] => (c.govde as { ayrinti?: { uyarilar?: KayitUyarisi[] } }).ayrinti?.uyarilar ?? [];
  const ayniGun = (c: Cevap) => (c.govde as { ayrinti?: { onay?: { ayniGun: unknown } } }).ayrinti?.onay?.ayniGun;
  const fatura = (firmaId: number, ek: Record<string, unknown> = {}) => ({ yon: 'gider', kategori: 'mal_alimi', firmaId, belgeTarihi: TARIH, vade: '2026-12-10', tutar: 100, kdvOrani: 0, ...ek });
  const belgeSayisi = async (firmaId: number) => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM finans_belge WHERE firma_id = $1', [firmaId]))!.n;
  const kurYaz = (tarih: string) => yaz('/finans/kur-ciftleri/ekle', { paraBirimi: 'USD', tarih, alis: 40, satis: 40.2 }, 'yonetici');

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
    ortam = await testVeritabaniKur('finans_uyari');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez.set('yonetici', String(c.headers['set-cookie']).split(';')[0] ?? '');
    const firmaIslemleri = ['musteri-tedarikci.oku', 'musteri-tedarikci.yaz'];
    await girisliKisi('muhasebe', ['sayfa.finans', 'finans.oku', 'finans.yaz', 'finans.iptal', 'finans.cek-yonet', 'finans.hesap-yonet', ...firmaIslemleri]);
    await girisliKisi('onayci', ['sayfa.finans', 'finans.oku', 'finans.onay']);
  });
  after(async () => { await ortam?.kaldir(); });

  test('aynı firma, gün, tutar ve yönde ikinci fatura sorulur, hiçbir şey yazılmaz; onaylanınca yazılır', async () => {
    const f = await firma();
    tamam(await yaz('/finans/belgeler/ekle', fatura(f, { belgeNo: 'ORN-1' })));
    const c = await yaz('/finans/belgeler/ekle', fatura(f, { belgeNo: 'ORN-2' }));
    assert.equal(c.durum, 400);
    assert.match(uyarilar(c)[0]?.ileti ?? '', /zaten var \(no ORN-1\)/, 'numaralar farklıyken de sorulur, var olanın numarası yazar');
    assert.equal(await belgeSayisi(f), 1);
    tamam(await yaz('/finans/belgeler/ekle', fatura(f, { belgeNo: 'ORN-2', onaylananUyarilar: uyarilar(c).map((u) => u.anahtar) })));
    // Onay görülen kayda verilir: araya giren başka bir ikiz yeniden sorulur.
    const eski = await yaz('/finans/belgeler/ekle', fatura(f, { onaylananUyarilar: uyarilar(c).map((u) => u.anahtar) }));
    assert.match(uyarilar(eski)[0]?.ileti ?? '', /no ORN-2/);
  });

  test('boş fatura no kaydı durdurmaz; firması, günü, tutarı, yönü ya da para birimi farklı olan, iptal edilen ve iade sorulmaz', async () => {
    const f = await firma();
    tamam(await kurYaz('2026-11-02'));
    const b = tamam(await yaz<{ belge: { id: number; surum: number } }>('/finans/belgeler/ekle', fatura(f))).belge;
    for (const ek of [{ firmaId: await firma() }, { belgeTarihi: '2026-11-09' }, { tutar: 100.01 }, { yon: 'gelir', kategori: 'urun_satisi' }, { paraBirimi: 'USD', kur: 40 }]) {
      assert.equal((await yaz('/finans/belgeler/ekle', fatura(f, ek))).durum, 200, JSON.stringify(ek));
    }
    tamam(await yaz('/finans/belgeler/ekle', fatura(f, { yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', iadeBelgeId: b.id })));
    const g = await firma();
    const iptal = tamam(await yaz<{ belge: { id: number; surum: number } }>('/finans/belgeler/ekle', fatura(g))).belge;
    tamam(await yaz(`/finans/belgeler/${iptal.id}/iptal`, { surum: iptal.surum, neden: 'Deneme iptali' }));
    tamam(await yaz('/finans/belgeler/ekle', fatura(g)));
  });

  test('elle yazılan kur kayıtlı kurdan yüzde 20 sapınca sorulmaz, üstünde iki yönde de sorulur; hafta sonu önceki kur geçerlidir', async () => {
    const usd = (kur: number, tutar: number, ek: Record<string, unknown> = {}) => ({ paraBirimi: 'USD', kur, tutar, ...ek });
    const f = await firma();
    for (const [kur, tutar] of [[48, 1], [32, 2]] as const) assert.equal((await yaz('/finans/belgeler/ekle', fatura(f, usd(kur, tutar, { belgeTarihi: '2026-11-07' })))).durum, 200, `${kur}`);
    for (const [kur, tutar] of [[48.01, 3], [31.99, 4], [400, 5]] as const) {
      const c = await yaz('/finans/belgeler/ekle', fatura(f, usd(kur, tutar, { belgeTarihi: '2026-11-07' })));
      assert.match(uyarilar(c)[0]?.ileti ?? '', /kayıtlı alış kuru 40/, `${kur}`);
      assert.equal((await yaz('/finans/belgeler/ekle', fatura(f, usd(kur, tutar, { belgeTarihi: '2026-11-07', onaylananUyarilar: uyarilar(c).map((u) => u.anahtar) })))).durum, 200);
    }
    // Kayıtlı kur (02.11) bir haftadan eskiyse karşılaştırılmaz: 09.11 sorulur, 10.11 sorulmaz.
    assert.equal(uyarilar(await yaz('/finans/belgeler/ekle', fatura(f, usd(400, 7, { belgeTarihi: '2026-11-09' })))).length, 1);
    assert.equal((await yaz('/finans/belgeler/ekle', fatura(f, usd(400, 8, { belgeTarihi: '2026-11-10' })))).durum, 200);
    // Hiç kur yoksa da sorulmaz.
    assert.equal((await yaz('/finans/belgeler/ekle', fatura(f, usd(400, 6, { belgeTarihi: '2026-10-01', vade: '2026-12-01' })))).durum, 200);
  });

  test('sapan kur çekte ve onay talebi açılırken de sorulur; bir kura verilen onay başka kuru geçirmez', async () => {
    const f = await firma(); const h = await hesap('USD');
    const gun = '2026-11-06';
    const cek = { yon: 'verilen', tur: 'cek', firmaId: f, duzenlemeTarihi: gun, vade: '2026-12-01', tutar: 5, paraBirimi: 'USD', kur: 400 };
    const c = await yaz('/finans/cekler/ekle', cek);
    assert.match(uyarilar(c)[0]?.ileti ?? '', /kayıtlı alış kuru 40/);
    const onaylananUyarilar = uyarilar(c).map((u) => u.anahtar);
    assert.equal(uyarilar(await yaz('/finans/cekler/ekle', { ...cek, kur: 4000, onaylananUyarilar })).length, 1);
    tamam(await yaz('/finans/cekler/ekle', { ...cek, onaylananUyarilar }));

    tamam(await esikleriYaz('100', null, null));
    const odeme = { ...odemeGovdesi(f, h, 7), tarih: gun, paraBirimi: 'USD', kur: 400 };
    for (const [hedef, govde] of [['odeme:ekle', odeme], ['cek:ekle', { ...cek, tutar: 6 }]] as const) {
      const t = await talepAc('odeme', hedef, govde);
      assert.equal(uyarilar(t).length, 1, `${hedef} ${ileti(t)}`);
      const talep = tamam(await talepAc('odeme', hedef, { ...govde, onaylananUyarilar: uyarilar(t).map((u) => u.anahtar) })).talep;
      // Talepte geçilen uyarı uygularken yeniden sorulmaz.
      const onayli = tamam(await onayla(talep)).talep;
      tamam(await yaz(`/finans/onay-talepleri/${talep.id}/uygula`, { surum: onayli.surum }));
    }
    tamam(await esikleriYaz(null, null, null));
  });

  test('belge düzeltmesinde kur ya da tarih değişince sorulur, ikisi de aynıysa sorulmaz; iade sorulmaz', async () => {
    const f = await firma();
    const g = fatura(f, { paraBirimi: 'USD', kur: 400, belgeTarihi: '2026-11-06' });
    const ilk = await yaz('/finans/belgeler/ekle', g);
    const b = tamam(await yaz<{ belge: { id: number; surum: number } }>('/finans/belgeler/ekle', { ...g, onaylananUyarilar: uyarilar(ilk).map((u) => u.anahtar) })).belge;
    const { yon: _y, ...alanlar } = g;
    const d = tamam(await yaz<{ belge: { surum: number } }>(`/finans/belgeler/${b.id}/duzelt`, { ...alanlar, aciklama: 'Deneme', surum: b.surum })).belge;
    assert.equal(uyarilar(await yaz(`/finans/belgeler/${b.id}/duzelt`, { ...alanlar, belgeTarihi: '2026-11-05', surum: d.surum })).length, 1);
    tamam(await yaz('/finans/belgeler/ekle', { ...g, yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', iadeBelgeId: b.id, tutar: 10 }));
  });

  test('iki uyarı birlikte döner; belge düzeltmesi kendini ikiz saymaz, değişen kuru sorar', async () => {
    const f = await firma();
    const g = fatura(f, { paraBirimi: 'USD', kur: 40, belgeTarihi: '2026-11-06' });
    const b = tamam(await yaz<{ belge: { id: number; surum: number } }>('/finans/belgeler/ekle', g)).belge;
    assert.deepEqual(uyarilar(await yaz('/finans/belgeler/ekle', { ...g, kur: 4 })).map((u) => u.anahtar.split(':')[0]), ['ayni-fatura', 'kur-sapmasi']);
    const { yon: _y, ...alanlar } = g;
    const d = tamam(await yaz<{ belge: { surum: number } }>(`/finans/belgeler/${b.id}/duzelt`, { ...alanlar, aciklama: 'Deneme', surum: b.surum })).belge;
    const c = await yaz(`/finans/belgeler/${b.id}/duzelt`, { ...alanlar, kur: 4, surum: d.surum });
    assert.equal(uyarilar(c).length, 1);
    tamam(await yaz(`/finans/belgeler/${b.id}/duzelt`, { ...alanlar, kur: 4, surum: d.surum, onaylananUyarilar: uyarilar(c).map((u) => u.anahtar) }));
  });

  test('toplu aktarım: dosyadaki ve kayıtlı ikizler tek uyarıda satır numarasıyla sorulur, hiçbir satır yazılmaz; onaylanınca hepsi yazılır', async () => {
    const f = await firma();
    const ad = tamam(await oku<{ firma: { ad: string } }>(`/musteri-tedarikci/firmalar/${f}`)).firma.ad;
    tamam(await yaz('/finans/belgeler/ekle', fatura(f, { tutar: 70 })));
    const satir = (tutar: number, ek: Record<string, unknown> = {}) => ({ belgeTarihi: TARIH, yon: 'gider', kategori: 'mal_alimi', firma: ad, tutar, kdvOrani: 0, vade: '2026-12-01', ...ek });
    const satirlar = [satir(70), satir(80), satir(80), satir(90, { paraBirimi: 'USD', kur: 4, belgeTarihi: '2026-11-06' })];
    const c = await yaz('/finans/toplu-ice-aktar', { satirlar }, 'yonetici');
    assert.deepEqual(uyarilar(c).map((u) => /\(satır ([\d, ]+)\)/.exec(u.ileti)?.[1]), ['1, 3', '4'], ileti(c));
    assert.equal(await belgeSayisi(f), 1);
    const onaylananUyarilar = uyarilar(c).map((u) => u.anahtar);
    assert.equal((await yaz('/finans/toplu-ice-aktar', { satirlar: [satir(80), ...satirlar], onaylananUyarilar }, 'yonetici')).durum, 400, 'dosya değişince yeniden sorulur');
    tamam(await yaz('/finans/toplu-ice-aktar', { satirlar, onaylananUyarilar }, 'yonetici'));
    assert.equal(await belgeSayisi(f), 5);
  });

  test('günlük sınır: aynı firmaya aynı gün ödemeler toplanır; sınıra eşit toplam da onay ister, başka gün, başka firma ve iptal edilen toplanmaz', async () => {
    const f = await firma(); const h = await hesap();
    tamam(await esikleriYaz('100', null, null));
    const o = tamam(await yaz<{ odeme: { id: number; surum: number } }>('/finans/odemeler/ekle', odemeGovdesi(f, h, 60))).odeme;
    const c = await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 40));
    assert.match(ileti(c), /aynı gün 60,00 TL ödendi; bu ödemeyle toplam 100,00 TL olur\. Ödeme için 100,00 TL/);
    assert.deepEqual(ayniGun(c), { onceTl: '60.00', toplamTl: '100.00' });
    tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 39.99)));
    tamam(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 60), tarih: '2026-11-09' }));
    tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(await firma(), h, 60)));
    assert.equal((await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 40))).durum, 400);
    tamam(await yaz(`/finans/odemeler/${o.id}/iptal`, { surum: o.surum, neden: 'Deneme iptali' }));
    tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 40)));
    // Tahsilat ne toplanır ne sorulur.
    tamam(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 5000), yon: 'gelir' }));
    tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 20)));
  });

  test('beş ödeme yolu da toplanır ve sorulur; talep de günlük toplamla açılır, uygulanır', async () => {
    const h = await hesap();
    const belge = (ek: Record<string, unknown>) => (f: number) => ['/finans/belgeler/ekle', 'belge:ekle', fatura(f, { tutar: 60, ...ek })] as const;
    const yollar: Record<string, (f: number) => Promise<readonly [string, string, Record<string, unknown>]> | readonly [string, string, Record<string, unknown>]> = {
      odeme: (f) => ['/finans/odemeler/ekle', 'odeme:ekle', odemeGovdesi(f, h, 60)],
      pesin: belge({ pesin: { yontem: 'banka', hesapId: h, tarih: TARIH } }),
      belgeCeki: belge({ cek: { tur: 'cek', banka: 'Deneme Banka', seriNo: 'ORN-1', vade: '2026-12-01' } }),
      cek: (f) => ['/finans/cekler/ekle', 'cek:ekle', { yon: 'verilen', tur: 'cek', firmaId: f, duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 60 }],
      ciro: async (f) => {
        const c = tamam(await yaz<{ cek: { id: number; surum: number } }>('/finans/cekler/ekle', { yon: 'alinan', tur: 'cek', firmaId: await firma(), duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 60 })).cek;
        return [`/finans/cekler/${c.id}/ciro`, `cek:${c.id}:ciro`, { surum: c.surum, firmaId: f, tarih: TARIH, dagitimlar: [] }];
      },
      duzenli: async (f) => {
        const d = tamam(await yaz<{ duzenli: { id: number } }>('/finans/duzenli-odemeler/ekle', { ad: `Deneme kira ${f}`, kategori: 'kira', firmaId: f, tutar: 60, kdvOrani: 0, ayinGunu: 10 }, 'yonetici')).duzenli;
        return [`/finans/duzenli-odemeler/${d.id}/odendi`, `duzenli:${d.id}:odendi`, { tarih: TARIH, hesapId: h, yontem: 'banka' }];
      },
    };
    for (const [ad, kur] of Object.entries(yollar)) {
      // Önce bu yolla 60 ödenir: sonraki 40 sınıra takılır (yol toplama girer).
      const f = await firma();
      const [yol, , govde] = await kur(f);
      assert.equal((await yaz(yol, govde)).durum, 200, `${ad} tek başına sınırın altında`);
      assert.deepEqual(ayniGun(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 40))), { onceTl: '60.00', toplamTl: '100.00' }, `${ad} toplama girer`);
      // Sonra 40 ödenmiş firmada bu yol sorulur; talep açılır, onaylanır, uygulanır.
      const g = await firma();
      tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(g, h, 40)));
      const [yol2, hedef, govde2] = await kur(g);
      assert.deepEqual(ayniGun(await yaz(yol2, govde2)), { onceTl: '40.00', toplamTl: '100.00' }, `${ad} sorulur`);
      const t = tamam(await talepAc('odeme', hedef, govde2)).talep;
      assert.deepEqual([t.tutarTl, t.ayrinti.ayniGunTl, t.ayrinti.ayniGunTalepTl], ['60.00', '40.00', null], ad);
      const onayli = tamam(await onayla(t)).talep;
      tamam(await yaz(`/finans/onay-talepleri/${t.id}/uygula`, { surum: onayli.surum }));
    }
  });

  test('peşin alışta sınıra belgenin değil ödemenin günü sayılır', async () => {
    const f = await firma(); const h = await hesap();
    tamam(await yaz('/finans/belgeler/ekle', fatura(f, { tutar: 60, belgeTarihi: '2026-11-09', pesin: { yontem: 'banka', hesapId: h, tarih: TARIH } })));
    assert.deepEqual(ayniGun(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, 40))), { onceTl: '60.00', toplamTl: '100.00' });
    tamam(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 40), tarih: '2026-11-09' }));
    // Sorulan ödeme peşin alışın kendisiyse de günü ödemenindir.
    const g = await firma();
    tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(g, h, 40)));
    assert.deepEqual(ayniGun(await yaz('/finans/belgeler/ekle', fatura(g, { tutar: 60, belgeTarihi: '2026-11-09', pesin: { yontem: 'banka', hesapId: h, tarih: TARIH } }))), { onceTl: '40.00', toplamTl: '100.00' });
  });

  test('dövizli ödeme TL karşılığıyla toplanır; toplanan ödemenin kayıtlı kuru yoksa sınır aşılmış sayılır', async () => {
    const f = await firma(); const h = await hesap();
    tamam(await yaz('/finans/cekler/ekle', { yon: 'verilen', tur: 'cek', firmaId: f, duzenlemeTarihi: '2026-11-06', vade: '2026-12-01', tutar: 2, paraBirimi: 'USD', kur: 40 }));
    assert.deepEqual(ayniGun(await yaz('/finans/odemeler/ekle', { ...odemeGovdesi(f, h, 20), tarih: '2026-11-06' })), { onceTl: '80.00', toplamTl: '100.00' });
    const g = await firma();
    tamam(await esikleriYaz(null, null, null));
    tamam(await yaz('/finans/cekler/ekle', { yon: 'verilen', tur: 'cek', firmaId: g, duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 1, paraBirimi: 'EUR', kur: 1 }));
    tamam(await esikleriYaz('100', null, null));
    assert.match(ileti(await yaz('/finans/odemeler/ekle', odemeGovdesi(g, h, 5))), /ikinci kişinin onayını/);
  });

  test('onaylayan aynı firma ve günün öteki açık taleplerini görür; karara bağlanan ve vazgeçilen düşer', async () => {
    const f = await firma(); const h = await hesap();
    const a = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 200))).talep;
    const b = tamam(await talepAc('odeme', 'odeme:ekle', odemeGovdesi(f, h, 300))).talep;
    tamam(await talepAc('odeme', 'odeme:ekle', { ...odemeGovdesi(f, h, 400), tarih: '2026-11-09' }));
    const gor = async () => new Map(tamam(await oku<{ talepler: OnayTalebi[] }>('/finans/onay-talepleri', 'onayci')).talepler.map((t) => [t.id, t.ayrinti.ayniGunTalepTl]));
    assert.deepEqual([(await gor()).get(a.id), (await gor()).get(b.id)], ['300.00', '200.00']);
    tamam(await yaz(`/finans/onay-talepleri/${b.id}/vazgec`, { surum: b.surum }));
    assert.deepEqual([(await gor()).get(a.id), (await gor()).get(b.id)], [null, null]);
  });

  test('onaylanan uyarı onayın özetini değiştirmez; talepten sonra çıkan uyarı uygularken sorulur ve geçilir', async () => {
    const f = await firma(); const h = await hesap();
    const g = fatura(f, { tutar: 500, pesin: { yontem: 'banka', hesapId: h, tarih: TARIH } });
    const t = tamam(await talepAc('odeme', 'belge:ekle', g)).talep;
    const onayli = tamam(await onayla(t)).talep;
    tamam(await yaz('/finans/belgeler/ekle', fatura(f, { tutar: 500 })));
    const c = await yaz(`/finans/onay-talepleri/${t.id}/uygula`, { surum: onayli.surum });
    assert.equal(uyarilar(c).length, 1);
    assert.equal(await belgeSayisi(f), 1);
    tamam(await yaz(`/finans/onay-talepleri/${t.id}/uygula`, { surum: onayli.surum, onaylananUyarilar: uyarilar(c).map((u) => u.anahtar) }));
    assert.equal(await belgeSayisi(f), 2);
    // Talep açılırken de sorulur.
    assert.equal(uyarilar(await talepAc('odeme', 'belge:ekle', g)).length, 1);
  });

  // Kilit komutun başındadır: iki istek de kilitte beklerken henüz hiçbir şey okumamıştır; bırakılınca ikincisi birinciyi görür.
  const ikisiBirden = async (firmaId: number, yol: string, govde: Record<string, unknown>, ikinci: readonly [string, Record<string, unknown>] = [yol, govde]): Promise<Cevap[]> => {
    let sonuclar: Promise<Cevap[]> | undefined;
    await vt().tx(async (db) => {
      await islemKilidiAl(db, `finans.firma-gunu:${TARIH}`, firmaId);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      sonuclar = Promise.all([yaz(yol, govde), yaz(...ikinci)]);
      await kilitteBekleyenler(ortam!.sahip, pid, 2);
    });
    return sonuclar!;
  };
  test('aynı anda girilen iki ödemeden biri sınıra, iki aynı faturadan biri uyarıya düşer', async () => {
    const f = await firma(); const h = await hesap();
    const o = await ikisiBirden(f, '/finans/odemeler/ekle', odemeGovdesi(f, h, 60));
    assert.deepEqual(o.map((c) => c.durum).sort(), [200, 400]);
    assert.deepEqual(ayniGun(o.find((c) => c.durum === 400)!), { onceTl: '60.00', toplamTl: '120.00' });
    const g = await firma();
    const b = await ikisiBirden(g, '/finans/belgeler/ekle', fatura(g));
    assert.deepEqual(b.map((c) => c.durum).sort(), [200, 400]);
    assert.equal(await belgeSayisi(g), 1);
  });
  test('çek, ciro, düzenli ödeme ve günü farklı peşin alış da aynı kilitte bekler: aynı anda girilen ödemeyle birlikte sınırı aşan ikinci kayıt durur', async () => {
    const h = await hesap();
    tamam(await esikleriYaz('100', null, null));
    const yollar: Record<string, (f: number) => Promise<readonly [string, Record<string, unknown>]>> = {
      cek: async (f) => ['/finans/cekler/ekle', { yon: 'verilen', tur: 'cek', firmaId: f, duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 60 }],
      ciro: async (f) => {
        const c = tamam(await yaz<{ cek: { id: number; surum: number } }>('/finans/cekler/ekle', { yon: 'alinan', tur: 'cek', firmaId: await firma(), duzenlemeTarihi: TARIH, vade: '2026-12-01', tutar: 60 })).cek;
        return [`/finans/cekler/${c.id}/ciro`, { surum: c.surum, firmaId: f, tarih: TARIH, dagitimlar: [] }];
      },
      duzenli: async (f) => {
        const d = tamam(await yaz<{ duzenli: { id: number } }>('/finans/duzenli-odemeler/ekle', { ad: `Deneme kira ${f}`, kategori: 'kira', firmaId: f, tutar: 60, kdvOrani: 0, ayinGunu: 10 }, 'yonetici')).duzenli;
        return [`/finans/duzenli-odemeler/${d.id}/odendi`, { tarih: TARIH, hesapId: h, yontem: 'banka' }];
      },
      pesin: async (f) => ['/finans/belgeler/ekle', fatura(f, { tutar: 60, belgeTarihi: '2026-11-09', pesin: { yontem: 'banka', hesapId: h, tarih: TARIH } })],
    };
    for (const [ad, kur] of Object.entries(yollar)) {
      const f = await firma();
      const c = await ikisiBirden(f, ...await kur(f), ['/finans/odemeler/ekle', odemeGovdesi(f, h, 60)]);
      assert.deepEqual(c.map((x) => x.durum).sort(), [200, 400], `${ad} ${c.map(ileti).join(' | ')}`);
      assert.deepEqual(ayniGun(c.find((x) => x.durum === 400)!), { onceTl: '60.00', toplamTl: '120.00' }, ad);
    }
  });

  test('sınır boşken aynı gün toplamı kimseyi durdurmaz', async () => {
    const f = await firma(); const h = await hesap();
    tamam(await esikleriYaz(null, null, null));
    for (const tutar of [90, 95, 100_000]) tamam(await yaz('/finans/odemeler/ekle', odemeGovdesi(f, h, tutar)));
  });
});
