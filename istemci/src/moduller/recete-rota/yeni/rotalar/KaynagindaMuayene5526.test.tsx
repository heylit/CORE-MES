import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, ornekDurum, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { fasonaCevir, istasyonYaz, kaydetGovdesi, muayeneYeriYaz, operasyonYaz, rotaEksikleri, rotaFarki, rotaSorunlari, yeniAdim, yenidenNumarala, type Adim, type Operasyon } from './kurallar.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* depo kapalı */ } });

// 5526: kaynağında muayene işaretli operasyonda nerede, kimin muayene edeceği ve istenen belgeler seçilir. Veri uydurmadır.
const RAPOR = 'Muayene raporu';
const tor = { id: '21', code: 'TOR', name: 'Tornalama', group: 'TAL', stationId: '31', setup: 30, cycle: 5, aktif: true } as unknown as Operasyon;
const gkk = { id: '22', code: 'GKK', name: 'Giriş kalite kontrol', group: 'KAL', stationId: '32', setup: 10, cycle: 3, aktif: true } as unknown as Operasyon;
const mua = { id: '23', code: 'ORN-M', abbr: null, name: 'Kaynağında muayene', group: 'KAL', groupName: 'Kalite', stationId: '32', setup: 0, cycle: 1, aktif: true, kaynaktaMuayene: true, belgeler: [RAPOR] } as unknown as Operasyon;
const opBul = (id: string) => [tor, gkk, mua].find((x) => x.id === id);
const tipi = (id: string) => opBul(id)?.kaynaktaMuayene === true;
const adim = (id: string, o: Operasyon, ek: Partial<Adim> = {}): Adim => ({ ...yeniAdim(o, id), ...ek });
const GIREN = { ins: [{ itemId: '12', qty: 1, scrap: 0 }] };
const fason = (id: string, ek: Partial<Adim> = {}): Adim => ({ ...fasonaCevir(adim(id, tor), '7', tor, true), terminGun: 5, ...ek });
const sirali = (l: Adim[]): Adim[] => yenidenNumarala(l);
const eksikler = (l: Adim[]) => rotaEksikleri(sirali(l), () => true, (id) => opBul(id)?.name ?? null, tipi).map((x) => x.metin);

describe('5526 kaynağında muayene kuralları', () => {
  it('yeni adımın belgeleri tipten gelir, yeri ve yapanı boştur; işaretsiz operasyonda tanım alanı yoktur', () => {
    expect(adim('a', mua).muayene).toEqual({ yer: null, yapan: null, haberGun: null, belgeler: [RAPOR] });
    expect(adim('a', tor)).not.toHaveProperty('muayene');
  });

  it('firmada seçilince istasyon ve süre kalkar, bizde seçilince operasyonun istasyonu döner', () => {
    const f = muayeneYeriYaz(adim('a', mua), mua, 'firmada');
    expect(f).toMatchObject({ kontrolDisi: true, stationId: null, setup: null, proc: null, terminGun: null, muayene: { yer: 'firmada', belgeler: [RAPOR] } });
    expect(muayeneYeriYaz({ ...f, terminGun: 2 }, mua, 'bizde')).toMatchObject({ kontrolDisi: false, stationId: '32', proc: 1, terminGun: null, muayene: { yer: 'bizde' } });
    expect(muayeneYeriYaz(fasonaCevir(adim('a', mua), '7', mua, true), mua, 'bizde')).toMatchObject({ fason: false, fasonId: null, stationId: '32', muayene: { yer: 'bizde' } });
  });

  it('operasyon değişince: işaretsiz tipte tanım silinir ve firmadaki adım içeri döner; işaretli tipte belgeler tipten gelir', () => {
    const f = muayeneYeriYaz(adim('a', mua), mua, 'firmada');
    expect(operasyonYaz(f, tor)).toMatchObject({ kontrolDisi: false, stationId: '31', muayene: null });
    expect(operasyonYaz(f, gkk)).toMatchObject({ kontrolDisi: false, stationId: '32', muayene: null });
    expect(operasyonYaz(adim('a', tor), mua)).toMatchObject({ stationId: '32', muayene: { yer: null, belgeler: [RAPOR] } });
    // İşaretlenmeden önce yazılmış dış kontrol adımı dışarıda kalır; yeri seçilmemiş görünür.
    expect(operasyonYaz({ ...adim('a', gkk), kontrolDisi: true, stationId: null }, mua)).toMatchObject({ kontrolDisi: true, muayene: { yer: null } });
  });

  it('eksikler: yer ve yapan seçilmeden, bizdeki istasyonsuzken ve firmadaki fasonun ardında değilken onaya gidemez', () => {
    const ilk = adim('a', tor, GIREN);
    expect(eksikler([ilk, adim('b', mua)])).toEqual(['OP 20 Kaynağında muayene: nerede muayene edileceği seçilmeli, muayeneyi kimin yapacağı seçilmeli']);
    const tam = (yer: 'bizde' | 'firmada'): Adim => { const x = muayeneYeriYaz(adim('b', mua), mua, yer); return { ...x, muayene: { ...x.muayene!, yapan: 'musteri' } }; };
    expect(eksikler([ilk, tam('bizde')])).toEqual([]);
    expect(eksikler([ilk, istasyonYaz(tam('bizde'), null)])).toEqual(['OP 20 Kaynağında muayene: bizdeki muayenenin istasyonu seçilmeli']);
    expect(eksikler([fason('a', GIREN), tam('firmada')])).toEqual([]);
    const yeri = 'OP 20 Kaynağında muayene: firmada muayene yalnız fason adımının hemen ardına konur';
    expect(eksikler([ilk, tam('firmada')])).toEqual([yeri]);
    // Fason içeri alınınca ve muayene öne taşınınca aynı eksik düşer.
    expect(eksikler([fasonaCevir(fason('a', GIREN), null, tor), tam('firmada')])).toEqual([yeri]);
    expect(eksikler([{ ...tam('firmada'), ...GIREN }, fason('a')])).toEqual([yeri.replace('20', '10')]);
    // Tipin işareti bilinmeyen çağrıda denetim yoktur; istasyon eksiği iki kez yazılmaz.
    expect(rotaSorunlari(sirali([ilk, istasyonYaz(tam('bizde'), null)]), () => true, () => null, undefined, tipi).filter((x) => x.alan === 'istasyon')).toHaveLength(1);
  });

  it('kaydet gövdesi tanımı taşır; yerine uymayan seçim ve işaretsiz operasyonun tanımı gitmez', () => {
    const govde = (a: Adim) => kaydetGovdesi(sirali([a]), [], opBul)[0]!;
    const m = { yer: 'firmada' as const, yapan: 'kurulus' as const, haberGun: 7, belgeler: [RAPOR] };
    expect(govde({ ...muayeneYeriYaz(adim('a', mua), mua, 'firmada'), muayene: m, terminGun: 2 })).toMatchObject({ kaynak: null, kontrolDisi: true, terminGun: 2, muayene: m });
    expect(govde(adim('a', mua, { muayene: m }))['muayene']).toEqual({ ...m, yer: null });
    expect(govde(adim('a', tor, { muayene: m }))['muayene']).toBeNull();
    expect(govde(adim('a', tor))).not.toHaveProperty('muayene');
  });

  it('revizyon farkı tanımın değişikliğini yazar', () => {
    const a = adim('a', mua, { opNo: 10, seq: 10 });
    const b = { ...a, muayene: { yer: 'bizde' as const, yapan: 'musteri' as const, haberGun: 7, belgeler: [RAPOR] } };
    const ad = { op: () => 'Muayene', istasyon: () => '', malzeme: () => '' } as unknown as Parameters<typeof rotaFarki>[2];
    expect(rotaFarki([a], [b], ad)).toEqual([`OP 10 Muayene: kaynağında muayene ${RAPOR} → Bizde, Müşteri, 7 gün önce haber, ${RAPOR}`]);
  });
});

const panelAc = async (adimlar: Parameters<typeof adimOrnegi>[0][], ad: string) => {
  const d = rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 1, adimlar.map((x) => adimOrnegi(x)))]);
  sunucuKur(YONETICI, { durum: () => json(200, { ...d, opdefs: [...(ornekDurum().opdefs ?? []), { ...mua, stationId: '31' }] }) });
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hat, .tc-rr1-emptycv, .tc-rr1-rt')).not.toBeNull(); });
  fireEvent.click(await within(bolge).findByRole('button', { name: ad }));
  return within(within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' }));
};
const MUAYENE = { id: 'o20', seq: 20, opNo: 20, opId: '23', name: 'Kaynağında muayene', ins: [], muayene: null };

describe('5526 düzenleme paneli', () => {
  it('fasonun ardında "Firmada" seçilir, firma adı yazar; kim yapar ve belge seçilir, eksik uyarısı kalkar', async () => {
    const p = await panelAc([{ stationId: null, fason: true, fasonId: null }, MUAYENE], 'OP 20 Kaynağında muayene');
    expect(p.queryByRole('button', { name: /İç üretim/ })).toBeNull();
    expect(p.getByRole('button', { name: 'Bizde' }).getAttribute('aria-pressed')).toBe('false');
    expect(p.getByRole('alert').textContent).toMatch(/nerede muayene edileceği seçilmeli, muayeneyi kimin yapacağı seçilmeli/);
    fireEvent.click(p.getByRole('button', { name: 'Firmada' }));
    expect(await p.findByLabelText('Muayene süresi (gün)')).toBeTruthy();
    expect(p.queryByLabelText('İstasyon')).toBeNull();
    expect(document.querySelector('[data-hk="o20"]')?.textContent).toContain('Firmada muayene');
    fireEvent.change(p.getByLabelText('Muayeneyi kim yapar'), { target: { value: 'kurulus' } });
    await waitFor(() => { expect(p.queryByRole('alert')).toBeNull(); });
    expect((p.getByRole('checkbox', { name: RAPOR }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(p.getByRole('checkbox', { name: RAPOR }));
    expect(await p.findByText(/belge istenmiyor/)).toBeTruthy();
  });

  it('fasonun ardında olmayan muayenede "Firmada" kapalı ve nedeni yazılı; "Bizde" istasyonla çalışır', async () => {
    const p = await panelAc([{}, MUAYENE], 'OP 20 Kaynağında muayene');
    expect((p.getByRole('button', { name: 'Firmada' }) as HTMLButtonElement).disabled).toBe(true);
    expect(p.getByText('Firmada muayene yalnız fason adımının hemen ardına konur.')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Bizde' }));
    await waitFor(() => { expect(p.getByRole('button', { name: 'Bizde' }).getAttribute('aria-pressed')).toBe('true'); });
    expect(p.getByText(/Terminalde Bitir yoktur/)).toBeTruthy();
    expect(p.getByLabelText('İstasyon')).toBeTruthy();
    expect(p.queryByLabelText('Muayene süresi (gün)')).toBeNull();
  });
});
