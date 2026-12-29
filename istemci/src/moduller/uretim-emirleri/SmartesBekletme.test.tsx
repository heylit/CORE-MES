import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { SmartesAdimRozeti, SmartesEmirBasligi, SmartesEmirHucresi, type SmartesAdimBilgisi, type SmartesEmirBilgisi } from './SmartesRozeti.tsx';
import { OKUYUCU, ac, sunucuKur } from './test-ortak.tsx';

// 5410: beklemedeki emrin SmartES rozeti ve menüsü. Veriler uydurmadır.
const GONDEREN = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.emir-ac' as const] };
const PASIF = 'Emir beklemede; bekletme kalkınca açılır';
const GITMEZ = 'Emir beklemede; bekletme kalkınca gönderin';
const adim = (opNo: number, ek: Partial<SmartesAdimBilgisi>): SmartesAdimBilgisi =>
  ({ isEmriId: opNo, opNo, ad: 'Torna', durum: null, gonderilmez: null, smartesNo: null, neden: null, beklemede: true, yazilamayan: null, ...ek });
const emir = (a: SmartesAdimBilgisi): SmartesEmirBilgisi => ({ emirId: 1, devreye: null, adimlar: [a],
  toplam: { durum: a.durum, gonderilmez: a.gonderilmez, gonderilen: 0, toplam: a.durum === null ? 0 : 1, opNo: a.durum === null ? null : a.opNo, neden: a.neden } });
const goster = (a: SmartesAdimBilgisi) => {
  sunucuKur(GONDEREN, {});
  ac([{ yol: '/deneme', ekran: () => (
    <>
      <div data-testid="liste"><SmartesEmirHucresi bilgi={emir(a)} hata={false} /></div>
      <div data-testid="baslik"><SmartesEmirBasligi bilgi={emir(a)} hata={false} /></div>
      <div data-testid="adim"><SmartesAdimRozeti adim={a} hata={false} emirId={1} /></div>
    </>
  ) }], '/deneme');
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('5410 beklemedeki emrin SmartES rozeti', () => {
  it('gitmemiş adım: listede "Beklemede", adımda ne yapılacağı yazar', async () => {
    goster(adim(10, { gonderilmez: 'beklemede', neden: GITMEZ }));
    const l = await screen.findByTestId('liste');
    expect(within(l).getByText('Beklemede').getAttribute('title')).toBe('Emir beklemede: başlamamış adım SmartES\'e gönderilmez');
    expect(within(screen.getByTestId('adim')).getByText(GITMEZ)).toBeTruthy();
  });

  it('pasife alınmış adım: nedeni üç yerde görünür; menüde gönderme nedeniyle kapalıdır', async () => {
    goster(adim(10, { durum: 'pasif', smartesNo: 'EM-1-10', neden: PASIF }));
    for (const yer of ['liste', 'baslik', 'adim']) expect(within(await screen.findByTestId(yer)).getAllByText(new RegExp(PASIF)).length).toBeGreaterThan(0);
    fireEvent.click(await within(screen.getByTestId('adim')).findByRole('button', { name: 'OP 10 SmartES işlemleri' }));
    const oge = await screen.findByRole('menuitem', { name: /SmartES'te yeniden aç/ });
    expect(oge.textContent).toMatch(/Emir beklemede/);
    expect(oge.getAttribute('aria-disabled') === 'true' || (oge as HTMLButtonElement).disabled).toBe(true);
  });

  it('açık kalan adım nedenini söyler; beklemede olmayan pasif iş yeniden açılabilir', async () => {
    goster(adim(10, { durum: 'acik-kaldi', smartesNo: 'EM-1-10', neden: 'Emir beklemede; iş SmartES\'te açık, başlatılabilir' }));
    expect(within(await screen.findByTestId('baslik')).getByText(/başlatılabilir/)).toBeTruthy();
    cleanup();
    const { beklemede: _b, ...serbest } = adim(10, { durum: 'pasif', smartesNo: 'EM-1-10' });
    goster(serbest);
    fireEvent.click(await within(await screen.findByTestId('adim')).findByRole('button', { name: 'OP 10 SmartES işlemleri' }));
    const oge = await screen.findByRole('menuitem', { name: /SmartES'te yeniden aç/ });
    expect(oge.getAttribute('aria-disabled') === 'true' || (oge as HTMLButtonElement).disabled).toBe(false);
  });

  it('beklerken değişen iş: başlık işin SmartES\'te pasif olduğunu ve gönderilmesi gerektiğini yazar', async () => {
    const { beklemede: _b, ...serbest } = adim(10, { durum: 'degisti', smartesNo: 'EM-1-10', neden: 'Adet 40 → 50; bekletmede pasife alındı, gönderince açılır' });
    goster(serbest);
    expect(within(await screen.findByTestId('baslik')).getByText(/bekletmede pasife alındı, gönderince açılır/)).toBeTruthy();
  });
});
