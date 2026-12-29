import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu, TABLO_KATALOGU } from './test-veri.ts';

// Rota tablosunun ekranı: yazılan hücrenin sunucuya giden kayda kadar izi. Sahte sunucu revizyonları, sürümleri ve adım kimliklerini kendisi tutar.
// Ekran kapanınca bekleyen kayıtlar sırayla gönderilir; bitmeden yeni sunucu kurulursa sonraki testin istek listesine düşerler.
let sonIstekler: readonly unknown[] = [];
const kayitlarBitsin = async () => {
  for (let onceki = -1; onceki !== sonIstekler.length;) {
    onceki = sonIstekler.length;
    await new Promise((r) => { setTimeout(r, 25); });
  }
};
afterEach(async () => {
  cleanup();
  await kayitlarBitsin();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ }
});

const BEKLE = { timeout: 6000 };
const SURE = 40_000;
type Rev = ReturnType<typeof revizyonOrnegi>;
type RotaAdimi = Rev['data']['steps'][number];
interface Kaynak { tur: 'istasyon' | 'fason'; id: number | null }
interface GidenAdim {
  opNo: number | null; operasyonTipiId: number; ad: string; kaynak: Kaynak | null; ayarSuresiDk: number | null; islemSuresiDk: number | null; terminGun: number | null; dal: string | null; birlesen: string[]; adetCarpani?: number | null;
  bilesenler: { malzemeId: number; miktar: number; fireYuzde: number }[];
}
const adim = (opNo: number, ek: Partial<RotaAdimi> = {}): RotaAdimi => adimOrnegi({ id: `o${String(opNo)}`, seq: opNo, opNo, ins: [], ...ek });
const rev = (urun: string, id: string, no: string, status: Rev['status'], steps: RotaAdimi[], surum = 1): Rev => ({ ...revizyonOrnegi(id, no, status, surum, steps), itemId: urun });
const kart = (id: string, code: string, type: 'mamul' | 'yari') => ({ ...TABLO_KATALOGU.items[0]!, id, kayitNo: Number(id), code, name: `Örnek ${code}`, type });
const giren = (itemId: string, qty = 1) => ({ itemId, qty, scrap: 0 });

// Mamul (11) üç adımlıdır; 13 ve 14 onun alt parçalarıdır.
const TEK = () => [rev('11', '71', 'A', 'taslak', [adim(10), adim(20, { opId: '22', name: 'Frezeleme', stationId: '32', proc: 6 }), adim(30, { opId: '27', name: 'Taşlama', proc: 7 })])];
const UCLU = (d13: Rev['status'] = 'taslak', d14: Rev['status'] = 'taslak') => [
  rev('11', '71', 'A', 'taslak', [adim(10, { ins: [giren('13'), giren('14')] }), adim(20, { opId: '22', name: 'Frezeleme', stationId: '32', proc: 6 })]),
  rev('13', '73', 'A', d13, [adim(10), adim(20, { opId: '27', name: 'Taşlama', proc: 7 })]), rev('14', '74', 'A', d14, [adim(10), adim(20, { opId: '27', name: 'Taşlama', proc: 8 })]),
];

function sunucu(ilk: Rev[], kisi = YONETICI) {
  const s = { revler: ilk, numarala: false, no: 90, red: new Map<string, () => Response>(), kayittanOnce: null as ((id: string) => void) | null };
  const bul = (id: string) => s.revler.find((r) => r.id === id);
  const oku = (): DurumCevabi => ({
    ...rotaDurumu(s.revler), ...TABLO_KATALOGU, items: [...TABLO_KATALOGU.items, kart('19', 'ORN-MM-19', 'mamul')],
    routes: Object.fromEntries(s.revler.filter((r) => r.status === 'yururlukte').map((r) => [r.itemId, r.data])),
  });
  const kaydet = (id: string) => (g: unknown): Response => {
    s.kayittanOnce?.(id);
    const r = bul(id)!; const v = g as { surum: number; adimlar: GidenAdim[] };
    const red = s.red.get(id);
    if (red) return red();
    if (r.status !== 'taslak') return json(409, { kod: 'CAKISMA', mesaj: 'Revizyon onay bekliyor; değişmez.' });
    if (v.surum !== r.surum) return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka yerde değişti.', ayrinti: { neden: 'eski-surum' } });
    let son = Math.max(0, ...r.data.steps.map((x) => x.opNo ?? 0));
    r.data.steps = v.adimlar.map((x, i) => {
      const opNo = s.numarala ? (i + 1) * 10 : x.opNo ?? (son += 10);
      const fason = x.kaynak?.tur === 'fason';
      return adim(opNo, {
        seq: (i + 1) * 10, opId: String(x.operasyonTipiId), name: x.ad, stationId: x.kaynak?.tur === 'istasyon' ? String(x.kaynak.id) : null, fason, fasonId: fason && x.kaynak!.id !== null ? String(x.kaynak!.id) : null,
        setup: x.ayarSuresiDk, proc: x.islemSuresiDk, cycle: x.islemSuresiDk, terminGun: x.terminGun, dal: x.dal, birlesen: x.birlesen, adetCarpani: x.adetCarpani ?? null, ins: x.bilesenler.map((b) => ({ itemId: String(b.malzemeId), qty: b.miktar, scrap: b.fireYuzde })),
      } as Partial<RotaAdimi>);
    });
    r.surum++;
    return json(200, { id: Number(id), durum: 'taslak', surum: r.surum });
  };
  const yazmalar: Record<string, (g: unknown) => Response> = {};
  for (const urun of ['11', '13', '14']) {
    yazmalar[`POST /rota/urunler/${urun}/taslak-ac`] = (g) => {
      const kaynak = bul(String((g as { kaynak: { revizyonId?: number } }).kaynak.revizyonId));
      const id = String(s.no++);
      s.revler.push(rev(urun, id, 'B', 'taslak', structuredClone(kaynak?.data.steps ?? [])));
      return json(200, { id: Number(id), durum: 'taslak', surum: 1 });
    };
  }
  for (let i = 71; i < 100; i++) {
    const id = String(i);
    yazmalar[`POST /rota/revizyonlar/${id}/kaydet`] = kaydet(id);
    yazmalar[`POST /rota/revizyonlar/${id}/iptal`] = () => { const r = bul(id)!; s.revler = s.revler.filter((x) => x !== r); return json(200, { id: i, durum: 'iptal', surum: r.surum + 1 }); };
  }
  const istekler = sunucuKur(kisi, { durum: () => json(200, structuredClone(oku())), yazmalar });
  sonIstekler = istekler;
  const yazilan = () => istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/rota/')).map((i) => i.yol.replace(/^\/rota\/(urunler|revizyonlar)\//, ''));
  const sonGovde = () => (istekler.filter((i) => i.yol.endsWith('/kaydet')).at(-1)!.govde as { adimlar: GidenAdim[] }).adimlar;
  const steps = (id: string) => bul(id)!.data.steps;
  return { s, bul, steps, yazilan, sonGovde };
}

/* ---------------- tabloda gezme ---------------- */

const tablo = () => screen.getByRole('grid', { name: 'Rota tablosu' });
const sutunNo = (ad: string) => Number(within(tablo()).getByRole('columnheader', { name: ad }).dataset.c);
// Satır, içindeki yazıyla bulunur; `parca` verilirse o parçanın başlığından sonrası aranır.
const satirNo = (metin: string, parca?: string) => {
  const l = [...tablo().querySelectorAll<HTMLElement>('tbody tr[data-r]')];
  const bas = parca === undefined ? 0 : l.findIndex((x) => x.classList.contains('tc-ht-ara') && x.textContent.includes(parca)) + 1;
  const x = l.slice(bas).find((y) => y.textContent.includes(metin));
  if (!x) throw new Error(`Satır yok: ${metin}`);
  return Number(x.dataset.r);
};
const hucre = (satir: number, ad: string) => tablo().querySelector<HTMLElement>(`td[data-r="${String(satir)}"][data-c="${String(sutunNo(ad))}"]`)!;
const bas = (satir: number, ad: string, ek = {}) => { const h = hucre(satir, ad); fireEvent.pointerDown(h, { button: 0, pointerType: 'mouse', ...ek }); fireEvent.pointerUp(h); };
const tus = (key: string, ek = {}) => { fireEvent.keyDown(tablo(), { key, ...ek }); };
const giris = () => tablo().querySelector<HTMLInputElement>('.tc-ht-giris > input')!;
const yaz = (metin: string, bitis = 'Enter') => { tus('F2'); fireEvent.change(giris(), { target: { value: metin } }); fireEvent.keyDown(giris(), { key: bitis }); };
const pano = (metin = '') => { const d = { metin, getData: () => d.metin, setData: (_t: string, m: string) => { d.metin = m; } }; return d; };
const olay = (ad: 'copy' | 'cut' | 'paste', d: ReturnType<typeof pano>) => { fireEvent(tablo(), createEvent[ad](tablo(), { clipboardData: d })); return d; };
const yapistir = (m: string) => { olay('paste', pano(m)); };
const durumSatiri = () => tablo().parentElement!.querySelector('[role="status"]')!.textContent;
const hali = (satir: number, ad: string) => hucre(satir, ad).dataset.hal;
const sessiz = (ms = 1300) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
const ac = async () => {
  rrAc('/recete-rota/schema?urun=11');
  const b = await screen.findByRole('region', { name: 'Ürün ve rotalar' }, BEKLE);
  fireEvent.click(await within(b).findByRole('button', { name: 'Tablo' }, BEKLE));
  await screen.findByRole('grid', { name: 'Rota tablosu' }, BEKLE);
  return b;
};

describe('5358 rota tablosu ekranı', () => {
  it('T1: Excel listesinde hatalı kodun satırı bekler, ötekiler kaydolur; düzelince o da eksiksiz gider', async () => {
    const { steps, sonGovde } = sunucu(TEK());
    const b = await ac();
    bas(satirNo('Operasyon yaz'), 'Operasyon');
    yapistir('FRZ\tFreze 1\t15\t2,5\nYOKOP\tTorna 1\t20\t3\nTAS\tTorna 1\t10\t4');
    await waitFor(() => { expect(steps('71')).toHaveLength(5); }, BEKLE);
    expect(sonGovde().slice(3).map((x) => [x.operasyonTipiId, x.kaynak?.id, x.ayarSuresiDk, x.islemSuresiDk])).toEqual([[22, 32, 15, 2.5], [27, 31, 10, 4]]);
    await sessiz(300);
    const r = satirNo('YOKOP');
    expect(hali(r, 'Operasyon')).toBe('hata');
    expect(within(b).getByRole<HTMLButtonElement>('button', { name: /Onaya gönder/ }).disabled).toBe(true);
    bas(r, 'Operasyon');
    expect(durumSatiri()).toContain('Böyle operasyon yok');
    yaz('TRN');
    await waitFor(() => { expect(steps('71')).toHaveLength(6); }, BEKLE);
    expect(steps('71').map((x) => [x.opId, x.setup, x.proc]).slice(3)).toEqual([['22', 15, 2.5], ['21', 20, 3], ['27', 10, 4]]);
    await waitFor(() => { expect(within(b).getByRole<HTMLButtonElement>('button', { name: /Onaya gönder/ }).disabled).toBe(false); }, BEKLE);
  }, SURE);

  it('T5: kopyalanan alan aynı yere yapıştırılınca hiçbir istek gitmez, taslak açılmaz', async () => {
    const { yazilan } = sunucu([rev('11', '71', 'A', 'yururlukte', [
      adim(10, { proc: 2.75, ins: [giren('12', 0.125), giren('16', 2)] }), adim(20, { opId: '23', name: 'Isıl işlem', stationId: null, fason: true, fasonId: '41', setup: null, proc: null, terminGun: 5 }), adim(30, { opId: '22', name: 'Frezeleme', stationId: '32' }),
    ])]);
    await ac();
    bas(satirNo('OP 10'), 'Operasyon');
    bas(satirNo('OP 30'), 'Girenler', { shiftKey: true });
    const d = olay('copy', pano());
    expect(d.metin).toContain('2,75');
    expect(d.metin).toContain('HM-0012 x0,125; HM-0016 x2');
    yapistir(d.metin);
    await sessiz();
    expect(yazilan()).toEqual([]);
  }, SURE);

  it('T6: fason satıra süre yazılmaz ve sayısı söylenir; adım içe dönmez', async () => {
    const { steps } = sunucu([rev('11', '71', 'A', 'taslak', [adim(10), adim(20, { opId: '23', name: 'Isıl işlem', stationId: null, fason: true, fasonId: '41', setup: null, proc: null, terminGun: 5 }), adim(30)])]);
    await ac();
    bas(satirNo('OP 10'), 'İşlem dk');
    yapistir('11\n12\n13');
    expect(durumSatiri()).toContain('1 hücre yazılmadı');
    await waitFor(() => { expect(steps('71').map((x) => x.proc)).toEqual([11, null, 13]); }, BEKLE);
    expect(steps('71')[1]).toMatchObject({ fason: true, fasonId: '41', terminGun: 5 });
  }, SURE);

  it('T7: üç parçaya yapıştırma tek Ctrl+Z ile döner, Yinele hepsini yeniden yazar; açılan taslak silinir', async () => {
    const { s, steps, bul } = sunucu(UCLU('taslak', 'yururlukte'));
    await ac();
    const parca = (p: string) => [satirNo('OP 10', p), satirNo('OP 20', p)].map((r) => hucre(r, 'İşlem dk').textContent);
    const hepsi = () => [parca('MM-0001'), parca('ORN-YM-13'), parca('ORN-YM-14')].flat();
    const once = hepsi();
    expect(once).toEqual(['5', '6', '5', '7', '5', '8']);
    // Seçim üç parçaya yayılır: başlıklar atlanır, boş ekleme satırına denk gelen satır boş kalır.
    bas(satirNo('OP 10', 'MM-0001'), 'İşlem dk');
    bas(satirNo('OP 20', 'ORN-YM-14'), 'İşlem dk', { shiftKey: true });
    yapistir('41\n42\n\n43\n44\n\n45\n46');
    await waitFor(() => { expect(hepsi()).toEqual(['41', '42', '43', '44', '45', '46']); }, BEKLE);
    await waitFor(() => { expect([steps('71')[0]!.proc, steps('73')[1]!.proc, s.revler.find((r) => r.itemId === '14' && r.status === 'taslak')?.data.steps[1]?.proc]).toEqual([41, 44, 46]); }, BEKLE);
    expect(bul('74')!.data.steps[1]!.proc).toBe(8);
    await sessiz(300);
    tus('z', { ctrlKey: true });
    await waitFor(() => { expect(hepsi()).toEqual(once); }, BEKLE);
    await waitFor(() => { expect([steps('71')[0]!.proc, steps('73')[1]!.proc, s.revler.some((r) => r.itemId === '14' && r.status === 'taslak')]).toEqual([5, 7, false]); }, BEKLE);
    await sessiz(300);
    tus('y', { ctrlKey: true });
    await waitFor(() => { expect(hepsi()).toEqual(['41', '42', '43', '44', '45', '46']); }, BEKLE);
  }, SURE);

  it('T9: ortadaki parça reddedilirse ötekiler kaydolur, neden parçanın başlığında yazar; Yeniden dene onu yazar', async () => {
    const { s, steps, yazilan } = sunucu(UCLU());
    s.red.set('73', () => json(422, { kod: 'GECERSIZ', mesaj: 'Örnek ret.' }));
    await ac();
    for (const p of ['MM-0001', 'ORN-YM-13', 'ORN-YM-14']) { bas(satirNo('OP 10', p), 'İşlem dk'); yaz('33'); }
    await waitFor(() => { expect([steps('71')[0]!.proc, steps('74')[0]!.proc]).toEqual([33, 33]); }, BEKLE);
    const baslik = () => tablo().querySelector<HTMLElement>(`tr[data-r="${String(satirNo('ORN-YM-13'))}"]`)!;
    const uyari = () => within([...tablo().querySelectorAll<HTMLElement>('tr.tc-ht-ara')].find((x) => x.querySelector('b')?.textContent === 'ORN-YM-13') ?? baslik()).getByRole('alert');
    await waitFor(() => { expect(uyari().textContent).toContain('Örnek ret.'); }, BEKLE);
    expect(steps('73')[0]!.proc).toBe(5);
    s.red.clear();
    const once = yazilan().length;
    fireEvent.click(within(uyari()).getByRole('button', { name: /Yeniden dene/ }));
    await waitFor(() => { expect(steps('73')[0]!.proc).toBe(33); }, BEKLE);
    expect(yazilan().slice(once)).toEqual(['73/kaydet']);
  }, SURE);

  it('T10: başkası araya adım ekleyip birini silince yazılanlar durur; Yeniden uygula doğru operasyona yazar, bulunmayan listede kalır', async () => {
    const { s, bul, steps } = sunucu(TEK());
    const b = await ac();
    s.kayittanOnce = () => {
      s.kayittanOnce = null;
      const r = bul('71')!;
      r.data.steps = [adim(40, { seq: 10, opId: '24', name: 'Giriş kalite kontrol' }), { ...r.data.steps[0]!, seq: 20 }, { ...r.data.steps[2]!, seq: 30 }];
      r.surum++;
    };
    bas(satirNo('OP 10'), 'İşlem dk');
    yapistir('51\n52\n53');
    const uygula = await within(b).findByRole('button', { name: /Yeniden uygula/ }, BEKLE);
    expect(within(b).getByRole<HTMLButtonElement>('button', { name: /Onaya gönder/ }).disabled).toBe(true);
    fireEvent.click(uygula);
    await waitFor(() => { expect(steps('71').map((x) => [x.opId, x.proc])).toEqual([['24', 5], ['21', 51], ['27', 53]]); }, BEKLE);
    expect(within(b).getByRole('alert', { name: /kaydolmayan yazılar/ }).textContent).toContain('Frezeleme: İşlem dk 52');
    fireEvent.click(within(b).getByRole('button', { name: /^Bırak/ }));
    await waitFor(() => { expect(within(b).queryByRole('button', { name: /^Bırak/ })).toBeNull(); }, BEKLE);
  }, SURE);

  it('T11: onaydaki parça yazılmaz ve adıyla söylenir, hiza bozulmaz', async () => {
    const { steps, yazilan } = sunucu(UCLU('onay'));
    await ac();
    bas(satirNo('OP 10', 'ORN-YM-13'), 'İşlem dk');
    bas(satirNo('OP 20', 'ORN-YM-14'), 'İşlem dk', { shiftKey: true });
    yapistir('61\n62\n63\n64');
    expect(durumSatiri()).toContain('ORN-YM-13 değişmez');
    await waitFor(() => { expect(steps('74').map((x) => x.proc)).toEqual([63, 64]); }, BEKLE);
    await sessiz(300);
    expect(steps('73').map((x) => x.proc)).toEqual([5, 7]);
    expect(yazilan().filter((x) => x.startsWith('73'))).toEqual([]);
  }, SURE);

  it('T11: onaydaki parçanın sonuna yapıştırılan fazla satır rotaya eklenmez, yazılmadığı söylenir', async () => {
    const { steps, yazilan } = sunucu(UCLU('onay'));
    await ac();
    bas(satirNo('OP 20', 'ORN-YM-13'), 'Operasyon');
    yapistir('FRZ\nTAS\nTRN');
    expect(durumSatiri()).toContain('ORN-YM-13 değişmez');
    await sessiz();
    expect([yazilan(), steps('73').length]).toEqual([[], 2]);
  }, SURE);

  it('T12: kayıt gelip yeni adım numara alınca kırmızı hücre ve seçim aynı satırda kalır', async () => {
    const { steps } = sunucu(TEK());
    await ac();
    bas(satirNo('OP 20'), 'İşlem dk');
    yaz('1.234', 'Tab');
    bas(satirNo('Operasyon yaz'), 'Operasyon');
    yaz('FRZ 30 5');
    await waitFor(() => { expect(steps('71')).toHaveLength(4); }, BEKLE);
    await sessiz(400);
    expect(steps('71')[3]).toMatchObject({ opId: '22', setup: 30, proc: 5 });
    expect(hali(satirNo('OP 20'), 'İşlem dk')).toBe('hata');
    expect(hucre(satirNo('OP 20'), 'İşlem dk').textContent).toBe('1.234');
    expect(steps('71')[1]!.proc).toBe(6);
    // Excel'deki gibi sıradaki boş satıra inilir: art arda operasyon yazılır.
    expect(hucre(satirNo('Operasyon yaz'), 'Operasyon').dataset.odak).toBe('');
  }, SURE);

  it('T13: hatalı hücre Eksikler listesinin başındadır, hattaki kartta görünür; ürün değiştirirken sorulur', async () => {
    sunucu(TEK());
    const b = await ac();
    bas(satirNo('OP 30'), 'İşlem dk');
    yaz('abc');
    bas(satirNo('OP 10'), 'Operasyon');
    fireEvent.click(within(tablo().parentElement!).getByRole('button', { name: /1 yer düzeltilecek/ }));
    await waitFor(() => { expect(hucre(satirNo('OP 30'), 'İşlem dk').dataset.odak).toBe(''); }, BEKLE);
    expect(durumSatiri()).toContain('Sayı');
    fireEvent.click(within(b).getByRole('button', { name: /^Eksikler/ }));
    expect((await screen.findAllByRole('menuitem'))[0]!.textContent).toContain('abc');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.click(within(b).getByRole('button', { name: 'Yatay hat' }));
    await waitFor(() => { expect(b.querySelectorAll('[data-hk][data-yazilmayan], .tc-rr1-hk[data-yazilmayan]')).toHaveLength(1); }, BEKLE);
  }, SURE);

  it('başka adım seçiliyken hattaki Eksikler listesinden gidilen yer eksik hücrenin kendisidir', async () => {
    sunucu(TEK());
    const b = await ac();
    bas(satirNo('OP 30'), 'İşlem dk');
    yaz('abc');
    bas(satirNo('OP 10'), 'Operasyon');
    fireEvent.click(within(b).getByRole('button', { name: 'Yatay hat' }));
    const kartlar = await waitFor(() => { const l = b.querySelectorAll<HTMLElement>('.tc-rr1-hk'); expect(l.length).toBeGreaterThan(2); return l; }, BEKLE);
    fireEvent.click(kartlar[0]!);
    fireEvent.click(within(b).getByRole('button', { name: /^Eksikler/ }));
    fireEvent.click((await screen.findAllByRole('menuitem'))[0]!);
    await waitFor(() => { expect(hucre(satirNo('OP 30'), 'İşlem dk').dataset.odak).toBe(''); }, BEKLE);
  }, SURE);

  it('T14: ortak alt parça ilk değişiklikte bir kez sorulur; vazgeçince hiçbir şey yazılmaz', async () => {
    const { steps, yazilan } = sunucu([...UCLU(), rev('19', '79', 'A', 'yururlukte', [adim(10, { ins: [giren('14')] })])]);
    await ac();
    const r = () => satirNo('OP 10', 'ORN-YM-14');
    // Yazılışı ayrı, değeri aynı: rota değişmediği için soru da yoktur.
    bas(r(), 'İşlem dk');
    yapistir('5,0');
    await sessiz(300);
    expect(screen.queryByRole('dialog', { name: /Başka ürünlerde de/ })).toBeNull();
    bas(r(), 'İşlem dk');
    yaz('9');
    const p = await screen.findByRole('dialog', { name: /Başka ürünlerde de/ }, BEKLE);
    expect(p.textContent).toContain('ORN-MM-19');
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await sessiz();
    expect([yazilan(), hucre(r(), 'İşlem dk').textContent]).toEqual([[], '5']);
    bas(r(), 'İşlem dk');
    yaz('9');
    fireEvent.click(within(await screen.findByRole('dialog', { name: /Başka ürünlerde de/ }, BEKLE)).getByRole('button', { name: 'Değiştir' }));
    await waitFor(() => { expect(steps('74')[0]!.proc).toBe(9); }, BEKLE);
    bas(r(), 'İşlem dk');
    yaz('10');
    await waitFor(() => { expect(steps('74')[0]!.proc).toBe(10); }, BEKLE);
    expect(screen.queryByRole('dialog', { name: /Başka ürünlerde de/ })).toBeNull();
  }, SURE);

  it('T15: yalnız okuyan kopyalar; yazma, yapıştırma ve silme istek göndermez', async () => {
    const { yazilan } = sunucu([rev('11', '71', 'A', 'yururlukte', TEK()[0]!.data.steps)], OKUYAN);
    await ac();
    bas(satirNo('OP 10'), 'İşlem dk');
    expect(olay('copy', pano()).metin).toBe('5');
    yapistir('9');
    tus('Delete');
    tus('F2');
    expect(giris()).toBeNull();
    await sessiz();
    expect([yazilan(), hucre(satirNo('OP 10'), 'İşlem dk').textContent]).toEqual([[], '5']);
  }, SURE);

  it('malzeme listesi yapıştırılır: kod ve miktar girenin satırına yazılır, tanınmayan kod bekler', async () => {
    const { steps } = sunucu(TEK());
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme' }));
    bas(satirNo('Malzeme yaz ya da yapıştır'), 'Girenler');
    yapistir('HM-0012\t2,5\t3\nYOK-1\t4\t\nHM-0016\t1\t');
    await waitFor(() => { expect(steps('71')[0]!.ins).toEqual([{ itemId: '12', qty: 2.5, scrap: 3 }, { itemId: '16', qty: 1, scrap: 0 }]); }, BEKLE);
    await sessiz(300);
    expect(hali(satirNo('YOK-1'), 'Girenler')).toBe('hata');
    // Seçili girenler satır olarak silinir; adım kalır.
    bas(satirNo('HM-0016 Örnek'), 'Girenler');
    fireEvent.click(screen.getByRole('button', { name: 'Satırı sil' }));
    await waitFor(() => { expect(steps('71')[0]!.ins.map((x) => x.itemId)).toEqual(['12']); }, BEKLE);
    expect(steps('71')).toHaveLength(3);
  }, SURE);

  it('birden çok satır çoğaltılır, taşınır ve silinir; sunucudaki sıra ekrandakidir', async () => {
    const { steps } = sunucu(TEK());
    await ac();
    const sira = () => steps('71').map((x) => `${x.opId}:${String(x.proc)}`);
    bas(satirNo('OP 10'), 'Operasyon');
    bas(satirNo('OP 20'), 'Operasyon', { shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Çoğalt' }));
    await waitFor(() => { expect(sira()).toEqual(['21:5', '22:6', '21:5', '22:6', '27:7']); }, BEKLE);
    await sessiz(300);
    bas(satirNo('OP 50'), 'Operasyon');
    tus('ArrowUp', { altKey: true });
    await waitFor(() => { expect(sira()).toEqual(['21:5', '22:6', '21:5', '27:7', '22:6']); }, BEKLE);
    await sessiz(300);
    const l = [...tablo().querySelectorAll<HTMLElement>('tbody tr[data-r]:not(.tc-ht-ara)')].map((x) => Number(x.dataset.r));
    bas(l[0]!, 'Operasyon');
    bas(l[1]!, 'Operasyon', { shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Satırı sil' }));
    await waitFor(() => { expect(sira()).toEqual(['21:5', '27:7', '22:6']); }, BEKLE);
  }, SURE);

  // Sabit tohumlu rastgele sıra: hangi sırayla yazılırsa yazılsın kayıttan sonra tablo sunucudakidir, bütün geri almalardan sonra ilk hâl döner.
  it.each([7, 23, 91, 140])('T16: rastgele yaz, yapıştır, sil, geri al, yinele (tohum %i)', async (tohum) => {
    let t = tohum;
    const sayi = (n: number) => { t = (t * 1103515245 + 12345) % 2147483648; return Math.floor(t / 65536) % n; };
    const { steps } = sunucu(UCLU());
    await ac();
    const adimSatirlari = () => [...tablo().querySelectorAll<HTMLElement>('tbody tr[data-r]')].filter((x) => /^\d+OP \d/.test(x.textContent)).map((x) => Number(x.dataset.r));
    const ekran = () => adimSatirlari().map((r) => ['Operasyon', 'Hazırlık dk', 'İşlem dk'].map((s) => hucre(r, s).textContent.split(' ')[0]).join('/'));
    const kod: Record<string, string> = { 21: 'TRN', 22: 'FRZ', 24: 'GKK', 27: 'TAS' };
    const sunucudaki = () => ['71', '73', '74'].flatMap((id) => steps(id)).map((x) => [kod[x.opId] ?? x.opId, x.setup ?? '', x.proc ?? ''].join('/').replaceAll('.', ','));
    const once = sunucudaki();
    const isler: (() => void)[] = [
      () => { const l = adimSatirlari(); bas(l[sayi(l.length)]!, 'İşlem dk'); yaz(String(1 + sayi(90))); },
      () => { bas(adimSatirlari()[sayi(3)]!, 'Hazırlık dk'); yapistir(`${String(sayi(60))}\t${String(1 + sayi(60))},5\n${String(sayi(60))}\t${String(1 + sayi(60))}`); },
      () => { bas(satirNo('Operasyon yaz'), 'Operasyon'); yapistir('FRZ\nTAS'); },
      // Alt parçaları taşıyan adım silinmez: parçalar tablodan çıkardı.
      () => { const l = adimSatirlari().filter((r) => !hucre(r, 'Girenler').textContent.includes('giren')); bas(l[sayi(l.length)]!, 'Operasyon'); fireEvent.click(screen.getByRole('button', { name: 'Satırı sil' })); },
      () => { bas(adimSatirlari()[0]!, 'Operasyon'); tus('ArrowDown', { altKey: true }); },
      () => { tus('z', { ctrlKey: true }); },
      () => { tus('y', { ctrlKey: true }); },
    ];
    const SAYI = 24;
    for (let i = 0; i < SAYI; i++) {
      isler[sayi(isler.length)]!();
      if (sayi(4) === 0) await sessiz(sayi(2) === 0 ? 100 : 1100);
    }
    await waitFor(() => { expect(ekran()).toEqual(sunucudaki()); }, BEKLE);
    for (let i = 0; i < SAYI; i++) tus('z', { ctrlKey: true });
    await waitFor(() => { expect(ekran()).toEqual(once); }, BEKLE);
    await waitFor(() => { expect(sunucudaki()).toEqual(once); }, BEKLE);
  }, SURE);

  it('rotası olmayan üründe tablonun altından şablon ya da benzer ürün seçimi açılır; adım varken ve yalnız okuyanda satır yok', async () => {
    sunucu([rev('11', '71', 'A', 'taslak', [])]);
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'şablondan ya da benzer üründen başla' }));
    expect(await screen.findByRole('dialog', { name: 'Şablon ya da üründen ekle' })).toBeTruthy();
    cleanup();
    for (const kur of [() => sunucu(TEK()), () => sunucu([rev('11', '71', 'A', 'taslak', [])], OKUYAN)]) {
      cleanup();
      kur();
      await ac();
      expect(screen.queryByRole('button', { name: 'şablondan ya da benzer üründen başla' })).toBeNull();
    }
  }, SURE);

  const adimlarinSirasi = () => [...tablo().querySelectorAll<HTMLElement>('tbody tr[data-r]:not(.tc-ht-ara)')].map((x) => Number(x.dataset.r));
  // Dalın çarpanı tektir (1257 a): başka dala geçen adım o dalın çarpanını almazsa adedi ve süresi sessizce yanlış kalır.
  const DALLI = () => [rev('11', '71', 'A', 'taslak', [
    adim(10, { ins: [giren('13')] }), adim(20, { dal: 'A', adetCarpani: 2 }), adim(30, { dal: 'B', proc: 7 }), adim(40, { dal: 'B', proc: 8 }), adim(50, { birlesen: ['A', 'B'] }),
  ])];
  const dallar = (l: readonly RotaAdimi[]) => l.map((a) => `${a.dal ?? '-'}x${String(a.adetCarpani ?? 1)}/${(a.birlesen ?? []).join('')}`);
  it('tabloda dalı değişen adım yeni dalın çarpanını alır; ana hatta geçince çarpan kalkar', async () => {
    const { steps } = sunucu(DALLI());
    const b = await ac();
    fireEvent.click(within(b).getByRole('button', { name: 'Tümü' }));
    bas(satirNo('OP 40'), 'Dal');
    yaz('A');
    await waitFor(() => { expect(dallar(steps('71'))).toEqual(['-x1/', 'Ax2/', 'Bx1/', 'Ax2/', '-x1/AB']); }, BEKLE);
    await sessiz(300);
    bas(satirNo('OP 40'), 'Dal');
    yaz('');
    await waitFor(() => { expect(dallar(steps('71'))).toEqual(['-x1/', 'Ax2/', 'Bx1/', '-x1/', '-x1/AB']); }, BEKLE);
  }, SURE);

  it('ayrıntıda dalı değişen adım da öyledir; son adımı giden dalın birleşme işareti kalkar', async () => {
    const { steps } = sunucu(DALLI());
    rrAc('/recete-rota/schema?urun=11');
    const b = await screen.findByRole('region', { name: 'Ürün ve rotalar' }, BEKLE);
    for (const op of [40, 30]) {
      fireEvent.click(await within(b).findByRole('button', { name: `OP ${String(op)} Tornalama` }, BEKLE));
      fireEvent.click(await within(b).findByRole('tab', { name: /^Akış ve dal/ }));
      fireEvent.change(within(b).getByLabelText('Bu adımın dalı'), { target: { value: 'A' } });
    }
    await waitFor(() => { expect(dallar(steps('71'))).toEqual(['-x1/', 'Ax2/', 'Ax2/', 'Ax2/', '-x1/A']); }, BEKLE);
  }, SURE);

  it('yürürlükteki rotada satır silme ve taşıma yazmaz, taslak ister', async () => {
    const { yazilan } = sunucu([rev('11', '71', 'A', 'yururlukte', TEK()[0]!.data.steps)]);
    await ac();
    bas(satirNo('OP 10'), 'Operasyon');
    fireEvent.click(screen.getByRole('button', { name: 'Satırı sil' }));
    expect(await screen.findByText(/önce taslak aç/)).toBeTruthy();
    tus('ArrowDown', { altKey: true });
    await sessiz();
    expect([yazilan(), hucre(satirNo('OP 30'), 'İşlem dk').textContent]).toEqual([[], '7']);
  }, SURE);

  it('sunucu OP numaralarını yeniden dizince seçim taşınan satırda kalır; silme ve geri alma o satıradır', async () => {
    const { s, steps } = sunucu(TEK());
    s.numarala = true;
    await ac();
    const sureler = () => steps('71').map((x) => x.proc);
    const secili = () => hucre(Number(tablo().querySelector<HTMLElement>('td[data-odak]')!.dataset.r), 'İşlem dk').textContent;
    bas(satirNo('OP 20'), 'Operasyon');
    for (const [k, sonuc] of [['ArrowUp', [6, 5, 7]], ['ArrowDown', [5, 6, 7]], ['ArrowDown', [5, 7, 6]]] as const) {
      tus(k, { altKey: true });
      await waitFor(() => { expect(sureler()).toEqual(sonuc); }, BEKLE);
      await sessiz(300);
      expect(secili()).toBe('6');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Satırı sil' }));
    await waitFor(() => { expect(sureler()).toEqual([5, 7]); }, BEKLE);
    await sessiz(300);
    tus('z', { ctrlKey: true });
    await waitFor(() => { expect(sureler()).toEqual([5, 7, 6]); }, BEKLE);
  }, SURE);

  it('tabloda ayrıntıdan açılan dalın kutusu gelir; eklenen adım o dala girer, imleç yeni satıra iner ve kutu kapanır', async () => {
    const { steps } = sunucu(TEK());
    const b = await ac();
    const kutu = () => within(b).queryByRole('button', { name: /^Nereye eklensin/ });
    expect(kutu()).toBeNull();
    bas(satirNo('OP 20'), 'Operasyon');
    fireEvent.click(within(b).getByRole('button', { name: 'Seçili adımın ayrıntısı' }));
    fireEvent.click(await within(b).findByRole('tab', { name: /^Akış ve dal/ }));
    fireEvent.click(within(b).getByRole('button', { name: 'Buradan kol aç' }));
    expect(kutu()?.getAttribute('aria-label')).toBe('Nereye eklensin: OP 20 ardından Dal A');
    fireEvent.click((await screen.findAllByRole('option', { name: /Tornalama/ })).find((x) => x.closest('[data-parca="operasyon-listesi"]'))!);
    await sessiz(300);
    expect(kutu()).toBeNull();
    const odak = tablo().querySelector<HTMLElement>('td[data-odak]')!;
    expect(adimlarinSirasi().indexOf(Number(odak.dataset.r))).toBe(2);
    expect(Number(odak.dataset.c)).toBe(sutunNo('Operasyon'));
    bas(satirNo('Taşlama'), 'Operasyon');
    fireEvent.click(await within(b).findByRole('button', { name: 'Kolları burada birleştir (Dal A)' }));
    await waitFor(() => { expect(steps('71').map((x) => `${x.opId}${x.dal ?? ''}`)).toEqual(['21', '22', '21A', '27']); }, BEKLE);
  }, SURE);

  it('T19: çok satırlı ürün ağacında yalnız görünen satırlar çizilir; çizilmeyen satıra da gidilir', async () => {
    const cok = (urun: string, id: string, ek: Partial<RotaAdimi> = {}) => rev(urun, id, 'A', 'taslak', Array.from({ length: 60 }, (_, i) => adim((i + 1) * 10, i === 0 ? ek : {})));
    sunucu([cok('11', '71', { ins: [giren('13'), giren('14')] }), cok('13', '73'), cok('14', '74')]);
    await ac();
    expect(tablo().getAttribute('aria-rowcount')).toBe('184');
    expect(tablo().querySelectorAll('tbody tr[data-r]').length).toBeLessThan(80);
    bas(satirNo('OP 10'), 'Operasyon');
    tus('End', { ctrlKey: true });
    await waitFor(() => { expect([...tablo().querySelectorAll('tbody tr[data-r]')].at(-1)!.textContent).toContain('OP 600'); }, BEKLE);
  }, SURE);
});

describe('5404 kayıt cevabı gelirken yazmak', () => {
  // Tarayıcı tuşu çizimden önce sıraya alır: cevap işlenmiş, ekran daha çizilmemiştir.
  const cevapGelince = (is: () => void) => {
    // jsdom son olayı window.event'te bırakır; React onu görünce cevabı tuş gibi hemen çizer, tarayıcıda çizim sıraya girer.
    vi.stubGlobal('event', undefined);
    const asil = QueryClient.prototype.setQueryData;
    let ilk = true;
    vi.spyOn(QueryClient.prototype, 'setQueryData').mockImplementation(function (this: QueryClient, ...a: Parameters<typeof asil>) {
      if (ilk) { ilk = false; void (async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); is(); })(); }
      return asil.apply(this, a);
    });
  };
  // Hazırlık ilk yazmada değişir; ikinci hareket işlem süresinedir, ikisi de sunucuda kalmalıdır.
  it.each<[string, () => void, () => void, (number | null)[][]]>([
    ['Enter ile biten hücre', () => { bas(1, 'İşlem dk'); tus('F2'); fireEvent.change(giris(), { target: { value: '9' } }); }, () => { fireEvent.keyDown(giris(), { key: 'Enter' }); }, [[45, 9], [30, 6], [30, 7]]],
    ['yapıştırma', () => { bas(1, 'İşlem dk'); }, () => { yapistir('1\n2\n3'); }, [[45, 1], [30, 2], [30, 3]]],
    ['aşağı doldurma', () => { bas(2, 'İşlem dk'); }, () => { tus('d', { ctrlKey: true }); }, [[45, 5], [30, 5], [30, 7]]],
    ['silme', () => { bas(2, 'İşlem dk'); }, () => { tus('Delete'); }, [[45, 5], [30, null], [30, 7]]],
    ['Ctrl+Z', () => undefined, () => { tus('z', { ctrlKey: true }); }, [[30, 5], [30, 6], [30, 7]]],
  ])('%s düşmez, kaydedilen hücre de kalır', async (_ad, hazirla, hareket, beklenen) => {
    const { steps, yazilan } = sunucu(TEK());
    await ac();
    bas(1, 'Hazırlık dk');
    yaz('45');
    hazirla();
    cevapGelince(hareket);
    await waitFor(() => { expect(yazilan()).toHaveLength(2); }, BEKLE);
    await sessiz(300);
    expect(steps('71').map((x) => [x.setup, x.proc])).toEqual(beklenen);
  }, SURE);
});
