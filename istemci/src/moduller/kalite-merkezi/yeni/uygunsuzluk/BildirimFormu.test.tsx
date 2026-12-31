import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { taslakOku } from '../AdimliForm.tsx';
import { kayitYazmalari, kmAc, MUAYENECI, type TestKayitlari } from '../test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ac = async (sorgu = 'yeni=1', kayitlar: TestKayitlari = {}) => {
  const e = kmAc(`uygunsuzluklar?${sorgu}`, MUAYENECI, kayitlar);
  const form = await screen.findByRole('dialog', { name: 'Uygunsuzluk bildir' });
  const yaz = (etiket: RegExp, value: string) => { fireEvent.change(within(form).getByLabelText(etiket), { target: { value } }); };
  const bildir = () => { fireEvent.click(within(form).getByRole('button', { name: 'Bildir' })); };
  const govde = async () => { await waitFor(() => { expect(kayitYazmalari(e.yazmalar, 'ncr')).toHaveLength(1); }); return (kayitYazmalari(e.yazmalar, 'ncr')[0]!.govde as { govde: Record<string, unknown> }).govde; };
  return { ...e, form, yaz, bildir, govde };
};

describe('Uygunsuzluk bildirimi (5365 KM8, KT5)', () => {
  it('üç zorunlu alan yazılmadan gitmez, nedenleri alanlarında yazar', async () => {
    const { form, bildir, yazmalar } = await ac();
    bildir();
    within(form).getByText(/İş emri, lot ya da parça seçin/);
    within(form).getByText('Parça no yazın.');
    within(form).getByText('Hata tipini seçin.');
    within(form).getByText('Kısaca yazın.');
    expect(kayitYazmalari(yazmalar)).toEqual([]);
  });

  it('üç alanla kaydolur: karar bekler, açıktır, adet bilinmiyorsa sıfır uydurulmaz; kaydın penceresi açılır', async () => {
    const { yaz, bildir, govde } = await ac();
    yaz(/^Parça no/, 'ORN-P1');
    yaz(/^Hata tipi/, 'Montaj');
    yaz(/^Ne gördünüz/, 'ORN eksik vida');
    bildir();
    expect(await govde()).toMatchObject({ parcaNo: 'ORN-P1', hataTipi: 'Montaj', tanim: 'ORN eksik vida', miktar: null, mrb: 'Karar bekliyor', durum: 'Açık' });
    expect(await screen.findByText(/^NCR-\d{4}-0001 açıldı$/)).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Uygunsuzluk bildir' })).toBeNull();
  });

  it('Ek bilgi\'deki her alan kaydedilir', async () => {
    const { yaz, bildir, govde } = await ac('yeni=1', { sup: [{ _id: 's1', kod: 'ORN-T1', ad: 'ORN firma', onay: 'Onaylı' }] });
    const alanlar: [RegExp, string, string][] = [
      [/^NCR no/, 'no', 'NCR-2026-0777'], [/^Tespit tarihi/, 'tarih', '2026-10-05'], [/^Tespit yeri/, 'kaynak', 'Son kontrol'], [/^Ciddiyet/, 'ciddiyet', 'Kritik'], [/^Parça no/, 'parcaNo', 'ORN-P1'],
      [/^Parça adı/, 'parcaAdi', 'ORN mil'], [/^Revizyon/, 'rev', 'C'], [/^Lot \/ seri no/, 'lot', 'ORN-L1'], [/^Proje/, 'proje', 'ORN-PR'], [/^İş emri \/ sipariş/, 'emir', 'ORN-E1'],
      [/^İlgili tedarikçi/, 'tedarikci', 's1'], [/^Sorumlu/, 'sorumlu', 'ORN kişi'], [/^Hata tipi/, 'hataTipi', 'Montaj'], [/^Ne gördünüz/, 'tanim', 'ORN tanım'],
    ];
    const yer = within(screen.getByLabelText(/^Tespit yeri/)).getAllByRole<HTMLOptionElement>('option', { hidden: true }).at(-1)!.value;
    alanlar[2]![2] = yer;
    for (const [etiket, , deger] of alanlar) yaz(etiket, deger);
    yaz(/^Adet/, '2,5');
    bildir();
    expect(await govde()).toMatchObject({ ...Object.fromEntries(alanlar.map(([, k, d]) => [k, d])), miktar: 2.5 });
  });

  it('gelinen parça seçili açılır, adı ondan dolar', async () => {
    const { form, yaz, bildir, govde } = await ac('yeni=1&parcaNo=ORN-P1', { insp: [{ _id: 'i1', lot: 'ORN-L1', parcaNo: 'ORN-P1', parcaAdi: 'ORN mil', rev: 'B' }] });
    await waitFor(() => { expect(within(form).getByLabelText<HTMLInputElement>(/^Parça adı/).value).toBe('ORN mil'); });
    yaz(/^Hata tipi/, 'Montaj');
    yaz(/^Ne gördünüz/, 'ORN');
    bildir();
    expect(await govde()).toMatchObject({ parcaNo: 'ORN-P1', parcaAdi: 'ORN mil' });
  });

  it('yarım kalan bildirim sonraki açılışta sorulur; "Devam et" yazılanı getirir, kaydedince silinir', async () => {
    const ilk = await ac();
    ilk.yaz(/^Parça no/, 'ORN-P1');
    ilk.yaz(/^Ne gördünüz/, 'ORN yarım');
    await waitFor(() => { expect(taslakOku('ncr')?.d.tanim).toBe('ORN yarım'); });
    cleanup();
    const { form, yaz, bildir, govde } = await ac();
    fireEvent.click(within(form).getByRole('button', { name: 'Devam et' }));
    expect(within(form).getByLabelText<HTMLTextAreaElement>(/^Ne gördünüz/).value).toBe('ORN yarım');
    yaz(/^Hata tipi/, 'Montaj');
    bildir();
    expect(await govde()).toMatchObject({ parcaNo: 'ORN-P1', tanim: 'ORN yarım' });
    await waitFor(() => { expect(taslakOku('ncr')).toBeNull(); });
  });

  describe('başka parça seçilince eski parçanın lotu, revizyonu ve iş emri kalmaz', () => {
    const KAYITLAR: TestKayitlari = { insp: [
      { _id: 'i1', lot: 'ORN-L1', parcaNo: 'ORN-P1', parcaAdi: 'ORN mil', rev: 'B', emir: 'ORN-E1' }, { _id: 'i2', parcaNo: 'ORN-P3', parcaAdi: 'ORN flanş' },
    ] };
    const sec = async (form: HTMLElement, ara: string, ad: RegExp) => {
      fireEvent.click(within(form).getByRole('button', { name: 'İş emri, lot ya da parça' }));
      fireEvent.change(await screen.findByRole('combobox', { name: 'İş emri, lot ya da parça ara' }), { target: { value: ara } });
      fireEvent.click(await screen.findByRole('option', { name: ad }));
    };
    const tamamla = async ({ yaz, bildir, govde }: Awaited<ReturnType<typeof ac>>) => {
      yaz(/^Hata tipi/, 'Montaj');
      yaz(/^Ne gördünüz/, 'ORN');
      bildir();
      return govde();
    };

    it('yarım bildirime "Devam et" denildikten sonra; elle yazılan proje durur', async () => {
      const ilk = await ac('yeni=1', KAYITLAR);
      await sec(ilk.form, 'ORN-L1', /ORN-L1/);
      ilk.yaz(/^Proje/, 'ORN-PR');
      await waitFor(() => { expect(taslakOku('ncr')?.d).toMatchObject({ lot: 'ORN-L1', rev: 'B', proje: 'ORN-PR' }); });
      cleanup();
      const e = await ac('yeni=1', KAYITLAR);
      fireEvent.click(within(e.form).getByRole('button', { name: 'Devam et' }));
      await sec(e.form, 'ORN-P3', /ORN-P3/);
      const g = await tamamla(e);
      expect(g).toMatchObject({ parcaNo: 'ORN-P3', parcaAdi: 'ORN flanş', lot: '', rev: '', emir: '', proje: 'ORN-PR' });
      expect(Object.keys(g)).not.toContain('_elle');
    });
  });
});
