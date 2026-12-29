import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import '../../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../../ortak/veri/api.ts';
import * as aktarim from '../../../ortak/veri/dosya-aktarimi.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import * as docs from '../merkez/docs.ts';

// 4418 D5/D6 ortak belge penceresi: html yokken kapalı; Yazdır tarayıcının yazdırma yoluna belgenin kendisini verir.
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
// Sipariş Emri penceresi yüklü şartnameyi okur (4441 referans 2b): sorgu istemcisi ve sahte cevapla çizilir.
const sartnameli = (ui: ReactElement, dosya: unknown = null, form: unknown = null) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ dosya, form }), { status: 200, headers: { 'content-type': 'application/json' } })));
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
  const ORN_KAGIT = {
    belgeAdi: 'ORN belge', baslik: 'ORN BAŞLIK', bant: { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '' }, kunye: [], giris: [], sutunlar: [],
    satirlar: [], toplamEtiketSutunu: 0, toplamlar: [], alt: [], devamAlt: '',
  };

  it('sunucu PDF\'i olan belgede Yazdır / PDF o PDF\'i indirir, printDoc çağrılmaz', async () => {
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    const veri = new Uint8Array([37, 80, 68, 70]);
    const oku = vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(veri);
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    const yazdirildi = vi.fn();
    render(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: PDF }} kapat={() => undefined} yazdirildi={yazdirildi} />);
    // Kâğıt ucu bu testte yok: pencere ekrandaki kâğıda düşer (basılmayan notla).
    expect(await screen.findByText('ORN kâğıt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    await waitFor(() => { expect(kaydet).toHaveBeenCalledOnce(); });
    // 4450 (T11): PDF inince çağıran haber alır (teklif formu firmayı "soruldu" yapar).
    expect(yazdirildi).toHaveBeenCalledOnce();
    expect(oku).toHaveBeenCalledWith('/satin-alma-talepleri/ORN-talep-1/belgeler/teklif-talebi/pdf?firmaId=7');
    expect(kaydet).toHaveBeenCalledWith(veri, 'Teklif-Talep-Formu-RFQ-ORN-1.pdf', 'application/pdf');
    expect(bas).not.toHaveBeenCalled();
  });

  // 4517 a: indirilen PDF talebin Ortak Dosyalar klasörüne de yazılır (ayrı komut, istek kimliğiyle); komut hatası indirmeyi bozmaz.
  it('PDF inince Ortak Dosyalar kaydet komutu firmayla çağrılır; komut hata verse de dosya iner, pencerede hata yok', async () => {
    vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiHatasi(500, { kod: 'SUNUCU', mesaj: 'ORN' }));
    render(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: PDF }} kapat={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    await waitFor(() => { expect(post).toHaveBeenCalledOnce(); });
    const [yol, govde, secenek] = post.mock.calls[0] ?? [];
    expect([yol, govde]).toEqual(['/satin-alma-talepleri/ORN-talep-1/belgeler/teklif-talebi/ortak-dosyaya-kaydet', { firmaId: 7 }]);
    expect((secenek as { istekKimligi?: string } | undefined)?.istekKimligi).toMatch(/^[0-9a-f-]{36}$/);
    expect(kaydet).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('PDF alınamazsa pencerede hata görünür, dosya kaydedilmez ve kâğıt tarayıcıya basılmaz', async () => {
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    vi.spyOn(aktarim, 'ikiliOku').mockRejectedValue(new ApiHatasi(403, { kod: 'YETKI_YOK', mesaj: 'ORN yetki iletisi' }));
    const post = vi.spyOn(api, 'post');
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    const yazdirildi = vi.fn();
    sartnameli(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: { ...PDF, tur: 'siparis-emri', no: 'ORN-SIP-1' } }} kapat={() => undefined} yazdirildi={yazdirildi} />);
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('ORN yetki iletisi');
    expect(kaydet).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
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

  // 4581: Formlar'da şartname metni yazılmışsa basılan şartname formudur; seçim onun adını ve sayfa sayısını gösterir (yüklü PDF'in değil).
  it('Sipariş Emri: şartname formu varken seçim formu gösterir (yüklü PDF yerine)', async () => {
    const dosya = { ozet: 'a'.repeat(64), ad: 'ORN Genel Şartname.pdf', boyut: 2048, zaman: '2026-12-13T10:00:00.000Z', sayfa: 3, tur: 'pdf', belgeTuru: null, ekleyenId: 1 };
    sartnameli(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: { ...PDF, tur: 'siparis-emri', no: 'ORN-SIP-1' } }} kapat={() => undefined} />, dosya,
      { ad: 'GENEL SATINALMA ŞARTNAMESİ', sayfa: 5, boyut: 4096 });
    const kutu = await screen.findByRole('checkbox', { name: /Şartnameyi ekle: GENEL SATINALMA ŞARTNAMESİ \(5 sayfa/ });
    expect((kutu as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole('checkbox', { name: /ORN Genel Şartname\.pdf/ })).toBeNull();
  });

  it('Sipariş Emri: şartname yüklü değilse kutu pasif, Formlar ayarına bağlantı var; teklif formunda seçim yok', async () => {
    sartnameli(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: { ...PDF, tur: 'siparis-emri', no: 'ORN-SIP-1' } }} kapat={() => undefined} />);
    const kutu = await screen.findByRole('checkbox', { name: 'Şartnameyi ekle' });
    expect((kutu as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('link', { name: /Sistem Ayarları > Belge ve numaralar/ }).getAttribute('href')).toBe('/ayarlar?bolum=belge&konu=siparis-emri-formu');
    cleanup();
    sartnameli(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: PDF }} kapat={() => undefined} />);
    expect(screen.queryByRole('checkbox', { name: /Şartnameyi ekle/ })).toBeNull();
  });
  // 4441 D8: sunucu belgesi olan pencerede kâğıt PDF'in modelinden çizilir (ekran = PDF); alınamazsa ekrandaki kâğıt notla.
  it('kâğıt ucu cevap verince sayfalar SVG olarak çizilir: metin PDF genişliğinde (textLength), logo kâğıtta; Düzenle sonrası kâğıt yeniden alınır', async () => {
    const kagitAl = vi.fn(async (adres: string) => {
      if (!adres.includes('/belgeler/teklif-talebi/kagit?firmaId=7')) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify({ kagit: { ...ORN_KAGIT }, logo: 'data:image/png;base64,iVBORw0KGgo=' }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', kagitAl);
    const cizim = await import('./kagit-cizimi.ts');
    vi.spyOn(cizim, 'kagitGorunumu').mockResolvedValue({ sayfalar: [[
      { tur: 'metin', metin: 'ORN SVG BAŞLIK', x: 90, taban: 30, boyut: 14, genislik: 40.5, yazi: 'kalin', renk: '#000000' },
      { tur: 'cizgi', x1: 19, y1: 40, x2: 191, y2: 40, kalinlik: 0.1, renk: '#000000', kesik: true },
      { tur: 'kutu', x: 19, ust: 12.5, g: 172, h: 28.4, zemin: null, cerceve: '#000000', kalinlik: 0.55 },
      { tur: 'resim', x: 20, ust: 20, g: 30, h: 15 },
    ], [{ tur: 'metin', metin: 'ORN ikinci sayfa', x: 19, taban: 60, boyut: 9.6, genislik: 0, yazi: 'normal', renk: '#000000' }]] });
    const { rerender } = render(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: PDF }} kapat={() => undefined} />);
    const metin = await screen.findByText('ORN SVG BAŞLIK');
    expect(metin.tagName.toLowerCase()).toBe('text');
    expect([metin.getAttribute('textLength'), metin.getAttribute('font-weight'), metin.getAttribute('y')]).toEqual(['40.5', '700', '30']);
    expect(screen.getByText('ORN ikinci sayfa').getAttribute('textLength')).toBeNull();
    expect(screen.getAllByRole('group').map((x) => x.getAttribute('aria-label'))).toEqual(['Sayfa 1 / 2', 'Sayfa 2 / 2']);
    expect(document.querySelector('.sa-kagit image')?.getAttribute('href')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(document.querySelector('.sa-kagit line')?.getAttribute('stroke-dasharray')).not.toBeNull();
    expect(screen.queryByText('ORN kâğıt')).toBeNull();
    expect(cizim.kagitGorunumu).toHaveBeenCalledWith(expect.objectContaining({ baslik: 'ORN BAŞLIK' }), 'data:image/png;base64,iVBORw0KGgo=');
    expect(kagitAl).toHaveBeenCalledTimes(1);
    rerender(<BelgePenceresi baslik="ORN belge" html={{ html: `${KAGIT}<i>ORN kayıt sonrası</i>`, pdf: PDF }} kapat={() => undefined} />);
    await waitFor(() => { expect(kagitAl).toHaveBeenCalledTimes(2); });
  });

  it('kâğıt alınamazsa (yetki, ağ) ekrandaki kâğıt basılmayan notla gösterilir; çizici hata verirse de', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ hata: { kod: 'YETKI_YOK', mesaj: 'ORN yok' } }), { status: 403, headers: { 'content-type': 'application/json' } })));
    render(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: PDF }} kapat={() => undefined} />);
    expect(await screen.findByText('ORN kâğıt')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toContain('Kâğıt PDF çizimiyle gösterilemedi');
    cleanup();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kagit: { ...ORN_KAGIT }, logo: null }), { status: 200, headers: { 'content-type': 'application/json' } })));
    const cizim = await import('./kagit-cizimi.ts');
    vi.spyOn(cizim, 'kagitGorunumu').mockRejectedValue(new Error('ORN yazı tipi yok'));
    render(<BelgePenceresi baslik="ORN belge" html={{ html: KAGIT, pdf: PDF }} kapat={() => undefined} />);
    expect(await screen.findByText('ORN kâğıt')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toContain('tarayıcı çizimidir');
  });

  it('sunucu belgesi olmayan pencere kâğıt ucunu çağırmaz, ekrandaki kâğıdı notsuz gösterir', () => {
    const al = vi.fn();
    vi.stubGlobal('fetch', al);
    render(<BelgePenceresi baslik="ORN belge" html={KAGIT} kapat={() => undefined} />);
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
    expect(al).not.toHaveBeenCalled();
  });
});
