import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Islem } from '#paylasilan/islemler.ts';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MALIYETSIZ, YONETICI, ac, sunucuKur } from '../test-ortak.tsx';
import { PLANLAMA_ANAHTARI } from '../veri.ts';
import { ornekDeger } from './test-verisi.ts';

import { saatiSabitle } from '../test-saati.ts';
import { ornekCalisma as saatCalismasi } from './test-verisi.ts';

saatiSabitle(() => saatCalismasi());

// P3 görünümleri iskeletin içinde açılır: izinli ve reddedilen yollar, para gizleme, salt okuma ve komutla yazma. Veri uydurmadır.
const kayit = (ek: Parameters<typeof ornekDeger>[0] = {}) => [{ anahtar: PLANLAMA_ANAHTARI, bicim: 'json' as const, deger: ornekDeger(ek), surum: 4 }];
const PLANLAMACI = { ...MALIYETSIZ, islemler: [...MALIYETSIZ.islemler, 'plan.yaz' as Islem] };
const BEKLE = { timeout: 10000 };
type Govde = { anahtar: string; beklenenSurum: number; deger: Record<string, unknown> & { D: Record<string, unknown> } };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const tikla = (ad: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };

describe('Birim maliyetler ve planın maliyeti (5121)', () => {
  it('B-2483-35: yazılmamış değişiklik varken sekme kapanışı sorulur ve yazma hemen başlar; yazıldıktan sonra sorulmaz', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, kayit(), { govdeler });
    ac('/plan/ayarlar?yer=maliyet');
    const u = await screen.findByLabelText('T1 saat maliyeti', {}, BEKLE);
    fireEvent.change(u, { target: { value: '130' } });
    fireEvent.keyDown(u, { key: 'Enter' });
    expect(await screen.findByText(/Tezgâh saat maliyeti değişti/)).toBeTruthy();
    const kapat = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(govdeler).toHaveLength(0);
    expect(kapat()).toBe(true);
    // Bekleme süresini (2 sn) beklemeden gider.
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 1000 });
    await waitFor(() => { expect(kapat()).toBe(false); });
  }, 30000);

  it('erken sevk kartı siparişin bayrağını yazar', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, kayit(), { govdeler });
    ac('/plan/ayarlar?yer=plan-maliyeti');
    const k = await screen.findByRole('region', { name: 'Erken sevk kabul eden siparişler' }, BEKLE);
    fireEvent.click(within(k).getByRole('checkbox', { name: 'S1' }));
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    expect((govdeler[0] as Govde).deger.D.siparisler).toEqual([expect.objectContaining({ id: 'S1', erkenSevk: true })]);
  }, 30000);

  it('satır içi girdi alandan çıkınca tek alanı yazar; geçersiz sayı yazılmaz (izinli)', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, kayit(), { govdeler });
    ac('/plan/ayarlar?yer=maliyet');
    const u = await screen.findByLabelText('T1 saat maliyeti', {}, BEKLE);
    fireEvent.change(u, { target: { value: 'abc' } });
    fireEvent.blur(u);
    expect(await screen.findByText('Geçerli bir sayı girin.')).toBeTruthy();
    expect(govdeler).toEqual([]);
    fireEvent.change(u, { target: { value: '150' } });
    fireEvent.keyDown(u, { key: 'Enter' });
    expect(await screen.findByText(/Tezgâh saat maliyeti değişti/)).toBeTruthy();
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    const g = govdeler[0] as Govde;
    expect(g).toMatchObject({ anahtar: PLANLAMA_ANAHTARI, beklenenSurum: 4 });
    expect(g.deger.D.tezgahlar).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'T1', ucret: 150 })]));
  }, 30000);

  it('plan.yaz yoksa değerler görünür, girdi kapalıdır, yazma gitmez (reddedilen; 925 a)', async () => {
    const istekler = sunucuKur({ ...YONETICI, islemler: YONETICI.islemler.filter((i) => i !== 'plan.yaz') }, kayit());
    ac('/plan/ayarlar?yer=maliyet');
    expect((await screen.findByLabelText('T1 saat maliyeti', {}, BEKLE) as HTMLInputElement).disabled).toBe(true);
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 30000);

  it('maliyet okuma yetkisi olmayan para yerlerini açamaz, girdi gelmez (reddedilen)', async () => {
    for (const a of ['/plan/ayarlar?yer=maliyet', '/plan/ayarlar?yer=plan-maliyeti', '/plan/ayarlar?yer=gider', '/plan/maliyet', '/plan/giderler']) {
      const istekler = sunucuKur(PLANLAMACI, kayit());
      ac(a);
      expect(await screen.findByText('Bu sayfayı görme yetkiniz yok.', {}, BEKLE), a).toBeTruthy();
      expect(screen.queryByLabelText('T1 saat maliyeti')).toBeNull();
      expect(document.querySelector('main .tc-pyk, .tc-ypa-ic .tc-pyk')).toBeNull();
      expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
      cleanup(); vi.unstubAllGlobals();
    }
  }, 30000);

  it('plan yoksa toplam yerine ne olacağı yazar, sıfır uydurulmaz', async () => {
    sunucuKur(YONETICI, kayit({ plan: null }));
    ac('/plan/ayarlar?yer=plan-maliyeti');
    await screen.findByRole('region', { name: 'Erken sevk kabul eden siparişler' }, BEKLE);
    const ic = document.querySelector('[data-yer="plan-maliyeti"]')?.textContent ?? '';
    expect(ic).toContain('Plan kurulunca toplam maliyeti burada görünür.'); expect(ic).not.toMatch(/\b0 TL/);
  }, 30000);
});

describe('Genel gider', () => {
  const kirali = () => kayit({ D: { maliyetSis: { kalemler: [{ id: 'K1', ad: 'Kira', tur: 'kira', aylik: 3000, anahtar: 'esit', kapsam: '' }] } } });

  it('açık gelen satırlarda gider kalemi eklenir; kalem satırı haritaya girer; yazma planı korur', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, kayit(), { govdeler });
    ac('/plan/giderler');
    expect(await screen.findByRole('group', { name: 'Gider kalemi × tezgâh grubu, aylık pay' }, BEKLE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Genel gider: diğer işlemler' })).toBeNull();
    const f = await screen.findByRole('form', { name: 'Gider kalemi ekle' });
    fireEvent.change(within(f).getByLabelText(/^Kalem adı/), { target: { value: 'Kira' } });
    fireEvent.change(within(f).getByLabelText(/^Aylık TL/), { target: { value: '3000' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Ekle' }));
    expect(await screen.findByText('Gider kalemi eklendi.', {}, BEKLE)).toBeTruthy();
    expect(screen.getByText('Kira', { selector: '.tc-pyk-ad b' })).toBeTruthy();
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    expect((govdeler[0] as Govde).deger.D.maliyetSis).toMatchObject({ kalemler: [{ id: 'K1', ad: 'Kira', aylik: 3000 }] });
  }, 30000);

  it(`hücre seçilince odak formun ilk alanına gider; kayıttan sonra "Yeniden düzenle"; Esc açılımı kapatır, odak hücreye döner`, async () => {
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, kirali(), { govdeler });
    ac('/plan/ayarlar?yer=gider');
    fireEvent.click(await screen.findByRole('button', { name: /^Kira, TORNA 1 tezgâh: / }, BEKLE));
    const acilim = () => screen.getByRole('region', { name: 'Kira · TORNA' });
    const aylik = () => within(acilim()).getByLabelText(/Aylık/) as HTMLInputElement;
    await waitFor(() => { expect(acilim().contains(document.activeElement)).toBe(true); expect(document.activeElement?.matches('input, select')).toBe(true); });
    fireEvent.change(aylik(), { target: { value: '4500' } });
    fireEvent.click(within(acilim()).getByRole('button', { name: 'İleri' }));
    fireEvent.click(within(acilim()).getByRole('button', { name: 'İleri' }));
    fireEvent.click(within(acilim()).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Kaydedildi.', {}, BEKLE)).toBeTruthy();
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    expect((govdeler[0] as Govde).deger.D.maliyetSis).toMatchObject({ kalemler: [{ id: 'K1', aylik: 4500 }] });
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden düzenle' }));
    expect(aylik().value).toBe('4500');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Kira · TORNA' })).toBeNull();
    expect((document.activeElement as HTMLElement | null)?.getAttribute('aria-label')).toMatch(/^Kira, TORNA 1 tezgâh: /);
  }, 30000);

  it('değer değişmeden kaydedilmez: "Hiçbir şey değişmedi."', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, kirali(), { govdeler });
    ac('/plan/ayarlar?yer=gider');
    fireEvent.click(await screen.findByRole('button', { name: /^Kira, TORNA 1 tezgâh: / }, BEKLE));
    fireEvent.click(screen.getByRole('button', { name: 'İleri' }));
    fireEvent.click(screen.getByRole('button', { name: 'İleri' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(screen.getByRole('alert').textContent).toContain('Hiçbir şey değişmedi.');
    expect(govdeler).toEqual([]);
  }, 30000);
});

describe('P3 Ek mesai planı', () => {
  it('planlamacı (maliyetsiz, plan.yaz) ek vardiya açar; para sütunu gizlidir', async () => {
    const govdeler: unknown[] = [];
    // 3920: pazartesi V1 tezgâhın normal vardiyasıdır; ek vardiya kapalı V2'ye açılır.
    const V = [{ id: 'V1', bas: '08:00', bit: '16:00', molalar: [] }, { id: 'V2', bas: '16:00', bit: '00:00', molalar: [] }];
    sunucuKur(PLANLAMACI, kayit({ D: { vardiyalar: V } }), { govdeler });
    ac('/plan/kapasite?eski=mesaiplan');
    expect(await screen.findByRole('group', { name: 'Tezgâh × gün, doluluk ve ek mesai' }, BEKLE)).toBeTruthy();
    tikla(/2 satır daha göster/);
    fireEvent.click(screen.getByRole('button', { name: /^T1, 05\.01 Pzt: %25 dolu/ }));
    const ac_ = screen.getByRole('region', { name: 'T1 · 05.01 Pzt' });
    expect(screen.queryByRole('button', { name: /Önerileri hesapla/ })).toBeNull();
    fireEvent.click(within(ac_).getByRole('button', { name: 'İleri' }));
    fireEvent.click(within(ac_).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('T1 için 2026-01-05 V2 ek vardiyası eklendi')).toBeTruthy();
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    expect((govdeler[0] as Govde).deger.ekMesai).toEqual([{ m: 'T1', gun: 0, vardiya: 'V2' }]);
    fireEvent.click(screen.getByText('Tüm satırlar'));
    expect(await screen.findByRole('button', { name: /^T1 .* V2 ek mesaisini kaldır$/ })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Maliyet' })).toBeNull();
  }, 30000);

  it('plan.yaz işlemi olmayan kişide yazma yoktur (reddedilen)', async () => {
    const istekler = sunucuKur(MALIYETSIZ, kayit({ ekMesai: [{ m: 'T1', gun: 0, vardiya: 'V1' }] }));
    ac('/plan/kapasite?eski=mesaiplan');
    fireEvent.click(await screen.findByRole('button', { name: /^T1, 05\.01 Pzt: / }, BEKLE));
    expect(screen.queryByRole('button', { name: /ek vardiyasını kaldır/ })).toBeNull();
    expect(document.querySelector('.tc-pyk-durum button')).toBeNull();
    fireEvent.click(screen.getByText('Tüm satırlar'));
    expect(await screen.findByText('Elle girildi')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /ek mesaisini kaldır/ })).toBeNull();
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 30000);
});

describe('P3 Fason planı', () => {
  it('fasoncu × gün çizilir; hücreden dönüş termini girilir', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(PLANLAMACI, kayit(), { govdeler });
    ac('/plan/malzeme?eski=fasonplan');
    expect(await screen.findByRole('group', { name: 'Fasoncu × gün, kapasite ve gecikme' }, BEKLE)).toBeTruthy();
    expect(document.querySelector('.tc-pyk-durum')?.textContent).toContain('1 fason işinden 0 tanesi siparişi geciktiriyor, 1 tanesinin dönüş tarihi girilmedi');
    // Bir hafta içinde çıkan, tarihi girilmemiş iş geciken sayılmaz ama başlık kırmızı kalır.
    expect(document.querySelector('.tc-pyk-durum')?.getAttribute('data-ton')).toBe('hata');
    fireEvent.click(screen.getByRole('button', { name: /^Deneme kaplama, 05\.01 Pzt: 1 iş fasoncuda/ }));
    const ac_ = screen.getByRole('region', { name: 'Deneme kaplama · 05.01 Pzt' });
    fireEvent.change(within(ac_).getByLabelText(/Dönüş günü/), { target: { value: '2026-01-07' } });
    fireEvent.click(within(ac_).getByRole('button', { name: 'İleri' }));
    fireEvent.click(within(ac_).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('S1.20 dönüş termini 2026-01-07 oldu')).toBeTruthy();
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    expect((govdeler[0] as Govde).deger.D).toMatchObject({ fasonTermin: { 'S1.20': '2026-01-07 16:00' }, fasonRef: { 'S1.20': '2026-01-07 10:00' } });
  }, 30000);

  it('Tüm satırlarda çalışmayan öneri düğmesi yoktur; dönüş termini satırdan yazılır', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(PLANLAMACI, kayit(), { govdeler });
    ac('/plan/malzeme?eski=fasonplan');
    fireEvent.click(await screen.findByText('Tüm satırlar', {}, BEKLE));
    const donus = await screen.findByLabelText('S1.20 fason dönüş termini');
    expect(screen.queryByRole('button', { name: 'Önerileri hesapla' })).toBeNull();
    fireEvent.change(donus, { target: { value: '2026-01-08' } });
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    expect((govdeler[0] as Govde).deger.D).toMatchObject({ fasonTermin: { 'S1.20': '2026-01-08 16:00' } });
  }, 30000);
});
