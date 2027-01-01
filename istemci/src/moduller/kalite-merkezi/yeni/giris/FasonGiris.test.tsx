import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { etiketMerkeziAdresi } from '#paylasilan/etiket-sabitleri.ts';
import type { KmFasonGkkKarari, KmFasonGkkSatiri, KmKaynaktaMuayeneSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { MuayeneBelgeleriCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { kmAc, MUHENDIS } from '../test-ortak.tsx';
import { huc } from './test-hucre.ts';
import { fasonKararIhlali, muayeneOnayIhlali } from './ortak.ts';

vi.mock('../../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

// Kayıtlar ve adlar sentetiktir.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const FASON: KmFasonGkkSatiri = {
  fasonIsEmriId: 71, uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 30, parcaNo: 'ORN-P-01', parcaAd: 'Deneme flanş', firmaAdi: 'Deneme Kaplama',
  malzemeKod: 'ORN-P-01', malzemeAd: 'Deneme flanş', birim: 'adet', gelen: '10.000', bekleyen: '10.000', gelenAdet: 10, bekleyenAdet: 10,
  sonZaman: '2026-11-27T08:00:00.000Z', malKabulNo: 'MK-0101', gkkAdimi: true,
};
const MUAYENE: KmKaynaktaMuayeneSatiri = {
  muayeneIsEmriId: 82, fasonIsEmriId: 81, uretimEmriId: 8, emirNo: 'ORN-UE-0008', opNo: 20, parcaNo: 'ORN-P-02', parcaAd: 'Deneme mil',
  firmaAdi: 'Deneme Isıl', gonderilen: 10, bekleyen: 10, ilkGidis: '2026-11-26T08:00:00.000Z', sureSaat: '4', zorunlu: ['Test raporu'], eksik: ['Test raporu'], yuklenen: 0,
};
const YAPILAN: KmFasonGkkKarari = { uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 30, sonuc: 'red', miktar: '3.000', kisiAd: 'Deneme Kişi', zaman: '2026-11-27T09:00:00.000Z', parcaNo: 'ORN-P-01', firmaAdi: 'Deneme Kaplama', etiket: { tur: 'kalite-durum', id: 44, ad: 'ORN-L-7 KAR' } };

function ac(belgeEksik: string[], fason: Partial<KmFasonGkkSatiri> = {}, acikKaldi: string | null = null, kisi = MUHENDIS, uyari?: string) {
  const s = kmAc('giris-kontrolu', kisi);
  const asil = s.fetch.getMockImplementation();
  const belgeler: MuayeneBelgeleriCevabi = { zorunlu: ['Test raporu'], eksik: belgeEksik, belgeler: [] };
  s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol === '/kalite-merkezi/giris/bekleyenler') return json(200, { kayitlar: [], fason: [{ ...FASON, ...fason }], kaynakta: [MUAYENE] });
    if (yol.startsWith('/kalite-merkezi/giris/kayitlar?')) return json(200, { kayitlar: [], fason: [YAPILAN, { ...YAPILAN, sonuc: 'serbest', zaman: '2026-11-27T08:30:00.000Z', etiket: null }], sinirda: false });
    if (yol === '/adimli-emirler/8/is-emirleri/82/muayene-belgeleri') return json(200, belgeler);
    if (yol === '/kalite-merkezi/giris/fason/71/karar' || yol === '/kalite-merkezi/kaynakta-muayene/82/onay') {
      s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
      return json(200, yol.endsWith('/karar') ? { bekleyenAdet: 0, adimKapandi: acikKaldi === null, acikKaldi, uyari } : { uretimEmriId: 8 });
    }
    return asil ? asil(adres, istek) : json(404, {});
  });
  return s;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('3809 fason dönüşü GKK ve kaynağında muayene', () => {
  it('kurallar: toplam bekleyeni ve gönderileni aşamaz, sıfır karar yazılmaz', () => {
    expect(fasonKararIhlali({ serbest: 7, sartli: 0, red: 3 }, 10)).toBeNull();
    expect(fasonKararIhlali({ serbest: 8, sartli: 0, red: 3 }, 10)).toMatch(/aşıyor/);
    expect(fasonKararIhlali({ serbest: 0, sartli: 0, red: 0 }, 10)).toMatch(/En az bir/);
    expect(fasonKararIhlali({ serbest: 1, sartli: 0, red: 0 }, null)).toMatch(/adet karşılığı/);
    expect(muayeneOnayIhlali(8, 2, 10)).toBeNull();
    expect(muayeneOnayIhlali(9, 2, 10)).toMatch(/aşıyor/);
  });

  it('fason dönüşü Bekleyen listesinde emir ve OP ile görünür; 7 serbest 3 red tek istekte yazılır, aşan toplam düğmeyi kapatır', async () => {
    const s = ac([]);
    const tablo = await screen.findByRole('table', { name: 'Bekleyen GKK' });
    expect(within(tablo).getByText('Fason dönüşü')).toBeTruthy();
    expect(within(tablo).getByText('10 adet')).toBeTruthy();
    fireEvent.click(within(tablo).getByText('ORN-UE-0007 · OP 30'));
    const yaz = await screen.findByRole('button', { name: /Kararı yaz/ });
    fireEvent.change(screen.getByLabelText('Serbest'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Red'), { target: { value: '3' } });
    expect(screen.getByText('Toplam 11 adet, bekleyen 10 adedi aşıyor.')).toBeTruthy();
    expect((yaz as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Serbest'), { target: { value: '7' } });
    expect(screen.getByRole('button', { name: 'Kararı yaz (10 adet)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz (10 adet)' }));
    await waitFor(() => { expect(s.yazmalar.some((y) => y.yol === '/kalite-merkezi/giris/fason/71/karar')).toBe(true); });
    expect(s.yazmalar.find((y) => y.yol.endsWith('/karar'))?.govde).toEqual({ serbest: 7, sartli: 0, red: 3, not: null });
    await waitFor(() => { expect(screen.queryByRole('button', { name: /Kararı yaz/ })).toBeNull(); });
    expect(screen.queryByText(/açık kaldı/)).toBeNull();
  });

  it('5389: katılacak parça beklendiği için açık kalan operasyon kararın ardından söylenir', async () => {
    ac([], {}, 'katılacak parça bekleniyor');
    fireEvent.click(within(await screen.findByRole('table', { name: 'Bekleyen GKK' })).getByText('ORN-UE-0007 · OP 30'));
    fireEvent.change(await screen.findByLabelText('Serbest'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz (10 adet)' }));
    expect(await screen.findByText('Karar yazıldı. Op 30 açık kaldı: katılacak parça bekleniyor.')).toBeTruthy();
  });

  it('5839: reddedilen parçadan yapılmış, bulunamayan ürün kararın ardından söylenir', async () => {
    const uyari = 'Reddedilen alt parçadan ORN-UE-0009 işinde 2 adet yapılmıştı, bekleyenler arasında bulunamadı; bakın.';
    ac([], {}, null, MUHENDIS, uyari);
    fireEvent.click(within(await screen.findByRole('table', { name: 'Bekleyen GKK' })).getByText('ORN-UE-0007 · OP 30'));
    fireEvent.change(await screen.findByLabelText('Red'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kararı yaz (10 adet)' }));
    expect(await screen.findByText(uyari)).toBeTruthy();
  });

  it('4825: red dönen adet listede ve karar penceresinde ayrı yazar, karar yalnız bekleyen içindir; red dönmemişse yazılmaz', async () => {
    ac([], { gelenAdet: 3, bekleyenAdet: 3, redDonenAdet: 2 });
    const tablo = await screen.findByRole('table', { name: 'Bekleyen GKK' });
    expect(within(tablo).getByText('3 adet')).toBeTruthy();
    expect(within(tablo).getByText('ayrıca 2 adet red döndü')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.lastCall!;
    expect(satirlar[0]?.[basliklar.indexOf('Gelen adet')]).toBe('3 adet, ayrıca 2 adet red döndü');
    fireEvent.click(within(tablo).getByText('ORN-UE-0007 · OP 30'));
    expect((await screen.findByText('Red dönen')).nextElementSibling?.textContent).toMatch(/^2 adet .*bu karara girmez/);
    fireEvent.change(screen.getByLabelText('Serbest'), { target: { value: '4' } });
    expect(screen.getByText('Toplam 4 adet, bekleyen 3 adedi aşıyor.')).toBeTruthy();
    cleanup();
    ac([], { redDonenAdet: 0 });
    fireEvent.click(within(await screen.findByRole('table', { name: 'Bekleyen GKK' })).getByText('ORN-UE-0007 · OP 30'));
    await screen.findByRole('button', { name: /Kararı yaz/ });
    expect(screen.queryByText(/red döndü/)).toBeNull();
    expect(screen.queryByText('Red dönen')).toBeNull();
  });

  it('5676: kısmen kararlanan dönüşte gelen adedin altında bekleyen yazar; son irsaliye, proje ve müşteri satırdadır, uygun ve uygunsuz boştur', async () => {
    ac([], { gelenAdet: 10, bekleyenAdet: 4, irsaliyeNo: 'ORN-IRS-9', projeKodu: 'ORN.P1', musteriAdi: 'ORN Müşteri' });
    const tablo = await screen.findByRole('table', { name: 'Bekleyen GKK' });
    expect(huc(tablo, 'Gelen adet')).toBe('10 adet4 adet bekliyor');
    expect(['Parça numarası', 'Stok ölçüleri', 'İş emri', 'Müşteri', 'Proje', 'Tedarikçi firma', 'İrsaliye numarası', 'Sertifika durumu', 'GKK yapan', 'Uygun adet', 'Uygunsuz adet'].map((b) => huc(tablo, b)))
      .toEqual(['ORN-P-01', '—', 'ORN-UE-0007', 'ORN Müşteri', 'ORN.P1', 'Deneme Kaplama', 'ORN-IRS-9', '—', '—', '—', '—']);
  });

  it('kaynağında muayene: eksik belgeyle onay kapalı ve nedeni düğmeye bağlı; belgeler tamamsa sağlam ve red onaylanır', async () => {
    ac(['Test raporu']);
    fireEvent.click(await screen.findByRole('button', { name: /^Kaynağında muayene/ }));
    fireEvent.click(within(await screen.findByRole('table', { name: 'Kaynağında muayene' })).getByText('ORN-UE-0008 · OP 20'));
    const onay = await screen.findByRole('button', { name: 'Muayeneyi onayla' });
    await screen.findByText(/Eksik: Test raporu/);
    expect((onay as HTMLButtonElement).disabled).toBe(true);
    const neden = document.getElementById(onay.getAttribute('aria-describedby') ?? '');
    expect(neden?.textContent).toMatch(/Zorunlu belge eksik: Test raporu/);
    cleanup();

    const s = ac([]);
    fireEvent.click(await screen.findByRole('button', { name: /^Kaynağında muayene/ }));
    fireEvent.click(within(await screen.findByRole('table', { name: 'Kaynağında muayene' })).getByText('ORN-UE-0008 · OP 20'));
    await screen.findByText(/Zorunlu belgelerin hepsi yüklendi/);
    fireEvent.change(screen.getByLabelText('Sağlam'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Red'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Muayeneyi onayla' }));
    await waitFor(() => { expect(s.yazmalar.find((y) => y.yol.endsWith('/82/onay'))?.govde).toEqual({ saglam: 8, red: 2, bekleyen: 10 }); });
  });

  it('5529: sınır muayene bekleyen adettir; bu arada başkası onayladıysa yazılmaz, açık pencere yeni bekleyeni gösterir', async () => {
    let bekleyen = 8;
    const s = ac([]);
    const asil = s.fetch.getMockImplementation()!;
    s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
      const yol = adres.replace(/^\/api/, '');
      if (yol === '/kalite-merkezi/giris/bekleyenler') return json(200, { kayitlar: [], fason: [], kaynakta: [{ ...MUAYENE, gonderilen: 13, bekleyen, eksik: [] }] });
      if (yol === '/kalite-merkezi/kaynakta-muayene/82/onay') {
        s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
        bekleyen = 3;
        return json(409, { kod: 'CAKISMA', mesaj: 'Bu arada muayene bekleyen adet değişti, şimdi 3 adet bekliyor. Onay yazılmadı; adetleri yeniden girin.' });
      }
      return asil(adres, istek);
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Kaynağında muayene/ }));
    fireEvent.click(within(await screen.findByRole('table', { name: 'Kaynağında muayene' })).getByText('ORN-UE-0008 · OP 20'));
    await screen.findByText(/Zorunlu belgelerin hepsi yüklendi/);
    fireEvent.change(screen.getByLabelText('Sağlam'), { target: { value: '5' } });
    await screen.findByText('5 sağlam, 0 red onaylanır; 3 adet bekler.');
    fireEvent.click(screen.getByRole('button', { name: 'Muayeneyi onayla' }));
    await screen.findByText(/şimdi 3 adet bekliyor/);
    expect(s.yazmalar.at(-1)?.govde).toEqual({ saglam: 5, red: 0, bekleyen: 8 });
    await screen.findByText('Toplam 5 adet, muayene bekleyen 3 adedi aşıyor.');
    expect((screen.getByRole('button', { name: 'Muayeneyi onayla' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Yapılan sekmesi fason kararlarını başlıklı ayrı tabloda gösterir; GKK yoksa boş mesajı fasonu anar', async () => {
    ac([], {}, null, { ...MUHENDIS, kullanici: { ...MUHENDIS.kullanici, islemler: [...MUHENDIS.kullanici.islemler, 'sayfa.etiket-merkezi'] } });
    fireEvent.click(await screen.findByRole('button', { name: /^Yapılan/ }));
    const tablo = await screen.findByRole('table', { name: 'Fason dönüşü kararları' });
    expect(within(tablo).getAllByText('ORN-UE-0007 · OP 30')).toHaveLength(2);
    expect(within(tablo).getByText('Red')).toBeTruthy();
    expect(within(tablo).getAllByRole('columnheader').slice(0, 2).map((h) => h.textContent?.trim())).toEqual(['Tarih', 'GKK yapan']);
    expect([huc(tablo, 'GKK yapan'), huc(tablo, 'Parça numarası'), huc(tablo, 'Müşteri'), huc(tablo, 'Tedarikçi firma')]).toEqual(['Deneme Kişi', 'ORN-P-01', '—', 'Deneme Kaplama']);
    // 5678: parçası yerinde duran kararın satırında etiketi, gitmiş olanda düğme yok.
    expect(within(tablo).getAllByRole('link').map((x) => [x.getAttribute('aria-label'), x.getAttribute('href')])).toEqual([['ORN-L-7 KAR etiketini bas', etiketMerkeziAdresi('kalite-durum', [44])]]);
    expect(screen.getByRole('heading', { name: 'Fason dönüşü kararları' })).toBeTruthy();
    expect(screen.getByText(/mal kabul GKK'sı yok; fason dönüşü kararları aşağıda/)).toBeTruthy();
    expect(screen.queryByText('Bu aralıkta yapılan GKK yok')).toBeNull();
  });
});
