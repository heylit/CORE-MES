import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { MalzemeIstegi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { izli, ornekParca, ornekTakip } from './takip-ornek.ts';
import { json, kontrolSatirlari, kontrolKutusu, onayla, ornekTeslim, sunucuKur } from './test-ortak.tsx';
import { TakipGorunumu } from './Takip.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const OPERATOR: Kullanici = { id: 9, ad: 'ORN Operatör', islemler: ['stok.istek'] };
const KUTU: TeslimKutusuCevabi = { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 4, kod: 'T1', ad: 'ORN Torna' }], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: 4, harita: null, zemin: null };
const BEN = { ad: 'ORN Ben', ben: true };
type Satir = ReturnType<typeof ornekTakip> & { istasyonuma: boolean };
const satir = (ek: Partial<Satir> = {}): Satir => ({ ...ornekTakip(ek), istasyonuma: false, ...ek });

async function ac(satirlar: Satir[], kutu: Partial<TeslimKutusuCevabi> = {}, yollar: Parameters<typeof sunucuKur>[1] = {}, depoda = false, istasyonId: number | null = null) {
  const istekler = sunucuKur(OPERATOR, { 'GET /stok/teslim-kutusu/takip': () => json(200, { satirlar, sinirda: false }), ...yollar });
  const gec = { sepet: vi.fn(), gonder: vi.fn(), gotur: vi.fn() };
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><BildirimSaglayici><TakipGorunumu kutu={{ ...KUTU, ...kutu }} depoda={depoda} istasyonId={istasyonId} gec={gec} /></BildirimSaglayici></QueryClientProvider>);
  await waitFor(() => expect(screen.queryByText(/yükleniyor/i)).toBeNull());
  await screen.findByRole('tab', { name: /^Açık / });
  return { istekler, gec };
}
const kart = (ad: string): HTMLElement => screen.getByRole('button', { name: new RegExp(`^${ad}, .*Ayrıntı$`) }).closest('li')!;
const gelen = (ek: Partial<Teslim> = {}): Teslim => ornekTeslim({ id: 41, no: 'TS-41', malzemeAd: 'ORN gelen', miktar: '10', surum: 3, ...ek });

describe('Takip', () => {
  it('sırası bakanda olan üstte ve düğmesiyle; başkası beklenen düğmesiz; biten kendi sekmesinde', async () => {
    await ac([
      satir({ anahtar: 'i1', malzemeAd: 'ORN bekleyen' }),
      satir({ anahtar: 'i2', malzemeAd: 'ORN gelen', bekleyen: '0', parcalar: [ornekParca()] }),
      satir({ anahtar: 'i3', malzemeAd: 'ORN biten', bekleyen: '0', parcalar: [ornekParca({ id: 70, hal: 'alindi', alan: BEN, kapanis: '2026-12-24T10:00:00Z' })] }),
    ], { gelenler: [gelen()] });
    expect(await screen.findByRole('tab', { name: 'Açık 2' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Sıra sizde' })).getByRole('button', { name: 'Teslim al: ORN gelen, 10 adet' })).toBeTruthy();
    const baska = screen.getByRole('region', { name: 'Başkası bekleniyor' });
    expect(within(baska).getAllByRole('button')).toHaveLength(1);
    expect(within(baska).getByText('Depo hazırlayacak')).toBeTruthy();
    expect(screen.queryByText('ORN biten')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Biten' }));
    expect(within(kart('ORN biten')).getByText('Siz teslim aldınız')).toBeTruthy();
  });

  it('yirmiden çok kayıtta sırası bakanda olan en eskisi de ilk açılışta üsttedir; bölüm sayısı gerçek toplamdır', async () => {
    const cok = Array.from({ length: 25 }, (_, i) => satir({ anahtar: `i${String(i + 10)}`, no: `MI-${String(i + 10)}`, malzemeAd: `ORN bekleyen ${String(i)}` }));
    await ac([...cok, satir({ anahtar: 'i1', malzemeAd: 'ORN gelen', bekleyen: '0', parcalar: [ornekParca()] })], { gelenler: [gelen()] });
    expect(within(await screen.findByRole('region', { name: 'Sıra sizde' })).getByRole('button', { name: 'Teslim al: ORN gelen, 10 adet' })).toBeTruthy();
    const baska = screen.getByRole('region', { name: 'Başkası bekleniyor' });
    expect(within(baska).getByRole('heading').textContent).toContain('25');
    expect(within(baska).getAllByRole('listitem').filter((x) => x.classList.contains('tc-mty'))).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: '5 tane daha' }));
    expect(kart('ORN bekleyen 24')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /tane daha/ })).toBeNull();
  });

  it('teslim alma onay kutusundan geçer ve bugünkü ucu çağırır; gelen istenenden azsa düğme kaçının alınacağını yazar', async () => {
    const { istekler } = await ac([satir({ malzemeAd: 'ORN gelen', bekleyen: '6', parcalar: [ornekParca({ miktar: '4' })] })], { gelenler: [gelen({ miktar: '4' })] }, { 'POST /stok/teslimler/41/teslim-al': () => json(200, { teslim: gelen({ durum: 'teslim' }) }) });
    const dugme = await screen.findByRole('button', { name: 'Teslim al: ORN gelen, 4 adet' });
    expect(dugme.textContent).toContain('4 adet al');
    fireEvent.click(dugme);
    expect(kontrolSatirlari(await kontrolKutusu())).toHaveLength(1);
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/stok/teslimler/41/teslim-al', govde: { surum: 3, alinan: '4' } }));
  });

  it('sepetteki götürülür, benden istenen gönderilir; depocuda ikisi de Götürülecek\'e gider', async () => {
    const l = [satir({ anahtar: 'i1', malzemeAd: 'ORN sepetteki', bekleyen: '0', parcalar: [ornekParca({ hal: 'sepette', goturen: BEN })] }), satir({ anahtar: 'i2', no: 'MI-2', malzemeAd: 'ORN istenen' })];
    const benden = izli<MalzemeIstegi>({
      id: 2, no: 'MI-2', kaynakKimligi: 'k', malzemeId: 1, malzemeAd: 'ORN istenen', miktar: '10', karsilanan: null, istasyonId: 4, istasyonAd: 'ORN Torna', uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-12-24T08:00:00Z', guncelleme: '2026-12-24T08:00:00Z', kisiAd: 'ORN', kapatanKisiAd: null, surum: 1, toplamaId: null, toplamaNo: null,
    });
    const { gec } = await ac(l, { bendenIstenenler: [benden] });
    fireEvent.click(await screen.findByRole('button', { name: 'Götür: ORN sepetteki' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gönder: ORN istenen' }));
    expect([gec.sepet.mock.calls.length, gec.gonder.mock.calls.length, gec.gotur.mock.calls.length]).toEqual([1, 1, 0]);
    cleanup();
    const d = await ac(l, {}, {}, true);
    fireEvent.click(await screen.findByRole('button', { name: 'Sepete al: ORN istenen' }));
    expect(d.gec.gotur).toHaveBeenCalledTimes(1);
  });

  it('yoldaki gönderim ayrıntıdan geri çekilir; kim, ne zaman ve lot ayrıntıdadır', async () => {
    const { istekler } = await ac([satir({ malzemeAd: 'ORN giden', bekleyen: '0', parcalar: [ornekParca({ goturen: BEN, surum: 3 })] })], {}, { 'POST /stok/teslimler/41/iptal-et': () => json(200, { teslim: gelen() }) });
    await screen.findByText('Gönderdiniz, ORN Torna alacak');
    fireEvent.click(within(kart('ORN giden')).getByRole('button'));
    const ayrinti = await screen.findByRole('dialog', { name: 'ORN giden ayrıntısı' });
    for (const m of ['ORN-UE-1', 'OP 20', 'ORN mil', 'LT-7']) expect(within(ayrinti).getByText(m)).toBeTruthy();
    expect(ayrinti.textContent).toContain('ORN Operatör 10 adet istedi');
    expect(ayrinti.textContent).toContain('Siz yola çıkardınız');
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Geri çek' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/stok/teslimler/41/iptal-et', govde: { surum: 3 } }));
  });

  it('5768: kalanı iptal edilen istekte ayrıntı ne kadarının neden gelmeyeceğini yazar; iptal yoksa satır yok', async () => {
    const alinan = ornekParca({ id: 71, hal: 'alindi', miktar: '6', alan: BEN, kapanis: '2026-12-24T10:00:00Z' });
    await ac([satir({ anahtar: 'i1', malzemeAd: 'ORN yarım', istenen: '10', bekleyen: '0', birim: 'adet', parcalar: [alinan], iptalKalan: '4', iptalNedeni: 'ORN gerek kalmadı' }), satir({ anahtar: 'i2', no: 'MI-2', malzemeAd: 'ORN tam', bekleyen: '0', parcalar: [{ ...alinan, id: 72 }] })]);
    fireEvent.click(await screen.findByRole('tab', { name: 'Biten' }));
    fireEvent.click(within(kart('ORN yarım')).getByRole('button', { name: /Ayrıntı$/ }));
    expect(within(await screen.findByRole('dialog', { name: 'ORN yarım ayrıntısı' })).getByText('Kalan 4 adet iptal edildi: ORN gerek kalmadı')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Listeye dön' }));
    fireEvent.click(within(kart('ORN tam')).getByRole('button', { name: /Ayrıntı$/ }));
    expect(within(await screen.findByRole('dialog', { name: 'ORN tam ayrıntısı' })).queryByText(/iptal edildi/)).toBeNull();
  });

  it('başkasının işi olan teslimi alma düğmesi yalnız o istasyonda çalışana çıkar; stokta olmayan istenende hazırlama düğmesi yoktur', async () => {
    const l = [satir({ anahtar: 'i1', malzemeAd: 'ORN gelen', bekleyen: '0', parcalar: [ornekParca()] }), satir({ anahtar: 'i2', no: 'MI-2', malzemeAd: 'ORN yok', stokYok: true })];
    const kutu = { gelenler: [gelen({ baskasinin: true })] };
    await ac(l, kutu, {}, true);
    expect(screen.queryByRole('region', { name: 'Sıra sizde' })).toBeNull();
    const baska = await screen.findByRole('region', { name: 'Başkası bekleniyor' });
    for (const ad of ['ORN gelen', 'ORN yok']) expect(within(kart(ad)).getAllByRole('button')).toHaveLength(1);
    expect(baska.contains(kart('ORN gelen')) && baska.contains(kart('ORN yok'))).toBe(true);
    cleanup();
    await ac(l, kutu, {}, true, 4);
    expect(await screen.findByRole('button', { name: 'Teslim al: ORN gelen, 10 adet' })).toBeTruthy();
    expect(within(kart('ORN yok')).getAllByRole('button')).toHaveLength(1);
  });

  it('reddedilen gönderim gönderende açık kalır ve en üsttedir; başkasında bitmiştir', async () => {
    const red = satir({ anahtar: 't41', no: null, malzemeAd: 'ORN dönen', istenen: null, bekleyen: '0', isteyen: null, acilis: null, parcalar: [ornekParca({ hal: 'red', goturen: BEN, alan: { ad: 'ORN Alan', ben: false }, neden: 'Ölçü dışı', kapanis: '2026-12-24T10:00:00Z' })] });
    await ac([red], { gonderdiklerim: [gelen({ durum: 'red', redNedeni: 'Ölçü dışı' })] });
    expect(within(await screen.findByRole('region', { name: 'Size geri döndü' })).getByText('ORN Alan reddetti: Ölçü dışı')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Açık 1' })).toBeTruthy();
    cleanup();
    await ac([red]);
    expect(await screen.findByRole('tab', { name: 'Açık 0' })).toBeTruthy();
    expect(screen.queryByText('ORN dönen')).toBeNull();
  });

  it('arama kişi, lot ve iş numarasına bakar; Kimin süzgeci istediklerimi ayırır', async () => {
    await ac([satir({ anahtar: 'i1', malzemeAd: 'ORN bir', isteyen: BEN }), satir({ anahtar: 'i2', malzemeAd: 'ORN iki', bekleyen: '0', parcalar: [ornekParca({ lot: 'LT-99' })] })]);
    await screen.findByText('ORN bir');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Takipte ara' }), { target: { value: 'lt-99' } });
    expect(screen.queryByText('ORN bir')).toBeNull();
    expect(screen.getByText('ORN iki')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Takipte ara' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Kimin' }), { target: { value: 'istedim' } });
    expect(screen.queryByText('ORN iki')).toBeNull();
    expect(screen.getByText('ORN bir')).toBeTruthy();
  });

  it('okunamayınca nedeni ve yenileme; boşken boş olduğu yazar', async () => {
    await ac([], {}, { 'GET /stok/teslim-kutusu/takip': () => json(500, { kod: 'HATA', mesaj: 'ORN okunamadı' }) });
    expect(await screen.findByText(/ORN okunamadı/)).toBeTruthy();
    cleanup();
    await ac([]);
    expect(await screen.findByText('Açık istek ya da yolda malzeme yok')).toBeTruthy();
  });
});
