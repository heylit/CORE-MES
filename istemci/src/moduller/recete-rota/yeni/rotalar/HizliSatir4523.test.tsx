import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 4523: yatay hatta seçili adımın istasyon ve süreleri hattın üstündeki hızlı satırda yazılır; Delete siler, Alt+sağ ok gezer.
// Veriler uydurmadır.
const BEKLE = { timeout: 4000 };
type GovdeAdim = { opNo: number | null; dal: string | null; islemSuresiDk: number | null; hazirlikDk: number | null; ayarDk: number | null };
type Govde = { adimlar: GovdeAdim[] };
const UC = () => [
  adimOrnegi(),
  adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }),
  adimOrnegi({ id: 'o30', seq: 30, opNo: 30, stationId: null, fasonId: '7', setup: null, proc: null, cycle: null, terminGun: 3, ins: [] }),
];
const kur = (adimlar = UC()) => {
  const k: { govde: Govde | null } = { govde: null };
  sunucuKur(YONETICI, {
    durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', 'taslak', 4, adimlar)]),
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
    // İşlem yalnız işlem süresine yazılır; hazırlık ve ayar değişmez.
    expect(k.govde?.adimlar[0]).toMatchObject({ opNo: 10, islemSuresiDk: 7, hazirlikDk: 0, ayarDk: 30 });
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

  it('Hazırlık toplam hazırlığa yazılır (ayar işaretliyken fark ayara), işlem süresi değişmez', async () => {
    const k = kur();
    const bolge = await ac();
    fireEvent.click(within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' }));
    const satir = within(bolge).getByRole('group', { name: 'OP 10 hızlı düzenleme' });
    const haz = within(satir).getByLabelText('Hazırlık') as HTMLInputElement;
    fireEvent.change(haz, { target: { value: '45' } });
    fireEvent.keyDown(haz, { key: 'Enter' });
    fireEvent.blur(haz);
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    expect(k.govde?.adimlar[0]).toMatchObject({ opNo: 10, islemSuresiDk: 5, hazirlikDk: 0, ayarDk: 45 });
  }, 30000);

  it('Alt+Shift+ok adımı yalnız kendi şeridinde taşır; dal adımı ana hatta geçmez', async () => {
    const k = kur([
      adimOrnegi(),
      adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }),
      adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [] }),
      adimOrnegi({ id: 'o40', seq: 40, opNo: 40, ins: [], dal: 'A' }),
      adimOrnegi({ id: 'o50', seq: 50, opNo: 50, ins: [], birlesen: ['A'] }),
    ]);
    const bolge = await ac();
    // Dalın tek adımı: şeridinde komşusu yok, taşınmaz (ana hattaki OP 50'nin yerine geçmez). Çatal (OP 30) yerinde kalır.
    // Listede bir önceki adım ana hattaki OP 30'dur; şeritten çıkıp onun önüne geçerse çatal değişir ve onay penceresi açılır.
    const dal = within(hat(bolge)).getByRole('button', { name: 'OP 40 Tornalama' });
    fireEvent.click(dal);
    fireEvent.keyDown(dal, { key: 'ArrowLeft', altKey: true, shiftKey: true });
    fireEvent.keyDown(dal, { key: 'ArrowRight', altKey: true, shiftKey: true });
    expect(within(bolge).queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const kart10 = within(hat(bolge)).getByRole('button', { name: 'OP 10 Tornalama' });
    fireEvent.click(kart10);
    fireEvent.keyDown(kart10, { key: 'ArrowRight', altKey: true, shiftKey: true });
    await waitFor(() => { expect(k.govde).not.toBeNull(); }, BEKLE);
    const l = k.govde?.adimlar ?? [];
    const ana = l.filter((x) => x.dal === null).map((x) => x.opNo);
    expect(ana.indexOf(10)).toBe(ana.indexOf(20) + 1);
    expect(l.filter((x) => x.dal === 'A').map((x) => x.opNo)).toEqual([40]);
    // Bütün sıra: yalnız OP 10 ile OP 20 yer değiştirdi; dal adımı OP 40 yerinde.
    expect(l.map((x) => x.opNo)).toEqual([20, 10, 30, 40, 50]);
    expect(within(bolge).queryByRole('dialog')).toBeNull();
  }, 30000);
});
