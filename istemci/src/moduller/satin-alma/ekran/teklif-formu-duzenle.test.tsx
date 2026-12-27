import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { backend, S } from '../merkez/store.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { bosBantAyarlari } from '../merkez/belge-pdf.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';

// 4551 a (kart 08:05Z): Teklif Talep Formu kâğıdın yanında düzenleme paneliyle açılır. Tek Kaydet panelin bütün değişikliğini (kalemler
// dahil) talep için saklar; yazılan kısa beklemeyle kâğıda yansır; kilitli talepte panel salt okunur; "Ayardaki metne dön" ayarı getirir.
const TALEP = 'ORN-talep-441';
const talep = (status: PurchaseRequest['status']) => ({
  id: TALEP, no: 'ST-ORN-1', rfqNo: 'RFQ-ORN-1', title: 'ORN mil', status, needDate: '2026-12-30',
  rfqs: [{ supplierId: '7', sentAt: '2026-12-10', dueDate: '2026-12-19' }],
  items: [
    { id: 'k1', name: 'ORN-MIL-40', spec: '', qty: 12, unit: 'adet', formTeslim: '2026-12-20', formAciklama: 'ORN pahlı' },
    { id: 'k2', name: 'ORN-PUL-8', spec: '', qty: 4, unit: 'adet' },
  ],
}) as unknown as PurchaseRequest;
const BELGE = { html: '<div class="doc doc-istek doc-ekf"><b>ORN kâğıt</b></div>', pdf: null, formTalepId: TALEP };
const AYAR = { giris: 'ORN ayar girişi', kapanis: 'ORN ayar kapanışı', alt: 'ORN alt', genelSartlar: ['ORN şart 1', 'ORN şart 2'] };
const KAGIT = {
  kagit: { belgeAdi: 'TEKLİF TALEP FORMU', baslik: 'ORN', bant: { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '' }, kunye: [], giris: [],
    sutunlar: [], satirlar: [], toplamEtiketSutunu: 0, toplamlar: [], alt: [], devamAlt: '' },
  logo: null,
};
interface Istek { adres: string; yontem: string; govde: unknown }
// Sunucu: kâğıt her istekte kayıtlı metni (ya da taslağı) döner; kayıt ucu sürümü artırır ya da verilen durumla reddeder.
function sunucu(ilk: { giris?: string; formSurum?: number | null } = {}, kayitDurumu = 200) {
  const istekler: Istek[] = [];
  let kayitli = { ...AYAR, sonTarih: '2026-12-19', giris: ilk.giris ?? AYAR.giris };
  let surum = ilk.formSurum ?? null;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    const yontem = init?.method ?? 'GET';
    const govde = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null;
    istekler.push({ adres, yontem, govde });
    if (adres.includes('/teklif-formu')) {
      if (kayitDurumu !== 200) return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'ORN form başkası tarafından değişti.' }), { status: kayitDurumu });
      const g = govde as { giris: string };
      kayitli = { ...kayitli, giris: g.giris };
      surum = (surum ?? 0) + 1;
      return new Response(JSON.stringify({ formSurum: surum }), { status: 200 });
    }
    if (adres.includes('/kagit')) {
      const taslak = new URL(adres, 'http://orn').searchParams.get('taslak');
      const metinler = { ...kayitli, ...(taslak ? JSON.parse(taslak) as object : {}) };
      return new Response(JSON.stringify({ ...KAGIT, metinler, ayarMetinleri: AYAR, formSurum: surum }), { status: 200 });
    }
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'ORN' }), { status: 404 });
  }));
  return istekler;
}
const kagitlar = (l: Istek[]) => l.filter((x) => x.adres.includes('/kagit'));
const ac = (firmaId: number | null = 7) => render(<MemoryRouter><BildirimSaglayici><BelgePenceresi baslik="Teklif Talep Formu" kapat={() => undefined}
  html={{ ...BELGE, pdf: { tur: 'teklif-talebi', talepId: TALEP, firmaId, no: 'RFQ-ORN-1' } } as unknown as typeof BELGE} /></BildirimSaglayici></MemoryRouter>);
const panel = () => screen.getByRole('region', { name: 'Formu düzenle' });
const durum = () => within(panel()).getByRole('status');

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete S.requests[TALEP]; });

describe('Teklif Talep Formu: yan düzenleme paneli (4551 a)', () => {
  it('panel kâğıttaki metinlerle dolar; yazılan kâğıda taslakla yansır; tek Kaydet metni talebe yazar ve "Kaydedildi" der', async () => {
    S.requests[TALEP] = talep('rfq');
    const l = sunucu();
    ac();
    const giris = await within(await waitFor(panel)).findByLabelText('Giriş metni');
    await waitFor(() => { expect((giris as HTMLTextAreaElement).value).toBe(AYAR.giris); });
    expect((within(panel()).getByLabelText('Son teklif tarihi (bu tedarikçi)') as HTMLInputElement).value).toBe('2026-12-19');
    const kaydet = within(panel()).getByRole('button', { name: 'Kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    expect(durum().getAttribute('data-durum')).toBe('bos');
    // E-posta ve Yazdır panelle birlikte durur (eski "Formu göster" adımı yok).
    expect(screen.queryByRole('button', { name: 'Formu göster' })).toBeNull();
    fireEvent.change(giris, { target: { value: 'ORN yeni giriş' } });
    expect(durum().getAttribute('data-durum')).toBe('degisti');
    await waitFor(() => { expect(kagitlar(l).some((x) => x.adres.includes('taslak='))).toBe(true); }, { timeout: 2000 });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(durum().textContent).toBe('Kaydedildi.'); });
    const post = l.find((x) => x.adres.includes('/teklif-formu'))!;
    expect(post.yontem).toBe('POST');
    expect(post.adres).toContain(`/satin-alma-talepleri/${TALEP}/teklif-formu`);
    expect(post.govde).toMatchObject({ firmaId: 7, formSurum: null, giris: 'ORN yeni giriş', kapanis: AYAR.kapanis, alt: AYAR.alt, genelSartlar: AYAR.genelSartlar });
    expect(post.govde).not.toHaveProperty('sonTarih');
    // Kayıttan sonra kâğıt taslaksız yeniden istenir ve kaydı basar.
    await waitFor(() => { expect(kagitlar(l).at(-1)!.adres.includes('taslak=')).toBe(false); });
    expect((within(panel()).getByLabelText('Giriş metni') as HTMLTextAreaElement).value).toBe('ORN yeni giriş');
  });

  it('genel formda son tarih genel form tarihi olarak gider; ayardaki metne dön ayarı getirir', async () => {
    S.requests[TALEP] = talep('rfq');
    const l = sunucu({ giris: 'ORN kayıtlı giriş', formSurum: 3 });
    ac(null);
    const giris = await within(await waitFor(panel)).findByLabelText('Giriş metni');
    await waitFor(() => { expect((giris as HTMLTextAreaElement).value).toBe('ORN kayıtlı giriş'); });
    fireEvent.change(within(panel()).getByLabelText('Son teklif tarihi (genel form)'), { target: { value: '2026-12-28' } });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Ayardaki metne dön' }));
    expect((within(panel()).getByLabelText('Giriş metni') as HTMLTextAreaElement).value).toBe(AYAR.giris);
    expect((within(panel()).getByRole('button', { name: 'Ayardaki metne dön' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(panel()).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(l.some((x) => x.adres.includes('/teklif-formu'))).toBe(true); });
    expect(l.find((x) => x.adres.includes('/teklif-formu'))!.govde).toMatchObject({ firmaId: null, formSurum: 3, giris: AYAR.giris, sonTarih: '2026-12-28' });
  });

  it('kayıt reddedilirse panel sunucunun iletisini söyler, değişiklik kaybolmaz', async () => {
    S.requests[TALEP] = talep('rfq');
    sunucu({}, 409);
    ac();
    const giris = await within(await waitFor(panel)).findByLabelText('Giriş metni');
    await waitFor(() => { expect((giris as HTMLTextAreaElement).value).toBe(AYAR.giris); });
    fireEvent.change(giris, { target: { value: 'ORN kaybolmasın' } });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(durum().getAttribute('data-durum')).toBe('hata'); });
    expect(durum().textContent).toBe('Kaydedilemedi: ORN form başkası tarafından değişti.');
    expect((within(panel()).getByLabelText('Giriş metni') as HTMLTextAreaElement).value).toBe('ORN kaybolmasın');
  });

  it('kalemler panelin içinde: değişen kalem aynı Kaydet ile yazılır (boş tarih null, açıklama kırpılır); metin değişmediyse metin kaydı gitmez', async () => {
    S.requests[TALEP] = talep('eval');
    const l = sunucu();
    const yaz = vi.spyOn(backend, 'formKalemleriYaz').mockResolvedValue(true);
    ac();
    await within(await waitFor(panel)).findByLabelText('Giriş metni');
    const [t1, t2] = within(panel()).getAllByLabelText('İstenen teslim');
    const [a1, a2] = within(panel()).getAllByLabelText('Forma özel açıklama');
    expect((a1 as HTMLInputElement).maxLength).toBe(500);
    fireEvent.change(t1!, { target: { value: '' } });
    fireEvent.change(a2!, { target: { value: '  ORN 2RS  ' } });
    fireEvent.change(t2!, { target: { value: '2026-12-24' } });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yaz).toHaveBeenCalledOnce(); });
    expect(yaz).toHaveBeenCalledWith(TALEP, [
      { kalemId: 'k1', istenenTeslim: null, aciklama: 'ORN pahlı' },
      { kalemId: 'k2', istenenTeslim: '2026-12-24', aciklama: 'ORN 2RS' },
    ]);
    await waitFor(() => { expect(durum().textContent).toBe('Kaydedildi.'); });
    expect(l.some((x) => x.adres.includes('/teklif-formu'))).toBe(false);
  });

  it('kilitli talepte (onayda) panel salt okunur: alanlar kapalı, Kaydet yok, durum satırı nedenini söyler', async () => {
    S.requests[TALEP] = talep('approval');
    sunucu();
    ac();
    const giris = await within(await waitFor(panel)).findByLabelText('Giriş metni');
    expect((giris.closest('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
    expect(within(panel()).queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(durum().getAttribute('data-durum')).toBe('kilitli');
  });

  it('kâğıdı okuma yetkisi yoksa (403, yalnız onaylayan) panel gösterilmez, kâğıt yedekle açılır', async () => {
    S.requests[TALEP] = talep('rfq');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kod: 'YETKISIZ', mesaj: 'ORN' }), { status: 403 })));
    ac();
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Formu düzenle' })).toBeNull(); });
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
  });

  it('kâğıt alınamazsa (sunucu hatası) panel "okunuyor"da kalmaz, gösterilmez; kâğıt yedekle açılır', async () => {
    S.requests[TALEP] = talep('rfq');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kod: 'SUNUCU', mesaj: 'ORN' }), { status: 500 })));
    ac();
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Formu düzenle' })).toBeNull(); });
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
  });

  it('formTalepId yoksa (talepsiz belge) panel yok, yalnız kâğıt', () => {
    render(<MemoryRouter><BildirimSaglayici><BelgePenceresi baslik="Teklif Talep Formu" kapat={() => undefined}
      html={{ ...BELGE, formTalepId: undefined } as unknown as typeof BELGE} /></BildirimSaglayici></MemoryRouter>);
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Formu düzenle' })).toBeNull();
  });

  it('Test 19: boş bant ayarı ve logo basılmayan notla ve ayar bağlantısıyla söylenir; kâğıda girmez; dolu ayarda not yok', () => {
    expect(bosBantAyarlari({ dokNo: 'ORN-F-01', revTarihi: ' ', revNo: '', gizlilik: 'TASNİF DIŞI' }, null)).toEqual(['Revizyon Tarihi', 'Revizyon No', 'Logo']);
    expect(bosBantAyarlari({ dokNo: 'a', revTarihi: 'b', revNo: 'c', gizlilik: 'd' }, 'data:image/png;base64,AA==')).toEqual([]);
    const { unmount } = render(<MemoryRouter><BelgePenceresi baslik="Teklif Talep Formu" html={{ ...BELGE, bosAyarlar: ['Revizyon No', 'Logo'] }} kapat={() => undefined} /></MemoryRouter>);
    const not = screen.getByRole('note');
    expect(not.textContent).toContain('Formun ayarında boş: Revizyon No, Logo.');
    expect(within(not).getByRole('link', { name: 'Sistem Ayarları > Belge ve numaralar' }).getAttribute('href')).toBe('/ayarlar?bolum=belge&konu=siparis-emri-formu');
    expect(within(not).getByRole('link', { name: 'Sistem Ayarları > Firma bilgileri (logo)' }).getAttribute('href')).toBe('/ayarlar?bolum=firma&konu=firma-bilgileri');
    expect(screen.getByLabelText('Teklif Talep Formu ön izlemesi').textContent).not.toContain('Formun ayarında');
    unmount();
    render(<MemoryRouter><BelgePenceresi baslik="Teklif Talep Formu" html={{ ...BELGE, bosAyarlar: [] }} kapat={() => undefined} /></MemoryRouter>);
    expect(screen.queryByRole('note')).toBeNull();
  });
});
