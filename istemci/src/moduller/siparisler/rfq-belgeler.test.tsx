import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { RfqAyrintisi, RfqBelgeleriCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { OKUYUCU, YAZAR, DEGERLENDIRICI, KARAR_BEKLEYEN, json, sunucuKur, ac, yazmalar } from './test-ortak.tsx';

// RFQ sekmesindeki Belgeler kartı (dilim 4b).

// Testte PDF yerleşik yazı tipiyle basılır (tarayıcıda uygulamayla gelen TTF indirilir).
vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3829 Satış RFQ', () => {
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
