import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { OeeCevabi, OeeOlcusu } from '#paylasilan/sozlesme/oee.ts';
import { Oee, donemiUnut } from './Oee.tsx';
import { rotalar } from './rotalar.tsx';
import { IKINCI_MENU_TANIMLARI } from '../../ortak/rota/ikinci-menu.ts';
import { enZayifHalka, isiTonu, makineSatirlari, makineSiralamasi, SIRA_DEGERLERI, siralamaBasligi } from './gorunum.ts';
import { sutunaGoreSirala } from '../../ortak/arayuz/izgara-listesi.ts';

// 4084: OEE tek sayfa. Her test bir ekran kuralını tutar; kural bozulunca kırılır (DEVIR.md bozma denemesi).
const olcu = (o: Partial<OeeOlcusu> = {}): OeeOlcusu => ({
  planliDk: 480, takvimDk: 2880, calismaDk: 420, standartDk: 384, saglam: 98, hurda: 2, red: 0, kararBekleyen: 0, suresizSaglam: 0,
  vardiyaDisi: { calismaDk: 0, standartDk: 0, saglam: 0, hurda: 0, red: 0 },
  kullanilabilirlik: 0.875, veriEksik: false, performans: 0.9329, kalite: 0.98, oee: 0.8, teep: 0.1333, kisiPayi: 0.333,
  makineMaliyeti: null, iscilikMaliyeti: null, birimMaliyet: null, ...o,
});
const cevap = (): OeeCevabi => ({
  pencere: { baslangic: '2099-10-04T21:00:00.000Z', bitis: '2099-10-06T21:00:00.000Z' },
  maliyetGorunur: false,
  tesis: olcu({ kullanilabilirlik: 0.7, performans: 0.9, kalite: 0.98, oee: 0.6174 }),
  // Grup başlığı sunucunun toplamıdır: makinelerin ortalaması (%70) değil, %66 yazmalı.
  isMerkezleri: [
    { id: 1, kod: 'IM-A', ad: 'Torna', ...olcu({ oee: 0.66 }) },
    { id: 5, kod: 'IM-B', ad: 'Freze', ...olcu({ oee: 0.9 }) },
  ],
  istasyonlar: [
    { id: 2, kod: 'IS-A', ad: 'Torna hattı', isMerkeziId: 1, ...olcu({ oee: 0.66 }) },
    { id: 6, kod: 'IS-B', ad: 'Freze hattı', isMerkeziId: 5, ...olcu({ oee: 0.9 }) },
  ],
  makineler: [
    { id: 3, kod: 'M-1', ad: 'Torna 1', istasyonId: 2, isMerkeziId: 1, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.5, kullanilabilirlik: 0.55 }) },
    { id: 4, kod: 'M-2', ad: 'Torna 2', istasyonId: 2, isMerkeziId: 1, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.9 }) },
    { id: 7, kod: 'M-3', ad: 'Freze 1', istasyonId: 6, isMerkeziId: 5, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ oee: 0.7 }) },
    { id: 8, kod: 'M-4', ad: 'Freze 2', istasyonId: 6, isMerkeziId: 5, aktif: true, kaynak: 'terminal', veriBosluguDk: 0, duruslar: { nedenler: [], toplamDk: 0 }, vardiyaTanimli: true, standartAsildi: false, ...olcu({ veriEksik: true, oee: null, performans: null, teep: null }) },
  ],
});

function ciz(c: OeeCevabi) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(c), { status: 200 })));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={istemci}><Oee /></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); donemiUnut(); try { localStorage.clear(); } catch { /* tarayıcı deposu yok */ } });

describe('OEE tek sayfa (4084)', () => {
  it('tek bölüm: ikinci menüde tek madde ve tek rota; ayrı Makineler sayfası yok', () => {
    const maddeler = IKINCI_MENU_TANIMLARI.find((t) => t.kok === '/oee')!.gruplar.flatMap((g) => g.maddeler);
    expect(maddeler.map((m) => m.yol)).toEqual(['/oee']);
    expect(rotalar.map((r) => r.yol)).toEqual(['/oee']);
  });

  it('OE-22: vardiyası girilmemiş makine üstte koduyla, satırında ve grup başlığında yazar; ortalama kartında veri eksik sayılmaz', async () => {
    const c = cevap();
    Object.assign(c.makineler[2]!, { vardiyaTanimli: false, planliDk: null, oee: null, performans: null, kullanilabilirlik: null, teep: null });
    ciz(c);
    expect(await screen.findByText('Vardiyası girilmemiş, hesaba girmedi: M-3.')).toBeTruthy();
    const tablo = screen.getByRole('table', { name: 'Makineler' });
    expect(within(within(tablo).getByText('M-3').closest('tr')!).getByText('Vardiyası yok')).toBeTruthy();
    const baslik = within(tablo).getByText('IM-B Freze').closest('tr')!;
    expect(baslik.textContent).toContain('Vardiyası yok: 1');
    expect(baslik.textContent).toContain('Veri eksik: 1');
    expect(within(tablo).getByText('IM-A Torna').closest('tr')!.textContent).not.toContain('Vardiyası yok');
  });

  it('OE-22: hepsi vardiyasızsa üst kartlarda adet ve süre sıfır yazmaz; çok makinede ilk beşi ve kalanın sayısı yazılır', async () => {
    const c = cevap();
    c.makineler = Array.from({ length: 8 }, (_, i) => ({ ...c.makineler[0]!, id: 100 + i, kod: `ORN-M${String(i + 1)}`, vardiyaTanimli: false, planliDk: null, oee: null }));
    c.tesis = olcu({ planliDk: null, takvimDk: 0, calismaDk: 0, saglam: 0, hurda: 0, oee: null, kalite: null, performans: null, kullanilabilirlik: null, teep: null });
    ciz(c);
    expect(await screen.findByText('Vardiyası girilmemiş, hesaba girmedi: ORN-M1, ORN-M2, ORN-M3, ORN-M4, ORN-M5 ve 3 makine daha.')).toBeTruthy();
    expect(screen.queryByText(/^0 sağlam/)).toBeNull();
    expect(screen.queryByText(/0 makine-saat/)).toBeNull();
    expect(screen.getAllByText('Hesaba giren makine yok')).toHaveLength(5);
  });

  it('ısı haritası: oran hücresi %85 ve üstü iyi, %60-85 orta, %60 altı zayıf tonla boyanır; TEEP boyanmaz', async () => {
    ciz(cevap());
    const tablo = await screen.findByRole('table', { name: 'Makineler' });
    const hucre = (kod: string, metin: string) => within(within(tablo).getByText(kod).closest('tr')!).getAllByText(metin).find((e) => e.classList.contains('tc-oee-isi'));
    expect(hucre('M-1', '%50')?.dataset.ton).toBe('zayif');
    expect(hucre('M-3', '%70')?.dataset.ton).toBe('orta');
    expect(hucre('M-2', '%90')?.dataset.ton).toBe('iyi');
    expect(hucre('M-1', '%55')?.dataset.ton).toBe('zayif');
    const teep = within(within(tablo).getByText('M-2').closest('tr')!).getByText('%13,3');
    expect(teep.classList.contains('tc-oee-isi')).toBe(false);
  });

  it('tablo varsayılan iş merkezine göre gruplu; başlık sunucunun toplamını yazar, ortalama hesaplamaz', async () => {
    ciz(cevap());
    const tablo = await screen.findByRole('table', { name: 'Makineler' });
    const baslik = within(tablo).getByText('IM-A Torna', { selector: '.tc-oee-grup b' }).closest('tr')!;
    expect(baslik.classList.contains('tc-tablo-grup')).toBe(true);
    expect(within(baslik).getByText('%66')).toBeTruthy();
    expect(within(baslik).queryByText('%70')).toBeNull();
    // Torna makineleri Freze başlığından önce, kendi başlığının altında.
    const satirlar = [...tablo.querySelectorAll('tbody tr')].map((t) => t.textContent ?? '');
    const iA = satirlar.findIndex((t) => t.includes('IM-A Torna') && t.includes('A %'));
    const iB = satirlar.findIndex((t) => t.includes('IM-B Freze') && t.includes('A %'));
    const m1 = satirlar.findIndex((t) => t.includes('M-1'));
    expect(iA).toBeLessThan(m1);
    expect(m1).toBeLessThan(iB);
  });

  it('Grupla şeridi: İstasyon istasyon başlıklarıyla, Yok başlıksız düz liste çizer', async () => {
    ciz(cevap());
    const tablo = await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('tab', { name: 'İstasyon' }));
    expect(within(tablo).getByText('IS-A Torna hattı', { selector: '.tc-oee-grup b' })).toBeTruthy();
    expect(within(tablo).queryByText('IM-A Torna', { selector: '.tc-oee-grup b' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Yok' }));
    expect(tablo.querySelectorAll('tr.tc-tablo-grup')).toHaveLength(0);
    expect(within(tablo).getByText('M-4')).toBeTruthy();
  });

  it('gruplanan sütun çizilmez: iş merkezine göre İş merkezi, istasyona göre İstasyon sütunu yok; Yok seçiminde ikisi de var', async () => {
    ciz(cevap());
    const tablo = await screen.findByRole('table', { name: 'Makineler' });
    const basliklar = () => [...tablo.querySelectorAll('thead th')].map((t) => t.textContent ?? '');
    expect(basliklar().some((b) => b.includes('İş merkezi'))).toBe(false);
    expect(basliklar().some((b) => b.includes('İstasyon'))).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'İstasyon' }));
    expect(basliklar().some((b) => b.includes('İstasyon'))).toBe(false);
    expect(basliklar().some((b) => b.includes('İş merkezi'))).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Yok' }));
    expect(basliklar().some((b) => b.includes('İstasyon'))).toBe(true);
    expect(basliklar().some((b) => b.includes('İş merkezi'))).toBe(true);
  });

  it('istasyon başlığı sunucunun istasyon toplamını, makine sayısını ve verisi eksik sayısını yazar', async () => {
    const c = cevap();
    c.istasyonlar[1] = { ...c.istasyonlar[1]!, oee: 0.77 };
    ciz(c);
    await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('tab', { name: 'İstasyon' }));
    const baslik = within(screen.getByRole('table', { name: 'Makineler' })).getByText('IS-B Freze hattı', { selector: '.tc-oee-grup b' }).closest('tr')!;
    expect(within(baslik).getByText('%77')).toBeTruthy();
    expect(within(baslik).getByText('2 makine')).toBeTruthy();
    expect(within(baslik).getByText('Veri eksik: 1')).toBeTruthy();
  });

  it('gruplama seçimi ekran kapanıp açılınca korunur', async () => {
    ciz(cevap());
    await screen.findByRole('table', { name: 'Makineler' });
    fireEvent.click(screen.getByRole('tab', { name: 'İstasyon' }));
    cleanup();
    ciz(cevap());
    await screen.findByRole('table', { name: 'Makineler' });
    expect(screen.getByRole('tab', { name: 'İstasyon' }).getAttribute('aria-selected')).toBe('true');
  });

  it('standart süresini aşan makinenin performansı değeriyle ve uyarıyla görünür; aşmayan işaretlenmez', async () => {
    const c = cevap();
    c.makineler[1] = { ...c.makineler[1]!, performans: 1.05, standartAsildi: true };
    c.makineler[2] = { ...c.makineler[2]!, performans: 1 };
    ciz(c);
    const tablo = await screen.findByRole('table', { name: 'Makineler' });
    const satir = (kod: string) => within(within(tablo).getByText(kod).closest('tr')!);
    expect(satir('M-2').getByText('%105').getAttribute('title')).toMatch(/^Performans %100'ü aşıyor/);
    expect(satir('M-3').getByText('%100').getAttribute('data-ton')).toBe('iyi');
  });

  it('makine sıralaması en zayıftan başlar; verisi eksik makine sıralamaya girmez ve sayısı yazılır', async () => {
    ciz(cevap());
    const grafik = await screen.findByRole('figure', { name: 'Makine OEE sıralaması' });
    const sira = within(grafik).getAllByRole('listitem').map((l) => l.textContent ?? '');
    expect(sira.map((t) => t.slice(0, 3))).toEqual(['M-1', 'M-3', 'M-2']);
    expect(within(grafik).getByText('1 makine %60\'ın altında; en zayıf M-1')).toBeTruthy();
    expect(within(grafik).getByText(/1 makinenin OEE'si hesaplanamadı/)).toBeTruthy();
  });

  it('A x P x Q halkaları tesisin değerlerini ve en zayıf halkayı yazar', async () => {
    ciz(cevap());
    const grafik = await screen.findByRole('figure', { name: 'Tesis A × P × Q' });
    expect(within(grafik).getByRole('img', { name: 'Kullanılabilirlik %70' })).toBeTruthy();
    expect(within(grafik).getByText(/En zayıf halka kullanılabilirlik\./)).toBeTruthy();
  });
});

describe('OEE görünüm kuralları (4084)', () => {
  it('ısı tonu eşikleri: 0,85 iyi, 0,6 orta, altı zayıf, bilinmeyen renksiz', () => {
    expect([isiTonu(0.85), isiTonu(0.849), isiTonu(0.6), isiTonu(0.599), isiTonu(null)]).toEqual(['iyi', 'orta', 'orta', 'zayif', null]);
  });

  it('tablo OEE sıralamasında verisi eksik makine sonda; sağlam adedi sayı olarak sıralanır', () => {
    const c = cevap();
    c.makineler[3] = { ...c.makineler[3]!, oee: 0.1 };
    c.makineler[0] = { ...c.makineler[0]!, saglam: 900 };
    c.makineler[1] = { ...c.makineler[1]!, saglam: 1000 };
    const satirlar = makineSatirlari(c);
    expect(sutunaGoreSirala(satirlar, SIRA_DEGERLERI.oee!, 'artan').map((s) => s.kod)).toEqual(['M-1', 'M-3', 'M-2', 'M-4']);
    expect(sutunaGoreSirala(satirlar, SIRA_DEGERLERI.adet!, 'azalan').slice(0, 2).map((s) => s.kod)).toEqual(['M-2', 'M-1']);
  });

  it('makine sıralamasında eşit OEE koda göre dizilir', () => {
    const c = cevap();
    c.makineler = [{ ...c.makineler[2]!, kod: 'M-9', oee: 0.7 }, { ...c.makineler[2]!, id: 99, kod: 'M-5', oee: 0.7 }];
    expect(makineSiralamasi(c).satirlar.map((m) => m.kod)).toEqual(['M-5', 'M-9']);
  });

  it('sıralama boşsa bulgu bunu söyler; en zayıf halka bilinmeyen halkada söylenmez', () => {
    const c = cevap();
    c.makineler = [];
    expect(siralamaBasligi(makineSiralamasi(c))).toBe('Dönemde OEE\'si hesaplanan makine yok');
    expect(enZayifHalka({ kullanilabilirlik: 0.5, performans: null, kalite: 0.9 })).toBeNull();
    expect(enZayifHalka({ kullanilabilirlik: 0.9, performans: 0.7, kalite: 0.95 })).toBe('Performans');
  });
});
