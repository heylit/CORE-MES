import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { BenCevabi, KayitlarCevabi, TezgahlarCevabi } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { UC_BASI, YUKLU_DEGIL_ILETISI } from '../kopru.ts';
import { rotalar } from '../rotalar.tsx';
import { state } from './depo.ts';

// 5322: takımı değiştirebilen ama kurulum kaydını yazamayan kişinin (Bakım) değişimi sunucuya gider. Adlar uydurmadır.
const BAKIM: Kullanici = { id: 5, ad: 'Deneme Bakim', islemler: ['sayfa.cnc-kurulum', 'cnc-kurulum.oku', 'cnc-kurulum.takim-degistir'] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const TEZGAHLAR: TezgahlarCevabi['tezgahlar'] = [{
  makineId: 7, kod: 'X-01', ad: 'Deneme X-01', istasyonId: 3, aktif: true, surum: 1,
  ayar: { tur: 'mill', kontrol: 'iso', konik: 'BT40', cepSayisi: 24, devir: 10000, isMiliDevri: null, canliTakim: false, canliDevir: null, elle: null, modelTuru: 'm_vmc' },
}];
const TEZGAH = 'mk7';
const DURUM: KayitlarCevabi['kayitlar'][number] = {
  anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', surum: 4,
  deger: { machine: TEZGAH, tools: { [TEZGAH]: ['em6'] }, wear: { [TEZGAH]: { 0: { id: 'em6', used: 30, parts: 40, since: null } } }, inv: { em6: { qty: 3, min: 0, loc: '', tmiStok: { malzemeId: 4, kod: 'ORN-1' } } } },
};

interface Istek { yol: string; govde: unknown; kimlik: string | null }
function sunucuKur(yetki: Partial<BenCevabi>, olay: () => Response = () => json(200, { yazilan: 1, stok: [{ cep: 0, takimKimligi: 'em6', kod: 'dustu', neden: null, mevcut: '2' }] }), durum: typeof DURUM = DURUM): Istek[] {
  const yazmalar: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if ((secenek?.method ?? 'GET') !== 'GET') {
      yazmalar.push({ yol, govde: JSON.parse(String(secenek?.body)) as unknown, kimlik: new Headers(secenek?.headers).get('istek-kimligi') });
      return yol === '/cnc-kurulum/takimlar/olaylar' ? olay() : json(200, { kayit: { ...DURUM, surum: 5 } });
    }
    if (yol === '/oturum') return json(200, { kullanici: BAKIM });
    if (yol === '/cnc-kurulum/ben') return json(200, {
      kisi: { id: BAKIM.id, ad: BAKIM.ad }, yazabilir: false, hazirlikOnaylayabilir: false, takimDegistirebilir: true, stokDusebilir: false,
      stokKartiBaglayabilir: false, emirGorebilir: true, ...yetki,
    } satisfies BenCevabi);
    if (yol === '/cnc-kurulum/kayitlar') return json(200, { kayitlar: [durum] });
    if (yol === '/cnc-kurulum/tezgahlar') return json(200, { tezgahlar: TEZGAHLAR, calisanMakineler: [] } satisfies TezgahlarCevabi);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yazmalar;
}

function ac(): void {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/cnc-kurulum/yeni/takim-omru']}>
      <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}

async function degistir(): Promise<void> {
  const dugme = await screen.findByRole('button', { name: /Takım değiştirildi/ }, { timeout: 10000 });
  fireEvent.pointerDown(dugme);
  fireEvent.click(dugme);
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Takım değiştirildi' })).getByRole('button', { name: /Onayla|Evet|Tamam/ }));
}

beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() { /* yok */ } unobserve() { /* yok */ } disconnect() { /* yok */ } }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OLAYLAR = '/cnc-kurulum/takimlar/olaylar';
const DEGISIM = { olaylar: [{ tur: 'degisim', cep: 0, takimKimligi: 'em6', depodanDus: true }], isEmriId: null };

// 5333: fm40 gövdesine 3 adet APKT 1604 takılır; gövdenin de stoğu vardır.
const UCLU: typeof DURUM = { ...DURUM, deger: { machine: TEZGAH, tools: { [TEZGAH]: ['fm40'] }, wear: { [TEZGAH]: { 0: { id: 'fm40', used: 30, parts: 40, since: null } } },
  inv: { fm40: { qty: 5, min: 0, loc: '', tmiStok: { malzemeId: 4, kod: 'ORN-1' } }, i_apkt: { qty: 12, min: 0, loc: '', tmiStok: { malzemeId: 5, kod: 'ORN-2' } } } } };
describe('Yeni uç seti: takım değiştirebilen kişi (5333)', () => {
  const sonuc = (ek: object) => () => json(200, { yazilan: 1, stok: [{ cep: 0, takimKimligi: 'fm40', kod: 'dustu', neden: null, mevcut: '9', uc: { kimlik: 'i_apkt', adet: 3 }, ...ek }] });
  async function takildi(): Promise<void> {
    fireEvent.click(await screen.findByRole('tab', { name: 'Ömür yenileme' }, { timeout: 10000 }));
    const dugme = await screen.findByRole('button', { name: /Yeni uç seti takıldı/ });
    fireEvent.pointerDown(dugme);
    fireEvent.click(dugme);
    const pencere = await screen.findByRole('dialog', { name: 'Yeni uç seti' });
    expect(pencere.textContent).toContain('Depodan 3 uç (APKT 1604PDER) düşer.');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
  }

  it('onaylanan set beklemeden gider; ekranda uç sunucunun adedi olur, gövdenin adedi değişmez', async () => {
    const yazmalar = sunucuKur({}, sonuc({}), UCLU);
    ac();
    await takildi();
    expect(yazmalar.map((y) => [y.yol, y.govde])).toEqual([[OLAYLAR, { olaylar: [{ tur: 'degisim', cep: 0, takimKimligi: 'fm40', ucDepodanDus: true }], isEmriId: null }]]);
    await screen.findByText('Kaydedildi', {}, { timeout: 5000 });
    expect([state.inv['i_apkt']?.qty, state.inv['fm40']?.qty]).toEqual([9, 5]);
  }, 30000);

  it('kenarları biten uçta art arda iki set: ikisi de gider, adet iki kez düşer', async () => {
    let kalan = 12;
    const ikiKenar: typeof DURUM = { ...UCLU, deger: { ...UCLU.deger as object, wear: { [TEZGAH]: { 0: { id: 'fm40', used: 30, parts: 40, since: null, ed: 2 } } } } };
    const yazmalar = sunucuKur({}, () => { kalan -= 3; return sonuc({ mevcut: String(kalan) })(); }, ikiKenar);
    ac();
    await takildi();
    await vi.waitFor(() => { expect(state.inv['i_apkt']?.qty).toBe(9); }, { timeout: 5000 });
    await takildi();
    await vi.waitFor(() => { expect(state.inv['i_apkt']?.qty).toBe(6); }, { timeout: 5000 });
    expect(yazmalar.map((y) => y.yol)).toEqual([OLAYLAR, OLAYLAR]);
  }, 30000);

  it('uçlar düşmezse değişim kalır, neden yazar, adet değişmez', async () => {
    sunucuKur({}, sonuc({ kod: 'dusmedi', neden: 'Stokta yeterli ORN-2 yok (kullanılabilir: 2).', mevcut: '2' }), UCLU);
    ac();
    await takildi();
    expect(await screen.findByText(`${UC_BASI} T01: Stokta yeterli ORN-2 yok (kullanılabilir: 2).`, {}, { timeout: 5000 })).toBeTruthy();
    expect([state.inv['i_apkt']?.qty, state.inv['fm40']?.qty]).toEqual([2, 5]);
    expect(state).toMatchObject({ wear: { [TEZGAH]: { 0: { used: 0 } } } });
  }, 30000);
});

describe('Takım değişimi: kurulum kaydını yazamayan kişi (5322)', () => {
  it('onaylanan değişim beklemeden gider; işaret kalkınca depodan düşme istenmez', async () => {
    const yazmalar = sunucuKur({});
    ac();
    fireEvent.click(await screen.findByLabelText('Değiştirince depodan 1 yedek düş', {}, { timeout: 10000 }));
    await degistir();
    // Yazma beklemesi (800 ms) dolmadan.
    await vi.waitFor(() => { expect(yazmalar.map((y) => y.govde)).toEqual([{ olaylar: [{ tur: 'degisim', cep: 0, takimKimligi: 'em6' }], isEmriId: null }]); }, { timeout: 400, interval: 20 });
  }, 30000);

  it('Bakım\'ın değişimi yalnız takım ucuna bir kez gider ve kaydedildi yazar; kurulum kaydı yazılmaz', async () => {
    const yazmalar = sunucuKur({});
    ac();
    await degistir();
    expect(state.inv['em6']?.qty).toBe(2);
    await screen.findByText('Kaydedildi', {}, { timeout: 5000 });
    expect(yazmalar.map((y) => [y.yol, y.govde])).toEqual([[OLAYLAR, DEGISIM]]);
    // Bakmak ve sekme değiştirmek ne kurulum kaydını ne aynı değişimi yeniden yazar.
    fireEvent.click(screen.getByRole('tab', { name: 'Takım analizi' }));
    await new Promise((coz) => { setTimeout(coz, 1500); });
    expect(yazmalar).toHaveLength(1);
    expect(state.inv['em6']?.qty).toBe(2);
  }, 30000);

  it('takım tamamlanmış kurulumda yüklü değilse söylenir, kullanım ekranda geri gelir, "Kaydedildi" yazmaz', async () => {
    sunucuKur({}, () => json(200, { yazilan: 0 }));
    ac();
    expect((await screen.findByLabelText<HTMLInputElement>('Kullanılan süre (dk)', {}, { timeout: 10000 })).value).toBe('30');
    await degistir();
    expect(await screen.findByText(YUKLU_DEGIL_ILETISI, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Kullanılan süre (dk)').value).toBe('30');
    expect(screen.queryByText('Kaydedildi')).toBeNull();
  }, 30000);

  it('takım değiştirme izni olmayan okuyucu düğmeyi görmez', async () => {
    const yazmalar = sunucuKur({ takimDegistirebilir: false });
    ac();
    await screen.findByText('Ne zaman değişecek?', {}, { timeout: 10000 });
    expect(screen.queryByRole('button', { name: /Takım değiştirildi/ })).toBeNull();
    expect(yazmalar).toEqual([]);
  }, 30000);
});
