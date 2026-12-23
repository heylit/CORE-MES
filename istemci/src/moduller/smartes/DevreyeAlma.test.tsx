import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { DevreyeAdimi, DevreyeAraParca, DevreyeGirdisi, DevreyeListeSatiri, DevreyeOnizlemesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { DevreyeAlma } from './DevreyeAlma.tsx';
import { DevreyeAlmaEmri } from './DevreyeAlmaEmri.tsx';
import { farkSorgusu, gecerliAdet, secimiDegistir } from './devreye-alma.ts';

const SATIR: DevreyeListeSatiri = { uretimEmriId: 7, emirNo: 'ORN-00007', smartesNo: 'ORN-S7', urunKod: 'ORN-DZ-1', urunAd: 'ORN flanş', fark: 25, gecmis: 100, engel: null };
const ADIM: DevreyeAdimi = { isEmriId: 71, opNo: 10, ad: 'Torna', smartes: 100, core: 100, bekleyen: 0, fark: 0, reddedilen: 0, secilen: 0, engel: null };
const GIRDI: DevreyeGirdisi = {
  isEmriId: 71, opNo: 10, adimAd: 'Torna', malzemeId: 3, kod: 'ORN-HM-1', ad: 'ORN çubuk', birim: 'kg', adet: 100, ihtiyac: '100', verilen: '12.5', miktar: '87.5',
  kaynaklar: [{ konumId: 4, konum: 'ORN zemin', partiId: 9, lotNo: 'ORN-L1', miktar: '80', eldeki: '80' }], eksik: '7.5', sonSayim: null, acilisGirisi: '2026-12-01T06:00:00Z', engel: null,
};
const ON: DevreyeAraParca = {
  isEmriId: 72, opNo: 20, adimAd: 'Freze', oncekiOpNo: 10, fason: false, malzemeId: 3, kod: 'ORN-HM-1', ad: 'ORN çubuk', birim: 'adet', statuAd: 'OP 10 Torna sonrası',
  yon: 'fazla', adet: 25, miktar: '25', olmali: 15, var: 40, konum: null, kaynaklar: [{ konumId: 5, konum: 'ORN freze', partiId: 8, lotNo: null, miktar: '25', eldeki: '40' }],
  yetmeyen: null, uyarilar: [], engel: null,
};
const ONIZLEME: DevreyeOnizlemesi = {
  uretimEmriId: 7, emirNo: 'ORN-00007', smartesNo: 'ORN-S7', urunKod: 'ORN-DZ-1', urunAd: 'ORN flanş', adet: 500, engel: null,
  adimlar: [
    ADIM, { ...ADIM, isEmriId: 72, opNo: 20, ad: 'Freze', smartes: 85, core: 60, fark: 25, secilen: 25, reddedilen: 5 },
    { ...ADIM, isEmriId: 73, opNo: 30, smartes: 10, core: 20, fark: -10, engel: 'ORN neden' }, { ...ADIM, isEmriId: 74, opNo: 40, ad: 'Kaplama', smartes: null, core: 0, fark: null },
  ],
  girdiler: [GIRDI], araParcalar: [ON, { ...ON, isEmriId: 73, opNo: 30, oncekiOpNo: 20, statuAd: null, yon: 'eksik', var: 40, olmali: 65, konum: 'ORN torna', kaynaklar: [] }],
  bitmis: { isEmriId: 73, opNo: 30, adimAd: 'Torna', adet: 20, malzemeId: 6, kod: 'ORN-DZ-1', ad: 'ORN flanş', birim: 'adet' },
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucu(g: { satirlar?: DevreyeListeSatiri[]; onizleme?: DevreyeOnizlemesi; durum?: number } = {}) {
  const cagrilar: { yol: string; yontem: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    cagrilar.push({ yol, yontem: secenek?.method ?? 'GET' });
    if (g.durum !== undefined) return json(g.durum, { kod: 'YETKI_YOK', mesaj: 'Devreye almayı yalnız yönetici yapar.' });
    if (yol.startsWith('/smartes/devreye-alma?')) return json(200, { satirlar: g.satirlar ?? [SATIR], toplam: (g.satirlar ?? [SATIR]).length, sayfa: 1, sayfaBoyu: 50 });
    return json(200, g.onizleme ?? ONIZLEME);
  }));
  return cagrilar;
}
const ac = (yol: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[yol]}><BildirimSaglayici><Routes>
    <Route path="/smartes/devreye-alma" element={<DevreyeAlma />} /><Route path="/smartes/devreye-alma/:uretimEmriId" element={<DevreyeAlmaEmri />} />
  </Routes></BildirimSaglayici></MemoryRouter></QueryClientProvider>);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Devreye alma listesi (4760)', () => {
  it('emir, fark ve engel nedeni görünür; emir önizlemeyi açar; arama sunucuya gider', async () => {
    const cagrilar = sunucu({ satirlar: [SATIR, { ...SATIR, uretimEmriId: 8, emirNo: 'ORN-00008', engel: 'ORN engel' }] });
    ac('/smartes/devreye-alma');
    const tablo = await screen.findByRole('table', { name: 'Devreye alınacak emirler' });
    expect(within(tablo).getByText('ORN engel')).toBeTruthy();
    expect(within(tablo).getAllByText('Hazır')).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emir ya da SmartES no ara' }), { target: { value: ' orn-s7 ' } });
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma?sayfa=1&ara=orn-s7'); });
    fireEvent.click(within(await screen.findByRole('table')).getByRole('link', { name: 'ORN-00007' }));
    expect(await screen.findByRole('heading', { name: 'ORN-00007' })).toBeTruthy();
  });

  it('boş liste ve yetkisiz kişi için sunucunun nedeni görünür', async () => {
    sunucu({ satirlar: [] });
    ac('/smartes/devreye-alma');
    expect(await screen.findByText('Devreye alınacak emir yok.')).toBeTruthy();
    cleanup();
    sunucu({ durum: 403 });
    ac('/smartes/devreye-alma');
    expect(await screen.findByText(/yalnız yönetici/)).toBeTruthy();
  });
});

describe('Devreye alma önizlemesi (4760)', () => {
  it('dört bölüm sunucunun hesabını gösterir; yalnız okur', async () => {
    const cagrilar = sunucu();
    ac('/smartes/devreye-alma/7');
    const metin = async (ad: string) => (await screen.findByRole('table', { name: ad })).textContent ?? '';
    expect(await metin('Adım adetleri')).toContain('5 adet daha önce CORE’da reddedilmiş');
    const hammadde = await metin('Düşülecek hammadde');
    for (const m of ['87,5 kg', '80 kg · ORN zemin · lot ORN-L1', '12,5 kg emre önceden verilmiş', '7,5 kg CORE stoğunda yok', 'Sayım kaydı yok', 'Açılış girişi']) expect(hammadde).toContain(m);
    const on = await metin('Adımların önündeki parça');
    for (const m of ['25 parça düşer', '25 adet · ORN freze', '25 parça girer · ORN torna', 'OP 20 çıktısı']) expect(on).toContain(m);
    expect(screen.getByText(/OP 30 Torna adımından 20 parça bitmiş/)).toBeTruthy();
    expect(screen.getByText(/hiçbir şey yazılmaz/)).toBeTruthy();
    expect(cagrilar.every((c) => c.yontem === 'GET')).toBe(true);
    expect(cagrilar.map((c) => c.yol)).toEqual(['/smartes/devreye-alma/7']);
  });

  it('yalnız yazılabilir fark seçilir; azaltılan adet ve kaldırılan işaret sunucuda yeniden hesaplanır; farkı aşan adet gitmez', async () => {
    const cagrilar = sunucu();
    ac('/smartes/devreye-alma/7');
    const isaretler = await screen.findAllByRole('checkbox');
    expect(isaretler.map((x) => x.getAttribute('aria-label'))).toEqual(['OP 20 Freze: farkı hesaba kat']);
    fireEvent.change(screen.getByRole('textbox', { name: 'OP 20 adet' }), { target: { value: '26' } });
    expect(await screen.findByText('1 ile 25 arasında olmalı.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'OP 20 adet' }), { target: { value: '10' } });
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma/7?farklar=72:10'); });
    fireEvent.click(await screen.findByRole('checkbox'));
    await waitFor(() => { expect(cagrilar.at(-1)?.yol).toBe('/smartes/devreye-alma/7?farklar='); });
    expect(cagrilar.some((c) => c.yol.includes('26'))).toBe(false);
  });

  it('emir hesaplanamıyorsa neden görünür, stok bölümleri çıkmaz', async () => {
    sunucu({ onizleme: { ...ONIZLEME, engel: 'ORN taban yok', girdiler: [], araParcalar: [], bitmis: null } });
    ac('/smartes/devreye-alma/7');
    expect(await screen.findByText('ORN taban yok')).toBeTruthy();
    expect(screen.getAllByRole('table')).toHaveLength(1);
  });

  it('fark seçimi: ilk değişiklik ekrandaki öbür adetleri korur, 0 olan gitmez; adet 0 ile fark arasındadır', () => {
    const adimlar = [{ ...ADIM, fark: 8, secilen: 8 }, { ...ADIM, isEmriId: 72, fark: 25, secilen: 25 }, { ...ADIM, isEmriId: 73, fark: -3 }];
    const s = secimiDegistir(null, adimlar, 72, 10);
    expect(farkSorgusu(s)).toBe('?farklar=71:8,72:10');
    expect(farkSorgusu(secimiDegistir(s, adimlar, 71, 0))).toBe('?farklar=72:10');
    expect(farkSorgusu(null)).toBe('');
    expect(['0', '25', '26', '-1', '1.5', ''].map((x) => gecerliAdet(x, 25))).toEqual([0, 25, null, null, null, null]);
  });
});
