import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { KesmeDegerleriCevabi } from '#paylasilan/sozlesme/proses-kesme.ts';
import type { OperasyonKurallariCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import type { OnRotaListeCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import type { NcKutuphaneCevabi, ProsesPanoCevabi } from '#paylasilan/sozlesme/proses.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { KesmeDegerleriSayfasi } from './KesmeDegerleriSayfasi.tsx';
import { NcSayfasi } from './NcSayfasi.tsx';
import { OnRotaSayfasi } from './OnRotaSayfasi.tsx';
import { OperasyonKurallariSayfasi } from './OperasyonKurallariSayfasi.tsx';
import { PfmeaListesi } from './PfmeaListesi.tsx';

const Z = '2026-12-23T10:00:00.000Z';
const iz: KayitIzi = { acan: { ad: 'Örnek Açan', zaman: '2026-12-20T07:00:00.000Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: Z } };
const cevaplar: Record<string, unknown> = {
  '/proses/kesme-degerleri': { degerler: [{
    id: 1, malzemeGrubu: 'P', takimSinifi: 'matkap', capAlt: 5, capUst: 10, takimMalzemesi: 'karbur', isleme: 'ayrimsiz', vc: 80, ilerleme: 0.15,
    kaynak: 'ORN deneme', aktif: true, surum: 2, guncelleme: Z, guncelleyen: 'Örnek Düzenleyen', iz,
  }] } satisfies KesmeDegerleriCevabi,
  '/proses/operasyon-kurallari': { kurallar: [{
    id: 1, sira: 10, kosul: 'delik-cap-alti', esik: 3, deger: null, operasyonTipi: { id: 1, kod: 'ORN-DELIK', ad: 'Örnek delik', grup: 'TAL', aktif: true },
    tanim: null, aktif: true, surum: 2, guncelleme: Z, guncelleyen: 'Örnek Düzenleyen', iz,
  }] } satisfies OperasyonKurallariCevabi,
  '/proses/nc-programlari': { programlar: [{
    id: 1, programKimligi: 'ORN-NC-1', malzeme: null, opNo: null, operasyonDurumu: null, onRota: null, revizyonKodu: null, ad: 'ORN-NC-1', kontrol: null,
    makine: null, durum: 'dogrulandi', guncelleme: Z, onay: null, onaylayan: null, iz,
  }] } satisfies NcKutuphaneCevabi,
  '/proses/on-rotalar': { onRotalar: [{
    id: 1, tanim: 'ORN parça', malzeme: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, seviye: 0, balonNo: null, miktar: null,
    teminTipi: 'uretim', sertifikalar: [], notlar: null, durum: 'taslak', surum: 2, guncelleme: Z, guncelleyen: 'Örnek Düzenleyen', onay: null, onaylayan: null, iz,
    ozet: {
      operasyon: 0, torna: 0, freze: 0, besEksen: 0, dis: { sayi: 0, islemler: [] }, isilIslem: [], yuzeyKaplama: [], yeniAparat: 0, yeniTakim: 0, yeniNc: null,
      olcumAleti: 0, bilinmiyor: 0, ayarDk: null, birimDk: null, sureEksik: 0, makineler: [], standartlar: [],
    },
  }] } satisfies OnRotaListeCevabi,
  '/proses/pano': { apVarsayilan: false, satirlar: [{
    malzeme: { no: 1, kod: 'ORN-1', ad: null }, rotaRevizyonu: null, acikEmir: 0, nc: null, pfmeaIzi: iz,
    pfmea: { zincir: 1, yuksek: 0, orta: 0, dusuk: 0, yuksekAcik: 0, oncelikYok: 1, acikAksiyon: 0, gecikenAksiyon: 0 },
  }] } satisfies ProsesPanoCevabi,
};

const ilkCevaplar = { ...cevaplar };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); Object.assign(cevaplar, ilkCevaplar); });

function ac(ekran: ReactElement): void {
  const kullanici: Kullanici = { id: 4, ad: 'Deneme', islemler: ['proses.oku'] };
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const cevap = cevaplar[adres.replace('/api', '')];
    return new Response(JSON.stringify(cevap ?? {}), { status: cevap === undefined ? 404 : 200 });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, kullanici);
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}</BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}

it.each<[string, ReactElement]>([
  ['Kesme değerleri', <KesmeDegerleriSayfasi />],
  ['Operasyon kuralları', <OperasyonKurallariSayfasi />],
  ['NC program kütüphanesi', <NcSayfasi />],
  ['Ön rota matrisi', <OnRotaSayfasi />],
  ['PFMEA listesi', <PfmeaListesi ac={() => undefined} />],
])('%s: kaydı açan ve son düzenleyen aynı sütunda', async (etiket, ekran) => {
  ac(ekran);
  const tablo = within(await screen.findByRole('table', { name: etiket }));
  expect(tablo.getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
  expect(tablo.getByText('Örnek Açan')).toBeTruthy();
  expect(tablo.getByText('Örnek Düzenleyen')).toBeTruthy();
});

it('Ön rota: Onaylayan seçimden açılır; onaylı ön rotada ad, taslakta boş', async () => {
  const [taslak] = (cevaplar['/proses/on-rotalar'] as OnRotaListeCevabi).onRotalar;
  cevaplar['/proses/on-rotalar'] = { onRotalar: [taslak!, { ...taslak!, id: 2, tanim: 'ORN onaylı', durum: 'onayli', onay: Z, onaylayan: 'Örnek Onaylayan' }] } satisfies OnRotaListeCevabi;
  ac(<OnRotaSayfasi />);
  const tablo = within(await screen.findByRole('table', { name: 'Ön rota matrisi' }));
  expect(tablo.queryByText('Örnek Onaylayan')).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Onaylayan', hidden: true }));
  expect(tablo.getByRole('columnheader', { name: /Onaylayan/ })).toBeTruthy();
  const hucre = (ad: string) => tablo.getByText(ad).closest('tr')!.querySelector('td[data-sutun="onaylayan"]')!.textContent;
  expect(hucre('ORN onaylı')).toContain('Örnek Onaylayan');
  expect(hucre('ORN parça')).not.toContain('Örnek');
  tabloTercihleriniSifirla();
  localStorage.clear();
});

it('Kesme değerleri geniş ekranda karta dönmez, yana kayar; tablet ve telefonda kart kalır', async () => {
  const kayar = async () => (await screen.findByRole('table', { name: 'Kesme değerleri' })).closest('.tc-tablo-kap')?.hasAttribute('data-kaydir');
  ac(<KesmeDegerleriSayfasi />);
  expect(await kayar()).toBe(true);
  cleanup();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  ac(<KesmeDegerleriSayfasi />);
  expect(await kayar()).toBe(false);
});
