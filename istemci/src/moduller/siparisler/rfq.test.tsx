import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { RfqAyrintisi, RfqListesiCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { BirimSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku'];
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: KOK };
const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: [...KOK, 'siparisler.yaz'] };

const RFQ = {
  id: 41, no: 'RFQ-2026-001', durum: 'taslak', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, konu: 'Deneme braket ailesi', ilgiliKisi: 'Deneme Ilgili',
  istenenTarih: '2099-02-01', sonTarih: '2099-01-10', paraBirimi: 'TRY', aciklama: 'Deneme açıklama', iptalNedeni: null, kalemSayisi: 1, teklifId: null, teklifNo: null,
  olusturan: 'Deneme Yazar', olusturma: '2026-11-28T09:00:00+03:00', guncelleme: null, surum: 1,
  kalemler: [{ id: 1, sira: 1, malzemeNo: null, malzemeKodu: null, tanim: 'Deneme Mil 20mm', birim: 'adet', miktar: '40.000' }],
} satisfies RfqAyrintisi;
const LISTE = { satirlar: [RFQ], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies RfqListesiCevabi;
const FIRMALAR = { firmalar: [{ id: 7, kod: 'M-7', ad: 'Deneme Musteri A', tur: 'musteri', paraBirimi: 'TRY', vadeGunu: 30 }] } satisfies FirmaSecimCevabi;
const BIRIMLER = { birimler: [{ kod: 'adet', logo: 'ADET' }, { kod: 'kg', logo: 'KG' }] } satisfies BirimSecenekleriCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown }
type Ozel = (yontem: string, yol: string, govde: unknown) => Response | undefined;
function sunucuKur(kullanici: Kullanici, ozel: Ozel = () => undefined) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    const oz = ozel(yontem, yol, govde);
    if (oz) return oz;
    if (yontem === 'GET') {
      if (yol.startsWith('/siparisler/rfq?')) return json(200, LISTE);
      if (yol === '/siparisler/rfq/41') return json(200, RFQ);
      if (yol.startsWith('/musteri-tedarikci/firmalar/secim')) return json(200, FIRMALAR);
      if (yol === '/siparisler/birim-secenekleri') return json(200, BIRIMLER);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}
function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');
async function musteriSec() {
  const kutu = await screen.findByRole('combobox', { name: /^Müşteri/ });
  fireEvent.focus(kutu);
  fireEvent.change(kutu, { target: { value: 'Deneme' } });
  fireEvent.click(await screen.findByRole('option', { name: /Deneme Musteri A/ }));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3829 Satış RFQ', () => {
  it('liste: RFQ no, konu, müşteri, kalem sayısı ve durum; yazamayan "Yeni RFQ" görmez', async () => {
    sunucuKur(OKUYUCU);
    ac('/siparisler/rfq');
    const satir = within((await screen.findByText('RFQ-2026-001')).closest('tr')!);
    expect(satir.getByText('Deneme braket ailesi')).toBeTruthy();
    expect(satir.getByText('Deneme Musteri A')).toBeTruthy();
    expect(satir.getByText('Taslak')).toBeTruthy();
    expect(satir.getByText('10.01.2099')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni RFQ' })).toBeNull();
    expect(screen.getByRole('tablist', { name: 'RFQ durumu' })).toBeTruthy();
  });

  it('yeni RFQ: eksikte kayıt yok; müşteri, konu, kalem girilince ekle gövdesi doğru gider ve kayda geçilir', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/ekle' ? json(200, RFQ) : undefined));
    ac('/siparisler/rfq/yeni');
    fireEvent.click(await screen.findByRole('button', { name: "RFQ'yu aç" }));
    expect(await screen.findAllByText('Müşteri seçin.')).not.toHaveLength(0);
    expect(screen.getAllByText('Konu zorunlu.')).not.toHaveLength(0);
    expect(screen.getAllByText('Miktar zorunlu.')).not.toHaveLength(0);
    expect(document.querySelector('.tc-sp-kademe-cubuk [role="alert"]')).toBeNull();
    expect(document.querySelector('.tc-sp-rfq-cubuk-hata')?.textContent).toMatch(/^\d+ alanda eksik$/);
    expect(yazmalar(istekler)).toHaveLength(0);
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ailesi' } });
    fireEvent.change(screen.getByLabelText(/^Teklif son tarihi/), { target: { value: '2099-01-10' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: "RFQ'yu aç" }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({
      firmaId: 7, konu: 'Deneme braket ailesi', sonTarih: '2099-01-10', istenenTarih: null,
      kalemler: [{ malzemeNo: null, tanim: 'Deneme Mil 20mm', miktar: '40', birim: 'adet' }],
    });
    expect(await screen.findByRole('heading', { name: /RFQ-2026-001/ })).toBeTruthy();
  });

  it('kayıt: aşama şeridi RFQ aşamasında, bilgiler ve kalemler; taslakta düzenle ve iptal yazana görünür', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/rfq/41');
    const serit = await screen.findByRole('list', { name: 'RFQ aşamaları' });
    expect(within(serit).getAllByRole('listitem').map((l) => l.querySelector('.tc-asama-ad')?.textContent)).toEqual(['RFQ', 'Ön teknik', 'GO/NO-GO', 'Teklif']);
    expect(within(serit).getAllByRole('listitem')[0]?.getAttribute('aria-current')).toBe('step');
    expect(screen.getByText('Deneme Ilgili')).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'RFQ kalemleri' })).getByText('Deneme Mil 20mm')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Düzenle' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'İptal et' })).toBeTruthy();
  });

  it('okuyucu kayıtta düzenle ve iptal görmez; iptal edilmiş RFQ şeritte durdu ve neden yazılı', async () => {
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41'
      ? json(200, { ...RFQ, durum: 'iptal', iptalNedeni: 'Deneme vazgeçti' } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    expect(await screen.findByText('İptal nedeni: Deneme vazgeçti')).toBeTruthy();
    await new Promise((coz) => setTimeout(coz, 30));
    const serit = screen.getByRole('list', { name: 'RFQ aşamaları' });
    expect(within(serit).getAllByRole('listitem')[0]?.className).toContain('tc-asama-durdu');
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
  });

  it('belgeler: Ortak Dosyalar sayfası olana RFQ klasörünün bağlantısı görünür; olmayana istek atılmaz', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...KOK, 'sayfa.ortak-dosyalar'] }, (yontem, yol) => (yontem === 'GET' && yol === '/ortak-dosyalar/kayit/rfq/41'
      ? json(200, { klasorId: 90 }) : undefined));
    ac('/siparisler/rfq/41');
    expect((await screen.findByRole('link', { name: 'Klasör' })).getAttribute('href')).toBe('/ortak-dosyalar?klasor=90');
    cleanup();
    const istekler2 = sunucuKur(OKUYUCU);
    ac('/siparisler/rfq/41');
    expect(await screen.findByRole('heading', { name: /RFQ-2026-001/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Klasör' })).toBeNull();
    expect(istekler2.some((i) => i.yol.startsWith('/ortak-dosyalar'))).toBe(false);
    expect(istekler.some((i) => i.yol === '/ortak-dosyalar/kayit/rfq/41')).toBe(true);
  });

  it('NO-GO kararı şeritte GO/NO-GO aşamasında durdu', async () => {
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41'
      ? json(200, { ...RFQ, durum: 'no-go' } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    const serit = await screen.findByRole('list', { name: 'RFQ aşamaları' });
    const hucreler = within(serit).getAllByRole('listitem');
    expect(hucreler[2]?.className).toContain('tc-asama-durdu');
    expect(hucreler.filter((l) => l.className.includes('tc-asama-durdu'))).toHaveLength(1);
  });

  it('iptal: neden zorunlu; nedenle iptal komutu sürümle gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/iptal'
      ? json(200, { ...RFQ, durum: 'iptal', iptalNedeni: 'Deneme neden', surum: 2 } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'İptal et' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: "RFQ'yu iptal et" }));
    expect(await within(pencere).findByText('İptal nedeni zorunlu.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/^İptal nedeni/), { target: { value: 'Deneme neden' } });
    fireEvent.click(within(pencere).getByRole('button', { name: "RFQ'yu iptal et" }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toEqual({ neden: 'Deneme neden', surum: 1 });
    expect(await screen.findByText('İptal nedeni: Deneme neden')).toBeTruthy();
  });

  it('düzenle: taslak kayıtlı değerlerle açılır, güncelle sürümle gider; taslak olmayan düzenlenmez', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/guncelle' ? json(200, { ...RFQ, konu: 'Yeni konu', surum: 2 }) : undefined));
    ac('/siparisler/rfq/41/duzenle');
    const konu = await screen.findByLabelText(/^Konu/);
    expect((konu as HTMLInputElement).value).toBe('Deneme braket ailesi');
    const musteri = screen.getByLabelText(/^Müşteri/) as HTMLInputElement;
    expect([musteri.value, musteri.readOnly]).toEqual(['Deneme Musteri A', true]);
    expect(screen.queryByRole('combobox', { name: /^Müşteri/ })).toBeNull();
    fireEvent.change(konu, { target: { value: 'Yeni konu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ konu: 'Yeni konu', surum: 1, firmaId: 7 });
    cleanup();
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, { ...RFQ, durum: 'degerlendirmede' }) : undefined));
    ac('/siparisler/rfq/41/duzenle');
    expect(await screen.findByText('RFQ yalnız taslakken düzenlenir.')).toBeTruthy();
  });
});
