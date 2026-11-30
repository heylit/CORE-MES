import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { OKUYUCU, YAZAR, KARARCI, DEGERLENDIRME, KARAR_BEKLEYEN, json, sunucuKur, ac, yazmalar } from './test-ortak.tsx';

// Teklif sekmesi (dilim 4a).

// Testte PDF yerleşik yazı tipiyle basılır (tarayıcıda uygulamayla gelen TTF indirilir).
vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3829 Satış RFQ', () => {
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
});
