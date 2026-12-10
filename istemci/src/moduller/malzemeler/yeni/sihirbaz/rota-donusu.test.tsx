import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, sunucuKur, YAZAN, yeniEkranAc } from '../test-ortak.tsx';
import { kodGrubu } from '../kurallar/cekirdek/kod-yapisi.ts';
import { donusAdresi, rotayaDonus, ymOnDolgu } from './rota-donusu.ts';
import type { Taslak } from './durum.ts';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

// 4352: Reçete ve Rota'nın "YM kartı oluştur" düğmesi Malzeme Ekle'yi önden dolu açar ve kayıttan sonra rotaya döner. Veriler uydurmadır (ORN-).
const DONUS = '/recete-rota/schema?urun=11&adim=o10';
const taslak = (tur: string): Taslak => ({ tur, g: {} } as unknown as Taslak);

describe('rotaya dönüş adresi sınırı', () => {
  test('yalnız uygulama içi Reçete ve Rota adresi kabul edilir', () => {
    expect(rotayaDonus(DONUS)).toBe(DONUS);
    expect(rotayaDonus('/recete-rota')).toBe('/recete-rota');
    for (const kotu of [null, '', '//ornek.invalid/recete-rota', 'https://ornek.invalid/recete-rota', '/recete-rota/../stok', '/recete-rota/a/..',
      '/stok', '/recete-rotax', '/recete-rota\\stok', '/recete-rota//schema', 'recete-rota/schema', '/recete-rota/schema#x']) {
      expect(rotayaDonus(kotu), String(kotu)).toBeNull();
    }
  });

  test('dönüş adresi kartın stok koduyla kurulur', () => {
    expect(donusAdresi(DONUS, 'YM-TRN-00001')).toBe(`${DONUS}&ciktiKod=YM-TRN-00001`);
    expect(donusAdresi('/recete-rota/schema', 'YM 1')).toBe('/recete-rota/schema?ciktiKod=YM%201');
  });

  test('önden doldurma yalnız yarı mamulde; boş parametre alanı doldurmaz', () => {
    const q = new URLSearchParams({ ad: 'ORN Mil OP 10 Torna (CNC)', op: 'Torna (CNC)', mamul: 'MM-ORN-00001' });
    const ym = taslak('yarimamul');
    ymOnDolgu(ym, q);
    expect(ym.g).toEqual({ ad: 'ORN Mil OP 10 Torna (CNC)', cikisOp: 'Torna (CNC)', mamul: 'MM-ORN-00001' });
    const hm = taslak('hammadde');
    ymOnDolgu(hm, q);
    expect(hm.g).toEqual({});
    const bos = taslak('yarimamul');
    ymOnDolgu(bos, new URLSearchParams({ ad: '  ', op: '' }));
    expect(bos.g).toEqual({});
  });

  test('yeni parça tiplerinin kod grubu; eski on tipin grubu değişmez', () => {
    const grup = (tip: string) => kodGrubu({ tur: 'yarimamul', g: { tip } } as unknown as Taslak);
    expect(Object.fromEntries(['Tornalanmış parça', 'Frezelenmiş parça', 'Taşlanmış parça', 'Isıl işlem görmüş parça', 'Yüzey işlemli / kaplanmış parça', 'Fasonda işlenmiş parça']
      .map((t) => [t, grup(t)]))).toEqual({
      'Tornalanmış parça': 'TRN', 'Frezelenmiş parça': 'FRZ', 'Taşlanmış parça': 'TSL', 'Isıl işlem görmüş parça': 'ISL', 'Yüzey işlemli / kaplanmış parça': 'KPL', 'Fasonda işlenmiş parça': 'FSN',
    });
    expect(Object.fromEntries(['Talaşlı işlenmiş parça', 'Kesilmiş sac / blank', 'Bükülmüş sac parça', 'Kaynaklı konstrüksiyon', 'İşlenmiş döküm', 'İşlenmiş dövme',
      'Montaj grubu', 'Plastik enjeksiyon parça', 'Kompozit parça', 'Diğer'].map((t) => [t, grup(t)]))).toEqual({
      'Talaşlı işlenmiş parça': 'TAL', 'Kesilmiş sac / blank': 'KES', 'Bükülmüş sac parça': 'BUK', 'Kaynaklı konstrüksiyon': 'KYK', 'İşlenmiş döküm': 'DKM',
      'İşlenmiş dövme': 'DVM', 'Montaj grubu': 'MON', 'Plastik enjeksiyon parça': 'PLE', 'Kompozit parça': 'KMP', 'Diğer': 'GEN',
    });
  });
});

describe('Malzeme Ekle rotadan açılınca (4352)', () => {
  const ac = (donus: string | null = DONUS) => {
    const q = new URLSearchParams({ tur: 'yarimamul', ad: 'ORN Mil OP 10 Torna (CNC)', op: 'Torna (CNC)', mamul: 'MM-ORN-00001', ...(donus === null ? {} : { donus }) });
    yeniEkranAc(`/malzemeler/yeni?${q.toString()}`);
  };
  const kaydetKur = () => {
    const istekler = sunucuKur(YAZAN);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (/\/malzeme-katalogu-kartlari\/[^/]+\/kaydet$/.test(adres) && secenek?.method === 'POST') {
        istekler.push({ yontem: 'POST', yol: adres.replace('/api', ''), govde: JSON.parse(String(secenek.body)) as unknown });
        return json(200, { id: 'yeni1', stok_kodu: 'YM-TRN-00001', surum: 1 });
      }
      return asil(adres, secenek);
    }));
    return istekler;
  };
  const kaydet = async () => {
    fireEvent.click(await screen.findByRole('radio', { name: 'Tornalanmış parça' }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Özet/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kataloğa kaydet' }));
  };

  test('ad, çıktığı operasyon ve ait olduğu mamul dolu gelir', async () => {
    sunucuKur(YAZAN);
    ac();
    expect(((await screen.findByLabelText(/^Parça adı/)) as HTMLInputElement).value).toBe('ORN Mil OP 10 Torna (CNC)');
    expect(screen.getByRole('radio', { name: 'Torna (CNC)' }).getAttribute('aria-checked')).toBe('true');
    expect((screen.getByLabelText('Ait olduğu mamul') as HTMLInputElement).value).toBe('MM-ORN-00001');
  });

  test('kaydedince rotaya kart koduyla döner; katalog kendi kayıt bildirimini vermez', async () => {
    const istekler = kaydetKur();
    ac();
    await kaydet();
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/recete-rota/schema'); });
    expect(screen.getByTestId('arama').textContent).toBe('?urun=11&adim=o10&ciktiKod=YM-TRN-00001');
    const kayit = istekler.find((i) => i.yol.endsWith('/kaydet'));
    expect((kayit?.govde as { kayit: { g: Record<string, unknown> } }).kayit.g).toMatchObject({ cikisOp: 'Torna (CNC)', mamul: 'MM-ORN-00001', tip: 'Tornalanmış parça' });
    expect(screen.queryByText(/YM-TRN-00001 kaydedildi/)).toBeNull();
  });

  test('izinsiz dönüş adresinde rotaya gidilmez; kayıt bildirimi katalogda çıkar', async () => {
    kaydetKur();
    ac('//ornek.invalid/recete-rota');
    await kaydet();
    expect(await screen.findByText(/YM-TRN-00001 kaydedildi/)).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni');
  });

  test('vazgeçince (kayıt yok) rotaya dönülmez', async () => {
    const istekler = kaydetKur();
    ac();
    await screen.findByLabelText(/^Parça adı/);
    fireEvent.click(screen.getAllByRole('button', { name: /^Geri$/ }).at(-1)!);
    await new Promise((r) => { setTimeout(r, 300); });
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni');
    expect(istekler.filter((i) => i.yol.endsWith('/kaydet'))).toEqual([]);
  });
});
