import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { DurakIsi } from '#paylasilan/sevk-duragi.ts';
import type { EksikListe, KontrolDurumu, KontrolKaydi, KontrolListesiCevabi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import type { TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { GUN_PLANI } from './test-verisi.ts';
import { durakListesi, kayittanIsaretler } from './kontrol-listesi.ts';
import { KontrolMaddeleri } from './KontrolMaddeleri.tsx';
import { TumIsler } from './TumIsler.tsx';
import { Yukleme } from './Yukleme.tsx';

// 4935 (SVK-6 a): sevkiyat kontrol listesi. Maddeler ve kayıtlar uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const M = [{ id: 1, metin: 'Etiket yapıştırıldı' }, { id: 2, metin: 'Belge kondu' }];
const YAZAR: Islem[] = ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.is-yaz', 'sevkiyat.tanim-yaz', 'stok.cikis'];
const kayit = (isaretli: boolean[], ek: Partial<KontrolKaydi> = {}): KontrolKaydi => ({
  zaman: '2026-10-08T09:00:00+03:00', kisiAd: 'Deneme Depocu', not: null, teslimdenSonra: false, maddeler: M.map((m, i) => ({ metin: m.metin, isaretli: isaretli[i]! })), ...ek,
});
const durum = (isId: number, isaretli: boolean[] | null): KontrolDurumu => ({
  isId, kalemId: null, anahtar: 'durak:1', durum: isaretli === null ? 'listesiz' : isaretli.every(Boolean) ? 'tam' : 'eksik',
  eksik: (isaretli ?? []).filter((x) => !x).length, kayit: isaretli === null ? null : kayit(isaretli),
});
type Yanit = (govde: unknown) => Response;
function kur(yanitlar: Record<string, Yanit>, islemler: Islem[] = YAZAR) {
  const istekler: { anahtar: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const anahtar = `${ayar?.method ?? 'GET'} ${adres.replace('/api', '').split('?')[0]!}`;
    const govde = ayar?.body ? JSON.parse(String(ayar.body)) as unknown : undefined;
    istekler.push({ anahtar, govde });
    if (anahtar === 'GET /oturum') return json(200, { kullanici: { id: 5, ad: 'Deneme Depocu', islemler } });
    return yanitlar[anahtar]?.(govde) ?? json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return { istekler, govdeler: (anahtar: string) => istekler.filter((i) => i.anahtar === anahtar).map((i) => i.govde) };
}
const ac = (oge: React.ReactNode, adres = '/') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>{oge}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
const degistiReddi = () => json(409, { kod: 'CAKISMA', mesaj: 'Kontrol listesinin maddeleri değişti.', ayrinti: { neden: 'kontrol-listesi-degisti' } });

describe('durağın listesi', () => {
  const is = (id: number, tur: DurakIsi['tur'] = 'teslimat'): DurakIsi => ({ id, tur, alisNoktasiId: null, birakisNoktasiId: 2, belgeNo: null, yapilamadiSayisi: 0 });
  const durak = (isler: DurakIsi[], alis = false) => ({ alis, isler });
  const c = (durumlar: KontrolDurumu[], maddeler = M): KontrolListesiCevabi => ({ maddeler, durumlar });

  it('giden mal ister: bırakışta teslimat, alışta yalnız aktarma; madde yoksa kaydı olmayan durak beklemez', () => {
    expect(durakListesi(durak([is(1), is(2, 'aktarma')]), c([]))).toMatchObject({ isIdleri: [1], durum: 'bekliyor' });
    expect(durakListesi(durak([is(1, 'alim'), is(2, 'aktarma')], true), c([]))).toMatchObject({ isIdleri: [2] });
    expect(durakListesi(durak([is(1, 'alim')], true), c([]))).toBeNull();
    expect(durakListesi(durak([is(1)]), c([], []))).toBeNull();
    expect(durakListesi(durak([is(1)]), undefined)).toBeNull();
    expect(durakListesi(durak([is(1)]), c([durum(1, [true, false])], []))).toMatchObject({ durum: 'eksik', eksik: 1 });
  });

  it('durağın durumu en kötü işininkidir: listesiz teslim, sonra bekleyen, sonra eksik', () => {
    const d = durak([is(1), is(2)]);
    expect(durakListesi(d, c([durum(1, [true, true]), durum(2, [true, true])]))?.durum).toBe('tam');
    expect(durakListesi(d, c([durum(1, [true, true]), durum(2, [false, true])]))).toMatchObject({ durum: 'eksik', eksik: 1 });
    expect(durakListesi(d, c([durum(1, [false, true])]))?.durum).toBe('bekliyor');
    expect(durakListesi(d, c([durum(1, null), durum(2, [true, true])]))?.durum).toBe('listesiz');
  });

  it('kaydın işaretleri metinle taşınır: metni değişen madde işaretsiz gelir', () => {
    expect(kayittanIsaretler([{ id: 9, metin: 'Belge kondu' }, { id: 1, metin: 'Etiket okunuyor' }], kayit([true, true]))).toEqual([9]);
    expect(kayittanIsaretler(M, null)).toEqual([]);
  });
});

describe('Yükleme: durağı bitirirken', () => {
  const PLAN = { ...GUN_PLANI, onaylandi: '2026-10-08T07:00:00+03:00', isler: GUN_PLANI.isler.map((i) => ({ ...i, belgeNo: i.id === 3 ? 'ORN-IRS-3' : null })) };
  const yukleme = (liste: () => Response, ek: Record<string, Yanit> = {}) => kur({
    [`GET /sevkiyat/tum-isler`]: () => json(200, { satirlar: [] }), 'GET /sevkiyat/kontrol-listesi': liste, 'POST /sevkiyat/kontrol-listesi': () => json(200, { kaydedildi: true }),
    'POST /sevkiyat/isler/belge-no': () => json(200, { isler: [] }), ...ek,
  });
  // Gün planının adresi bugünün tarihini taşır; ekran testinde tarih önemsizdir.
  const planli = (x: ReturnType<typeof kur>) => {
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => (adres.startsWith('/api/sevkiyat/planlar/') ? json(200, PLAN) : asil(adres, ayar))));
    return x;
  };
  const durakSatiri = async (no: number) => (await screen.findAllByRole('listitem')).filter((x) => x.classList.contains('tc-sevkiyat-yk-durak'))[no - 1]!;

  it('irsaliyeden sonra liste sorulur; eksik madde düğmede yazar, engellemez; yalnız durağın giden işleri gönderilir', async () => {
    const { govdeler } = planli(yukleme(() => json(200, { maddeler: M, durumlar: [] })));
    ac(<Yukleme />);
    expect(within(await durakSatiri(2)).getByText('Yola hazır')).toBeTruthy();
    const satir = await durakSatiri(3);
    expect(within(satir).getByText('İrsaliye no eksik')).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: 'Durağı bitir' }));
    fireEvent.change(await screen.findByRole('textbox', { name: /İrsaliye no/ }), { target: { value: 'ORN-IRS-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'İrsaliyeyi yaz, listeye geç' }));
    const form = await screen.findByRole('form', { name: 'Kontrol listesi' });
    expect(govdeler('POST /sevkiyat/isler/belge-no')).toHaveLength(1);
    expect(within(form).getByText(/2 madde işaretlenmedi/)).toBeTruthy();
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Belge kondu' }));
    fireEvent.change(within(form).getByRole('textbox', { name: /Not/ }), { target: { value: '  Koli açık  ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Eksik listeyle bitir' }));
    await waitFor(() => expect(govdeler('POST /sevkiyat/kontrol-listesi')).toEqual([
      { isIdleri: [1], kalemIdleri: [], isaretler: [{ maddeId: 1, isaretli: false }, { maddeId: 2, isaretli: true }], not: 'Koli açık' }]));
    expect(await screen.findByText(/Kontrol listesi kaydedildi; 3\. durak bitti/)).toBeTruthy();
  });

  it('irsaliyeden sonra liste yazılamazsa ekran bunu söyler, işaretler kalır; yineleme irsaliyeyi yeniden yazmaz', async () => {
    let n = 0;
    const { govdeler } = planli(yukleme(() => json(200, { maddeler: M, durumlar: [] }), { 'POST /sevkiyat/kontrol-listesi': () => { n += 1; return n === 1 ? json(422, { kod: 'GECERSIZ', mesaj: 'Durak yola çıkmamış.' }) : json(200, { kaydedildi: true }); } }));
    ac(<Yukleme />);
    fireEvent.click(within(await durakSatiri(3)).getByRole('button', { name: 'Durağı bitir' }));
    fireEvent.change(await screen.findByRole('textbox', { name: /İrsaliye no/ }), { target: { value: 'ORN-IRS-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'İrsaliyeyi yaz, listeye geç' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Belge kondu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eksik listeyle bitir' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Durak yola çıkmamış/);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Belge kondu' }).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Eksik listeyle bitir' }));
    expect(await screen.findByText(/3\. durak bitti/)).toBeTruthy();
    expect([govdeler('POST /sevkiyat/isler/belge-no').length, govdeler('POST /sevkiyat/kontrol-listesi').length]).toEqual([1, 2]);
  });

  it('irsaliye gerekmeyen durakta da sorulur; liste bu sırada değişirse yenisi görünür, işaret korunur', async () => {
    let maddeler = M;
    const { govdeler } = planli(yukleme(() => json(200, { maddeler, durumlar: [] }), { 'POST /sevkiyat/kontrol-listesi': () => {
      if (maddeler.length === 3) return json(200, { kaydedildi: true });
      maddeler = [{ id: 3, metin: 'Araç temiz' }, ...M];
      return degistiReddi();
    } }));
    ac(<Yukleme />);
    const satir = await durakSatiri(1);
    expect(within(satir).getByText('Kontrol listesi bekliyor')).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: 'Durağı bitir' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kontrol listesine geç' }));
    for (const m of M) fireEvent.click(await screen.findByRole('checkbox', { name: m.metin }));
    expect(screen.getByText('Bütün maddeler işaretli.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet, durağı bitir' }));
    expect(await screen.findByText(/maddeleri değişti/)).toBeTruthy();
    const yeni = await screen.findByRole('checkbox', { name: 'Araç temiz' });
    expect([yeni, ...M.map((m) => screen.getByRole('checkbox', { name: m.metin }))].map((x) => (x as HTMLInputElement).checked)).toEqual([false, true, true]);
    fireEvent.click(yeni);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet, durağı bitir' }));
    await waitFor(() => expect(govdeler('POST /sevkiyat/kontrol-listesi')).toHaveLength(2));
    expect(govdeler('POST /sevkiyat/kontrol-listesi')[1]).toMatchObject({ isIdleri: [3], isaretler: [{ maddeId: 3, isaretli: true }, { maddeId: 1, isaretli: true }, { maddeId: 2, isaretli: true }], not: null });
    expect(govdeler('POST /sevkiyat/isler/belge-no')).toEqual([]);
  });

  it('doldurulan liste durakta görünür ve düzeltilir; madde yoksa ya da liste okunamazsa ekran eskisi gibidir', async () => {
    planli(yukleme(() => json(200, { maddeler: M, durumlar: [durum(3, [true, false])] })));
    ac(<Yukleme />);
    const satir = await durakSatiri(1);
    expect(within(satir).getByText('Yola hazır')).toBeTruthy();
    expect(within(satir).getByText('Kontrol listesinde 1 eksik')).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: 'Kontrol listesi' }));
    expect((await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Etiket yapıştırıldı' })).checked).toBe(true);
    for (const liste of [() => json(200, { maddeler: [], durumlar: [] }), () => json(500, { kod: 'SUNUCU', mesaj: 'Olmadı' })]) {
      cleanup();
      planli(yukleme(liste));
      ac(<Yukleme />);
      const s = await durakSatiri(1);
      expect(within(s).getByText('Yola hazır')).toBeTruthy();
      expect(within(s).queryByText(/Kontrol listesi/)).toBeNull();
    }
  });
});

describe('Sevk talepleri: eksik listeler', () => {
  const eksik = (e: Partial<EksikListe>): EksikListe => ({ anahtar: 'durak:1', gun: '2026-10-08', yer: 'Örnek Müşteri A', irsaliyeler: ['ORN-IRS-1'], isIdleri: [6], kalemIdleri: [], durum: 'listesiz', eksik: 0, kayit: null, ...e });
  const satir = { anahtar: 'kalem:41', kalemId: 41, kaynak: 'urun', yon: 'gidis', asama: 'yolda', hazirTarihi: null, istenenTarih: null, uretimEmriId: null, emirNo: 'DENEME-UE-13', isEmriId: null, opNo: null, adim: null,
    ilerleme: null, siparisNo: null, malzemeNo: 5, malzemeAd: 'Deneme mamul', adet: '10.0000', birim: null, firmaId: 9, firmaAd: 'Örnek Müşteri A', noktaId: 3, tasima: 'biz', elleTuru: null, aciklama: null,
    is: { id: 6, tarih: '2026-10-08', durum: 'yolda', tetiklendi: null }, depo: null, erken: null, sonYazan: null, bagliAnahtar: null } as TumIsSatiri;
  const sayfa = (eksikler: EksikListe[], islemler?: Islem[], maddeler = M) => kur({
    'GET /sevkiyat/tum-isler': () => json(200, { satirlar: [satir] }), 'GET /sevkiyat/kontrol-listesi/eksikler': () => json(200, { maddeler, eksikler }), 'POST /sevkiyat/kontrol-listesi': () => json(200, { kaydedildi: true }),
  }, islemler);

  it('haberin bağlantısı eksik teslimleri açar; yazan tamamlar, eski işaretler dolu gelir', async () => {
    const { govdeler } = sayfa([eksik({}), eksik({ anahtar: 'kapi:1', yer: 'Örnek Firma B', isIdleri: [], kalemIdleri: [51, 52], irsaliyeler: [], durum: 'eksik', eksik: 1, kayit: kayit([true, false], { not: 'Koli açık' }) })]);
    ac(<TumIsler />, '/sevkiyat/tum-isler?kontrol=eksik');
    const liste = await screen.findByRole('list', { name: 'Kontrol listesi eksik teslimler' });
    const satirlar = within(liste).getAllByRole('listitem').map((x) => x.textContent);
    expect(satirlar[0]).toMatch(/Örnek Müşteri A.*irsaliye ORN-IRS-1.*Kontrol listesi yok/);
    expect(satirlar[1]).toMatch(/Örnek Firma B.*firma aldı.*Kontrol listesinde 1 eksik/);
    fireEvent.click(within(liste).getByRole('button', { name: 'Listeyi tamamla: Örnek Firma B' }));
    expect((await screen.findByText(/^Son kayıt: /)).textContent).toMatch(/Deneme Depocu · 08\.10\.2026/);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Etiket yapıştırıldı' }).checked).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Belge kondu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Listeyi kaydet' }));
    await waitFor(() => expect(govdeler('POST /sevkiyat/kontrol-listesi')).toEqual([{ isIdleri: [], kalemIdleri: [51, 52], isaretler: M.map((m) => ({ maddeId: m.id, isaretli: true })), not: 'Koli açık' }]));
  });

  it('okuyan yalnız kaydı görür; eksik yoksa başlıkta düğme çıkmaz; satır eksiğini söyler', async () => {
    sayfa([eksik({}), eksik({ anahtar: 'durak:2', yer: 'Örnek Firma B', isIdleri: [7], durum: 'eksik', eksik: 1, kayit: kayit([true, false], { teslimdenSonra: true, not: 'Zarf yok' }) })], ['sayfa.sevkiyat', 'sevkiyat.oku']);
    ac(<TumIsler />, '/sevkiyat/tum-isler');
    fireEvent.click(await screen.findByRole('button', { name: 'Eksik kontrol listesi · 2' }));
    expect(screen.queryByRole('button', { name: /Örnek Müşteri A/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Listeyi aç: Örnek Firma B' }));
    expect(await screen.findByText(/teslimden sonra dolduruldu/)).toBeTruthy();
    expect(screen.getByText('Belge kondu · işaretlenmedi')).toBeTruthy();
    expect(screen.getByText('Not:').parentElement!.textContent).toBe('Not: Zarf yok');
    expect(screen.queryByRole('checkbox', { name: 'Belge kondu' })).toBeNull();
    cleanup();
    sayfa([eksik({})]);
    ac(<TumIsler />, '/sevkiyat/tum-isler?ara=DENEME-UE-13&gorunum=sevkiyat');
    expect(await screen.findByText('Kontrol listesi yok')).toBeTruthy();
    cleanup();
    sayfa([]);
    ac(<TumIsler />, '/sevkiyat/tum-isler?ara=DENEME-UE-13&gorunum=sevkiyat');
    await screen.findByText('DENEME-UE-13');
    expect(screen.queryByText(/kontrol listesi/i)).toBeNull();
  });
});

describe('tanım: Kontrol listesi', () => {
  const KAYDET = 'POST /sevkiyat/kontrol-maddeleri';
  const metinler = () => screen.queryAllByRole<HTMLInputElement>('textbox').map((x) => x.value);

  it('madde eklenir, sırası değişir, kaldırılır; hepsi tek kayıtta ve görülen listeyle gider', async () => {
    let maddeler = M;
    const { govdeler } = kur({ 'GET /sevkiyat/kontrol-maddeleri': () => json(200, { maddeler }), [KAYDET]: (g) => { maddeler = (g as { maddeler: string[] }).maddeler.map((metin, i) => ({ id: 10 + i, metin })); return json(200, { maddeler }); } });
    ac(<KontrolMaddeleri />);
    const kaydet = await screen.findByRole<HTMLButtonElement>('button', { name: 'Kaydet' });
    expect([kaydet.disabled, screen.getByRole<HTMLButtonElement>('button', { name: 'Madde 1 yukarı' }).disabled, screen.getByRole<HTMLButtonElement>('button', { name: 'Madde 2 aşağı' }).disabled]).toEqual([true, true, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Madde ekle' }));
    expect(kaydet.disabled, 'boş madde kaydedilmez').toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: /Madde 3/ }), { target: { value: 'Araç temiz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Madde 3 yukarı' }));
    fireEvent.click(screen.getByRole('button', { name: 'Madde 1 kaldır' }));
    expect(metinler()).toEqual(['Araç temiz', 'Belge kondu']);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(govdeler(KAYDET)).toEqual([{ onceki: [1, 2], maddeler: ['Araç temiz', 'Belge kondu'] }]));
    expect(await screen.findByText('Kontrol listesi kaydedildi.')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kaydet' }).disabled).toBe(true));
  });

  it('sunucunun reddi hatalı maddenin altında yazar, yazılan kaybolmaz; yetkisiz yalnız okur', async () => {
    kur({ 'GET /sevkiyat/kontrol-maddeleri': () => json(200, { maddeler: M }), [KAYDET]: () => json(400, { kod: 'DOGRULAMA', mesaj: 'Bu madde listede iki kez yazılmış.', alan: 'maddeler.1' }) });
    ac(<KontrolMaddeleri />);
    fireEvent.change(await screen.findByRole('textbox', { name: /Madde 2/ }), { target: { value: 'Etiket yapıştırıldı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Madde 2/ }).getAttribute('aria-invalid')).toBe('true'));
    expect(metinler()).toEqual(['Etiket yapıştırıldı', 'Etiket yapıştırıldı']);
    cleanup();
    kur({ 'GET /sevkiyat/kontrol-maddeleri': () => json(200, { maddeler: M }) }, ['sayfa.sevkiyat', 'sevkiyat.oku']);
    ac(<KontrolMaddeleri />);
    expect((await screen.findAllByRole('listitem')).map((x) => x.textContent)).toEqual(M.map((m) => m.metin));
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });
});
