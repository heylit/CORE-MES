import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from './cekirdek/test-vt.ts';
import type { TestVeritabani } from './cekirdek/test-vt.ts';
import { uygulamaKur } from './cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../paylasilan/istek-kimligi.ts';
import type { Belge, FinansOzetiCevabi } from '../paylasilan/sozlesme/finans.ts';
import { rolAl, rolAta, yoneticiOlustur } from './moduller/kisiler/disari.ts';
import { uygulamaSecenekleri } from './uygulama-secenekleri.ts';
import { yineDeKaydet } from './test-ortak.ts';

// Uçtan uca finans akışları (4230): D1 satış faturası > tahsilat > belge kapanır, alacak ve gecikmiş tahsilat sıfıra iner; D2 kısmi
// tahsilat belgeyi açık bırakır, kalan vadesiyle gecikmişte görünür, vadesi gelmemiş belge gecikmişe girmez; kalanı aşan dağıtım reddedilir.
// Gerçek kablolama, göçün verdiği rollerle (muhasebe yazar, müdür okur). Saat her testin içinde sahte (t.mock; before kancasında
// sabitlemek CI'daki Node 24'te alt testleri iptal ettirdi): an tesisin sabit bir günüdür, vade ona göre geçmiş
// ya da gelecek; koşu saatinden bağımsız. Veriler ORN- örnektir.
// akis-modulleri: finans, musteri-tedarikci
const PAROLA = 'dogru-parola-1';
const AN = Date.parse('2026-10-20T09:00:00Z');
const GECMIS_VADE = '2026-10-10';
const GELECEK_VADE = '2026-11-15';
const BELGE_TARIHI = '2026-10-01';
const TAHSILAT_TARIHI = '2026-10-19';
const ASIYOR = { kod: 'GECERSIZ', mesaj: 'Dağıtım belgenin kalan tutarını aşıyor.' };

interface Cevap<T> { durum: number; govde: T }
interface Liste<T> { satirlar: T[] }
interface Hesap { id: number; bakiye: string }
type Ozet = Pick<FinansOzetiCevabi, 'gecikenTahsilat' | 'alacakTl'>;

describe('akış D (4230): fatura, tahsilat ve vade uçtan uca, gerçek PostgreSQL', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerez.get(kim) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const oku = async <T>(kim: string, yol: string): Promise<T> => tamam(await istek<T>(kim, 'GET', yol));
  const yaz = <T>(kim: string, yol: string, govde: unknown) => istek<T>(kim, 'POST', yol, govde);

  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, `giriş ${kullaniciAdi}`);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error(`rol yok: ${rolKodu}`);
    await vt().tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol.id);
      await rolAl(db, yoneticiId, k, yr.id);
    });
    await giris(kullaniciAdi);
  }

  let firma = 0;
  let hesap = 0;
  const fatura = async (tutar: number, vade: string): Promise<Belge> => tamam(await yineDeKaydet((g) => yaz<{ belge: Belge }>('muhasebe', '/finans/belgeler/ekle', g), {
    yon: 'gelir', kategori: 'urun_satisi', firmaId: firma, belgeTarihi: BELGE_TARIHI, vade, tutar, kdvOrani: 20,
  })).belge;
  const tahsilat = (belgeId: number, tutar: number, belgeTutari = tutar) => yaz<unknown>('muhasebe', '/finans/odemeler/ekle', {
    yon: 'gelir', firmaId: firma, tarih: TAHSILAT_TARIHI, yontem: 'banka', hesapId: hesap, tutar, dagitimlar: [{ belgeId, belgeTutari }],
  });
  const belge = async (id: number, kim = 'muhasebe'): Promise<[string, string, string]> => {
    const b = (await oku<Liste<Belge>>(kim, '/finans/belgeler?sayfaBoyu=200')).satirlar.find((x) => x.id === id);
    if (!b) throw new Error(`belge yok: ${String(id)}`);
    return [b.durum, b.kalan, b.vade];
  };
  const bakiye = async (): Promise<string> => (await oku<Liste<Hesap>>('muhasebe', '/finans/hesaplar')).satirlar.find((h) => h.id === hesap)!.bakiye;
  const ozet = async (kim = 'muhasebe'): Promise<Ozet> => {
    const o = await oku<FinansOzetiCevabi>(kim, '/finans/ozet');
    return { gecikenTahsilat: o.gecikenTahsilat, alacakTl: o.alacakTl };
  };

  before(async () => {
    ortam = await testVeritabaniKur('akisfinans');
    app = await uygulamaKur(uygulamaSecenekleri(ortam.vt, ortam.ayar));
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await rolluKisi('muhasebe', 'muhasebe_finans');
    await rolluKisi('mudur', 'mudur');
    firma = tamam(await yaz<{ firma: { id: number } }>('muhasebe', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Musteri', tur: 'musteri' })).firma.id;
    hesap = tamam(await yaz<{ hesap: { id: number } }>('muhasebe', '/finans/hesaplar/ekle', {
      ad: 'ORN Banka', tur: 'banka', paraBirimi: 'TRY', acilisBakiyesi: 0, acilisTarihi: '2026-01-01',
    })).hesap.id;
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('D1 fatura > tahsilat > bakiye sıfır: vadesi geçmiş satış faturası gecikmişte görünür; tam tahsilatla kapanır, alacak ve gecikmiş sıfıra iner, para hesaba girer', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: AN });
    const f = await fatura(1000, GECMIS_VADE);
    assert.deepEqual([f.toplam, f.durum], ['1200.00', 'acik'], 'KDV dahil toplam');
    assert.deepEqual(await belge(f.id), ['acik', '1200.00', GECMIS_VADE]);
    assert.deepEqual(await ozet(), { gecikenTahsilat: { sayi: 1, tutarTl: '1200.00' }, alacakTl: '1200.00' });

    tamam(await tahsilat(f.id, 1200));
    assert.deepEqual(await belge(f.id), ['kapandi', '0.00', GECMIS_VADE]);
    assert.equal(await bakiye(), '1200.00', 'tahsilat banka hesabına girer');
    assert.deepEqual(await ozet(), { gecikenTahsilat: { sayi: 0, tutarTl: '0.00' }, alacakTl: '0.00' }, 'alacak ve gecikmiş sıfır');
    // Müdür aynı rakamı okur, yazamaz.
    assert.deepEqual(await ozet('mudur'), { gecikenTahsilat: { sayi: 0, tutarTl: '0.00' }, alacakTl: '0.00' });
    assert.deepEqual(await belge(f.id, 'mudur'), ['kapandi', '0.00', GECMIS_VADE]);
    const kapali = await tahsilat(f.id, 1);
    assert.deepEqual([kapali.durum, kapali.govde], [422, ASIYOR], 'kapanmış belgeye dağıtım reddedilir');
    const mudurYazar = await yaz<{ kod?: string }>('mudur', '/finans/odemeler/ekle', {
      yon: 'gelir', firmaId: firma, tarih: TAHSILAT_TARIHI, yontem: 'banka', hesapId: hesap, tutar: 1, dagitimlar: [],
    });
    assert.equal(mudurYazar.durum, 403, 'müdür tahsilat yazamaz');
    assert.equal(await bakiye(), '1200.00', 'reddedilenler hesaba girmez');
  });

  test('D2 kısmi ödeme ve vade: kısmi tahsilat belgeyi açık bırakır, kalan vadesiyle gecikmişte; vadesi gelmemiş belge gecikmişe girmez; kalanı aşan dağıtım reddedilir', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: AN });
    const once = await bakiye();
    const gecmis = await fatura(1000, GECMIS_VADE);
    const gelecek = await fatura(500, GELECEK_VADE);
    assert.deepEqual(await ozet(), { gecikenTahsilat: { sayi: 1, tutarTl: '1200.00' }, alacakTl: '1800.00' }, 'vadesi gelmemiş belge alacakta, gecikmişte değil');

    tamam(await tahsilat(gecmis.id, 500));
    assert.deepEqual(await belge(gecmis.id), ['acik', '700.00', GECMIS_VADE], 'kısmi tahsilat: açık, kalan 700, vade değişmez');
    assert.deepEqual(await belge(gelecek.id), ['acik', '600.00', GELECEK_VADE]);
    assert.deepEqual(await ozet(), { gecikenTahsilat: { sayi: 1, tutarTl: '700.00' }, alacakTl: '1300.00' }, 'gecikmiş yalnız kalan kadar');

    const asan = await tahsilat(gecmis.id, 800);
    assert.deepEqual([asan.durum, asan.govde], [422, ASIYOR], 'kalanı aşan dağıtım reddedilir');
    assert.deepEqual(await belge(gecmis.id), ['acik', '700.00', GECMIS_VADE], 'reddedilen dağıtım belgeye yazılmaz');
    assert.equal(Number(await bakiye()) - Number(once), 500, 'reddedilen tahsilat hesaba girmez');

    tamam(await tahsilat(gecmis.id, 700));
    assert.deepEqual(await belge(gecmis.id), ['kapandi', '0.00', GECMIS_VADE]);
    assert.deepEqual(await ozet(), { gecikenTahsilat: { sayi: 0, tutarTl: '0.00' }, alacakTl: '600.00' }, 'kalan alacak yalnız vadesi gelmemiş belge');
    assert.equal(Number(await bakiye()) - Number(once), 1200);
  });
});
