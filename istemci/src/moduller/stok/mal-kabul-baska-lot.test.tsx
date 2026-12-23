import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikSiparisSatiri, AcikSiparisSatirlariCevabi, DepoSevkCevabi, KonumlarCevabi, MalKabulGovdesi, MalKabullerCevabi, MalzemeOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { sorguIstemcisi } from '../../ortak/veri/sorgu-istemcisi.ts';
import { MalKabul, baskaLotEkle, bosSatir, kalaniYenile, kalemDegistir, lotKalani, siparistenSatir, type Satir } from './MalKabul.tsx';
import { DEPOCU, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 4841: aynı sipariş kalemi bir kabulde birden çok lotla girilir. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const siparis = (d: Partial<AcikSiparisSatiri> = {}): AcikSiparisSatiri => ({
  id: 41, siparisNo: 'ORN-SIP-41', talepNo: 'ORN-TLP-41', tedarikciAdi: 'Örnek Tedarikçi', malzemeId: 1, malzemeTur: 'hammadde', kalemAdi: 'Deneme sac', miktar: '7', kalanMiktar: '7', birim: 'adet', stokBirimi: 'adet',
  beklenenTeslim: null, isEmriId: null, uygulananMalzeme: null, ...d,
} as AcikSiparisSatiri);
const satir = (d: Partial<Satir> = {}, x: Partial<AcikSiparisSatiri> = {}): Satir => ({ ...siparistenSatir(bosSatir(), siparis(x)), ...d });

const donusumlu = (d: Partial<Satir> = {}, x: Partial<AcikSiparisSatiri> = {}) => satir(d, { birim: 'kg', stokBirimi: 'adet', miktar: '17.5', kalanMiktar: '17.5', donusum: { siparisKatsayisi: '0.4', kgBasina: '2.5', parcaKg: null }, ...x } as Partial<AcikSiparisSatiri>);
const ekle = (l: Satir[], sira = 0) => baskaLotEkle(l, l[sira]!.anahtar);
const miktarlar = (l: readonly Satir[]) => l.map((s) => s.miktar);

describe('4841 başka lot satırı', () => {
  it('yeni lot kaynağının altına, aynı siparişe bağlı ve kalanla gelir; başka siparişin kalemi düşülmez', () => {
    const l = ekle([satir({ miktar: '4' }), satir({ siparisSatirId: '42', miktar: '100' })]);
    expect(l.map((s) => [s.siparisSatirId, s.kart, s.miktar])).toEqual([['41', '1', '4'], ['41', '1', '3'], ['42', '1', '100']]);
    expect(new Set(l.map((s) => s.anahtar)).size).toBe(3);
  });

  it('üçüncü lot hangi kalemden eklenirse eklensin iki lotu da düşer', () => {
    const iki = kalemDegistir(ekle([satir({ miktar: '2' })]), 0, {});
    const l = kalemDegistir(iki, iki[1]!.anahtar, { miktar: '2' });
    expect(miktarlar(ekle(l, 0))).toEqual(['2', '3', '2']);
    expect(miktarlar(ekle(l, 1))).toEqual(['2', '2', '3']);
  });

  it.each([
    ['ambalajdan hesaplanan toplam', satir({ miktar: '7', elleMiktar: false, ambalajSayisi: '2', ambalajIci: '2' }), '3'],
    ['kesirli miktar', satir({ miktar: '4,5' }), '2,5'],
    ['ondalık artığı', satir({ miktar: '0,1' }, { kalanMiktar: '0.3' }), '0,2'],
    ['kg siparişte adet', donusumlu({ miktar: '4' }), '3'],
    ['tartılan kg çevrilenin önündedir', donusumlu({ miktar: '4', siparisMiktari: '12,6' }), '2'],
    ['kalan bitmiş', satir({ miktar: '7' }), ''],
    ['sipariş aşılmış', satir({ miktar: '9' }), ''],
    ['sayılmamış', satir({ miktar: '' }), ''],
    ['belirsiz nokta', satir({ miktar: '1.250' }, { kalanMiktar: '2000' }), ''],
    ['karttan çevrilemiyor', donusumlu({ miktar: '4', siparisMiktari: '10,4' }, { donusum: null } as Partial<AcikSiparisSatiri>), ''],
  ])('önerilen miktar: %s', (_ad, ilk, beklenen) => { expect(ekle([ilk])[1]!.miktar).toBe(beklenen); });

  it('dokunulmamış yeni lot öteki değiştikçe ve kaldırılınca yenilenir; miktarı yazılınca kalır', () => {
    const l = ekle([satir({ miktar: '7' })]);
    expect(miktarlar(l)).toEqual(['7', '']);
    const dort = kalemDegistir(l, l[0]!.anahtar, { miktar: '4' });
    expect(miktarlar(dort)).toEqual(['4', '3']);
    expect(miktarlar(kalemDegistir(dort, l[1]!.anahtar, { tedarikciPartiNo: 'ORN-LOT-B' }))).toEqual(['4', '3']);
    expect(miktarlar(kalaniYenile(dort.slice(1)))).toEqual(['7']);
    // Üçüncü lot eklenince kalanı yalnız o izler; ikincinin o anki sayısı kalır.
    const uc = baskaLotEkle(dort, l[1]!.anahtar);
    expect(miktarlar(uc)).toEqual(['4', '3', '']);
    expect(miktarlar(kalemDegistir(uc, l[0]!.anahtar, { miktar: '2' }))).toEqual(['2', '3', '2']);
    const yazildi = kalemDegistir(dort, l[1]!.anahtar, { miktar: '2' });
    expect(miktarlar(kalemDegistir(yazildi, l[0]!.anahtar, { miktar: '1' }))).toEqual(['1', '2']);
  });

  it('kalan her kalemde öteki lotlar düşülmüş yazar; tek kalemde siparişin kalanıdır', () => {
    const tek = [satir({ miktar: '4' })];
    expect(lotKalani(tek[0]!, tek)?.kalanMiktar).toBe('7');
    const l = ekle(tek);
    expect(l.map((s) => lotKalani(s, l)?.kalanMiktar)).toEqual(['4', '3']);
    const asan = kalemDegistir(l, l[1]!.anahtar, { miktar: '9' });
    expect(lotKalani(asan[0]!, asan)?.kalanMiktar).toBe('0');
  });

  it('konum ve ambalaj taşınır; lot, döküm, sertifika, tarih, tartılan miktar ve ambalaj sayısı taşınmaz', () => {
    const ilk = satir({ miktar: '4', siparisMiktari: '4', konumId: '5', hedefKonumId: '6', ambalajTur: 'koli', ambalajOlcu: 'ozel', ozelL: '10', ozelW: '20', ozelH: '30', ambalajSayisi: '2', ambalajIci: '2',
      tedarikciPartiNo: 'ORN-LOT-A', dokumNo: 'D-1', sertifikaNo: 'S-1', sertifikaOzet: 'x', sertifikaAdi: 'a.pdf', sonKullanma: '2027-01-01' });
    const [bir, iki] = ekle([ilk]) as [Satir, Satir];
    expect(bir).toMatchObject({ tedarikciPartiNo: 'ORN-LOT-A', sertifikaOzet: 'x', ambalajSayisi: '2' });
    expect(iki).toMatchObject({ konumId: '5', hedefKonumId: '6', ambalajTur: 'koli', ambalajOlcu: 'ozel', ambalajIci: '2', ozelL: '10', ozelW: '20', ozelH: '30', ambalajSayisi: '',
      tedarikciPartiNo: '', dokumNo: '', sertifikaNo: '', sertifikaOzet: '', sertifikaAdi: '', sonKullanma: '' });
    expect(iki.siparisMiktari ?? '').toBe('');
  });
});

function kur(tur = 'hammadde'): Istek[] {
  const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  return sunucuKur(DEPOCU, {
    'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
    'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
    'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [siparis()] } satisfies AcikSiparisSatirlariCevabi),
    'GET /stok/depo-sevk': () => json(200, { satirlar: [] } satisfies DepoSevkCevabi),
    'GET /stok/malzemeler/1/ozet': () => json(200, { ozet: { id: 1, kod: 'ORN-1', ad: 'Deneme sac', tur, birim: 'adet', sktTakipli: false, gkk: false } } as unknown as MalzemeOzetiCevabi),
    'GET /stok/mal-kabul-taslagi': () => json(200, { taslak: null }),
    'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 9, guncellendi: '2026-12-23T09:45:00+03:00' }),
    'POST /stok/mal-kabul': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Deneme reddi.' }),
  });
}
const formAc = () => render(
  <QueryClientProvider client={sorguIstemcisi()}><BildirimSaglayici><MemoryRouter initialEntries={['/stok']}><MalKabul gomulu siparisSatirId={41} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>,
);
const kalemler = () => screen.queryAllByRole('group', { name: /^Kalem \d+$/ });
const yaz = (kalem: HTMLElement, ad: RegExp, deger: string) => { fireEvent.change(within(kalem).getByLabelText(ad), { target: { value: deger } }); };

describe('4841 formda ikinci lot', () => {
  it('ikinci lot aynı siparişe bağlı ayrı satır olarak tek kabulde gider', async () => {
    const istekler = kur();
    formAc();
    fireEvent.change(await screen.findByLabelText(/Sayılan miktar/), { target: { value: '4' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kalem 1: başka lot ekle' }));
    await waitFor(() => expect(kalemler()).toHaveLength(2));
    const [bir, iki] = kalemler() as [HTMLElement, HTMLElement];
    expect(within(bir).getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('4');
    expect(within(iki).getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('3');
    // Lot alanı iki kalemde de açık bölümdedir.
    for (const k of [bir, iki]) expect(within(k).getByLabelText(/Tedarikçi parti no/).closest('details')?.open).toBe(true);
    expect(screen.getAllByRole('button', { name: /başka lot ekle/ }).map((d) => d.getAttribute('aria-label'))).toEqual(['Kalem 2: başka lot ekle']);
    expect(document.activeElement).toBe(within(iki).getByLabelText(/Tedarikçi parti no/));
    expect(within(bir).getByText(/· 1\. lot/).textContent).toMatch(/Kalan 4 adet/);
    expect(within(iki).getByText(/· 2\. lot/).textContent).toMatch(/Kalan 3 adet/);
    expect(screen.getAllByText(/Yazılmadı; lotlar yalnız/)).toHaveLength(2);
    yaz(bir, /Tedarikçi parti no/, 'ORN-LOT-A');
    yaz(iki, /Tedarikçi parti no/, 'ORN-LOT-B');
    expect(screen.queryByText(/Yazılmadı; lotlar yalnız/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(true));
    const g = istekler.find((i) => i.yol === '/stok/mal-kabul')!.govde as MalKabulGovdesi;
    expect(g.satirlar.map((s) => [s.siparisSatirId, s.miktar, s.parti?.tedarikciPartiNo])).toEqual([[41, '4', 'ORN-LOT-A'], [41, '3', 'ORN-LOT-B']]);
  });

  it('kalemlerden biri kaldırılınca öteki siparişe bağlı kalır ve kalanla dolar', async () => {
    kur();
    formAc();
    fireEvent.change(await screen.findByLabelText(/Sayılan miktar/), { target: { value: '4' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kalem 1: başka lot ekle' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kalem 1: kaldır' }));
    expect(kalemler()).toHaveLength(1);
    expect(screen.getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('7');
    expect(screen.queryByText(/\d\. lot/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Kalem 1: başka lot ekle' })).toBeTruthy();
  });

  it('lot tutulmayan malzemede düğme yoktur', async () => {
    kur('demirbas');
    formAc();
    await screen.findByText('Ambalaj');
    expect(await screen.findByText(/ORN-1/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /başka lot ekle/ })).toBeNull();
  });
});
