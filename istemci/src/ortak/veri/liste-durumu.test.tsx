import { describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import type { EmirDurumu, EmirlerSorgusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sayfaDegisirkenTut, sonrakiSiralama, sorguMetni, useListeDurumu, useSayfaEsitle, type ListeDurumu, type ListeDurumuSecenegi, type Siralama } from './liste-durumu.ts';

type Suzgec = { metin: string; durum: string; kaliteId: number | ''; arsiv: boolean | '' };
type Ozellik = Partial<ListeDurumuSecenegi<Suzgec>> & { no?: string };
const BOS: Suzgec = { metin: '', durum: '', kaliteId: '', arsiv: '' };
// Düğmesi olmayan çağrılar (fırlatan, iki parametreli) için kancanın son hali.
const son: { liste: ListeDurumu<Suzgec> | null } = { liste: null };
const kanca = () => son.liste as ListeDurumu<Suzgec>;

function Sonda({ no = '', ...secenek }: Ozellik) {
  const liste = useListeDurumu({ suzgecler: BOS, suzgecTurleri: { kaliteId: 'sayi', arsiv: 'mantik' }, siralamaAlanlari: ['ad', 'adet'], ...secenek });
  son.liste = liste;
  const konum = useLocation();
  const git = useNavigate();
  const dugme = (ad: string, bas: () => void) => <button onClick={bas}>{ad + no}</button>;
  return (
    <>
      <output data-testid={`sorgu${no}`}>{JSON.stringify(liste.sorgu)}</output>
      <output data-testid="adres">{konum.search}</output>
      {dugme('ileri', () => liste.sayfaDegistir(liste.sayfa + 1))}
      {dugme('süz', () => liste.suzgecDegistir({ durum: 'acik' }))}
      {dugme('sırala', () => liste.siralamaDegistir(sonrakiSiralama(liste.siralama, 'ad')))}
      {dugme('boy', () => liste.sayfaBoyuDegistir(100))}
      {dugme('sıfırla', () => liste.sifirla())}
      {dugme('bozuk sayfa', () => liste.sayfaDegistir(Number.NaN))}
      {dugme('eksi sayfa', () => liste.sayfaDegistir(-3))}
      {dugme('ara ve sırala', () => { liste.suzgecDegistir({ metin: 'mil' }); liste.siralamaDegistir({ alan: 'adet', yon: 'azalan' }); liste.suzgecDegistir({ durum: 'acik' }); })}
      {dugme('geri', () => { void git(-1); })}
      {dugme('temizle', () => liste.suzgecleriTemizle())}
      <output data-testid={`suzulu${no}`}>{String(liste.suzulu)}</output>
    </>
  );
}

const ac = (yol: string, ozellik: Ozellik = {}) => render(<MemoryRouter initialEntries={[yol]}><Sonda {...ozellik} /></MemoryRouter>);
const bas = (ad: string) => fireEvent.click(screen.getByRole('button', { name: ad }));
const sorgu = (no = '') => JSON.parse(screen.getByTestId(`sorgu${no}`).textContent ?? '') as Record<string, unknown>;
const adres = () => screen.getAllByTestId('adres')[0]?.textContent;

describe('sonrakiSiralama ve sorguMetni', () => {
  it('ayni sutunda artan, azalan, sirasiz diye doner; baska sutun artandan baslar', () => {
    const artan = sonrakiSiralama(null, 'ad');
    expect(artan).toEqual({ alan: 'ad', yon: 'artan' });
    const azalan = sonrakiSiralama(artan, 'ad');
    expect(azalan).toEqual({ alan: 'ad', yon: 'azalan' });
    expect(sonrakiSiralama(azalan, 'ad')).toBeNull();
    expect(sonrakiSiralama(azalan, 'adet')).toEqual({ alan: 'adet', yon: 'artan' });
  });

  it('bos ve tanimsiz degeri yazmaz, metni kacislar', () => {
    expect(sorguMetni({ metin: 'a b&c', durum: '', tur: undefined, sayfa: 2 })).toBe('?metin=a+b%26c&sayfa=2');
    expect(sorguMetni({ durum: '' })).toBe('');
  });
});

// Tip kanıtı: kancanın sorgusu gerçek sözleşme sorgu tiplerine atanır; süzgecin dar tipi genişlerse derleme kırılır.
type MalzemeTuru = 'hammadde' | 'sarf';
function TipKaniti() {
  const malzemeler = useListeDurumu({
    suzgecler: { metin: '', tur: '' as '' | MalzemeTuru, kaliteId: '' as number | '' },
    suzgecDegerleri: { tur: ['hammadde', 'sarf'] }, suzgecTurleri: { kaliteId: 'sayi' }, siralamaAlanlari: ['ad', 'stokKodu'] as const,
  });
  const kaliteId: number | undefined = malzemeler.sorgu.kaliteId;
  const emirler = useListeDurumu({ suzgecler: { durum: '' as '' | EmirDurumu } });
  const malzemeSorgusu = malzemeler.sorgu;
  const emirSorgusu: EmirlerSorgusu = emirler.sorgu;
  const alan: 'ad' | 'stokKodu' | undefined = malzemeler.sorgu.sirala;
  return <output data-testid="tip">{JSON.stringify([malzemeSorgusu, emirSorgusu, alan ?? null, kaliteId ?? null])}</output>;
}

describe('useListeDurumu', () => {
  it('sorgusu sozlesmedeki liste sorgusu tiplerine atanir', () => {
    render(<MemoryRouter><TipKaniti /></MemoryRouter>);
    expect(JSON.parse(screen.getByTestId('tip').textContent ?? '')).toEqual([{ sayfa: 1 }, { sayfa: 1 }, null, null]);
  });

  it('ilk durumda yalniz sayfa gider; bos suzgec ve secilmemis siralama sorguya yazilmaz', () => {
    ac('/liste');
    expect(sorgu()).toEqual({ sayfa: 1 });
  });

  it('suzgec, siralama ve sayfa boyu degisince ilk sayfaya doner', () => {
    ac('/liste', { sayfaBoyuSecenekleri: [50, 100] });
    bas('ileri'); bas('ileri');
    expect(sorgu()).toEqual({ sayfa: 3 });
    bas('süz');
    expect(sorgu()).toEqual({ durum: 'acik', sayfa: 1 });
    bas('ileri');
    bas('sırala');
    expect(sorgu()).toEqual({ durum: 'acik', sayfa: 1, sirala: 'ad', yon: 'artan' });
    bas('ileri');
    bas('boy');
    expect(sorgu()).toEqual({ durum: 'acik', sayfa: 1, sayfaBoyu: 100, sirala: 'ad', yon: 'artan' });
    bas('ileri');
    bas('sıfırla');
    expect(sorgu()).toEqual({ sayfa: 1 });
  });

  it('suzulu dolu suzgecte true; temizle baslangici dolu suzgeci de bosaltir, siralama kalir', () => {
    ac('/liste', { suzgecler: { ...BOS, durum: 'aktif' } });
    expect(screen.getByTestId('suzulu').textContent).toBe('true');
    bas('sırala'); bas('ileri');
    bas('temizle');
    expect(sorgu()).toEqual({ sayfa: 1, sirala: 'ad', yon: 'artan' });
    expect(screen.getByTestId('suzulu').textContent).toBe('false');
    bas('süz');
    expect(screen.getByTestId('suzulu').textContent).toBe('true');
  });

  it('gecersiz sayfa ilk sayfaya cekilir', () => {
    ac('/liste');
    bas('ileri');
    bas('bozuk sayfa');
    expect(sorgu()).toEqual({ sayfa: 1 });
    bas('ileri');
    bas('eksi sayfa');
    expect(sorgu()).toEqual({ sayfa: 1 });
  });

  it('ekranin bildirmedigi siralama alani ya da sayfa boyu ile cagri firlatir, durum degismez', () => {
    ac('/liste', { sayfaBoyuSecenekleri: [50] });
    bas('ileri');
    expect(() => kanca().siralamaDegistir({ alan: 'parola', yon: 'artan' })).toThrow('Sıralama alanı izinli değil: parola');
    expect(() => kanca().sayfaBoyuDegistir(100)).toThrow('Sayfa boyu izinli değil: 100');
    expect(sorgu()).toEqual({ sayfa: 2 });
    act(() => { kanca().siralamaDegistir({ alan: 'adet', yon: 'artan' }); });
    act(() => { kanca().sayfaBoyuDegistir(50); });
    expect(sorgu()).toEqual({ sayfa: 1, sayfaBoyu: 50, sirala: 'adet', yon: 'artan' });
  });

  it('tasan sayfa guncel cevapla duzeltilir; tutulan eski sayfanin cevabi kullaniciyi geri atmaz', () => {
    ac('/liste');
    bas('ileri'); bas('ileri'); bas('ileri');
    // Sayfa 4 istendi; ekranda hâlâ sayfa 3 için gelmiş (uygulanan 2) eski cevap duruyor.
    act(() => { kanca().sayfaEsitle(2, 3); });
    expect(sorgu()).toEqual({ sayfa: 4 });
    act(() => { kanca().sayfaEsitle(undefined, 4); });
    act(() => { kanca().sayfaEsitle(4, 4); });
    act(() => { kanca().sayfaEsitle(6, 4); });
    expect(sorgu()).toEqual({ sayfa: 4 });
    act(() => { kanca().sayfaEsitle(2, 4); });
    expect(sorgu()).toEqual({ sayfa: 2 });
    bas('ileri');
    expect(sorgu()).toEqual({ sayfa: 3 });
  });

  it('adresteki suzgec degeri turune cevrilir; ture ya da izinli degerlere uymayan baslangica doner', () => {
    const { unmount } = ac('/liste?kaliteId=12&arsiv=false&durum=acik', { adres: true, suzgecDegerleri: { durum: ['acik', 'kapali'] } });
    expect(sorgu()).toEqual({ durum: 'acik', kaliteId: 12, arsiv: false, sayfa: 1 });
    unmount();
    ac('/liste?kaliteId=on-iki&arsiv=belki&durum=xyz&metin=mil', { adres: true, suzgecDegerleri: { durum: ['acik', 'kapali'] } });
    expect(sorgu()).toEqual({ metin: 'mil', sayfa: 1 });
  });

  it('sayi ve mantiksal suzgec adrese yazilir, bosaltilinca adresten kalkar', () => {
    ac('/liste', { adres: true });
    act(() => { kanca().suzgecDegistir({ kaliteId: 7, arsiv: true }); });
    expect(adres()).toBe('?kaliteId=7&arsiv=true');
    expect(sorgu()).toEqual({ kaliteId: 7, arsiv: true, sayfa: 1 });
    act(() => { kanca().suzgecDegistir({ kaliteId: '' }); });
    expect(adres()).toBe('?arsiv=true');
  });

  it('adres esitleme kapaliyken adres cubuguna dokunmaz ve adresteki degeri okumaz', () => {
    ac('/liste?sayfa=4&durum=kapali');
    expect(sorgu()).toEqual({ sayfa: 1 });
    bas('ileri'); bas('süz'); bas('sırala');
    expect(sorgu()).toEqual({ durum: 'acik', sayfa: 1, sirala: 'ad', yon: 'artan' });
    expect(adres()).toBe('?sayfa=4&durum=kapali');
  });

  it('adres esitleme acikken durumu adresten okur', () => {
    ac('/liste?sayfa=3&durum=kapali&sirala=ad&yon=azalan&sayfaBoyu=20', { adres: true, sayfaBoyuSecenekleri: [20, 50] });
    expect(sorgu()).toEqual({ durum: 'kapali', sayfa: 3, sayfaBoyu: 20, sirala: 'ad', yon: 'azalan' });
  });

  it('adresten gelen izinsiz siralama alani ve secenekte olmayan sayfa boyu sunucuya gitmez', () => {
    ac('/liste?sayfa=2&sirala=parola&yon=azalan&sayfaBoyu=100000', { adres: true });
    expect(sorgu()).toEqual({ sayfa: 2 });
  });

  it('adres acikken sayfa degisimi gecmise girer, baska parametreye dokunmaz; geri tusu onceki sayfayi getirir', () => {
    ac('/liste?sekme=acik', { adres: true });
    bas('ileri');
    expect(adres()).toBe('?sekme=acik&sayfa=2');
    bas('ileri');
    expect(sorgu()).toEqual({ sayfa: 3 });
    bas('geri');
    expect(sorgu()).toEqual({ sayfa: 2 });
    expect(adres()).toBe('?sekme=acik&sayfa=2');
  });

  it('adres acikken suzgec ve siralama gecmise yeni giris eklemez', () => {
    ac('/liste?sekme=acik', { adres: true });
    bas('ileri');
    bas('süz');
    expect(adres()).toBe('?sekme=acik&durum=acik');
    bas('sırala');
    expect(adres()).toBe('?sekme=acik&durum=acik&sirala=ad&yon=artan');
    // Süzgeç ve sıralama ikinci sayfanın girişini değiştirdi: tek geri basışı açılış adresine döner.
    bas('geri');
    expect(adres()).toBe('?sekme=acik');
    expect(sorgu()).toEqual({ sayfa: 1 });
  });

  it('adres acikken ayni olaydaki art arda degisikliklerin hicbiri kaybolmaz', () => {
    ac('/liste', { adres: true });
    bas('ara ve sırala');
    expect(sorgu()).toEqual({ metin: 'mil', durum: 'acik', sayfa: 1, sirala: 'adet', yon: 'azalan' });
    bas('ileri');
    expect(sorgu()).toEqual({ metin: 'mil', durum: 'acik', sayfa: 2, sirala: 'adet', yon: 'azalan' });
  });

  it('ayni sayfadaki iki liste onekle ayrilir, birbirinin durumunu bozmaz', () => {
    render(
      <MemoryRouter initialEntries={['/emir?kayit.sayfa=4']}>
        <Sonda adres={{ onek: 'emir' }} no=" 1" />
        <Sonda adres={{ onek: 'kayit' }} no=" 2" />
      </MemoryRouter>,
    );
    expect([sorgu(' 1'), sorgu(' 2')]).toEqual([{ sayfa: 1 }, { sayfa: 4 }]);
    bas('ileri 1');
    bas('süz 2');
    expect([sorgu(' 1'), sorgu(' 2')]).toEqual([{ sayfa: 2 }, { durum: 'acik', sayfa: 1 }]);
    expect(adres()).toBe('?emir.sayfa=2&kayit.durum=acik');
  });

  it('adresteki bozuk sayfa ilk sayfa sayilir; taninmayan yon artandir', () => {
    ac('/liste?sayfa=-2&sirala=ad&yon=ters', { adres: true });
    expect(sorgu()).toEqual({ sayfa: 1, sirala: 'ad', yon: 'artan' });
  });

  it('baslangic siralamasi adrese yazilmaz; kaldirilinca bos deger olarak tasinir', () => {
    const siralama: Siralama = { alan: 'ad', yon: 'azalan' };
    ac('/liste', { adres: true, siralama });
    expect(sorgu()).toEqual({ sayfa: 1, sirala: 'ad', yon: 'azalan' });
    expect(adres()).toBe('');
    bas('sırala');
    expect(sorgu()).toEqual({ sayfa: 1 });
    expect(adres()).toBe('?sirala=');
  });
});

// Cevapları testin elinde olan sayfalı liste; `firma` listenin durumunda olmayan süzgeçtir.
let bekleyenler: { anahtar: string; coz: (toplam: number, sayfa?: number) => void }[] = [];
function CubukSonda({ firma }: { firma?: number }) {
  const liste = useListeDurumu({ suzgecler: { metin: '' }, siralamaAlanlari: ['ad'], adres: true });
  const anahtar = ['liste', { ...liste.sorgu, firma }];
  const l = useQuery({
    queryKey: anahtar,
    placeholderData: sayfaDegisirkenTut(anahtar),
    queryFn: () => new Promise<{ sayfa: number; sayfaBoyu: number; toplam: number }>((coz) => { bekleyenler.push({ anahtar: JSON.stringify(anahtar), coz: (toplam, sayfa = liste.sayfa) => { coz({ sayfa, sayfaBoyu: 50, toplam }); } }); }),
  });
  useSayfaEsitle(liste, l);
  const cubuk = liste.sayfalama(l.data);
  const git = useNavigate();
  return (
    <>
      <output data-testid="cubuk">{cubuk ? `${cubuk.sayfa}/${cubuk.toplam}` : 'yok'}</output>
      {cubuk && <button onClick={() => cubuk.degistir(cubuk.sayfa + 1)}>sonraki</button>}
      <button onClick={() => liste.suzgecDegistir({ metin: 'mil' })}>ara</button>
      <button onClick={() => liste.siralamaDegistir({ alan: 'ad', yon: 'artan' })}>sırala</button>
      <button onClick={() => { void git(-1); }}>geri</button>
    </>
  );
}

describe('sayfalama ve sayfaDegisirkenTut', () => {
  const cubuk = () => screen.getByTestId('cubuk').textContent;
  const cevapla = (toplam: number) => act(async () => { for (const b of bekleyenler.splice(0)) b.coz(toplam); await Promise.resolve(); });
  const kur = async () => {
    bekleyenler = [];
    const istemci = new QueryClient();
    const sar = (firma?: number) => (
      <QueryClientProvider client={istemci}><MemoryRouter initialEntries={['/liste']} useTransitions={false}><CubukSonda {...(firma === undefined ? {} : { firma })} /></MemoryRouter></QueryClientProvider>
    );
    const { rerender } = render(sar());
    expect(cubuk()).toBe('yok');
    await cevapla(500);
    await waitFor(() => { expect(cubuk()).toBe('1/500'); });
    return (firma: number) => { rerender(sar(firma)); };
  };

  it('onceki sayfanin cevabi basisla ayni anda gelince liste geri atmaz; sunucu son sayfaya cekince liste oraya gider', async () => {
    await kur();
    bas('sonraki');
    expect(cubuk()).toBe('2/500');
    const dugme = screen.getByRole('button', { name: 'sonraki' });
    // İkinci sayfanın cevabı geldi ama daha çizilmedi; üçüncü sayfa bu arada istendi.
    await act(async () => {
      bekleyenler.splice(0)[0]!.coz(500);
      for (let i = 0; i < 10; i++) await Promise.resolve();
      fireEvent.click(dugme);
    });
    expect(cubuk()).toBe('3/500');
    // Kayıt silinmiş: üçüncü sayfa artık yok, sunucu ikinciyi verir.
    await act(async () => { bekleyenler.splice(0)[0]!.coz(80, 2); await Promise.resolve(); });
    await waitFor(() => { expect(cubuk()).toBe('2/500'); });
    await cevapla(80);
    await waitFor(() => { expect(cubuk()).toBe('2/80'); });
  });

  it('yeni sayfa yuklenirken cubuk ve dugmesi yerinde durur, istenen sayfayi yazar; ikinci basis bir sonraki sayfaya, geri tusu bir oncekine gider', async () => {
    await kur();
    const dugme = screen.getByRole('button', { name: 'sonraki' });
    bas('sonraki');
    expect(cubuk()).toBe('2/500');
    fireEvent.click(dugme);
    expect(cubuk()).toBe('3/500');
    expect(screen.getByRole('button', { name: 'sonraki' })).toBe(dugme);
    await cevapla(480);
    await waitFor(() => { expect(cubuk()).toBe('3/480'); });
    bas('geri');
    expect(cubuk()?.startsWith('2/')).toBe(true);
  });

  it('siralama degisince onceki cevap durur; suzgec ya da listenin baska suzgeci degisince durmaz', async () => {
    const firmaSec = await kur();
    bas('sırala');
    expect(cubuk()).toBe('1/500');
    await cevapla(500);
    bas('ara');
    expect(cubuk()).toBe('yok');
    await cevapla(20);
    await waitFor(() => { expect(cubuk()).toBe('1/20'); });
    firmaSec(8);
    expect(cubuk()).toBe('yok');
  });
});
