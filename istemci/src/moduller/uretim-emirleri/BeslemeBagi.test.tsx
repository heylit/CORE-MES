import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import type { AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BeslemeBagi } from './BeslemeBagi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const EMIR: AdimliEmirAyrintisi = {
  id: 5, emirNo: 'ORN-EMR-5', urun: { id: 501, kod: 'ORN-MAMUL-1', ad: 'Deneme mil' }, adet: 10, oncelik: 2, baslangic: null, teslim: '2026-11-10', durum: 'planli', arsiv: false,
  kaynakRotaRevizyonId: 1, adimSayisi: 2, tamamAdim: 0, siradaki: null, aciklama: null, acilma: '2026-10-06T08:00:00+00:00', surum: 4, eski: null, isEmirleri: [],
  besleme: null, altParcaEmirleri: [],
};
const Ekran = () => <BeslemeBagi emirId={5} />;
const kur = (emir: AdimliEmirAyrintisi) => sunucuKur(OKUYUCU, { 'GET /adimli-emirler/5': () => json(200, { emir }) });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4309 D2b T9: seviyede patlatılan emrin künyesinde besleme bağı.
describe('4309 besleme bağı künyesi', () => {
  it('ana emirde "Alt parça emirleri" dal adıyla, iptal edilen işaretli; bağlantı alt emrin sayfasına', async () => {
    kur({ ...EMIR, altParcaEmirleri: [{ id: 70, emirNo: 'ORN-UE-70', durum: 'planli', dugum: '0.1.1' }, { id: 71, emirNo: 'ORN-UE-71', durum: 'iptal', dugum: '0.2.1' }] });
    ac([{ yol: '/e', ekran: Ekran }], '/e');
    const dt = await screen.findByText('Alt parça emirleri');
    const dd = dt.nextElementSibling as HTMLElement;
    expect(dd.textContent).toBe('ORN-UE-70 K1.1, ORN-UE-71 K2.1, iptal');
    expect(screen.getByRole('link', { name: 'ORN-UE-70' }).getAttribute('href')).toBe('/uretim-emirleri/70');
    expect(screen.queryByText('Beslediği emir')).toBeNull();
  });

  it('alt parça emrinde "Beslediği emir" no ve dalla; beslenen emir silinmişse düğüm iz olarak kalır', async () => {
    kur({ ...EMIR, besleme: { emir: { id: 62, emirNo: 'ORN-UE-62' }, dugum: '0.1.1' } });
    ac([{ yol: '/e', ekran: Ekran }], '/e');
    const dt = await screen.findByText('Beslediği emir');
    expect((dt.nextElementSibling as HTMLElement).textContent).toBe('ORN-UE-62 K1.1');
    expect(screen.getByRole('link', { name: 'ORN-UE-62' }).getAttribute('href')).toBe('/uretim-emirleri/62');
    cleanup();
    kur({ ...EMIR, besleme: { emir: null, dugum: '0.2' } });
    ac([{ yol: '/e', ekran: Ekran }], '/e');
    expect(((await screen.findByText('Beslediği emir')).nextElementSibling as HTMLElement).textContent).toBe('Silinmiş emir K2');
  });

  it('bağsız emirde künye satırı yoktur', async () => {
    const istekler = kur(EMIR);
    ac([{ yol: '/e', ekran: Ekran }], '/e');
    await waitFor(() => expect(istekler.some((i) => i.yol === '/adimli-emirler/5')).toBe(true));
    await new Promise((coz) => setTimeout(coz, 20));
    expect(screen.queryByText('Alt parça emirleri')).toBeNull();
    expect(screen.queryByText('Beslediği emir')).toBeNull();
  });
});
