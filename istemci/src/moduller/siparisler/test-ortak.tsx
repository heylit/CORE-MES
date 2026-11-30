import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { RfqAyrintisi, RfqListesiCevabi, RfqToplantilariCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { FormSablonlariCevabi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { BirimSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

// Satış RFQ ekran testlerinin ortak kurulumu: kullanıcılar, örnek RFQ, şablonlar ve sahte sunucu.
export const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku'];
export const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: KOK };
export const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: [...KOK, 'siparisler.yaz', 'siparisler.rfq-yaz'] };
// CAM gibi: siparişleri okumaz, RFQ'yu değerlendirir (3829 dilim 3).
export const DEGERLENDIRICI: Kullanici = { id: 4, ad: 'Deneme CAM', islemler: ['sayfa.siparisler', 'siparisler.rfq-degerlendir'] };
export const KARARCI: Kullanici = { id: 5, ad: 'Deneme Mudur', islemler: [...KOK, 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir', 'siparisler.rfq-karar'] };

export const RFQ = {
  id: 41, no: 'RFQ-2026-001', musteriRfqNo: 'ORN-MRFQ-77', durum: 'taslak', firmaId: 7, firmaAd: 'Deneme Musteri A', firmaKodu: null, konu: 'Deneme braket ailesi', ilgiliKisi: 'Deneme Ilgili',
  istenenTarih: '2099-02-01', sonTarih: '2099-01-10', paraBirimi: 'TRY', aciklama: 'Deneme açıklama', iptalNedeni: null, kalemSayisi: 1, teklifId: null, teklifNo: null,
  oncekiDurum: null, beklemeNotu: null,
  olusturan: 'Deneme Yazar', olusturma: '2026-11-28T09:00:00+03:00', guncelleme: null, surum: 1,
  kalemler: [{ id: 1, sira: 1, malzemeNo: null, malzemeKodu: null, tanim: 'Deneme Mil 20mm', birim: 'adet', miktar: '40.000', yillikAdet: null, partiMiktari: null, yapilabilirlik: null, degerlendirmeNotu: null }],
  degerlendirme: null, karar: null, yenidenGerekcesi: null, formlar: { rfq: null, onTeknik: null, goNoGo: null },
} satisfies RfqAyrintisi;
export const BASLIKLAR_UYGUN = Object.fromEntries(['geometri', 'tezgah', 'malzeme', 'fason', 'kalite', 'takim'].map((b) => [b, { durum: 'uygun', not: null }])) as NonNullable<RfqAyrintisi['degerlendirme']>['basliklar'];
export const DEGERLENDIRME = {
  basliklar: BASLIKLAR_UYGUN, cevrimDk: '12.50', hazirlikDk: '90.00', oneri: 'go', acikSorular: null, yazan: 'Deneme CAM', guncelleme: '2026-11-29T09:00:00+03:00',
} satisfies RfqAyrintisi['degerlendirme'];
export const KARAR_BEKLEYEN = {
  ...RFQ, durum: 'karar-bekliyor', degerlendirme: DEGERLENDIRME, kalemler: RFQ.kalemler.map((k) => ({ ...k, yapilabilirlik: 'yapilabilir' as const })),
} satisfies RfqAyrintisi;
export const soru = (anahtar: string, metin: string, tip: 'evet-hayir' | 'metin' | 'secim' | 'durum' | 'puan', ek: { secenekler?: string[]; agirlik?: number } = {}) =>
  ({ anahtar, metin, ipucu: null, tip, secenekler: ek.secenekler ?? [], agirlik: ek.agirlik ?? null });
export const SABLONLAR = {
  sablonlar: [
    { tur: 'rfq', surum: 2, guncelleyen: null, guncelleme: null, icerik: { esik: null, bolumler: [
      { anahtar: 'ticari', sorular: [soru('teslim-sekli', 'Teslim şekli', 'secim', { secenekler: ['EXW', 'DAP'] }), soru('odeme', 'Ödeme şartı', 'metin')] },
      { anahtar: 'teknik', sorular: [soru('isil-islem', 'Isıl işlem isteniyor', 'evet-hayir')] }, { anahtar: 'kalite', sorular: [] }, { anahtar: 'lojistik', sorular: [] },
    ] } },
    { tur: 'on-teknik', surum: 1, guncelleyen: null, guncelleme: null, icerik: { esik: null, bolumler: ['geometri', 'tezgah', 'malzeme', 'fason', 'kalite', 'takim'].map((anahtar) => ({ anahtar, sorular: anahtar === 'tezgah' ? [soru('tezgah-uygun', 'Uygun tezgah var mı?', 'durum')] : [] })) } },
    { tur: 'go-no-go', surum: 1, guncelleyen: null, guncelleme: null, icerik: { esik: '3.5', bolumler: ['stratejik', 'teknik', 'ticari', 'risk'].map((anahtar) => ({ anahtar, sorular: anahtar === 'risk' ? [soru('termin-riski', 'Termin riski', 'puan', { agirlik: 2 })] : [] })) } },
  ],
} satisfies FormSablonlariCevabi;
export const LISTE = { satirlar: [RFQ], toplam: 1, sayfa: 1, sayfaBoyu: 50 } satisfies RfqListesiCevabi;
export const FIRMALAR = { firmalar: [{ id: 7, kod: 'M-7', ad: 'Deneme Musteri A', tur: 'musteri', paraBirimi: 'TRY', vadeGunu: 30 }] } satisfies FirmaSecimCevabi;
export const BIRIMLER = { birimler: [{ kod: 'adet', logo: 'ADET' }, { kod: 'kg', logo: 'KG' }] } satisfies BirimSecenekleriCevabi;

export const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
export interface Istek { yontem: string; yol: string; govde: unknown }
export type Ozel = (yontem: string, yol: string, govde: unknown) => Response | undefined;
export function sunucuKur(kullanici: Kullanici, ozel: Ozel = () => undefined) {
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
export function ac(adres: string) {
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
export const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');
export async function musteriSec() {
  const kutu = await screen.findByRole('combobox', { name: /^Müşteri/ });
  fireEvent.focus(kutu);
  fireEvent.change(kutu, { target: { value: 'Deneme' } });
  fireEvent.click(await screen.findByRole('option', { name: /Deneme Musteri A/ }));
}
