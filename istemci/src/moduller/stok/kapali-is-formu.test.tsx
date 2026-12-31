import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { isleriAc, json, kartlari, onayla, ornekTeslim, sec, secimDegeri, secimMetinleri, secimSecenekleri, secimYok, sonDurak, sunucuKur } from './test-ortak.tsx';
import { ustEylemler } from './ust-eylem.tsx';

// 5000: bitmiş işin eksiğini kapatacak parçası sepette işiyle durur, "Başka yere teslim et" formunda işiyle seçilir. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
const KUTU: TeslimKutusuCevabi = {
  gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 1, kod: 'T1', ad: 'Torna 1' }], hedefIstasyonlar: [{ id: 1, kod: 'T1', ad: 'Torna 1' }, { id: 2, kod: 'F2', ad: 'Freze 2' }],
  depoKonumlari: [{ id: 5, kod: 'KABUL', ad: 'Mal kabul' }], araAlanlar: [], buradakiIstasyonId: 1, harita: null, zemin: null,
};
const SONRAKI = { istasyonId: 2, kod: 'F2', ad: 'Freze 2', opNo: 20 };
const satir = (ek: object) => ({
  malzemeId: 901, kod: 'HM-1', ad: 'Deneme mil', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '3.000', yolda: '0.000', uretimEmriId: 70, emirNo: 'UE-000070',
  getiren: null, gelis: null, koken: 'uretim', sonraki: SONRAKI, sonrakiYok: null, rezervPayi: true, ...ek,
});
const ACIK_SATIR = satir({});
const kapali = (kapaliIs: 'bitti' | 'iptal') => satir({ miktar: '1.000', uretimEmriId: 60, emirNo: 'UE-000060', kapaliIs });
const EMIRLER = { emirler: [
  { id: 70, emirNo: 'UE-000070', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 3, durum: 'basladi' },
  { id: 60, emirNo: 'UE-000060', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 1, durum: 'bitti' },
  { id: 61, emirNo: 'UE-000061', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 1, durum: 'bitti' },
] };
const adimlar = (no: string, durum: string) => ({ emir: { emirNo: no, isEmirleri: [
  { id: 601, opNo: 10, ad: 'Torna', istasyon: { id: 1, ad: 'Torna 1' }, durum: 'tamam' }, { id: 602, opNo: 20, ad: 'Freze', istasyon: { id: 2, ad: 'Freze 2' }, durum }, { id: 603, opNo: 30, ad: 'Taşlama', istasyon: { id: 2, ad: 'Freze 2' }, durum },
] } });
const saran = (ne: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><BildirimSaglayici>{ne}</BildirimSaglayici></QueryClientProvider>);

async function ac(satirlar: object[] = [ACIK_SATIR, kapali('bitti')], kutu: TeslimKutusuCevabi = KUTU) {
  const istekler = sunucuKur(DEPO, {
    'GET /stok/teslim-kutusu/sayac': () => json(200, { gelen: 0 }), 'GET /stok/teslim-kutusu': () => json(200, kutu),
    'GET /stok/teslim-kutusu/sepet': () => json(200, { istasyon: { id: 1, kod: 'T1', ad: 'Torna 1' }, emirler: [], satirlar }),
    'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [] }), 'GET /uretim-emirleri': () => json(200, EMIRLER),
    'GET /adimli-emirler/60': () => json(200, adimlar('UE-000060', 'tamam')), 'GET /adimli-emirler/70': () => json(200, adimlar('UE-000070', 'bekliyor')),
    'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
    'GET /stok/teslim-kutusu/kod-coz?kod=ORN-MLZ': () => json(200, { tur: 'malzeme', malzeme: { id: 950, kod: 'ORN-MLZ', ad: 'ORN levha', birim: null }, parti: null,
      yerler: [5, 6].map((konumId) => ({ konumId, kod: `ORN-${String(konumId)}`, ad: null, tur: 'raf_gozu', istasyonId: null, partiId: 9, partiEtiketi: 'ORN-L9', statuId: null, miktar: '2.000' })) }),
    'GET /stok/teslim-kutusu/kod-coz?kod=KSI-3': () => json(200, { tur: 'kisi', kod: 'KSI-3', kisi: { id: 3, ad: 'ORN Alıcı' }, istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' } }),
  });
  const Dugme = ustEylemler[0]!.dugme;
  saran(<Dugme />);
  fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
  const liste = await isleriAc('Torna 1 sepeti');
  await waitFor(() => expect(secimSecenekleri('Üretim emri')).toContain('70'));
  return { istekler, liste };
}

describe('5000 bitmiş işin eksiğini kapatan parça', () => {
  it('K1, K2, K3: sepette işiyle durur, nedenini yazar; Gönder işin adıyla ve satırın miktarıyla gider', async () => {
    const { istekler, liste } = await ac([ACIK_SATIR, kapali('iptal')]);
    // Yazı yalnız bitmiş işin kartındadır (getByText tek eşleşme ister).
    expect(kartlari(liste)).toHaveLength(2);
    const kart = within(liste).getByText('Bu iş iptal edildi ama eksiği kaldı; bu parça onu kapatır.').closest('li')!;
    expect(liste.textContent).toContain('UE-000060');
    fireEvent.click(within(kart).getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ uretimEmriId: 60, miktar: '1.000', hedef: { istasyonId: 2 }, partiId: 8 }));
  });

  it('5007: üretim lotunun etiketindeki iş no ikinci kez yazılmaz; lot başka işinse ikisi de yazar', async () => {
    await ac([satir({ partiEtiketi: 'LT-1 · Emir UE-000070' }), satir({ partiId: 9, partiEtiketi: 'LT-2 · Emir UE-000070-1' })]);
    const m = secimMetinleri('Malzeme');
    expect(m.map((x) => x.split('UE-000070').length - 1)).toEqual([1, 2]);
  });

  it('K9: satır seçilince işi, sonraki adımı ve yeri hazır gelir; başka iş seçiliyken de değişir; işin adıyla gönderilir', async () => {
    const { istekler } = await ac();
    await sec('Malzeme', '0');
    expect(secimDegeri('Üretim emri')).toBe('70');
    await sec('Malzeme', '1');
    expect(secimDegeri('Üretim emri')).toBe('60');
    expect(screen.getAllByText('Bu iş bitti ama eksiği kaldı; bu parça onu kapatır.').length).toBeGreaterThan(0);
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('602'));
    expect(secimMetinleri('Operasyon')[1]).toContain('Önerilen');
    expect(screen.queryByText(/OP 20 bitmiş; teslim yine yapılır/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '1' } });
    fireEvent.submit(screen.getByLabelText(/Miktar/).closest('form')!);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ uretimEmriId: 60, isEmriId: 602, miktar: '1', hedef: { istasyonId: 2 } }));
  });

  it('K9: listede yalnız burada eksiğini kapatacak parçası olan bitmiş iş vardır; seçilince satırı da seçilir', async () => {
    await ac();
    expect(secimSecenekleri('Üretim emri')).toEqual(['60', '70']);
    expect(secimMetinleri('Üretim emri')[0]).toContain('bitti, eksiği var');
    await sec('Üretim emri', '60');
    await waitFor(() => expect([secimDegeri('Malzeme'), sonDurak()]).toEqual(['1', 'Freze 2']));
    await sec('Üretim emri', '70');
    expect(secimDegeri('Malzeme')).toBe('');
  });

  it('önce kişi okutulur, sonra bitmiş iş seçilir: kişi durur, malzeme ona elden gider', async () => {
    const { istekler } = await ac();
    const form = screen.getByRole('form', { name: 'Malzeme ver' }).parentElement!;
    fireEvent.change(within(form).getByRole('textbox', { name: /Kod/ }), { target: { value: 'KSI-3' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Bul' }));
    await screen.findByText(/^Alıcı: ORN Alıcı\./);
    await sec('Üretim emri', '60');
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('602'));
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '1' } });
    fireEvent.submit(screen.getByLabelText(/Miktar/).closest('form')!);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ uretimEmriId: 60, aliciKodu: 'KSI-3', hedef: { istasyonId: 2 } }));
  });

  it('"Hangi raftan?" sorulurken bitmiş iş seçilirse soru biter, işin satırı seçili kalır', async () => {
    const { istekler } = await ac(undefined, { ...KUTU, depoKonumlari: [...KUTU.depoKonumlari, { id: 6, kod: 'A2', ad: 'ORN Raf A2' }] });
    const form = screen.getByRole('form', { name: 'Malzeme ver' }).parentElement!;
    const okut = (kod: string) => { fireEvent.change(within(form).getByRole('textbox', { name: /Kod/ }), { target: { value: kod } }); fireEvent.click(within(form).getByRole('button', { name: 'Bul' })); };
    okut('ORN-MLZ');
    await screen.findByRole('region', { name: 'Hangi raftan?' });
    await sec('Üretim emri', '60');
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('1'));
    expect(screen.queryByRole('region', { name: 'Hangi raftan?' })).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('K11: kaynak değişince bitmiş iş bırakılır ve listeden düşer; başka satır seçilince satırın işine döner', async () => {
    await ac();
    await sec('Malzeme', '1');
    await sec('Malzeme', '0');
    expect(secimDegeri('Üretim emri')).toBe('70');
    await sec('Malzeme', '1');
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('602'));
    await sec('Nereden', 'k:5');
    expect(secimDegeri('Üretim emri')).toBe('');
    expect(secimYok('Operasyon')).toBeNull();
    await waitFor(() => expect(secimSecenekleri('Üretim emri')).toEqual(['70']));
  });

  it('K11: açık iş seçiliyken kaynak değişirse iş kalır', async () => {
    await ac();
    await sec('Üretim emri', '70');
    await sec('Nereden', 'k:5');
    expect(secimDegeri('Üretim emri')).toBe('70');
  });

  it('K10: bitmiş işin etiketi yalnız burada payı varsa seçilir', async () => {
    await ac();
    const kod = screen.getByRole('textbox', { name: /Kod/ });
    const okut = (k: string) => { fireEvent.change(kod, { target: { value: k } }); fireEvent.submit(kod.closest('form')!); };
    okut('UE:61');
    expect(await screen.findByText('Bu emir açık emirler arasında yok. Aşağıdan seçin.')).toBeTruthy();
    expect(secimDegeri('Üretim emri')).toBe('');
    okut('UE:60');
    await waitFor(() => expect([secimDegeri('Üretim emri'), secimDegeri('Malzeme')]).toEqual(['60', '1']));
    expect(screen.queryByText(/açık emirler arasında yok/)).toBeNull();
  });
});

describe('5440 formdan depoya bırakma', () => {
  it('sepet satırından da bırakma olarak ve işin adıyla gider: teslim alacak kişi beklenmez', async () => {
    const { istekler, liste } = await ac([satir({ sonraki: null, sonrakiYok: 'son-adim', rezervPayi: false })], { ...KUTU, sonAdimYerleri: [{ konumId: 5, kod: 'KABUL', ad: 'Mal kabul', tur: 'raf', yer: null }] });
    fireEvent.click(within(liste).getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ hedef: { konumId: 5 }, birak: true, uretimEmriId: 70 }));
  });
  it('"Depo rafa koysun" ile giden parçadan sonra yer kutusu boşalır; mal kabul adı yazmaz', async () => {
    const { istekler } = await ac([satir({ sonraki: null, sonrakiYok: 'son-adim' })], { ...KUTU, sonAdimYerleri: [{ konumId: 5, kod: 'KABUL', ad: 'Mal kabul', tur: 'raf', yer: null }] });
    fireEvent.click(screen.getByRole('button', { name: 'Başka yere' }));
    await sec('Malzeme', '0');
    await sec('Nereye', 'k:5');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '3' } });
    fireEvent.submit(screen.getByLabelText(/Miktar/).closest('form')!);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ hedef: { konumId: 5 }, birak: true }));
    await waitFor(() => expect(secimYok('Nereye')).toBeNull());
  });
});
