import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ElleDuzeltmeBilgisi, ElleHareketSecenekleri, ElleYenidenYazGovdesi } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { duzeltmeHatalari, duzeltmeOzeti, kayitliDegerler, secenegeUydur } from './kayit-duzelt-formu.ts';
import { UretimAkisiKayitDuzelt } from './UretimAkisiKayitDuzelt.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const adim = (id: number, opNo: number, operatorIdleri: number[], makine: number): ElleHareketSecenekleri['emirler'][number]['adimlar'][number] => ({
  id, opNo, ad: `ORN adım ${String(opNo)}`, makineId: makine, makineler: [{ id: makine, kod: `ORN-M-${String(makine)}`, ad: 'ORN makine' }], operatorIdleri, giren: 50, girilen: 4, tur: 'uretim', fason: null, fasonFirma: null,
});
const SECENEK: ElleHareketSecenekleri = {
  emirler: [{ id: 7, no: 'ORN-UE-7', parca: 'ORN Mil', adet: 50, siparis: null, adimlar: [adim(3, 10, [1, 3], 7), adim(4, 20, [2, 3], 8)] }],
  operatorler: [{ id: 1, ad: 'ORN Bir' }, { id: 2, ad: 'ORN İki' }, { id: 3, ad: 'ORN Üç' }], hurdaNedenleri: [],
};
const BILGI: ElleDuzeltmeBilgisi = {
  sayimId: 12, emirId: 7, tur: 'saglam', adet: 4, hurdaNedeniId: null, engel: null, kapanisKilitli: false, hurdaNedenleri: [{ id: 5, ad: 'ORN çapak' }],
  kayit: { isEmriId: 3, operatorId: 1, makineId: 7, baslangic: null, bitis: '2026-12-05T07:40:00Z' },
};
const SATIR = { zaman: '2026-12-05T07:40:00Z', saglam: 4, hurda: null, emir: { id: 7, no: 'ORN-UE-7' } } as unknown as UretimAkisiSatiri;
const ENGEL = () => json(409, { kod: 'CAKISMA', mesaj: 'ORN engel', ayrinti: { elleEngelleri: [{ kod: 'makine-dolu', metin: 'ORN makine dolu.' }] } });

async function pencereAc(yaz: () => Response | Promise<Response>, bilgi: ElleDuzeltmeBilgisi = BILGI, secenek = SECENEK) {
  const istekler = sunucuKur(OKUYUCU, {
    'GET /adimli-emirler/elle-duzeltme/12': () => json(200, bilgi), 'GET /adimli-emirler/elle-hareket/secenekler': () => json(200, secenek), 'POST /adimli-emirler/7/elle-yeniden-yaz': yaz,
  });
  ac([{ yol: '/', ekran: () => <UretimAkisiKayitDuzelt satir={SATIR} sayimId={12} tur={bilgi.tur} /> }], '/');
  fireEvent.click(await screen.findByRole('button', { name: /^Diğer düzeltmeler/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /^Kaydı düzelt/ }));
  // Bilgi okununca form penceresi okuma penceresinin yerini alır.
  await screen.findByLabelText(/^Emir/);
  const p = within(screen.getByRole('dialog', { name: /^Kaydı düzelt/ }));
  const govdeler = () => istekler.filter((i) => i.yontem === 'POST').map((i) => (i.govde as ElleYenidenYazGovdesi).yeni);
  const alan = (ad: RegExp, value: string) => { fireEvent.change(p.getByLabelText(ad), { target: { value } }); };
  return { p, govdeler, alan, kutu: (ad: RegExp) => p.getByLabelText<HTMLInputElement>(ad).value };
}

describe('Kaydı düzelt (4401 D2, 5502)', () => {
  it('adım değişince o adımda çalışamayan üreten ve olmayan makine gitmez: alan boşalır, işaretlenir', async () => {
    const { p, govdeler, alan, kutu } = await pencereAc(() => json(200, { hareketId: 1, uyari: null }));
    alan(/^Düzeltme nedeni/, 'ORN yanlış adım');
    alan(/^Adım/, '4');
    expect([kutu(/^Üreten/), kutu(/^Makine/)]).toEqual(['', '']);
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz (1 eksik)' }));
    expect(p.getByText('Üreteni seçin.')).toBeTruthy();
    expect(govdeler()).toEqual([]);
    alan(/^Üreten/, '3');
    // Yeni adımda da çalışabilen kişi korunur.
    alan(/^Adım/, '3');
    expect(kutu(/^Üreten/)).toBe('3');
    alan(/^Adım/, '4');
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(govdeler()).toEqual([expect.objectContaining({ isEmriId: 4, operatorId: 3, makineId: null, baslangic: null, saglam: 4, hurda: 0, engelOnayi: false })]);
  });

  it('engel onayı yalnız görülen kayıt içindir: alan değişince liste kalkar, yeni kayıt onaysız gider', async () => {
    const { p, govdeler, alan } = await pencereAc(ENGEL);
    alan(/^Düzeltme nedeni/, 'ORN');
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz' }));
    expect(await p.findByText('ORN makine dolu.')).toBeTruthy();
    // Form gönderimi (Ctrl+Enter) onay sayılmaz.
    fireEvent.submit(p.getByRole('button', { name: 'Düzeltmeyi yaz' }).closest('form')!);
    expect(govdeler()).toHaveLength(1);
    alan(/^Sağlam/, '9');
    expect(p.queryByText('ORN makine dolu.')).toBeNull();
    expect(p.queryByRole('button', { name: 'Onaylayıp düzeltmeyi yaz' })).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz' }));
    fireEvent.click(await p.findByRole('button', { name: 'Onaylayıp düzeltmeyi yaz' }));
    await waitFor(() => { expect(govdeler()).toHaveLength(3); });
    expect(govdeler().map((g) => [g.saglam, g.engelOnayi])).toEqual([[4, false], [9, false], [9, true]]);
  });

  it('cevap gelmezse yazılmış olabileceği söylenir; aynı değerle yeniden basış aynı istek kimliğini taşır, değişen değer yeni kimlik alır', async () => {
    const { p, alan } = await pencereAc(() => json(504, { kod: 'HATA', mesaj: 'ORN' }));
    const kimlikler = () => vi.mocked(fetch).mock.calls.filter(([, s]) => s?.method === 'POST').map(([, s]) => new Headers(s?.headers).get('istek-kimligi'));
    alan(/^Düzeltme nedeni/, 'ORN');
    const bas = async () => { fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz' })); await p.findByText(/^Cevap gelmedi, düzeltme yazılmış olabilir\./, undefined, { timeout: 15_000 }); };
    await bas();
    const ilk = kimlikler().length;
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz' }));
    await waitFor(() => { expect(kimlikler().length).toBeGreaterThan(ilk); });
    expect(new Set(kimlikler()).size).toBe(1);
    await waitFor(() => { expect(p.getByRole<HTMLButtonElement>('button', { name: 'Düzeltmeyi yaz' }).getAttribute('aria-busy')).not.toBe('true'); }, { timeout: 15_000 });
    alan(/^Sağlam/, '5');
    await bas();
    expect(new Set(kimlikler()).size).toBe(2);
  }, 60_000);

  it('eksikler birlikte işaretlenir; sunucunun reddi yazılanları silmez ve onay sormaz', async () => {
    const { p, govdeler, alan, kutu } = await pencereAc(() => json(409, { kod: 'CAKISMA', mesaj: 'ORN satır zaten nötrlendi.' }));
    alan(/^Bitiş/, 'dün');
    alan(/^Sağlam/, '4,5');
    fireEvent.click(p.getByRole('button', { name: /^Düzeltmeyi yaz/ }));
    expect(p.getByText('Adet 1 ya da daha büyük tam sayı olmalı.')).toBeTruthy();
    expect(p.getByText('Düzeltme nedenini yazın.')).toBeTruthy();
    expect(p.getByLabelText(/^Bitiş/).getAttribute('aria-invalid')).toBe('true');
    expect(govdeler()).toEqual([]);
    alan(/^Bitiş/, '05.12.2026 10:40'); alan(/^Sağlam/, '6'); alan(/^Düzeltme nedeni/, 'ORN');
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz' }));
    expect(await p.findByText('ORN satır zaten nötrlendi.')).toBeTruthy();
    expect(kutu(/^Sağlam/)).toBe('6');
    expect(p.queryByRole('button', { name: 'Onaylayıp düzeltmeyi yaz' })).toBeNull();
  });

  it('hurda satırı hurda olarak ve nedeniyle yazılır, sağlam sıfır gider', async () => {
    const { p, govdeler, alan, kutu } = await pencereAc(() => json(200, { hareketId: 1, uyari: null }), { ...BILGI, tur: 'hurda', adet: 3, hurdaNedeniId: 5, hurdaNedenleri: [...BILGI.hurdaNedenleri, { id: 6, ad: 'ORN ölçü' }] });
    expect(kutu(/^Hurda nedeni/)).toBe('5');
    alan(/^Hurda nedeni/, '');
    alan(/^Düzeltme nedeni/, 'ORN');
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz (1 eksik)' }));
    expect(p.getByText('Hurda nedenini seçin.')).toBeTruthy();
    expect(govdeler()).toEqual([]);
    alan(/^Hurda nedeni/, '6');
    alan(/^Hurda(?! nedeni)/, '2');
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz' }));
    await waitFor(() => { expect(govdeler()).toEqual([expect.objectContaining({ saglam: 0, hurda: 2, hurdaNedeniId: 6 })]); });
  });

  it('kapanışı onaylı satırda form açılmaz, neden ve kapanış bağlantısı görünür', async () => {
    const engel = 'ORN kapanış onaylandı.';
    sunucuKur(OKUYUCU, { 'GET /adimli-emirler/elle-duzeltme/12': () => json(200, { ...BILGI, engel, kapanisKilitli: true }), 'GET /adimli-emirler/elle-hareket/secenekler': () => json(200, SECENEK) });
    ac([{ yol: '/', ekran: () => <UretimAkisiKayitDuzelt satir={SATIR} sayimId={12} tur="saglam" /> }], '/');
    fireEvent.click(await screen.findByRole('button', { name: /^Diğer düzeltmeler/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Kaydı düzelt/ }));
    expect(await screen.findByText(engel)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Kapanışı geri aç' }).getAttribute('href')).toBe('/uretim-emirleri/kapanis?emir=7');
    expect(screen.queryByLabelText(/^Emir/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Düzeltmeyi yaz/ })).toBeNull();
  });

  it('kapanmış emrin satırında adım boş gelir ve nedeni yazar; emrin adı seçimde ve özette görünür', async () => {
    const { p, govdeler, alan } = await pencereAc(ENGEL, BILGI, { ...SECENEK, emirler: [{ ...SECENEK.emirler[0]!, id: 8, no: 'ORN-UE-8' }] });
    const emir = p.getByLabelText<HTMLSelectElement>(/^Emir/);
    expect(emir.selectedOptions[0]!.textContent).toBe('ORN-UE-7');
    expect(within(p.getByRole('complementary', { name: 'Özet' })).getByText('ORN-UE-7')).toBeTruthy();
    expect(p.getByText(/^Satırın adımı bitti ya da elle girişe kapalı/)).toBeTruthy();
    expect(p.getByLabelText<HTMLSelectElement>(/^Adım/).value).toBe('');
    alan(/^Düzeltme nedeni/, 'ORN');
    fireEvent.click(p.getByRole('button', { name: /^Düzeltmeyi yaz/ }));
    expect(p.getByText('Adımı seçin.')).toBeTruthy();
    expect(govdeler()).toEqual([]);
  });

  it('engelle dönen istek kesin cevaptır: onay yeni istek kimliğiyle gider', async () => {
    const { p, govdeler, alan } = await pencereAc(ENGEL);
    alan(/^Düzeltme nedeni/, 'ORN');
    const yaz = p.getByRole('button', { name: 'Düzeltmeyi yaz' });
    fireEvent.click(yaz);
    await p.findByText('ORN makine dolu.');
    // Aynı değere dönülür: gövde öncekiyle birebir aynıdır, kimlik yine de yenidir.
    alan(/^Sağlam/, '5'); alan(/^Sağlam/, '4');
    fireEvent.click(p.getByRole('button', { name: 'Düzeltmeyi yaz' }));
    fireEvent.click(await p.findByRole('button', { name: 'Onaylayıp düzeltmeyi yaz' }));
    await waitFor(() => { expect(govdeler()).toHaveLength(3); });
    const kimlikler = vi.mocked(fetch).mock.calls.filter(([, s]) => s?.method === 'POST').map(([, s]) => new Headers(s?.headers).get('istek-kimligi'));
    expect(kimlikler[0]).toBeTruthy();
    expect(new Set(kimlikler).size).toBe(3);
  });

  it('kayıtlı üreteni pasifleşmiş, makinesi alınmış satırda ikisi de boş gelir ve söylenir', async () => {
    const { p, kutu } = await pencereAc(ENGEL, { ...BILGI, kayit: { ...BILGI.kayit, operatorId: 99, makineId: 98 } });
    expect([kutu(/^Üreten/), kutu(/^Makine/)]).toEqual(['', '']);
    expect(p.getByText('Kayıtlı makine bu adımda artık yok; adımın makinesi yazılır.')).toBeTruthy();
  });
});

describe('Kaydı düzelt özeti', () => {
  const simdi = new Date(2026, 11, 5, 12, 0);
  const d = kayitliDegerler(BILGI);
  const ozet = (ek: Partial<typeof d>, b = BILGI) => duzeltmeOzeti({ d: { ...d, neden: 'ORN', ...ek }, b, s: SECENEK, tur: b.tur, emirNo: 'ORN-UE-7', simdi, engelVar: false });
  it('yalnız değişeni eski ve yeni değeriyle yazar; eski değerine dönen ve aynı anı başka yazan saat değişmiş sayılmaz', () => {
    expect(ozet({}).not).toBe('Değişen bir şey yok.');
    expect(ozet({ bitis: d.bitis.slice(11), adet: ' 4 ' }).not).toBe('Değişen bir şey yok.');
    const s = ozet({ ureten: '3', adet: '9' });
    expect([s.not, s.sonuc]).toEqual(['Değişen: üreten, sağlam.', '9 sağlam']);
    expect(s.satirlar.find((x) => x.ad === 'Üreten')?.deger).toBe('ORN Bir → ORN Üç');
  });
  it('sayı olmayan adet, çözülmeyen saat ve hurda nedeni eksikse yazılmaz; boş başlangıç eksik değildir', () => {
    for (const adet of ['', '0', '-1', 'x', '1.250', '4,5']) expect(duzeltmeHatalari({ ...d, neden: 'ORN', adet }, 'saglam', simdi)).toEqual({ adet: 'Adet 1 ya da daha büyük tam sayı olmalı.' });
    expect(Object.keys(duzeltmeHatalari({ ...d, baslangic: '25:99' }, 'hurda', simdi)).sort()).toEqual(['baslangic', 'hurdaNedeni', 'neden']);
    expect(duzeltmeHatalari({ ...d, neden: 'ORN' }, 'saglam', simdi)).toEqual({});
  });
  it('seçeneklerde olmayan adım boş gelir', () => {
    expect(secenegeUydur(SECENEK, { ...d, adim: '88' })).toMatchObject({ adim: '', makine: '', ureten: '1' });
  });
});
