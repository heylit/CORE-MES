import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, bas, dugmesi, ekranliBagla, talebiAc, talepYuklendi, tedarikciSec, tedarikciSecenekleri, testOturumuYaz } from './test-ekrani.ts';
import { adimSirasi, ilerlemeNoktalari } from './views.ts';
import type { PurchaseRequest, RequestStatus } from './tipler.ts';

const talep = (r: Partial<PurchaseRequest> & { status: RequestStatus }): PurchaseRequest => ({
  id: 't1', no: 'ST-2026-001', title: 'Deneme', department: '', requester: '', needDate: '', notes: '', priority: 'normal',
  items: [{ id: 'k1', name: 'Deneme kalem', spec: '', qty: 1, unit: 'adet' }], quotes: [], rfqs: [], log: [], createdAt: 0, ...r,
} as PurchaseRequest);
const TED = {
  firmaId: 41, ad: 'ORN- Tedarikçi', vergiNo: null, yetkili: 'ORN- Yetkili', telefon: null, eposta: 'orn@ornek.invalid', sehir: null, firmaAktif: true, firmaSurum: null,
  durum: 'aktif', kaliteDurumu: null, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z',
} as unknown as AcilisCevabi['tedarikciler'][number];
const karar = (decision?: 'approved' | 'rejected') => ({ mode: 'single', quoteId: 'q1', approvals: decision ? [{ decision, by: '', at: 0 }] : [] }) as unknown as PurchaseRequest['award'];

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; });

describe('talebin yedi adımı (kart #939, 3467 Teklif al)', () => {
  it('şimdiki adım durumdan ve onaydan çıkar; reddedilen karar karar adımına döner, iptal -1', () => {
    expect(adimSirasi(talep({ status: 'draft', items: [] }))).toBe(0);
    expect(adimSirasi(talep({ status: 'draft' }))).toBe(1);
    expect(adimSirasi(talep({ status: 'rfq' }))).toBe(2);
    expect(adimSirasi(talep({ status: 'eval' }))).toBe(3);
    expect(adimSirasi(talep({ status: 'eval', award: karar('rejected') }))).toBe(3);
    expect(adimSirasi(talep({ status: 'approval', award: karar() }))).toBe(4);
    expect(adimSirasi(talep({ status: 'approval', award: karar('approved') }))).toBe(5);
    expect(adimSirasi(talep({ status: 'ordered', award: karar('approved') }))).toBe(6);
    expect(adimSirasi(talep({ status: 'received', award: karar('approved') }))).toBe(7);
    expect(adimSirasi(talep({ status: 'cancelled' }))).toBe(-1);
  });

  it('listedeki noktalar biteni, şimdikini ve kalanı ayırır', () => {
    const el = document.createElement('div');
    el.innerHTML = ilerlemeNoktalari(talep({ status: 'approval', award: karar() }));
    expect(el.querySelector('.sa-noktalar')?.getAttribute('aria-label')).toBe('Adım 5/7: Onay');
    expect([...el.querySelectorAll('i')].map((i) => i.className)).toEqual(['done', 'done', 'done', 'done', 'cur', '', '']);
    el.innerHTML = ilerlemeNoktalari(talep({ status: 'received', award: karar('approved') }));
    expect(el.querySelector('.sa-noktalar')?.getAttribute('aria-label')).toBe('Bütün adımlar tamam');
  });

  it('4467 D4b: talep sayfası sade (kalemler, geçmiş; adım bölümü yok); ana düğme teklif toplamada Tedarikçi ekle penceresini açar; kayıt ve e-posta taslağı (4442)', async () => {
    const t: Talep = {
      id: '00000000-0000-4000-8000-000000000101', no: 'ST-2026-001', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
      oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
      kalemler: [{ id: '00000000-0000-4000-8000-0000000000c1', katalogId: null, ad: 'Deneme kalem', ozellik: '', miktar: '2', birim: 'adet', kategori: '' }],
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
    };
    const acilis: AcilisCevabi = {
      kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler: [t], tedarikciler: [TED], firmaKartlari: [], katalog: [],
      ayarlar: {
        sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 3, fiyatUyariYuzdesi: '10', kurTarihi: null,
        kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
      },
    };
    const yazilan: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (ayar?.method === 'POST') {
        const govde: unknown = JSON.parse(String(ayar.body));
        yazilan.push({ adres, govde });
        return new Response(JSON.stringify({ ...t, ...(govde as object), surum: 2 }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify(acilis), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    testOturumuYaz(YAZAN_OTURUM);
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(talepYuklendi(t.id)).toBe(true));
    talebiAc(t.id);
    // 4467 D4b: satın almacının talep sayfası sadedir: başlık (ana düğme ve işlemler menüsü), kalemler ve geçmiş; adım bölümleri yok.
    await vi.waitFor(() => expect(kok.querySelector('#main .sa-sade-talep')).not.toBeNull());
    expect(kok.querySelector('ol[aria-label="Talebin adımları"], .sa-ekran-simdi, [data-tek-bolum]')).toBeNull();
    expect(kok.querySelector('#main .sa-sade-talep')?.getAttribute('data-sec')).toBe('items');
    // Sıradaki işin ana düğmesi (Tedarikçi ekle) teklif toplama sayfasını ve Tedarikçi ekle penceresini açar.
    const ana = kok.querySelector<HTMLButtonElement>('.tc-sbaslik .tc-dugme-birincil');
    expect(ana?.textContent).toContain('Tedarikçi ekle');
    bas(ana!);
    await vi.waitFor(() => expect(kok.querySelector('.sa-teklif-toplama')).not.toBeNull());
    // 4442: Teklif adımı tek teklif tablosudur; Teklif al ve Teklifler alt sekmeleri yok.
    expect(kok.querySelectorAll('[role="tablist"][aria-label="Teklif bölümleri"]')).toHaveLength(0);
    // 3467 (4442 ile): tedarikçi seçimi ve kayıt Tedarikçi ekle penceresinde; e-posta taslağı firmanın E-posta düğmesinde.
    const pencere = () => document.querySelector<HTMLElement>('[role="dialog"]');
    // 4508 D3: tedarikçi aranarak eklenir ve bütün kalemleri işaretli gelir.
    await vi.waitFor(() => expect(dugmesi(pencere() ?? document.createElement('div'), 'Tedarikçi ara')).not.toBeNull());
    tedarikciSec(pencere()!, TED.ad);
    const kutular = [...pencere()!.querySelectorAll('label')].filter((l) => l.textContent?.startsWith(`${TED.ad}: `)).map((l) => l.querySelector('input')?.checked);
    expect(kutular.length > 0 && kutular.every(Boolean)).toBe(true);
    bas(dugmesi(pencere()!, 'Tedarikçileri ekle')!);
    await vi.waitFor(() => expect(yazilan.length).toBeGreaterThan(0));
    expect(JSON.stringify(yazilan.map((y) => y.govde))).toContain('"firmaId":41');
    // 3589: firmanın taslağı kendiliğinden o firmanındır: alıcı, konu ve gövde (konu satırı gövdede yok), e-posta programı bağlantısı.
    const eposta = () => dugmesi(kok, `${TED.ad} teklif isteme e-postası`);
    await vi.waitFor(() => expect(eposta()).not.toBeNull());
    bas(eposta()!);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Alıcı: orn@ornek.invalid'));
    expect(pencere()!.textContent).toContain('Konu: Fiyat teklifi talebi, ST-2026-001 Deneme talep');
    expect(pencere()!.querySelector('pre')?.textContent).toContain('Sayın ORN- Yetkili,');
    expect(pencere()!.querySelector('pre')?.textContent).not.toContain('Konu:');
    expect(pencere()!.querySelector('a[href^="mailto:"]')?.getAttribute('href')).toMatch(/^mailto:orn%40ornek\.invalid\?subject=Fiyat%20teklifi%20talebi/);
    bas(dugmesi(pencere()!, 'Kapat') ?? pencere()!.querySelector<HTMLButtonElement>('button')!);
    // Eklenmiş tedarikçi yeniden seçilemez (Arayüz 3467-1): eklemede listede yok.
    await vi.waitFor(() => expect(pencere()).toBeNull());
    bas(dugmesi(kok, 'Tedarikçi ekle')!);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Listedeki bütün tedarikçiler eklendi;'));
    expect(tedarikciSecenekleri(pencere()!)).toEqual([]);

    kapat();
  });
});
