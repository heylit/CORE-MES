import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { RfqAyrintisi, RfqBelgeleriCevabi, RfqListesiCevabi, RfqToplantilariCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { FormSablonlariCevabi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { BirimSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { RfqFormSablonlari } from './RfqFormSablonlari.tsx';
import { baslikDurumOnerisi, eskiSecenekCevabi, goNoGoOnerileri } from './rfq-gorunum.ts';
import { rfqFormBelgesi } from './rfq-pdf.ts';
import { rotalar } from './rotalar.tsx';

// Testte PDF yerleşik yazı tipiyle basılır (tarayıcıda uygulamayla gelen TTF indirilir).
vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku'];
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: KOK };
const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: [...KOK, 'siparisler.yaz', 'siparisler.rfq-yaz'] };
// CAM gibi: siparişleri okumaz, RFQ'yu değerlendirir (3829 dilim 3).
const DEGERLENDIRICI: Kullanici = { id: 4, ad: 'Deneme CAM', islemler: ['sayfa.siparisler', 'siparisler.rfq-degerlendir'] };
const KARARCI: Kullanici = { id: 5, ad: 'Deneme Mudur', islemler: [...KOK, 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir', 'siparisler.rfq-karar'] };

const RFQ = {
  id: 41, no: 'RFQ-2026-001', musteriRfqNo: 'ORN-MRFQ-77', durum: 'taslak', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, konu: 'Deneme braket ailesi', ilgiliKisi: 'Deneme Ilgili',
  istenenTarih: '2099-02-01', sonTarih: '2099-01-10', paraBirimi: 'TRY', aciklama: 'Deneme açıklama', iptalNedeni: null, kalemSayisi: 1, teklifId: null, teklifNo: null,
  oncekiDurum: null, beklemeNotu: null,
  olusturan: 'Deneme Yazar', olusturma: '2026-11-28T09:00:00+03:00', guncelleme: null, surum: 1,
  kalemler: [{ id: 1, sira: 1, malzemeNo: null, malzemeKodu: null, tanim: 'Deneme Mil 20mm', birim: 'adet', miktar: '40.000', yillikAdet: null, partiMiktari: null, yapilabilirlik: null, degerlendirmeNotu: null }],
  degerlendirme: null, karar: null, yenidenGerekcesi: null, formlar: { rfq: null, onTeknik: null, goNoGo: null },
} satisfies RfqAyrintisi;
const BASLIKLAR_UYGUN = Object.fromEntries(['geometri', 'tezgah', 'malzeme', 'fason', 'kalite', 'takim'].map((b) => [b, { durum: 'uygun', not: null }])) as NonNullable<RfqAyrintisi['degerlendirme']>['basliklar'];
const DEGERLENDIRME = {
  basliklar: BASLIKLAR_UYGUN, cevrimDk: '12.50', hazirlikDk: '90.00', oneri: 'go', acikSorular: null, yazan: 'Deneme CAM', guncelleme: '2026-11-29T09:00:00+03:00',
} satisfies RfqAyrintisi['degerlendirme'];
const KARAR_BEKLEYEN = {
  ...RFQ, durum: 'karar-bekliyor', degerlendirme: DEGERLENDIRME, kalemler: RFQ.kalemler.map((k) => ({ ...k, yapilabilirlik: 'yapilabilir' as const })),
} satisfies RfqAyrintisi;
const soru = (anahtar: string, metin: string, tip: 'evet-hayir' | 'metin' | 'secim' | 'durum' | 'puan', ek: { secenekler?: string[]; agirlik?: number } = {}) =>
  ({ anahtar, metin, ipucu: null, tip, secenekler: ek.secenekler ?? [], agirlik: ek.agirlik ?? null });
const SABLONLAR = {
  sablonlar: [
    { tur: 'rfq', surum: 2, guncelleyen: null, guncelleme: null, icerik: { esik: null, bolumler: [
      { anahtar: 'ticari', sorular: [soru('teslim-sekli', 'Teslim şekli', 'secim', { secenekler: ['EXW', 'DAP'] }), soru('odeme', 'Ödeme şartı', 'metin')] },
      { anahtar: 'teknik', sorular: [soru('isil-islem', 'Isıl işlem isteniyor', 'evet-hayir')] }, { anahtar: 'kalite', sorular: [] }, { anahtar: 'lojistik', sorular: [] },
    ] } },
    { tur: 'on-teknik', surum: 1, guncelleyen: null, guncelleme: null, icerik: { esik: null, bolumler: ['geometri', 'tezgah', 'malzeme', 'fason', 'kalite', 'takim'].map((anahtar) => ({ anahtar, sorular: anahtar === 'tezgah' ? [soru('tezgah-uygun', 'Uygun tezgah var mı?', 'durum')] : [] })) } },
    { tur: 'go-no-go', surum: 1, guncelleyen: null, guncelleme: null, icerik: { esik: '3.5', bolumler: ['stratejik', 'teknik', 'ticari', 'risk'].map((anahtar) => ({ anahtar, sorular: anahtar === 'risk' ? [soru('termin-riski', 'Termin riski', 'puan', { agirlik: 2 })] : [] })) } },
  ],
} satisfies FormSablonlariCevabi;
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
      if (yol === '/siparisler/rfq-form-sablonlari') return json(200, SABLONLAR);
      if (yol === '/siparisler/rfq/41/toplantilar') return json(200, { toplantilar: [] } satisfies RfqToplantilariCevabi);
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
    // 3903-2: müşterinin RFQ numarası ayrı sütun; liste veri ızgarasıdır.
    expect(screen.getByRole('columnheader', { name: 'Müşteri RFQ no' })).toBeTruthy();
    expect(satir.getByText('ORN-MRFQ-77')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'RFQ sütunu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni RFQ' })).toBeNull();
    expect(screen.getByRole('tablist', { name: 'RFQ durumu' })).toBeTruthy();
  });

  it('yeni RFQ: eksikte kayıt yok; müşteri, konu, kalem girilince ekle gövdesi doğru gider ve kayda geçilir', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/ekle' ? json(200, RFQ) : undefined));
    ac('/siparisler/rfq/yeni');
    fireEvent.click(await screen.findByRole('button', { name: "RFQ'yu aç" }));
    expect(await screen.findAllByText('Müşteri seçin.')).not.toHaveLength(0);
    expect(screen.getAllByText('Konu zorunlu.')).not.toHaveLength(0);
    expect(screen.getAllByText('Müşteri RFQ numarası zorunlu.')).not.toHaveLength(0);
    expect(screen.getAllByText('Miktar zorunlu.')).not.toHaveLength(0);
    expect(document.querySelector('.tc-sp-kademe-cubuk [role="alert"]')).toBeNull();
    expect(document.querySelector('.tc-sp-rfq-cubuk-hata')?.textContent).toMatch(/^\d+ alanda eksik$/);
    expect(yazmalar(istekler)).toHaveLength(0);
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ailesi' } });
    fireEvent.change(screen.getByLabelText(/^Müşteri RFQ no/), { target: { value: ' ORN-MRFQ-77 ' } });
    fireEvent.change(screen.getByLabelText(/^Teklif son tarihi/), { target: { value: '2099-01-10' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: "RFQ'yu aç" }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({
      firmaId: 7, musteriRfqNo: 'ORN-MRFQ-77', konu: 'Deneme braket ailesi', sonTarih: '2099-01-10', istenenTarih: null,
      kalemler: [{ malzemeNo: null, tanim: 'Deneme Mil 20mm', miktar: '40', birim: 'adet' }],
    });
    expect(await screen.findByRole('heading', { name: /RFQ-2026-001/ })).toBeTruthy();
  });

  it('kayıt: aşama şeridi RFQ aşamasında, bilgiler ve kalemler; taslakta düzenle ve iptal yazana görünür', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/rfq/41');
    const serit = await screen.findByRole('list', { name: 'RFQ aşamaları' });
    expect(within(serit).getAllByRole('listitem').map((l) => l.querySelector('.tc-asama-ad')?.textContent)).toEqual(['RFQ', 'Ön teknik', 'GO/\u200bNO\u2011GO', 'Teklif']);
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

  it('düzenle: taslak kayıtlı değerlerle açılır, güncelle sürümle gider; 4001-8: geçmiş aşama uyarıyla, kalem kimliğiyle düzenlenir; teklife dönmüş düzenlenmez', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/guncelle' ? json(200, { ...RFQ, konu: 'Yeni konu', surum: 2 }) : undefined));
    ac('/siparisler/rfq/41/duzenle');
    const konu = await screen.findByLabelText(/^Konu/);
    expect((konu as HTMLInputElement).value).toBe('Deneme braket ailesi');
    expect((screen.getByLabelText(/^Müşteri RFQ no/) as HTMLInputElement).value).toBe('ORN-MRFQ-77');
    const musteri = screen.getByLabelText(/^Müşteri(?! RFQ)/) as HTMLInputElement;
    expect([musteri.value, musteri.readOnly]).toEqual(['Deneme Musteri A', true]);
    expect(screen.queryByRole('combobox', { name: /^Müşteri/ })).toBeNull();
    fireEvent.change(konu, { target: { value: 'Yeni konu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ konu: 'Yeni konu', musteriRfqNo: 'ORN-MRFQ-77', surum: 1, firmaId: 7, kalemler: [{ id: 1, tanim: 'Deneme Mil 20mm' }] });
    expect(screen.queryByText(/Bu aşama geçti/)).toBeNull();
    cleanup();
    const geride = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/guncelle') return json(200, { ...KARAR_BEKLEYEN, surum: 2 });
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    const alan = await screen.findByRole('form', { name: 'RFQ bilgileri' });
    expect(within(alan).getByText(/^Bu aşama geçti; RFQ şu an "Karar bekliyor"\. Kaydederseniz RFQ'nun aşaması değişmez/)).toBeTruthy();
    fireEvent.click(within(alan).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(geride)).toHaveLength(1));
    expect(yazmalar(geride)[0]?.govde).toMatchObject({ kalemler: [{ id: 1 }], surum: 1 });
    cleanup();
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, { ...KARAR_BEKLEYEN, durum: 'teklife-dondu', teklifId: 90, teklifNo: 'TK-2026-090', karar: { karar: 'go', neden: null, aciklama: null, veren: null, zaman: '2026-11-29T10:00:00+03:00' } } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41/duzenle');
    expect(await screen.findByText('Teklife dönmüş ya da iptal edilmiş RFQ düzenlenmez.')).toBeTruthy();
  });

  it('dilim 3: taslakta yazan "Değerlendirmeye gönder" der, onayla komut sürümle gider; değerlendirme ve karar kilitli görünür', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/degerlendirmeye-gonder'
      ? json(200, { ...RFQ, durum: 'degerlendirmede', surum: 2 } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    // 3902: taslak RFQ sekmesinde açılır; sonraki aşamaların sekmesi kilitli olduğunu yazar.
    expect((await screen.findByRole('tab', { name: 'RFQ' })).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Ön teknik' }));
    expect(await screen.findByText('RFQ değerlendirmeye gönderilince açılır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'GO/NO-GO' }));
    expect(screen.getByText('Değerlendirme bitince açılır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'RFQ' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Değerlendirmeye gönder' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/degerlendirmeye-gonder', govde: { surum: 1 } });
    fireEvent.click(screen.getByRole('tab', { name: 'Ön teknik' }));
    expect(await screen.findByRole('table', { name: 'Kalem değerlendirmesi' })).toBeTruthy();
  });

  it('dilim 3: değerlendirici (siparişleri okumaz) RFQ\'yu açar, değerlendirmeyi yazar; eksikken bitir pasif ve eksikler adıyla yazılı', async () => {
    const DEG = { ...RFQ, durum: 'degerlendirmede' } satisfies RfqAyrintisi;
    const istekler = sunucuKur(DEGERLENDIRICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, DEG);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/on-teknik-yaz') return json(200, { ...DEG, degerlendirme: DEGERLENDIRME, surum: 2 } satisfies RfqAyrintisi);
      return undefined;
    });
    ac('/siparisler/rfq/41');
    expect(await screen.findByText(/^Bitirmek için eksik: Geometri ve tolerans seçilmedi, .*Kalem 1 seçilmedi, Öneri seçilmedi\.$/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Değerlendirmeyi bitir' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Beklet' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Değerlendir' }));
    // 4001-1 a ve 4001-2 a: pencere açılmaz; kart yerinde forma döner, ön teknik soruları başlığın altındadır.
    const alan = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Değerlendirmeyi bitir' })).toBeNull();
    fireEvent.change(within(alan).getByLabelText(/^Malzeme ve temin sonucu/), { target: { value: 'risk' } });
    fireEvent.change(within(alan).getByLabelText(/^Malzeme ve temin notu/), { target: { value: 'Deneme temin uzun' } });
    // Başlık sonucu elle seçilmedikçe altındaki sorunun en kötüsünü izler.
    fireEvent.change(within(alan).getByLabelText(/^Uygun tezgah var mı\?$/), { target: { value: 'engel' } });
    expect((within(alan).getByLabelText(/^Tezgah ve kapasite sonucu/) as HTMLSelectElement).value).toBe('engel');
    fireEvent.change(within(alan).getByLabelText(/^Kalem 1: Deneme Mil 20mm/), { target: { value: 'sartli' } });
    fireEvent.change(within(alan).getByLabelText(/^Tahmini çevrim/), { target: { value: '12,5' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Ön tekniği kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.yol).toBe('/siparisler/rfq/41/on-teknik-yaz');
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({
      degerlendirme: {
        basliklar: { malzeme: { durum: 'risk', not: 'Deneme temin uzun' }, tezgah: { durum: 'engel', not: null }, geometri: { durum: null, not: null } },
        kalemler: [{ id: 1, yapilabilirlik: 'sartli', not: null }], cevrimDk: '12.5', hazirlikDk: null, oneri: null,
      },
      cevaplar: { 'tezgah-uygun': { deger: 'engel', not: null } }, surum: 1,
    });
  });

  it('dilim 3: karar yetkilisi NO-GO\'da neden seçmeden gönderemez; nedenle karar gövdesi doğru gider', async () => {
    const istekler = sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/karar') {
        return json(200, { ...KARAR_BEKLEYEN, durum: 'no-go', karar: { karar: 'no-go', neden: 'kapasite', aciklama: null, veren: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00' }, surum: 2 } satisfies RfqAyrintisi);
      }
      return undefined;
    });
    ac('/siparisler/rfq/41');
    expect(await screen.findByRole('button', { name: 'Karar ver' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kriterleri düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Karar ver' }));
    // 4001-3 a: kriterler ve karar tek kartta, yerinde; karar onay penceresiyle verilir.
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(alan).getByRole('button', { name: /^NO-GO/ }));
    fireEvent.click(within(alan).getByRole('button', { name: 'NO-GO ver' }));
    expect(await within(alan).findAllByText('NO-GO nedeni seçin.')).not.toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.click(within(alan).getByRole('button', { name: /Kapasite yok/ }));
    fireEvent.click(within(alan).getByRole('button', { name: 'NO-GO ver' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'NO-GO ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/karar', govde: { karar: 'no-go', neden: 'kapasite', aciklama: null, surum: 1 } });
    expect(await screen.findByText('Kapasite yok')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yeniden değerlendir' })).toBeTruthy();
  });

  it('dilim 3: engel varken GO penceresi engelli başlığı adıyla yazar, gerekçesiz GO göndermez; karar kartı değerlendirmenin üstünde; karar yetkisi olmayan "Karar ver" görmez', async () => {
    const ENGELLI = { ...KARAR_BEKLEYEN, degerlendirme: { ...DEGERLENDIRME, basliklar: { ...BASLIKLAR_UYGUN, fason: { durum: 'engel', not: 'Deneme kaplama yok' } } } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(KARARCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, ENGELLI) : undefined));
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'Karar ver' }));
    // Karar bekleyen RFQ GO/NO-GO sekmesinde açılır; ön teknik sonucu karar kartında da yazılı.
    expect(screen.getByRole('tab', { name: 'GO/NO-GO' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('heading', { name: 'Ön teknik değerlendirme' })).toBeNull();
    expect(screen.getByText('Ön teknik: 5 uygun · 0 risk · 1 engel')).toBeTruthy();
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    expect(within(alan).getByText(/engel olan başlık var \(Fason ve özel işlem\)/)).toBeTruthy();
    fireEvent.click(within(alan).getByRole('button', { name: /^GO/ }));
    expect((within(alan).getByLabelText(/^Gerekçe/) as HTMLTextAreaElement).required).toBe(true);
    fireEvent.click(within(alan).getByRole('button', { name: 'GO ver' }));
    expect(await within(alan).findAllByText('Gerekçe zorunlu.')).not.toHaveLength(0);
    expect(yazmalar(istekler)).toHaveLength(0);
    cleanup();
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, KARAR_BEKLEYEN) : undefined));
    ac('/siparisler/rfq/41');
    expect(await screen.findByText('Değerlendirme bitti; karar yetkilisinde.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Karar ver' })).toBeNull();
  });

  it('dilim 3: bekleyen RFQ notla görünür, şerit beklediği aşamada; iptal edilen durduğu aşamada durdu', async () => {
    sunucuKur(DEGERLENDIRICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41'
      ? json(200, { ...KARAR_BEKLEYEN, durum: 'beklemede', oncekiDurum: 'karar-bekliyor', beklemeNotu: 'Deneme çizim bekleniyor' } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    expect(await screen.findByText('Beklemede: Deneme çizim bekleniyor')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Devam et' })).toBeTruthy();
    const serit = screen.getByRole('list', { name: 'RFQ aşamaları' });
    expect(within(serit).getAllByRole('listitem')[2]?.getAttribute('aria-current')).toBe('step');
    expect(within(serit).getAllByRole('listitem').map((l) => l.textContent.includes('Beklemede'))).toEqual([false, false, true, false]);
    cleanup();
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41'
      ? json(200, { ...KARAR_BEKLEYEN, durum: 'iptal', oncekiDurum: 'karar-bekliyor', iptalNedeni: 'Deneme' } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    const s2 = await screen.findByRole('list', { name: 'RFQ aşamaları' });
    const durdu = within(s2).getAllByRole('listitem').map((l) => l.className.includes('tc-asama-durdu'));
    expect(durdu).toEqual([false, false, true, false]);
    expect(within(s2).getAllByRole('listitem')[2]?.textContent).toContain('İptal edildi');
  });

  it('dilim 4a: GO\'da teklif açan "Teklif hazırla" der; onayla komut sürümle gider ve teklif sayfasına geçilir; teklif açamayan düğmeyi görmez', async () => {
    const GO = { ...KARAR_BEKLEYEN, durum: 'go', surum: 5, degerlendirme: { ...DEGERLENDIRME, acikSorular: 'Deneme: malzeme sertifikası?' } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, GO);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/teklif-hazirla') {
        return json(200, { ...GO, durum: 'teklife-dondu', surum: 6, teklifId: 90, teklifNo: 'TK-2026-090' } satisfies RfqAyrintisi);
      }
      return undefined;
    });
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'Teklif hazırla' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/1 kalem gelir/)).toBeTruthy();
    expect(within(pencere).getByText(/Müşteriye açık sorular/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Teklifi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/teklif-hazirla', govde: { surum: 5 } });
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'GET' && i.yol === '/siparisler/teklifler/90')).toBe(true));
    cleanup();

    // Karar yetkilisi teklif açmaz (siparisler.yaz yok); okuyucu da görmez.
    for (const k of [KARARCI, OKUYUCU]) {
      sunucuKur(k, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, GO) : undefined));
      ac('/siparisler/rfq/41');
      expect(await screen.findByText("GO verildi; teklif bu RFQ'dan hazırlanır.")).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Teklif hazırla' })).toBeNull();
      cleanup();
    }
  });

  it('dilim 4a: teklife dönmüş RFQ\'da teklif bağlantısı görünür, "Teklif hazırla" yoktur; durum sekmesi vardır', async () => {
    const DONDU = { ...KARAR_BEKLEYEN, durum: 'teklife-dondu', teklifId: 90, teklifNo: 'TK-2026-090' } satisfies RfqAyrintisi;
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, DONDU) : undefined));
    ac('/siparisler/rfq/41');
    expect((await screen.findByRole('link', { name: 'TK-2026-090' })).getAttribute('href')).toBe('/siparisler/teklifler/90');
    expect(screen.queryByRole('button', { name: 'Teklif hazırla' })).toBeNull();
    cleanup();
    sunucuKur(YAZAR);
    ac('/siparisler/rfq');
    expect(await screen.findByRole('tab', { name: 'Teklife döndü' })).toBeTruthy();
  });

  it('dilim 4b: Belgeler kartı tür, müşteri revizyonu ve teklife göre durumu gösterir; rfq-yaz etiketler, okuyucu etiketleyemez', async () => {
    const DONDU = { ...KARAR_BEKLEYEN, durum: 'teklife-dondu', teklifId: 90, teklifNo: 'TK-2026-090' } satisfies RfqAyrintisi;
    const belge = { boyut: 1200, yukleyen: 'Deneme Yazar', zaman: '2026-11-29T10:00:00+03:00', altYol: [] as string[] };
    const BELGELER = {
      teklifNo: 'TK-2026-090', teklifSurumNo: 1,
      belgeler: [
        { ...belge, dosyaId: 5, ad: 'ORN-cizim.pdf', tur: 'cizim', etiketli: true, musteriRev: 'Rev C', surumSirasi: 2, teklifteki: 1, durum: 'degisti' },
        { ...belge, dosyaId: 6, ad: 'ORN-ek.pdf', tur: 'diger', etiketli: false, musteriRev: null, surumSirasi: 1, teklifteki: null, durum: 'yeni' },
      ],
    } satisfies RfqBelgeleriCevabi;
    const istekler = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, DONDU);
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, BELGELER);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/belge-etiketle') return json(200, BELGELER);
      return undefined;
    });
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('tab', { name: 'RFQ' }));
    const kart = within((await screen.findByRole('heading', { name: 'Belgeler' })).closest('.tc-kart')!);
    expect(await kart.findByText(/TK-2026-090 sürüm 1 verildikten sonra 2 belge değişti ya da eklendi/)).toBeTruthy();
    expect(kart.getAllByText('Çizim (PDF)').length).toBeGreaterThan(0);
    expect(kart.getAllByText('Rev C').length).toBeGreaterThan(0);
    expect(kart.getAllByText('Belge değişti (teklifte s1)').length).toBeGreaterThan(0);
    expect(kart.getAllByText('Teklif sürümünde yok').length).toBeGreaterThan(0);
    fireEvent.click(kart.getAllByRole('button', { name: 'ORN-ek.pdf etiketle' })[0]!);
    // 4001-1 a: etiket pencere açmadan kartın içinde düzenlenir.
    const pencere = await screen.findByRole('form', { name: 'ORN-ek.pdf: etiket' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(within(pencere).getByRole('combobox', { name: /^Tür/ }), { target: { value: 'sartname' } });
    fireEvent.change(within(pencere).getByRole('textbox', { name: /^Müşteri revizyonu/ }), { target: { value: ' Rev D ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/belge-etiketle', govde: { dosyaId: 6, tur: 'sartname', musteriRev: 'Rev D' } });
    cleanup();

    // CAM gibi değerlendirici belgeleri görür, etiketleyemez; klasörü görmeyene liste yerine açıklama çıkar.
    sunucuKur(DEGERLENDIRICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, DONDU);
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, BELGELER);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    expect((await screen.findAllByText('ORN-cizim.pdf')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /etiketle$/ })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, DONDU);
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, { belgeler: null, teklifNo: 'TK-2026-090', teklifSurumNo: 1 } satisfies RfqBelgeleriCevabi);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    expect(await screen.findByText(/RFQ klasörünü görenlere listelenir/)).toBeTruthy();
  });
});

describe('3902 RFQ formları', () => {
  it('4001-5: eski kısaltma cevabı yeni "Ad (KISALTMA)" seçeneğine eşlenir; eşleşmeyen, seçim olmayan ve boş cevap olduğu gibi kalır', () => {
    const soru = { anahtar: 'teslim-sekli', metin: 'Teslim şekli', ipucu: null, tip: 'secim' as const, secenekler: ['İşyerinde teslim (EXW)', 'Belirlenen yerde teslim (DAP)'], agirlik: null };
    expect(eskiSecenekCevabi(soru, 'EXW')).toBe('İşyerinde teslim (EXW)');
    expect(eskiSecenekCevabi(soru, 'Belirlenen yerde teslim (DAP)')).toBe('Belirlenen yerde teslim (DAP)');
    expect(eskiSecenekCevabi(soru, 'DDP')).toBe('DDP');
    expect(eskiSecenekCevabi(soru, null)).toBe('');
    expect(eskiSecenekCevabi({ ...soru, tip: 'metin' as const, secenekler: [] }, 'EXW')).toBe('EXW');
  });

  it('RFQ sekmesinde şablonun soruları "Cevaplanmadı" görünür; yazar formu doldurur ve cevaplar anahtarla gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/rfq-formu-yaz' ? json(200, RFQ) : undefined));
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = (await screen.findByRole('heading', { name: 'RFQ gereksinimleri' })).closest('.tc-kart') as HTMLElement;
    expect(await within(kart).findByText('0 / 3 soru cevaplandı')).toBeTruthy();
    expect(within(kart).getAllByText('Cevaplanmadı')).toHaveLength(3);
    fireEvent.click(within(kart).getByRole('button', { name: 'Formu doldur' }));
    const pencere = await screen.findByRole('form', { name: 'RFQ gereksinimleri' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/^Teslim şekli/), { target: { value: 'DAP' } });
    fireEvent.change(within(pencere).getByLabelText(/^Isıl işlem isteniyor/), { target: { value: 'evet' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Formu kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toEqual({
      cevaplar: { 'teslim-sekli': { deger: 'DAP', not: null }, odeme: { deger: null, not: null }, 'isil-islem': { deger: 'evet', not: null } }, surum: 1,
    });
  });

  it('GO/NO-GO sekmesi doldurulmuş kriterlerin ağırlıklı puanını ve bağlamayan öneriyi gösterir', async () => {
    const gng = SABLONLAR.sablonlar[2]!.icerik;
    const kayitli = { ...KARAR_BEKLEYEN, formlar: { rfq: null, onTeknik: null, goNoGo: {
      kayitId: 9, sablonSurum: 1, icerik: gng, cevaplar: { 'termin-riski': { deger: '4', not: 'Deneme not' } }, yazan: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00', puan: '4.00', oneri: 'go' as const,
    } } } satisfies RfqAyrintisi;
    sunucuKur(KARARCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, kayitli) : undefined));
    ac('/siparisler/rfq/41?sekme=go-no-go');
    const kart = (await screen.findByRole('heading', { name: 'GO / NO-GO' })).closest('.tc-kart') as HTMLElement;
    expect(within(kart).getByRole('status').textContent).toMatch(/Ağırlıklı puan 4,00 \/ 5.*eşik 3,50.*Öneri GO.*Öneri bağlamaz/);
    expect(within(kart).getByText('4 / 5 · ağırlık 2')).toBeTruthy();
    expect(within(kart).getByText('Deneme not')).toBeTruthy();
  });

  it('şablon düzenleyici: soru metni değişince kaydedilir; gövde sürümü ve kırpılmış ipucuyla gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq-form-sablonlari/rfq/kaydet' ? json(200, SABLONLAR) : undefined));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><RfqFormSablonlari /></BildirimSaglayici></QueryClientProvider>);
    const kaydet = await screen.findByRole('button', { name: 'Şablonu kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Ticari şartlar 2: soru/), { target: { value: 'Ödeme vadesi' } });
    fireEvent.change(screen.getByLabelText(/^Ticari şartlar 2: ipucu/), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Şablonu kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]?.govde as { surum: number; icerik: FormSablonlariCevabi['sablonlar'][number]['icerik'] };
    expect(govde.surum).toBe(2);
    expect(govde.icerik.bolumler[0]?.sorular[1]).toMatchObject({ anahtar: 'odeme', metin: 'Ödeme vadesi', ipucu: null });
    expect(govde.icerik.bolumler.map((b) => b.anahtar)).toEqual(['ticari', 'teknik', 'kalite', 'lojistik']);
  });
  it('bitirme penceresi kontrol listesi uyarılarını gösterir ama bitirmeyi engellemez (karar 20:24Z c)', async () => {
    const on = SABLONLAR.sablonlar[1]!.icerik;
    const degerlendirmede = { ...KARAR_BEKLEYEN, durum: 'degerlendirmede', formlar: { rfq: null, goNoGo: null, onTeknik: {
      kayitId: 4, sablonSurum: 1, icerik: on, cevaplar: { 'tezgah-uygun': { deger: 'engel', not: null } }, yazan: 'Deneme CAM', zaman: '2026-11-29T10:00:00+03:00', puan: null, oneri: null,
    } } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(DEGERLENDIRICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, degerlendirmede);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/degerlendirmeyi-bitir') return json(200, { ...degerlendirmede, durum: 'karar-bekliyor' });
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=on-teknik');
    fireEvent.click(await screen.findByRole('button', { name: 'Değerlendirmeyi bitir' }));
    const pencere = await screen.findByRole('dialog');
    const uyari = await within(pencere).findByText('Uyarı (bitirmeyi engellemez)');
    const liste = within(uyari.parentElement!).getAllByRole('listitem').map((l) => l.textContent);
    expect(liste).toEqual(['"Uygun tezgah var mı?" engel işaretli ama notu yok.', 'Tezgah ve kapasite: kontrol listesinde engel var, başlık "Uygun" işaretli.']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bitir ve karara gönder' }));
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/siparisler/rfq/41/degerlendirmeyi-bitir']));
  });

  it('form kaydında PDF RFQ klasörüne kişinin hakkıyla yüklenir; dosya adı RFQ no ve form adı', async () => {
    const DOSYACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] };
    const rfqSablon = SABLONLAR.sablonlar[0]!;
    const kayitli = { ...RFQ, surum: 2, formlar: { onTeknik: null, goNoGo: null, rfq: {
      kayitId: 3, sablonSurum: 2, icerik: rfqSablon.icerik, cevaplar: { 'teslim-sekli': { deger: 'DAP', not: null } }, yazan: 'Deneme Yazar', zaman: '2026-11-29T10:00:00+03:00', puan: null, oneri: null,
    } } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/rfq-formu-yaz') return json(200, kayitli);
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: 5 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/5/yukle') return json(200, {});
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = (await screen.findByRole('heading', { name: 'RFQ gereksinimleri' })).closest('.tc-kart') as HTMLElement;
    fireEvent.click(await within(kart).findByRole('button', { name: 'Formu doldur' }));
    const pencere = await screen.findByRole('form', { name: 'RFQ gereksinimleri' });
    fireEvent.change(within(pencere).getByLabelText(/^Teslim şekli/), { target: { value: 'DAP' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Formu kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/ortak-dosyalar/klasorler/5/yukle')).toBe(true), { timeout: 5000 });
    const yukleme = istekler.find((i) => i.yol === '/ortak-dosyalar/klasorler/5/yukle');
    expect(yukleme?.govde).toMatchObject({ ad: 'RFQ-2026-001 RFQ gereksinimleri.pdf' });
    expect((yukleme?.govde as { ozet: string }).ozet).toMatch(/^[0-9a-f]{64}$/);
    expect(await screen.findByText(/PDF RFQ klasörüne eklendi/)).toBeTruthy();
    // Arayüz 3902-3 bulgu 1: Belgeler kartı yüklemeden sonra yeniden okunur, yeni PDF sayfa yenilenmeden görünür.
    const sira = istekler.indexOf(yukleme!);
    await waitFor(() => expect(istekler.slice(sira).some((i) => i.yontem === 'GET' && i.yol === '/siparisler/rfq/41/belgeler')).toBe(true));
  });

  it('PDF belgesi kaydın kendi sorularıyla: bölüm başlıkları, cevap metinleri, notlar; RFQ formunda kalemler tablosu', () => {
    const icerik = SABLONLAR.sablonlar[0]!.icerik;
    const m = rfqFormBelgesi(RFQ, 'rfq', { icerik, cevaplar: { 'teslim-sekli': { deger: 'DAP', not: 'Deneme not' }, 'isil-islem': { deger: 'hayir', not: null } }, yazan: 'Deneme Yazar', zaman: '2026-11-29T10:00:00+03:00', sablonSurum: 2 });
    expect(m.baslik).toBe('RFQ gereksinimleri');
    expect(m.altBaslik).toBe('RFQ-2026-001 · Deneme Musteri A · Deneme braket ailesi');
    expect(m.bilgiler?.find((b) => b.etiket === 'Müşteri RFQ no')?.deger).toBe('ORN-MRFQ-77');
    expect(m.bolumler.filter((b) => b.tur === 'baslik').map((b) => b.metin)).toEqual(['Kalemler', 'Ticari şartlar', 'Teknik gereksinimler']);
    const ticari = m.bolumler.find((b) => b.tur === 'liste');
    expect(ticari?.tur === 'liste' && ticari.satirlar).toEqual([
      { etiket: 'Teslim şekli', deger: 'DAP', not: 'Deneme not' }, { etiket: 'Ödeme şartı', deger: 'Cevaplanmadı', not: null },
    ]);
    const gng = SABLONLAR.sablonlar[2]!.icerik;
    const k = rfqFormBelgesi(KARAR_BEKLEYEN, 'go-no-go', { icerik: gng, cevaplar: { 'termin-riski': { deger: '3', not: null } }, yazan: null, zaman: '2026-11-29T10:00:00+03:00', sablonSurum: 1 });
    expect(k.bolumler.at(-1)).toEqual({ tur: 'paragraf', metin: 'Ağırlıklı puan 3,00 / 5 · eşik 3,50 · öneri NO-GO. Öneri bağlamaz; kararı yetkili verir.' });
    expect(k.imzalar).toEqual(['Karar veren']);
  });
});

describe('4001 yerinde düzenleme', () => {
  const dosyaAc = (ad: string): File => Object.assign(new File(['x'], ad), { arrayBuffer: async () => new ArrayBuffer(1) });
  const BOS_BELGELER = { teklifNo: null, teklifSurumNo: null, belgeler: [] } satisfies RfqBelgeleriCevabi;

  it('4001-6 a: RFQ içinden dosya eklenir; tür ve müşteri revizyonu yüklerken seçilir, yüklenen dosya etiketlenir', async () => {
    const DOSYACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] };
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, BOS_BELGELER);
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: 5 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/5/yukle') return json(200, { id: 77, ad: 'ORN-cizim.step' });
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/belge-etiketle') return json(200, BOS_BELGELER);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = within((await screen.findByRole('heading', { name: 'Belgeler' })).closest('.tc-kart')!);
    fireEvent.click(await kart.findByRole('button', { name: 'Dosya ekle' }));
    const alan = await screen.findByRole('form', { name: 'Dosya ekle' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    expect(await within(alan).findByText('Dosya seçin.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(alan).getByLabelText(/^Dosya/), { target: { files: [dosyaAc('ORN-cizim.step')] } });
    fireEvent.change(within(alan).getByRole('combobox', { name: /^Tür/ }), { target: { value: 'sartname' } });
    fireEvent.change(within(alan).getByRole('textbox', { name: /^Müşteri revizyonu/ }), { target: { value: ' Rev B ' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/siparisler/rfq/41/belge-etiketle')).toBe(true));
    expect(istekler.find((i) => i.yol === '/ortak-dosyalar/klasorler/5/yukle')?.govde).toMatchObject({ ad: 'ORN-cizim.step' });
    expect(istekler.find((i) => i.yol === '/siparisler/rfq/41/belge-etiketle')?.govde).toEqual({ dosyaId: 77, tur: 'sartname', musteriRev: 'Rev B' });
    expect(await screen.findByText(/ORN-cizim.step eklendi/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Dosya ekle' })).toBeNull());
  });

  it('4001-3 a: "GO ver" değişen kriterleri önce yazar, kararı kriter yazımının döndürdüğü sürümle verir', async () => {
    const gng = SABLONLAR.sablonlar[2]!.icerik;
    const KRITERLI = { ...KARAR_BEKLEYEN, surum: 2, formlar: { ...KARAR_BEKLEYEN.formlar, goNoGo: {
      kayitId: 9, sablonSurum: 1, icerik: gng, cevaplar: { 'termin-riski': { deger: '4', not: null } }, yazan: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00', puan: '4.00', oneri: 'go' as const,
    } } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/go-no-go-formu-yaz') return json(200, KRITERLI);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/karar') {
        return json(200, { ...KRITERLI, durum: 'go', karar: { karar: 'go', neden: null, aciklama: null, veren: 'Deneme Mudur', zaman: '2026-11-29T11:00:00+03:00' }, surum: 3 } satisfies RfqAyrintisi);
      }
      return undefined;
    });
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'Karar ver' }));
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    fireEvent.change(within(alan).getByLabelText(/^Termin riski$/), { target: { value: '4' } });
    fireEvent.click(within(alan).getByRole('button', { name: /^GO/ }));
    fireEvent.click(within(alan).getByRole('button', { name: 'GO ver' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'GO ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler).map((i) => [i.yol, (i.govde as { surum: number }).surum])).toEqual([
      ['/siparisler/rfq/41/go-no-go-formu-yaz', 1], ['/siparisler/rfq/41/karar', 2],
    ]);
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ cevaplar: { 'termin-riski': { deger: '4', not: null } } });
  });

  it('4001-6 a: RFQ klasörü yoksa yüklenmez; yüklenip etiketlenemeyen dosya adıyla söylenir', async () => {
    const DOSYACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] };
    let klasor: number | null = null;
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, BOS_BELGELER);
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: klasor });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/5/yukle') return json(200, { id: 78, ad: 'ORN-rev.pdf' });
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/belge-etiketle') return json(409, { kod: 'CAKISMA', mesaj: 'Deneme çakışma.' } satisfies HataGovdesi);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = within((await screen.findByRole('heading', { name: 'Belgeler' })).closest('.tc-kart')!);
    fireEvent.click(await kart.findByRole('button', { name: 'Dosya ekle' }));
    const alan = await screen.findByRole('form', { name: 'Dosya ekle' });
    fireEvent.change(within(alan).getByLabelText(/^Dosya/), { target: { files: [dosyaAc('ORN-rev.pdf')] } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    expect(await within(alan).findByText('RFQ klasörü bulunamadı.')).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/ortak-dosyalar/klasorler/'))).toBe(false);
    klasor = 5;
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    expect(await within(alan).findByText(/^ORN-rev.pdf klasöre eklendi ama etiketlenemedi: Deneme çakışma\. Tablodan etiketleyin\.$/)).toBeTruthy();
    expect(screen.getByRole('form', { name: 'Dosya ekle' })).toBeTruthy();
  });

  it('4001-6 a: klasöre yazma hakkı yoksa etiket istenmez, neden adıyla yazılır', async () => {
    const DOSYACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] };
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, BOS_BELGELER);
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: 5 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/5/yukle') return json(403, { kod: 'YETKI_YOK', mesaj: 'Yetkiniz yok.' } satisfies HataGovdesi);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = within((await screen.findByRole('heading', { name: 'Belgeler' })).closest('.tc-kart')!);
    fireEvent.click(await kart.findByRole('button', { name: 'Dosya ekle' }));
    const alan = await screen.findByRole('form', { name: 'Dosya ekle' });
    fireEvent.change(within(alan).getByLabelText(/^Dosya/), { target: { files: [dosyaAc('ORN-ek.pdf')] } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    expect(await within(alan).findByText(/RFQ klasörüne yazma hakkınız yok/)).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/siparisler/rfq/41/belge-etiketle')).toBe(false);
  });

  it('4001-1 a: kaydedilmemiş değişiklikle Vazgeç önce sorar; değişiklik yoksa sormadan kapanır', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = (await screen.findByRole('heading', { name: 'RFQ gereksinimleri' })).closest('.tc-kart') as HTMLElement;
    fireEvent.click(await within(kart).findByRole('button', { name: 'Formu doldur' }));
    let alan = await screen.findByRole('form', { name: 'RFQ gereksinimleri' });
    fireEvent.click(within(alan).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'RFQ gereksinimleri' })).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(kart).getByRole('button', { name: 'Formu doldur' }));
    alan = await screen.findByRole('form', { name: 'RFQ gereksinimleri' });
    fireEvent.change(within(alan).getByLabelText(/^Teslim şekli/), { target: { value: 'DAP' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Vazgeç' }));
    const soru = await screen.findByRole('dialog');
    expect(within(soru).getByText(/kaydedilmedi/)).toBeTruthy();
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByRole('form', { name: 'RFQ gereksinimleri' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('form', { name: 'RFQ gereksinimleri' })).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kaydetmeden çık' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'RFQ gereksinimleri' })).toBeNull());
  });

  it('4001-2 a: başlık sonucu önerisi altındaki soruların en kötüsüdür; boş ve bilinmeyen cevap öneri vermez', () => {
    expect(baslikDurumOnerisi(['uygun', 'risk', ''])).toBe('risk');
    expect(baslikDurumOnerisi(['risk', 'engel', 'uygun'])).toBe('engel');
    expect(baslikDurumOnerisi(['uygun'])).toBe('uygun');
    expect(baslikDurumOnerisi(['', 'evet'])).toBeNull();
    expect(baslikDurumOnerisi([])).toBeNull();
  });

  it('4001-4 a: GO/NO-GO önerisi yalnız puan sorularına; teknik yeterlilik öneriden, kapasite tezgahtan, hacim yıllık tekrardan', () => {
    const icerik = { esik: '3.5', bolumler: [{ anahtar: 'teknik', sorular: [
      soru('teknik-yeterlilik', 'Teknik', 'puan'), soru('kapasite', 'Kapasite', 'puan'), soru('hacim', 'Hacim', 'puan'), soru('termin-riski', 'Termin', 'puan'),
    ] }] };
    const rfq = { ...KARAR_BEKLEYEN, degerlendirme: { ...DEGERLENDIRME, oneri: 'sartli' as const, basliklar: { ...BASLIKLAR_UYGUN, tezgah: { durum: 'risk' as const, not: null } } },
      kalemler: [{ ...KARAR_BEKLEYEN.kalemler[0]!, yillikAdet: '480.000', partiMiktari: '40.000' }] } satisfies RfqAyrintisi;
    expect(goNoGoOnerileri(rfq, icerik)).toEqual({ 'teknik-yeterlilik': '3', kapasite: '3', hacim: '5' });
    // Kapasite sorusu ön teknik formunda cevaplanmışsa o kullanılır; yıllık adet yoksa hacim önerilmez.
    const formlu = { ...rfq, kalemler: KARAR_BEKLEYEN.kalemler, formlar: { ...rfq.formlar, onTeknik: {
      kayitId: 1, sablonSurum: 1, icerik, cevaplar: { kapasite: { deger: 'engel', not: null } }, yazan: null, zaman: '2026-11-29T10:00:00+03:00', puan: null, oneri: null,
    } } } satisfies RfqAyrintisi;
    expect(goNoGoOnerileri(formlu, icerik)).toEqual({ 'teknik-yeterlilik': '3', kapasite: '1' });
    // Puan sorusu olmayan anahtar önerilmez.
    expect(goNoGoOnerileri(rfq, { esik: null, bolumler: [{ anahtar: 'teknik', sorular: [soru('kapasite', 'Kapasite', 'metin')] }] })).toEqual({});
  });

  it('4001-7: toplantı yazabilen RFQ\'dan "Toplantı aç" ile RFQ\'lu toplantı formuna gider; iptal RFQ\'da ve yetkisizde yok; RFQ\'nun toplantıları listelenir', async () => {
    const TOPLANTICI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.toplantilar', 'toplantilar.yaz'] };
    sunucuKur(TOPLANTICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41/toplantilar'
      ? json(200, { toplantilar: [{ id: 12, baslik: 'Deneme GG', baslangic: '2099-03-05T10:00:00+03:00', durum: 'planlandi' }] } satisfies RfqToplantilariCevabi) : undefined));
    ac('/siparisler/rfq/41?sekme=rfq');
    expect((await screen.findByRole('link', { name: 'Toplantı aç' })).getAttribute('href')).toBe('/toplantilar/yeni?rfq=41');
    const kart = within((await screen.findByRole('heading', { name: 'Toplantılar' })).closest('.tc-kart')!);
    expect((await kart.findAllByRole('link', { name: 'Deneme GG' }))[0]!.getAttribute('href')).toBe('/toplantilar/12');
    expect(kart.getAllByText('Planlandı').length).toBeGreaterThan(0);
    // Oturum yüklenince çizilen toplantı bağlantısı beklenir; yokluk ancak ondan sonra anlamlıdır (Test2 4001-b N1).
    const yokMu = async (k: Kullanici, rfq: RfqAyrintisi) => {
      cleanup();
      sunucuKur(k, (yontem, yol) => {
        if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, rfq);
        if (yontem === 'GET' && yol === '/siparisler/rfq/41/toplantilar') return json(200, { toplantilar: [{ id: 12, baslik: 'Deneme GG', baslangic: '2099-03-05T10:00:00+03:00', durum: 'planlandi' }] } satisfies RfqToplantilariCevabi);
        return undefined;
      });
      ac('/siparisler/rfq/41?sekme=rfq');
      expect((await screen.findAllByRole('link', { name: 'Deneme GG' })).length).toBeGreaterThan(0);
      return screen.queryByRole('link', { name: 'Toplantı aç' }) === null;
    };
    expect(await yokMu(TOPLANTICI, { ...RFQ, durum: 'iptal', iptalNedeni: 'Deneme' })).toBe(true);
    expect(await yokMu(TOPLANTICI, RFQ)).toBe(false);
    expect(await yokMu({ ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.toplantilar'] }, RFQ)).toBe(true);
    cleanup();
    sunucuKur(YAZAR);
    ac('/siparisler/rfq/41?sekme=rfq');
    expect(await screen.findByText('Görebildiğiniz toplantı yok.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Toplantı aç' })).toBeNull();
  });

  it('4001-8 a: gönderilmiş RFQ\'da RFQ gereksinimleri formu uyarıyla doldurulur; teklife dönmüşte düğme yok', async () => {
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, KARAR_BEKLEYEN) : undefined));
    ac('/siparisler/rfq/41?sekme=rfq');
    fireEvent.click(await screen.findByRole('button', { name: 'Formu doldur' }));
    expect(await screen.findByText(/^Bu aşama geçti; RFQ şu an "Karar bekliyor"/)).toBeTruthy();
    cleanup();
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, { ...KARAR_BEKLEYEN, durum: 'teklife-dondu' }) : undefined));
    ac('/siparisler/rfq/41?sekme=rfq');
    expect(await screen.findByText('Görebildiğiniz toplantı yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Formu doldur' })).toBeNull();
  });

  it('4001-8 a: değerlendirme bittikten sonra ön teknik uyarıyla düzeltilir, bitir düğmesi yoktur', async () => {
    const istekler = sunucuKur(DEGERLENDIRICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/on-teknik-yaz') return json(200, { ...KARAR_BEKLEYEN, surum: 3 });
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=on-teknik');
    expect(await screen.findByRole('button', { name: 'Düzenle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Değerlendirmeyi bitir' })).toBeNull();
    expect(screen.queryByText(/^Bitirmek için eksik/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    const alan = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    expect(within(alan).getByText(/^Bu aşama geçti; RFQ şu an "Karar bekliyor"/)).toBeTruthy();
    fireEvent.change(within(alan).getByLabelText(/^Tahmini çevrim/), { target: { value: '14' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Ön tekniği kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/on-teknik-yaz', govde: { degerlendirme: { cevrimDk: '14' }, surum: 1 } });
  });

  it('4001-8 a: GO verilmiş RFQ\'da kriterler uyarıyla düzeltilir; karar alanı ve karar düğmesi yoktur', async () => {
    const GO = { ...KARAR_BEKLEYEN, durum: 'go', surum: 4, karar: { karar: 'go', neden: null, aciklama: null, veren: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00' } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, GO);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/go-no-go-formu-yaz') return json(200, { ...GO, surum: 5 });
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=go-no-go');
    fireEvent.click(await screen.findByRole('button', { name: 'Kriterleri düzenle' }));
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    expect(within(alan).getByText(/^Bu aşama geçti; RFQ şu an "GO"/)).toBeTruthy();
    expect(within(alan).queryByRole('button', { name: /^NO-GO/ })).toBeNull();
    expect(within(alan).queryByRole('button', { name: /ver$/ })).toBeNull();
    fireEvent.change(within(alan).getByLabelText(/^Termin riski$/), { target: { value: '2' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Puanları kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/go-no-go-formu-yaz', govde: { cevaplar: { 'termin-riski': { deger: '2' } }, surum: 4 } });

    cleanup();
    const SORUSUZ = { sablonlar: SABLONLAR.sablonlar.map((t) => (t.tur === 'go-no-go' ? { ...t, icerik: { ...t.icerik, bolumler: t.icerik.bolumler.map((b) => ({ ...b, sorular: [] })) } } : t)) };
    sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, GO);
      if (yontem === 'GET' && yol === '/siparisler/rfq-form-sablonlari') return json(200, SORUSUZ);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=go-no-go');
    expect(await screen.findByRole('button', { name: 'İptal et' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kriterleri düzenle' })).toBeNull();
  });
});
