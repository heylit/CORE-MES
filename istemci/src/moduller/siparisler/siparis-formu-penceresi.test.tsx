import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { SiparisAyrintisi, SiparisFormuMetniCevabi, TeklifFormuCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type * as PdfModulu from '../../ortak/pdf/index.ts';
import { kirliAdlar } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { SiparisFormuPenceresi } from './SiparisFormuPenceresi.tsx';
import { kayittanKagit } from './pdf-sutunu.tsx';
import { siparisPdf } from './siparis-pdf.ts';
import { kagitMetinleri } from './teklif-pdf.ts';
import { SiparisFormuAyari } from './TeklifFormuAyari.tsx';

const { pdfIndir, formPdf } = vi.hoisted(() => ({ pdfIndir: vi.fn(), formPdf: vi.fn((_k: unknown) => Promise.resolve(new Uint8Array([37, 80, 68, 70]))) }));
vi.mock('../../ortak/pdf/index.ts', async (asil) => ({
  ...await asil<typeof PdfModulu>(),
  formPdf,
  pdfIndir,
}));
// Ön izleme PDF'in resmidir; jsdom'da pdf.js çalışmaz, aynı kâğıdın metinleri basılır.
vi.mock('./FormOnizleme.tsx', async () => {
  const { kagitMetinleri: metinler } = await import('./teklif-pdf.ts');
  return {
    FormOnizleme: ({ kagit, etiket }: { kagit: Parameters<typeof metinler>[0]; etiket: string }) => (
      <div role="document" aria-label={etiket}>{metinler(kagit).map((m, i) => <span key={i}>{m}</span>)}</div>
    ),
  };
});

const ONIZLEME = 'Sipariş SS-2026-0005 formunun ön izlemesi';
const KURUM = { unvan: 'Deneme Kurum A.Ş.', adres: 'Deneme adres', telefon: '0000', eposta: 'deneme@ornek.invalid', vergi: 'Deneme VD 1' };
const ICERIK = { baslik: 'SİPARİŞ ONAYI', giris: 'Sayın {YETKILI}, {SIPARIS_NO} kabul edildi.', sartlar: ['Deneme sipariş şartı'], imza1: 'Hazırlayan', imza2: 'Müşteri onayı', alt: '' };
const AYAR = {
  kurum: KURUM, kurumSurum: 1,
  sablonlar: [{ id: 9, ad: 'Standart sipariş onayı', dil: 'tr', tur: 'siparis', varsayilan: true, icerik: ICERIK, surum: 1 }],
} satisfies TeklifFormuCevabi;
const SIPARIS = {
  id: 5, no: 'SS-2026-0005', durum: 'onayli', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, musteriSiparisNo: 'DM-100',
  siparisTarihi: '2026-10-01', termin: '2026-10-30', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: '30 gün vadeli', aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null,
  araToplam: '1250.00', kdvTutari: '250.00', genelToplam: '1500.00', iptalNedeni: null,
  olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, onayZamani: '2026-10-02T10:00:00+03:00', surum: 3, arsiv: null,
  satirlar: [{
    id: 50, sira: 1, malzemeNo: 31, malzemeKodu: 'DNM-001', malzemeAdi: 'Deneme Braket', aciklamalar: [], birim: 'adet', miktar: '100', birimFiyat: '12.5000',
    tutar: '1250.00', termin: null, aciklama: null, partiler: [], karsilama: 'uret' as const, emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null, siparisBirimi: null,
  }],
} satisfies SiparisAyrintisi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown }

function sunucuKur(kullanici: Kullanici, metin: SiparisFormuMetniCevabi, ozel: (yontem: string, yol: string, govde: unknown) => Response | undefined = () => undefined) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    const oz = ozel(yontem, yol, govde);
    if (oz) return oz;
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    if (yol === '/siparisler/siparis-formu') return json(200, AYAR);
    if (yol === '/siparisler/5/form-metni') return json(200, metin);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}

function sar(dugum: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici>{dugum}</BildirimSaglayici></QueryClientProvider>);
}

const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku'] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.siparisler', 'siparisler.oku'] };
const BOS_KAYIT = { metin: null, surum: 3, degisir: true } satisfies SiparisFormuMetniCevabi;

beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); pdfIndir.mockClear(); formPdf.mockClear(); });

describe('Sipariş formu penceresi (4516 M2)', () => {
  it('varsayılan sipariş şablonuyla açılır; ilgili kişi hitaba girer; PDF indir ön izlenen kâğıdı indirir', async () => {
    sunucuKur(YAZAR, BOS_KAYIT);
    sar(<SiparisFormuPenceresi acik kapat={() => undefined} siparis={SIPARIS} fiyatGorur />);
    const pencere = await screen.findByRole('dialog', { name: /Sipariş formu/ });
    const kagit = await within(pencere).findByRole('document', { name: ONIZLEME });
    expect(within(kagit).getByText('SİPARİŞ ONAYI')).toBeTruthy();
    expect(within(kagit).getByText('Deneme sipariş şartı')).toBeTruthy();
    expect(within(kagit).getByText('Sayın Deneme Musteri A yetkilisi, SS-2026-0005 kabul edildi.')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^İlgili kişi/), { target: { value: 'Deneme Kisi' } });
    expect(await within(kagit).findByText('Sayın Deneme Kisi, SS-2026-0005 kabul edildi.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'PDF indir' }));
    await waitFor(() => expect(pdfIndir).toHaveBeenCalledTimes(1));
    expect(pdfIndir.mock.calls[0]?.[1]).toBe('Satış siparişi SS-2026-0005.pdf');
  });

  it('yazan kişi metni yanda düzenler, kâğıt hemen yansır; "Bu sipariş için kaydet" siparişin sürümüyle yazar', async () => {
    const istekler = sunucuKur(YAZAR, BOS_KAYIT, (yontem, yol, govde) =>
      (yontem === 'POST' && yol === '/siparisler/5/form-metni-kaydet' ? json(200, { metin: (govde as { metin: unknown }).metin, surum: 4, degisir: true }) : undefined));
    sar(<SiparisFormuPenceresi acik kapat={() => undefined} siparis={SIPARIS} fiyatGorur />);
    const pencere = await screen.findByRole('dialog', { name: /Sipariş formu/ });
    const kaydet = await within(pencere).findByRole('button', { name: 'Bu sipariş için kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    expect(within(pencere).queryByLabelText(/^Form başlığı/)).toBeNull();
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Formu düzenle' }));
    expect(kirliAdlar()).toEqual([]);
    fireEvent.change(await within(pencere).findByLabelText(/^Form başlığı/), { target: { value: 'Özel sipariş onayı' } });
    expect(within(pencere).getByText('Kaydedilmedi')).toBeTruthy();
    expect(kirliAdlar()).toEqual(['Sipariş formu']);
    expect(within(within(pencere).getByRole('document', { name: ONIZLEME })).getByText('ÖZEL SİPARİŞ ONAYI')).toBeTruthy();
    // Alan çipleri siparişin alanlarıdır; teklif no ve geçerlilik yoktur.
    const cipler = within(within(pencere).getByRole('group', { name: 'Alan ekle' })).getAllByRole('button').map((b) => b.textContent);
    expect(cipler).toEqual(['{MUSTERI}', '{YETKILI}', '{SIPARIS_NO}']);
    fireEvent.click(kaydet);
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({
      yol: '/siparisler/5/form-metni-kaydet', govde: { surum: 3, metin: { dil: 'tr', icerik: { ...ICERIK, baslik: 'Özel sipariş onayı' } } },
    });
    expect(await within(pencere).findByText('Bu siparişe özel metin kayıtlı')).toBeTruthy();
    expect(kirliAdlar()).toEqual([]);
  });

  it('iptal edilen siparişte düzenleme yok, not yazılı; kayıtlı metinle basılır', async () => {
    const metin = { dil: 'tr' as const, icerik: { ...ICERIK, baslik: 'Kayıtlı başlık' } };
    sunucuKur(YAZAR, { metin, surum: 8, degisir: false });
    sar(<SiparisFormuPenceresi acik kapat={() => undefined} siparis={{ ...SIPARIS, durum: 'iptal', iptalNedeni: 'Deneme' }} fiyatGorur />);
    const pencere = await screen.findByRole('dialog', { name: /Sipariş formu/ });
    expect(await within(pencere).findByText('KAYITLI BAŞLIK')).toBeTruthy();
    expect(within(pencere).getByText(/İptal edilen siparişin form metni değişmez/)).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Formu düzenle' })).toBeNull();
    expect(within(pencere).queryByRole('button', { name: 'Bu sipariş için kaydet' })).toBeNull();
  });

  it('fiyat görmeyen şablonu istemez; kayıtlı metin yoksa sabit düzenle basar, düzenleyemez', async () => {
    const istekler = sunucuKur(OKUYUCU, BOS_KAYIT);
    sar(<SiparisFormuPenceresi acik kapat={() => undefined} siparis={SIPARIS} fiyatGorur={false} />);
    const pencere = await screen.findByRole('dialog', { name: /Sipariş formu/ });
    const kagit = await within(pencere).findByRole('document', { name: ONIZLEME });
    expect(within(kagit).getByText('SİPARİŞ ONAYI')).toBeTruthy();
    expect(within(kagit).queryByText('Deneme sipariş şartı')).toBeNull();
    expect(istekler.some((i) => i.yol === '/siparisler/siparis-formu')).toBe(false);
    expect(within(pencere).queryByRole('button', { name: 'Formu düzenle' })).toBeNull();
  });

  it('Sistem Ayarları › Formlar › Sipariş formu: sipariş şablonları, örnek siparişin ön izlemesi; alan paneli yok, kayıt şablonun ucuna gider', async () => {
    const istekler = sunucuKur({ id: 1, ad: 'Deneme Yonetici', islemler: ['ayarlar.yaz'] }, BOS_KAYIT, (yontem, yol) =>
      (yontem === 'POST' && yol === '/siparisler/teklif-formu/sablonlar/9/kaydet' ? json(200, AYAR) : undefined));
    sar(<SiparisFormuAyari />);
    expect(await screen.findByText('Standart sipariş onayı')).toBeTruthy();
    const onizleme = screen.getByRole('document', { name: 'Örnek sipariş formunun ön izlemesi' });
    expect(within(onizleme).getByText('ORN-S-0001')).toBeTruthy();
    expect(screen.queryByText('Alanlar')).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Form başlığı/), { target: { value: 'Sipariş teyidi' } });
    expect(within(onizleme).getByText('SİPARİŞ TEYİDİ')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Şablonu kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/siparisler/teklif-formu/sablonlar/9/kaydet', govde: { surum: 1, icerik: { baslik: 'Sipariş teyidi' } } });
    expect(istekler.some((i) => i.yol === '/siparisler/teklif-formu')).toBe(false);
  });

  it('listeden ve form sayfasından doğrudan PDF: siparişe özel metin kayıtlıysa o, yoksa varsayılan sipariş şablonu; id yoksa kayıt sorulmaz (Test D4)', async () => {
    type Kagit = Parameters<typeof kagitMetinleri>[0];
    const veri = kayittanKagit(SIPARIS, true);
    const sonKagit = () => formPdf.mock.calls.at(-1)?.[0] as Kagit;
    const metin = { dil: 'tr' as const, icerik: { ...ICERIK, baslik: 'Kayıtlı başlık', sartlar: ['Kayıtlı şart'] } };
    const istekler = sunucuKur(YAZAR, { metin, surum: 3, degisir: true });
    await siparisPdf(kayittanKagit({ ...SIPARIS, onaylayan: 'ORN Kisi A' }, true), 5);
    expect(kagitMetinleri(sonKagit())).toContain('ORN Kisi A');
    await siparisPdf(veri, 5);
    expect(sonKagit().baslik).toBe('KAYITLI BAŞLIK');
    expect(kagitMetinleri(sonKagit())).toContain('Kayıtlı şart');
    vi.unstubAllGlobals();
    sunucuKur(YAZAR, BOS_KAYIT);
    await siparisPdf(veri, 5);
    expect(sonKagit().baslik).toBe('SİPARİŞ ONAYI');
    expect(kagitMetinleri(sonKagit())).toContain('Deneme sipariş şartı');
    vi.unstubAllGlobals();
    const ikinci = sunucuKur(YAZAR, { metin, surum: 3, degisir: true });
    await siparisPdf(veri);
    expect(kagitMetinleri(sonKagit())).toContain('Deneme sipariş şartı');
    expect(ikinci.some((i) => i.yol.endsWith('/form-metni'))).toBe(false);
    expect(istekler.some((i) => i.yol === '/siparisler/5/form-metni')).toBe(true);
  });
});
