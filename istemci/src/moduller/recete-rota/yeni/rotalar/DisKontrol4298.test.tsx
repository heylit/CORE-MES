import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, ornekDurum, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import {
  disKontroleCevir, disKontrolMu, fasonaCevir, gkkUyarilari, islemSuresiBos, kaydetGovdesi, kontrolOperasyonuMu, operasyonYaz, rotaSorunlari, yeniAdim, type Adim, type Operasyon,
} from './kurallar.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

beforeEach(() => { try { localStorage.setItem('tc-rr1-gorunum', 'dikey'); } catch { /* test ortamında depo yoksa */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* depo kapalı */ } });

// 4298: fason arkasındaki kontrol rotada GKK ya da kaynağında muayene tipinde dış kontrol adımıdır; fason adımında kontrol seçimi yoktur.
// Veri uydurmadır.
const op = { id: '21', code: 'TOR', name: 'Tornalama', group: 'TAL', stationId: '31', setup: 30, cycle: 5, aktif: true } as unknown as Operasyon;
const gkk = { id: '22', code: 'GKK', name: 'Giriş kalite kontrol', group: 'KAL', stationId: '32', setup: 10, cycle: 3, aktif: true } as unknown as Operasyon;
const kym = { id: '23', code: 'KYM', name: 'Kaynağında muayene', group: 'KAL', stationId: null, setup: 0, cycle: 1, aktif: true } as unknown as Operasyon;
const adim = (ek: Partial<Adim> = {}, o: Operasyon = op): Adim => ({ ...yeniAdim(o, 'a'), seq: 10, opNo: 10, ...ek });
const fason = (ek: Partial<Adim> = {}): Adim => ({ ...fasonaCevir(adim(), '7', op, true), ...ek });
const cmm = { id: '24', code: 'KMM', name: 'Koordinat ölçüm (CMM)', group: 'KAL', stationId: '33', setup: 5, cycle: 8, aktif: true } as unknown as Operasyon;
const opBul = (id: string) => [op, gkk, kym, cmm].find((x) => x.id === id);

describe('4298 dış kontrol kuralları', () => {
  it('dış kontrole çevrilen adımın istasyonu, makinesi, adayı ve süresi kalkar; kapatılınca operasyonun istasyonu ve süresi döner', () => {
    const d = disKontroleCevir(adim({ alts: ['33'], split: 'bol', minLot: 5 }, gkk), gkk, true);
    expect(d).toMatchObject({ kontrolDisi: true, stationId: null, machineId: null, fason: false, fasonId: null, alts: [], split: 'tek', minLot: null, setup: null, proc: null });
    expect(disKontrolMu(d)).toBe(true);
    const geri = disKontroleCevir({ ...d, terminGun: 3 }, gkk, false);
    expect(geri).toMatchObject({ kontrolDisi: false, terminGun: null, stationId: '32', setup: 10, proc: 3 });
  });

  it('kaydet gövdesi: dış kontrolde kaynak ve süre boş, gün gider, bayrak açık; fasona geçince bayrak kapanır', () => {
    const d = { ...disKontroleCevir(adim({}, kym), kym, true), terminGun: 2 };
    expect(kaydetGovdesi([d], [10], opBul)[0]).toMatchObject({
      kaynak: null, kontrolDisi: true, terminGun: 2, ayarSuresiDk: null, islemSuresiDk: null, degisimSuresiDk: null, hazirlikDk: null, adaylar: [], makineKullanimi: 'tek',
    });
    expect(kaydetGovdesi([fasonaCevir(d, '7', kym, true)], [10], opBul)[0]).toMatchObject({ kontrolDisi: false, kaynak: { tur: 'fason', id: 7 } });
    // Bayraklı adımda kalmış istasyon (eski yerel taslak) kaynağa gitmez: sunucu kaynaklı dış kontrolü reddederdi.
    expect(kaydetGovdesi([{ ...adim({}, gkk), kontrolDisi: true }], [10], opBul)[0]).toMatchObject({ kaynak: null, kontrolDisi: true });
    // Bayrağı taşımayan yeni adımda alan gitmez: sunucu yeni adımı kapalı açar.
    expect(kaydetGovdesi([adim()], [10], opBul)[0]).not.toHaveProperty('kontrolDisi');
  });

  it('operasyon kontrol tipinden başka tipe değişince adım iç üretime döner; kontrol tipleri arasında dış kalır', () => {
    const d = disKontroleCevir(adim({}, gkk), gkk, true);
    expect(operasyonYaz(d, kym)).toMatchObject({ kontrolDisi: true, opId: '23', stationId: null });
    expect(operasyonYaz(d, op)).toMatchObject({ kontrolDisi: false, opId: '21', stationId: '31', proc: 5 });
  });

  // 4354: dış kontrol Kalite kontrol grubundaki her tipte seçilir (GKK ve KYM ile sınırlı değil); başka gruptaki tip seçmez.
  it('4354: Kalite kontrol grubundaki her tip dış kontrol olur; tip KAL içinde değişince adım dış kalır', () => {
    expect([gkk, kym, cmm, op].map(kontrolOperasyonuMu)).toEqual([true, true, true, false]);
    const d = disKontroleCevir(adim({}, cmm), cmm, true);
    expect(d).toMatchObject({ kontrolDisi: true, stationId: null, proc: null });
    expect(operasyonYaz(d, gkk)).toMatchObject({ kontrolDisi: true, opId: '22', stationId: null });
    expect(operasyonYaz(disKontroleCevir(adim({}, gkk), gkk, true), cmm)).toMatchObject({ kontrolDisi: true, opId: '24', stationId: null });
  });

  it('işlem süresi ve istasyon eksiği dış kontrolde sayılmaz; fason arkasında GKK ya da KYM tipli adım varsa uyarı yok', () => {
    const d = { ...disKontroleCevir(adim({ id: 'b', seq: 20, opNo: 20 }, kym), kym, true) };
    expect(islemSuresiBos(d)).toBe(false);
    expect(rotaSorunlari([adim({ ins: [{ itemId: '12', qty: 1, scrap: 0 }] }), d], () => true, () => null)).toEqual([]);
    const kod = (id: string) => opBul(id)?.code ?? null;
    expect(gkkUyarilari([fason(), d], kod, () => null)).toEqual([]);
    expect(gkkUyarilari([fason(), adim({ id: 'c', seq: 20, opNo: 20 })], kod, () => null).map((x) => x.adimId)).toEqual(['a']);
  });
});

const CMM_TANIMI = { id: '24', code: 'KMM', abbr: 'C', name: 'Koordinat ölçüm (CMM)', group: 'KAL', groupName: 'Kalite', stationId: '31', setup: 5, cycle: 8, aktif: true };
const panelAc = async (adimlar: Parameters<typeof adimOrnegi>[0][], ad = 'OP 10 Tornalama') => {
  const d = rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 1, adimlar.map((x) => adimOrnegi(x)))]);
  sunucuKur(YONETICI, {
    durum: () => json(200, { ...d, opdefs: [...(ornekDurum().opdefs ?? []), { id: '22', code: 'GKK', abbr: 'G', name: 'Giriş kalite kontrol', group: 'KAL', groupName: 'Kalite', stationId: '31', setup: 10, cycle: 3, aktif: true }, CMM_TANIMI] }),
  });
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-rcol, .tc-rr1-emptycv, .tc-rr1-ftab')).not.toBeNull(); });
  const duzenle = within(bolge).queryByRole('button', { name: 'Düzenle' });
  if (duzenle) fireEvent.click(duzenle);
  fireEvent.click(await within(bolge).findByRole('button', { name: ad }));
  fireEvent.click(within(bolge).getByRole('button', { name: `Düzenleme panelini aç: ${ad}` }));
  return within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
};

describe('4298 düzenleme paneli', () => {
  it('fason adımında kontrol seçimi yoktur; kontrolün ayrı adım olduğu yazılıdır; kontrol tipi olmayan adımda "Dış kontrol" çıkmaz', async () => {
    const panel = await panelAc([{ stationId: null, fason: true, fasonId: null }, { id: 'o20', seq: 20, opNo: 20, ins: [] }]);
    expect(within(panel).queryByRole('radiogroup', { name: 'Kontrol' })).toBeNull();
    expect(within(panel).getByText(/kontrol rotada ayrı adımdır/)).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: /Dış kontrol/ })).toBeNull();
  });

  it('GKK tipli adımda "Dış kontrol" seçilince istasyon alanı kalkar, bekleme günü girilir', async () => {
    const panel = await panelAc([{}, { id: 'o20', seq: 20, opNo: 20, opId: '22', name: 'Giriş kalite kontrol', ins: [] }], 'OP 20 Giriş kalite kontrol');
    expect(within(panel).getByLabelText('İstasyon')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: /Dış kontrol/ }));
    await waitFor(() => expect(within(panel).getByRole('button', { name: /Dış kontrol/ }).getAttribute('aria-pressed')).toBe('true'));
    expect(within(panel).queryByLabelText('İstasyon')).toBeNull();
    expect(within(panel).getByLabelText('Bekleme (gün)')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: /İç üretim/ }));
    await waitFor(() => expect(within(panel).getByLabelText('İstasyon')).toBeTruthy());
  });

  it('4354: GKK ya da KYM olmayan Kalite kontrol adımında (CMM) "Dış kontrol" seçilir', async () => {
    const panel = await panelAc([{}, { id: 'o20', seq: 20, opNo: 20, opId: '24', name: 'Koordinat ölçüm (CMM)', ins: [] }], 'OP 20 Koordinat ölçüm (CMM)');
    fireEvent.click(within(panel).getByRole('button', { name: /Dış kontrol/ }));
    await waitFor(() => expect(within(panel).getByRole('button', { name: /Dış kontrol/ }).getAttribute('aria-pressed')).toBe('true'));
    expect(within(panel).getByLabelText('Bekleme (gün)')).toBeTruthy();
  });

  it('4354: fason ipucu kontrol adımını Kalite kontrol grubundan önerir (eski GKK/KYM metni yok)', async () => {
    const panel = await panelAc([{ stationId: null, fason: true, fasonId: null }, { id: 'o20', seq: 20, opNo: 20, ins: [] }]);
    expect(within(panel).getByText(/Kalite kontrol grubundan bir adım/)).toBeTruthy();
    expect(within(panel).queryByText(/GKK ya da kaynağında muayene adımı/)).toBeNull();
  });
});
