import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { KontrolListesiCevabi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import type { GunPlaniCevabi, Is, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { varsayilanAdim } from './SevkiyatPlani.tsx';
import { fazlaSevkSorusu, GUN_PLANI } from './test-verisi.ts';
import { YukleAdimi } from './YukleAdimi.tsx';

const DEPOCU: Kullanici = { id: 5, ad: 'Deneme Depocu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.is-yaz', 'stok.cikis'] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const kalem = (k: Partial<TumIsSatiri>): TumIsSatiri => ({
  anahtar: 'kalem:31', kalemId: 31, kaynak: 'urun', yon: 'gidis', asama: 'depoda', hazirTarihi: null, istenenTarih: null, uretimEmriId: null, emirNo: null,
  isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: null, malzemeNo: null, malzemeAd: 'Deneme mamul', adet: '3.0000', firmaId: null, firmaAd: null,
  noktaId: null, tasima: 'biz', elleTuru: null, aciklama: null, is: { id: 1, tarih: GUN_PLANI.tarih, durum: 'yolda', tetiklendi: '2026-10-08T08:00:00+03:00' },
  depo: null, erken: null, sonYazan: null, bagliAnahtar: null, ...k,
}) as TumIsSatiri;

function kur(fazla = false, kontrol?: KontrolListesiCevabi, islemler = DEPOCU.islemler) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    istekler.push({ yontem: ayar?.method ?? 'GET', yol, govde: ayar?.body ? JSON.parse(String(ayar.body)) : undefined });
    if (yol === '/oturum') return json(200, { kullanici: { ...DEPOCU, islemler } } satisfies OturumCevabi);
    if (kontrol && yol.startsWith('/sevkiyat/kontrol-listesi?')) return json(200, kontrol);
    if (yol === '/stok/depo-sevk/31/cikis') return fazla && !String(ayar?.body).includes('fazlaOnayi') ? json(409, fazlaSevkSorusu({})) : json(200, { uyarilar: [] });
    if (yol === '/sevkiyat/isler/belge-no') return json(200, { isler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}
function ac(onayli: boolean, isEk: Record<number, Partial<Is>> = { 3: { durum: 'tamamlandi' } }, kalemler: TumIsSatiri[] = [kalem({})], isYazabilir = true) {
  const isler = new Map(GUN_PLANI.isler.map((x) => [x.id, { ...x, durum: 'yolda' as const, ...isEk[x.id] } as Is]));
  // Teslimata çevrilen işin alış ucu yoktur.
  const rotalar = GUN_PLANI.rotalar.map((r) => ({ ...r, ogeler: r.ogeler.filter((o) => !('isId' in o) || !o.alis || isler.get(o.isId)?.tur !== 'teslimat') }));
  const veri = { ...GUN_PLANI, rotalar, onaylandi: onayli ? '2026-10-08T07:00:00+03:00' : null } as GunPlaniCevabi;
  const noktalar = new Map(GUN_PLANI.noktalar.map((n) => [n.id, n]));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
    <YukleAdimi veri={veri} isler={isler} noktalar={noktalar} kalemler={new Map(kalemler.map((k) => [k.is!.id, [k]]))} aracsiz={[]} onayli={onayli} isYazabilir={isYazabilir} />
  </MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Yükle adımı ekranı (Test T6)', () => {
  it('onaysız planda yükleme başlamaz', () => {
    kur();
    ac(false);
    expect(screen.getByText(/Yükleme plan onaylanınca başlar/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Çıkış yap' })).toBeNull();
  });

  it('4935: ortak duraktaki her satır kendi yükünü yazar', async () => {
    kur();
    ac(true, { 1: { agirlikKilogram: null, paletSayisi: 2 }, 3: { agirlikKilogram: '40', paletSayisi: null } });
    const duraklar = within(await screen.findByRole('region', { name: 'Kamyonet 1' })).getAllByRole('listitem');
    expect(duraklar[2]!.textContent).toContain('ağırlık bilinmiyor · 2 palet');
    expect(duraklar[3]!.textContent).toContain('40 kg · palet bilinmiyor');
  });

  it('çıkış bekleyen durakta "Çıkış yap" depo çıkışını ister; tamamlanmış ve alım durağında irsaliye düğmesi yok; yoldaki durağın irsaliye no\'su sürümle yazılır', async () => {
    const istekler = kur();
    ac(true);
    const arac = await screen.findByRole('region', { name: 'Kamyonet 1' });
    const duraklar = within(arac).getAllByRole('listitem');
    // Rota sırası: iş 3'ün alışı (tamamlandı), iş 2 (alım), iş 1 (teslimat, çıkış bekliyor), aynı durakta iş 3'ün bırakışı.
    expect(duraklar.map((d) => d.firstElementChild!.textContent)).toEqual(['1', '2', '3', '']);
    expect(within(arac).getByText('3 durak')).toBeTruthy();
    expect(within(duraklar[3]!).queryByRole('button', { name: /İrsaliye no|Değiştir/ })).toBeNull();
    expect(within(duraklar[0]!).queryByRole('button', { name: /İrsaliye no|Değiştir/ })).toBeNull();
    expect(within(duraklar[1]!).queryByRole('button', { name: /İrsaliye no|Değiştir/ })).toBeNull();
    fireEvent.click(await within(duraklar[2]!).findByRole('button', { name: 'Çıkış yap' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/stok/depo-sevk/31/cikis']));
    fireEvent.click(within(duraklar[2]!).getByRole('button', { name: 'Değiştir' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText('İrsaliye no'), { target: { value: ' DENEME-IRS-9 ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').at(-1)).toMatchObject({ yol: '/sevkiyat/isler/belge-no', govde: { isler: [{ id: 1, belgeNo: 'DENEME-IRS-9', surum: 1 }] } }));
  });

  it('4935: aynı durağın aynı firmaya giden iki kalemi tek düğmeyle numaralanır; pencere ikisinin de değişeceğini söyler, ayrı da yazılır', async () => {
    const istekler = kur();
    const satis = (id: number, adet: string) => kalem({ anahtar: `kalem:${String(id)}`, kalemId: id, adet, firmaId: 1, asama: 'tamamlandi', is: { id, tarih: GUN_PLANI.tarih, durum: 'yolda', tetiklendi: null } });
    ac(true, { 3: { tur: 'teslimat', belgeNo: 'DENEME-1' } }, [satis(1, '4.0000'), satis(3, '6.0000')]);
    const dugmeler = await screen.findAllByRole('button', { name: 'Değiştir' });
    expect(dugmeler).toHaveLength(1);
    const gonderilen = () => istekler.filter((i) => i.yontem === 'POST').map((i) => (i.govde as { isler: { id: number; belgeNo: string | null }[] }).isler.map((x) => [x.id, x.belgeNo]));
    fireEvent.click(dugmeler[0]!);
    let pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/2 kalemin numarası birlikte değişir: Deneme mamul · 4 adet; Deneme mamul · 6 adet/)).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText('İrsaliye no'), { target: { value: '' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen()).toEqual([[[1, null], [3, null]]]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Değiştir' }));
    pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kalemlere ayrı numara yaz' }));
    fireEvent.change(within(pencere).getByLabelText(/6 adet/), { target: { value: 'DENEME-2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen().at(-1)).toEqual([[1, 'DENEME-1'], [3, 'DENEME-2']]));
  });

  it('4935: durakta tek kalemin numarası eksikse satırında yazar, pencere hangi kaleme yazılacağını söyler', async () => {
    const istekler = kur();
    const satis = (id: number, adet: string) => kalem({ anahtar: `kalem:${String(id)}`, kalemId: id, adet, firmaId: 1, asama: 'tamamlandi', is: { id, tarih: GUN_PLANI.tarih, durum: 'yolda', tetiklendi: null } });
    ac(true, { 1: { yapilamadiSayisi: 1, sonYapilamadiTarihi: '2026-10-07' }, 3: { tur: 'teslimat', belgeNo: null } }, [satis(1, '4.0000'), satis(3, '6.0000')]);
    const satirlar = within(await screen.findByRole('region', { name: 'Kamyonet 1' })).getAllByRole('listitem');
    expect(satirlar.map((s) => within(s).queryByText('İrs. eksik') !== null)).toEqual(satirlar.map((_, i) => i === satirlar.length - 1));
    fireEvent.click(screen.getByRole('button', { name: 'İrsaliye no' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('Yazılacak kalem: Deneme mamul · 6 adet.')).toBeTruthy();
    expect(within(pencere).getByText(/kalan numara: DENEME-1 \(Deneme mamul · 4 adet\)\. O kalemin numarası değişmez/)).toBeTruthy();
    expect((within(pencere).getByLabelText('İrsaliye no') as HTMLInputElement).value).toBe('');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Aynı numarayı kullan' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').at(-1)?.govde).toMatchObject({ isler: [{ id: 3, belgeNo: 'DENEME-1' }] }));
  });

  it('4935: durakta hiç numara yokken kalem ayrıca "eksik" diye işaretlenmez', async () => {
    kur();
    const satis = (id: number) => kalem({ anahtar: `kalem:${String(id)}`, kalemId: id, firmaId: 1, asama: 'tamamlandi', is: { id, tarih: GUN_PLANI.tarih, durum: 'yolda', tetiklendi: null } });
    ac(true, { 1: { belgeNo: null }, 3: { tur: 'teslimat', belgeNo: null } }, [satis(1), satis(3)]);
    expect(await screen.findByRole('button', { name: 'İrsaliye no' })).toBeTruthy();
    expect(screen.queryByText('İrs. eksik')).toBeNull();
  });

  it('4935: kontrol listesi durağın ilk satırında durumunu yazar ve açılır; okuyan doldurulmamış listeyi yalnız görür', async () => {
    const maddeler = [{ id: 1, metin: 'Belge kondu' }];
    kur(false, { maddeler, durumlar: [] });
    ac(true, {});
    const arac = await screen.findByRole('region', { name: 'Kamyonet 1' });
    const dugmeler = await within(arac).findAllByRole('button', { name: 'Kontrol listesi bekliyor' });
    // İş 3'ün alışı ve iş 1 ile iş 3'ün ortak bırakışı; alım durağı mal vermez.
    expect(within(arac).getAllByRole('listitem').map((d) => within(d).queryByRole('button', { name: /Kontrol listesi/ }) !== null)).toEqual([true, false, true, false]);
    expect(within(arac).getByText(/2 kontrol listesi bekliyor/)).toBeTruthy();
    fireEvent.click(dugmeler[1]!);
    expect(await screen.findByRole('checkbox', { name: 'Belge kondu' })).toBeTruthy();
    cleanup();
    // Başka eksiği kalmayan aracı yalnız liste bekletir; eksik doldurulan liste bekletmez.
    const yuklu = { 1: { belgeNo: 'ORN-IRS-1' }, 3: { belgeNo: 'ORN-IRS-3' } };
    kur(false, { maddeler, durumlar: [] });
    ac(true, yuklu, []);
    expect(await screen.findByText('2 kontrol listesi bekliyor')).toBeTruthy();
    expect(screen.queryByText('Yola hazır')).toBeNull();
    cleanup();
    const kayit = { zaman: '2026-10-08T09:00:00+03:00', kisiAd: 'Deneme Depocu', not: null, teslimdenSonra: false, maddeler: [{ metin: 'Belge kondu', isaretli: false }] };
    kur(false, { maddeler, durumlar: [1, 3].map((isId) => ({ isId, kalemId: null, anahtar: `durak:${String(isId)}`, durum: 'eksik', eksik: 1, kayit })) });
    ac(true, yuklu, []);
    expect(await screen.findAllByRole('button', { name: 'Kontrol listesinde 1 eksik' })).toHaveLength(2);
    expect(screen.getByText('Yola hazır')).toBeTruthy();
    cleanup();
    kur(false, { maddeler, durumlar: [] }, ['sayfa.sevkiyat', 'sevkiyat.oku']);
    ac(true, {}, [kalem({})], false);
    expect(await screen.findAllByText('Kontrol listesi bekliyor')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Kontrol listesi/ })).toBeNull();
  });

  it('4819: çıkan adet siparişi aşarsa sorulur; vazgeçince ileti yok, onaylanınca çıkış yapılır', async () => {
    const istekler = kur(true);
    ac(true);
    const cikis = await screen.findByRole('button', { name: 'Çıkış yap' });
    fireEvent.click(cikis);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(cikis.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByText(/Son çıkış yapıldı|onay ister/)).toBeNull();
    fireEvent.click(cikis);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText('Son çıkış yapıldı.')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(3);
  });
});

describe('varsayılan adım (Test T7)', () => {
  const yok = { cikis: 0, hazirDegil: 0, irsaliye: 0, liste: 0 };
  it('onaylı planda çıkış bekleyen varsa Yükle, yoksa Teslim; boş planda sevke hazır kayıt olsa da Araca ver (4316: Hazırla adımı yok)', () => {
    expect(varsayilanAdim({ veri: GUN_PLANI, onayli: true, yerlesen: 3, sevkeHazir: 0, yuk: { cikis: 1, hazirDegil: 0, irsaliye: 0, liste: 0 } })).toBe('yukle');
    expect(varsayilanAdim({ veri: GUN_PLANI, onayli: true, yerlesen: 3, sevkeHazir: 0, yuk: { cikis: 0, hazirDegil: 1, irsaliye: 0, liste: 0 } })).toBe('yukle');
    expect(varsayilanAdim({ veri: GUN_PLANI, onayli: true, yerlesen: 3, sevkeHazir: 0, yuk: { ...yok, liste: 1 } })).toBe('yukle');
    expect(varsayilanAdim({ veri: GUN_PLANI, onayli: true, yerlesen: 3, sevkeHazir: 2, yuk: yok })).toBe('teslim');
    const bos = { ...GUN_PLANI, bekleyen: [] } as GunPlaniCevabi;
    expect(varsayilanAdim({ veri: bos, onayli: false, yerlesen: 0, sevkeHazir: 2, yuk: yok })).toBe('dagit');
    expect(varsayilanAdim({ veri: bos, onayli: false, yerlesen: 0, sevkeHazir: 0, yuk: yok })).toBe('dagit');
  });
});
