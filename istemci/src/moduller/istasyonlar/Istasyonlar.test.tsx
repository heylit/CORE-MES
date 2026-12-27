import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type {
  IstasyonKisileriCevabi, KisiIsMerkezleriCevabi, OperasyonTipleriCevabi,
} from '#paylasilan/sozlesme/istasyonlar.ts';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { IstasyonSecimi, TANIMSIZ_ISTASYON } from './IstasyonSecimi.tsx';
import { Istasyonlar } from './Istasyonlar.tsx';
import {
  YONETICI, OKUYUCU, ISTASYON_KISILERI, YETKINLIKLER, sunucuKur, goster, POSTLAR, seciciSec,
} from './test-ortak.tsx';
import { kodDizisi } from './tesis.ts';

// Excel dosyasını okuyan pencerenin kendi testi ortaktadır; burada yalnız bölümün yazma işlevi çağrılır.
vi.mock('../../ortak/excel/ExcelPenceresi.tsx', () => ({
  ExcelPenceresi: ({ yaz }: { yaz: (satirlar: [], kimlik: string) => Promise<unknown> }) => <button type="button" onClick={() => { void yaz([], 'k'); }}>Dosyayı yaz</button>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('istasyon seçimi', () => {
  it('istasyonlar iş merkezine göre gruplu gelir; seçim kimliği döner', async () => {
    sunucuKur(OKUYUCU);
    const secilen: (number | null)[] = [];
    goster(<IstasyonSecimi deger={null} degistir={(id) => secilen.push(id)} />);
    const kutu = await screen.findByLabelText('İstasyon');
    await waitFor(() => { expect(document.querySelector('optgroup')).not.toBeNull(); });
    expect(document.querySelector('optgroup')?.getAttribute('label')).toBe('TORNA - Torna Hattı');
    fireEvent.change(kutu, { target: { value: '10' } });
    expect(secilen).toEqual([10]);
  });

  it('işte istasyon tanımsızsa "Tanımsız istasyon" gösterilir', async () => {
    sunucuKur(OKUYUCU);
    goster(<IstasyonSecimi deger={null} degistir={() => undefined} tanimsizGoster />);
    await waitFor(() => { expect(document.querySelector('optgroup')).not.toBeNull(); });
    expect(screen.getByRole('option', { name: TANIMSIZ_ISTASYON })).toBeTruthy();
  });
});

describe('operasyon tipleri bölümü (IS13)', () => {
  const TIPLER = {
    operasyonTipleri: [
      {
        id: 1, kod: 'TRN', ad: 'Torna (CNC)', grup: 'TAL', aktif: true, surum: 3,
        kisaltma: 'TOR', varsayilanAyarDk: '30.00', varsayilanBirimDk: '2.5000', varsayilanIstasyonId: 10,
      },
      {
        id: 2, kod: 'ESK', ad: 'Eski İşlem', grup: 'KAL', aktif: false, surum: 1,
        kisaltma: null, varsayilanAyarDk: null, varsayilanBirimDk: null, varsayilanIstasyonId: null,
      },
    ],
  } satisfies OperasyonTipleriCevabi;
  const ek = { '/operasyon-tipleri?pasifler=true': TIPLER };

  it('liste kod, ad, grup adı ve durumla gelir; yazma yetkisi yoksa ekleme yok, satır açılmaz', async () => {
    sunucuKur(OKUYUCU, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    const tablo = await screen.findByRole('table', { name: 'Operasyon tipleri' });
    expect(within(tablo).getByText('Talaşlı imalat')).toBeTruthy();
    expect(within(tablo).getByText('Kalite kontrol')).toBeTruthy();
    expect(within(tablo).getByText('Pasif')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni operasyon tipi' })).toBeNull();
    expect(document.querySelector('.tc-tablo-secilir')).toBeNull();
  });

  it('yeni tip kod, ad ve grupla gönderilir', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni operasyon tipi' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: 'tsl' } });
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Taşlama' } });
    fireEvent.change(within(pencere).getByLabelText(/Grup/), { target: { value: 'YZY' } });
    // Varsayılanlar boş bırakılabilir; doldurulanlar gider, boş süre null gider.
    // Kısaltma alanı yok (kod zaten kısaltmadır); gövdede de gitmez.
    expect(within(pencere).queryByLabelText(/Kısaltma/)).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/Varsayılan hazırlık/), { target: { value: '12,5' } });
    await waitFor(() => { expect(within(pencere).getByRole('option', { name: 'T-01 - Torna Bir' })).toBeTruthy(); });
    expect(within(pencere).queryByRole('option', { name: /K-01/ })).toBeNull();
    fireEvent.change(within(pencere).getByLabelText('Varsayılan istasyon'), { target: { value: '10' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
      yontem: 'POST',
      yol: '/operasyon-tipleri',
      govde: {
        kod: 'tsl', ad: 'Taşlama', grup: 'YZY', aktif: true,
        varsayilanAyarDk: '12.5', varsayilanBirimDk: null, varsayilanIstasyonId: 10,
      },
    });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).not.toHaveProperty('kisaltma');
  });

  it('düzenleme değişmeyen kodu göndermez, gövdeyi okunan sürümle gönderir; pasife alma aktif alanıyla gider; sil düğmesi yok', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    fireEvent.click(await screen.findByText('Torna (CNC)'));
    const pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByLabelText(/Kod/) as HTMLInputElement).disabled).toBe(false);
    expect(within(pencere).queryByRole('button', { name: 'Sil' })).toBeNull();
    fireEvent.click(within(pencere).getByLabelText('Aktif'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({
      yontem: 'POST',
      yol: '/operasyon-tipleri/1/guncelle',
      govde: {
        ad: 'Torna (CNC)', grup: 'TAL', aktif: false, surum: 3,
        varsayilanAyarDk: '30.00', varsayilanBirimDk: '2.5000', varsayilanIstasyonId: 10,
      },
    });
    // Gönderilmeyen kısaltma sunucuda değişmez: girilmiş değer silinmez.
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).not.toHaveProperty('kisaltma');
    // 3708: talaşlı tipte zorunlu belge alanı yoktur ve gönderilmez (sunucudaki liste değişmez).
    expect(within(pencere).queryByLabelText(/Zorunlu belgeler/)).toBeNull();
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).not.toHaveProperty('zorunluBelgeler');
  });

  it('3708: kalite tipinde zorunlu belgeler satır satır girilir ve liste olarak gider; 10 addan fazlası alanın altında yazılır, gönderilmez', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    fireEvent.click(await screen.findByText('Eski İşlem'));
    const pencere = await screen.findByRole('dialog');
    const alan = within(pencere).getByLabelText(/Zorunlu belgeler/);
    expect(alan.tagName).toBe('TEXTAREA');
    fireEvent.change(alan, { target: { value: Array.from({ length: 11 }, (_, i) => `Belge ${String(i + 1)}`).join('\n') } });
    expect(within(pencere).getByText('Zorunlu belgeler: en çok 10 ad (11 yazıldı).')).toBeTruthy();
    expect(alan.getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(alan, { target: { value: 'Malzeme sertifikası\n Test raporu \n\nTest raporu' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ zorunluBelgeler: ['Malzeme sertifikası', 'Test raporu'], surum: 1 });
  });
});

describe('operasyon tipleri eklentileri (#544)', () => {
  const tip = (id: number, kod: string, ad: string, grup: OperasyonTipleriCevabi['operasyonTipleri'][number]['grup'], aktif = true) => ({
    id, kod, ad, grup, aktif, surum: 2, kisaltma: kod.slice(0, 3), varsayilanAyarDk: '10.00', varsayilanBirimDk: '1.5000', varsayilanIstasyonId: null,
  });
  const TIPLER = {
    operasyonTipleri: [tip(1, 'TRN', 'Torna', 'TAL'), tip(2, 'FRZ', 'Freze', 'TAL'), tip(3, 'OLC', 'Ölçüm', 'KAL'), tip(4, 'ESK', 'Eski İşlem', 'KAL', false)],
  } satisfies OperasyonTipleriCevabi;
  // Rota yalnız aktif tipleri ve kullanımını verir: pasif tipin kullanımı bilinmez.
  const ROTA = { operasyonTipleri: [{ id: 1, kullanim: 4 }, { id: 2, kullanim: 0 }, { id: 3, kullanim: 0 }] };
  const ek = { '/operasyon-tipleri?pasifler=true': TIPLER, '/rota/secenekler': ROTA };
  const satirlar = () => within(screen.getByRole('table', { name: 'Operasyon tipleri' })).getAllByRole('row').slice(1).map((r) => r.textContent);

  it('arama kod, ad ve kısaltmada büyük-küçük harf gözetmeden, grup süzgeciyle birlikte süzer; uyan yoksa ileti çıkar', async () => {
    sunucuKur(OKUYUCU, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await screen.findByText('Torna');
    expect(satirlar()).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'ölç' } });
    expect(satirlar()).toEqual([expect.stringContaining('Ölçüm')]);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Grup'), { target: { value: 'KAL' } });
    expect(satirlar()).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'trn' } });
    expect(screen.getByText('Aramaya uyan operasyon tipi yok.')).toBeTruthy();
  });

  it('rotadaki kullanım adım sayısıyla gösterilir; bilinmeyen kullanım sıfır değil "Bilinmiyor" yazılır; rota okunamazsa hepsi bilinmiyor', async () => {
    sunucuKur(OKUYUCU, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await waitFor(() => { expect(screen.getByText('4 adım')).toBeTruthy(); });
    expect(satirlar().find((r) => r?.includes('Eski İşlem'))).toContain('Bilinmiyor');
    cleanup();
    sunucuKur(OKUYUCU, { '/operasyon-tipleri?pasifler=true': TIPLER });
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await screen.findByText('Torna');
    expect(screen.queryByText(/adım$/)).toBeNull();
  });

  it('CSV görünen satırları aktarır: noktalı virgül, ondalık virgül, kullanım ve durum', async () => {
    sunucuKur(OKUYUCU, ek);
    let blob: Blob | undefined;
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: (b: Blob) => { blob = b; return 'blob:deneme'; }, revokeObjectURL: () => {} }));
    const indirme = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await waitFor(() => { expect(screen.getByText('4 adım')).toBeTruthy(); });
    fireEvent.change(screen.getByLabelText('Grup'), { target: { value: 'TAL' } });
    fireEvent.click(screen.getByRole('button', { name: 'CSV indir' }));
    expect(indirme).toHaveBeenCalledOnce();
    indirme.mockRestore();
    // BOM Excel'in Türkçe açması içindir; metin okuyucu onu yuttuğundan baytlar ham çözülür.
    const baytlar = await new Promise<ArrayBuffer>((coz) => { const o = new FileReader(); o.onload = () => coz(o.result as ArrayBuffer); o.readAsArrayBuffer(blob as Blob); });
    const metin = new TextDecoder('utf-8', { ignoreBOM: true }).decode(baytlar);
    expect(metin?.split('\r\n')).toEqual([
      '\uFEFF"Kod";"Ad";"Grup";"Hazırlık dk";"Birim dk";"Rotada kullanım (adım)";"Durum"',
      '"TRN";"Torna";"Talaşlı imalat";"10";"1,5";"4";"Aktif"',
      '"FRZ";"Freze";"Talaşlı imalat";"10";"1,5";"0";"Aktif"',
    ]);
  });

  it('satır içi durum düğmesi yalnız aktif ve sürümü gönderir, pencere açmaz; okuyucuda düğme yoktur', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    fireEvent.click(await screen.findByRole('button', { name: 'FRZ pasife al' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toEqual({ yontem: 'POST', yol: '/operasyon-tipleri/2/guncelle', govde: { ad: 'Freze', grup: 'TAL', aktif: false, surum: 2 } });
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await screen.findByText('Torna');
    expect(screen.queryByRole('button', { name: /pasife al|aktif yap/ })).toBeNull();
  });

  it('rotada kullanılan tipin kodu kilitlidir; kullanılmayanın değişen kodu gider; sunucunun kilit iletisi gösterilir', async () => {
    const cagrilar = sunucuKur(YONETICI, ek);
    goster(<Istasyonlar />, '/istasyonlar/operasyon-tipleri');
    await waitFor(() => { expect(screen.getByText('4 adım')).toBeTruthy(); });
    fireEvent.click(screen.getByText('Torna'));
    let pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByLabelText(/Kod/) as HTMLInputElement).disabled).toBe(true);
    expect(within(pencere).getByText('Rotada kullanıldığı için kod değiştirilemez.')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));

    const ileti = 'Bu operasyon rotada ya da iş emrinde kullanıldığı için kodu değiştirilemez.';
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/operasyon-tipleri/2/guncelle')
      ? (cagrilar.push({ yontem: 'POST', yol: '/operasyon-tipleri/2/guncelle', govde: JSON.parse(String(secenek?.body)) }),
        Promise.resolve(new Response(JSON.stringify({ hata: { kod: 'CAKISMA', mesaj: ileti }, kod: 'CAKISMA', mesaj: ileti }), { status: 409 })))
      : ortak!(adres, secenek)));
    fireEvent.click(screen.getByText('Freze'));
    pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: 'frz2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(within(pencere).getByText(ileti)).toBeTruthy(); });
    expect(cagrilar.find((c) => c.yol === '/operasyon-tipleri/2/guncelle')?.govde).toMatchObject({ kod: 'frz2', surum: 2 });
  });
});

describe('bölüm adresleri (#1109)', () => {
  it('bilinmeyen ya da yinelenen bölüm adresi açılmaz, iletiyle reddedilir', async () => {
    const cagrilar = sunucuKur(YONETICI);
    for (const adres of ['/istasyonlar/olmayan', '/istasyonlar/istasyonlar', '/istasyonlar/constructor', '/istasyonlar/genel']) {
      goster(<Istasyonlar />, adres);
      expect((await screen.findByRole('alert')).textContent).toBe('İstasyonlarda böyle bir bölüm yok.');
      cleanup();
    }
    expect(cagrilar.filter((c) => c.yol !== '/oturum' && !c.yol.startsWith('/is-merkezleri') && !c.yol.startsWith('/istasyon')
      && !c.yol.startsWith('/makine') && !c.yol.startsWith('/ekip') && !c.yol.startsWith('/kisi') && c.yol !== '/vardiya-takvimi')).toEqual([]);
    expect(POSTLAR(cagrilar)).toEqual([]);
  });

  it('eski ekipler ve kişi kısıtları adresi Personel bölümünü açar', async () => {
    sunucuKur(YONETICI);
    for (const adres of ['/istasyonlar/ekipler', '/istasyonlar/kisi-kisitlari']) {
      goster(<Istasyonlar />, adres);
      expect(await screen.findByRole('region', { name: 'Personel' })).toBeTruthy();
      cleanup();
    }
  });
});

describe('kod dizisi (#1296)', () => {
  it('kodDizisi son sayıyı basamağını koruyarak artırır; sayısız koda sıra ekler; 24 karakteri aşan ya da geçersiz adet üretmez', () => {
    expect(kodDizisi('cnc-08', 3)).toEqual(['CNC-08', 'CNC-09', 'CNC-10']);
    expect(kodDizisi('TORNA', 2)).toEqual(['TORNA-1', 'TORNA-2']);
    expect(kodDizisi('A'.repeat(23) + '9', 2)).toBeNull();
    expect(kodDizisi('CNC-01', 0)).toBeNull();
    expect(kodDizisi(' ', 2)).toBeNull();
  });
});

describe('personel bölümü (#1109, IS25)', () => {
  const KISI_YAZAN: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'ik.personel-yaz'] };
  const kisitlar = {
    '/kisi-is-merkezleri/5': { isMerkeziIdleri: [] } satisfies KisiIsMerkezleriCevabi,
    '/kisi-is-merkezleri/7': { isMerkeziIdleri: [1] } satisfies KisiIsMerkezleriCevabi,
  };
  const kart = (ad: string) => screen.findByRole('article', { name: ad });

  it('kişiler iş merkezine göre gruplu, atama ve yetkinlik kartta; okuyucu yalnız görür, kişi listesi istenmez', async () => {
    const cagrilar = sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const grup = await screen.findByRole('region', { name: 'TORNA Torna Hattı' });
    const usta = within(grup).getByRole('article', { name: 'Deneme Usta' });
    expect(usta.textContent).toContain('T-01 istasyonu %40');
    // Yalnız ileri tarihli ataması olan kişi bugün bir iş merkezinde sayılmaz.
    const atanmamis = screen.getByRole('region', { name: 'İş merkezi atanmamış' });
    expect(within(atanmamis).getByRole('article', { name: 'Deneme Yeni' }).textContent).toContain('T-01 istasyonu %20 (başlayacak)');
    expect(within(within(usta).getByRole('group', { name: 'Deneme Usta yetkinliği' })).getByText('T-01')).toBeTruthy();
    expect(within(usta).queryByRole('button', { name: /yetkinliğini kaldır/ })).toBeNull();
    expect(within(usta).queryByRole('button', { name: 'Deneme Usta için yetkinlik ekle' })).toBeNull();
    expect(within(usta).queryByRole('button', { name: /atamasını kaldır/ })).toBeNull();
    expect(within(usta).queryByLabelText('Deneme Usta için atanacak yer')).toBeNull();
    expect(within(usta).queryByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' })).toBeNull();
    expect(screen.queryByRole('article', { name: 'Deneme Ayrılan' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Kişi' })).toBeNull();
    expect(cagrilar.map((c) => c.yol)).not.toContain('/kisi-secenekleri');
    expect(cagrilar.some((c) => c.yol.startsWith('/kisi-is-merkezleri'))).toBe(false);
    fireEvent.change(screen.getByLabelText('Kişi ara'), { target: { value: 'yeni' } });
    expect(screen.queryByRole('article', { name: 'Deneme Usta' })).toBeNull();
  });

  it('amir (252 a) başkasının iş merkezi kısıtını karttan değiştirir; kendi kısıtını görür ama değiştiremez (245 a)', async () => {
    const AMIR: Kullanici = { id: 7, ad: 'Deneme Yeni', islemler: ['sayfa.istasyonlar', 'arkon.amir'] };
    const cagrilar = sunucuKur(AMIR, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    const baskasi = within(usta).getByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' });
    await waitFor(() => { expect((within(baskasi).getByRole('button', { name: 'TORNA Torna Hattı' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(within(baskasi).getByRole('button', { name: 'TORNA Torna Hattı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toEqual([{ yontem: 'POST', yol: '/kisi-is-merkezleri/5/belirle', govde: { isMerkeziIdleri: [1] } }]); });
    const kendi = within(await kart('Deneme Yeni')).getByRole('group', { name: 'Deneme Yeni iş merkezi kısıtı' });
    await waitFor(() => { expect(within(kendi).getByRole('button', { name: 'TORNA Torna Hattı' }).getAttribute('aria-pressed')).toBe('true'); });
    expect((within(kendi).getByRole('button', { name: 'TORNA Torna Hattı' }) as HTMLButtonElement).disabled).toBe(true);
    // Amir atama ve yetkinlik yazamaz: yalnız kısıt açılır.
    expect(within(usta).queryByRole('button', { name: 'Ata' })).toBeNull();
  });

  it('yazan kişiyi atar, önizlemeli onayla çıkarır, yetkinliğini ve iş merkezi kısıtını karttan değiştirir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    const bos = () => waitFor(() => { expect((within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' }) as HTMLButtonElement).disabled).toBe(false); });
    await bos();
    // Pasif iş merkezi kısıt seçeneği olarak sunulmaz.
    const kisit = within(usta).getByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' });
    expect(within(kisit).queryByRole('button', { name: 'ESKI Eski Hat' })).toBeNull();
    await seciciSec('Deneme Usta için atanacak yer', /Makine M-02/, usta);
    fireEvent.change(within(usta).getByLabelText('Deneme Usta iş payı (%)'), { target: { value: '30' } });
    fireEvent.click(within(usta).getByRole('button', { name: 'Ata' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/21/kisiler/ata', govde: { kisiId: 5, yuzde: '30' } });
    await bos();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/belirle', govde: { istasyonIdleri: [] } });
    await bos();
    fireEvent.click(within(kisit).getByRole('button', { name: 'TORNA Torna Hattı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(3); });
    expect(POSTLAR(cagrilar)[2]).toEqual({ yontem: 'POST', yol: '/kisi-is-merkezleri/5/belirle', govde: { isMerkeziIdleri: [1] } });
    await bos();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 istasyonu atamasını kaldır' }));
    const onay = await screen.findByRole('dialog', { name: 'Deneme Usta: T-01 istasyonu çıkarılsın mı?' });
    expect(await within(onay).findByText('İleri tarihli planlı atama yok.')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Çıkar' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(4); });
    expect(POSTLAR(cagrilar)[3]).toEqual({ yontem: 'POST', yol: '/istasyonlar/10/kisiler/5/cikar', govde: {} });
    expect(cagrilar.some((c) => c.yol === '/atama-iptalleri?tur=istasyon&hedefId=10&kisiId=5')).toBe(true);
  });

  // 3616: atama listesi yalnız kişinin geçerli yetkinliği olan istasyon ve makineleri sunar; yetkinlik yoksa yönlendirme yazar.
  it('3616: atama seçicisi yalnız yetkin istasyon ve makineyi listeler; yetkinliksiz ve istasyonsuz makine yok', async () => {
    sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    await waitFor(() => { expect(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' })).toBeTruthy(); });
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta için atanacak yer' }));
    const secenekler = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(secenekler.some((t) => /İstasyon T-01/.test(t))).toBe(true);
    expect(secenekler.some((t) => /Makine M-02/.test(t))).toBe(true);
    expect(secenekler.some((t) => /^Makine M-01/.test(t))).toBe(false);
    expect(secenekler.some((t) => /^İstasyon K-01/.test(t))).toBe(false);
  });

  it('3616: yetkinliği süresi dolmuş ya da hiç olmayan kişiye istasyon ve makine sunulmaz, önce yetkinlik ekleyin denir', async () => {
    const dolmus = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayrintilar: [{ ...YETKINLIKLER.yetkinlikler[0]!.ayrintilar[0]!, gecerlilikBitis: '2020-01-31', gecerli: false, surum: 3 }] }] };
    sunucuKur(YONETICI, { ...kisitlar, ...{ '/kisi-yetkinlikleri': dolmus } });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    expect(await within(usta).findByText(/Atamak için önce yetkinlik ekleyin/)).toBeTruthy();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta için atanacak yer' }));
    const secenekler = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(secenekler.some((t) => /İstasyon T-01|Makine M-02/.test(t))).toBe(false);
  });

  it('3616: ?kisi=<id> adresi Personel bölümünü o kişiyle açar', async () => {
    sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel?kisi=5');
    expect(await screen.findByRole('article', { name: 'Deneme Usta' })).toBeTruthy();
    expect((screen.getByLabelText('Kişi ara') as HTMLInputElement).value).toBe('Deneme Usta');
  });

  it('563 c, 563 2 a: yetkin olunan istasyonun makinesi karttan eklenir ve kaldırılır; aynı anda en çok tezgâh seçilir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const makineli = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, makineIdleri: [21], enCok: 2 }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(makineli), { status: 200 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    const grup = await within(usta).findByRole('group', { name: 'Deneme Usta makine yetkinliği' });
    expect(within(grup).getByText('M-02')).toBeTruthy();
    // İstasyonsuz M-01 seçenek değildir; M-02 zaten seçili, eklenecek makine kalmaz.
    expect(within(usta).queryByRole('button', { name: 'Deneme Usta için makine ekle' })).toBeNull();
    const sinir = within(usta).getByLabelText('Deneme Usta aynı anda en çok tezgâh') as HTMLSelectElement;
    await waitFor(() => { expect(sinir.disabled).toBe(false); });
    expect(sinir.value).toBe('2');
    fireEvent.change(sinir, { target: { value: '3' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/tezgah-siniri', govde: { enCok: 3 } });
    const kaldir = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 makine yetkinliğini kaldır' }) as HTMLButtonElement;
    await waitFor(() => { expect(kaldir.disabled).toBe(false); });
    fireEvent.click(kaldir);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/makineler/belirle', govde: { makineIdleri: [] } });
  });

  it('563 c: makinesi seçilmemiş kişide yetkin istasyonun makinesi eklenebilir; istasyon yetkinliği olmayan kişide satır görünmez', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    expect(await within(usta).findByText('Makine seçilmemiş: plan istasyon yetkinliğine bakar')).toBeTruthy();
    await seciciSec('Deneme Usta için makine ekle', /M-02/, usta);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/makineler/belirle', govde: { makineIdleri: [21] } });
    expect(within(await kart('Deneme Yeni')).queryByRole('group', { name: 'Deneme Yeni makine yetkinliği' })).toBeNull();
  });

  it('1303 a: ayar yetkinliği makine ya da istasyonun bütün makineleriyle eklenir; çalışma yetkinliği olmayan kişide de satır vardır', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    expect(await within(usta).findByText('Ayar yetkinliği girilmemiş')).toBeTruthy();
    await seciciSec('Deneme Usta için ayar yetkinliği ekle', /bütün makineleri/, usta);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/belirle', govde: { makineIdleri: [], istasyonIdleri: [10] } });
    expect(within(await kart('Deneme Yeni')).getByRole('group', { name: 'Deneme Yeni ayar yetkinliği' })).toBeTruthy();
  });

  it('1303 a: ayar yetkinliğinin bitişi ve dayanağı çipten girilir, çip kaldırılır', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const ayarli = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayar: [{ makineId: 21, verenKisiId: 1, verilme: '2026-10-01T07:30:00Z', gecerlilikBitis: '2020-01-31', dayanak: null, gecerli: false, surum: 2 }] }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(ayarli), { status: 200 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    const grup = await within(usta).findByRole('group', { name: 'Deneme Usta ayar yetkinliği' });
    expect(within(grup).getByText('M-02')).toBeTruthy();
    expect(within(grup).getByText(/süresi doldu/)).toBeTruthy();
    const duzenle = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 ayar yetkinliğinin bitişi ve dayanağı' }) as HTMLButtonElement;
    await waitFor(() => { expect(duzenle.disabled).toBe(false); });
    fireEvent.click(duzenle);
    const ayrinti = within(usta).getByRole('group', { name: 'Deneme Usta yetkinlik ayrıntısı' });
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2027-06-30' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/21/ayrinti', govde: { gecerlilikBitis: '2027-06-30', dayanak: null, surum: 2 } });
    const kaldir = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 ayar yetkinliğini kaldır' }) as HTMLButtonElement;
    await waitFor(() => { expect(kaldir.disabled).toBe(false); });
    fireEvent.click(kaldir);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/belirle', govde: { makineIdleri: [] } });
  });

  it('IS29: yetkinliğin bitişi ve dayanağı çipten girilir; süresi dolan yetkinlik işaretlenir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const dolmus = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayrintilar: [{ ...YETKINLIKLER.yetkinlikler[0]!.ayrintilar[0]!, gecerlilikBitis: '2020-01-31', gecerli: false, surum: 3 }] }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(dolmus), { status: 200 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    expect(await within(usta).findByText(/süresi doldu \(2020-01-31\)/)).toBeTruthy();
    const duzenle = await within(usta).findByRole('button', { name: 'Deneme Usta: T-01 yetkinliğinin düzeyi, bitişi ve dayanağı' });
    await waitFor(() => { expect((duzenle as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(duzenle);
    const ayrinti = within(usta).getByRole('group', { name: 'Deneme Usta yetkinlik ayrıntısı' });
    // Geçmiş bitiş girilebilir ama yazan uyarılır (IST-5); ileri tarihte uyarı yoktur.
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2020-01-01' } });
    expect(within(ayrinti).getByText(/Tarih geçmişte/)).toBeTruthy();
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2027-12-31' } });
    expect(within(ayrinti).queryByText(/Tarih geçmişte/)).toBeNull();
    fireEvent.change(within(ayrinti).getByLabelText('Dayanak'), { target: { value: 'Torna eğitimi' } });
    fireEvent.change(within(ayrinti).getByLabelText('Yetkinlik düzeyi'), { target: { value: '4' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/kisi-yetkinlikleri/5/istasyonlar/10/ayrinti', govde: { gecerlilikBitis: '2027-12-31', dayanak: 'Torna eğitimi', surum: 3, duzey: 4 },
    });
  });

  it('sunucunun reddi kişinin kartında yazar', async () => {
    const asim = "Kişinin toplam yüzdesi 100'ü geçemez; bu atama için en çok %60 verilebilir.";
    sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisiler/ata')
      ? Promise.resolve(new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: asim }), { status: 409 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const usta = await kart('Deneme Usta');
    await within(usta).findByRole('button', { name: 'Deneme Usta için atanacak yer' });
    await seciciSec('Deneme Usta için atanacak yer', /Makine M-02/, usta);
    fireEvent.click(within(usta).getByRole('button', { name: 'Ata' }));
    expect((await within(usta).findByRole('alert')).textContent).toBe(asim);
  });

  it('"Kişi" bağlantısı yalnız ik.personel-yaz ile görünür ve İK\'da yeni kişi formunu açar; burada kişi açılmaz', async () => {
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'kisiler.yaz'] }, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    await kart('Deneme Usta');
    expect(screen.queryByRole('link', { name: 'Kişi' })).toBeNull();
    cleanup();
    const cagrilar = sunucuKur(KISI_YAZAN, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const baglanti = await screen.findByRole('link', { name: 'Kişi' });
    expect(baglanti.getAttribute('href')).toBe('/ik/personel?yeni=1');
    expect(screen.queryByRole('dialog', { name: 'Kişi ekle' })).toBeNull();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
  });

  it('ekipler Personel içinde: istasyon, üye sayısı ve durumla listelenir, arar; yeni ekip istasyonsuz gidebilir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const bolum = await screen.findByRole('region', { name: 'Ekipler' });
    const tablo = await within(bolum).findByRole('table', { name: 'Ekipler' });
    expect(within(tablo).getByText('T-01 - Torna Bir')).toBeTruthy();
    expect(within(tablo).getByText('Pasif')).toBeTruthy();
    // Kod ASCII "EKIP-B": Türkçe küçük "i" ile aranınca da bulunur.
    fireEvent.change(within(bolum).getByLabelText('Ara'), { target: { value: 'ekip-b' } });
    expect(within(bolum).queryByText('Sabah Ekibi')).toBeNull();
    expect(within(bolum).getByText('Eski Ekip')).toBeTruthy();
    fireEvent.click(within(bolum).getByRole('button', { name: 'Yeni ekip' }));
    const yeni = await screen.findByRole('dialog', { name: 'Yeni ekip' });
    fireEvent.change(within(yeni).getByLabelText(/Kod/), { target: { value: 'ekip-c' } });
    fireEvent.change(within(yeni).getByLabelText(/^Ad/), { target: { value: 'Gece Ekibi' } });
    fireEvent.click(within(yeni).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/ekipler', govde: { kod: 'ekip-c', ad: 'Gece Ekibi', aktif: true, istasyonId: null } });
  });
});

describe('vardiyalar bölümü (#1109)', () => {
  const TAKVIM = {
    vardiyalar: [
      { id: 1, ad: 'Gündüz', baslangic: '08:00', bitis: '16:00', aktif: true, surum: 1, molalar: [], netDakika: 450 },
      { id: 2, ad: 'Eski Gece', baslangic: '00:00', bitis: '08:00', aktif: false, surum: 1, molalar: [], netDakika: 480 },
    ],
    matris: [],
    gunler: [],
    isMerkezleri: [{ id: 1, kod: 'TORNA', ad: 'Torna Hattı', aktif: true, haftalikDakika: 2250 }],
    kadro: [], kisiVardiyalari: [{ kisiId: 5, vardiyaId: 1 }],
    bugun: '2026-10-13',
  } satisfies TakvimCevabi;

  it('takvim özeti ve Vardiya sayfasına bağlantı; okunamazsa ileti, sıfır uydurulmaz', async () => {
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.vardiya'] }, { '/vardiya-takvimi': TAKVIM });
    goster(<Istasyonlar />, '/istasyonlar/vardiyalar');
    const vardiyalar = await screen.findByRole('region', { name: 'Vardiya tanımları' });
    expect(vardiyalar.textContent).toContain('Gündüz 08:00-16:00, net 7,5 sa');
    expect(screen.getByRole('region', { name: 'Haftalık çalışma' }).textContent).toContain('TORNA Torna Hattı: 37,5 sa');
    expect(screen.getByRole('link', { name: 'Vardiya düzenini aç' }).getAttribute('href')).toBe('/vardiya');
    cleanup();
    sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/vardiyalar');
    expect(await screen.findByText('Vardiya bilgisi alınamadı; Vardiya sayfasını görme yetkiniz olmayabilir.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Vardiya düzenini aç' })).toBeNull();
  });

  // Tek tanım: aynı veride Vardiya sayfası (Vardiya.test.tsx) da aynı sayıyı gösterir.
  it('vardiya başına personel: vardiyası seçilmeyen kişi iş merkezinin her açık vardiyasında sayılır', async () => {
    const takvim = {
      ...TAKVIM,
      vardiyalar: [TAKVIM.vardiyalar[0]!, { id: 3, ad: 'Akşam', baslangic: '16:00', bitis: '00:00', aktif: true, surum: 1, molalar: [], netDakika: 480 }],
      matris: [{ isMerkeziId: 1, gun: 1, vardiyaId: 1 }, { isMerkeziId: 1, gun: 1, vardiyaId: 3 }],
      kadro: [
        { isMerkeziId: 1, vardiyaId: null, kisiIdleri: [8, 9] },
        { isMerkeziId: 1, vardiyaId: 1, kisiIdleri: [5, 8, 9] },
        { isMerkeziId: 1, vardiyaId: 3, kisiIdleri: [8, 9] },
      ],
    } satisfies TakvimCevabi;
    const kisiler = {
      kisiler: [
        ISTASYON_KISILERI.kisiler[0]!,
        { istasyonId: 10, kisiId: 8, kisiAd: 'Deneme Bir', yuzde: '100.00', baslangic: '2026-10-01', baslayacak: false },
        { istasyonId: 10, kisiId: 9, kisiAd: 'Deneme İki', yuzde: '100.00', baslangic: '2026-10-01', baslayacak: false },
      ],
    } satisfies IstasyonKisileriCevabi;
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.vardiya'] }, { '/vardiya-takvimi': takvim, '/istasyon-kisileri': kisiler });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const ozet = await screen.findByRole('region', { name: 'Vardiya başına personel' });
    const satir = within(ozet).getByText('TORNA Torna Hattı').closest('tr')!;
    expect(within(satir).getAllByRole('cell').map((h) => h.textContent)).toEqual(['3', '2', '3']);
  });

  it('1950: iş merkezinde birden çok açık vardiya varken vardiyası seçilmeyen kişi uyarılır; tek vardiyada ve seçilmişte uyarı yok', async () => {
    const ikiVardiya = {
      ...TAKVIM,
      vardiyalar: [TAKVIM.vardiyalar[0]!, TAKVIM.vardiyalar[1]!, { id: 3, ad: 'Akşam', baslangic: '16:00', bitis: '00:00', aktif: true, surum: 1, molalar: [], netDakika: 480 }],
      matris: [{ isMerkeziId: 1, gun: 1, vardiyaId: 1 }, { isMerkeziId: 1, gun: 2, vardiyaId: 3 }],
    } satisfies TakvimCevabi;
    const kisiler = {
      kisiler: [ISTASYON_KISILERI.kisiler[0]!, { istasyonId: 10, kisiId: 8, kisiAd: 'Deneme Bir', yuzde: '100.00', baslangic: '2026-10-01', baslayacak: false }],
    } satisfies IstasyonKisileriCevabi;
    const uyari = 'Her vardiyada sayılıyor, vardiya seçin';
    sunucuKur(OKUYUCU, { '/vardiya-takvimi': ikiVardiya, '/istasyon-kisileri': kisiler });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    expect(await within(await screen.findByRole('article', { name: 'Deneme Bir' })).findByText(uyari)).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Deneme Usta' })).queryByText(uyari)).toBeNull();
    cleanup();
    // Pasif vardiya açık sayılmaz: iş merkezinde tek aktif vardiya kalır.
    const tekAktif = { ...ikiVardiya, matris: [{ isMerkeziId: 1, gun: 1, vardiyaId: 1 }, { isMerkeziId: 1, gun: 2, vardiyaId: 2 }] } satisfies TakvimCevabi;
    sunucuKur(OKUYUCU, { '/vardiya-takvimi': tekAktif, '/istasyon-kisileri': kisiler });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    await screen.findByRole('article', { name: 'Deneme Bir' });
    expect(screen.queryByText(uyari)).toBeNull();
  });

  it('kişinin vardiyası kartta yalnız vardiya.yaz ile seçilir ve vardiya ucuna gider', async () => {
    const kisit = { '/kisi-is-merkezleri/5': { isMerkeziIdleri: [] }, '/kisi-is-merkezleri/7': { isMerkeziIdleri: [] }, '/vardiya-takvimi': TAKVIM };
    sunucuKur(YONETICI, kisit);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    const secim = await screen.findByLabelText('Deneme Usta vardiyası') as HTMLSelectElement;
    expect(secim.value).toBe('1');
    expect(secim.disabled).toBe(true);
    expect(within(secim).queryByRole('option', { name: /Eski Gece/ })).toBeNull();
    cleanup();
    const cagrilar = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'vardiya.yaz'] }, { ...kisit, '/kisi-vardiyalari/5/belirle': TAKVIM });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    fireEvent.change(await screen.findByLabelText('Deneme Usta vardiyası'), { target: { value: '' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-vardiyalari/5/belirle', govde: { vardiyaId: null } });
  });

  it('1951: seçilen kişilere toplu vardiya tek komutla gider; yalnız vardiya.yaz ile seçim vardır; kapsam dışı kişi kartında yazar, seçim kalır', async () => {
    const kisit = { '/kisi-is-merkezleri/5': { isMerkeziIdleri: [] }, '/kisi-is-merkezleri/7': { isMerkeziIdleri: [] }, '/vardiya-takvimi': TAKVIM };
    sunucuKur(YONETICI, kisit);
    goster(<Istasyonlar />, '/istasyonlar/personel');
    await screen.findByLabelText('Deneme Usta vardiyası');
    expect(screen.queryByLabelText('Deneme Usta seç')).toBeNull();
    expect(screen.queryByLabelText('Görünen kişilerin hepsini seç')).toBeNull();
    cleanup();
    const VARDIYACI: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'vardiya.yaz'] };
    const cagrilar = sunucuKur(VARDIYACI, { ...kisit, '/kisi-vardiyalari/toplu-belirle': TAKVIM });
    goster(<Istasyonlar />, '/istasyonlar/personel');
    fireEvent.click(await screen.findByLabelText('Görünen kişilerin hepsini seç'));
    const cubuk = screen.getByRole('region', { name: 'Toplu işlem' });
    expect(within(cubuk).getByText('2 seçili')).toBeTruthy();
    const uygula = within(cubuk).getByRole('button', { name: 'Vardiyayı uygula' }) as HTMLButtonElement;
    expect(uygula.disabled).toBe(true);
    expect(within(within(cubuk).getByLabelText('Seçilenlerin vardiyası')).queryByRole('option', { name: /Eski Gece/ })).toBeNull();
    fireEvent.change(within(cubuk).getByLabelText('Seçilenlerin vardiyası'), { target: { value: '1' } });
    fireEvent.click(uygula);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-vardiyalari/toplu-belirle', govde: { kisiIdleri: [5, 7], vardiyaId: 1 } });
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Toplu işlem' })).toBeNull(); });
    cleanup();
    sunucuKur(VARDIYACI, kisit);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const ret = { kod: 'YETKI_YOK', mesaj: 'Bu istasyonun iş merkezinde çalışma yetkiniz yok.', ayrinti: { kisiIdleri: [7] } };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-vardiyalari/toplu-belirle')
      ? Promise.resolve(new Response(JSON.stringify(ret), { status: 403 })) : ortak!(adres, secenek)));
    goster(<Istasyonlar />, '/istasyonlar/personel');
    fireEvent.click(await screen.findByLabelText('Deneme Usta seç'));
    fireEvent.click(screen.getByLabelText('Deneme Yeni seç'));
    const cubuk2 = screen.getByRole('region', { name: 'Toplu işlem' });
    fireEvent.change(within(cubuk2).getByLabelText('Seçilenlerin vardiyası'), { target: { value: 'yok' } });
    fireEvent.click(within(cubuk2).getByRole('button', { name: 'Vardiyayı uygula' }));
    expect(await within(screen.getByRole('article', { name: 'Deneme Yeni' })).findByText('Yetkin yok, vardiyası değişmedi')).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Deneme Usta' })).queryByText('Yetkin yok, vardiyası değişmedi')).toBeNull();
    expect(within(cubuk2).getByText('2 seçili')).toBeTruthy();
    expect(within(cubuk2).getByRole('alert').textContent).toContain('Hiçbir kayıt değişmedi.');
  });
});

// 565 a: yetkinlik matrisi; hücre, satır ve sütun tek toplu uçtan yazılır, okuyan yalnız görür.
describe('yetkinlik matrisi', () => {
  it('yazan hücreyi ve sütunu açar; değişmeyen gitmez, istek toplu uca gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    expect((within(tablo).getByLabelText('Deneme Usta T-01 yetkinliği') as HTMLInputElement).checked).toBe(true);
    expect((within(tablo).getByLabelText('Deneme Yeni T-01 yetkinliği') as HTMLInputElement).checked).toBe(false);
    expect(within(tablo).queryByText('K-01')).toBeNull();
    // 2692: başlık adı yazar, kod altında küçük; tam metin title'da.
    const sutun = within(tablo).getByRole('columnheader', { name: /Torna Bir/ });
    expect(within(sutun).getByText('T-01')).toBeTruthy();
    expect(sutun.getAttribute('title')).toBe('T-01 Torna Bir');
    expect(within(tablo).getByRole('columnheader', { name: /Torna Hattı/ }).getAttribute('title')).toBe('TORNA Torna Hattı');
    fireEvent.click(within(tablo).getByLabelText('T-01 sütununun hepsi'));
    const soru = await screen.findByRole('dialog', { name: 'T-01 Torna Bir: 1 kişiye yetkinlik verilsin mi?' });
    expect(within(soru).getByText('Deneme Yeni')).toBeTruthy();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    fireEvent.click(within(soru).getByRole('button', { name: 'Yetkinlik ver' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/toplu', govde: { degisiklikler: [{ kisiId: 7, istasyonId: 10, yetkin: true }] } });
    await waitFor(() => { expect(screen.getByRole('table', { name: 'Yetkinlik matrisi' }).getAttribute('aria-busy')).toBe('false'); });
    fireEvent.click(within(tablo).getByLabelText('Deneme Usta T-01 yetkinliği'));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ degisiklikler: [{ kisiId: 5, istasyonId: 10, yetkin: false }] });
  });

  it('4964: vazgeçilen toplu değişiklik yazılmaz; yapılan "Geri al" ile döner, arada hücre değişince geri alma kalkar', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    const sutun = async (dugme: string) => {
      fireEvent.click(within(tablo).getByLabelText('T-01 sütununun hepsi'));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: dugme }));
    };
    await sutun('Vazgeç');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(POSTLAR(cagrilar)).toHaveLength(0);
    await sutun('Yetkinlik ver');
    expect(await screen.findByText('T-01 Torna Bir: 1 kişiye yetkinlik verildi.')).toBeTruthy();
    await waitFor(() => { expect(tablo.getAttribute('aria-busy')).toBe('false'); });
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ degisiklikler: [{ kisiId: 7, istasyonId: 10, yetkin: false }], makineler: [] });
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull(); });
    expect(await screen.findByText('Geri alındı.')).toBeTruthy();

    await sutun('Yetkinlik ver');
    expect(await screen.findByRole('button', { name: 'Geri al' })).toBeTruthy();
    await waitFor(() => { expect(tablo.getAttribute('aria-busy')).toBe('false'); });
    fireEvent.click(within(tablo).getByLabelText('Deneme Usta T-01 yetkinliği'));
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull(); });

    await waitFor(() => { expect(tablo.getAttribute('aria-busy')).toBe('false'); });
    await sutun('Yetkinlik ver');
    expect(await screen.findByRole('button', { name: 'Geri al' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yetkinlik: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Excel ile toplu giriş' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dosyayı yaz' }));
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull(); });
  });

  it('IS-5: düzey yalnız yetkin hücrede seçilir, okunan sürümle bitişi ve dayanağı koruyarak yazılır; 3 ve altı "gözetimle", girilmemiş düzey boş (4967)', async () => {
    const [satir] = YETKINLIKLER.yetkinlikler;
    const ayrinti = { ...satir!.ayrintilar[0]!, gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim', surum: 6 };
    const ile = (duzey: number | null, gozetimle: boolean) => ({ yetkinlikler: [{ ...satir!, ayrintilar: [{ ...ayrinti, duzey, gozetimle }] }] });
    const cagrilar = sunucuKur(YONETICI, { '/kisi-yetkinlikleri': ile(null, false) });
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    const secim = within(tablo).getByLabelText('Deneme Usta T-01 düzeyi') as HTMLSelectElement;
    expect([secim.value, [...secim.options].map((x) => x.textContent)]).toEqual(['', ['–', '1', '2', '3', '4', '5']]);
    expect(within(tablo).queryByLabelText('Deneme Yeni T-01 düzeyi')).toBeNull();
    expect(within(tablo).queryByText('gözetimle')).toBeNull();
    fireEvent.change(secim, { target: { value: '3' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/istasyonlar/10/ayrinti', govde: { gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim', duzey: 3, surum: 6 } });
    cleanup();

    sunucuKur(OKUYUCU, { '/kisi-yetkinlikleri': ile(3, true) });
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const okunan = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    expect(within(okunan).queryByLabelText('Deneme Usta T-01 düzeyi')).toBeNull();
    expect(within(okunan).getByTitle('Düzey 3, gözetimle çalışır').textContent).toBe('3');
    expect(within(okunan).getByText('gözetimle')).toBeTruthy();
  });

  it('IS-5: hücreden düzey yazılınca toplu değişikliğin "Geri al"ı kalkar; yoksa sonradan girilen düzeyi silerdi (4967)', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    fireEvent.click(within(tablo).getByLabelText('T-01 sütununun hepsi'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yetkinlik ver' }));
    expect(await screen.findByRole('button', { name: 'Geri al' })).toBeTruthy();
    await waitFor(() => { expect(tablo.getAttribute('aria-busy')).toBe('false'); });
    const once = POSTLAR(cagrilar).length;
    fireEvent.change(within(screen.getByRole('table', { name: 'Yetkinlik matrisi' })).getByLabelText('Deneme Usta T-01 düzeyi'), { target: { value: '4' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(once + 1); });
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull(); });
  });

  it('IS-5: kişi kartında yetkinlik çipi düzeyi yazar; girilmemişse "Düzey girilmemiş" (4967)', async () => {
    const [satir] = YETKINLIKLER.yetkinlikler;
    for (const [duzey, gozetimle, metin] of [[3, true, /Düzey 3, gözetimle çalışır/], [5, false, /Düzey 5$/], [null, false, /Düzey girilmemiş/]] as const) {
      sunucuKur(OKUYUCU, { '/kisi-yetkinlikleri': { yetkinlikler: [{ ...satir!, ayrintilar: [{ ...satir!.ayrintilar[0]!, duzey, gozetimle }] }] } });
      goster(<Istasyonlar />, '/istasyonlar/personel');
      expect(within(await screen.findByRole('group', { name: 'Deneme Usta yetkinliği' })).getByText(metin)).toBeTruthy();
      cleanup();
    }
  });

  it('563 c: makine düzeyinde yalnız istasyonda yetkin kişinin makine hücresi açılır; değişiklik toplu uca makine olarak gider', async () => {
    const cagrilar = sunucuKur(YONETICI);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    fireEvent.change(screen.getByLabelText('Yetkinlik sütunları'), { target: { value: 'makine' } });
    const tablo = await screen.findByRole('table', { name: 'Makine yetkinliği matrisi' });
    expect(within(tablo).queryByText('M-01')).toBeNull();
    expect(within(tablo).queryByLabelText('Deneme Yeni M-02 makine yetkinliği')).toBeNull();
    const kutu = within(tablo).getByLabelText('Deneme Usta M-02 makine yetkinliği') as HTMLInputElement;
    expect(kutu.checked).toBe(false);
    fireEvent.click(kutu);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/toplu', govde: { makineler: [{ kisiId: 5, makineId: 21, yetkin: true }] } });
  });

  it('okuyan kutu görmez, yetkinliği işaretle görür', async () => {
    sunucuKur(OKUYUCU);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    const tablo = await screen.findByRole('table', { name: 'Yetkinlik matrisi' });
    expect(within(tablo).queryAllByRole('checkbox')).toHaveLength(0);
    expect(within(tablo).getByLabelText('Deneme Usta T-01 yetkin')).toBeTruthy();
    expect(within(tablo).queryByLabelText('Deneme Yeni T-01 yetkin')).toBeNull();
  });
});
