import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { StatuluKarsilastirmaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { csvSatirlari } from '../../ortak/veri/csv-test-ortak.ts';
import type { KarsilastirmaSatiri } from './karsilastirma.ts';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4967 RT-1: Sahipsiz statülü stok sayfasındaki "Depo ve emir karşılaştırması" bölümü. Veriler uydurmadır.
const AD = 'Depo ve emir karşılaştırması';
const satir = (anahtar: string, ek: Partial<KarsilastirmaSatiri> = {}): KarsilastirmaSatiri => ({
  anahtar, malzemeId: 12, malzemeKod: 'ORN-HM-1', malzemeAd: `Deneme ${anahtar}`, birim: 'adet', urunKod: 'ORN-MM-1', opNo: 10, statuler: ['OP 10 Tornalama'],
  depoda: '6.000', emirlere: '7.000', fark: '-1.000', sahipsiz: '0.000', kararBekleyen: '0.000', elleVerilen: null, neden: null, emirler: [{ id: 61, no: 'ORN-61', miktar: '7.000' }], kaynakEmir: null, sonHareket: null, ...ek,
});
const CEVAP: StatuluKarsilastirmaCevabi = {
  emirGorunur: true,
  satirlar: [
    satir('eksik', { kararBekleyen: '2.000', kaynakEmir: { id: 60, no: 'ORN-60' }, sonHareket: '2026-11-08T09:30:00.000Z' }),
    satir('fazla', { opNo: 20, statuler: [], depoda: '9.500', emirlere: '7.000', fark: '2.500' }),
    satir('esit', { fark: '0.000', depoda: '5.000', elleVerilen: '2.000', birim: 'kg' }),
    satir('bilinmez', { emirlere: null, fark: null, neden: 'rotada-yok', emirler: [] }),
  ],
};
const kur = (karsilastirma: () => Response) => sunucuKur(OKUYUCU, {
  'GET /stok/sahipsiz-statulu': () => json(200, { satirlar: [] }), 'GET /stok/statuler': () => json(200, { statuler: [] }), 'GET /stok/artan-parcalar': () => json(200, { satirlar: [], devirler: [] }), 'GET /stok/statulu-karsilastirma': karsilastirma,
});
const satirlari = (t: HTMLElement) => [...t.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')].map((h) => h.textContent));

describe('Depo ve emir karşılaştırması (4967 RT-1)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

  it('yalnız farkı olanlarla açılır; bilinmeyen gizlenmez, gizlenen sayısı yazılır; Hepsi bütün satırları gösterir', async () => {
    kur(() => json(200, CEVAP));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    const tablo = () => screen.getByRole('table', { name: AD });
    await screen.findByRole('table', { name: AD });
    expect(satirlari(tablo())).toHaveLength(3);
    expect(tablo().textContent).not.toContain('Deneme esit');
    expect(screen.getByText('Farkı olmayan 1 satır gizli.')).toBeTruthy();
    const gorunumler = screen.getByRole('group', { name: `${AD} görünümleri` });
    fireEvent.click(within(gorunumler).getByRole('button', { name: /^Hepsi/ }));
    expect(satirlari(tablo())).toHaveLength(4);
    expect(satirlari(tablo())[2]?.slice(2, 5)).toEqual(['0', '52 kg elle verildi', '7']);
    expect(screen.queryByText(/satır gizli/)).toBeNull();
  });

  it('fark işaretiyle, karar bekleyen ve bilinmezlik nedeni hücresinde yazar; emirler ve malzeme bağlantıdır', async () => {
    kur(() => json(200, CEVAP));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    const [eksik, fazla, bilinmez] = satirlari(await screen.findByRole('table', { name: AD }));
    expect(eksik?.slice(0, 7)).toEqual(['Deneme eksikORN-HM-1', 'OP 10 TornalamaORN-MM-1 için', '-1', '62 karar bekliyor', '7', 'adet', '7: ORN-61']);
    expect(eksik?.[8]).toBe('ORN-60');
    expect(fazla?.slice(1, 5)).toEqual(['OP 20 çıktısıORN-MM-1 için', '+2,5', '9,5', '7']);
    expect([bilinmez?.[2], ...(bilinmez?.slice(4, 7) ?? [])]).toEqual(['—', '—Adım rotada yok', 'adet', '—']);
    expect(screen.getAllByRole('link', { name: 'ORN-61' })[0]?.getAttribute('href')).toBe('/uretim-emirleri/61');
    expect(screen.getByRole('link', { name: 'Deneme eksik' }).getAttribute('href')).toBe('/stok/malzemeler/12');
  });

  it('5265: CSV fark, depo ve emir miktarını ondalık virgülle yazar; bilinmeyen boş kalır', async () => {
    kur(() => json(200, { emirGorunur: true, satirlar: [satir('kesirli', { depoda: '12.500', emirlere: '10.250', fark: '2.250' }), satir('bilinmez', { depoda: '1.500', emirlere: null, fark: null, neden: 'rotada-yok', emirler: [] })] }));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    const tablo = await screen.findByRole('table', { name: AD });
    const satirlar = await csvSatirlari('stok-statulu-karsilastirma', tablo.closest('section') as HTMLElement);
    expect(satirlar[0]?.split(';').slice(2, 5)).toEqual(['"2,25"', '"12,5"', '"10,25"']);
    expect(satirlar[1]?.split(';').slice(2, 5)).toEqual(['""', '"1,5"', '""']);
  });

  it('emir okuma yetkisi yoksa nedeni yazar ve bütün satırlar görünür', async () => {
    kur(() => json(200, { emirGorunur: false, satirlar: CEVAP.satirlar.slice(0, 2).map((s) => ({ ...s, emirlere: null, fark: null, emirler: [], kaynakEmir: null })) }));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    expect(await screen.findByText(/Üretim emirlerine erişiminiz yok/)).toBeTruthy();
    expect(satirlari(screen.getByRole('table', { name: AD }))).toHaveLength(2);
  });

  it('hepsi eşitse "fark yok" der; hiç satır yoksa boş olduğunu söyler', async () => {
    kur(() => json(200, { emirGorunur: true, satirlar: [CEVAP.satirlar[2]!] }));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    expect(await screen.findByText('Depo ile emirler arasında fark yok.')).toBeTruthy();
    cleanup();
    kur(() => json(200, { emirGorunur: true, satirlar: [] }));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    expect(await screen.findByText('Statüde stok ve süreçte bekleyen parça yok.')).toBeTruthy();
  });

  it('bölümün hatası sahipsiz listeyi etkilemez, yeniden denenir; 403 yetki iletisidir ve yeniden dene çıkmaz', async () => {
    let bozuk = true;
    kur(() => (bozuk ? json(500, { kod: 'SUNUCU', mesaj: 'Karşılaştırma okunamadı.' }) : json(200, CEVAP)));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    expect(await screen.findByText('Karşılaştırma okunamadı.')).toBeTruthy();
    expect(await screen.findByText('Sahipsiz statülü stok yok')).toBeTruthy();
    bozuk = false;
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    await screen.findByRole('table', { name: AD });
    cleanup();
    kur(() => json(403, { kod: 'YETKI_YOK', mesaj: 'Yetkiniz yok.' }));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    expect(await screen.findByText('Stok verisine erişiminiz yok.')).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Yeniden dene' })).toBeNull(); });
  });
});

describe('Karşılaştırma sıralaması', () => {
  it('fark büyüklüğüyle, tarih zamanla, miktar sayıyla sıralanır; boş değer her yönde sondadır; üçüncü basış sunucunun sırasını getirir', async () => {
    kur(() => json(200, {
      emirGorunur: true,
      satirlar: [
        satir('a', { fark: '1.000', depoda: '950.000', sonHareket: '2026-11-02T00:00:00.000Z' }), satir('b', { fark: null, depoda: '12.500' }),
        satir('c', { fark: '-10.000', depoda: '1250.000', sonHareket: '2026-11-05T00:00:00.000Z' }),
      ],
    }));
    ac('/stok/malzemeler?gorunum=sahipsiz');
    const tablo = await screen.findByRole('table', { name: AD });
    const sira = () => [...tablo.querySelectorAll('tbody tr[data-satir]')].map((t) => t.getAttribute('data-satir'));
    const bas = (sutun: string) => { fireEvent.click(tablo.querySelector(`[data-sutun="${sutun}"] .tc-tablo-sirala`)!); return sira(); };
    expect(sira()).toEqual(['a', 'b', 'c']);
    expect(bas('fark')).toEqual(['a', 'c', 'b']);
    expect(bas('fark')).toEqual(['c', 'a', 'b']);
    expect(bas('fark')).toEqual(['a', 'b', 'c']);
    expect(bas('sonHareket')).toEqual(['a', 'c', 'b']);
    expect(bas('depoda')).toEqual(['b', 'a', 'c']);
  });
});
