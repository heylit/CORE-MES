import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { cihaziBagla, cihazKimligi, eskiMakineBaginiSil } from './cihaz-bagi.ts';
import { KART_BOSLUGU_MS, KART_GECERLI_MS, KartIstePenceresi, dokunmaIsle, kartGerekir } from './KisiGuvencesi.tsx';
import { YerSecimi, type YerIstasyonu } from './YerSecimi.tsx';
import { seritGerekir } from './BenimIslerim.tsx';
import type { IslerimSatiri } from '../../../../../../arkon/web/src/data/islerim.ts';
import type { Kullanici } from '../../../../ortak/veri/oturum.ts';

// 3392 a: ortak cihazın istasyonu, kişi güvencesi ve Benim işlerim şeridi. Değerler uydurmadır (ORN-).
const dinleyiciler: ((k: Kullanici) => void)[] = [];
vi.mock('../../../../ortak/veri/kart-degistir.ts', () => ({
  kartOkununca: (f: (k: Kullanici) => void) => { dinleyiciler.push(f); return () => { dinleyiciler.splice(dinleyiciler.indexOf(f), 1); }; },
}));
afterEach(() => { cleanup(); localStorage.clear(); dinleyiciler.length = 0; });

describe('cihazın istasyonu', () => {
  it('istasyon cihazda saklanır; cihaz kimliği bir kez üretilir', () => {
    cihaziBagla('ORN-TORNA-1');
    expect(JSON.parse(localStorage.getItem('arkon:station')!)).toBe('ORN-TORNA-1');
    const k = cihazKimligi();
    expect(k).toMatch(/^[0-9a-f-]{36}$/);
    expect(cihazKimligi()).toBe(k);
  });
  it('5172: eski sürümün makine bağı silinir, istasyon kalır', () => {
    localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1'));
    localStorage.setItem('arkon:machine', JSON.stringify('ORN-M02'));
    eskiMakineBaginiSil();
    expect(localStorage.getItem('arkon:machine')).toBeNull();
    expect(JSON.parse(localStorage.getItem('arkon:station')!)).toBe('ORN-TORNA-1');
  });
});

describe('kişi güvencesi (3392 a madde 7)', () => {
  const t0 = 1_000_000_000;
  it('bitir her seferinde kart ister; öbürleri yalnız ekran boş kaldıysa', () => {
    const d = { bosKaldi: false, sonKart: 0 };
    expect(kartGerekir('finish', d, t0)).toBe(true);
    expect(kartGerekir('start', d, t0)).toBe(false);
    expect(kartGerekir('scrap', { ...d, bosKaldi: true }, t0)).toBe(true);
  });
  it('kart okutulduktan sonraki kısa süre aynı niyettir; sonra yine sorulur', () => {
    const d = { bosKaldi: false, sonKart: t0 };
    expect(kartGerekir('finish', d, t0 + KART_GECERLI_MS - 1)).toBe(false);
    expect(kartGerekir('finish', d, t0 + KART_GECERLI_MS)).toBe(true);
  });
  it('20 dk boşluktan sonraki dokunuş "boş kaldı" der; arada başka yere dokunmak bunu silmez', () => {
    let d = { bosKaldi: false, sonKart: 0, sonDokunma: t0 };
    d = dokunmaIsle(d, t0 + KART_BOSLUGU_MS - 1);
    expect(d.bosKaldi).toBe(false);
    d = dokunmaIsle(d, d.sonDokunma + KART_BOSLUGU_MS);
    expect(d.bosKaldi).toBe(true);
    d = dokunmaIsle(d, d.sonDokunma + 1000);
    expect(d.bosKaldi).toBe(true);
  });
  it('aynı kişinin kartı devam ettirir, başka kişinin kartı pencereyi kapatır; Vazgeç kayıt yapmaz', () => {
    const devam = vi.fn(); const kapat = vi.fn();
    render(<KartIstePenceresi eylem="finish" kisiId={7} kisiAdi="ORN Operatör" devam={devam} kapat={kapat} />);
    expect(screen.getByText('İşi bitir için kartını okut')).toBeTruthy();
    act(() => { for (const f of [...dinleyiciler]) f({ id: 8 } as Kullanici); });
    expect(devam).not.toHaveBeenCalled();
    expect(kapat).toHaveBeenCalledTimes(1);
    act(() => { for (const f of [...dinleyiciler]) f({ id: 7 } as Kullanici); });
    expect(devam).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole('button', { name: /Vazgeç/ }).at(-1)!);
    expect(kapat).toHaveBeenCalledTimes(2);
  });
});

const ISTASYONLAR: YerIstasyonu[] = [
  { id: 'ORN-TORNA-1', ad: 'Torna', merkez: 'Talaşlı', makineSayisi: 2 },
  { id: 'ORN-KALITE', ad: 'Kalite', merkez: 'Kalite', makineSayisi: 0 },
];

describe('cihazın istasyonu penceresi', () => {
  it('yalnız istasyon seçilir; makine sorulmaz, seçilmeden Kaydet pasiftir', () => {
    const f = vi.fn();
    render(<YerSecimi istasyonlar={ISTASYONLAR} istasyon="" bagla={f} kapat={() => undefined} />);
    const kaydet = () => screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet().disabled).toBe(true);
    expect(screen.queryByRole('radiogroup', { name: 'Makine' })).toBeNull();
    expect(screen.getByRole('radio', { name: /ORN-TORNA-1/ }).textContent).toContain('2 makine');
    fireEvent.click(screen.getByRole('radio', { name: /ORN-TORNA-1/ }));
    fireEvent.click(kaydet());
    expect(f).toHaveBeenCalledWith('ORN-TORNA-1');
  });
});

describe('Benim işlerim (3392 a madde 6)', () => {
  const sat = (emirId: number, istasyon: string): IslerimSatiri => ({ emirId, emirNo: `ORN-E-${String(emirId)}`, isEmriId: null, opNo: 10, istasyon, istasyonAd: '', mc: 'ORN-M01', makineAd: null, giris: '2026-11-17T08:00:00Z' });
  const ortam = { istasyon: 'ORN-TORNA-1', ekrandaki: { emirId: 1, isEmriId: null }, gecilebilir: [] };
  it('tek iş ekrandaysa şerit çizilmez; iki iş ya da ekranda olmayan iş varsa çizilir', () => {
    expect(seritGerekir([], ortam)).toBe(false);
    expect(seritGerekir([sat(1, 'ORN-TORNA-1')], ortam)).toBe(false);
    expect(seritGerekir([sat(2, 'ORN-TORNA-1')], ortam)).toBe(true);
    expect(seritGerekir([sat(1, 'ORN-TORNA-1'), sat(3, 'ORN-FREZE-1')], ortam)).toBe(true);
  });
});
