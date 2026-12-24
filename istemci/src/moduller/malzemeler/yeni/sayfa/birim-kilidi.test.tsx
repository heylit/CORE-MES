import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORNEK_AYAR, ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { YONETICI, bolumAc, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

// 4946: kullanılan kartın stok birimini sunucu değiştirmez; ekran nedeni, kullanıldığı yerleri ve doğru yolu gösterir.
const AYRINTI = {
  kullanim: [{ tur: 'üretim emri', adet: 2, yetkisiz: false, ornekler: [{ etiket: 'ORN-UE-1', yol: '/uretim-emirleri/1' }] }],
  diger: { adet: 3, moduller: ['Stok hareketleri'] },
};
const RET: Yanit = () => json(409, { kod: 'BAGIMLI_KAYIT', mesaj: 'ORN birim değişmez.', alan: 'kayit.com.birim', ayrinti: AYRINTI });
const KAYDET = 'POST /malzeme-katalogu-kartlari/mornek1/kaydet';
const KART = { ...ornekKayit('mornek1', 'HM-MET-C45-0001', 'Örnek çubuk C45 Ø50'), com: { kod: 'HM-MET-C45-0001', ad: 'Örnek çubuk C45 Ø50', birim: 'kg' } };
const kartlar = (kayit: Record<string, unknown>): Record<string, Yanit> => ({
  'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'mornek1', no: 1, kayit, surum: 4 }], toplam: 1 }),
});
const pencere = () => screen.findByRole('dialog', { name: 'Stok birimi değiştirilemez' });
const birim = () => document.querySelector<HTMLSelectElement>('#tc-my-stok-birimi')!;
const kaydet = () => { fireEvent.click(screen.getByRole('button', { name: /^(Kataloğa kaydet|Değişiklikleri kaydet)$/ })); };

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

async function birimiDegistir(yanit: Yanit) {
  const istekler = sunucuKur(YONETICI, { ...kartlar(KART), [KAYDET]: yanit });
  yeniEkranAc('/malzemeler/yeni?kart=mornek1');
  await screen.findByRole('group', { name: 'Kart bölümleri' });
  bolumAc(/Ticari/);
  fireEvent.change(birim(), { target: { value: 'adet' } });
  kaydet();
  return istekler;
}

describe('4946 stok birimi kilidi penceresi', () => {
  test('düzenlemede ret: iki birim, kullanıldığı yerler ve yeni kart yolu; bildirimde ikinci kez yazılmaz', async () => {
    await birimiDegistir(RET);
    const p = within(await pencere());
    expect(p.getByText(/HM-MET-C45-0001 kartının birimi "kg" yerine "adet" yapılamaz/)).toBeTruthy();
    expect(p.getByRole('list', { name: 'Kullanıldığı yerler' }).textContent).toContain('2 üretim emri');
    expect(p.getByRole('link', { name: 'ORN-UE-1' })).toBeTruthy();
    const yol = p.getByText(/Doğru birimle yeni kart açın/);
    expect(yol.compareDocumentPosition(p.getByRole('list', { name: 'Kullanıldığı yerler' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(p.getByText(/buradaki değişiklikler geçmez, stok birimini yeni kartta seçin\.$/)).toBeTruthy();
    expect(screen.queryByText('ORN birim değişmez.')).toBeNull();
  });

  test('"Birimi geri al" yalnız birimi geri yazar; öteki değişiklik kalır ve yeniden kaydedilebilir', async () => {
    let ilk = true;
    const istekler = await birimiDegistir((g, y) => { if (ilk) { ilk = false; return RET(g, y); } return json(200, { id: 'mornek1', stok_kodu: 'HM-MET-C45-0001', surum: 5 }); });
    const p = await pencere();
    fireEvent.click(within(p).getByRole('button', { name: 'Birimi geri al' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Stok birimi değiştirilemez' })).toBeNull(); });
    expect(birim().value).toBe('kg');
    fireEvent.change(screen.getByLabelText('Notlar'), { target: { value: 'ORN not' } });
    kaydet();
    await waitFor(() => { expect(istekler.filter((i) => i.yol.endsWith('/kaydet'))).toHaveLength(2); });
    const [, son] = istekler.filter((i) => i.yol.endsWith('/kaydet'));
    expect(JSON.stringify(son!.govde)).toContain('ORN not');
    expect(JSON.stringify(son!.govde)).not.toContain('"birim":"adet"');
  });

  test('"Yeni kart aç" kartın kopyasıyla yeni karta geçer', async () => {
    await birimiDegistir(RET);
    fireEvent.click(within(await pencere()).getByRole('button', { name: 'Yeni kart aç' }));
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Değişiklikleri kaydet' })).toBeNull(); });
    expect(screen.getByTestId('arama').textContent).not.toContain('kart=');
  });

  test('talep onayında ret aynı pencereyle ve yalnız "Tamam" ile; başka ret bildirimde kalır', async () => {
    const talep = { durum: 'beklemede', by: 7, byAd: 'Deneme Yazan', t: 1, yeni: { ...KART, com: { ...KART.com, birim: 'adet' } }, farklar: [{ f: 'Birim', a: 'kg', b: 'adet' }] };
    let yanit: Yanit = RET;
    sunucuKur(YONETICI, { ...kartlar({ ...KART, talep }), [KAYDET]: (g, y) => yanit(g, y), 'GET /malzeme-katalogu-ayarlari': () => json(200, ORNEK_AYAR) });
    yeniEkranAc('/malzemeler/kart/mornek1');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişikliği onayla' }));
    const p = within(await pencere());
    expect(p.getByText(/"kg" yerine "adet" yapılamaz/)).toBeTruthy();
    expect(p.queryByRole('button', { name: 'Birimi geri al' })).toBeNull();
    expect(p.queryByRole('button', { name: 'Yeni kart aç' })).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Tamam' }));
    yanit = () => json(403, { kod: 'YETKI_YOK', mesaj: 'Kendi gönderdiğin değişiklik talebini onaylayamazsın.' });
    fireEvent.click(screen.getByRole('button', { name: 'Değişikliği onayla' }));
    expect(await screen.findByText('Kendi gönderdiğin değişiklik talebini onaylayamazsın.')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Stok birimi değiştirilemez' })).toBeNull();
  });
});
