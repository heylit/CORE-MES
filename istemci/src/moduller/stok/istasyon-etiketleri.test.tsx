import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonEtiketleriCevabi, IstasyonHataliParcasi, IstasyonSepetiSatiri, IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { json, sunucuKur } from './test-ortak.tsx';
import { EtiketSatiri, PENCEREDE_BASILAMADI, YENIDEN_BASILAMADI } from './IstasyonEtiketleri.tsx';

// 4569 a (B): terminalde etiket satırı ve Etiketler penceresi. Sayılar yalnız burada duran parçadır (5429); basılacak satırlar sepetin
// etiketsiz satırları (sepet kartıyla basılır), basılan liste yeni uçtan; Yeniden bas aynı kaydı Etiket Merkezi'nden basar. Veriler ORN-.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek', 'etiket-merkezi.bas'] };
const SALT_OKUR: Kullanici = { id: 10, ad: 'Deneme Okur', islemler: ['stok.istek'] };
const satir = (ek: Partial<IstasyonSepetiSatiri>): IstasyonSepetiSatiri => ({
  malzemeId: 901, kod: 'ORN-PRC-1', ad: 'ORN gövde', partiId: 4, partiEtiketi: 'ORN-LT-1', statuId: 7, miktar: '40.000', yolda: '0.000', uretimEmriId: 30,
  getiren: null, gelis: null, koken: 'uretim', sonraki: null, sonrakiYok: 'ayni-istasyon', sonrakiAdim: { opNo: 30, ad: 'ORN Taşlama' }, ...ek,
});
const sepetler = (cikan: IstasyonSepetiSatiri[], edilen: string | null): IstasyonSepetleriCevabi => ({
  istasyon: { id: 2, kod: 'ORN-TORNA-1', ad: 'ORN Torna' } as IstasyonSepetleriCevabi['istasyon'],
  gelen: { bekleyen: [], yolda: [] }, cikan, edilen: edilen === null ? [] : [{ malzemeId: 901, kod: 'ORN-PRC-1', miktar: edilen }],
});
const ETIKETLER: IstasyonEtiketleriCevabi = { etiketler: [
  { tur: 'uretim-etiketi', id: 11, no: 'ET-000011', miktar: '10.000', zaman: '2026-12-17T09:40:00+03:00', kisiAd: 'ORN Operatör', hedef: 'OP 30 · ORN Taşlama', durum: 'sepette' },
  { tur: 'teslim', id: 21, no: 'TS-000021', miktar: '40.000', birAdet: 0.5, zaman: '2026-12-17T08:10:00+03:00', kisiAd: 'ORN Operatör', hedef: 'ORN-TAS-1', durum: 'teslim' },
] };

function kur(kullanici: Kullanici, d: IstasyonSepetleriCevabi, ek: Record<string, (g: unknown) => Response> = {}) {
  const istekler = sunucuKur(kullanici, {
    'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, d),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }),
    'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, ETIKETLER),
    'GET /stok/statuler': () => json(200, { statuler: [] }),
    'GET /stok/teslim-kutusu': () => json(404, {}),
    ...ek,
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><EtiketSatiri istasyonId={2} uretimEmriId={30} urunKodu="ORN-PRC-1" /></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
// 5429: kapalı bölüm; yerli <details>, içi kapalıyken de ağaçtadır.
const onceki = (pencere: HTMLElement) => within(pencere).queryByText('Önceki etiketler')?.closest('details') ?? null;
const satirDugmesi = () => screen.findByRole('button', { name: /^Etiketler: / });

describe('4569 terminal etiket satırı', () => {
  it('sayılar yalnız burada duran parçadır: giden 80 sayılmaz; basılacak etiketsiz paydır (5429)', async () => {
    kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' })], '80.000'));
    const d = await satirDugmesi();
    await waitFor(() => expect(d.getAttribute('aria-label')).toBe('Etiketler: 10 / 40 etiketli, 30 basılacak'));
    expect(d.dataset['durum']).toBe('bekliyor');
  });

  it('hepsi etiketli: Tamam; üretim yoksa "üretim yok"; basma izni yoksa yalnız görüntü', async () => {
    kur(OPERATOR, sepetler([satir({ etiketlenen: '40.000' })], '80.000'));
    expect((await satirDugmesi()).dataset['durum']).toBe('tamam');
    expect(screen.getByText('Tamam')).toBeTruthy();
    cleanup();
    kur(OPERATOR, sepetler([], null), { 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { etiketler: [] }) });
    await waitFor(async () => expect((await satirDugmesi()).getAttribute('aria-label')).toBe('Etiketler: 0 / 0 etiketli, henüz üretim yok'));
    cleanup();
    kur(SALT_OKUR, sepetler([satir({})], null));
    await waitFor(async () => expect((await satirDugmesi()).dataset['durum']).toBe('yetkisiz'));
    expect(screen.getByText('yalnız görüntü')).toBeTruthy();
  });

  it('pencere: basılacak sepetin etiketsiz satırları kartıyla, basılan ve önceki etiketler durum rozetiyle; Yeniden bas aynı kaydı türüyle basar', async () => {
    cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi' });
    const istekler = kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' }), satir({ partiId: 5, etiketlenen: '40.000' })], '80.000'), {
      'POST /etiket-merkezi/sablonlar/teslim-100x50/bas': () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    });
    fireEvent.click(await satirDugmesi());
    const pencere = await screen.findByRole('dialog', { name: 'Etiketler' });
    const basilacak = within(pencere).getByRole('region', { name: 'Basılacak' });
    expect(within(basilacak).getAllByRole('listitem')).toHaveLength(1);
    expect(await within(basilacak).findByRole('button', { name: 'Etiket bas' })).toBeTruthy();
    const satirlar = [...await within(within(pencere).getByRole('region', { name: 'Basılan' })).findAllByRole('listitem'), ...within(onceki(pencere)!).getAllByRole('listitem')];
    expect(satirlar.map((l) => l.textContent)).toEqual([expect.stringMatching(/^ET-00001110 adet · OP 30 · ORN Taşlama · .* · ORN OperatörSepetteYeniden bas$/), expect.stringMatching(/^TS-00002180 adet · ORN-TAS-1 · .*Teslim edildiYeniden bas$/)]);
    fireEvent.click(within(satirlar[1]!).getByRole('button', { name: 'Yeniden bas' }));
    expect(await within(pencere).findByText('Etiket yeniden basıldı · TS-000021')).toBeTruthy();
    fireEvent.click(within(satirlar[0]!).getByRole('button', { name: 'Yeniden bas' }));
    expect(await within(pencere).findByText('Etiket yeniden basıldı · ET-000011')).toBeTruthy();
    const baskilar = istekler.filter((i) => i.yol === '/etiket-merkezi/sablonlar/teslim-100x50/bas').map((i) => (i.govde as { kayit: unknown }).kayit);
    expect(baskilar).toEqual([{ tur: 'teslim', idler: [21] }, { tur: 'uretim-etiketi', idler: [11] }]);
    expect(istekler.some((i) => i.yontem === 'POST' && i.yol.startsWith('/stok/'))).toBe(false);
  });

  it('4698: teslim alınmış, işlenmemiş girdi Basılacak listesinde ve sayılarda yoktur', async () => {
    kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' }), satir({ malzemeId: 902, kod: 'ORN-GIRDI-1', ad: 'ORN girdi', partiId: 6, koken: 'teslim', miktar: '8.000' })], null));
    const d = await satirDugmesi();
    await waitFor(() => expect(d.getAttribute('aria-label')).toBe('Etiketler: 10 / 40 etiketli, 30 basılacak'));
    fireEvent.click(d);
    const basilacak = within(within(await screen.findByRole('dialog', { name: 'Etiketler' })).getByRole('region', { name: 'Basılacak' }));
    expect(basilacak.getAllByRole('listitem')).toHaveLength(1);
    expect(basilacak.queryByText(/ORN girdi/)).toBeNull();
  });

  it('pencere yetkisiz: ileti var, Yeniden bas yok, sepet kartının bas düğmesi kapalı; boş listeler kendi metniyle', async () => {
    kur(SALT_OKUR, sepetler([satir({ etiketlenen: '0' })], null), { 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { etiketler: [] }) });
    fireEvent.click(await satirDugmesi());
    const pencere = await screen.findByRole('dialog', { name: 'Etiketler' });
    expect(within(pencere).getByText(/Etiket basma yetkin yok/)).toBeTruthy();
    expect(await within(pencere).findByText('Henüz etiket basılmadı.')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Yeniden bas' })).toBeNull();
    expect((within(pencere).getByRole('button', { name: 'Etiket bas' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('baskı düşerse ileti pencerenin içinde, Basılan listesinden yeniden basmayı söyler; kapatılınca gider (360 ve 768de köşe bildirimi pencerenin arkasında kalırdı)', async () => {
    cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi' });
    kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' })], '80.000'), {
      'POST /stok/uretim-etiketleri': () => json(200, { etiket: { id: 61, no: 'ET-000061', miktar: '30.000' } }),
      'POST /etiket-merkezi/sablonlar/teslim-100x50/bas': () => json(502, { kod: 'YAZICI_YOK', mesaj: 'Yazıcıya ulaşılamadı.' }),
    });
    fireEvent.click(await satirDugmesi());
    const pencere = await screen.findByRole('dialog', { name: 'Etiketler' });
    fireEvent.click(await within(within(pencere).getByRole('region', { name: 'Basılacak' })).findByRole('button', { name: 'Etiket bas' }));
    const iletiler = await within(pencere).findByRole('list', { name: 'Baskı iletileri' });
    expect(await within(iletiler).findByText(`ET-000061: ${PENCEREDE_BASILAMADI}`)).toBeTruthy();
    fireEvent.click(within(onceki(pencere)!).getByRole('button', { name: 'Yeniden bas' }));
    expect(await within(iletiler).findByText(`TS-000021: ${YENIDEN_BASILAMADI}`)).toBeTruthy();
    const kapat = within(iletiler).getAllByRole('button', { name: 'İletiyi kapat' });
    for (const d of kapat) fireEvent.click(d);
    await waitFor(() => expect(within(pencere).queryByRole('list', { name: 'Baskı iletileri' })).toBeNull());
  });
});

// 5346 D5: hatalı etiketi terminalde ayrı sayılır ve terminalden çıkmadan basılır.
describe('5346 terminalde hatalı parça etiketi', () => {
  const HATALI: IstasyonHataliParcasi = { id: 31, lotNo: 'ORN-LOT-1-H', opNo: 10, adet: 1, neden: 'ORN çapak', karar: null, zaman: '2026-12-17T10:00:00+03:00', etiket: 'bekliyor', uretimEmri: { id: 30, emirNo: 'ORN-UE-30' }, yer: null, sonraki: null };
  const liste = (...h: IstasyonHataliParcasi[]) => ({ 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { ...ETIKETLER, hataliParcalar: h }) });
  const TAMAM = () => sepetler([satir({ etiketlenen: '40.000' })], '80.000');
  const etiketi = (d: HTMLElement) => d.getAttribute('aria-label');
  const hataliBolumu = async () => { fireEvent.click(await satirDugmesi()); return within(await within(await screen.findByRole('dialog', { name: 'Etiketler' })).findByRole('region', { name: 'Hatalı parçalar' })); };

  it('satır hatalıyı ayrı söyler; hatalı beklerken "Tamam" yazmaz, basılınca yazar; okunamazsa bilmediğini söyler', async () => {
    kur(OPERATOR, TAMAM(), liste(HATALI));
    await waitFor(async () => expect(etiketi(await satirDugmesi())).toBe('Etiketler: 40 / 40 etiketli, 1 hatalı etiketi basılacak'));
    expect(screen.queryByText('Tamam')).toBeNull();
    cleanup();
    kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' })], null), liste(HATALI, { ...HATALI, id: 32 }));
    await waitFor(async () => expect(etiketi(await satirDugmesi())).toBe('Etiketler: 10 / 40 etiketli, 30 basılacak, 2 hatalı etiketi basılacak'));
    cleanup();
    kur(OPERATOR, TAMAM(), liste({ ...HATALI, etiket: 'basildi' }, { ...HATALI, id: 33, etiket: 'basilmadi' }));
    expect(await screen.findByText('Tamam')).toBeTruthy();
    cleanup();
    kur(OPERATOR, TAMAM(), { 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(500, { kod: 'IC_HATA', mesaj: 'ORN' }) });
    expect(await screen.findByText('hatalılar okunamadı')).toBeTruthy();
    expect(screen.queryByText('Tamam')).toBeNull();
    cleanup();
    kur(OPERATOR, sepetler([], null), { 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { etiketler: [], hataliParcalar: [HATALI] }) });
    await waitFor(async () => expect(etiketi(await satirDugmesi())).toBe('Etiketler: 0 / 0 etiketli, henüz üretim yok, 1 hatalı etiketi basılacak'));
    expect(screen.queryByText('üretim yok')).toBeNull();
  });

  it('yazıcı seçili değilse düğme tarayıcıdan basar; liste yeniden okunur, bölüm açık kalır', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    let basildi = false;
    const istekler = kur(OPERATOR, TAMAM(), {
      'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { ...ETIKETLER, hataliParcalar: [{ ...HATALI, etiket: basildi ? 'basildi' : 'bekliyor' }] }),
      'POST /etiket-merkezi/sablonlar/hatali-parca-100x100/yazdir': () => { basildi = true; return json(200, { baskiId: 5, sablon: { anahtar: 'hatali-parca-100x100', ad: 'ORN', genislik: 100, yukseklik: 100 }, adet: 1, sayfalar: [[]] }); },
    });
    const b = await hataliBolumu();
    expect(b.getByRole('listitem').textContent).toBe('ORN-LOT-1-H · 1 adetORN çapak · Karar bekliyorEtiket bekliyorHatalı etiketini yazdır');
    fireEvent.click(b.getByRole('button', { name: 'ORN-LOT-1-H: hatalı etiketini yazdır' }));
    expect(await screen.findByText('ORN-LOT-1-H: yazdırma penceresi açıldı; yazıcıyı orada seç.')).toBeTruthy();
    expect(print).toHaveBeenCalledTimes(1);
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ adet: 1, kayit: { tur: 'hatali-parca', idler: [31] }, azOnceSor: true }]);
    expect(await b.findByText('Basıldı')).toBeTruthy();
    expect(b.getByRole('button', { name: 'ORN-LOT-1-H: hatalı etiketini yeniden bas' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Etiketler: /, hidden: true }).dataset['durum']).toBe('tamam');
  });

  it('yazıcı seçiliyse ona basar; az önce basılmışsa sorar, ikinci dokunuş basar; basılamazsa neden pencerede kalır', async () => {
    cihazYazicisiKaydet('hatali-parca', { yaziciId: 3, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'hatali-parca-100x50', sablonAd: 'Hatalı parça' });
    const cevaplar = [
      () => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Az önce basıldı.', ayrinti: { azOnce: [{ id: 31, baslik: 'ORN', zaman: '2026-12-17T10:01:00+03:00', kisi: null, yazici: null }] } }),
      () => json(200, { baskiId: 6, sonuc: 'gonderildi', ileti: null }),
      () => json(200, { baskiId: 7, sonuc: 'hata', ileti: 'Kâğıt bitti.' }),
    ];
    const istekler = kur(OPERATOR, TAMAM(), { ...liste(HATALI), 'POST /etiket-merkezi/sablonlar/hatali-parca-100x50/bas': () => cevaplar.shift()!() });
    const b = await hataliBolumu();
    const dokun = async () => { const d = b.getByRole('button') as HTMLButtonElement; await waitFor(() => expect(d.disabled).toBe(false)); fireEvent.click(d); };
    await dokun();
    expect(await screen.findByText('ORN-LOT-1-H etiketi az önce basıldı. İkinci etiket için yeniden dokun.')).toBeTruthy();
    await dokun();
    expect(await screen.findByText('Hatalı etiketi basıldı · ORN-LOT-1-H')).toBeTruthy();
    await dokun();
    expect(await screen.findByText('ORN-LOT-1-H: Kâğıt bitti.')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => (i.govde as { azOnceSor?: boolean }).azOnceSor ?? false)).toEqual([true, false, true]);
  });

  it('basma izni yoksa düğme yerine etiketin nerede beklediği yazar; lotu olmayan hatalı adımıyla, kararlı olan kararıyla görünür; hatalı yoksa bölüm yok', async () => {
    kur(SALT_OKUR, TAMAM(), liste(HATALI, { ...HATALI, id: 32, lotNo: null, karar: 'hurda', etiket: 'basildi' }, { ...HATALI, id: 34, etiket: null }));
    await waitFor(async () => expect(etiketi(await satirDugmesi())).toBe('Etiketler: 40 / 40 etiketli, yalnız görüntü, 1 hatalı etiketi bekliyor'));
    const b = await hataliBolumu();
    expect(b.getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      "ORN-LOT-1-H · 1 adetORN çapak · Karar bekliyor · Etiket Merkezi > Basılacaklar'da bekliyorEtiket bekliyor", 'ORN-LOT-1-H · 1 adetORN çapak · Karar bekliyor']);
    expect(b.queryByRole('button')).toBeNull();
    const eski = within(within(screen.getByRole('dialog', { name: 'Etiketler' })).getByRole('region', { name: 'Önceki hatalı parçalar', hidden: true }));
    expect(eski.getAllByRole('listitem', { hidden: true }).map((l) => l.textContent)).toEqual(['OP 10 hatalısı · 1 adetORN çapak · HurdaBasıldı']);
    cleanup();
    kur(OPERATOR, TAMAM(), liste());
    fireEvent.click(await satirDugmesi());
    expect(await within(await screen.findByRole('dialog', { name: 'Etiketler' })).findByText('ET-000011')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Hatalı parçalar' })).toBeNull();
  });
});

// 5429: pencere yalnız güncel etiketi gösterir; alınmış teslimin etiketi ve işi biten hatalı kapalı "Önceki etiketler" bölümündedir.
describe('5429 önceki etiketler birikmez', () => {
  const etiket = (id: number, durum: 'sepette' | 'yolda' | 'teslim', tur: 'teslim' | 'uretim-etiketi' = 'teslim') => ({
    tur, id, no: `${tur === 'teslim' ? 'TS' : 'ET'}-0000${id}`, miktar: '6.000', zaman: '2026-12-17T09:40:00+03:00', kisiAd: null, hedef: 'ORN-TAS-1', durum });
  const hatali = (id: number, ek: Partial<IstasyonHataliParcasi>): IstasyonHataliParcasi => ({
    id, lotNo: `ORN-H${id}`, opNo: 10, adet: 1, neden: 'ORN çapak', karar: null, zaman: '2026-12-17T10:00:00+03:00', etiket: 'basildi', uretimEmri: { id: 30, emirNo: 'ORN-UE-30' }, yer: null, sonraki: null, ...ek });
  const cevap = (etiketler: IstasyonEtiketleriCevabi['etiketler'], hataliParcalar: IstasyonHataliParcasi[] = []) => ({ 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { etiketler, hataliParcalar }) });
  const ac = async () => { fireEvent.click(await satirDugmesi()); return screen.findByRole('dialog', { name: 'Etiketler' }); };
  const kodlar = (kap: HTMLElement | null) => (kap === null ? [] : [...kap.querySelectorAll('.tc-et-kod')].map((e) => e.textContent));

  it('alınmış teslimin etiketi kapalı bölümde; yolda ve payı burada duran etiket Basılan listesinde ve sayısında', async () => {
    kur(OPERATOR, sepetler([satir({ miktar: '3.000', etiketlenen: '3.000' })], '13.000'), cevap([etiket(24, 'yolda'), etiket(11, 'sepette', 'uretim-etiketi'), etiket(21, 'teslim'), etiket(10, 'teslim', 'uretim-etiketi')]));
    const pencere = await ac();
    const basilan = within(pencere).getByRole('region', { name: 'Basılan' });
    await waitFor(() => expect(kodlar(basilan)).toEqual(['TS-000024', 'ET-000011']));
    expect(within(basilan).getByRole('heading').textContent).toBe('Basılan 2');
    expect(kodlar(onceki(pencere))).toEqual(['TS-000021', 'ET-000010']);
    expect(onceki(pencere)!.open).toBe(false);
    expect(onceki(pencere)!.querySelector('summary')!.textContent).toBe('Önceki etiketler2');
    expect(pencere.querySelector('.tc-et-ozet')!.textContent).toBe('Burada 3 / 3 adet etiketli · hepsi etiketli');
  });

  it('hepsi gittiyse satır "sağlam parça yok" der ve yine açılır; yalnız önceki etiket varsa "basılmadı" yazmaz', async () => {
    kur(OPERATOR, sepetler([], '13.000'), cevap([etiket(21, 'teslim')]));
    await waitFor(async () => expect((await satirDugmesi()).getAttribute('aria-label')).toBe('Etiketler: sağlam parça yok'));
    expect(screen.queryByText('Tamam')).toBeNull();
    const pencere = await ac();
    expect(await within(pencere).findByText('Burada ya da yolda etiketli parça yok.')).toBeTruthy();
    expect(within(pencere).queryByText('Henüz etiket basılmadı.')).toBeNull();
    expect(within(pencere).getByText('Burada etiketlenecek sağlam parça yok.')).toBeTruthy();
    expect(kodlar(onceki(pencere))).toEqual(['TS-000021']);
    cleanup();
    kur(OPERATOR, sepetler([], '13.000'), { 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(500, { kod: 'IC_HATA', mesaj: 'ORN' }) });
    expect(await screen.findByText('hatalılar okunamadı')).toBeTruthy();
    cleanup();
    kur(OPERATOR, sepetler([], '0.000'), { 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(500, { kod: 'IC_HATA', mesaj: 'ORN' }) });
    expect(await screen.findByText('hatalılar okunamadı')).toBeTruthy();
    expect(screen.queryByText('üretim yok')).toBeNull();
  });

  it('hurdanın etiketi tarayıcıdan basılınca satır Önceki etiketler bölümüne iner; kâğıdı yazdırma penceresi kapanana kadar durur', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    let basildi = false;
    kur(OPERATOR, sepetler([satir({ etiketlenen: '40.000' })], null), {
      'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { etiketler: [], hataliParcalar: [hatali(7, { karar: 'hurda', etiket: basildi ? 'basildi' : 'bekliyor' })] }),
      'POST /etiket-merkezi/sablonlar/hatali-parca-100x100/yazdir': () => { basildi = true; return json(200, { baskiId: 5, sablon: { anahtar: 'hatali-parca-100x100', ad: 'ORN', genislik: 100, yukseklik: 100 }, adet: 1, sayfalar: [[]] }); },
    });
    const kagit = () => document.querySelectorAll('body > .tc-etk-baski').length;
    const pencere = await ac();
    fireEvent.click(await within(pencere).findByRole('button', { name: 'ORN-H7: hatalı etiketini yazdır' }));
    await waitFor(() => expect(kodlar(onceki(pencere))).toEqual(['ORN-H7']));
    expect(print).toHaveBeenCalledTimes(1);
    expect(kagit()).toBe(1);
    fireEvent(window, new Event('afterprint'));
    await waitFor(() => expect(kagit()).toBe(0));
  });

  it('önceki etiket yoksa bölüm çizilmez', async () => {
    kur(OPERATOR, sepetler([satir({ etiketlenen: '40.000' })], null), cevap([etiket(24, 'yolda')], [hatali(1, {})]));
    const pencere = await ac();
    expect(await within(pencere).findByText('TS-000024')).toBeTruthy();
    expect(onceki(pencere)).toBeNull();
  });

  it('parçası yerinde biten etiket "Kapandı" yazar ve öncekidir; burada karar bekleyen günceldir; hiç teslim yokken de "üretim yok" denmez', async () => {
    kur(OPERATOR, sepetler([], null), cevap([{ ...etiket(12, 'sepette', 'uretim-etiketi'), hal: 'karar-bekliyor' }, { ...etiket(11, 'teslim', 'uretim-etiketi'), hal: 'kapandi' }]));
    await waitFor(async () => expect((await satirDugmesi()).getAttribute('aria-label')).toBe('Etiketler: sağlam parça yok'));
    const pencere = await ac();
    expect((await within(within(pencere).getByRole('region', { name: 'Basılan' })).findByRole('listitem')).textContent).toMatch(/^ET-000012.*Karar bekliyorYeniden bas$/);
    expect(onceki(pencere)!.querySelector('li')!.textContent).toMatch(/^ET-000011.*KapandıYeniden bas$/);
    expect(within(pencere).queryByText(/henüz üretim yok/)).toBeNull();
  });

  it('hatalı: karar, etiket ya da gidecek yer bekleyen güncel; hurda, red ve başka istasyona ulaşan önceki; reworkü burada bekleyen güncel', async () => {
    const yeri = (durum: 'istasyon-bekliyor' | 'fason' | 'gonderilebilir' | 'yolda' | 'ulasti' | 'red') => ({ durum, yer: null, hedef: null, teslimNo: null });
    kur(OPERATOR, sepetler([satir({})], null), cevap([], [
      hatali(1, {}), hatali(2, { karar: 'hurda', etiket: 'bekliyor' }), hatali(3, { karar: 'rework', sonraki: yeri('istasyon-bekliyor') }), hatali(4, { karar: 'rework', sonraki: yeri('fason') }),
      hatali(5, { karar: 'rework', sonraki: yeri('gonderilebilir') }), hatali(6, { karar: 'rework', sonraki: yeri('yolda') }),
      hatali(7, { karar: 'hurda' }), hatali(8, { karar: 'red', sonraki: yeri('red') }), hatali(9, { karar: 'rework', sonraki: { ...yeri('ulasti'), islenecekIstasyonId: 3 } }), hatali(11, { karar: 'rework', sonraki: { ...yeri('ulasti'), islenecekIstasyonId: 2 } }), hatali(10, { karar: 'rework', etiket: 'basilmadi' }),
    ]));
    const pencere = await ac();
    const bolum = await within(pencere).findByRole('region', { name: 'Hatalı parçalar' });
    expect(kodlar(bolum)).toEqual(['ORN-H1', 'ORN-H2', 'ORN-H3', 'ORN-H4', 'ORN-H5', 'ORN-H6', 'ORN-H11']);
    expect(kodlar(onceki(pencere))).toEqual(['ORN-H7', 'ORN-H8', 'ORN-H9', 'ORN-H10']);
    expect(within(onceki(pencere)!).getAllByRole('button', { name: /yeniden bas$/, hidden: true })).toHaveLength(3);
  });
});
