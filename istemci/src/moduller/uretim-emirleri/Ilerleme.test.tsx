import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { EmirTamamlamaCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { EmirAyrintiCevabi, EmirIlerlemesi, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmirAyrintisi } from './EmirAyrintisi.tsx';
import { receteIlerlemesi } from './gorunum.ts';
import { OKUYUCU, TERMINALCI, ac, json, sunucuKur } from './test-ortak.tsx';

const EMIR = {
  id: 4, emirNo: 'EM-4', parcaNo: 'DNM-002', parcaAd: 'Deneme flanş', adet: 10, istasyon: null, durum: 'basladi', acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2026-10-06T08:00:00+00:00', baslama: '2026-10-06T09:00:00+00:00', bitis: null, iptal: null, saglamAdet: null, malzemeNo: 502,
} satisfies IzlemeEmri;
const ILERLEME: EmirIlerlemesi = {
  esas: 'adet', rota: 66,
  adimlar: [
    { opNo: 10, ad: 'Tornalama', dal: null, durum: 'tamam', hedef: 10, yapilan: 9, yuzde: 100 },
    { opNo: 20, ad: 'Frezeleme', dal: 'K1', durum: 'calisiyor', hedef: 9, yapilan: 3, yuzde: 33 },
  ],
};
const TAMAMLAMA: EmirTamamlamaCevabi = {
  emir: { id: 4, emirNo: 'EM-4', durum: 'basladi', adet: 10, malzemeId: 502, malzemeAd: null }, cikti: { girilen: '0', kalan: '10' }, engel: null,
  bilesenler: [
    { malzemeId: 601, malzemeAd: 'Deneme çubuk', hizmet: false, brut: '4', verilen: '3', kalan: '1', mevcut: '9', eksik: '0' },
    { malzemeId: 602, malzemeAd: 'Deneme vida', hizmet: false, brut: '40', verilen: '10', kalan: '30', mevcut: '90', eksik: '0' },
    { malzemeId: 603, malzemeAd: 'Deneme kaplama', hizmet: true, brut: '1', verilen: '0', kalan: '1', mevcut: '0', eksik: '0' },
  ],
};
const ekran = [{ yol: '/uretim-emirleri/:id', ekran: EmirAyrintisi }];
const yollar = (ilerleme: EmirIlerlemesi | null) => ({
  'GET /uretim-emirleri/4': () => json(200, { emir: EMIR, kayitlar: [], ilerleme } satisfies EmirAyrintiCevabi),
  'GET /stok/uretim-emirleri/4/tamamlama': () => json(200, TAMAMLAMA),
  'GET /stok/uretim-emirleri/4/refakat-partileri': () => json(200, { partiler: [] }),
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
// Not kod parçalarına bölünür (kodlar ayrı öğede); metin bütün olarak aranır.
const notu = (metin: string) => (_: string, el: Element | null) => el?.classList.contains('tc-emir-ikame') === true && el.textContent === metin;

describe('receteIlerlemesi (1944)', () => {
  it('bileşen başına verilen / brüt, aşağı yuvarlanır ve 100 ile sınırlı; emrin yüzdesi ortalama; hizmet ve sıfır ihtiyaç sayılmaz', () => {
    const r = receteIlerlemesi({ bilesenler: [...TAMAMLAMA.bilesenler, { ...TAMAMLAMA.bilesenler[0]!, malzemeId: 604, brut: '2', verilen: '3' }, { ...TAMAMLAMA.bilesenler[0]!, malzemeId: 605, brut: '0' }] });
    expect(r.bilesenler.map((b) => [b.malzemeId, b.yuzde])).toEqual([[601, 75], [602, 25], [604, 100]]);
    expect(r.yuzde).toBe(66);
  });

  it('3437: ikame edilen bileşen ikameyi taşır, ikamesiz ve eski (alansız) cevapta null', () => {
    const r = receteIlerlemesi({ bilesenler: [{ ...TAMAMLAMA.bilesenler[0]!, ikame: { kod: 'ORN-HM-001-A1', istenenKod: 'ORN-HM-001' } }, { ...TAMAMLAMA.bilesenler[1]!, ikame: null }, TAMAMLAMA.bilesenler[0]!] });
    expect(r.bilesenler.map((b) => b.ikame)).toEqual([{ kod: 'ORN-HM-001-A1', istenenKod: 'ORN-HM-001' }, null, null]);
  });

  it('sayılacak bileşen yoksa yüzde yoktur (sıfır uydurulmaz)', () => {
    expect(receteIlerlemesi({ bilesenler: [] }).yuzde).toBeNull();
  });
});

// Rota ve adım ilerlemesi iş emirleri tablosunun kendisidir; bölüm yalnız tabloyu okuyamayana (terminal yetkisi) çizilir, reçete yüzdesi Malzeme sekmesindedir.
describe('Emir ayrıntısında ilerleme (1944, 5660)', () => {
  const STOKCU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.stok'] } as typeof OKUYUCU;
  const STOKLU_OPERATOR = { ...TERMINALCI, islemler: [...TERMINALCI.islemler, 'sayfa.stok'] } as typeof OKUYUCU;
  it('iş emirlerini okuyamayan rota, adım ve reçete yüzdesini görür', async () => {
    sunucuKur(STOKLU_OPERATOR, yollar(ILERLEME));
    ac(ekran, '/uretim-emirleri/4');
    const bolum = await screen.findByRole('region', { name: 'İlerleme' });
    expect(within(bolum).getByLabelText('Rota yüzde 66')).toBeTruthy();
    expect(await within(bolum).findByLabelText('Reçete yüzde 50')).toBeTruthy();
    const adimlar = within(bolum).getByRole('table', { name: 'Adım ilerlemesi' });
    expect(within(adimlar).getByText('9 / 10')).toBeTruthy();
    expect(within(adimlar).getByLabelText('OP 20 yüzde 33')).toBeTruthy();
    expect(within(adimlar).getByText('(K1)')).toBeTruthy();
    expect(within(bolum).getByText(/adım yüzdelerinin ortalaması/)).toBeTruthy();
    expect(within(within(bolum).getByRole('table', { name: 'Reçete ilerlemesi' })).queryByText('Deneme kaplama')).toBeNull();
  });

  it('3437: Malzeme sekmesinde yalnız reçete yüzdesi; alternatifle ikame edilen malzemenin notu görünür', async () => {
    const ikameli = { ...TAMAMLAMA, bilesenler: [{ ...TAMAMLAMA.bilesenler[0]!, ikame: { kod: 'ORN-HM-001-A1', istenenKod: 'ORN-HM-001' } }, TAMAMLAMA.bilesenler[1]!] };
    sunucuKur(STOKCU, { ...yollar(ILERLEME), 'GET /stok/uretim-emirleri/4/tamamlama': () => json(200, ikameli) });
    ac(ekran, '/uretim-emirleri/4?sekme=malzeme');
    const tablo = await screen.findByRole('table', { name: 'Reçete ilerlemesi' });
    expect(within(tablo).getByText(notu('Alternatif: ORN-HM-001-A1 (istenen ORN-HM-001)'))).toBeTruthy();
    expect(tablo.querySelectorAll('.tc-emir-ikame')).toHaveLength(1);
    expect(tablo.querySelectorAll('.tc-emir-ikame-kod')).toHaveLength(2);
    expect(screen.queryByLabelText(/^Rota yüzde/, { selector: '.tc-emir-ilerleme-cubuk progress' })).toBeNull();
  });

  it('stok okuması olmayana reçete satırı çizilmez ve stok ucu sorulmaz; adımsız emirde bölüm yoktur', async () => {
    const istekler = sunucuKur(TERMINALCI, yollar(ILERLEME));
    ac(ekran, '/uretim-emirleri/4');
    const bolum = await screen.findByRole('region', { name: 'İlerleme' });
    expect(within(bolum).queryByText('Reçete')).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/stok/'))).toBe(false);
    cleanup();
    sunucuKur(TERMINALCI, yollar(null));
    ac(ekran, '/uretim-emirleri/4');
    expect(await screen.findByText('EM-4')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'İlerleme' })).toBeNull();
  });

  it('refakat kartları (2907) "Malzeme" sekmesindedir; iş emirlerini okuyan ilerlemeyi ikinci kez görmez', async () => {
    sunucuKur(STOKCU, yollar(ILERLEME));
    ac(ekran, '/uretim-emirleri/4');
    await screen.findByRole('region', { name: 'İş emirleri' });
    expect(screen.queryByRole('region', { name: 'İlerleme' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Malzeme refakat kartları' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Malzeme' }));
    expect(await screen.findByRole('region', { name: 'Malzeme refakat kartları' })).toBeTruthy();
  });
});
