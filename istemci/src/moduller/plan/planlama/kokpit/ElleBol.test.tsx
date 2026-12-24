import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ornekCalisma } from '../motor/ornek.ts';
import { planKurSifirla } from '../motor/coz.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { ElleBol, bolunemezNedeni, esitParcalar, ilkParcalar, parcaDenetimi } from './ElleBol.tsx';
import type { KokpitModeli } from './kurallar.ts';
import { sahteTaslak } from './taslak-test-yardim.ts';

// 3488 c: adımı elle bölme paneli. Çalışma uydurmadır; taslak sahtedir.
afterEach(() => { cleanup(); vi.restoreAllMocks(); planKurSifirla(); });

const M = {
  isler: {},
  emirler: [{ id: 'ORN-1', no: 'ORN-0001', adet: 9, adimlar: [{ id: 'ORN-1.20', ad: 'Frezeleme', adaylar: ['ORN-F1', 'ORN-F2', 'ORN-F3'] }] }],
  tezgahlar: [{ id: 'ORN-F1', kod: 'F1', ad: '', fason: false }, { id: 'ORN-F2', kod: 'F2', ad: '', fason: false }, { id: 'ORN-F3', kod: 'F3', ad: '', fason: false }],
} as unknown as Pick<KokpitModeli, 'isler' | 'emirler' | 'tezgahlar'>;

function kur({ yazabilir = true, kayitli = null as { adet: number; m: string }[] | null, parca = null as number | null, adimAdedi = null as number | null } = {}) {
  const c = ornekCalisma() as unknown as PlanlamaCalismasi;
  if (adimAdedi !== null) Object.assign(c.D, { opAdet: { 'ORN-1.20': adimAdedi } });
  if (kayitli !== null) (c as unknown as Record<string, unknown>)['elleBol'] = { 'ORN-1.20': kayitli };
  const { t, yazilan } = sahteTaslak(c.dataVer);
  const kapat = vi.fn();
  render(<ElleBol c={c} m={M} isId="ORN-1.20" taslak={t} yazabilir={yazabilir} kapat={kapat} parca={parca} />);
  return { t, yazilan, kapat, panel: screen.getByRole('complementary', { name: 'Planda böl' }) };
}
const adetler = (panel: HTMLElement) => within(panel).getAllByLabelText('Adet') as HTMLInputElement[];
const tezgahlar = (panel: HTMLElement) => within(panel).getAllByLabelText('Tezgâh') as HTMLSelectElement[];

describe('Kokpit adımı elle böl (3488 c)', () => {
  it('öneri: kayıtlı bölme varsa o, yoksa adet ilk iki tezgâha yarı yarıya; denetim toplamı, adedi ve tezgâhı arar', () => {
    expect(ilkParcalar(9, ['A', 'B'], null)).toEqual([{ adet: '5', tezgah: 'A' }, { adet: '4', tezgah: 'B' }]);
    expect(ilkParcalar(9, ['A'], null)).toEqual([{ adet: '5', tezgah: 'A' }, { adet: '4', tezgah: 'A' }]);
    expect(ilkParcalar(9, ['A', 'B'], [{ adet: 6, m: 'B' }, { adet: 3, m: 'A' }])).toEqual([{ adet: '6', tezgah: 'B' }, { adet: '3', tezgah: 'A' }]);
    expect(parcaDenetimi([{ adet: '6', tezgah: 'A' }, { adet: '3', tezgah: 'B' }], 9)).toEqual({ paylar: [{ adet: 6, tezgah: 'A' }, { adet: 3, tezgah: 'B' }], toplam: 9, hata: null });
    expect(parcaDenetimi([{ adet: '6', tezgah: 'A' }, { adet: '2', tezgah: 'B' }], 9).hata).toBe('Parçaların toplamı adımın adedi (9) olmalı.');
    expect(parcaDenetimi([{ adet: '0', tezgah: 'A' }, { adet: '9', tezgah: 'B' }], 9).hata).toBe('Her parçanın adedi 1 ya da daha çok tam sayı olmalı.');
    expect(parcaDenetimi([{ adet: '4,5', tezgah: 'A' }, { adet: '4', tezgah: 'B' }], 9).hata).toBe('Her parçanın adedi 1 ya da daha çok tam sayı olmalı.');
    expect(parcaDenetimi([{ adet: '5', tezgah: '' }, { adet: '4', tezgah: 'B' }], 9).hata).toBe('Her parçanın tezgâhını seçin.');
    expect(parcaDenetimi([{ adet: '9', tezgah: 'A' }], 9).hata).toBe('En az iki parça girin.');
  });

  it('tutmayan toplam komut yazmaz, nedeni yazar; doğru bölme taslağa yazılır, etkisi emrin için hesaplanır, Uygula dizmeyi yazar', async () => {
    const { t, yazilan, panel } = kur();
    expect(adetler(panel).map((x) => x.value)).toEqual(['5', '4']);
    expect(tezgahlar(panel).map((x) => x.value)).toEqual(['ORN-F1', 'ORN-F2']);
    fireEvent.change(adetler(panel)[1]!, { target: { value: '2' } });
    expect(panel.querySelector('[data-toplam]')?.textContent).toMatch(/^Toplam 7 \/ 9 adet\./);
    expect((within(panel).getByRole('button', { name: 'Etkisini gör' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(panel).getByRole('alert').textContent).toBe('Parçaların toplamı adımın adedi (9) olmalı.');
    expect(yazilan).toEqual([]);
    fireEvent.click(within(panel).getByRole('button', { name: 'Parça ekle' }));
    fireEvent.change(adetler(panel)[2]!, { target: { value: '2' } });
    fireEvent.change(tezgahlar(panel)[0]!, { target: { value: 'ORN-F3' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Etkisini gör' }));
    const etki = await screen.findByRole('region', { name: 'Bölmenin etkisi' });
    expect(yazilan).toEqual([{ tur: 'elle-bol', isId: 'ORN-1.20', paylar: [{ adet: 5, tezgah: 'ORN-F3' }, { adet: 2, tezgah: 'ORN-F2' }, { adet: 2, tezgah: 'ORN-F3' }] }]);
    expect(t.degerlendir).toHaveBeenCalledWith({ tur: 'plan-uygula', isler: ['ORN-1'] });
    fireEvent.click(within(etki).getByRole('button', { name: 'Uygula' }));
    await vi.waitFor(() => { expect(t.dizmeyiYaz).toHaveBeenCalledWith('ORN-is'); });
  });

  it('önceki adımda hurda çıkan adım kalan adediyle bölünür; sunucu emrin adediyle kurulan bölmeyi reddederdi', async () => {
    const { yazilan, panel } = kur({ adimAdedi: 7 });
    expect(adetler(panel).map((x) => x.value)).toEqual(['4', '3']);
    expect(panel.querySelector('[data-toplam]')?.textContent).toMatch(/^Toplam 7 \/ 7 adet/);
    fireEvent.click(within(panel).getByRole('button', { name: 'Etkisini gör' }));
    await screen.findByRole('region', { name: 'Bölmenin etkisi' });
    expect(yazilan).toEqual([{ tur: 'elle-bol', isId: 'ORN-1.20', paylar: [{ adet: 4, tezgah: 'ORN-F1' }, { adet: 3, tezgah: 'ORN-F2' }] }]);
  });

  it('kayıtlı bölme yazar ve formu doldurur; Bölmeyi kaldır silme komutunu yazar; en çok altı parça; üçüncü parçadan sonra Sil çıkar', async () => {
    const { yazilan, panel } = kur({ kayitli: [{ adet: 6, m: 'ORN-F2' }, { adet: 3, m: 'ORN-F1' }] });
    expect(panel.querySelector('[data-kayitli-bolme]')?.textContent).toBe('F2 6, F1 3');
    expect(adetler(panel).map((x) => x.value)).toEqual(['6', '3']);
    expect(within(panel).getAllByRole('button', { name: /Parça \d'i sil/ }).every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    for (let i = 0; i < 4; i++) fireEvent.click(within(panel).getByRole('button', { name: 'Parça ekle' }));
    expect(adetler(panel).length).toBe(6);
    expect((within(panel).getByRole('button', { name: 'Parça ekle' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(panel).getByRole('button', { name: "Parça 6'i sil" }));
    expect(adetler(panel).length).toBe(5);
    fireEvent.click(within(panel).getByRole('button', { name: 'Bölmeyi kaldır' }));
    await screen.findByRole('region', { name: 'Bölmenin etkisi' });
    expect(yazilan).toEqual([{ tur: 'elle-bol-sil', isId: 'ORN-1.20' }]);
  });

  it('4288 Plan sırasında seçilen parça sayısıyla açılır: 3 parça eşit, Bölünmez tek parça ve Etkisini gör bölmeyi kaldırır', async () => {
    const uc = kur({ parca: 3 });
    expect(adetler(uc.panel).map((x) => x.value)).toEqual(['3', '3', '3']);
    expect(tezgahlar(uc.panel).map((x) => x.value)).toEqual(['ORN-F1', 'ORN-F2', 'ORN-F3']);
    cleanup();
    const { yazilan, panel } = kur({ parca: 1, kayitli: [{ adet: 6, m: 'ORN-F2' }, { adet: 3, m: 'ORN-F1' }] });
    expect(adetler(panel).map((x) => x.value)).toEqual(['9']);
    fireEvent.click(within(panel).getByRole('button', { name: 'Etkisini gör' }));
    await screen.findByRole('region', { name: 'Bölmenin etkisi' });
    expect(yazilan).toEqual([{ tur: 'elle-bol-sil', isId: 'ORN-1.20' }]);
  });

  it('3731: tek paylı kayıt (birleştirilmiş adım) kayıtlı bölme sayılmaz: öneri yarı yarıya, Bölmeyi kaldır yok', () => {
    const { panel } = kur({ kayitli: [{ adet: 9, m: 'ORN-F2' }] });
    expect(panel.querySelector('[data-kayitli-bolme]')?.textContent).toBe('yok');
    expect(adetler(panel).map((x) => x.value)).toEqual(['5', '4']);
    expect(within(panel).queryByRole('button', { name: 'Bölmeyi kaldır' })).toBeNull();
  });

  it('yazamayan kişide form yoktur, nedeni yazar; kapat düğmesi paneli kapatır', () => {
    const { panel, kapat } = kur({ yazabilir: false });
    expect(within(panel).queryByRole('textbox')).toBeNull();
    expect(within(panel).getByText('Adımı yalnız planı yazabilen kişi böler.')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Planda bölmeyi kapat' }));
    expect(kapat).toHaveBeenCalled();
  });

  it('Eşit 3 adedi kalanı ilk parçalara vererek paylaştırır, tezgâhları korur, elle girileni ezer ve bunu yazar', () => {
    expect(esitParcalar([], 3, 100, ['A', 'B'])).toEqual([{ adet: '34', tezgah: 'A' }, { adet: '33', tezgah: 'B' }, { adet: '33', tezgah: 'A' }]);
    expect(esitParcalar([{ adet: '1', tezgah: 'B' }, { adet: '2', tezgah: 'A' }, { adet: '3', tezgah: 'B' }, { adet: '4', tezgah: 'A' }], 2, 9, ['A', 'B'])).toEqual([{ adet: '5', tezgah: 'B' }, { adet: '4', tezgah: 'A' }]);
    const { panel } = kur();
    fireEvent.change(adetler(panel)[0]!, { target: { value: '1' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Eşit 3' }));
    expect(adetler(panel).map((x) => x.value)).toEqual(['3', '3', '3']);
    expect(tezgahlar(panel).map((x) => x.value)).toEqual(['ORN-F1', 'ORN-F2', 'ORN-F3']);
    expect(panel.querySelector('[data-toplam]')?.textContent).toMatch(/^Toplam 9 \/ 9 adet · eşit dağıtıldı\./);
    fireEvent.change(adetler(panel)[0]!, { target: { value: '4' } });
    expect(panel.querySelector('[data-toplam]')?.textContent).not.toMatch(/eşit dağıtıldı/);
  });

  it('bölünemeyen adımda neden yazılır ve form çıkmaz; kilitli adımda kilidin kalkacağı yazılır', () => {
    expect(bolunemezNedeni({ basladi: true, fason: false }, 9)).toBeNull();
    expect(bolunemezNedeni({ basladi: false, fason: false, bitti: true }, 9)).toBe('Bitmiş adım bölünmez');
    expect(bolunemezNedeni({ basladi: false, fason: true }, 9)).toBe('Fason adım bölünmez');
    expect(bolunemezNedeni({ basladi: false, fason: false }, 1)).toBe('Adedi bölmeye yetmiyor (en az 2)');
    expect(bolunemezNedeni({ basladi: false, fason: false }, 2)).toBeNull();
    expect(bolunemezNedeni(undefined, 2)).toBeNull();
    const bitmis = { ...M, isler: { 'ORN-1.20': { basladi: true, bitti: true, fason: false, kilitli: false } } } as unknown as typeof M;
    const c = ornekCalisma() as unknown as PlanlamaCalismasi;
    render(<ElleBol c={c} m={bitmis} isId="ORN-1.20" taslak={sahteTaslak(c.dataVer).t} yazabilir kapat={vi.fn()} />);
    expect(document.querySelector('[data-bolunemez]')?.textContent).toBe('Bitmiş adım bölünmez.');
    expect(screen.queryByRole('button', { name: 'Etkisini gör' })).toBeNull();
    cleanup();
    const kilitli = { ...M, isler: { 'ORN-1.20': { basladi: false, fason: false, kilitli: true } } } as unknown as typeof M;
    render(<ElleBol c={c} m={kilitli} isId="ORN-1.20" taslak={sahteTaslak(c.dataVer).t} yazabilir kapat={vi.fn()} />);
    expect(document.querySelector('[data-kilit-kalkar]')).not.toBeNull();
  });
});
