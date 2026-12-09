import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { fasonaCevir, girisVarsayilani, kaydetGovdesi, yeniAdim, type Adim, type Operasyon } from './kurallar.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4248 R, 4338: adım panelinde "Giriş yeri" ve "Çıkış yeri"; boş giriş = önceki istasyonun yeri (ilk adımda kendi), boş çıkış = istasyonun yeri. Seçim kaydedilir, boşa dönen null gider, yeri taşımayan
// adımda alan gitmez (sunucu korur). Veri uydurmadır.
beforeEach(() => { try { localStorage.setItem('tc-rr1-gorunum', 'dikey'); } catch { /* test ortamında depo yoksa */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const BEKLE = { timeout: 4000 };
const YERLER = [
  { id: '501', code: 'ORN-ARA-1', name: 'Ara alan 1', tur: 'ara_alan' },
  { id: '502', code: 'ORN-Z-1', name: null, tur: 'depo_zemini' },
];
const bolumAc = async () => {
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-rcol, .tc-rr1-emptycv, .tc-rr1-ftab')).not.toBeNull(); });
  const duzenle = within(bolge).queryByRole('button', { name: 'Düzenle' });
  if (duzenle) fireEvent.click(duzenle);
  return bolge;
};
type Govde = { adimlar: { girisKonumId?: number | null; cikisKonumId?: number | null }[] };
const sonKayit = (istekler: { yol: string; govde?: unknown }[]) => istekler.filter((i) => i.yol === '/rota/revizyonlar/72/kaydet').at(-1)?.govde as Govde | undefined;

describe('4248 R adım yeri', () => {
  it('boşken "İstasyonun yeri"; seçenekler türüyle; seçilen giriş yeri kaydedilir, çıkış yeri boşa dönünce null gider', async () => {
    const durum = { ...rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [adimOrnegi({ cikisYeriId: '502' })])]), adimYerleri: YERLER };
    const istekler = sunucuKur(YONETICI, { durum });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
    const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
    const giris = within(panel).getByLabelText('Giriş yeri') as HTMLSelectElement;
    const cikis = within(panel).getByLabelText('Çıkış yeri') as HTMLSelectElement;
    expect(giris.value).toBe('');
    expect(within(giris).getByRole('option', { name: /^İstasyonun yeri/ })).toBeTruthy();
    expect([...giris.options].map((o) => o.textContent)).toContain('Ara alan · ORN-ARA-1 Ara alan 1');
    expect(cikis.value).toBe('502');
    expect(cikis.options[cikis.selectedIndex]?.textContent).toBe('Depo · ORN-Z-1');

    fireEvent.change(giris, { target: { value: '501' } });
    fireEvent.change(cikis, { target: { value: '' } });
    await waitFor(() => { expect(sonKayit(istekler)?.adimlar[0]).toMatchObject({ girisKonumId: 501, cikisKonumId: null }); }, BEKLE);
  }, 30000);

  it('4338: ikinci adımda boş giriş "Önceki istasyonun yeri (KOD)", ilk adımda "İstasyonun yeri"; çıkış ikisinde de kendi istasyonu', async () => {
    const durum = { ...rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20 })])]), adimYerleri: YERLER };
    sunucuKur(YONETICI, { durum });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    const secenek = (ad: string) => {
      const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
      return within(within(panel).getByLabelText(ad)).getAllByRole('option')[0]?.textContent;
    };
    fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 20 Tornalama' }));
    expect([secenek('Giriş yeri'), secenek('Çıkış yeri')]).toEqual(['Önceki istasyonun yeri (TZ1)', 'İstasyonun yeri (TZ1)']);
    fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
    expect([secenek('Giriş yeri'), secenek('Çıkış yeri')]).toEqual(['İstasyonun yeri (TZ1)', 'İstasyonun yeri (TZ1)']);
  }, 30000);

  it('4338: giriş varsayılanı sunucu kuralıyla aynı: tek öncül fason değilse onun çıkış yeri ya da istasyonu, yoksa kendi istasyonu', () => {
    const kod = (id: string) => (id === '31' ? 'TZ1' : undefined);
    const ic = { fasonId: null, fason: false, stationId: '31', machineId: null, cikisYeriId: null };
    expect(girisVarsayilani([], 'K', kod)).toBe('K');
    expect(girisVarsayilani([ic], 'K', kod)).toBe('Önceki istasyonun yeri (TZ1)');
    expect(girisVarsayilani([{ ...ic, cikisYeriId: '501' }], 'K', kod)).toBe('Önceki adımın çıkış yeri');
    expect(girisVarsayilani([ic, ic], 'K', kod)).toBe('K');
    expect(girisVarsayilani([{ ...ic, stationId: null, fasonId: '9' }], 'K', kod)).toBe('K');
    expect(girisVarsayilani([{ ...ic, stationId: null }], 'K', kod)).toBe('K');
  });

  it('yeri taşımayan adımda kayıt alanı göndermez; artık kullanımda olmayan kayıtlı yer seçicide kalır', async () => {
    const durum = { ...rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 1, [adimOrnegi({ girisYeriId: '999' })])]), adimYerleri: YERLER };
    const istekler = sunucuKur(YONETICI, { durum });
    rrAc('/recete-rota/schema');
    const bolge = await bolumAc();
    fireEvent.click(await within(bolge).findByRole('button', { name: 'OP 10 Tornalama' }));
    const panel = within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
    const giris = within(panel).getByLabelText('Giriş yeri') as HTMLSelectElement;
    expect(giris.value).toBe('999');
    expect(giris.options[giris.selectedIndex]?.textContent).toBe('Kullanımda olmayan yer');
    fireEvent.change(within(panel).getByLabelText('Çevrimde parça'), { target: { value: '2' } });
    fireEvent.blur(within(panel).getByLabelText('Çevrimde parça'));
    await waitFor(() => { expect(sonKayit(istekler)).toBeDefined(); }, BEKLE);
    const adim = sonKayit(istekler)!.adimlar[0]!;
    expect('cikisKonumId' in adim).toBe(false);
    expect(adim.girisKonumId).toBe(999);
  }, 30000);

  it('fason adımın yeri yoktur: seçili yer kalsa da kayıtta null gider; iç adımda kimliğiyle gider', () => {
    const op = { id: '21', code: 'TOR', name: 'Tornalama', stationId: '31', setup: 30, cycle: 5 } as unknown as Operasyon;
    const ic: Adim = { ...yeniAdim(op, 'a'), seq: 10, opNo: 10, girisYeriId: '501', cikisYeriId: '502' };
    expect(kaydetGovdesi([ic], [10], () => op)[0]).toMatchObject({ girisKonumId: 501, cikisKonumId: 502 });
    const fason = fasonaCevir(ic, '7', op, true);
    expect(kaydetGovdesi([fason], [10], () => op)[0]).toMatchObject({ girisKonumId: null, cikisKonumId: null });
  });
});
