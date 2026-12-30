import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { BildirimSaglayici, Pencere } from '../../../../ortak/arayuz/index.ts';
import { json, KAPI, sunucuKur } from '../test-ortak.tsx';
import { onizlemeOrnegi } from '../rotalar/onizleme-ornegi.ts';
import { rotaDurumu } from '../rotalar/test-veri.ts';
import { EmirAlani, YeniEmirAlani, type EmirAcmaOzellikleri } from './UretimEmirleriIcin.tsx';

// Formun düzeni değişse de aynı girdiyle sunucuya giden istekler değişmez (5691): her yolun bütün gövdesi karşılaştırılır.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2030-01-15T09:00:00')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const kisi: Kullanici = { id: 9, ad: 'Deneme 9', islemler: [KAPI, 'sayfa.recete-rota', 'recete-rota.oku', 'rota.emre-kopyala', 'uretim-emirleri.rotasiz-ac', 'uretim-emirleri.bol'] as Kullanici['islemler'] };
const satir = (ek: object = {}) => ({ id: 51, siparisNo: 'ORN-SS-9', satirNo: 1, adet: '40', acikEmirAdedi: '15', termin: '2030-03-01', partiler: [], ...ek });
const secenek = (satirlar: object[] | null, ek: object = {}) => ({
  projeZorunlu: satirlar !== null, rotasizAcik: true, projeler: satirlar === null ? [] : [{ id: 5, kod: 'ORN_PRJ.05', ad: 'Örnek proje', satirlar }], ...ek,
});
const ROTALAR = {
  revizyonlar: [{ id: 71, rotaId: 1, harf: 'A', durum: 'yururlukte' }, { id: 72, rotaId: 2, harf: 'A', durum: 'yururlukte' }],
  rotalar: [
    { id: 1, ad: 'Standart', standart: true, surum: 1, emirTurleri: [], taslakAcilabilir: false },
    { id: 2, ad: 'ORN FAI', standart: false, surum: 1, emirTurleri: ['fai'], taslakAcilabilir: false },
  ],
};
const emir62 = { id: 62, parti: { ustEmirId: null, bolunmeSira: null, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null }, isEmirleri: [{ id: 701, opNo: 10, sira: 1, durum: 'bekliyor' }], surum: 4 };

function kur(acilis: unknown, ilk: Partial<EmirAcmaOzellikleri> = {}, katmanli = false) {
  const durum = rotaDurumu();
  const ornek = durum.emirler!.orders[0]!;
  durum.items = [...(durum.items ?? []), { ...durum.items![0]!, id: '13', kayitNo: 13, code: 'MM-0013', name: 'Örnek rotasız' }];
  durum.emirler = { ...durum.emirler!, orders: [...durum.emirler!.orders, { ...ornek, id: '62', kayitNo: 62, no: 'UE-0062', surum: 4 }] };
  const onizleme = () => json(200, katmanli ? onizlemeOrnegi() : onizlemeOrnegi({ dugumler: onizlemeOrnegi().dugumler.slice(-1) }));
  const acildi = () => json(200, { uretimEmriId: 62, isEmriIdleri: [1] });
  const istekler = sunucuKur(kisi, {
    durum,
    yazmalar: {
      'GET /rota/urunler/11': () => json(200, ROTALAR),
      'GET /rota/revizyonlar/71/patlatma-onizleme': onizleme, 'GET /rota/revizyonlar/72/patlatma-onizleme': onizleme,
      'GET /adimli-emirler/acilis-secenekleri': () => json(200, acilis), 'GET /adimli-emirler/62': () => json(200, { emir: emir62 }),
      'POST /rota/revizyonlar/71/emre-kopyala': acildi, 'POST /rota/revizyonlar/72/emre-kopyala': acildi, 'POST /adimli-emirler/rotasiz': acildi,
      'POST /adimli-emirler/62/partilere-dagit': () => json(200, { emir: emir62, altEmirIdleri: [64], ayriEmirIdleri: [], anaIptal: false }),
    },
  });
  const kapat = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter><EmirAlani>
        <Pencere acik kapat={kapat} baslik="Yeni üretim emri" tur="yan"><YeniEmirAlani kapat={kapat} ilkUrun="11" {...ilk} /></Pencere>
      </EmirAlani></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  return { istekler, kapat };
}
const alan = (form: HTMLElement, ad: string) => within(form).getByLabelText(new RegExp(`^${ad}( \\*)?$`));
const yaz = (form: HTMLElement, ad: string, deger: string) => { fireEvent.change(alan(form, ad), { target: { value: deger } }); };
const form = async (rotali = true) => {
  const p = await screen.findByRole('dialog', { name: 'Yeni üretim emri' });
  await within(p).findByRole('button', { name: 'Ürün' });
  if (rotali) await within(p).findByRole('combobox', { name: 'Rota' });
  return p;
};
async function gonder(f: HTMLElement, k: ReturnType<typeof kur>) {
  fireEvent.click(within(f).getByRole('button', { name: /^Emri oluştur/ }));
  await waitFor(() => { expect(k.kapat).toHaveBeenCalled(); });
  return k.istekler.filter((i) => i.yontem === 'POST').map((i) => [i.yol, i.govde]);
}

describe('yeni emir formundan giden istekler (5691)', () => {
  it('projeli: tek proje ve satır, öneriyle dolan miktar ve teslim', async () => {
    const k = kur(secenek([satir()]));
    const f = await form();
    await waitFor(() => { expect((alan(f, 'Miktar') as HTMLInputElement).value).toBe('25'); });
    yaz(f, 'Not', ' Örnek not ');
    fireEvent.change(within(f).getByRole('combobox', { name: 'Öncelik' }), { target: { value: '1' } });
    fireEvent.click(within(f).getByRole('checkbox', { name: 'Stoktan rezerve et' }));
    expect(await gonder(f, k)).toEqual([
      ['/rota/revizyonlar/71/emre-kopyala', { adet: 25, teslim: '2030-03-01', baslangic: '2030-01-15', aciklama: 'Örnek not', oncelik: 1, emirTuru: 'seri', projeId: 5, siparisSatiriId: 51 }],
    ]);
  });

  it('satırsız projeli: projeye bağlı, siparişe bağsız', async () => {
    const k = kur(secenek([]));
    const f = await form();
    await within(f).findByText(/onaylı siparişi yok\. Emir projeye/);
    yaz(f, 'Miktar', '7');
    expect(await gonder(f, k)).toEqual([
      ['/rota/revizyonlar/71/emre-kopyala', { adet: 7, teslim: '2030-01-28', baslangic: '2030-01-15', aciklama: null, oncelik: 3, stoktanRezerve: true, emirTuru: 'seri', projeId: 5 }],
    ]);
  });

  it('partili: üretim çeşidi seçilince tür ve rota partiden', async () => {
    const k = kur(secenek([satir({ partiler: [{ id: 8, emirTuru: 'fai', adet: '10' }, { id: 9, emirTuru: 'seri', adet: '30' }] })]));
    const f = await form();
    fireEvent.change(await within(f).findByRole('combobox', { name: 'Üretim çeşidi' }), { target: { value: '8' } });
    await waitFor(() => { expect((alan(f, 'Miktar') as HTMLInputElement).value).toBe('25'); });
    yaz(f, 'Miktar', '10');
    expect(await gonder(f, k)).toEqual([
      ['/rota/revizyonlar/72/emre-kopyala', { adet: 10, teslim: '2030-03-01', baslangic: '2030-01-15', aciklama: null, oncelik: 3, stoktanRezerve: true, emirTuru: 'fai', projeId: 5, siparisSatiriId: 51, siparisPartiId: 8 }],
    ]);
  });

  it('rotasız ürün', async () => {
    const k = kur(secenek(null), { ilkUrun: '13' });
    const f = await form(false);
    yaz(f, 'Miktar', '3');
    expect(await gonder(f, k)).toEqual([
      ['/adimli-emirler/rotasiz', { malzemeNo: 13, adet: 3, teslim: '2030-01-28', baslangic: '2030-01-15', aciklama: null, oncelik: 3, emirTuru: 'seri' }],
    ]);
  });

  it('stoğa üretim, taslak: proje sorulmaz', async () => {
    const k = kur(secenek(null), { ilkTur: 'stok' });
    const f = await form();
    yaz(f, 'Miktar', '12');
    yaz(f, 'Başlangıç', '2030-02-01');
    yaz(f, 'Teslim', '2030-02-20');
    fireEvent.change(within(f).getByRole('combobox', { name: 'Durum' }), { target: { value: 'taslak' } });
    expect(await gonder(f, k)).toEqual([
      ['/rota/revizyonlar/71/emre-kopyala', { adet: 12, teslim: '2030-02-20', baslangic: '2030-02-01', aciklama: null, oncelik: 3, taslak: true, stoktanRezerve: true, emirTuru: 'stok' }],
    ]);
  });

  it('çok katmanlı: stok yetmeyince kutu kendiliğinden işaretli, bölüme dokunulmadan gider', async () => {
    const k = kur(secenek(null), { ilkAdet: '100000' }, true);
    const f = await form();
    await waitFor(() => { expect((within(f).getByRole('checkbox', { name: /Çok katmanlı/ }) as HTMLInputElement).checked).toBe(true); });
    expect(await gonder(f, k)).toEqual([
      ['/rota/revizyonlar/71/emre-kopyala', { adet: 100000, teslim: '2030-01-28', baslangic: '2030-01-15', aciklama: null, oncelik: 3, stoktanRezerve: true, emirTuru: 'seri', cokKatmanli: true, stoktanDugumler: [] }],
    ]);
  });

  it('partilere bölünen: önce emir, sonra tek dağıtım isteği', async () => {
    const k = kur(secenek(null), { ilkAdet: '100' });
    const f = await form();
    fireEvent.click(within(f).getByRole('button', { name: 'Partilere böl' }));
    yaz(within(f).getByRole('group', { name: 'Parti 1 adet, tür ve rota' }), 'Parti 1', '10');
    yaz(within(f).getByRole('group', { name: 'Parti 2 adet, tür ve rota' }), 'Parti 2', '90');
    expect(await gonder(f, k)).toEqual([
      ['/rota/revizyonlar/71/emre-kopyala', { adet: 100, teslim: '2030-01-28', baslangic: '2030-01-15', aciklama: null, oncelik: 3, stoktanRezerve: true, emirTuru: 'seri' }],
      ['/adimli-emirler/62/partilere-dagit', { surum: 4, partiler: [{ adet: 10 }, { adet: 90 }] }],
    ]);
  });

  it('eski revizyon: gerekçe gider, boşken de istek gider', async () => {
    const eski = secenek(null, { revizyon: { etiket: 'R01', yururlukte: false, yururluktekiNo: 2, yururluktekiKodu: 'ORN-MM-00002', yururluktekiEtiketi: 'R02' } });
    const k = kur(eski, { ilkAdet: '5' });
    const f = await form();
    fireEvent.change(await within(f).findByLabelText('Eski revizyon gerekçesi'), { target: { value: ' Müşteri R01 istedi ' } });
    expect(await gonder(f, k)).toEqual([
      ['/rota/revizyonlar/71/emre-kopyala', { adet: 5, teslim: '2030-01-28', baslangic: '2030-01-15', aciklama: null, oncelik: 3, stoktanRezerve: true, emirTuru: 'seri', eskiRevizyonGerekcesi: 'Müşteri R01 istedi' }],
    ]);
    cleanup();
    const bos = kur(eski, { ilkAdet: '5' });
    const g = await form();
    await within(g).findByLabelText('Eski revizyon gerekçesi');
    expect(await gonder(g, bos)).toEqual([
      ['/rota/revizyonlar/71/emre-kopyala', { adet: 5, teslim: '2030-01-28', baslangic: '2030-01-15', aciklama: null, oncelik: 3, stoktanRezerve: true, emirTuru: 'seri' }],
    ]);
  });

  it('dolu açılış: ürün, tür, adet ve rota; verilen adet öneriyle ezilmez', async () => {
    const k = kur(secenek([satir()]), { ilkTur: 'numune', ilkAdet: '4', ilkRota: '2' });
    const f = await form();
    await waitFor(() => { expect((alan(f, 'Teslim') as HTMLInputElement).value).toBe('2030-03-01'); });
    expect(await gonder(f, k)).toEqual([
      ['/rota/revizyonlar/72/emre-kopyala', { adet: 4, teslim: '2030-03-01', baslangic: '2030-01-15', aciklama: null, oncelik: 3, stoktanRezerve: true, emirTuru: 'numune', projeId: 5, siparisSatiriId: 51, rotaElle: true }],
    ]);
  });
});
