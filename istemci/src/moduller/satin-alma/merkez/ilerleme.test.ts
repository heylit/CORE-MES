import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, bas, dugmesi, ekranliBagla, talebiAc, talepYuklendi, testOturumuYaz } from './test-ekrani.ts';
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

  it('talep ekranında altı adımlı şerit (4317 D4), açılan adımın bölümü açık, "Şimdi yapılacak" kutusu tek birincil düğmeyle; Teklif adımında tedarikçi ekleme, kayıt ve e-posta taslağı (4442)', async () => {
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
    const serit = () => kok.querySelector('ol[aria-label="Talebin adımları"]');
    await vi.waitFor(() => expect(serit()).not.toBeNull());

    // 4317 D4: altı adım tek şeritte (Teklif al ve Teklifler tek Teklif adımı, Geçmiş Diğer menüsünde); listeden açılan talepte
    // Kalemler seçili, şimdiki adım (Teklif) işaretli, gelinmemiş adımlar basılmaz.
    const sekmeler = [...serit()!.querySelectorAll<HTMLButtonElement>('button')];
    expect(sekmeler.map((s) => s.textContent)).toEqual(['Kalemler', 'Teklif', 'Karar', 'Onay', 'Sipariş', 'Teslim']);
    expect(serit()!.querySelector('[aria-pressed="true"]')?.textContent).toBe('Kalemler');
    expect(serit()!.querySelector('[aria-current="step"]')?.textContent).toBe('Teklif');
    expect(sekmeler.map((s) => s.disabled)).toEqual([false, false, true, true, true, true]);
    expect(kok.querySelector('#main .sa-adim-govde')?.getAttribute('data-sec')).toBe('items');
    const kutu = kok.querySelector('.sa-ekran-simdi')!;
    expect(kutu.textContent).toContain('Şimdi yapılacak');
    expect(kutu.textContent).toContain('Bekleyen: Satın alma.');
    expect(kok.querySelectorAll('#sa-ekran .tc-dugme-birincil')).toHaveLength(1);
    // 3466-b b: ana düğme ve diğer işlemler bantta, başlıkta değil.
    expect(kutu.querySelector('.tc-dugme-birincil')).not.toBeNull();
    expect(kutu.querySelector('[aria-label$="diğer işlemler"]')).not.toBeNull();
    expect(kok.querySelector('.tc-sbaslik-eylem')).toBeNull();

    sekmeler[1]!.click();
    await vi.waitFor(() => expect(kok.querySelector('#main .sa-adim-govde')?.getAttribute('data-sec')).toBe('rfq'));
    // 4442: Teklif adımı tek teklif tablosudur; Teklif al ve Teklifler alt sekmeleri yok.
    expect(kok.querySelectorAll('[role="tablist"][aria-label="Teklif bölümleri"]')).toHaveLength(0);
    // 3467 (4442 ile): tedarikçi seçimi ve kayıt Tedarikçi ekle penceresinde; e-posta taslağı firmanın E-posta düğmesinde.
    await vi.waitFor(() => expect(dugmesi(kok, 'Tedarikçi ekle')).not.toBeNull());
    bas(dugmesi(kok, 'Tedarikçi ekle')!);
    const pencere = () => document.querySelector<HTMLElement>('[role="dialog"]');
    const kutucuk = () => [...(pencere()?.querySelectorAll<HTMLLabelElement>('label') ?? [])].find((l) => l.textContent === TED.ad)?.querySelector('input') ?? null;
    await vi.waitFor(() => expect(kutucuk()).not.toBeNull());
    expect(kutucuk()!.checked).toBe(false);
    bas(kutucuk()!);
    expect(kutucuk()!.checked).toBe(true);
    bas(dugmesi(pencere()!, 'Teklif istendi olarak kaydet')!);
    await vi.waitFor(() => expect(yazilan.length).toBeGreaterThan(0));
    expect(JSON.stringify(yazilan.map((y) => y.govde))).toContain('"firmaId":41');
    await vi.waitFor(() => expect(kok.querySelector('#main .sa-adim-govde')?.getAttribute('data-sec')).toBe('rfq'));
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
    // Cevabı beklenen tedarikçi yeniden seçilemez (Arayüz 3467-1): eklemede listede yok.
    await vi.waitFor(() => expect(pencere()).toBeNull());
    bas(dugmesi(kok, 'Tedarikçi ekle')!);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Listedeki bütün tedarikçilerden teklif istendi.'));
    expect(kutucuk()).toBeNull();

    // Gelinmemiş Onay adımına basmak bölüm değiştirmez; Geçmiş Diğer menüsünden açılır.
    expect(sekmeler[3]!.disabled).toBe(true);
    sekmeler[3]!.click();
    expect(kok.querySelector('#main .sa-adim-govde')?.getAttribute('data-sec')).toBe('rfq');
    expect(kok.querySelector('[role="tablist"][aria-label="Talebin adımları"]')).toBeNull();
    kapat();
  });
});
