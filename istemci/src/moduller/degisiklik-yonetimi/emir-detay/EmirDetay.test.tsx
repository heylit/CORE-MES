import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { EmirCevabi, KararSatiri, OlayListeCevabi, StokEtkisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { GEREKCEYLE_KAPANIS_IMZASI, IMZA_ANLAMLARI } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { acikFormSinavi, baskasiYazarkenKaydet, cakismaSunucusu } from '../../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { EmirDetay } from './EmirDetay.tsx';

const HEPSI = [
  'degisiklik-yonetimi.revizyon-hazirla', 'degisiklik-yonetimi.yayinla', 'degisiklik-yonetimi.karar-ver', 'degisiklik-yonetimi.mrb-karar',
  'degisiklik-yonetimi.fai-onayla', 'degisiklik-yonetimi.kapat',
] as const;
const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: [...HEPSI] };
const KARAR_VEREN: Kullanici = { id: 3, ad: 'Deneme Planlama', islemler: ['degisiklik-yonetimi.karar-ver'] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['degisiklik-yonetimi.talep-ac'] };

const kisi = { kisiId: 1, kisiAdi: 'Deneme Proses', zaman: '2026-10-01T09:00:00+03:00' };
const KARAR_ONAYLI: KararSatiri = {
  id: 31, hedef: 'emir', hedefId: 501, hedefEtiketi: 'UE-501', hedefDurumu: 'planli', onerilenKod: 'kalanlari_gecir', mod: 'onayli', gerekce: 'İlk operasyon bitti.',
  izinliKodlar: ['kalanlari_gecir', 'beklet', 'eskiyle_tamamla_sapma'], verilenKod: null, veren: null, sapmaReferansi: null, not: null,
};
const KARAR_MRB: KararSatiri = {
  ...KARAR_ONAYLI, id: 32, hedef: 'stok', hedefId: 77, hedefEtiketi: null, hedefDurumu: null, onerilenKod: 'hurda', mod: 'mrb', gerekce: 'Uyumsuz stok.',
  izinliKodlar: ['hurda', 'rework', 'beklet'],
};
const EMIR: EmirCevabi = {
  id: 7, no: 'ECO-0007', baslik: 'Delik çapı değişikliği', sinif: 'D2', durum: 'yayina_hazir', talep: { id: 3, no: 'ECR-0003' },
  musteriReferansi: null,
  kalemler: [{
    id: 11, malzeme: { malzemeId: 41, kod: 'PRC-001', ad: 'Örnek parça' },
    eskiCizimRevizyonu: { id: 5, etiket: 'B' }, yeniCizimRevizyonu: null, eskiRotaRevizyonu: { id: 6, etiket: 'R2' }, yeniRotaRevizyonu: null,
    eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'evet', yeniParcaNoGerekir: false, yeniParcaNo: null, yeniParcaAdi: null, yeniParcaRevizyonu: null, ogeler: [], ozet: 'Delik büyüdü.',
  }],
  gecerlilik: null, kararlar: [], fai: [], kapanisKosullari: [], ecn: null, ecnOnerisi: ['uretim', 'kalite'], gerekceyleKapanir: false, hurdaMaliyeti: null, reworkMaliyeti: null,
  koordinator: kisi, kapanis: null, yayinBekleyen: [],
  gecmis: [{ ...kisi, olay: 'emir_acildi', imzaAnlami: null, aciklama: null, ozet: 'Emir açıldı' }],
  surum: 4,
};
const OLAYLAR: OlayListeCevabi = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 200 };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yol: string; yontem: string; govde: unknown }

function sunucuKur(emir: EmirCevabi, kullanici: Kullanici = YONETICI, komut: (yol: string) => Response = () => json(200, {})) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yol, yontem, govde: secenek?.body ? JSON.parse(String(secenek.body)) : null });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'POST') return komut(yol);
    if (yol === `/degisiklik-yonetimi/emirler/${emir.id}`) return json(200, emir);
    if (yol.startsWith('/degisiklik-yonetimi/olaylar')) return json(200, OLAYLAR);
    if (yol === '/degisiklik-yonetimi/talepler/3') return json(404, { kod: 'BULUNAMADI', mesaj: 'Talep bulunamadı.' });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}
function ac(adres = '/degisiklik-yonetimi/degisiklikler/emirler/7') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>
      <Routes><Route path="/degisiklik-yonetimi/degisiklikler/emirler/:id" element={<EmirDetay />} /></Routes>
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const komutlar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ECO detay', () => {
  it('künye, aşama şeridi ve yayın onayındaki sıradaki adım gösterilir', async () => {
    sunucuKur(EMIR);
    ac();
    const kunye = await screen.findByLabelText('Değişiklik emri künyesi');
    expect(within(kunye).getAllByText('ECO-0007').length).toBeGreaterThan(0);
    expect(within(kunye).getByText('D2 Tasarım, Sınıf II')).toBeTruthy();
    expect(within(kunye).getByText('Belirlenmedi')).toBeTruthy();
    const asamalar = screen.getByRole('list', { name: 'Değişiklik emri aşamaları' });
    expect(within(asamalar).getByText('Yayın onayı').closest('li')?.getAttribute('aria-current')).toBe('step');
    expect(within(asamalar).getByText('Deneme Proses, 01.10.2026')).toBeTruthy();
    expect(screen.getByText('Sıradaki adım: geçerliliği belirleyip yayınlayın')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ECR-0003' })).toBeTruthy();
  });

  it('seri geçerliliğiyle yayın imzalı gövdeyle gider; yayından sonra kararlar sekmesi açılır', async () => {
    const istekler = sunucuKur(EMIR);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Geçerlilik ve yayın' }));
    const pencere = await screen.findByRole('dialog', { name: 'Geçerlilik ve yayın: ECO-0007' });
    expect(within(pencere).getByText('Yayın ve geçerliliği onaylıyorum')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve yayınla' }));
    expect(await within(pencere).findByText('İlk seri numarasını yazın.')).toBeTruthy();
    expect(komutlar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText('İlk seri numarası'), { target: { value: '34' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve yayınla' }));
    await waitFor(() => expect(komutlar(istekler)).toHaveLength(1));
    expect(komutlar(istekler)[0]).toEqual({
      yol: '/degisiklik-yonetimi/emirler/7/yayinla', yontem: 'POST',
      govde: { gecerlilik: { tur: 'seri', sonUrunMalzemeId: 41, ilkSeri: 34 }, aciklama: '', ecnBolumleri: ['uretim', 'kalite'], surum: 4 },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.getByRole('tab', { name: /Etki ve kararlar/ }).getAttribute('aria-selected')).toBe('true'));
  });

  it('yayında ECN bölümleri kullanıcının seçimiyle gider; hiç bölüm seçilmezse istek gitmez (3832)', async () => {
    const istekler = sunucuKur(EMIR);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Geçerlilik ve yayın' }));
    const pencere = await screen.findByRole('dialog', { name: 'Geçerlilik ve yayın: ECO-0007' });
    fireEvent.change(within(pencere).getByLabelText('İlk seri numarası'), { target: { value: '34' } });
    const kutu = (ad: string) => within(pencere).getByRole('checkbox', { name: ad });
    fireEvent.click(kutu('Üretim'));
    fireEvent.click(kutu('Kalite'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve yayınla' }));
    expect(await within(pencere).findByText('En az bir bölüm seçin.')).toBeTruthy();
    expect(komutlar(istekler)).toHaveLength(0);
    fireEvent.click(kutu('Depo'));
    fireEvent.click(kutu('Kalite'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve yayınla' }));
    await waitFor(() => expect(komutlar(istekler)).toHaveLength(1));
    expect((komutlar(istekler)[0]?.govde as { ecnBolumleri: string[] }).ecnBolumleri).toEqual(['kalite', 'depo']);
  });

  it('proses sınıfında seri geçerliliği sunulmaz', async () => {
    sunucuKur({ ...EMIR, sinif: 'P2' });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Geçerlilik ve yayın' }));
    const tip = within(await screen.findByRole('dialog')).getByLabelText('Geçerlilik tipi');
    expect(within(tip).queryByRole('option', { name: 'Seri numarasından itibaren' })).toBeNull();
    expect((tip as HTMLSelectElement).value).toBe('tum');
  });

  it('eski sürümde yayına gönderme hatası bildirilir ve emir yeniden okunur', async () => {
    const istekler = sunucuKur({ ...EMIR, durum: 'revizyon_hazirlaniyor' }, YONETICI,
      () => json(409, { kod: 'CAKISMA', mesaj: 'Bu kayıt siz açtıktan sonra değiştirildi.', ayrinti: { neden: 'eski-surum' } }));
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Yayın onayına gönder' }));
    expect(await screen.findByText('Bu kayıt siz açtıktan sonra değiştirildi.')).toBeTruthy();
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/degisiklik-yonetimi/emirler/7').length).toBeGreaterThan(1));
  });

  it('onaylı karar karar ucuna, MRB kararı mrb-karar ucuna imzayla gider; toplu onay yalnız MRB olmayanı sayar', async () => {
    const istekler = sunucuKur({ ...EMIR, durum: 'karar', kararlar: [KARAR_ONAYLI, KARAR_MRB] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Etki kararları' });
    expect(await screen.findByRole('button', { name: 'Yetkimdeki önerileri onayla (1)' })).toBeTruthy();
    const [, onayli, mrb] = within(tablo).getAllByRole('row');
    fireEvent.click(within(onayli!).getByRole('button', { name: 'Karar ver' }));
    let pencere = await screen.findByRole('dialog', { name: 'Etki kararı: Emir UE-501' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve uygula' }));
    await waitFor(() => expect(komutlar(istekler)).toHaveLength(1));
    expect(komutlar(istekler)[0]).toMatchObject({ yol: '/degisiklik-yonetimi/emirler/7/karar', govde: { kararId: 31, kod: 'kalanlari_gecir', surum: 4 } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(within(mrb!).getByRole('button', { name: 'Karar ver' }));
    pencere = await screen.findByRole('dialog', { name: 'Uygunsuzluk kararı: Parti #77' });
    expect(within(pencere).getByText('Uygunsuzluk kararını onaylıyorum')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve uygula' }));
    await waitFor(() => expect(komutlar(istekler)).toHaveLength(2));
    expect(komutlar(istekler)[1]).toMatchObject({ yol: '/degisiklik-yonetimi/emirler/7/mrb-karar', govde: { kararId: 32, kod: 'hurda' } });
  });

  it('4943: "yeniden oluştur" ve "hurdaya ayır" kararı imzalanmadan emrin bir daha başlatılamayacağı yazar; stokta ve başka kararda yazmaz', async () => {
    const UYARI = '1 emir bir daha başlatılamaz; iptal edip (başlamışsa arşive alıp) yenisini açmanız gerekir.';
    const yeniden = { ...KARAR_ONAYLI, id: 33, hedefId: 502, hedefEtiketi: 'UE-502', onerilenKod: 'yeniden_olustur' as const, izinliKodlar: ['yeniden_olustur', 'beklet'] as KararSatiri['izinliKodlar'] };
    sunucuKur({ ...EMIR, durum: 'karar', kararlar: [KARAR_ONAYLI, KARAR_MRB, yeniden] });
    ac();
    const satirlar = within(await screen.findByRole('table', { name: 'Etki kararları' })).getAllByRole('row');
    const goster = async (satir: HTMLElement) => {
      fireEvent.click(await within(satir).findByRole('button', { name: 'Karar ver' }));
      const pencere = await screen.findByRole('dialog');
      const var_ = within(pencere).queryByText(UYARI) !== null;
      fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      return var_;
    };
    expect(await goster(satirlar[1]!)).toBe(false);
    expect(await goster(satirlar[2]!)).toBe(false);
    expect(await goster(satirlar[3]!)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Yetkimdeki önerileri onayla (2)' }));
    expect(within(await screen.findByRole('dialog')).getByText(UYARI)).toBeTruthy();
  });

  const ETKI: StokEtkisi = { birim: 'adet', toplam: '10', ayrilmayan: [{ parca: null, miktar: '10' }], yolda: '0', iadeBekliyor: false, silinen: false, uygunsuzluklar: [], baskaKayitlar: [] };
  const NCR = { kimlik: 'ncr-degisiklik-32', no: 'NCR-2026-0012', acik: true, sonuc: null, tutuyor: true, ayrilan: '10', birakilan: '0', baskaLot: null };

  it('5411: stok kararının uygunsuzluğu kararın altındadır; numara yalnız Kalite Merkezi\'ni açabilene bağlantıdır', async () => {
    const karar: KararSatiri = { ...KARAR_MRB, verilenKod: 'hurda', veren: kisi, stokEtkisi: { ...ETKI, ayrilmayan: [], uygunsuzluklar: [NCR] } };
    for (const gorur of [true, false]) {
      sunucuKur({ ...EMIR, durum: 'karar', kararlar: [KARAR_ONAYLI, karar] }, gorur ? { ...YONETICI, islemler: [...HEPSI, 'kalite-merkezi.oku'] } : YONETICI);
      ac();
      const tablo = await screen.findByRole('table', { name: 'Etki kararları' });
      expect(await within(tablo).findByText('10 adet ayrıldı')).toBeTruthy();
      expect(within(tablo).getByText('Açık')).toBeTruthy();
      if (gorur) await waitFor(() => { expect(within(tablo).getByRole('link', { name: 'NCR-2026-0012' }).getAttribute('href')).toBe('/kalite-merkezi/uygunsuzluklar?ac=ncr-degisiklik-32'); });
      else { expect(within(tablo).getByText('NCR-2026-0012')).toBeTruthy(); expect(within(tablo).queryByRole('link', { name: 'NCR-2026-0012' })).toBeNull(); }
      cleanup();
    }
  });

  it('5411: eski sunucunun cevabında stok etkisi yoksa sayfa açılır ve "ayrıldı" demez', async () => {
    sunucuKur({ ...EMIR, durum: 'karar', kararlar: [{ ...KARAR_MRB, verilenKod: 'hurda', veren: kisi }] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Etki kararları' });
    expect(within(tablo).queryByText(/ayrıl|işlenmedi/)).toBeNull();
  });

  it('5411: hurda ve bekletme penceresi lota ne olacağını önceden söyler; lotu bekletmek imza istemez ama sorar', async () => {
    const istekler = sunucuKur({ ...EMIR, durum: 'karar', kararlar: [{ ...KARAR_MRB, stokEtkisi: ETKI }] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Etki kararları' });
    fireEvent.click(await within(tablo).findByRole('button', { name: 'Karar ver' }));
    let pencere = await screen.findByRole('dialog', { name: 'Uygunsuzluk kararı: Parti #77' });
    expect(within(pencere).getByText('İmzalayınca lot ayrılır ve uygunsuzluk açılır. Lotta 10 adet var.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.change(within(tablo).getByLabelText('Parti #77 kararı'), { target: { value: 'beklet' } });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Karar ver' }));
    pencere = await screen.findByRole('dialog', { name: 'Uygunsuzluk kararı: Parti #77' });
    expect(within(pencere).getByText('Lot ayrılır ve uygunsuzluk açılır. Lotta 10 adet var.')).toBeTruthy();
    expect(within(pencere).queryByText('Uygunsuzluk kararını onaylıyorum')).toBeNull();
    expect(komutlar(istekler)).toHaveLength(0);
    expect(within(pencere).getByLabelText('Açıklama').getAttribute('maxlength')).toBe('900');
    fireEvent.change(within(pencere).getByLabelText('Açıklama'), { target: { value: 'ORN önce ölçülecek' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Karantinada beklet' }));
    await waitFor(() => { expect(komutlar(istekler)).toHaveLength(1); });
    expect(komutlar(istekler)[0]).toMatchObject({ yol: '/degisiklik-yonetimi/emirler/7/mrb-karar', govde: { kararId: 32, kod: 'beklet', aciklama: 'ORN önce ölçülecek' } });
  });

  it('5411: açık bağlı uygunsuzluk kapatmayı durdurmaz, pencere söyler', async () => {
    const istekler = sunucuKur({
      ...EMIR, durum: 'dogrulama', kapanisKosullari: [{ kosul: 'kararlar', durum: 'tamam', ayrinti: null }], kararlar: [{ ...KARAR_MRB, verilenKod: 'hurda', veren: kisi, stokEtkisi: { ...ETKI, uygunsuzluklar: [NCR] } }],
    });
    ac();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Değişiklik emrini kapat' }))[0]!);
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('1 bağlı uygunsuzluk açık. Değişiklik emrini kapatmak onları kapatmaz.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve kapat' }));
    await waitFor(() => { expect(komutlar(istekler)).toHaveLength(1); });
  });

  it('sapma referansı yazılmadan sapma kararı açılmaz; erteleme imzasız gider', async () => {
    const istekler = sunucuKur({ ...EMIR, durum: 'karar', kararlar: [KARAR_ONAYLI] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Etki kararları' });
    const secim = within(tablo).getByLabelText('Emir UE-501 kararı');
    fireEvent.change(secim, { target: { value: 'eskiyle_tamamla_sapma' } });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Karar ver' }));
    expect(await within(tablo).findByText('Sapma için onay referansını yazın.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(secim, { target: { value: 'beklet' } });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Karar ver' }));
    await waitFor(() => expect(komutlar(istekler)).toHaveLength(1));
    expect(komutlar(istekler)[0]).toMatchObject({ yol: '/degisiklik-yonetimi/emirler/7/karar', govde: { kod: 'beklet', aciklama: null } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('karar-ver yetkisi MRB kararını açmaz; yetkisiz kişi yalnız okur', async () => {
    sunucuKur({ ...EMIR, durum: 'karar', kararlar: [KARAR_ONAYLI, KARAR_MRB] }, KARAR_VEREN);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Etki kararları' });
    const [, onayli, mrb] = within(tablo).getAllByRole('row');
    await within(onayli!).findByRole('button', { name: 'Karar ver' });
    expect(within(mrb!).queryByRole('button', { name: 'Karar ver' })).toBeNull();
    expect((within(mrb!).getByLabelText('Parti #77 kararı') as HTMLSelectElement).disabled).toBe(true);
    cleanup();

    const istekler = sunucuKur({ ...EMIR, durum: 'karar', kararlar: [KARAR_ONAYLI] }, OKUYUCU);
    ac();
    const okunan = await screen.findByRole('table', { name: 'Etki kararları' });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    await screen.findByText('Kalanları yeni revizyona geçir');
    await new Promise((bitti) => { setTimeout(bitti, 0); });
    expect(within(okunan).queryByRole('button', { name: 'Karar ver' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Yetkimdeki önerileri onayla/ })).toBeNull();
  });

  it('etki kaynağı bağlı değilken boş karar listesi "etkilenen yok" demez', async () => {
    sunucuKur({ ...EMIR, durum: 'karar', kararlar: [], kapanisKosullari: [{ kosul: 'kararlar', durum: 'bilinmiyor', ayrinti: null }] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Etki kararları' });
    expect(within(tablo).getByText('Emir ve stok kaynağı bağlı değil; etkilenen hedef bilinmiyor.')).toBeTruthy();
    expect(within(tablo).queryByText('Etkilenen emir veya stok yok.')).toBeNull();
    expect(screen.getByText('Bağlı değil')).toBeTruthy();
  });

  it('eksik ya da bağlı olmayan kapanış koşulu kapatmayı kapatır; hepsi tamamsa imzayla kapanır (K16 a)', async () => {
    const kosullar = [{ kosul: 'kararlar', durum: 'tamam', ayrinti: null }, { kosul: 'fai', durum: 'eksik', ayrinti: '1 FAI bekliyor' }] as const;
    sunucuKur({ ...EMIR, durum: 'dogrulama', kapanisKosullari: [...kosullar] });
    ac();
    const dugmeler = await screen.findAllByRole('button', { name: 'Değişiklik emrini kapat' });
    expect(dugmeler.every((d) => (d as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByText('Açık')).toBeTruthy();
    cleanup();

    sunucuKur({ ...EMIR, durum: 'dogrulama', kapanisKosullari: [{ kosul: 'kararlar', durum: 'tamam', ayrinti: null }, { kosul: 'uyumsuz_seri', durum: 'bilinmiyor', ayrinti: null }] });
    ac();
    const bagsiz = await screen.findAllByRole('button', { name: 'Değişiklik emrini kapat' });
    expect(bagsiz.every((d) => (d as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByText(/Kanıtı bulunamayan koşul var/)).toBeTruthy();
    cleanup();

    const istekler = sunucuKur({ ...EMIR, durum: 'dogrulama', kapanisKosullari: [{ kosul: 'kararlar', durum: 'tamam', ayrinti: null }, { kosul: 'uyumsuz_seri', durum: 'tamam', ayrinti: null }] });
    ac();
    const [ilk] = await screen.findAllByRole('button', { name: 'Değişiklik emrini kapat' });
    expect((ilk as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(ilk!);
    const pencere = await screen.findByRole('dialog', { name: 'Kapanış: ECO-0007' });
    expect(within(pencere).getByText(/Değişikliğin uygulandığını ve doğrulandığını onaylıyorum/)).toBeTruthy();
    expect(within(pencere).getByText('Hurda —, yeniden işlem —.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve kapat' }));
    await waitFor(() => expect(komutlar(istekler)).toEqual([{ yol: '/degisiklik-yonetimi/emirler/7/kapat', yontem: 'POST', govde: { aciklama: '', surum: 4 } }]));
  });

  it('ECN sekmesi: teyit düğmesini yalnız bölümün yetkilisi görür; okudum gövdesi bölüm ve adımla gider (3832)', async () => {
    const okuma = { kisiId: 4, kisiAdi: 'Deneme Kalite', zaman: '2026-10-02T09:00:00+03:00' };
    const ecnEmri: EmirCevabi = {
      ...EMIR, durum: 'dogrulama',
      ecn: { no: 'ECN-0007', teyitler: [
        { bolum: 'uretim', hal: 'bekliyor', okuyan: null, uygulayan: null, aciklama: null },
        { bolum: 'kalite', hal: 'okundu', okuyan: okuma, uygulayan: null, aciklama: null },
      ] },
      kapanisKosullari: [{ kosul: 'ecn', durum: 'eksik', ayrinti: '2 bölüm uygulamayı teyit etmedi.' }],
    };
    const kalite: Kullanici = { id: 4, ad: 'Deneme Kalite', islemler: ['degisiklik-yonetimi.ecn-teyit-kalite'] };
    const istekler = sunucuKur(ecnEmri, kalite);
    ac('/degisiklik-yonetimi/degisiklikler/emirler/7?sekme=ecn');
    const tablo = await screen.findByRole('table', { name: 'Bölüm teyitleri' });
    expect(screen.getByText('0/2 uygulandı')).toBeTruthy();
    const uygula = await within(tablo).findByRole('button', { name: 'Uyguladım' });
    expect(within(tablo).getByText('Bu bölümün teyidini Üretim verir.')).toBeTruthy();
    expect(within(tablo).queryByRole('button', { name: 'Okudum' })).toBeNull();
    fireEvent.click(uygula);
    await waitFor(() => expect(komutlar(istekler)).toEqual([
      { yol: '/degisiklik-yonetimi/emirler/7/ecn-teyit', yontem: 'POST', govde: { bolum: 'kalite', adim: 'uyguladim' } },
    ]));
  });

  it('ECN eksikken kapat pasif; aşabilen yönetici gerekçesiz gönderemez, gerekçeyle istek gider (3832, DY-29)', async () => {
    const asilabilir: EmirCevabi = {
      ...EMIR, durum: 'dogrulama', gerekceyleKapanir: true,
      kapanisKosullari: [{ kosul: 'kararlar', durum: 'tamam', ayrinti: null }, { kosul: 'ecn', durum: 'eksik', ayrinti: '1 bölüm uygulamayı teyit etmedi.' }],
      ecn: { no: 'ECN-0007', teyitler: [{ bolum: 'uretim', hal: 'okundu', okuyan: kisi, uygulayan: null, aciklama: null }] },
    };
    const istekler = sunucuKur(asilabilir);
    ac();
    const [kapatDugmesi] = await screen.findAllByRole('button', { name: 'Değişiklik emrini kapat' });
    expect((kapatDugmesi as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Gerekçeyle kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'Gerekçeyle kapanış: ECO-0007' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Gerekçeyle imzala ve kapat' }));
    expect(await within(pencere).findByText('Koşullar tamam değilken kapatmak için gerekçe yazın.')).toBeTruthy();
    expect(komutlar(istekler)).toEqual([]);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'Bölüm toplantıda bilgilendirildi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Gerekçeyle imzala ve kapat' }));
    await waitFor(() => expect(komutlar(istekler)).toEqual([
      { yol: '/degisiklik-yonetimi/emirler/7/kapat', yontem: 'POST', govde: { aciklama: 'Bölüm toplantıda bilgilendirildi', gerekceyle: true, surum: 4 } },
    ]));
    cleanup();

    // Aşamayan (yönetici değil ya da başka engel var) düğmeyi görmez.
    sunucuKur({ ...asilabilir, gerekceyleKapanir: false });
    ac();
    await screen.findAllByRole('button', { name: 'Değişiklik emrini kapat' });
    expect(screen.queryByRole('button', { name: 'Gerekçeyle kapat' })).toBeNull();
  });

  it('DY-29: kanıtı oluşamayan koşulda yönetici gerekçeyle kapatabildiğini ve kapananın doğrulanmadığını okur; başkası yalnız nedeni okur', async () => {
    const takili: EmirCevabi = {
      ...EMIR, durum: 'dogrulama', gerekceyleKapanir: true,
      kapanisKosullari: [{ kosul: 'uyumsuz_seri', durum: 'bilinmiyor', ayrinti: 'Hangi revizyonla yapıldığı bilinmeyen seri var: UE-1.' }],
    };
    sunucuKur(takili);
    ac();
    expect(await screen.findByText(/Kalan koşulun kanıtı artık oluşamaz; yönetici olarak gerekçeyle kapatabilirsiniz/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Gerekçeyle kapat' }));
    const pencere = await screen.findByRole('dialog', { name: 'Gerekçeyle kapanış: ECO-0007' });
    expect(within(pencere).getByText(/Tamam olmayan koşullar doğrulanmadan kapanır ve geçmişte öyle kalır/)).toBeTruthy();
    expect(within(pencere).getByText(/bilinmeyen seri var: UE-1/)).toBeTruthy();
    expect(within(pencere).getByText(GEREKCEYLE_KAPANIS_IMZASI)).toBeTruthy();
    expect(within(pencere).queryByText(IMZA_ANLAMLARI.kapandi)).toBeNull();
    cleanup();

    const kapanan = (imzaAnlami: string): EmirCevabi => ({ ...EMIR, durum: 'kapandi', gecmis: [{ ...kisi, olay: 'kapandi', imzaAnlami, aciklama: null, ozet: 'Kapandı' }] });
    sunucuKur(kapanan(GEREKCEYLE_KAPANIS_IMZASI));
    ac();
    expect(await screen.findByText('Değişiklik gerekçeyle kapandı')).toBeTruthy();
    expect(screen.getByText(/Doğrulanmayan koşullar ve gerekçe Kayıt sekmesinde/)).toBeTruthy();
    cleanup();
    sunucuKur(kapanan(IMZA_ANLAMLARI.kapandi));
    ac();
    expect(await screen.findByText('Değişiklik kapandı')).toBeTruthy();
    cleanup();

    sunucuKur({ ...takili, gerekceyleKapanir: false });
    ac();
    expect(await screen.findByText(/Kanıtı bulunamayan koşul var/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gerekçeyle kapat' })).toBeNull();
  });

  it('ECN sekmesi: bekleyen bölümde Okudum, okunanda Uyguladım, uygulananda düğme yok (3832)', async () => {
    const hepsi: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['degisiklik-yonetimi.ecn-teyit-uretim', 'degisiklik-yonetimi.ecn-teyit-kalite', 'degisiklik-yonetimi.ecn-teyit-depo'] };
    sunucuKur({
      ...EMIR, durum: 'dogrulama',
      ecn: { no: 'ECN-0007', teyitler: [
        { bolum: 'uretim', hal: 'bekliyor', okuyan: null, uygulayan: null, aciklama: null },
        { bolum: 'kalite', hal: 'okundu', okuyan: kisi, uygulayan: null, aciklama: null },
        { bolum: 'depo', hal: 'uygulandi', okuyan: kisi, uygulayan: kisi, aciklama: null },
      ] },
    }, hepsi);
    ac('/degisiklik-yonetimi/degisiklikler/emirler/7?sekme=ecn');
    const tablo = await screen.findByRole('table', { name: 'Bölüm teyitleri' });
    await within(tablo).findByRole('button', { name: 'Okudum' });
    const satir = (ad: string) => within(tablo).getAllByRole('row').find((r) => within(r).queryByText(ad) !== null) as HTMLElement;
    expect(within(satir('Üretim')).getAllByRole('button').map((d) => d.textContent)).toEqual(['Okudum']);
    expect(within(satir('Kalite')).getAllByRole('button').map((d) => d.textContent)).toEqual(['Uyguladım']);
    expect(within(satir('Depo')).queryAllByRole('button')).toHaveLength(0);
  });

  it('ECN yayından önce yoktur; doğrulamada eksik ECN kapanışı açıklar (3832)', async () => {
    sunucuKur(EMIR);
    ac('/degisiklik-yonetimi/degisiklikler/emirler/7?sekme=ecn');
    expect(await screen.findByText(/Bildirim yayında açılır/)).toBeTruthy();
    cleanup();

    sunucuKur({ ...EMIR, durum: 'dogrulama', kapanisKosullari: [{ kosul: 'ecn', durum: 'eksik', ayrinti: '1 bölüm uygulamayı teyit etmedi.' }],
      ecn: { no: 'ECN-0007', teyitler: [{ bolum: 'uretim', hal: 'bekliyor', okuyan: null, uygulayan: null, aciklama: null }] } });
    ac();
    expect(await screen.findByText(/1 bölüm değişikliği uyguladığını teyit etmedi/)).toBeTruthy();
  });

  it('revizyon hazırlığında değiştirilebilirlik hayır olunca yeni parça numarası alanları açılır ve kalem kaydedilir', async () => {
    const istekler = sunucuKur({ ...EMIR, durum: 'revizyon_hazirlaniyor' });
    ac();
    const kalem = await screen.findByRole('form', { name: 'PRC-001 kalemi' });
    expect(within(kalem).queryByLabelText('Yeni parça numarası')).toBeNull();
    fireEvent.change(within(kalem).getByLabelText('Yeni parça, eski ürün yapısında yerine takılabilir mi?'), { target: { value: 'hayir' } });
    fireEvent.change(within(kalem).getByLabelText('Yeni parça numarası'), { target: { value: 'PRC-002' } });
    fireEvent.click(within(kalem).getByRole('button', { name: 'Kalemi kaydet' }));
    await waitFor(() => expect(komutlar(istekler)).toHaveLength(1));
    expect(komutlar(istekler)[0]).toEqual({
      yol: '/degisiklik-yonetimi/emirler/7/kalem-kaydet', yontem: 'POST',
      govde: {
        kalemId: 11, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, eskiYeniyeUyar: 'evet', yeniEskiyeUyar: 'hayir',
        yeniParcaNo: 'PRC-002', yeniParcaAdi: '', ozet: 'Delik büyüdü.', surum: 4, ogeler: [],
      },
    });
  });

  it('NC programı onaylı sürümü kilittekinden farklıysa ya da onaya hazırsa satır gelir; seçilen sürüm aynı kimlikle sürüm geçişi olarak gider; 3B model belgesi kendi satırında (3998); kontrol planı yayın numarasıyla (3998-4)', async () => {
    const istekler = sunucuKur({ ...EMIR, sinif: 'P2', durum: 'revizyon_hazirlaniyor' });
    const fetchOnceki = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => (adres.endsWith('/oge-adaylari/41')
      ? json(200, {
        turler: [{
          tur: 'kontrol-plani', yururlukte: { id: 1, etiket: 'Rev 1', durum: 'yayinda' },
          adaylar: [{ id: 1, etiket: 'Rev 1', durum: 'yayinda' }, { id: 2, etiket: 'Rev 2', durum: 'yayın bekliyor' }],
        }],
        nc: [
          { programId: 70, ad: 'ORN_P10.H', kilitteMi: true, kilitli: 4, onayli: 5, dogrulanan: null },
          { programId: 71, ad: 'ORN_P20.H', kilitteMi: true, kilitli: 2, onayli: 2, dogrulanan: null },
          { programId: 72, ad: 'ORN_P30.H', kilitteMi: true, kilitli: 3, onayli: null, dogrulanan: 4 },
        ],
        modeller: [{
          belgeId: 90, ad: 'ORN-1042.step', kilitli: { id: 901, etiket: 'Rev B', durum: 'yayinda' },
          adaylar: [{ id: 901, etiket: 'Rev B', durum: 'yayinda' }, { id: 902, etiket: 'Taslak C', durum: 'taslak' }],
        }],
      })
      : fetchOnceki(adres, secenek))));
    ac();
    const kalem = await screen.findByRole('form', { name: 'PRC-001 kalemi' });
    const tablo = within(kalem).getByRole('table', { name: 'PRC-001 ne değişiyor' });
    const satir = await within(tablo).findByRole('row', { name: /ORN_P10\.H/ });
    expect(within(satir).getByText('s4')).toBeTruthy();
    expect(within(tablo).queryByRole('row', { name: /ORN_P20\.H/ })).toBeNull();
    fireEvent.change(within(satir).getByLabelText('ORN_P10.H yeni sürümü'), { target: { value: '5' } });
    const onayda = within(tablo).getByRole('row', { name: /ORN_P30\.H/ });
    expect(within(onayda).getByRole('option', { name: 's4 (onayda)' })).toBeTruthy();
    fireEvent.change(within(onayda).getByLabelText('ORN_P30.H yeni sürümü'), { target: { value: '4' } });
    const model = within(tablo).getByRole('row', { name: /3B model ORN-1042\.step/ });
    expect(within(model).getByText('Rev B')).toBeTruthy();
    fireEvent.change(within(model).getByLabelText('ORN-1042.step yeni revizyonu'), { target: { value: '902' } });
    const kp = within(tablo).getByRole('row', { name: /Kontrol planı/ });
    expect(within(kp).getByText('Rev 1')).toBeTruthy();
    expect(within(kp).getByRole('option', { name: 'Rev 2 (yayın bekliyor)' })).toBeTruthy();
    fireEvent.change(within(kp).getByLabelText('Yeni kontrol planı revizyonu'), { target: { value: '2' } });
    expect(within(tablo).queryByRole('row', { name: /PFMEA/ })).toBeNull();
    fireEvent.click(within(kalem).getByRole('button', { name: 'Kalemi kaydet' }));
    await waitFor(() => expect(komutlar(istekler)).toHaveLength(1));
    expect((komutlar(istekler)[0]?.govde as { ogeler: unknown[] }).ogeler).toEqual([
      { tur: 'nc-programi', eskiRevizyonId: 70, yeniRevizyonId: 70, yeniSurum: 5 },
      { tur: 'nc-programi', eskiRevizyonId: 72, yeniRevizyonId: 72, yeniSurum: 4 },
      { tur: 'model-3b', eskiRevizyonId: 901, yeniRevizyonId: 902 },
      { tur: 'kontrol-plani', eskiRevizyonId: 1, yeniRevizyonId: 2 },
    ]);
  });

  it('markalama tanımı satırı kilitteki sürümü gösterir; bugünkü ve kaydedilince alacağı sürüm seçilir, aynı kimlikle sürüm geçişi gider (3998-6-2)', async () => {
    const istekler = sunucuKur({ ...EMIR, sinif: 'P2', durum: 'revizyon_hazirlaniyor' });
    const fetchOnceki = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => (adres.endsWith('/oge-adaylari/41')
      ? json(200, {
        turler: [], nc: [], modeller: [],
        markalama: [
          { tanimId: 80, ad: 'Markalama OP40', kilitteMi: true, kilitli: 3, guncel: 3, sonraki: 4 },
          { tanimId: 81, ad: 'Markalama OP50 (Rev B)', kilitteMi: false, kilitli: null, guncel: 2, sonraki: 3 },
        ],
      })
      : fetchOnceki(adres, secenek))));
    ac();
    const kalem = await screen.findByRole('form', { name: 'PRC-001 kalemi' });
    const tablo = within(kalem).getByRole('table', { name: 'PRC-001 ne değişiyor' });
    const kilitte = await within(tablo).findByRole('row', { name: /Markalama OP40/ });
    expect(within(kilitte).getByText('s3')).toBeTruthy();
    expect(within(kilitte).queryByRole('option', { name: 's3 (bugünkü)' })).toBeNull();
    fireEvent.change(within(kilitte).getByLabelText('Markalama OP40 yeni sürümü'), { target: { value: '4' } });
    const yeni = within(tablo).getByRole('row', { name: /Markalama OP50/ });
    expect(within(yeni).getByText('Konfigürasyonda yok')).toBeTruthy();
    expect(within(yeni).getByRole('option', { name: 's3 (kaydedilince)' })).toBeTruthy();
    fireEvent.change(within(yeni).getByLabelText('Markalama OP50 (Rev B) yeni sürümü'), { target: { value: '2' } });
    fireEvent.click(within(kalem).getByRole('button', { name: 'Kalemi kaydet' }));
    await waitFor(() => expect(komutlar(istekler)).toHaveLength(1));
    expect((komutlar(istekler)[0]?.govde as { ogeler: unknown[] }).ogeler).toEqual([
      { tur: 'markalama-tanimi', eskiRevizyonId: 80, yeniRevizyonId: 80, yeniSurum: 4 },
      { tur: 'markalama-tanimi', eskiRevizyonId: null, yeniRevizyonId: 81, yeniSurum: 2 },
    ]);
  });

  it('yayınlanmamış yeni revizyon kendi sayfasının bağlantısıyla yazar; yayınlanınca kutu yoktur (DY-35)', async () => {
    const malzeme = { malzemeId: 41, kod: 'PRC-001', ad: 'Örnek parça' };
    const goren: Kullanici = { ...YONETICI, islemler: [...HEPSI, 'sayfa.cizimler', 'sayfa.recete-rota'] };
    sunucuKur({ ...EMIR, durum: 'uygulamada', yayinBekleyen: [
      { kalemId: 11, malzeme, tur: 'cizim', etiket: 'C', belgeId: 60 }, { kalemId: 11, malzeme, tur: 'rota', etiket: null, belgeId: null },
    ] }, goren);
    ac();
    const kutu = await screen.findByRole('region', { name: 'Yayınlanmamış revizyonlar' });
    const satirlar = within(kutu).getAllByRole('listitem');
    expect(satirlar[0]?.textContent).toMatch(/^PRC-001 .* rev C: henüz yayınlanmadı/);
    await waitFor(() => { expect(within(kutu).getAllByRole('link').map((b) => b.getAttribute('href'))).toEqual(['/cizimler/belge/60', '/recete-rota/schema?urun=41']); });
    cleanup();

    sunucuKur({ ...EMIR, durum: 'uygulamada' });
    ac();
    await screen.findByLabelText('Değişiklik emri künyesi');
    expect(screen.queryByRole('region', { name: 'Yayınlanmamış revizyonlar' })).toBeNull();
  });

  it('karar satırında hedefin bugünkü durumu yazar: başlamamış ve başlamış emir ayrılır', async () => {
    sunucuKur({ ...EMIR, durum: 'karar', kararlar: [KARAR_ONAYLI, { ...KARAR_ONAYLI, id: 35, hedefId: 503, hedefDurumu: 'basladi' }] });
    ac();
    const satirlar = within(await screen.findByRole('table', { name: 'Etki kararları' })).getAllByRole('row').slice(1);
    expect(satirlar.map((x) => within(x).getAllByRole('cell')[1]?.textContent)).toEqual(['Planlı', 'Üretimde']);
  });

  it('kayıt sekmesi geçmişi en yeni üstte ve yalnız bu emrin olaylarını gösterir', async () => {
    const olaylar: OlayListeCevabi = {
      ...OLAYLAR, satirlar: [
        { id: 1, zaman: '2026-10-02T10:00:00+03:00', tur: 'emir_acildi', ilgili: null, kayitNo: 'ECO-0007', alanlar: { kayit: 'ECO-0007' } },
        { id: 2, zaman: '2026-10-02T11:00:00+03:00', tur: 'emir_acildi', ilgili: null, kayitNo: 'ECO-0099', alanlar: { kayit: 'ECO-0099' } },
      ],
    };
    sunucuKur({ ...EMIR, gecmis: [...EMIR.gecmis, { ...kisi, zaman: '2026-10-03T09:00:00+03:00', olay: 'yayina_gonderildi', imzaAnlami: null, aciklama: null, ozet: 'Yayın onayına gönderildi' }] });
    const eski = globalThis.fetch as unknown as (adres: string, s?: RequestInit) => Promise<Response>;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => (adres.includes('/olaylar') ? json(200, olaylar) : eski(adres, s))));
    ac('/degisiklik-yonetimi/degisiklikler/emirler/7?sekme=kayit');
    const iz = await screen.findByRole('list', { name: 'Denetim izi' });
    const satirlar = within(iz).getAllByRole('listitem');
    expect(satirlar[0]!.textContent).toContain('Yayın onayına gönderildi');
    const gunluk = await screen.findByRole('table', { name: 'Olay günlüğü' });
    await within(gunluk).findByText('kayit: ECO-0007');
    expect(within(gunluk).queryByText('kayit: ECO-0099')).toBeNull();
  });
});

const HAZIRLANAN: EmirCevabi = { ...EMIR, durum: 'revizyon_hazirlaniyor' };
const kalemliEmir = (surum: number, ...ozetler: string[]): EmirCevabi => ({
  ...HAZIRLANAN, surum, kalemler: ozetler.map((ozet, i) => ({ ...EMIR.kalemler[0]!, id: 11 + i, malzeme: { malzemeId: 41 + i, kod: `PRC-00${String(i + 1)}`, ad: 'Örnek parça' }, ozet })),
});
const kalemFormu = (kod: string) => within(screen.getByRole('form', { name: `${kod} kalemi` }));
const ozetYaz = (kod: string, deger: string) => { fireEvent.change(kalemFormu(kod).getByLabelText('Değişiklik özeti'), { target: { value: deger } }); };
const ozetOku = (kod: string) => kalemFormu(kod).getByLabelText<HTMLTextAreaElement>('Değişiklik özeti').value;
const kalemiKaydet = (kod: string) => { fireEvent.click(kalemFormu(kod).getByRole('button', { name: 'Kalemi kaydet' })); };
const kalemEkrani = async (yeni: EmirCevabi, eski = kalemliEmir(4, 'ORN-bir', 'ORN-iki')) => {
  sunucuKur(eski);
  const d = cakismaSunucusu({ oku: (y) => y === '/degisiklik-yonetimi/emirler/7', yeni, yaz: /kalem-kaydet$/, yeniSurum: yeni.surum });
  ac('/degisiklik-yonetimi/degisiklikler/emirler/7?sekme=revizyon');
  await screen.findByRole('form', { name: 'PRC-001 kalemi' });
  return d;
};
acikFormSinavi('Emir kalemi', {
  ac: () => kalemEkrani({ ...kalemliEmir(5, 'ORN-bir', 'ORN-iki'), kalemler: kalemliEmir(5, 'ORN-başkası yazdı', 'ORN-iki').kalemler }),
  yaz: () => { ozetYaz('PRC-001', 'ORN-benim'); },
  kaydet: () => { kalemiKaydet('PRC-001'); },
  gorur: () => { expect(ozetOku('PRC-001')).toBe('ORN-başkası yazdı'); },
});
describe('Emir kalemi kartı hep ekrandadır', () => {
  it('başka kalem değiştiyse çakışma sayılmaz: yazılan durur ve güncel sürümle kaydedilir', async () => {
    const d = await kalemEkrani(kalemliEmir(5, 'ORN-bir', 'ORN-başkası yazdı'));
    ozetYaz('PRC-001', 'ORN-benim');
    expect(await baskasiYazarkenKaydet('arkada yenilendi', d, () => { kalemiKaydet('PRC-001'); })).toEqual([200]);
    expect(d.istekler[0]?.govde).toMatchObject({ kalemId: 11, ozet: 'ORN-benim', surum: 5 });
  });

  it('dokunulmamış kart yenilenen kaydı gösterir', async () => {
    const d = await kalemEkrani(kalemliEmir(5, 'ORN-bir', 'ORN-başkası yazdı'));
    expect(ozetOku('PRC-002')).toBe('ORN-iki');
    d.baskasiYazar();
    ozetYaz('PRC-001', 'ORN-benim');
    kalemiKaydet('PRC-001');
    await waitFor(() => { expect(ozetOku('PRC-002')).toBe('ORN-başkası yazdı'); });
    expect(ozetOku('PRC-001')).toBe('ORN-benim');
  });

  it('kendi kaydından sonra yeniden kaydetmek çakışma sayılmaz', async () => {
    const d = await kalemEkrani(kalemliEmir(5, 'ORN-benim', 'ORN-iki'), kalemliEmir(4, 'ORN-bir', 'ORN-iki'));
    // İlk kayıt açılıştaki sürümle gider ve kabul edilir; sonraki okuma onu taşır.
    const asil = globalThis.fetch;
    const surumler: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (!adres.endsWith('/kalem-kaydet')) return asil(adres, ayar);
      surumler.push((JSON.parse(String(ayar?.body)) as { surum: number }).surum);
      d.baskasiYazar();
      return json(200, {});
    }));
    ozetYaz('PRC-001', 'ORN-benim');
    kalemiKaydet('PRC-001');
    expect(await screen.findByText('PRC-001 kaydedildi.')).toBeTruthy();
    ozetYaz('PRC-001', 'ORN-benim iki');
    kalemiKaydet('PRC-001');
    await waitFor(() => { expect(surumler).toEqual([4, 5]); });
  });

  it('kaydı değiştirmeyen bir kayıttan sonra başkasının yazdığı yine ezilmez', async () => {
    const d = await kalemEkrani(kalemliEmir(5, 'ORN-başkası yazdı', 'ORN-iki'));
    const asil = globalThis.fetch;
    let ilk = true;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (!adres.endsWith('/kalem-kaydet')) return asil(adres, ayar);
      if (ilk) { ilk = false; return json(200, {}); }
      return asil(adres, ayar);
    }));
    // Sondaki boşluğu sunucu atar: kayıt kabul edilir, kalem aynı kalır.
    ozetYaz('PRC-001', 'ORN-bir ');
    kalemiKaydet('PRC-001');
    expect(await screen.findByText('PRC-001 kaydedildi.')).toBeTruthy();
    ozetYaz('PRC-001', 'ORN-benim');
    expect(await baskasiYazarkenKaydet('arkada yenilendi', d, () => { kalemiKaydet('PRC-001'); })).toEqual([409]);
  });
});
