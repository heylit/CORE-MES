import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CALISMA_KAYDI, MALIYETSIZ, YONETICI, ac, sunucuKur } from '../test-ortak.tsx';
import type { AyarYeri } from '../gorunumler.ts';
import { YER_GRUPLARI } from './yerler.ts';

// Ayarlar ve raporlar (5121): tek sayfa, solda aranabilir liste, sağda açık yer. Yerlerin kendi davranışı kendi testlerindedir.
const BEKLE = { timeout: 10000 };
beforeAll(async () => { await Promise.all([import('./index.tsx'), import('./Sayfa.tsx'), import('../ic/veri/index.tsx'), import('../maliyet/index.tsx'), import('../siparis/FasonSuresi.tsx')]); }, 30000);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const genisYap = (genis: boolean): void => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: genis && q.includes('min-width: 900px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })); };
const liste = () => screen.findByRole('navigation', { name: 'Ayarlar ve raporlar' }, BEKLE);
const adlar = (n: HTMLElement) => within(n).getAllByRole('link').map((a) => a.querySelector('b')?.textContent);
const acikYer = () => document.querySelector('[data-yer]')?.getAttribute('data-yer') ?? null;
const para = ['Birim maliyetler', 'Planın maliyeti', 'Genel gider'];

// Her yerin yalnız kendi ekranında geçen sözü; ekranlardan elle yazılmıştır, kaynaktan okunmaz: yer yanlış ekrana bağlanırsa burada görülür.
// Sahte sunucu sistem ayarlarını vermez; o yer yükleme hatasını kendi başlığının hemen altında yazar.
const ICERIK: Readonly<Record<AyarYeri, string>> = {
  eksik: 'Planın kaynakta bulamadığı veriler', denetim: 'Denetim çözücüden önce kısıtları birlikte sınar', saglik: 'ne kadar tuttu, ne kadar oynadı, son 8 hafta',
  analiz: 'tezgâh doluluğu 8 hafta gerçek, 8 hafta plan', zaman: 'Geri planlama tamponu (gün)', tampon: 'Büyüdükçe tampon uzar',
  kisit: 'ayar süresi bu oranla kısalır', oncelik: 'Öncelik ayarları bütün siparişlerin sırasını değiştirir', fason: 'Fason ek gün / 100 adet',
  motor: 'Bu bölümü planlamacı, müdür ve üstü değiştirir', sistem: 'SistemAdres bulunamadı.Yeniden dene', kontrol: 'Sayılar kayıtlı değerdir; taslak ayrı yazılır',
  tezgahlar: 'Tezgâh kodu rotada kullanılır', rotalar: 'Ürün yok.', takvim: 'Çalışma günleriVardiya',
  personel: 'Vardiya ve yetkinlik kapasitesi', malzeme: 'Siparişlere karşılama', aparat: 'Aparatlar',
  matris: 'Aileler arası ayar süresi (dakika)', katalog: 'Kapalı kısıt:', maliyet: 'Malzeme kg fiyatları',
  'plan-maliyeti': 'Plan neyi en aza indirir', gider: 'dağılım çizilemiyor', defter: 'Değişiklik defteri',
  iz: 'Değişiklik izi',
};

describe('Ayarlar ve raporlar', () => {
  it('geniş ekranda liste ve ilk yer yan yanadır; maddeye basınca yer değişir, işaretlenir ve odak başlığına gider', async () => {
    genisYap(true); sunucuKur(YONETICI, [CALISMA_KAYDI]); ac('/plan/ayarlar');
    const n = await liste();
    expect(within(n).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Kontrol', 'Plan nasıl kurulsun', 'Plan verisi', 'Para', 'Geçmiş']);
    expect(adlar(n)).toEqual(YER_GRUPLARI.flatMap((g) => g.yerler.map((y) => y.ad)));
    expect(acikYer()).toBe('eksik');
    fireEvent.click(within(n).getByRole('link', { name: /^Tampon/ }));
    await waitFor(() => { expect(acikYer()).toBe('tampon'); });
    expect(within(n).getByRole('link', { name: /^Tampon/ }).getAttribute('aria-current')).toBe('page');
    expect(within(n).getAllByRole('link').filter((a) => a.hasAttribute('aria-current'))).toHaveLength(1);
    await waitFor(() => { expect(document.activeElement?.textContent).toBe('Tampon'); expect(document.activeElement?.tagName).toBe('H2'); });
    expect(await screen.findByLabelText(/Arıza payı ve termin tamponu/, {}, BEKLE)).toBeTruthy();
  }, 30000);

  it('dar ekranda önce yalnız liste, seçince yalnız yer; "Bütün ayarlar" listeye döner ve odak son maddededir', async () => {
    genisYap(false); sunucuKur(YONETICI, [CALISMA_KAYDI]); ac('/plan/ayarlar');
    fireEvent.click(within(await liste()).getByRole('link', { name: /^Takvim ve duruşlar/ }));
    await waitFor(() => { expect(acikYer()).toBe('takvim'); });
    expect(screen.queryByRole('navigation', { name: 'Ayarlar ve raporlar' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Bütün ayarlar' }));
    const n = await liste(); expect(acikYer()).toBeNull();
    await waitFor(() => { expect(document.activeElement).toBe(within(n).getByRole('link', { name: /^Takvim ve duruşlar/ })); });
  }, 30000);

  it('arama ad, açıklama ve grupta arar; uyan yoksa söyler', async () => {
    genisYap(true); sunucuKur(YONETICI, [CALISMA_KAYDI]); ac('/plan/ayarlar'); const n = await liste();
    const yaz = (q: string) => { fireEvent.change(within(n).getByRole('searchbox', { name: 'Ayar ya da rapor ara' }), { target: { value: q } }); };
    yaz('KİRA'); expect(adlar(n)).toEqual(['Genel gider']);
    yaz('plan verisi vardiya'); expect(adlar(n)).toEqual(['Tezgâhlar', 'Personel']);
    yaz('yok böyle'); expect(within(n).getByRole('status').textContent).toBe('Aramaya uyan ayar yok.');
    yaz(''); expect(adlar(n)).toHaveLength(25);
  }, 30000);

  it('para yerleri maliyet okumayana listelenmez, adresle açılmaz (izinli ve reddedilen)', async () => {
    genisYap(true); sunucuKur(YONETICI, [CALISMA_KAYDI]); ac('/plan/ayarlar'); expect(adlar(await liste())).toEqual(expect.arrayContaining(para));
    cleanup(); vi.unstubAllGlobals();
    genisYap(true); sunucuKur(MALIYETSIZ, [CALISMA_KAYDI]); ac('/plan/ayarlar'); const n = await liste();
    expect(adlar(n)).toHaveLength(22); for (const p of para) expect(adlar(n)).not.toContain(p);
    for (const yer of ['maliyet', 'plan-maliyeti', 'gider']) {
      cleanup(); vi.unstubAllGlobals(); genisYap(true); sunucuKur(MALIYETSIZ, [CALISMA_KAYDI]); ac(`/plan/ayarlar?yer=${yer}`);
      expect(await screen.findByText('Bu sayfayı görme yetkiniz yok.', {}, BEKLE)).toBeTruthy();
    }
  }, 30000);

  it.each(YER_GRUPLARI.flatMap((g) => g.yerler.map((y) => [y.k, y.ad] as const)))('%s kendi ekranını açar: başlığı bir kez yazar, açılış yazmaz', async (k, ad) => {
    genisYap(true); const istekler = sunucuKur(YONETICI, [CALISMA_KAYDI]); ac(`/plan/ayarlar?yer=${k}`);
    await liste(); const ic = document.querySelector<HTMLElement>('.tc-ypa-ic')!;
    expect(acikYer()).toBe(k); expect(within(ic).getByRole('heading', { level: 2, name: ad })).toBeTruthy();
    await waitFor(() => { expect(ic.textContent).toContain(ICERIK[k]); }, BEKLE);
    expect(within(ic).getAllByRole('heading').filter((h) => h.textContent === ad)).toHaveLength(1); expect(within(ic).queryByRole('heading', { level: 1 })).toBeNull();
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 20000);

  it('bilinmeyen yer listeyi ve ilk yeri açar', async () => {
    genisYap(true); sunucuKur(YONETICI, [CALISMA_KAYDI]); ac('/plan/ayarlar?yer=yok'); await liste(); expect(acikYer()).toBe('eksik');
  }, 20000);
});
