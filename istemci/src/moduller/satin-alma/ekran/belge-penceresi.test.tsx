import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import * as aktarim from '../../../ortak/veri/dosya-aktarimi.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import * as docs from '../merkez/docs.ts';

// 4418 D5/D6 ortak belge penceresi: html yokken kapalı; Yazdır tarayıcının yazdırma yoluna belgenin kendisini verir.
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
// Sipariş Emri penceresi yüklü şartnameyi okur (4441 referans 2b): sorgu istemcisi ve sahte cevapla çizilir.
const sartnameli = (ui: ReactElement, dosya: unknown = null) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ dosya }), { status: 200, headers: { 'content-type': 'application/json' } })));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={q}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
};

describe('BelgePenceresi', () => {
  it('html null iken pencere açılmaz', () => {
    render(<BelgePenceresi baslik="ORN belge" html={null} kapat={() => undefined} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Yazdır / PDF belgeyi printDoc ile basar; E-posta yalnız verilince görünür', () => {
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    const html = '<div class="doc doc-istek doc-ekf"><b>ORN kâğıt</b></div>';
    const { rerender } = render(<BelgePenceresi baslik="ORN belge" html={html} kapat={() => undefined} />);
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /E-posta/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    expect(bas).toHaveBeenCalledWith(html);
    const eposta = vi.fn();
    rerender(<BelgePenceresi baslik="ORN belge" html={html} kapat={() => undefined} eposta={eposta} />);
    fireEvent.click(screen.getByRole('button', { name: /E-posta/ }));
    expect(eposta).toHaveBeenCalledOnce();
  });

  it('Kapat kapat() çağırır', () => {
    const kapat = vi.fn();
    render(<BelgePenceresi baslik="ORN belge" html="<p>ORN</p>" kapat={kapat} />);
    const dugmeler = screen.getAllByRole('button', { name: 'Kapat' });
    fireEvent.click(dugmeler[dugmeler.length - 1]!);
    expect(kapat).toHaveBeenCalled();
  });

  // 4441 madde 2: belge sunucu PDF'ini taşıyorsa Yazdır / PDF e-posta ekiyle aynı dosyayı indirir; kâğıt tarayıcıya basılmaz.
  const KAGIT = '<div class="doc doc-istek doc-ekf"><b>ORN kâğıt</b></div>';
  const PDF = { tur: 'teklif-talebi' as const, talepId: 'ORN-talep-1', firmaId: 7, no: 'RFQ-ORN-1' };

  it('sunucu PDF\'i olan belgede Yazdır / PDF o PDF\'i indirir, printDoc çağrılmaz', async () => {
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    const veri = new Uint8Array([37, 80, 68, 70]);
    const oku = vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(veri);
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    const yazdirildi = vi.fn();
    render(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: PDF }} kapat={() => undefined} yazdirildi={yazdirildi} />);
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    await waitFor(() => { expect(kaydet).toHaveBeenCalledOnce(); });
    // 4450 (T11): PDF inince çağıran haber alır (teklif formu firmayı "soruldu" yapar).
    expect(yazdirildi).toHaveBeenCalledOnce();
    expect(oku).toHaveBeenCalledWith('/satin-alma-talepleri/ORN-talep-1/belgeler/teklif-talebi/pdf?firmaId=7');
    expect(kaydet).toHaveBeenCalledWith(veri, 'Teklif-Talep-Formu-RFQ-ORN-1.pdf', 'application/pdf');
    expect(bas).not.toHaveBeenCalled();
  });

  it('PDF alınamazsa pencerede hata görünür, dosya kaydedilmez ve kâğıt tarayıcıya basılmaz', async () => {
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    vi.spyOn(aktarim, 'ikiliOku').mockRejectedValue(new ApiHatasi(403, { kod: 'YETKI_YOK', mesaj: 'ORN yetki iletisi' }));
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    const yazdirildi = vi.fn();
    sartnameli(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: { ...PDF, tur: 'siparis-emri', no: 'ORN-SIP-1' } }} kapat={() => undefined} yazdirildi={yazdirildi} />);
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('ORN yetki iletisi');
    expect(kaydet).not.toHaveBeenCalled();
    // 4450 (T11): PDF alınamazsa "soruldu" yazılmaz.
    expect(yazdirildi).not.toHaveBeenCalled();
    expect(bas).not.toHaveBeenCalled();
  });

  it('PDF\'i olmayan belge (sipariş verilmemiş ya da yazma yetkisi yok) kâğıdı printDoc ile basar', () => {
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    const oku = vi.spyOn(aktarim, 'ikiliOku');
    const yazdirildi = vi.fn();
    render(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: null }} kapat={() => undefined} yazdirildi={yazdirildi} />);
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    expect(bas).toHaveBeenCalledWith(KAGIT);
    expect(yazdirildi).toHaveBeenCalledOnce();
    expect(oku).not.toHaveBeenCalled();
  });

  // 4441 referans 2b: Sipariş Emri'nde şartname sipariş başına seçilir; yüklüyse açık gelir, kapatılınca PDF şartnamesiz istenir.
  it('Sipariş Emri: yüklü şartname "Şartnameyi ekle" ile açık gelir; kapatılınca Yazdır / PDF şartnamesiz PDF\'i ister', async () => {
    const oku = vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    const dosya = { ozet: 'a'.repeat(64), ad: 'ORN Genel Şartname.pdf', boyut: 2048, zaman: '2026-12-13T10:00:00.000Z', sayfa: 3, tur: 'pdf', belgeTuru: null, ekleyenId: 1 };
    sartnameli(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: { ...PDF, tur: 'siparis-emri', no: 'ORN-SIP-1' } }} kapat={() => undefined} />, dosya);
    const kutu = await screen.findByRole('checkbox', { name: /Şartnameyi ekle: ORN Genel Şartname\.pdf \(3 sayfa/ });
    expect((kutu as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    await waitFor(() => { expect(oku).toHaveBeenCalledWith('/satin-alma-talepleri/ORN-talep-1/belgeler/siparis-emri/pdf?firmaId=7'); });
    fireEvent.click(kutu);
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    await waitFor(() => { expect(oku).toHaveBeenLastCalledWith('/satin-alma-talepleri/ORN-talep-1/belgeler/siparis-emri/pdf?firmaId=7&sartname=hayir'); });
  });

  it('Sipariş Emri: şartname yüklü değilse kutu pasif, Formlar ayarına bağlantı var; teklif formunda seçim yok', async () => {
    sartnameli(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: { ...PDF, tur: 'siparis-emri', no: 'ORN-SIP-1' } }} kapat={() => undefined} />);
    const kutu = await screen.findByRole('checkbox', { name: 'Şartnameyi ekle' });
    expect((kutu as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('link', { name: /Sistem Ayarları > Formlar/ }).getAttribute('href')).toBe('/ayarlar?sekme=formlar');
    cleanup();
    sartnameli(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: PDF }} kapat={() => undefined} />);
    expect(screen.queryByRole('checkbox', { name: /Şartnameyi ekle/ })).toBeNull();
  });
});
