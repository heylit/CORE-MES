import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { PfmeaCevabi, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { makineHaritasi } from '../../proses/disari.ts';
import { KontrolPlani } from './KontrolPlani.tsx';
import { ProsesKontrolPlani } from './ProsesKontrolPlani.tsx';

const islemler = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('../../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

// Uydurma deneme verisi (ORN-). Balon numarası sırası PFMEA sırasının tersidir: balon 1 Op 20'de, balon 2 Op 10'da, balon 3 PFMEA'da yok.
const balon = (id: number, no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id, no, nominal: `ORN-${String(no)}`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...o,
});
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN resim', revizyon: 'C', aktif: true, surum: 3,
  eklendi: '2026-10-20T08:00:00.000Z', gruplarSurum: 4, karakteristikSurum: 3, kontrolAsamasi: 'seri', kontrolTablosuSurum: 5,
  balonlar: [balon(1, 1, { sinif: 'CC', tepkiPlani: 'ORN- durdur' }), balon(2, 2), balon(3, 3)], gruplar: [], ...o,
});
const studyo = (r: KmResim | null): KmStudyoParcaCevabi => ({
  resimler: r === null ? [] : [r], alinmamis: 0,
  operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Torna' }, { operasyonId: 102, opNo: 20, ad: 'Freze' }], numunePlanlari: [],
});
const z = { etki: null, siddet: null, neden: null, onleme: null, tespit: null } as const;
const kmPfmea = { bagli: true, pfmea: { surum: 4, yayinliRevizyon: 2, zincirler: [
  { ...z, zincirNo: 1, opNo: 10, balonNo: 2, hataTuru: 'ORN- boy kısa', tespit: 'ORN- kumpas', oncelik: 'orta' },
  { ...z, zincirNo: 2, opNo: 20, balonNo: 1, hataTuru: 'ORN- çap büyük', onleme: 'ORN- takım ömrü', oncelik: 'yuksek' },
] } };
const parca = { malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'ORN gövde' } } as unknown as ProsesParcaCevabi;
const pfmea = (isOgeleri: NonNullable<PfmeaCevabi['pfmea']>['isOgeleri'] | null) => ({
  pfmea: isOgeleri === null ? null : { isOgeleri }, apKurallari: [], apVarsayilan: true, balonlar: [],
}) as unknown as PfmeaCevabi;
const OGELER = [
  { sira: 1, operasyonId: 101, opNo: 10, tur: 'makine', ad: 'ORN-TZG-03' }, { sira: 2, operasyonId: 101, opNo: 10, tur: 'insan', ad: 'ORN operatör' },
  { sira: 3, operasyonId: 102, opNo: 20, tur: 'makine', ad: 'ORN-TZG-05' }, { sira: 4, operasyonId: 102, opNo: 20, tur: 'makine', ad: 'ORN-APR-11' },
] as const;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(r: KmResim | null = resim(), pf: PfmeaCevabi = pfmea([...OGELER]), resimler?: KmResim[]) {
  const yollar: string[] = [];
  const yazmalar: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (istek?.method === 'POST') { yazmalar.push({ yol, govde: JSON.parse(String(istek.body)) }); return json(200, { resim: r }); }
    if (yol.startsWith('/proses/parca?')) return json(200, parca);
    if (yol.startsWith('/proses/pfmea?')) return json(200, pf);
    if (yol === '/kalite-merkezi/studyo/parcalar/7/pfmea') return json(200, kmPfmea);
    if (yol === '/kalite-merkezi/studyo/parcalar/7') return json(200, resimler ? { ...studyo(null), resimler } : studyo(r));
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return { yollar, yazmalar };
}
function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <MemoryRouter initialEntries={['/proses/kontrol-plani?malzemeNo=7']}><ProsesKontrolPlani /></MemoryRouter>
    </BildirimSaglayici></QueryClientProvider>,
  );
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); islemler.liste = []; });

describe('Proses kontrol planı (4181 b)', () => {
  it('satırlar PFMEA sırasıyla: operasyon, sonra zincir; PFMEA\'da olmayan balon sonda; makine PFMEA yapısından', async () => {
    islemler.liste = ['proses.oku', 'kalite-merkezi.oku'];
    sunucuKur();
    ac();
    const tablo = await screen.findByRole('table', { name: 'Kontrol planı' });
    await within(tablo).findByText('ORN-TZG-05, ORN-APR-11');
    const metin = tablo.textContent ?? '';
    const yer = (s: string) => metin.indexOf(s);
    expect(yer('2 · ORN-2')).toBeGreaterThan(-1);
    expect(yer('2 · ORN-2')).toBeLessThan(yer('1 · ORN-1'));
    expect(yer('1 · ORN-1')).toBeLessThan(yer('3 · ORN-3'));
    expect(within(tablo).getAllByText('ORN-TZG-03').length).toBeGreaterThan(0);
    expect(within(tablo).getAllByText("PFMEA'da yok").length).toBeGreaterThan(0);
    expect(within(tablo).getAllByText('Op 20 · Freze').length).toBeGreaterThan(0);
  });

  it('kalite onaylı kullanıcı aynı uçla yazar; kayıt Kalite Merkezi resmine gider', async () => {
    islemler.liste = ['proses.oku', 'kalite-merkezi.oku', 'kalite-merkezi.onayla'];
    const s = sunucuKur();
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Planı düzenle' }));
    // 4181-2: düzenleme kipindeki tepki tablosu da planla aynı PFMEA sırasında (2, 1, 3).
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Balon \d+ Tepki planı:/ }).map((e) => /^Balon \d+/.exec(e.getAttribute('aria-label') ?? '')?.[0])).toEqual(
        ['Balon 2', 'Balon 1', 'Balon 3'],
      );
    });
    fireEvent.click(screen.getByRole('button', { name: /^Balon 2 Tepki planı:/ }));
    fireEvent.change(screen.getByLabelText('Balon 2 Tepki planı'), { target: { value: 'ORN- ayır' } });
    fireEvent.blur(screen.getByLabelText('Balon 2 Tepki planı'));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => {
      expect(s.yazmalar.find((y) => y.yol === '/kalite-merkezi/studyo/resimler/1/kontrol-tablosu')?.govde).toEqual({
        surum: 5, planSurum: 3, asama: 'seri', tepkiler: [{ no: 1, tepki: 'ORN- durdur' }, { no: 2, tepki: 'ORN- ayır' }],
      });
    });
  });

  it('kalite onayı yoksa düzenleme ve yayın yok', async () => {
    islemler.liste = ['proses.oku', 'kalite-merkezi.oku'];
    sunucuKur();
    ac();
    await screen.findByRole('table', { name: 'Kontrol planı' });
    expect(screen.queryByRole('button', { name: 'Planı düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yayınla' })).toBeNull();
  });

  it('Kalite Merkezi okuması yoksa plan istenmez, neden yazılır', async () => {
    islemler.liste = ['proses.oku'];
    const s = sunucuKur();
    ac();
    expect(await screen.findByText('Kontrol planını görmek için Kalite Merkezi okuma yetkisi gerekir.')).toBeTruthy();
    expect(s.yollar.some((y) => y.startsWith('/kalite-merkezi/'))).toBe(false);
  });

  it('parçanın resmi yoksa Kalite Merkezi\'ne yol gösterilir', async () => {
    islemler.liste = ['proses.oku', 'kalite-merkezi.oku'];
    sunucuKur(null);
    ac();
    expect(await screen.findByText(/Parçanın resmi yok/)).toBeTruthy();
    expect(screen.getByRole('link', { name: "Kalite Merkezi'nde aç" }).getAttribute('href')).toBe('/kalite-merkezi/resimler?parca=7');
  });

  it('PFMEA yoksa satırlar balon sırasıyla kalır ve PFMEA\'ya yol gösterilir', async () => {
    islemler.liste = ['proses.oku', 'kalite-merkezi.oku'];
    sunucuKur(resim(), pfmea(null));
    ac();
    expect(await screen.findByText(/Bu parçanın PFMEA'sı yok/)).toBeTruthy();
    expect(screen.getByRole('link', { name: "PFMEA'yı başlatın" }).getAttribute('href')).toBe('/proses/pfmea?malzemeNo=7');
  });


  it('makinesi olmayan operasyonda makine hücresi boştur (ad uydurulmaz)', async () => {
    islemler.liste = ['proses.oku', 'kalite-merkezi.oku'];
    sunucuKur(resim(), pfmea([{ sira: 1, operasyonId: 102, opNo: 20, tur: 'makine', ad: 'ORN-TZG-05' }]));
    ac();
    const tablo = await screen.findByRole('table', { name: 'Kontrol planı' });
    await within(tablo).findByText('ORN-TZG-05');
    const basliklar = within(tablo).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    const sutun = basliklar.findIndex((b) => b.includes('Makine'));
    const satir = within(tablo).getAllByRole('row').find((r) => (r.textContent ?? '').includes('2 · ORN-2'));
    expect(sutun).toBeGreaterThan(-1);
    expect(satir?.querySelectorAll('td')[sutun]?.textContent).toBe('—');
  });

  it('güncel ve etkin resim açılır: eski revizyon ve etkin olmayan resim seçilmez', async () => {
    islemler.liste = ['proses.oku', 'kalite-merkezi.oku'];
    sunucuKur(null, pfmea([...OGELER]), [
      resim({ id: 2, ad: 'ORN pasif', aktif: false }), resim({ id: 1, ad: 'ORN eski', eski: true }), resim({ id: 3, ad: 'ORN güncel' }),
    ]);
    ac();
    expect((await screen.findAllByText(/ORN güncel · Rev C/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/ORN eski · Rev C/)).toBeNull();
    expect(screen.queryByText(/ORN pasif · Rev C/)).toBeNull();
  });

  it('Kalite Merkezi sekmesi (sıra verilmeden) balon sırasında kalır, düzenleme kipinde de; Operasyon ve Makine sütunu yok', async () => {
    sunucuKur();
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r = resim();
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
        <KontrolPlani gomulu acik kapat={() => undefined} resim={r} rota={studyo(r).operasyonlar ?? []} planlar={[]} duzenler />
      </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
    );
    const tablo = await screen.findByRole('table', { name: 'Kontrol planı' });
    await within(tablo).findByText('Zincir');
    const metin = tablo.textContent ?? '';
    expect(metin.indexOf('1 · ORN-1')).toBeLessThan(metin.indexOf('2 · ORN-2'));
    expect(metin.indexOf('2 · ORN-2')).toBeLessThan(metin.indexOf('3 · ORN-3'));
    expect(within(tablo).queryByRole('columnheader', { name: 'Operasyon' })).toBeNull();
    expect(within(tablo).queryByRole('columnheader', { name: 'Makine' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Planı düzenle' }));
    expect(screen.getAllByRole('button', { name: /^Balon \d+ Tepki planı:/ }).map((e) => /^Balon \d+/.exec(e.getAttribute('aria-label') ?? '')?.[0])).toEqual(
      ['Balon 1', 'Balon 2', 'Balon 3'],
    );
  });
});

const ROTA = [{ operasyonId: 101, opNo: 10 }, { operasyonId: 102, opNo: 20 }, { operasyonId: 103, opNo: 30 }];
describe('makineHaritasi (4181 b)', () => {
  it('yalnız makine öğeleri, operasyon başına sırayla ve tekrarsız; makinesiz op yok', () => {
    const h = makineHaritasi([...OGELER, { sira: 5, operasyonId: 102, opNo: 20, tur: 'makine', ad: ' ORN-TZG-05 ' }, { sira: 6, operasyonId: 103, opNo: 30, tur: 'olcum', ad: 'ORN CMM' }], ROTA);
    expect([...h]).toEqual([[10, 'ORN-TZG-03'], [20, 'ORN-TZG-05, ORN-APR-11']]);
  });
  it('aynı operasyonda makineler verilen dizide değil PFMEA sırasıyla birleşir', () => {
    const h = makineHaritasi([{ sira: 7, operasyonId: 101, opNo: 10, tur: 'makine', ad: 'ORN-B' }, { sira: 2, operasyonId: 101, opNo: 10, tur: 'makine', ad: 'ORN-A' }], ROTA);
    expect(h.get(10)).toBe('ORN-A, ORN-B');
  });
  it('rotadan kalkmış ya da operasyonu belirsiz öğenin eski numarası başka operasyona makine yazmaz (4991)', () => {
    const h = makineHaritasi([
      { sira: 1, operasyonId: 999, opNo: 10, tur: 'makine', ad: 'ORN-KALKAN' }, { sira: 2, operasyonId: null, opNo: 20, tur: 'makine', ad: 'ORN-BELIRSIZ' },
      { sira: 3, operasyonId: 101, opNo: 20, tur: 'makine', ad: 'ORN-A' },
    ], ROTA);
    expect([...h], 'numara rotanın bugünkü numarasıdır').toEqual([[10, 'ORN-A']]);
  });
});
