import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 4523: yatay hatta seçili adımın istasyon ve süreleri hattın üstündeki hızlı satırda yazılır; Delete siler, Alt+sağ ok gezer.
// Veriler uydurmadır.
const BEKLE = { timeout: 4000 };
type Govde = { adimlar: { opNo: number | null; istasyonId?: string | null; islem?: number | null; hazirlik?: number | null }[] };
const kur = () => {
  const k: { govde: Govde | null } = { govde: null };
  sunucuKur(YONETICI, {
    durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 4, [
      adimOrnegi(),
      adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }),
      adimOrnegi({ id: 'o30', seq: 30, opNo: 30, stationId: null, fasonId: '7', setup: null, proc: null, cycle: null, terminGun: 3, ins: [] }),
    ])]),
    yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { k.govde = g as Govde; return json(200, { id: 72, durum: 'taslak', surum: 5 }); } },
  });
  return k;
};
const ac = async () => {
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-hatli')).not.toBeNull(); });
  fireEvent.click(within(bolge).getByRole('button', { name: 'Düzenle' }));
  return bolge;
};
const hat = (b: HTMLElement) => within(b).getByRole('group', { name: 'Yatay hat' });

describe('4523 hızlı satır', () => {
  it('adım seçilince hattın üstünde istasyon, hazırlık ve işlem yazılır; işlem kaydedilir, sonraki adıma geçer', async () => {
    const k = kur();
    const bolge = await ac();
    expect(within(bolge).queryByRole('group', { name: /hızlı düzenleme/ })).toBeNull();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    const satir = within(bolge).getByRole('group', { name: 'OP 10 hızlı düzenleme' });
    expect(within(satir).getByLabelText('İstasyon')).toBeTruthy();
    expect((within(satir).getByLabelText('Hazırlık') as HTMLInputElement).value).toBe('30');
    const islem = within(satir).getByLabelText('İşlem/adet') as HTMLInputElement;
    expect(islem.value).toBe('5');
    fireEvent.change(islem, { target: { value: '7' } });
    fireEvent.keyDown(islem, { key: 'Enter' });
    fireEvent.blur(islem);
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(JSON.stringify(k.govde)).toContain('"islemSuresiDk":7');
    fireEvent.click(within(satir).getByRole('button', { name: 'Sonraki adım: OP 20' }));
    expect(within(bolge).getByRole('group', { name: 'OP 20 hızlı düzenleme' })).toBeTruthy();
    expect(within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' }).getAttribute('aria-pressed')).toBe('true');
  }, 30000);

  it('fason adımda alan yoktur; Delete seçili adımı siler ve Geri al bildirimi çıkar; Alt+sağ ok sonraki adımı seçer', async () => {
    kur();
    const bolge = await ac();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 30 Tornalama' }));
    const fason = within(bolge).getByRole('group', { name: 'OP 30 hızlı düzenleme' });
    expect(within(fason).queryByLabelText('İstasyon')).toBeNull();
    expect(fason.textContent).toContain('Fason adım');
    const kart10 = within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' });
    fireEvent.click(kart10);
    fireEvent.keyDown(kart10, { key: 'ArrowRight', altKey: true });
    expect(within(bolge).getByRole('group', { name: 'OP 20 hızlı düzenleme' })).toBeTruthy();
    fireEvent.keyDown(within(hat(bolge)).getByRole('button', { name: 'OP 20 Tornalama' }), { key: 'Delete' });
    // Görünen numara sıradandır: silinince ardındaki adım OP 20 olur; kart sayısı ve bildirim ölçülür.
    const kartlar = () => within(hat(bolge)).getAllByRole('button', { name: /^OP \d+ Tornalama$/ });
    expect(kartlar()).toHaveLength(2);
    expect(await screen.findByText(/OP 20 Tornalama silindi\./, undefined, BEKLE)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Geri al' }).at(-1) as HTMLElement);
    await waitFor(() => { expect(kartlar()).toHaveLength(3); }, BEKLE);
  }, 30000);
});
