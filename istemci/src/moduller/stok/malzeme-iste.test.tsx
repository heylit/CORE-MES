import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IsMalzemeleriCevabi, OkutCozCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { MalzemeIste } from './MalzemeIste.tsx';
import { json, kontrolKutusu, kontrolSatirlari, onayla, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const OPERATOR: Kullanici = { id: 9, ad: 'ORN Operatör', islemler: ['stok.istek'] };
const KUTU: TeslimKutusuCevabi = {
  gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 2, kod: 'F2', ad: 'ORN Freze' }], hedefIstasyonlar: [{ id: 1, kod: 'T1', ad: 'ORN Torna' }, { id: 2, kod: 'F2', ad: 'ORN Freze' }],
  depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: 2, harita: null, zemin: null,
};
type Is = IsMalzemeleriCevabi['isler'][number];
const girdi = (malzemeId: number, ek: Partial<Is['malzemeler'][number]> = {}): Is['malzemeler'][number] => ({
  malzemeId, kod: `ORN-${String(malzemeId)}`, ad: `ORN girdi ${String(malzemeId)}`, birim: 'adet', birAdet: '1', gereken: '10', istasyonda: '4', eksik: true, tasinan: false, yerler: [], istek: null, ...ek,
});
const is = (id: number, malzemeler: Is['malzemeler'], ek: Partial<Is> = {}): Is => ({ uretimEmriId: id, emirNo: `ORN-UE-${String(id)}`, urunAd: `ORN parça ${String(id)}`, opNo: 20, adimAd: 'ORN adım', calisiyor: false, kalanAdet: 10, malzemeler, ...ek });
const EKSIK = 'İşinizde eksik';

let sorgular: QueryClient;
function ciz(isler: Is[], yollar: Parameters<typeof sunucuKur>[1] = {}, kutu: Partial<TeslimKutusuCevabi> = {}) {
  const istekler = sunucuKur(OPERATOR, {
    'GET /stok/teslim-kutusu': () => json(200, { ...KUTU, ...kutu }), 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler }), 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }),
    'POST /stok/teslim-kutusu/is-malzemeleri/iste': () => json(200, { isler }), 'GET /stok/teslim-kutusu/malzeme-yerleri': () => json(200, { depo: '12', istasyonlar: [] }), ...yollar,
  });
  // Ekran teslim kutusu okunduktan sonra çizilir; istasyon adı ilk çizimde bellidir.
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  sorgular = istemci;
  istemci.setQueryData(TESLIM_KUTUSU, { ...KUTU, ...kutu });
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici>
    <MalzemeIste kutu={{ ...KUTU, ...kutu }} okunan={null} istasyonId={2} /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istekler;
}
const okut = (kod: string) => { for (const h of kod) fireEvent.keyDown(window, { key: h }); fireEvent.keyDown(window, { key: 'Enter' }); };

describe('Malzeme iste: bana getirsinler', () => {
  it('işin eksiği en üstte, çalışan iş önce; tek düğme eksik miktarı ister, hepsi birlikte de istenir', async () => {
    const istekler = ciz([is(1, [girdi(11)]), is(2, [girdi(21, { gereken: '7' }), girdi(22, { eksik: false, istasyonda: '10' })], { calisiyor: true })]);
    const b = await screen.findByRole('region', { name: EKSIK });
    expect(within(b).getAllByRole('listitem').map((x) => x.textContent)).toEqual([expect.stringContaining('ORN girdi 21ORN parça 2, OP 20'), expect.stringContaining('ORN girdi 11ORN parça 1, OP 20')]);
    fireEvent.click(within(b).getByRole('button', { name: 'ORN girdi 21: 3 adet iste' }));
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([['ORN girdi 21', 'ORN parça 2 · ORN-UE-2', '3 adet', 'Depo → ORN Freze']]);
    await onayla();
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toMatchObject([{ istasyonId: 2, uretimEmriId: 2, opNo: 20, malzemeId: 21, beklenenMiktar: '3.000' }]));
    fireEvent.click(await within(await screen.findByRole('region', { name: EKSIK })).findByRole('button', { name: 'Hepsini iste (2)' }));
    expect(kontrolSatirlari(await kontrolKutusu())).toHaveLength(2);
  });

  it('istenmiş girdi eksikte yok; önceki operasyonun parçası istenmez, durduğu istasyondan alınır', async () => {
    const yer = { konumId: 30, konum: 'ORN Torna', istasyonId: 1, miktar: '6', buEmrin: true, tur: 'istasyon' as const };
    ciz([is(1, [girdi(11, { istek: { id: 5, no: 'ORN-MI-5', durum: 'acik' } }), girdi(12, { tasinan: true }), girdi(13, { tasinan: true, yerler: [yer] })])]);
    const l = within(await screen.findByRole('region', { name: EKSIK })).getAllByRole('listitem');
    expect(l).toHaveLength(2);
    expect(l[0]!.textContent).toContain('Önceki operasyonun parçası');
    expect(within(l[0]!).queryByRole('button')).toBeNull();
    fireEvent.click(within(l[1]!).getByRole('button', { name: /ORN Torna istasyonundan al/ }));
    expect(kontrolSatirlari(await kontrolKutusu())[0]).toEqual(['ORN girdi 13', 'ORN parça 1 · ORN-UE-1', '6 adet', 'ORN Torna → ORN Freze']);
  });

  it('altıdan çok eksikte kalanı açılır; toplu düğme görünmeyen satırı yazmaz', async () => {
    ciz([is(1, Array.from({ length: 8 }, (_, i) => girdi(i + 1)))]);
    const b = await screen.findByRole('region', { name: EKSIK });
    expect(within(b).getAllByRole('listitem')).toHaveLength(6);
    expect(within(b).queryByRole('button', { name: /Hepsini iste/ })).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: '2 tane daha' }));
    expect(within(b).getAllByRole('listitem')).toHaveLength(8);
    expect(within(b).getByRole('button', { name: 'Hepsini iste (8)' })).toBeTruthy();
  });

  it('etiketten bulunan malzeme seçili gelir; başkasının açık isteği yazar; artı ve eksi miktarı değiştirir', async () => {
    const baska = (id: number, ad: string, miktar: string) => ({ id, no: `ORN-MI-${String(id)}`, kisi: { ad, ben: false }, nereye: 'ORN Torna', emirNo: null, miktar, acilis: '2026-12-24T08:00:00Z' });
    const coz: OkutCozCevabi = { tur: 'malzeme', malzeme: { id: 7, kod: 'ORN-7', ad: 'ORN sac', birim: 'kg', tur: 'hammadde' }, parti: null, yerler: [], digerIstasyonlar: [], baskaSepetler: [] };
    const istekler = ciz([], {
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, coz),
      'GET /stok/istek-malzemeleri': () => json(200, { malzemeler: [{ id: 7, kod: 'ORN-7', ad: 'ORN sac', birim: 'kg', tur: 'hammadde', kullanilabilir: '12', statuler: [] }] }),
      'GET /stok/teslim-kutusu/malzeme-yerleri': () => json(200, { depo: '12', istasyonlar: [], baskalari: [baska(1, 'ORN Ali', '4'), baska(2, 'ORN Can', '2'), baska(3, 'ORN Ece', '1')], baskaSayisi: 3 }),
      'POST /stok/malzeme-istekleri/ac': () => json(200, {}),
    });
    await screen.findByLabelText('Malzeme ara');
    okut('MLZ:7');
    const f = await screen.findByRole('form', { name: 'ORN sac' });
    expect(await within(f).findByText(/Zaten istendi: ORN Ali, 4 kg · ORN Can, 2 kg · 1 istek daha/)).toBeTruthy();
    const kac = within(f).getByLabelText<HTMLInputElement>('Miktar (kg)');
    expect(kac.value).toBe('1');
    expect(within(f).getByRole<HTMLButtonElement>('button', { name: 'Azalt: miktar (kg)' }).disabled).toBe(true);
    fireEvent.change(kac, { target: { value: '1200,5' } });
    fireEvent.click(within(f).getByRole('button', { name: 'Artır: miktar (kg)' }));
    // Binlik ayırıcı yazılsaydı geri okunurken ondalık sanılırdı.
    expect(kac.value).toBe('1201,5');
    fireEvent.click(within(f).getByRole('button', { name: 'İste' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 7, miktar: '1201.5', istasyonId: 2 }));
  });
});

describe('Malzeme iste: kendim alıyorum', () => {
  const malzeme = (ad: string): OkutCozCevabi => ({ tur: 'malzeme', malzeme: { id: 7, kod: 'ORN-7', ad, birim: 'adet', tur: 'yarimamul' }, parti: null, yerler: [], digerIstasyonlar: [], baskaSepetler: [] });
  const yer = (istasyonId: number | null, ad: string): OkutCozCevabi => ({ tur: 'yer', yer: { konumId: 30, kod: 'T1', ad, tur: istasyonId === null ? 'raf_gozu' : 'istasyon', istasyonId }, satirlar: null, baskaSepetler: [] });
  const satir = (partiId: number, miktar: string) => ({ partiId, partiEtiketi: `ORN-LT-${String(partiId)}`, statuId: null, uretimEmriId: null, miktar });
  const adimlar = () => within(screen.getByRole('list', { name: 'Nerede' })).getAllByRole('listitem').map((x) => x.getAttribute('data-hal'));

  it('sıra önemli değildir: kendi istasyonu ve raf reddedilir, yer önce okutulsa da olur; iki lottan seçilenin miktarı gelir', async () => {
    const sira = [yer(2, 'ORN Freze'), yer(null, 'ORN Raf'), yer(1, 'ORN Torna'), malzeme('ORN mil')];
    const istekler = ciz([], {
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, sira.shift()),
      'GET /stok/teslim-kutusu/okutarak-al': () => json(200, { malzeme: { id: 7, kod: 'ORN-7', ad: 'ORN mil', birim: 'adet' }, yer: { konumId: 30, istasyonId: 1, kod: 'T1', ad: 'ORN Torna' }, satirlar: [satir(1, '1500'), satir(2, '3')] }),
      'POST /stok/teslim-kutusu/okutarak-al': () => json(200, { teslim: {} }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kendim alıyorum' }));
    expect(adimlar()).toEqual(['simdi', 'bekliyor', 'bekliyor']);
    okut('LOC:F2');
    expect((await screen.findByRole('alert')).textContent).toContain('Bu sizin istasyonunuz');
    okut('LOC:RAF');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Malzemenin ya da lotun etiketini okutun'));
    okut('LOC:T1');
    await screen.findByText('Aldığınız yer');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(adimlar()).toEqual(['simdi', 'bitti', 'bekliyor']);
    okut('MLZ:7');
    const lot = await screen.findByRole('group', { name: 'Hangi lot' });
    expect(adimlar()).toEqual(['bitti', 'bitti', 'simdi']);
    const kac = screen.getByLabelText<HTMLInputElement>('Alınan miktar');
    expect(kac.value).toBe('1500');
    fireEvent.click(within(lot).getByRole('button', { name: /ORN-LT-2/ }));
    await waitFor(() => expect(kac.value).toBe('3'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Artır: alınan miktar' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Al' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ kod: 'MLZ:7', yerKodu: 'LOC:T1', istasyonId: 2, partiId: 2, miktar: '3' }));
    expect(await screen.findByText(/ORN mil, 3 adet\. ORN Torna istasyonuna haber gitti/)).toBeTruthy();
    expect(adimlar()).toEqual(['simdi', 'bekliyor', 'bekliyor']);
  });

  it('yazılan miktar ve seçilen lot yenilemede değişmez; lot oradan kalkarsa söyler, başka lot seçilince o lotun miktarı gelir', async () => {
    const sira = [malzeme('ORN mil'), yer(1, 'ORN Torna')];
    let satirlar = [satir(1, '10'), satir(2, '0.5')];
    ciz([], {
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, sira.shift()),
      'GET /stok/teslim-kutusu/okutarak-al': () => json(200, { malzeme: { id: 7, kod: 'ORN-7', ad: 'ORN mil', birim: 'kg' }, yer: { konumId: 30, istasyonId: 1, kod: 'T1', ad: 'ORN Torna' }, satirlar }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kendim alıyorum' }));
    okut('MLZ:7');
    await screen.findByText('ORN mil');
    okut('LOC:T1');
    const kac = await screen.findByLabelText<HTMLInputElement>('Alınan miktar');
    const yenile = async (s: typeof satirlar) => { satirlar = s; await act(async () => { await sorgular.invalidateQueries({ queryKey: TESLIM_KUTUSU }); }); };
    // Yazılmamışsa kutu oradaki miktarı izler.
    await yenile([satir(1, '9'), satir(2, '0.5')]);
    await waitFor(() => expect(kac.value).toBe('9'));
    fireEvent.change(kac, { target: { value: '3' } });
    await yenile([satir(2, '0.5'), satir(1, '8')]);
    await screen.findByText('Burada 8 kg var');
    expect(kac.value).toBe('3');
    await yenile([satir(2, '0.5')]);
    expect((await screen.findByRole('alert')).textContent).toBe('Seçtiğiniz lot artık orada değil. Başka lot seçin.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Al' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /ORN-LT-2/ }));
    expect(kac.value).toBe('0,5');
    // Birden az duranda artırma oradakini aşmaz.
    fireEvent.change(kac, { target: { value: '0,2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Artır: alınan miktar' }));
    expect(kac.value).toBe('0,5');
  });

  it('oradaki serbest değilse söyler; çarpı ile yer silinince okuyucu geri gelir, malzeme kalır', async () => {
    const sira = [malzeme('ORN mil'), yer(1, 'ORN Torna')];
    ciz([], {
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, sira.shift()),
      'GET /stok/teslim-kutusu/okutarak-al': () => json(200, { malzeme: { id: 7, kod: 'ORN-7', ad: 'ORN mil', birim: 'adet' }, yer: { konumId: 30, istasyonId: 1, kod: 'T1', ad: 'ORN Torna' }, satirlar: [] }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kendim alıyorum' }));
    okut('MLZ:7');
    await screen.findByText('ORN mil');
    okut('LOC:T1');
    expect((await screen.findByRole('alert')).textContent).toBe('ORN Torna istasyonunda bu malzemeden serbest yok.');
    expect(screen.queryByLabelText('Kod')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN Torna, çıkar' }));
    expect(screen.getByLabelText('Kod')).toBeTruthy();
    expect(screen.getByText('ORN mil')).toBeTruthy();
  });
});
