import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { BekleyenlerCevabi, HaritaCevabi, TumIsSatiri, TumIslerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { SevkiyatPlani } from './SevkiyatPlani.tsx';
import { fazlaSevkSorusu, GUN_PLANI } from './test-verisi.ts';

const TARIH = GUN_PLANI.tarih;
const PLANCI: Kullanici = { id: 3, ad: 'Deneme Planlayıcı', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.plan-yaz', 'sevkiyat.is-yaz'] };
const OKUYUCU: Kullanici = { id: 4, ad: 'Deneme Okuyucu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku'] };
const BEKLEYENLER = {
  bekleyenler: [
    { id: 7, kaynak: 'urun', yon: 'gidis', uretimEmriId: 11, emirNo: 'DENEME-UE-11', talepId: null, talepNo: null, malzemeNo: 5, malzemeAd: 'Deneme mamul', firmaId: null, firmaAd: null, noktaId: null,
      adet: '7.0000', istenenTarih: null, hazirZamani: '2026-10-08T09:00:00+03:00', aciklama: null, birim: null },
    { id: 8, kaynak: 'fason', yon: 'gidis', uretimEmriId: 12, emirNo: 'DENEME-UE-12', talepId: null, talepNo: null, malzemeNo: 5, malzemeAd: 'Deneme mamul', firmaId: 9, firmaAd: 'Örnek Fason B', noktaId: 3,
      adet: '3.0000', istenenTarih: null, hazirZamani: '2026-10-08T10:00:00+03:00', aciklama: null, birim: null },
  ],
} satisfies BekleyenlerCevabi;

const satir = (s: Partial<TumIsSatiri> & Pick<TumIsSatiri, 'anahtar' | 'asama'>): TumIsSatiri => ({
  kalemId: null, kaynak: 'urun', yon: 'gidis', hazirTarihi: null, istenenTarih: null, uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, adim: null, ilerleme: null,
  siparisNo: null, malzemeNo: 5, malzemeAd: null, adet: '4.0000', birim: null, firmaId: 9, firmaAd: 'Örnek Firma B', noktaId: 3, tasima: null, elleTuru: null,
  aciklama: null, is: null, depo: null, erken: null, sonYazan: null, bagliAnahtar: null, ...s,
});
const TUM_ISLER = {
  satirlar: [
    satir({ anahtar: 'urun:21', asama: 'hazir', malzemeAd: 'Deneme hazır mamul', emirNo: 'DENEME-UE-21' }),
    satir({ anahtar: 'kalem:22', kalemId: 22, asama: 'bekliyor', malzemeAd: 'Deneme bekleyen mamul', emirNo: 'DENEME-UE-22', tasima: 'biz', ilerleme: 'OP 20 sürüyor' }),
    satir({ anahtar: 'kalem:23', kalemId: 23, asama: 'havuzda', malzemeAd: 'Deneme havuz mamul', emirNo: 'DENEME-UE-23', tasima: 'biz' }),
  ],
} satisfies TumIslerCevabi;

interface Istek { yontem: string; yol: string; govde: unknown }
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(kullanici: Kullanici, bekleyenler: BekleyenlerCevabi['bekleyenler'] = BEKLEYENLER.bekleyenler, reddet: { fazla?: readonly number[]; hata?: readonly number[]; noktasiz?: readonly number[] } = {}, birakisUyarisi?: string) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const istek = { yontem: ayar?.method ?? 'GET', yol: adres.replace('/api', ''), govde: ayar?.body ? JSON.parse(String(ayar.body)) : undefined };
    istekler.push(istek);
    if (istek.yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (istek.yol === '/sevkiyat/harita') return json(200, { harita: null } satisfies HaritaCevabi);
    if (istek.yol === `/sevkiyat/planlar/${TARIH}`) return json(200, GUN_PLANI);
    if (istek.yol === '/sevkiyat/bekleyenler') return json(200, { bekleyenler } satisfies BekleyenlerCevabi);
    if (istek.yol.startsWith('/sevkiyat/tum-isler?')) return json(200, TUM_ISLER);
    if (istek.yol === '/sevkiyat/tum-isler/serbest-birak') return json(200, { kalemIdleri: [51], ...(birakisUyarisi ? { uyarilar: [birakisUyarisi] } : {}) });
    const onayli = (istek.govde as { fazlaOnayi?: unknown } | undefined)?.fazlaOnayi !== undefined;
    if (istek.yol === '/sevkiyat/tum-isler/plana-al') return onayli ? json(200, { isIdleri: (reddet.fazla ?? []).filter((id) => !reddet.noktasiz?.includes(id)), noktasiz: reddet.noktasiz ?? [] }) : json(409, fazlaSevkSorusu({ simdiki: 14, fazla: 4 }));
    const cevrilen = /\/bekleyenler\/(\d+)\/ise-cevir$/.exec(istek.yol);
    if (cevrilen) {
      if (reddet.hata?.includes(Number(cevrilen[1]))) return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt işe çevrilmiş.' } satisfies HataGovdesi);
      return reddet.fazla?.includes(Number(cevrilen[1])) && !onayli ? json(409, fazlaSevkSorusu({})) : json(200, { is: GUN_PLANI.isler[3] });
    }
    if (istek.yol.endsWith('/kaldir')) return json(200, { id: 7 });
    if (istek.yol.endsWith('/bol')) return json(200, { id: 7, yeniId: 13 });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}
function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[`/sevkiyat?tarih=${TARIH}&adim=hazirla`]}><SevkiyatPlani /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Hazırla adımı: sevke hazır liste', () => {
  it('3348 a: noktası belli kayıt seçilip formsuz güne eklenir; noktasız kayıt seçilemez', async () => {
    const istekler = sunucuKur(PLANCI);
    ac();
    const liste = await screen.findByRole('region', { name: 'Sevke hazır' });
    const kutular = within(liste).getAllByRole('checkbox') as HTMLInputElement[];
    expect(kutular.map((k) => k.disabled)).toEqual([true, false]);
    fireEvent.click(kutular[1]!);
    fireEvent.click(screen.getByRole('button', { name: /1 seçileni .* ekle/ }));
    await waitFor(() => expect(yazmalar(istekler).length).toBe(1));
    const yazma = yazmalar(istekler)[0]!;
    expect(yazma.yol).toBe('/sevkiyat/bekleyenler/8/ise-cevir');
    expect(yazma.govde).toMatchObject({ tarih: TARIH, tur: 'teslimat', birakisNoktasiId: 3, alisNoktasiId: null, paletSayisi: null, agirlikKilogram: null });
  });

  it('4734: siparişli ürün müşterisi ve noktasıyla seçilir, formda nokta dolu gelir; müşterinin noktası yoksa nedeni yazar, siparişsiz üründe yazmaz', async () => {
    const urun = BEKLEYENLER.bekleyenler[0]!;
    sunucuKur(PLANCI, [
      { ...urun, id: 31, firmaId: 9, firmaAd: 'Örnek Müşteri', noktaId: 3 }, { ...urun, id: 32, firmaId: 10, firmaAd: 'Örnek Noktasız' }, urun,
    ]);
    ac();
    const liste = await screen.findByRole('region', { name: 'Sevke hazır' });
    const satirlar = within(liste).getAllByRole('listitem');
    expect(satirlar.map((x) => (within(x).getByRole('checkbox') as HTMLInputElement).disabled)).toEqual([false, true, true]);
    expect(satirlar.map((x) => within(x).queryByText('Firmanın sevkiyat noktası yok') !== null)).toEqual([false, true, false]);
    expect(within(satirlar[0]!).getByText(/Örnek Müşteri/)).toBeTruthy();
    fireEvent.click(within(satirlar[0]!).getByRole('button', { name: 'İşe çevir' }));
    const form = await screen.findByRole('dialog', { name: 'İşe çevir' });
    expect((within(form).getByLabelText(/Teslim noktası/) as HTMLSelectElement).value).toBe('3');
  });

  it('Test T4, T5, T8: bırakılmamış hazır kalem "Sevkiyata al" ile bizim araca bırakılır; hazır olmayan nedeniyle görünür; Hazırla\'da dağıt ve onay yok', async () => {
    const istekler = sunucuKur(PLANCI);
    ac();
    const birakilmamis = await screen.findByRole('region', { name: 'Sevkiyata bırakılmamış' });
    expect(within(birakilmamis).getByText('Deneme hazır mamul')).toBeTruthy();
    expect(within(birakilmamis).queryByText('Deneme havuz mamul')).toBeNull();
    const bekleyen = screen.getByRole('region', { name: 'Hazır olunca düşecek' });
    expect(within(bekleyen).getByText('Deneme bekleyen mamul')).toBeTruthy();
    expect(within(bekleyen).getByText('OP 20 sürüyor')).toBeTruthy();
    expect(within(bekleyen).queryByText('Deneme hazır mamul')).toBeNull();
    expect(screen.queryByText('Deneme havuz mamul')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Otomatik dağıt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Planı onayla' })).toBeNull();
    fireEvent.click(within(birakilmamis).getByRole('button', { name: 'Sevkiyata al' }));
    await waitFor(() => expect(yazmalar(istekler).length).toBe(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/sevkiyat/tum-isler/serbest-birak', govde: { anahtarlar: ['urun:21'], tasima: 'biz', erkenGerekce: null } });
  });

  it('4389: "Sevkiyata al" cevabındaki uyarı bildirimde görünür', async () => {
    const uyari = 'DENEME-UE-21 partilere dağıtılmış; yerine partileri bırakıldı.';
    sunucuKur(PLANCI, BEKLEYENLER.bekleyenler, {}, uyari);
    ac();
    const birakilmamis = await screen.findByRole('region', { name: 'Sevkiyata bırakılmamış' });
    fireEvent.click(within(birakilmamis).getByRole('button', { name: 'Sevkiyata al' }));
    expect(await screen.findByText(uyari)).toBeTruthy();
  });

  it('fason kaydı firmanın noktasıyla işe çevrilir; gün, yük ve belge no formdan gider', async () => {
    const istekler = sunucuKur(PLANCI);
    ac();
    const liste = await screen.findByRole('region', { name: 'Sevke hazır' });
    expect(within(liste).getByText('Fasona gidecek')).toBeTruthy();
    expect(within(liste).getByRole('button', { name: 'Nokta seç' })).toBeTruthy();
    fireEvent.click(within(liste).getByRole('button', { name: 'İşe çevir' }));
    const form = await screen.findByRole('dialog', { name: 'İşe çevir' });
    expect((within(form).getByLabelText(/Teslim noktası/) as HTMLSelectElement).value).toBe('3');
    const turler = Array.from((within(form).getByLabelText(/İş türü/) as HTMLSelectElement).options, (o) => o.text);
    expect(turler).toEqual(expect.arrayContaining(['Gidecek', 'Gelecek']));
    expect(turler).not.toContain('Bırakılacak');
    expect(turler).not.toContain('Alınacak');
    fireEvent.change(within(form).getByLabelText(/Palet/), { target: { value: '2' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Havuza ekle' }));
    await waitFor(() => expect(yazmalar(istekler).length).toBe(1));
    const yazma = yazmalar(istekler)[0]!;
    expect(yazma.yol).toBe('/sevkiyat/bekleyenler/8/ise-cevir');
    expect(yazma.govde).toMatchObject({ tarih: TARIH, tur: 'teslimat', birakisNoktasiId: 3, paletSayisi: 2, belgeNo: 'DENEME-UE-12' });
  });

  it('4819: Güne ekle fazlası olmayanları ekler, siparişi aşanları tek pencerede birlikte sorar, başka nedenle reddedileni kendi nedeniyle yazar', async () => {
    const KAYITLAR = [21, 22, 23, 24, 25].map((id) => ({ ...BEKLEYENLER.bekleyenler[1]!, id, malzemeAd: `Deneme parça ${String(id)}` }));
    const ekle = async () => {
      const liste = await screen.findByRole('region', { name: 'Sevke hazır' });
      for (const k of within(liste).getAllByRole('checkbox')) fireEvent.click(k);
      fireEvent.click(screen.getByRole('button', { name: /5 seçileni .* ekle/ }));
      return screen.findByRole('dialog', { name: 'Siparişten fazla sevk' });
    };
    let istekler = sunucuKur(PLANCI, KAYITLAR, { fazla: [22, 24], hata: [23] });
    ac();
    const p = await ekle();
    expect(within(p).getAllByRole('listitem')).toHaveLength(1);
    expect(p.textContent).toContain('Fazla4 adet');
    expect(p.textContent).toContain('Vazgeçerseniz yalnız bu kalemler eklenmez.');
    expect(yazmalar(istekler).slice(0, 5).map((i) => i.yol)).toEqual([21, 22, 23, 24, 25].map((id) => `/sevkiyat/bekleyenler/${String(id)}/ise-cevir`));
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText(/4 iş .* sevkiyatına eklendi/)).toBeTruthy();
    expect(screen.getByText('Deneme parça 23: Kayıt işe çevrilmiş.')).toBeTruthy();
    expect(yazmalar(istekler).slice(5).map((i) => [i.yol, i.govde])).toEqual([
      ['/sevkiyat/tum-isler/plana-al', { anahtarlar: ['kalem:22', 'kalem:24'], tarih: TARIH, erkenGerekce: null }],
      ['/sevkiyat/tum-isler/plana-al', { anahtarlar: ['kalem:22', 'kalem:24'], tarih: TARIH, erkenGerekce: null, fazlaOnayi: [{ satirId: 31, takvimId: null, fazla: 4 }] }],
    ]);
    cleanup();

    istekler = sunucuKur(PLANCI, KAYITLAR, { fazla: [22, 24] });
    ac();
    fireEvent.click(within(await ekle()).getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByText(/3 iş .* sevkiyatına eklendi/)).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(6);
    const kutular = within(screen.getByRole('region', { name: 'Sevke hazır' })).getAllByRole('checkbox') as HTMLInputElement[];
    expect(kutular.map((k) => k.checked)).toEqual([false, true, false, true, false]);
    expect(document.body.textContent).not.toMatch(/onay ister|eklenemedi/);
    cleanup();

    // Noktası arada silinen kaleme iş açılmaz: sayıya girmez, seçili kalır ve nedeni yazılır.
    sunucuKur(PLANCI, KAYITLAR, { fazla: [22, 24], noktasiz: [24] });
    ac();
    fireEvent.click(within(await ekle()).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText(/4 iş .* sevkiyatına eklendi/)).toBeTruthy();
    expect(screen.getByText(/^1 kalemin firmasının sevk noktası yok/)).toBeTruthy();
    const kalan = within(screen.getByRole('region', { name: 'Sevke hazır' })).getAllByRole('checkbox') as HTMLInputElement[];
    expect(kalan.map((k) => k.checked)).toEqual([false, false, false, true, false]);
  });

  it('4819: İşe çevir formu siparişi aşan kaydı önce sorar; vazgeçilince form açık kalır ve hata yazmaz, onaylanınca aynı gövde onayla gider', async () => {
    const istekler = sunucuKur(PLANCI, BEKLEYENLER.bekleyenler, { fazla: [8] });
    ac();
    fireEvent.click(within(await screen.findByRole('region', { name: 'Sevke hazır' })).getByRole('button', { name: 'İşe çevir' }));
    await screen.findByRole('dialog', { name: 'İşe çevir' });
    fireEvent.click(screen.getByRole('button', { name: 'Havuza ekle' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Siparişten fazla sevk' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'İşe çevir' }).textContent).not.toContain('onay ister');
    expect(yazmalar(istekler)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Havuza ekle' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText('İş sevkiyat havuzuna eklendi.')).toBeTruthy();
    const [ilk, , son] = yazmalar(istekler).map((i) => i.govde as object);
    expect(son).toEqual({ ...ilk, fazlaOnayi: [{ satirId: 31, takvimId: null, fazla: 3 }] });
  });

  it('4316 dil birliği: fason dönüşü "Fasondan gelecek", alım "Satın alınan malzeme"; eski adlar yok', async () => {
    sunucuKur(PLANCI, [
      { ...BEKLEYENLER.bekleyenler[1]!, id: 9, kaynak: 'fason-donus', yon: 'gelis' },
      { ...BEKLEYENLER.bekleyenler[1]!, id: 10, kaynak: 'alim', yon: 'gelis', uretimEmriId: null, emirNo: null, talepNo: 'DENEME-ST-10' },
    ]);
    ac();
    const liste = await screen.findByRole('region', { name: 'Sevke hazır' });
    expect(within(liste).getByText('Fasondan gelecek')).toBeTruthy();
    expect(within(liste).getByText('Satın alınan malzeme')).toBeTruthy();
    expect(liste.textContent).not.toMatch(/Fasondan alınacak|Alınacak malzeme/);
  });

  it('261 a, 4935: ürün ve sipariş kaydı bölünür; ayrılacak adet pencereden gider', async () => {
    const istekler = sunucuKur(PLANCI, [...BEKLEYENLER.bekleyenler, { ...BEKLEYENLER.bekleyenler[0]!, id: 11, kaynak: 'siparis', uretimEmriId: null, emirNo: null }]);
    ac();
    const liste = await screen.findByRole('region', { name: 'Sevke hazır' });
    expect(within(liste).getAllByRole('button', { name: 'Böl' })).toHaveLength(2);
    fireEvent.click(within(liste).getAllByRole('button', { name: 'Böl' })[0]!);
    const pencere = screen.getByRole('dialog', { name: 'Kısmi sevk' });
    expect((within(pencere).getByRole('button', { name: 'Ayır' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Ayrılacak adet'), { target: { value: '3' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ayır' }));
    await waitFor(() => expect(yazmalar(istekler)).toEqual([{ yontem: 'POST', yol: '/sevkiyat/bekleyenler/7/bol', govde: { adet: '3' } }]));
    expect(await screen.findByText('3 adet ayrı kayda ayrıldı.')).toBeTruthy();
  });

  it('kaldırma onaydan geçer; yetkisiz kişi düğmeleri görmez', async () => {
    const istekler = sunucuKur(PLANCI);
    ac();
    const liste = await screen.findByRole('region', { name: 'Sevke hazır' });
    fireEvent.click(within(liste).getAllByRole('button', { name: 'Kaldır' })[0]!);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Listeden kaldırılsın mı?' })).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => expect(yazmalar(istekler)).toEqual([{ yontem: 'POST', yol: '/sevkiyat/bekleyenler/7/kaldir', govde: undefined }]));
    cleanup();
    sunucuKur(OKUYUCU);
    ac();
    const okunan = await screen.findByRole('region', { name: 'Sevke hazır' });
    expect(within(okunan).queryByRole('button', { name: 'İşe çevir' })).toBeNull();
  });
});
