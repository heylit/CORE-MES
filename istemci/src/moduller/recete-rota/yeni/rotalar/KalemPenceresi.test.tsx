import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 5358: çok girenli adım kartı sıkıştırmaz; girenler ve yan ürünler tek düğmenin penceresindedir. Veriler uydurmadır.
const BEKLE = { timeout: 4000 };
type Kalem = { malzemeId: number; miktar: number };
type Govde = { adimlar: { bilesenler: Kalem[] }[] };
const HAM = (id: string, kod: string, ad: string) => ({
  id, kayitNo: Number(id), code: kod, name: ad, type: 'ham', unit: 'adet', cost: null, stock: 2, min: id === '32' ? 5 : null, aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true,
});
const kur = (kisi = YONETICI) => {
  const k: { govde: Govde | null } = { govde: null };
  const cok = adimOrnegi({ ins: [{ itemId: '31', qty: 1, scrap: 0 }, { itemId: '32', qty: 2, scrap: 0 }, { itemId: '33', qty: 4, scrap: 0 }] });
  const d = rotaDurumu([kisi === OKUYAN ? revizyonOrnegi('71', 'A', 'yururlukte', 3, [cok]) : revizyonOrnegi('72', 'B', 'taslak', 4, [cok, adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] })])]);
  d.items = [...(d.items ?? []), HAM('31', 'HM-0031', 'Örnek lama'), HAM('32', 'HM-0032', 'Örnek mil'), HAM('33', 'HM-0033', 'Örnek pim'), HAM('34', 'HM-0034', 'Örnek burç')] as NonNullable<typeof d.items>;
  sunucuKur(kisi, { durum: d, yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { k.govde = g as Govde; return json(200, { id: 72, durum: 'taslak', surum: 5 }); } } });
  return k;
};
const pencereAc = async () => {
  rrAc('/recete-rota/schema');
  const hat = await screen.findByRole('group', { name: 'Yatay hat' });
  const dugme = await within(hat).findByRole('button', { name: '3 giren, OP 10' });
  fireEvent.click(dugme);
  return { hat, dugme, pencere: screen.getByRole('dialog', { name: 'OP 10 girenleri' }) };
};
const girenler = (k: { govde: Govde | null }) => k.govde?.adimlar[0]?.bilesenler.map((x) => [x.malzemeId, x.miktar]);

describe('5358 girenler penceresi', () => {
  it('çok giren tek düğmedir; pencerede her kalem kodu, adı ve miktarıyla durur, düşük stok yazılır', async () => {
    kur();
    const { hat, dugme, pencere } = await pencereAc();
    expect(within(hat).getAllByRole('button', { name: /giren/ })).toHaveLength(1);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    expect(['HM-0031', 'HM-0032', 'HM-0033'].map((kod) => within(pencere).getByRole<HTMLInputElement>('textbox', { name: `${kod} miktarı` }).value)).toEqual(['1', '2', '4']);
    expect(within(pencere).getAllByText('Stok düşük')).toHaveLength(1);
  }, 30000);

  it('miktar yazılır, kalem kaldırılır; ikisi de kaydedilir ve pencere açık kalır', async () => {
    const k = kur();
    const { pencere } = await pencereAc();
    const m = within(pencere).getByRole('textbox', { name: 'HM-0032 miktarı' });
    fireEvent.change(m, { target: { value: '2,5' } });
    fireEvent.blur(m);
    fireEvent.click(within(pencere).getByRole('button', { name: 'HM-0033 kalemini kaldır' }));
    await waitFor(() => { expect(girenler(k)).toEqual([[31, 1], [32, 2.5]]); }, BEKLE);
    expect(screen.getByRole('dialog', { name: 'OP 10 girenleri' })).toBeTruthy();
  }, 30000);

  it('ada dokununca kalemin ayrıntısı açılır; Esc ve dışarı basmak pencereyi kapatır', async () => {
    kur();
    const { hat, dugme, pencere } = await pencereAc();
    fireEvent.click(within(pencere).getByRole('button', { name: /^HM-0033 (?!kalemini)|^HM-0033Örnek/ }));
    expect(screen.queryByRole('dialog', { name: 'OP 10 girenleri' })).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Düzenleme paneli' }).textContent).toContain('HM-0033');
    fireEvent.click(within(hat).getByRole('button', { name: '3 giren, OP 10' }));
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'OP 10 girenleri' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'OP 10 girenleri' })).toBeNull();
    fireEvent.click(dugme.isConnected ? dugme : within(hat).getByRole('button', { name: '3 giren, OP 10' }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog', { name: 'OP 10 girenleri' })).toBeNull();
  }, 30000);

  it('yalnız okuyan kişi girenleri görür, değiştiremez', async () => {
    kur(OKUYAN);
    const { pencere } = await pencereAc();
    expect(within(pencere).getByText('HM-0031')).toBeTruthy();
    expect(within(pencere).getByRole<HTMLInputElement>('textbox', { name: 'HM-0031 miktarı' }).disabled).toBe(true);
    expect(within(pencere).queryByRole('button', { name: /kaldır|Ekle/ })).toBeNull();
    expect(within(pencere).queryByRole('button', { name: /Listeden seç/ })).toBeNull();
  }, 30000);

  it('yan ürün penceresinde miktar ve kaldırma yan ürünlere yazılır, girenler değişmez; süresi boş adımın kartında "Süre yok" yazar', async () => {
    const d = rotaDurumu([revizyonOrnegi('72', 'B', 'taslak', 4, [
      adimOrnegi({ proc: null, cycle: null, ins: [{ itemId: '31', qty: 1, scrap: 0 }, { itemId: '32', qty: 2, scrap: 0 }], outs: [{ itemId: '33', qty: 1, kind: 'yan' }, { itemId: '34', qty: 3, kind: 'yan' }] }),
    ])]);
    d.items = [...(d.items ?? []), HAM('31', 'HM-0031', 'Örnek lama'), HAM('32', 'HM-0032', 'Örnek mil'), HAM('33', 'HM-0033', 'Örnek talaş'), HAM('34', 'HM-0034', 'Örnek parça')] as NonNullable<typeof d.items>;
    const k: { govde: { adimlar: { bilesenler: Kalem[]; yanUrunler: Kalem[] }[] } | null } = { govde: null };
    sunucuKur(YONETICI, { durum: d, yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { k.govde = g as typeof k.govde; return json(200, { id: 72, durum: 'taslak', surum: 5 }); } } });
    rrAc('/recete-rota/schema');
    const hat = await screen.findByRole('group', { name: 'Yatay hat' });
    expect(within(hat).getByRole('button', { name: 'OP 10 Tornalama' }).textContent).toContain('Süre yok');
    fireEvent.click(await within(hat).findByRole('button', { name: '2 yan ürün, OP 10' }));
    const pencere = screen.getByRole('dialog', { name: 'OP 10 yan ürünleri' });
    const m = within(pencere).getByRole('textbox', { name: 'HM-0034 miktarı' });
    fireEvent.change(m, { target: { value: '5' } });
    fireEvent.blur(m);
    fireEvent.click(within(pencere).getByRole('button', { name: 'HM-0033 kalemini kaldır' }));
    await waitFor(() => { expect(k.govde?.adimlar[0]?.yanUrunler.map((x) => [x.malzemeId, x.miktar])).toEqual([[34, 5]]); }, BEKLE);
    expect(k.govde?.adimlar[0]?.bilesenler.map((x) => [x.malzemeId, x.miktar])).toEqual([[31, 1], [32, 2]]);
  }, 30000);
});
