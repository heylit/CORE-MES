import type { ReactElement } from 'react';
import { afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeklifIstekFormuCevabi, TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { acikFormSinavi, baskaYerSinavi, cakismaSunucusu, type AcikForm } from '../../../ortak/veri/cakisma-test-ortak.ts';
import { IstekFormuAyari } from './IstekFormuAyari.tsx';
import { OnayFormuAyari } from './OnayFormuAyari.tsx';
import { SartnameFormuAyari } from './SartnameFormuAyari.tsx';
import { SiparisEmriAyari } from './SiparisEmriAyari.tsx';

// Dört form tek kaydı ve tek sürümü paylaşır; her ekran yalnız kendi bölümünü düzenler ama kaydın tamamını yazar.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SIPARIS_EMRI = { dokNo: 'ORN-SE', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '', sartname: '', genelSartlar: [] };
const SARTNAME = { baslik: '', dokNo: 'ORN-SRT', revTarihi: '', revNo: '', bolum: '', kisaAd: '', metin: 'ORN paragraf.' };
const ICERIK: TeklifIstekFormuIcerigi = {
  baslik: 'TEKLİF İSTEME FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '',
  siparisEmri: SIPARIS_EMRI, onayFormu: { dokNo: 'ORN-OF', revTarihi: '', revNo: '' }, sartnameFormu: SARTNAME,
};
const FORM: TeklifIstekFormuCevabi = { icerik: ICERIK, surum: 3, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' } };

const kur = async (ekran: ReactElement, baskasi: Partial<TeklifIstekFormuIcerigi>, alan: string) => {
  const oku = (yol: string) => yol === '/satin-alma-teklif-istek-formu';
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    return new Response(JSON.stringify(oku(yol) ? FORM : yol === '/kurum-logosu' ? { logo: null } : { dosya: null }), { status: 200 });
  }));
  const yeni: TeklifIstekFormuCevabi = { ...FORM, icerik: { ...ICERIK, ...baskasi }, surum: 4 };
  const d = cakismaSunucusu({ oku, yeni, yaz: /\/satin-alma-teklif-istek-formu\/kaydet$/, yeniSurum: 4, cevap: () => ({ ...yeni, surum: 5 }) });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider>);
  await screen.findByLabelText(alan);
  return d;
};
const yaz = (alan: string) => () => { fireEvent.change(screen.getByLabelText(alan), { target: { value: 'ORN-BENİM' } }); };
const bas = (ad: string) => () => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const gorur = () => { screen.getByDisplayValue('ORN-BAŞKASI'); };

interface Ekran { ad: string; ekran: ReactElement; alan: string; kaydet: AcikForm['kaydet']; baskasi: Partial<TeklifIstekFormuIcerigi>; baskaYer: Partial<TeklifIstekFormuIcerigi> }
const BASKA_SARTNAME = { sartnameFormu: { ...SARTNAME, dokNo: 'ORN-BAŞKASI' } };
const EKRANLAR: Ekran[] = [
  { ad: 'Teklif isteme formu ayarı', ekran: <IstekFormuAyari />, alan: 'Başlık', kaydet: bas('Kaydet'), baskasi: { baslik: 'ORN-BAŞKASI' }, baskaYer: BASKA_SARTNAME },
  { ad: 'Onay formu ayarı', ekran: <OnayFormuAyari />, alan: 'Onay formu doküman no', kaydet: bas('Onay formunu kaydet'), baskasi: { onayFormu: { dokNo: 'ORN-BAŞKASI', revTarihi: '', revNo: '' } }, baskaYer: BASKA_SARTNAME },
  { ad: 'Şartname formu ayarı', ekran: <SartnameFormuAyari />, alan: 'Doküman no', kaydet: bas('Şartnameyi kaydet'), baskasi: BASKA_SARTNAME, baskaYer: { baslik: 'ORN-BAŞKASI' } },
  { ad: 'Sipariş emri ayarı', ekran: <SiparisEmriAyari />, alan: 'Teslim yeri', kaydet: bas('Kaydet'), baskasi: { siparisEmri: { ...SIPARIS_EMRI, teslimYeri: 'ORN-BAŞKASI' } }, baskaYer: { baslik: 'ORN-BAŞKASI' } },
];
for (const e of EKRANLAR) {
  acikFormSinavi(e.ad, { ac: () => kur(e.ekran, e.baskasi, e.alan), yaz: yaz(e.alan), kaydet: e.kaydet, gorur });
  baskaYerSinavi(e.ad, { ac: () => kur(e.ekran, e.baskaYer, e.alan), yaz: yaz(e.alan), kaydet: e.kaydet });
}
