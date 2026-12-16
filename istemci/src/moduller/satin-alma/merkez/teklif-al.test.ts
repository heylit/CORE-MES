import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, bas, dugmesi, ekranliBagla, talebiAc, talepYuklendi, tedarikciSec, tedarikciSecenekleri, testOturumuYaz } from './test-ekrani.ts';
import { acilisOku, merkezAc } from './bagla.ts';
import { jobs } from './roles.ts';
import { nextStep } from './views.ts';
import type { PurchaseRequest } from './tipler.ts';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// 3467: Teklif al adımının girişleri, e-posta taslağının kenar durumları, form yolu ve taslağın sıfırlanması.
const LOGO = 'data:image/png;base64,iVBORw0KGgo=';
const ted = (firmaId: number, ad: string, eposta: string | null) => ({
  firmaId, ad, vergiNo: null, yetkili: null, telefon: null, eposta, sehir: null, firmaAktif: true, firmaSurum: null,
  durum: 'aktif', kaliteDurumu: null, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z',
}) as unknown as AcilisCevabi['tedarikciler'][number];
const POSTALI = ted(41, 'ORN- Postalı Tedarikçi', 'orn@ornek.invalid');
const POSTASIZ = ted(42, 'ORN- Postasız Tedarikçi', null);
const talep = (id: string, no: string, durum: Talep['durum'], ek: Partial<Talep> = {}): Talep => ({
  id, no, baslik: `ORN- ${no}`, birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN- Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum, iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: `${id.slice(0, -2)}c1`, katalogId: null, ad: 'ORN- Kalem', ozellik: '', miktar: '2', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
  ...ek,
});
const T1 = talep('00000000-0000-4000-8000-000000000201', 'ST-2026-011', 'taslak');
const T2 = talep('00000000-0000-4000-8000-000000000301', 'ST-2026-012', 'teklif_isteniyor', { teklifIstekleri: [{ firmaId: 41, gonderim: '2026-11-18', sonTarih: '2026-11-21' }] });
const T3 = talep('00000000-0000-4000-8000-000000000401', 'ST-2026-013', 'iptal');

const pr = (r: Partial<PurchaseRequest>): PurchaseRequest => ({
  id: 'p1', no: 'ST-2026-001', title: 'ORN', department: '', requester: '', needDate: '', notes: '', priority: 'normal',
  items: [{ id: 'k1', name: 'ORN- Kalem', spec: '', qty: 1, unit: 'adet' }], quotes: [], rfqs: [], log: [], createdAt: 0, status: 'draft', ...r,
} as PurchaseRequest);

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; });

describe('3467 Teklif al girişleri', () => {
  it('adresteki ?bolum=rfq tanınır', () => {
    expect(acilisOku(new URLSearchParams('talep=x&bolum=rfq'))).toEqual({ talep: 'x', bolum: 'rfq' });
  });
  it('cevabı beklenen talepte Hatırlat Teklif al adımına gider', () => {
    const n = nextStep(pr({ status: 'rfq', rfqs: [{ supplierId: '41', sentAt: '2026-11-18', dueDate: '2026-11-21' }] }));
    expect(n.b.find((b) => b[1] === 'Hatırlat')?.[3]).toBe('rfq');
  });
});

// 4442: Teklif al paneli kalktı; tedarikçi seçimi ve kayıt Tedarikçi ekle penceresinde, e-posta taslağı firmanın E-posta düğmesinde,
// form firmanın Form düğmesinde (teklif tablosu). Aralık dışı gün kutusu ve formdan Geri ile seçim koruma yok (pencere tek adımdır).
describe('3467 Teklif al ekranı (4442 teklif tablosunda)', () => {
  it('Tedarikçi ekle Teklif adımını ve pencereyi açar; e-posta kenar durumları, +2/+3 gün, formda logo, taslak talebe özgü', async () => {
    const acilis: AcilisCevabi = {
      kullanici: { id: 7, ad: 'ORN- Alıcı' }, talepler: [T1, T2, T3], tedarikciler: [POSTALI, POSTASIZ], firmaKartlari: [], katalog: [],
      ayarlar: {
        sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 3, fiyatUyariYuzdesi: '10', kurTarihi: null,
        kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
      },
      teklifIstekFormu: {
        icerik: { baslik: 'TEKLİF İSTEME FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' },
        surum: 1, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
      },
    } as AcilisCevabi;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (ayar?.method === 'POST') return new Response(JSON.stringify({ ...T1, ...(JSON.parse(String(ayar.body)) as object), surum: 2 }), { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify(adres === '/api/kurum-logosu' ? { logo: LOGO } : acilis), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const pano: string[] = [];
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (m: string) => { pano.push(m); } } });
    Element.prototype.scrollIntoView = () => undefined;
    window.scrollTo = () => undefined;
    testOturumuYaz(YAZAN_OTURUM);
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(talepYuklendi(T1.id)).toBe(true));

    // İş kutusunda taslak talebin işi Teklif adımına götürür.
    expect(jobs().draft?.find((j) => j.r.id === T1.id)?.tab).toBe('rfq');

    talebiAc(T1.id);
    const bolum = () => kok.querySelector('#main .sa-adim-govde')?.getAttribute('data-sec');
    // 3696: talep hangi girişten açılırsa açılsın Kalemler adımıyla başlar. 4467 D4b: sade talep sayfası; başlığın ana düğmesi
    // "Tedarikçi ekle" teklif toplama sayfasını ve pencereyi açar.
    await vi.waitFor(() => expect(bolum()).toBe('items'));
    await vi.waitFor(() => expect(kok.querySelector('#sa-ekran .tc-sbaslik .tc-dugme-birincil')).not.toBeNull());
    const ana = kok.querySelector<HTMLButtonElement>('#sa-ekran .tc-sbaslik .tc-dugme-birincil')!;
    expect(ana.textContent).toContain('Tedarikçi ekle');
    bas(ana);
    const pencere = () => document.querySelector<HTMLElement>('[role="dialog"]');
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Tedarikçi ekle'));

    // 3706: son cevap tarihi gün sayısıyla da seçilir; varsayılan bugün + 3, düğmeler +2 ve +3.
    const bugunden = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const tarih = () => pencere()!.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(tarih().value).toBe(bugunden(3));
    expect(dugmesi(pencere()!, '+3 gün')!.getAttribute('aria-pressed')).toBe('true');
    bas(dugmesi(pencere()!, '+2 gün')!);
    expect(tarih().value).toBe(bugunden(2));
    expect(dugmesi(pencere()!, '+2 gün')!.getAttribute('aria-pressed')).toBe('true');
    expect(dugmesi(pencere()!, '+3 gün')!.getAttribute('aria-pressed')).toBe('false');
    expect(pencere()!.textContent).toMatch(/2 gün · \d\d\.\d\d\.\d{4}/);
    tedarikciSec(pencere()!, 'ORN- Postasız Tedarikçi');
    tedarikciSec(pencere()!, 'ORN- Postalı Tedarikçi');
    bas(dugmesi(pencere()!, 'Tedarikçileri ekle')!);
    await vi.waitFor(() => expect(pencere()).toBeNull());

    // E-postası olmayan tedarikçi: alıcı yazılmaz, programda açma bağlantısı yok; postalıda alıcı ve bağlantı var.
    const eposta = (ad: string) => dugmesi(kok, `${ad} teklif isteme e-postası`);
    await vi.waitFor(() => expect(eposta('ORN- Postasız Tedarikçi')).not.toBeNull());
    bas(eposta('ORN- Postasız Tedarikçi')!);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Alıcı: e-posta adresi kayıtlı değil'));
    expect(pencere()!.querySelector('a[href^="mailto:"]')).toBeNull();
    // Kopyalanan metin konuyla başlar.
    bas(dugmesi(pencere()!, 'Metni kopyala')!);
    await vi.waitFor(() => expect(pano).toHaveLength(1));
    expect(pano[0]).toMatch(/^Konu: Fiyat teklifi talebi, ST-2026-011 ORN- ST-2026-011\n\n/);
    bas(dugmesi(pencere()!, 'Kapat')!);
    await vi.waitFor(() => expect(pencere()).toBeNull());
    bas(eposta('ORN- Postalı Tedarikçi')!);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Alıcı: orn@ornek.invalid'));
    expect(pencere()!.querySelector('a[href^="mailto:"]')?.getAttribute('href')).toMatch(/^mailto:orn%40ornek\.invalid\?subject=/);
    bas(dugmesi(pencere()!, 'Kapat')!);
    await vi.waitFor(() => expect(pencere()).toBeNull());

    // Form: logo basılır.
    bas(dugmesi(kok, 'ORN- Postalı Tedarikçi teklif talep formu')!);
    // 4441 D9: form önce "Teklif detayları" ön formuyla açılır; "Formu göster" kâğıda geçer.
    await vi.waitFor(() => expect(dugmesi(pencere()!, 'Formu göster')).not.toBeNull());
    bas(dugmesi(pencere()!, 'Formu göster')!);
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"] .ekf-logo img')?.getAttribute('src')).toBe(LOGO));
    bas(dugmesi(pencere()!, 'Kapat')!);
    await vi.waitFor(() => expect(pencere()).toBeNull());

    // Başka talep: cevabı beklenen tedarikçi tabloda "Bekleniyor"; eklemede listede yok.
    // 4467 D4b: teklif bölümü teklif toplama sayfasında açılır.
    merkezAc({ talep: T2.id, bolum: 'rfq' });
    await vi.waitFor(() => expect(kok.querySelector('.sa-teklif-toplama')?.textContent).toContain(T2.no));
    await vi.waitFor(() => expect(kok.querySelector('table[aria-label="Teklif tablosu"]')?.textContent).toContain('Bekleniyor'));
    bas(dugmesi(kok, 'Tedarikçi ekle')!);
    await vi.waitFor(() => expect(dugmesi(pencere() ?? document.createElement('div'), 'Tedarikçi ara')).not.toBeNull());
    expect(tedarikciSecenekleri(pencere()!).map((x) => x[0])).toContain('ORN- Postasız Tedarikçi');
    expect(tedarikciSecenekleri(pencere()!).map((x) => x[0])).not.toContain('ORN- Postalı Tedarikçi');
    expect(tarih().value).toBe(bugunden(3));

    // Kapalı (iptal) talepte tedarikçi ekleme yok, tablo salt okunur.
    // Teklif toplama sayfasında başka talep açılınca (adres değişince kabuk merkezAc'ı çağırır) sayfa o talebe geçer.
    merkezAc({ talep: T3.id, bolum: 'rfq' });
    await vi.waitFor(() => expect(kok.querySelector('.sa-teklif-toplama')?.textContent).toContain(T3.no));
    await vi.waitFor(() => expect(kok.textContent).toContain('Talep iptal edildi; teklifler salt okunur.'));
    expect(dugmesi(kok, 'Tedarikçi ekle')).toBeNull();
    kapat();
  });
});
