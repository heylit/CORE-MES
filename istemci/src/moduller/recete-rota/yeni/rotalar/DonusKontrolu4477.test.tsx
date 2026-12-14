import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { KONTROL_IKI_KEZ } from '#paylasilan/fason-kontrol.ts';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { fasonaCevir, ikiKezKontrolUyarisi, kaydetGovdesi, yeniAdim, type Adim, type Operasyon } from './kurallar.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4477 D2b (Test T11, T12): fason adımında "Dönüşte kontrol" (boş = GKK) ve "Kontrol için bekleme (gün)"; ardında GKK operasyonu varsa uyarı.
// Veri uydurmadır.
beforeEach(() => { try { localStorage.setItem('tc-rr1-gorunum', 'dikey'); } catch { /* test ortamında depo yoksa */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* depo kapalı */ } });

const tor = { id: '21', code: 'TOR', name: 'Tornalama', stationId: '31', setup: 30, cycle: 5 } as unknown as Operasyon;
const gkk = { id: '22', code: 'GKK', group: 'KAL', name: 'Giriş kalite kontrol', stationId: '31', setup: 0, cycle: 1 } as unknown as Operasyon;
const oplar = new Map([[tor.id, tor], [gkk.id, gkk]]);
const adim = (seq: number, o: Operasyon, ek: Partial<Adim> = {}): Adim => ({ ...yeniAdim(o, `a${String(seq)}`), seq, opNo: seq, ...ek });

describe('4477 dönüşte kontrol kuralları', () => {
  it('GKK dönen fasonun ardında GKK operasyonu uyarır; adet ve hasar ya da araya giren adım uyarmaz', () => {
    const f = fasonaCevir(adim(10, tor), '7', tor, true);
    const k = adim(20, gkk);
    const op = (id: string) => oplar.get(id);
    expect(ikiKezKontrolUyarisi([f, k], f, op)).toBe(KONTROL_IKI_KEZ);
    expect(ikiKezKontrolUyarisi([f, k], { ...f, donusKontrolu: 'gkk' }, op)).toBe(KONTROL_IKI_KEZ);
    expect(ikiKezKontrolUyarisi([f, k], { ...f, donusKontrolu: 'adet_hasar' }, op)).toBeNull();
    expect(ikiKezKontrolUyarisi([f, adim(15, tor), k], f, op)).toBeNull();
    expect(ikiKezKontrolUyarisi([adim(10, tor), k], adim(10, tor), op)).toBeNull();
    // Ardıl kalite grubunda ama GKK değilse (ör. muayene) iki kez kontrol sayılmaz.
    const kym = { id: '23', code: 'KYM', group: 'KAL', name: 'Kaynakta muayene', stationId: '31', setup: 0, cycle: 1 } as unknown as Operasyon;
    expect(ikiKezKontrolUyarisi([f, adim(20, kym)], f, (id) => (id === kym.id ? kym : oplar.get(id)))).toBeNull();
  });

  it('kayıt gövdesi iki alanı yalnız fasonda taşır; adet ve hasarda bekleme gitmez; alanı olmayan adım göndermez', () => {
    const f = fasonaCevir(adim(10, tor), '7', tor, true);
    const g = (a: Adim) => kaydetGovdesi([a], [10], () => tor)[0]!;
    expect(g({ ...f, donusKontrolu: 'gkk', kontrolBeklemeGun: 3 })).toMatchObject({ donusKontrolu: 'gkk', kontrolBeklemeGun: 3 });
    expect(g({ ...f, donusKontrolu: 'adet_hasar', kontrolBeklemeGun: 3 })).toMatchObject({ donusKontrolu: 'adet_hasar', kontrolBeklemeGun: null });
    expect(g({ ...adim(10, tor), donusKontrolu: 'gkk', kontrolBeklemeGun: 3 })).toMatchObject({ donusKontrolu: null, kontrolBeklemeGun: null });
    expect(Object.keys(g(f))).not.toContain('donusKontrolu');
    const ic = fasonaCevir({ ...f, donusKontrolu: 'adet_hasar', kontrolBeklemeGun: 2 }, null, tor);
    expect([ic.donusKontrolu, ic.kontrolBeklemeGun]).toEqual([null, null]);
  });
});

const GKK_OP = { id: '22', code: 'GKK', abbr: 'G', name: 'Giriş kalite kontrol', group: 'KAL', groupName: 'Kalite', stationId: '31', setup: 0, cycle: 1, aktif: true };
const panelAc = async (ek: Parameters<typeof adimOrnegi>[0], sonra: Parameters<typeof adimOrnegi>[0][] = []) => {
  const d = rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 1, [adimOrnegi(ek), ...sonra.map((x) => adimOrnegi(x))])]);
  sunucuKur(YONETICI, { durum: () => json(200, { ...d, opdefs: [...(d.opdefs ?? []), GKK_OP] }) });
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-rcol, .tc-rr1-emptycv, .tc-rr1-ftab')).not.toBeNull(); });
  const duzenle = within(bolge).queryByRole('button', { name: 'Düzenle' });
  if (duzenle) fireEvent.click(duzenle);
  fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
  fireEvent.click(within(bolge).getByRole('button', { name: 'Düzenleme panelini aç: OP 10 Tornalama' }));
  return within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
};

describe('4477 düzenleme paneli', () => {
  it('fason adımda dönüşte kontrol boşsa GKK seçili, bekleme girilir; adet ve hasarda bekleme alanı kalkar', async () => {
    const panel = await panelAc({ stationId: null, fason: true, fasonId: null });
    const secim = await within(panel).findByRole('combobox', { name: 'Dönüşte kontrol' }) as HTMLSelectElement;
    expect(secim.value).toBe('gkk');
    expect(within(panel).getByText(/Dönüş karantinaya girer/)).toBeTruthy();
    const bekleme = within(panel).getByLabelText('Kontrol için bekleme (gün)');
    fireEvent.change(bekleme, { target: { value: '3' } });
    fireEvent.blur(bekleme);
    fireEvent.change(secim, { target: { value: 'adet_hasar' } });
    await waitFor(() => expect(within(panel).queryByLabelText('Kontrol için bekleme (gün)')).toBeNull());
    expect(within(panel).getByText(/yalnız adet ve hasar kontrolüyle serbest girer/)).toBeTruthy();
    // Adet ve hasar beklemeyi siler: GKK'ya dönünce eski gün geri gelmez.
    fireEvent.change(secim, { target: { value: 'gkk' } });
    expect(((await within(panel).findByLabelText('Kontrol için bekleme (gün)')) as HTMLInputElement).value).toBe('');
  });

  it('GKK dönen fasonun ardında GKK operasyonu varsa panel uyarır; adet ve hasarda uyarı kalkar', async () => {
    const panel = await panelAc({ stationId: null, fason: true, fasonId: null }, [{ id: 'o20', seq: 20, opNo: 20, opId: '22', name: 'Giriş kalite kontrol', ins: [] }]);
    expect(await within(panel).findByText(KONTROL_IKI_KEZ)).toBeTruthy();
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Dönüşte kontrol' }), { target: { value: 'adet_hasar' } });
    await waitFor(() => expect(within(panel).queryByText(KONTROL_IKI_KEZ)).toBeNull());
  });

  it('iç üretim adımında dönüşte kontrol alanı yok', async () => {
    const panel = await panelAc({});
    await within(panel).findByRole('button', { name: /İç üretim/ });
    expect(within(panel).queryByRole('combobox', { name: 'Dönüşte kontrol' })).toBeNull();
  });
});
