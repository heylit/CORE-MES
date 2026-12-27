import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { SurelerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { json, ornekDurum, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
// 4097: Süreler ortak ızgaradır; adım satırı Tablo'nun satır anahtarıyla (adım kimliği) bulunur.
const satirAl = (tablo: HTMLElement, adimId: number): HTMLElement | null => tablo.querySelector<HTMLElement>(`tr[data-satir="${String(adimId)}"]`);
const satirBekle = (tablo: HTMLElement, adimId: number): Promise<HTMLElement> => vi.waitFor(() => {
  const s = satirAl(tablo, adimId);
  if (s === null) throw new Error(`adım ${String(adimId)} satırı yok`);
  return s;
});


// 2564 a: Gerçekleşen hücresinde ortanca, ölçüm sayısı ve aralık; Kabul et ortancayı ister; hücrede sapma %; süzgeçler; plan sütunu yalnız
// plan teorikten farklıysa. Veriler uydurmadır.
beforeEach(() => { try { window.localStorage.clear(); } catch { /* depo kapalı */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const adim = (id: string, seq: number, opId: string) => ({
  id, seq, opNo: seq, opId, name: 'Adım', stationId: null, machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10, proc: 2, chg: null, cycle: 2,
  dep: 'bagimli' as const, depQty: null, rejectPct: 0, split: 'tek' as const, minLot: null, resetup: true, alts: [], altTimes: {}, digerAdaylar: [], ins: [], outs: [],
});
function durum(): DurumCevabi {
  const d = ornekDurum();
  d.opdefs = [
    { id: '21', code: 'TOR', abbr: 'T', name: 'Tornalama', group: 'talasli', groupName: 'Talaşlı', stationId: null, setup: 30, cycle: 5, aktif: true },
    { id: '22', code: 'FRZ', abbr: 'F', name: 'Frezeleme', group: 'talasli', groupName: 'Talaşlı', stationId: null, setup: 20, cycle: 4, aktif: true },
  ];
  d.items = [...(d.items ?? []), { id: '13', kayitNo: 13, code: 'MM-0013', name: 'Örnek flanş', type: 'mamul', unit: 'adet', cost: null, stock: null, min: null,
    aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true }];
  const r11 = { base: null, steps: [adim('a', 10, '21'), adim('b', 20, '22')] };
  const r13 = { base: null, steps: [adim('c', 10, '22')] };
  d.routes = { 11: r11, 13: r13 };
  d.routeRevs = [
    { id: '7', itemId: '11', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: r11 },
    { id: '8', itemId: '13', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: r13 },
  ];
  return d;
}
const satir = (adimId: number, opNo: number, opId: number, kod: string, ek: Partial<SurelerCevabi['adimlar'][number]> = {}) => ({
  adimId, opNo, sira: opNo / 10, ad: kod, operasyonTipi: { id: opId, kod, ad: kod }, kaynak: null,
  teorik: { hazirlikDk: '10', islemDk: '2', degisimDk: null, degisimOraniYuzde: null },
  sonKayit: { hazirlik: null, islem: null, degisim: null }, olcum: { hazirlik: null, islem: null, degisim: null },
  ozet: { hazirlik: null, islem: null, degisim: null },
  etkin: { hazirlikDk: '10', birimSureDk: '2', islemDk: '2', degisimDk: '0', degisimOraniYuzde: null }, fason: false, ...ek,
});
const sureler = (rev: number, malzemeId: number, adimlar: SurelerCevabi['adimlar']): SurelerCevabi => ({
  revizyon: { id: rev, harf: 'A', durum: 'yururlukte', malzemeId }, makineId: null, adimlar,
});
const OLCUM = { id: 90, sureDk: '2.6', kaynak: 'terminal' as const, isEmriId: 5, makineId: 3, yazan: { id: 1, ad: 'Deneme' }, zaman: '2026-11-09T08:00:00.000Z' };
// MM-0001 OP 10: işlem ölçümü 5 kez, ortanca 2,6 (teorik 2 → +%30, eşik üstü); OP 20: tek ölçüm 2,1 (+%5). MM-0013: ölçüm yok, plan farklı.
const kur = (kisi = YONETICI) => sunucuKur(kisi, {
  durum: durum(),
  yazmalar: {
    'GET /rota/revizyonlar/7/sureler': () => json(200, sureler(7, 11, [
      satir(41, 10, 21, 'TOR', {
        sonKayit: { hazirlik: null, islem: 90, degisim: null }, olcum: { hazirlik: null, islem: OLCUM, degisim: null },
        ozet: { hazirlik: null, islem: { n: 5, ortancaDk: '2.6', enAzDk: '2.4', enCokDk: '3.1' }, degisim: null },
      }),
      satir(42, 20, 22, 'FRZ', {
        sonKayit: { hazirlik: null, islem: 91, degisim: null }, olcum: { hazirlik: null, islem: { ...OLCUM, id: 91, sureDk: '2.1', kaynak: 'elle' }, degisim: null },
        ozet: { hazirlik: null, islem: { n: 1, ortancaDk: '2.1', enAzDk: '2.1', enCokDk: '2.1' }, degisim: null },
      }),
    ])),
    'GET /rota/revizyonlar/8/sureler': () => json(200, sureler(8, 13, [
      satir(43, 10, 22, 'FRZ', { etkin: { hazirlikDk: '15', birimSureDk: '2', islemDk: '2', degisimDk: null, degisimOraniYuzde: null } }),
    ])),
    'POST /rota/adimlar/41/gerceklesen-sure/kabul': () => json(200, { taslak: { id: 9, durum: 'taslak', surum: 2 }, sureler: sureler(7, 11, []), uyari: null }),
  },
});

async function ac(kisi = YONETICI) {
  const istekler = kur(kisi);
  rrAc('/recete-rota/sureler');
  const bolge = await screen.findByRole('region', { name: 'Süreler' });
  const tablo = await within(bolge).findByRole('table', { name: 'Süreler' });
  await satirBekle(tablo, 41);
  await satirBekle(tablo, 43);
  return { istekler, bolge, tablo };
}

describe('2564 a Süreler ölçüm özeti', () => {
  it('hücre ortancayı virgülle, n ve aralığı, sapma yüzdesini gösterir; tek ölçümde az ölçüm uyarısı vardır', async () => {
    const { tablo } = await ac();
    const op10 = (satirAl(tablo, 41) as HTMLElement);
    expect(within(op10).getByRole('textbox', { name: 'Gerçekleşen işlem dakika, MM-0001 OP 10' })).toHaveProperty('value', '2,6');
    expect(op10.textContent).toContain('5 ölçüm · 2,4–3,1');
    expect(op10.textContent).toContain('+%30');
    expect(op10.textContent).not.toContain('az ölçüm');
    const op20 = (satirAl(tablo, 42) as HTMLElement);
    expect(op20.textContent).toContain('1 ölçüm');
    expect(op20.textContent).toContain("3'ten az ölçüm");
    expect(within(op20).getByTitle(/3'ten az ölçümden/)).toBeTruthy();
    expect(within(op10).getByTitle(/±%15 üstü uyarıdır/)).toBeTruthy();
    expect(op20.textContent).toContain('+%5');
  });

  it('Kabul et ortancayı ister: gövdede deger ortanca ve pencerenin son ölçümü', async () => {
    const { istekler, tablo } = await ac();
    const op10 = (satirAl(tablo, 41) as HTMLElement);
    fireEvent.click(within(op10).getByRole('button', { name: 'İşlem ortancasını kabul et, MM-0001 OP 10' }));
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/rota/adimlar/41/gerceklesen-sure/kabul')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/rota/adimlar/41/gerceklesen-sure/kabul')?.govde)
      .toEqual({ tur: 'islem', olcumId: 90, deger: 'ortanca', makineId: null, okunanId: 90 });
  });

  it('süzgeçler: bekleyen ölçümü olanlar ve eşiği aşanlar', async () => {
    const { bolge, tablo } = await ac();
    const cipler = within(bolge).getByRole('group', { name: 'Ölçüm süzgeci' });
    fireEvent.click(within(cipler).getByRole('button', { name: 'Bekleyen ölçümü olanlar' }));
    expect(satirAl(tablo, 42)).not.toBeNull();
    expect(satirAl(tablo, 43)).toBeNull();
    fireEvent.click(within(cipler).getByRole('button', { name: "Teorikten %15'ten fazla sapanlar" }));
    expect(satirAl(tablo, 41)).not.toBeNull();
    expect(satirAl(tablo, 42)).toBeNull();
    expect(satirAl(tablo, 43)).toBeNull();
  });

  it('plan sütunu yalnız plan teorikten farklıysa açılır ve yalnız o satırda dolar', async () => {
    const { tablo } = await ac();
    await within(tablo).findByRole('columnheader', { name: 'Plan' });
    const farkli = (satirAl(tablo, 43) as HTMLElement);
    expect(farkli.textContent).toContain('Teorikten farklı');
    expect(farkli.textContent).toContain('hazırlık + ayar 15');
    expect((satirAl(tablo, 41) as HTMLElement).textContent).not.toContain('Teorikten farklı');
  });

  it('plan teorikle aynıysa Plan sütunu yoktur', async () => {
    kur2();
    rrAc('/recete-rota/sureler');
    const tablo = await within(await screen.findByRole('region', { name: 'Süreler' })).findByRole('table', { name: 'Süreler' });
    await satirBekle(tablo, 41);
    expect(within(tablo).queryByRole('columnheader', { name: 'Plan' })).toBeNull();
  });
});

const kur2 = () => sunucuKur(YONETICI, {
  durum: durum(),
  yazmalar: {
    'GET /rota/revizyonlar/7/sureler': () => json(200, sureler(7, 11, [satir(41, 10, 21, 'TOR')])),
    'GET /rota/revizyonlar/8/sureler': () => json(200, sureler(8, 13, [satir(43, 10, 22, 'FRZ')])),
  },

});

describe('3165 a Süreler yetkisi', () => {
  it('3165 a: gerçekleşen süre eylemi olmayan Kabul et ve süre girişini görmez, istek gitmez', async () => {
    const { istekler, tablo } = await ac({ ...YONETICI, islemler: YONETICI.islemler.filter((i) => i !== 'rota.sure-kabul') });
    const satirEl = (satirAl(tablo, 41) as HTMLElement);
    expect(within(satirEl).queryByRole('button', { name: /ortancasını kabul et/ })).toBeNull();
    expect(within(satirEl).queryByLabelText(/^Gerçekleşen .* dakika/)).toBeNull();
    expect(istekler.filter((i) => i.yontem === 'POST')).toEqual([]);
  });
});

// 4097: Süreler ortak veri ızgarasıdır: sütun sıralaması ürünler arası adımlara uygulanır, sütun süzgeci satırları daraltır ve
// sayacı yazar, Görünüm'de ürüne göre gruplanır, yürürlükte revizyonu olmayan ürün tablonun üstünde tek notla yazılır; telefonda
// kayıt kartında operasyon, kaynak, teorik ve gerçekleşen kalır.
const sira = (tablo: HTMLElement) => Array.from(tablo.querySelectorAll<HTMLElement>('tr[data-satir]')).map((t) => t.dataset.satir);

describe('4097 Süreler ortak ızgara', () => {
  it('gerçekleşen sütununa göre sıralama ortancayı kullanır; boş ortanca sonda kalır', async () => {
    const { tablo } = await ac();
    expect(sira(tablo)).toEqual(['41', '42', '43']);
    fireEvent.click(within(tablo).getByRole('button', { name: 'Gerçek işlem' }));
    expect(sira(tablo)).toEqual(['42', '41', '43']);
  });

  it('sütun süzgeci satırları daraltır, sayaç süzüleni yazar; Süzgeci temizle hepsini geri getirir', async () => {
    const { bolge, tablo } = await ac();
    expect(within(bolge).getByRole('status', { name: 'Adım sayısı' }).textContent).toContain('3 adım');
    fireEvent.click(within(tablo).getByRole('button', { name: 'Operasyon sütunu' }));
    const girdi = screen.getByRole('searchbox', { name: 'Operasyon süzgeci' });
    fireEvent.change(girdi, { target: { value: 'FRZ' } });
    expect(sira(tablo)).toEqual(['42', '43']);
    expect(within(bolge).getByRole('status', { name: 'Adım sayısı' }).textContent).toContain('2 / 3 adım');
    fireEvent.change(girdi, { target: { value: 'yok-boyle' } });
    fireEvent.keyDown(girdi, { key: 'Enter' });
    fireEvent.click(await within(bolge).findByRole('button', { name: 'Süzgeci temizle' }));
    expect(sira(await within(bolge).findByRole('table', { name: 'Süreler' }))).toEqual(['41', '42', '43']);
  });

  it('Görünüm menüsünde ürüne göre gruplanır', async () => {
    const { bolge, tablo } = await ac();
    expect(tablo.querySelectorAll('tr.tc-tablo-grup')).toHaveLength(0);
    fireEvent.click(within(bolge).getByRole('radio', { name: 'Ürün' }));
    const gruplar = Array.from(tablo.querySelectorAll('tr.tc-tablo-grup')).map((t) => t.textContent ?? '');
    expect(gruplar).toHaveLength(2);
    expect(gruplar[0]).toContain('MM-0001');
    expect(gruplar[1]).toContain('MM-0013 Örnek flanş');
  });

  it('yürürlükte revizyonu olmayan ürün tablonun üstünde notla yazılır, süresi okunmaz', async () => {
    const d = durum();
    d.routeRevs = (d.routeRevs ?? []).filter((r) => r.itemId === '11');
    const istekler = sunucuKur(YONETICI, { durum: d, yazmalar: { 'GET /rota/revizyonlar/7/sureler': () => json(200, sureler(7, 11, [satir(41, 10, 21, 'TOR')])) } });
    rrAc('/recete-rota/sureler');
    const bolge = await screen.findByRole('region', { name: 'Süreler' });
    await satirBekle(await within(bolge).findByRole('table', { name: 'Süreler' }), 41);
    expect(bolge.textContent).toContain('Yürürlükteki rota revizyonu olmayan ürünler (1): MM-0013.');
    expect(istekler.some((i) => i.yol === '/rota/revizyonlar/8/sureler')).toBe(false);
  });

  it('telefonda kayıt kartı: operasyon, kaynak, teorik ve gerçekleşen görünür; rev ürünün altındadır', async () => {
    vi.stubGlobal('matchMedia', (s: string) => ({ matches: s === '(max-width: 767px)' || s === '(max-width: 1023px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { tablo } = await ac();
    const op10 = satirAl(tablo, 41) as HTMLElement;
    const gizli = (a: string) => op10.querySelector(`td[data-sutun="${a}"]`)?.hasAttribute('data-kart-gizli');
    expect(['operasyon', 'kaynak', 't-islem', 'g-islem'].map(gizli)).toEqual([false, false, false, false]);
    expect(op10.querySelector('td[data-sutun="rev"]')).toBeNull();
  });

  it('ürün ararken bölüm yeniden kurulmaz: kutu odağını yitirmez, arama durur (5237)', async () => {
    sunucuKur(YONETICI, { durum: durum() });
    rrAc('/recete-rota/sureler');
    const kutu = await screen.findByRole<HTMLInputElement>('searchbox', { name: 'Ürün ara' });
    kutu.focus();
    for (const metin of ['f', 'fl']) fireEvent.change(kutu, { target: { value: metin } });
    expect(kutu.isConnected).toBe(true);
    expect(document.activeElement).toBe(kutu);
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Ürün ara' }).value).toBe('fl');
  });
});
