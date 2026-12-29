import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { json, ornekDurum } from '../test-ortak.tsx';
import type { YazilanReworkIsi } from '#paylasilan/sozlesme/is-acma.ts';
import type { RrDurumu } from '../veri.ts';
import type { KomutCevabi, useEmirKomutu } from './komut.ts';
import { ReworkAdimi, ReworkSatirlari } from './ReworkAdimi.tsx';
import { parametreDegeri } from './ReworkFormu.tsx';
import { ReworkOnayi } from './ReworkOnayi.tsx';

// Rework adımı penceresi (1034): komutların gövdesi ve sırası. Şartnameler ve kayıtlar uydurmadır.
const durum = (): RrDurumu => ({ ...ornekDurum(), fasonFirms: [{ id: '81', code: 'F1', name: 'Deneme kaplama' }], planYerlesim: null, planMotoru: null });
const surumu = { id: 91, surumNo: 1, durum: 'yururlukte', istenenBelgeler: [], terminalNotu: null, degisiklikNotu: null, acan: null, acilma: '2030-01-01T00:00:00Z',
  yayinlayan: null, yayin: null, atiflar: [], parametreler: [
    { sira: 1, anahtar: 'tork', ad: 'Tork', tur: 'sayi', birim: 'Nm', secenekler: null, varsayilan: null, ipucu: null, zorunlu: true, adimdaDegisir: true },
    { sira: 2, anahtar: 'yontem', ad: 'Yöntem', tur: 'metin', birim: null, secenekler: null, varsayilan: null, ipucu: null, zorunlu: false, adimdaDegisir: false },
  ] };
const ozet = { id: 31, kod: 'TKR-SOK', ad: 'Tekrar sökme', kategoriId: 7, kapsam: 'ikisi', kaynak: 'atolye', musteriFirma: null, musteriBelgeNo: null, aktif: true,
  surum: 1, yururlukteSurumNo: 1, taslakSurumNo: null, kullanim: 0 };

// Yazma istekleri `cevap` ile yanıtlanır ve kaydedilir.
function sartnameliSunucu(cevap: () => Response = () => json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' })) {
  const yazilanlar: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    if (secenek?.method === 'POST') { yazilanlar.push({ yol: adres, govde: JSON.parse(String(secenek.body)) as unknown }); return cevap(); }
    if (adres.endsWith('/rota/sartnameler')) {
      return json(200, { kategoriler: [{ id: 7, kod: 'TKR', ad: 'Tekrar işleme', sira: 1 }], standartlar: [], sartnameler: [ozet, { ...ozet, id: 32, kod: 'TKR-ESKI', aktif: false }] });
    }
    if (adres.endsWith('/rota/sartnameler/31')) return json(200, { sartname: { ...ozet, surumler: [surumu] } });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yazilanlar;
}

function kur(cevaplar: KomutCevabi[], ilk: YazilanReworkIsi | null = null) {
  sartnameliSunucu();
  const calistir = vi.fn<(ad: string, govde: Record<string, unknown>, basari?: string) => Promise<KomutCevabi>>();
  for (const c of cevaplar) calistir.mockResolvedValueOnce(c);
  const komut = { calistir, mesgul: false, uyari: null, uyariKapat: () => {}, bildir: () => {} } as unknown as ReturnType<typeof useEmirKomutu>;
  const kapat = vi.fn();
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <ReworkAdimi acik kapat={kapat} durum={durum()} emir={{ id: '61', no: 'UE-0001', surum: 4 }} isEmriId={714} ilk={ilk} komut={komut} />
    </QueryClientProvider>,
  );
  return { calistir, kapat };
}
const yeniDurum = (surum: number): RrDurumu => {
  const d = durum();
  return { ...d, emirler: { ...d.emirler!, orders: d.emirler!.orders.map((o) => ({ ...o, surum })) } };
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Rework adımı penceresi', () => {
  it('şablon şartnameyi ve adını getirir; adım, sonra şartname yeni emir sürümüyle gider', async () => {
    const { calistir, kapat } = kur([{ tamam: true, sonuc: null, durum: yeniDurum(5) }, { tamam: true, sonuc: null, durum: null }]);
    fireEvent.click(await screen.findByRole('button', { name: 'TKR-SOK Tekrar sökme' }));
    expect(screen.queryByRole('button', { name: /TKR-ESKI/ })).toBeNull();
    expect((screen.getByLabelText(/^Adımın adı/) as HTMLInputElement).value).toBe('Tekrar sökme');
    fireEvent.change(screen.getByLabelText(/^Operasyon/), { target: { value: '21' } });
    fireEvent.change(screen.getByLabelText('Makine'), { target: { value: '51' } });
    fireEvent.change(screen.getByLabelText('Birim dk'), { target: { value: '3' } });
    fireEvent.change(await screen.findByLabelText(/^Tork \(Nm\)/), { target: { value: '12,5' } });
    expect(screen.queryByLabelText('Yöntem')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Adımı kaydet, plana gönder' }));
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(calistir.mock.calls[0]?.[0]).toBe('emir-rework-adimi');
    expect(calistir.mock.calls[0]?.[1]).toMatchObject({ id: '61', isEmriId: 714, ad: 'Tekrar sökme', operasyonTipiId: '21', kaynak: { tur: 'makine', id: '51' }, birimSureDk: '3', surum: 4 });
    expect(calistir.mock.calls[1]?.slice(0, 2)).toEqual(['emir-rework-sartname', { id: '61', isEmriId: 714, surum: 5, sartnameler: [{ sartnameId: 31, degerler: { tork: 12.5 } }] }]);
  });

  it('"Diğer" şartnamesiz tek komut gönderir; fasonda firma ve termin gider', async () => {
    const { calistir, kapat } = kur([{ tamam: true, sonuc: null, durum: null }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Diğer' }));
    fireEvent.change(screen.getByLabelText(/^Operasyon/), { target: { value: '21' } });
    fireEvent.change(screen.getByLabelText(/^Adımın adı/), { target: { value: 'Elle düzeltme' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fason' }));
    fireEvent.change(screen.getByLabelText('Firma'), { target: { value: '81' } });
    fireEvent.change(screen.getByLabelText('Termin gün'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adımı kaydet, plana gönder' }));
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(calistir).toHaveBeenCalledTimes(1);
    expect(calistir.mock.calls[0]?.[1]).toMatchObject({ ad: 'Elle düzeltme', kaynak: { tur: 'fason', id: '81' }, terminGun: '10' });
  });

  it('şartname yazılamazsa pencere açık kalır; yeniden denemede adım ikinci kez gönderilmez', async () => {
    const { calistir, kapat } = kur([
      { tamam: true, sonuc: null, durum: yeniDurum(5) }, { tamam: false, sonuc: null, durum: null }, { tamam: true, sonuc: null, durum: null },
    ]);
    fireEvent.click(await screen.findByRole('button', { name: 'TKR-SOK Tekrar sökme' }));
    fireEvent.change(screen.getByLabelText(/^Operasyon/), { target: { value: '21' } });
    fireEvent.change(await screen.findByLabelText(/^Tork \(Nm\)/), { target: { value: '12' } });
    const gonder = screen.getByRole('button', { name: 'Adımı kaydet, plana gönder' });
    fireEvent.click(gonder);
    await waitFor(() => { expect(calistir).toHaveBeenCalledTimes(2); });
    expect(kapat).not.toHaveBeenCalled();
    fireEvent.click(gonder);
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(calistir.mock.calls.map((c) => c[0])).toEqual(['emir-rework-adimi', 'emir-rework-sartname', 'emir-rework-sartname']);
  });

  it('işi yazılmış, makinesi seçilmemiş adım dolu açılır; yalnız makine seçilip kaydedilir', async () => {
    const { calistir } = kur([{ tamam: true, sonuc: null, durum: yeniDurum(5) }], { ad: 'ORN çapak alma', operasyonTipiId: 21, ayarSuresiDk: null, birimSureDk: '2.50', aciklama: 'Çapı düşür' });
    expect(await screen.findByDisplayValue('ORN çapak alma')).toBeTruthy();
    expect([(screen.getByLabelText(/^Operasyon/) as HTMLSelectElement).value, (screen.getByLabelText('Birim dk') as HTMLInputElement).value]).toEqual(['21', '2,5']);
    fireEvent.click(screen.getByRole('button', { name: 'Adımı kaydet, plana gönder' }));
    await waitFor(() => { expect(calistir).toHaveBeenCalled(); });
    expect(calistir.mock.calls[0]?.[1]).toMatchObject({ ad: 'ORN çapak alma', operasyonTipiId: '21', birimSureDk: '2.5', aciklama: 'Çapı düşür' });
  });

  it('operasyonsuz ve okunamayan sayı gönderilmez, hata alanın yanında yazar', async () => {
    const { calistir } = kur([]);
    fireEvent.click(await screen.findByRole('button', { name: 'TKR-SOK Tekrar sökme' }));
    fireEvent.change(await screen.findByLabelText(/^Tork \(Nm\)/), { target: { value: 'on iki' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adımı kaydet, plana gönder' }));
    expect((await screen.findAllByRole('alert')).map((a) => a.textContent)).toEqual(['Operasyonu seçin.', 'Sayı olarak girin.']);
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByLabelText(/^Operasyon/)); });
    expect(calistir).not.toHaveBeenCalled();
  });
});

describe('5453 rework önerisinin onayı', () => {
  const EMIR: BekleyenIs['emir'] = { id: 1, emirNo: 'ORN-1', parcaNo: 'ORN-001', parcaAd: 'Deneme mil', adet: 20, bitti: false };
  const ONERI: ReworkOnerisi = {
    id: 40, hataliKaydiId: 5, surum: 3, durum: 'bekliyor', ciddiyet: 'Minör', not: null, sartnameId: null, operasyonTipiId: 21, aciklama: 'Çapı düşür',
    oneren: { id: 3, ad: 'Deneme Kalite' }, onerildi: '2030-01-02T07:00:00Z', onayaDustu: '2030-01-02T07:00:00Z', kapanis: null,
  };
  const REWORK = {
    hataliKaydiId: 5, opNo: 10, opAd: 'Tornalama', neden: 'Ölçü dışı', aciklama: 'Çap büyük', oncekiGeriVerme: null, hedefEmir: { id: 9, emirNo: 'ORN-1/1', surum: 2 }, reworkIsEmriId: 91,
  };
  const oneriKur = (oneri: Partial<ReworkOnerisi> = {}, is: Partial<BekleyenIs> = {}, cevap: () => Response = () => json(200, { oneri: null, hedefEmir: { id: 9, emirNo: 'ORN-1/1' }, isYazildi: true, uyari: null })) => {
    const rework = { ...REWORK, oneri: { ...ONERI, ...oneri } };
    const temel: BekleyenIs = { tur: 'oneri', emir: EMIR, adet: 2, rework, telafi: null, kisi: 'Deneme Kalite', bekliyor: '2030-01-02T07:00:00Z', gecikti: false, musteriTermini: null, ...is };
    const istekler = sartnameliSunucu(cevap);
    const kapat = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <BildirimSaglayici><ReworkOnayi is={temel} rework={rework} oneri={rework.oneri} durum={durum()} kapat={kapat} /></BildirimSaglayici>
      </QueryClientProvider>,
    );
    return { istekler, kapat };
  };
  const onayla = () => { fireEvent.click(screen.getByRole('button', { name: 'Onayla ve aç' })); };

  it('öneriyle dolu gelir; karar, adım ve şartname önerinin sürümüyle tek istekte gider', async () => {
    const { istekler, kapat } = oneriKur({ sartnameId: 31 });
    expect(await screen.findByDisplayValue('Tekrar sökme')).toBeTruthy();
    expect((screen.getByLabelText(/^Operasyon/) as HTMLSelectElement).value).toBe('21');
    expect((screen.getByLabelText('Açıklama') as HTMLInputElement).value).toBe('Çapı düşür');
    for (const yazi of ['2 adet, Ölçü dışı', 'OP 10 Tornalama', 'Çap büyük']) expect(screen.getByText(yazi)).toBeTruthy();
    fireEvent.change(await screen.findByLabelText(/^Tork \(Nm\)/), { target: { value: '12,5' } });
    fireEvent.change(screen.getByLabelText('Birim dk'), { target: { value: '2,5' } });
    onayla();
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(istekler).toEqual([{ yol: '/api/rework-onerileri/40/onayla', govde: {
      surum: 3, sartnameler: [{ sartnameId: 31, degerler: { tork: 12.5 } }],
      adim: { ad: 'Tekrar sökme', operasyonTipiId: 21, kaynak: null, ayarSuresiDk: null, birimSureDk: '2.5', terminGun: null, aciklama: 'Çapı düşür' },
    } }]);
  });

  it('operasyon önerilmediyse seçilmeden gönderilmez, hata alanın yanındadır', async () => {
    const { istekler } = oneriKur({ operasyonTipiId: null, aciklama: null });
    expect(await screen.findByText('Operasyonu planlama seçsin')).toBeTruthy();
    onayla();
    expect((await screen.findByRole('alert')).textContent).toBe('Operasyonu seçin.');
    await waitFor(() => { expect(document.activeElement).toBe(screen.getByLabelText(/^Operasyon/)); });
    expect(istekler).toEqual([]);
  });

  it('K30: yürürlükten kalkan şablon seçili gelmez, söylenir; başka seçim yapılmadan onaylanmaz', async () => {
    const { istekler, kapat } = oneriKur({ sartnameId: 32 });
    expect(await screen.findByText(/şablonu artık yürürlükte değil/)).toBeTruthy();
    onayla();
    expect((await screen.findByRole('alert')).textContent).toContain('Şablonu seçin.');
    expect(istekler).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Diğer' }));
    onayla();
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(istekler[0]?.govde).toMatchObject({ sartnameler: [], adim: { operasyonTipiId: 21 } });
  });

  it('geri verirken imleç nedene gider, nedensiz gönderilmez; vazgeçince yazılan durur', async () => {
    const { istekler, kapat } = oneriKur({}, { emir: { ...EMIR, bitti: true } });
    expect(await screen.findByText('Bitti; bu 2 adet beklenir')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaliteye geri ver' }));
    const neden = screen.getByLabelText(/^Geri verme nedeni/);
    await waitFor(() => { expect(document.activeElement).toBe(neden); });
    fireEvent.click(screen.getByRole('button', { name: 'Geri ver' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Nedenini yazın.');
    fireEvent.change(neden, { target: { value: 'Ölçü yazılmamış' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kaliteye geri ver' }));
    expect((screen.getByLabelText(/^Geri verme nedeni/) as HTMLTextAreaElement).value).toBe('Ölçü yazılmamış');
    fireEvent.click(screen.getByRole('button', { name: 'Geri ver' }));
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(istekler).toEqual([{ yol: '/api/rework-onerileri/40/geri-ver', govde: { surum: 3, neden: 'Ölçü yazılmamış' } }]);
  });

  it('K28: karar gelmeden başlamış adımda iş açıldı denmez, işin işlenmediği söylenir', async () => {
    const uyari = 'Rework adımı kalite kararından önce başlamış; burada yazdığınız iş adıma işlenmedi.';
    const { kapat } = oneriKur({}, {}, () => json(200, { oneri: null, hedefEmir: { id: 9, emirNo: 'ORN-1/1' }, isYazildi: false, uyari }));
    await screen.findByRole('button', { name: 'Onayla ve aç' });
    onayla();
    expect(await screen.findByText('ORN-1/1: 2 adet için rework kararı verildi.')).toBeTruthy();
    expect(screen.getByText(uyari)).toBeTruthy();
    expect(kapat).toHaveBeenCalled();
  });

  it('K31: kalite öneriyi değiştirdiyse pencere açık kalır ve ileti yazar', async () => {
    const { kapat } = oneriKur({}, {}, () => json(409, { kod: 'CAKISMA', mesaj: 'Öneri değişti; yeni hâlini görmek için pencereyi kapatıp yeniden açın.' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla ve aç' }));
    expect((await screen.findByText(/Öneri değişti/)).closest('[role="alert"]')).toBeTruthy();
    expect(kapat).not.toHaveBeenCalled();
  });
});

describe('Emir ayrıntısındaki hatalı parça satırı', () => {
  const kayit = (id: number, ek: Record<string, unknown>) => ({
    id, uretimEmri: { id: 60, emirNo: 'UE-0000', parcaNo: 'P-1', parcaAd: 'Deneme' }, isEmri: { id: 700, opNo: 20, ad: 'Frezeleme' },
    hedefEmir: { id: 61, emirNo: 'UE-0001' }, kaliteIsEmriId: 713, reworkIsEmriId: 714, hurdaNedeni: { id: 1, kod: 'OLC', ad: 'Ölçü dışı' }, adet: 2,
    aciklama: null, kisi: { id: 1, ad: null }, zaman: '2030-01-01T00:00:00Z', karar: 'rework', kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, ...ek,
  });
  it('yalnız bu emirdeki rework kararı satır olur; düğme pencereyi o rework adımıyla açar', async () => {
    const adresler: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      adresler.push(adres);
      if (adres.includes('/hatali-parcalar')) {
        return json(200, { kayitlar: [kayit(1, {}), kayit(2, { karar: null, reworkIsEmriId: null }), kayit(3, { hedefEmir: { id: 99, emirNo: 'UE-0099' } })] });
      }
      return json(200, { kategoriler: [], standartlar: [], sartnameler: [] });
    }));
    const komut = { calistir: vi.fn(), mesgul: false } as unknown as ReturnType<typeof useEmirKomutu>;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ReworkSatirlari durum={durum()} emir={{ id: '61', kayitNo: 61, no: 'UE-0001', surum: 4 }} komut={komut} />
      </QueryClientProvider>,
    );
    const dugmeler = await screen.findAllByRole('button', { name: 'Rework adımını doldur' });
    expect(dugmeler).toHaveLength(1);
    expect(adresler.some((a) => a.endsWith('/hatali-parcalar?emirId=61'))).toBe(true);
    fireEvent.click(dugmeler[0]!);
    expect(await screen.findByRole('dialog', { name: 'UE-0001 rework adımı' })).toBeTruthy();
  });
});

describe('Şartname alanının değeri', () => {
  it('boş alan null; aralık iki sayıdır; yarım aralık okunamaz', () => {
    expect(parametreDegeri({ tur: 'sayi' }, '')).toBeNull();
    expect(parametreDegeri({ tur: 'sayi' }, undefined)).toBeNull();
    expect(parametreDegeri({ tur: 'aralik' }, '1|2,5')).toEqual([1, 2.5]);
    expect(parametreDegeri({ tur: 'aralik' }, '|')).toBeNull();
    expect(parametreDegeri({ tur: 'aralik' }, '1|')).toBeUndefined();
    expect(parametreDegeri({ tur: 'evet' }, false)).toBe(false);
    expect(parametreDegeri({ tur: 'coklu' }, [])).toBeNull();
    expect(parametreDegeri({ tur: 'metin' }, ' a ')).toBe('a');
  });
});
