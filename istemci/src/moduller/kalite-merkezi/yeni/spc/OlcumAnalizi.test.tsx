import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kmAc, kmIsSekmesi, MUAYENECI, YONETICI, type SunucuSecenegi, type TestKayitlari } from '../test-ortak.tsx';

// jsdom tuval çizmez; grafik kurulmaz, ekranın geri kalanı sınanır. Kayıtlar ve adlar sentetiktir.
beforeAll(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ESKI: TestKayitlari = {
  spc: [{ _id: 's1', no: 'SER-2026-0001', tarih: '2026-01-02', parcaNo: 'ORN-07', ad: 'Ø10', nominal: 10, alt: 0.05, ust: 0.05, degerler: [12, 12.01, 11.99, 12.02] }],
};
const balon = (id: number, no: number, ek: object = {}) => ({
  id, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...ek,
});
const resim = (id: number, ek: Partial<KmResim> = {}): KmResim => ({
  id, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 3,
  eklendi: '2026-10-20T08:00:00.000Z', balonlar: [balon(1, 1), balon(2, 2), balon(3, 3), balon(4, 4, { alt: null })], gruplar: [], ...ek,
});
const degerler = [10.0, 10.05, 10.0, 10.05, 10.02];
const olcum = (no: number, d: number[]) => ({ no, degerler: d, emirSayisi: d.length > 0 ? 2 : 0, ilk: null, son: null, kirpildi: false });
const secenek = (resimler: KmResim[] = [resim(1)]): SunucuSecenegi => ({
  parcalar: [{ malzemeNo: 7, kod: 'ORN-07', ad: 'Deneme gövde', aktif: true }, { malzemeNo: 8, kod: 'ORN-08', ad: 'Balonsuz', aktif: true }], emirler: [],
  studyo: {
    ozetler: [{ malzemeNo: 7, resim: 1, model: 0, balon: 4, numunePlani: 0, merkezde: 1 }, { malzemeNo: 8, resim: 1, model: 0, balon: 0, numunePlani: 0, merkezde: 1 }],
    parcalar: { 7: { resimler, alinmamis: 0, operasyonlar: [], numunePlanlari: [] } },
    yeterlilik: { balonlar: [olcum(1, degerler), olcum(2, degerler.slice(0, 4)), olcum(3, []), olcum(4, [9.2, 9.3, 9.2, 9.3, 10.2])], esikler: { ppkEnAz: 1.33, enAzOlcum: 5 } },
  },
});
const parcaSec = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /^Parça/ }));
  const liste = within(await screen.findByRole('listbox'));
  await waitFor(() => { expect(liste.getByText('ORN-07')).toBeTruthy(); });
  expect(liste.queryByText('ORN-08')).toBeNull();
  fireEvent.click(liste.getByText('ORN-07'));
  return within(await screen.findByRole('table', { name: 'Proses yeterliliği' }));
};
const satir = (t: ReturnType<typeof within>, ad: string) => t.getByText(ad).closest('tr')!;

describe('Ölçüm analizi (4877 D4b)', () => {
  it('G1, G2: seçilen parçanın tablosu Resim ve modeller penceresiyle aynı değeri verir; aynı ölçünün eski serisi hesaba katılmaz', async () => {
    kmAc('olcum-analizi', YONETICI, ESKI, secenek());
    const metin = satir(await parcaSec(), '1 · Ø10').textContent;
    expect(metin).toContain('5 · 2 emir');
    expect(metin).toMatch(/\d,\d\d/);
    cleanup();
    kmAc('resimler?parca=7', MUAYENECI, ESKI, secenek());
    const pencere = await kmIsSekmesi('Cp / Cpk');
    expect((await within(pencere).findByText('1 · Ø10')).closest('tr')!.textContent).toBe(metin);
  });

  it('G3: karakteristik seçilince grafik ve rapor açılır; eşiğin altında sayı yerine ileti yazar', async () => {
    kmAc('olcum-analizi', MUAYENECI, {}, secenek());
    const t = await parcaSec();
    fireEvent.click(satir(t, '1 · Ø10'));
    const a = within(await screen.findByRole('region', { name: 'ORN-07: 1 · Ø10' }));
    expect(a.getByText('Bireysel değerler (I) grafiği')).toBeTruthy();
    fireEvent.click(a.getByRole('button', { name: /diğer işlemler$/ }));
    expect(screen.getByRole('menuitem', { name: 'Rapor' })).toBeTruthy();
    fireEvent.click(satir(t, '2 · Ø20'));
    expect(await screen.findByText('2 · Ø20: yetersiz veri. 4 ölçüm var, en az 5 gerekir; o sayıya kadar endeks ve grafik gösterilmez.')).toBeTruthy();
    expect(screen.queryByText('Bireysel değerler (I) grafiği')).toBeNull();
    expect(within(satir(t, '2 · Ø20')).getByText('Veri az')).toBeTruthy();
    expect(within(satir(t, '2 · Ø20')).getAllByText('—').length).toBeGreaterThanOrEqual(4);
    fireEvent.click(satir(t, '3 · Ø30'));
    expect(await screen.findByText('3 · Ø30: emirlerde girilmiş sayısal ölçüm yok.')).toBeTruthy();
  });

  it('tek taraflı sınırda olmayan sınır sıfır sayılmaz', async () => {
    kmAc('olcum-analizi', MUAYENECI, {}, secenek());
    fireEvent.click(satir(await parcaSec(), '4 · Ø40'));
    const a = within(await screen.findByRole('region', { name: 'ORN-07: 4 · Ø40' }));
    expect(a.getByText(/^LSL —, USL 10,1/)).toBeTruthy();
    expect(a.getByText('Tolerans dışı').parentElement!.textContent).toBe('1Tolerans dışı');
    expect(a.getByText('1 ölçüm sınır dışında.')).toBeTruthy();
  });

  it('yeni revizyon önce seçilir; eski revizyonun resmi de açılır', async () => {
    kmAc('olcum-analizi', MUAYENECI, {}, secenek([resim(5, { revizyon: 'A', eski: true }), resim(3)]));
    await parcaSec();
    const secim = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Resim' });
    expect([...secim.options].map((o) => o.textContent)).toEqual(['Deneme resim · Rev B', 'Deneme resim · Rev A (eski)']);
    expect(secim.value).toBe('3');
    fireEvent.change(secim, { target: { value: '5' } });
    expect(await screen.findByText(/Deneme resim · Rev A · Emirlerde girilen/)).toBeTruthy();
  });

  it('resim ya da parça değişince seçili karakteristik kapanır; arşivli ve balonsuz resim seçeneklere girmez', async () => {
    const s = secenek([resim(5, { revizyon: 'A', eski: true }), resim(3), resim(8, { ad: 'Arşivli', aktif: false }), resim(9, { ad: 'Balonsuz', balonlar: [] })]);
    s.parcalar!.push({ malzemeNo: 9, kod: 'ORN-09', ad: 'Deneme kapak', aktif: true });
    s.studyo!.ozetler!.push({ malzemeNo: 9, resim: 1, model: 0, balon: 4, numunePlani: 0, merkezde: 1 });
    s.studyo!.parcalar![9] = { resimler: [resim(12, { malzemeNo: 9 })], alinmamis: 0, operasyonlar: [], numunePlanlari: [] };
    kmAc('olcum-analizi', MUAYENECI, {}, s);
    fireEvent.click(satir(await parcaSec(), '1 · Ø10'));
    expect(await screen.findByRole('region', { name: 'ORN-07: 1 · Ø10' })).toBeTruthy();
    const secim = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Resim' });
    expect(secim.options.length).toBe(2);
    fireEvent.change(secim, { target: { value: '5' } });
    await screen.findByText(/Deneme resim · Rev A · Emirlerde girilen/);
    const eskiTablo = within(await screen.findByRole('table', { name: 'Proses yeterliliği' }));
    expect(screen.queryByRole('region', { name: /^ORN-07: / })).toBeNull();
    fireEvent.click(satir(eskiTablo, '1 · Ø10'));
    expect(await screen.findByRole('region', { name: 'ORN-07: 1 · Ø10' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Parça/ }));
    fireEvent.click(await within(await screen.findByRole('listbox')).findByText('ORN-09'));
    await waitFor(() => { expect(screen.queryByRole('combobox', { name: 'Resim' })).toBeNull(); });
    await screen.findByRole('table', { name: 'Proses yeterliliği' });
    expect(screen.queryByRole('region', { name: /^ORN-0\d: / })).toBeNull();
  });

  it('değerlendirme yazısındaki eşik ayardan gelir', async () => {
    const s = secenek();
    s.studyo!.yeterlilik!.esikler = { ppkEnAz: 2.75, enAzOlcum: 5 };
    kmAc('olcum-analizi', MUAYENECI, {}, s);
    fireEvent.click(satir(await parcaSec(), '1 · Ø10'));
    const a = within(await screen.findByRole('region', { name: 'ORN-07: 1 · Ø10' }));
    expect(a.getByText(/2,75/)).toBeTruthy();
    expect(a.queryByText(/1,33/)).toBeNull();
  });

  it('değer yazılmaz: eski seri salt okunur, yöneticide de ekleme ve silme yok', async () => {
    kmAc('olcum-analizi', YONETICI, ESKI);
    const eski = within(await screen.findByRole('region', { name: 'Eski kayıt' }));
    fireEvent.click(satir(eski, 'Ø10'));
    expect(await eski.findByText('Bireysel değerler (I) grafiği')).toBeTruthy();
    expect(eski.getByText(/\| Eski kayıt$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /ekle|^Sil$|Kaydet/ })).toBeNull();
  });

  it('parça sayfasından gelen bağlantı eski seriyi açar', async () => {
    kmAc('olcum-analizi?ac=ORN-07%7C%C3%B810', YONETICI, ESKI);
    expect(await screen.findByRole('region', { name: 'ORN-07: Ø10' })).toBeTruthy();
  });
});
