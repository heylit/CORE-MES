import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { bolumAc, json, sunucuKur, YAZAN, yeniEkranAc } from '../test-ortak.tsx';
import { kodGrubu } from '../kurallar/cekirdek/kod-yapisi.ts';
import { ORNEK_AYAR } from '../ornek-veri.ts';
import { YM_TIP, YM_TIP_GRUPLARI } from '../kurallar/cekirdek/ym-tipleri.ts';
import { donusAdresi, rotayaDonus, ymOnDolgu } from './rota-donusu.ts';
import type { KatalogKarti } from '../tipler.ts';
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

  test('5784 önden doldurma: ad, resim no, revizyon ve müşteri no ürünün kartından; yalnız yarı mamulde, boş değer alanı doldurmaz', () => {
    const urun = (tur: string, ad: string, g: Record<string, unknown>) => [{ kimlik: 'u1', no: 1, surum: 1, kayit: { tur, com: { kod: 'MM-ORN-00001', ad }, g } }] as unknown as KatalogKarti[];
    const dolgu = (q: Record<string, string>, kartlar: KatalogKarti[] = [], tur = 'yarimamul') => { const d = taslak(tur); ymOnDolgu(d, new URLSearchParams(q), kartlar, YM_TIP); return d.g; };
    const q = { ad: 'ORN Mil', mamul: 'MM-ORN-00001' };
    const dolu = { ad: 'ORN Mil', resim: 'ORN-TR-1', rev: 'B', musteri: 'ORN-M-1', model: 'V2' };
    expect(dolgu(q, urun('mamul', 'ORN Mil V2', dolu))).toEqual({ ad: 'ORN Mil V2', mamul: 'MM-ORN-00001', resim: 'ORN-TR-1', rev: 'B', musteri: 'ORN-M-1' });
    expect(dolgu(q, urun('mamul', 'ORN Mil', { ad: 'ORN Mil', resim: 'ORN-TR-1', rev: '', musteri: ' ' }))).toEqual({ ad: 'ORN Mil', mamul: 'MM-ORN-00001', resim: 'ORN-TR-1' });
    expect(dolgu(q, urun('yarimamul', 'ORN Mil (ORN-TR-1 rev B)', dolu)), 'yarı mamulün parça adı; resim ve revizyon ada girmez').toMatchObject({ ad: 'ORN Mil' });
    expect(dolgu(q), 'kart listede yoksa adresteki ad').toEqual({ ad: 'ORN Mil', mamul: 'MM-ORN-00001' });
    expect(dolgu(q, urun('mamul', 'ORN Mil', dolu), 'hammadde')).toEqual({});
    expect(dolgu({ ad: '  ' }, urun('mamul', 'ORN Mil', dolu))).toEqual({});
  });

  test('5784 parça tipi adımın operasyon kodundan gelir; parçayı değiştirmeyen, bilinmeyen operasyon ve ayarda gizlenmiş tip öneri vermez', () => {
    const tip = (op: string, tipler = YM_TIP) => { const d = taslak('yarimamul'); ymOnDolgu(d, new URLSearchParams({ op }), [], tipler); return d.g.tip; };
    expect(['TST', 'KTR', 'imm', 'ISL', 'ISI', 'ZNN', 'TBY', 'PRC', 'FSN'].map((x) => tip(x))).toEqual(['Kesilmiş çubuk / kütük', 'Tornalanmış parça', 'Frezelenmiş parça',
      'Islah edilmiş parça', 'Isıl işlem görmüş parça', 'Yüzey işlemli / kaplanmış parça', 'Boyalı parça', 'Montaj grubu', 'Fasonda işlenmiş parça']);
    expect(['DGR', 'MSK', 'LMK', 'BM', 'PKT', 'ORN', ''].map((x) => tip(x))).toEqual(Array.from({ length: 7 }, () => undefined));
    expect(tip('TRN', YM_TIP.filter((x) => x !== 'Tornalanmış parça'))).toBeUndefined();
  });

  test('5784 her parça tipinin üç harfli kodu ve operasyonu tektir', () => {
    const tipler = YM_TIP_GRUPLARI.flatMap((g) => g.tipler);
    for (const l of [tipler.map((t) => t[0]), tipler.map((t) => t[1]), tipler.flatMap((t) => t[2]?.split(' ') ?? [])]) expect(new Set(l).size).toBe(l.length);
    expect(tipler.every((t) => /^[A-Z]{3}$/.test(t[1]))).toBe(true);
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
  const ac = (donus: string | null = DONUS, op?: string) => {
    const q = new URLSearchParams({ tur: 'yarimamul', ad: 'ORN Mil', mamul: 'MM-ORN-00001', ...(op ? { op } : {}), ...(donus === null ? {} : { donus }) });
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
    bolumAc(/Özet/);
    fireEvent.click(await screen.findByRole('button', { name: 'Kataloğa kaydet' }));
  };

  test('ad ve ait olduğu mamul dolu gelir; çıktığı operasyon alanı yoktur', async () => {
    sunucuKur(YAZAN);
    ac();
    expect(((await screen.findByLabelText(/^Parça adı/)) as HTMLInputElement).value).toBe('ORN Mil');
    expect(screen.queryByText('Çıktığı operasyon')).toBeNull();
    expect((screen.getByLabelText('Ait olduğu mamul') as HTMLInputElement).value).toBe('MM-ORN-00001');
  });

  test('5784 parça tipleri operasyon grubuyla açılır: adımın tipi seçili ve grubu açık; öteki gruba bakmak seçimi değiştirmez', async () => {
    sunucuKur(YAZAN);
    ac(DONUS, 'SMT');
    expect((await screen.findByRole('radio', { name: 'Sementasyonlu parça' })).getAttribute('aria-checked')).toBe('true');
    const grup = (ad: string) => within(screen.getByRole('group', { name: 'Parça tipi grupları' })).getByRole('button', { name: ad });
    expect(grup('Isıl işlem').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('radio', { name: 'Tornalanmış parça' })).toBeNull();
    fireEvent.click(grup('Talaşlı imalat'));
    expect(screen.getByRole('radio', { name: 'Tornalanmış parça' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Parça tipi: Sementasyonlu parça')).toBeTruthy();
    fireEvent.click(grup('Isıl işlem'));
    expect(screen.getByRole('radio', { name: 'Sementasyonlu parça' }).getAttribute('aria-checked')).toBe('true');
  });

  test('5784 ayarda eklenen tip "Eklenen" grubunda çıkar, gizlenen çıkmaz ve seçili gelmez', async () => {
    sunucuKur(YAZAN, { 'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, malzeme: { ...ORNEK_AYAR.malzeme, listeler: { 'alan|ALAN.ym_tanim|tip': { gizle: ['Tornalanmış parça'], ekle: ['ORN tipi'] } } } }) });
    ac(DONUS, 'TRN');
    expect(await screen.findByRole('radio', { name: 'Frezelenmiş parça' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Tornalanmış parça' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Eklenen' }));
    expect(screen.getAllByRole('radio', { name: /ORN tipi/ })).toHaveLength(1);
  });

  test('kaydedince rotaya kart koduyla döner; katalog kendi kayıt bildirimini vermez', async () => {
    const istekler = kaydetKur();
    ac();
    await kaydet();
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/recete-rota/schema'); });
    expect(screen.getByTestId('arama').textContent).toBe('?urun=11&adim=o10&ciktiKod=YM-TRN-00001');
    const kayit = istekler.find((i) => i.yol.endsWith('/kaydet'));
    expect((kayit?.govde as { kayit: { g: Record<string, unknown> } }).kayit.g).toMatchObject({ ad: 'ORN Mil', mamul: 'MM-ORN-00001', tip: 'Tornalanmış parça' });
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
    bolumAc(/Malzeme türü/);
    await new Promise((r) => { setTimeout(r, 300); });
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni');
    expect(istekler.filter((i) => i.yol.endsWith('/kaydet'))).toEqual([]);
  });
});
