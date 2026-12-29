import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { AcikEmirlerCevabi, MalzemeSecenekleriCevabi, OnTalep, OnTalepleriCevabi, Talebim, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { BELIRSIZ_MIKTAR } from '../../../ortak/veri/miktar.ts';
import { listedenSec } from './secim-test-ortak.ts';
import { TalepAc } from './TalepAc.tsx';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';
import { KART_SAYFASI, anahtarlar, karsilikYaz, kartKarsiligi } from './ortak.ts';
import { TEK_KATEGORI, kategoriGeldi } from './kategori-test-ortak.ts';
import { rotalar } from '../rotalar.tsx';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const KARTLAR = { malzemeler: [{ no: 7, kod: 'HM-00007', ad: 'Deneme rulman', birim: 'adet', kategori: 'Rulman', katalogId: null, stokBirimi: 'adet', birimKg: 2.5 }] } satisfies MalzemeSecenekleriCevabi;
// 3100: kg stoklu çubuk (parça ağırlığı bilinir) ve kg stoklu levha (bilinmez); yalnız 3100 testlerinde listelenir.
const KG_KARTLAR = { malzemeler: [
  ...KARTLAR.malzemeler,
  { no: 21, kod: 'HM-00021', ad: 'Deneme çubuk', birim: 'kg', kategori: null, katalogId: null, stokBirimi: 'kg', birimKg: 2.466, hammadde: true },
  { no: 22, kod: 'HM-00022', ad: 'Deneme levha', birim: 'kg', kategori: null, katalogId: null, stokBirimi: 'kg', birimKg: null, hammadde: true },
] } satisfies MalzemeSecenekleriCevabi;
const HIZMETLER = { malzemeler: [{ no: 11, kod: 'HZ-00011', ad: 'Deneme kaplama', birim: 'saat', kategori: null, katalogId: null }] } satisfies MalzemeSecenekleriCevabi;
const EMIRLER = { emirler: [{ id: 31, emirNo: 'UE-000031', parcaNo: 'P-31', parcaAd: 'Deneme parça' }] } satisfies AcikEmirlerCevabi;
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ST-2026-${String(n).padStart(3, '0')}`, baslik: `Deneme talep ${n}`, durum: 'taslak',
  ihtiyacTarihi: null, olusturma: '2026-10-09T08:00:00Z', uretimEmriNo: null, kaynak: 'elle',
  kalemler: [{ ad: 'Deneme rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const ON_TALEP: OnTalep = {
  kaynak: 'fason', isEmriId: 501, uretimEmriId: 31, emirNo: 'UE-000031', opNo: 30, adim: 'Deneme ısıl işlem', parca: { no: 9, kod: 'MM-00009', ad: 'Deneme flanş' },
  urun: 'Deneme flanş', miktar: 12, birim: 'adet', gerekenTarih: '2026-11-03', terminGun: 4, firmaAdi: 'Deneme Fason A',
};
const ON_TALEPLER = { onTalepler: [ON_TALEP], yoksayilanlar: [] } satisfies OnTalepleriCevabi;
const PLAN_TALEBI: OnTalep = {
  kaynak: 'plan', malzeme: { no: 7, kod: 'HM-00007', ad: 'Deneme rulman' }, miktar: 6.5, birim: 'adet', gerekenTarih: '2026-11-10',
  emirler: ['UE-000031', 'UE-000032'], stokBilinmiyor: true, hesap: { eksik: 10, siparis: 2, talep: 1.5, yoksayilan: 0 },
};
const SATIS_TALEBI: OnTalep = {
  kaynak: 'siparis', siparisSatiriId: 81, siparisId: 8, siparisNo: 'ORN-SS-008', musteriAdi: 'Deneme Müşteri', malzeme: { no: 7, kod: 'HM-00007', ad: 'Deneme rulman' },
  miktar: '4.5', birim: 'adet', gerekenTarih: null, musteriTermini: '2026-11-20',
};
let onListe: OnTalepleriCevabi = ON_TALEPLER;
let kartListesi: MalzemeSecenekleriCevabi = KARTLAR;

interface Cagri { yol: string; govde: unknown; kimlik: string | undefined }
// ag.kopuk: hızlı açma isteği cevapsız kalır (sunucuya ulaşılamaz).
function sunucuKur(ag: { kopuk: boolean; acilan?: Partial<Talebim> } = { kopuk: false }): Cagri[] {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    cagrilar.push({ yol, govde: istek?.body ? JSON.parse(String(istek.body)) : null, kimlik: (istek?.headers as Record<string, string> | undefined)?.['istek-kimligi'] });
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, yol.includes('tur=hizmet') ? HIZMETLER : kartListesi);
    if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
    if (yol === '/satin-alma-talepleri/kategori-secenekleri') return json(200, TEK_KATEGORI);
    if (yol === '/satin-alma-on-talepleri') return json(200, onListe);
    if (yol === '/satin-alma-on-talepleri/yoksay') return json(200, { tamam: true });
    if (yol === '/satin-alma-on-talepleri/geri-al') return json(200, { tamam: true });
    if (yol === '/satin-alma-talepleri/hizli-ac') {
      if (ag.kopuk) throw new TypeError('Failed to fetch');
      return json(200, talep(1, { no: 'ST-2026-042', ...ag.acilan }));
    }
    if (yol.startsWith('/satin-alma-taleplerim?')) {
      const sinir = Number(new URL(yol, 'http://x').searchParams.get('sinir'));
      const hepsi = Array.from({ length: 12 }, (_, i) => talep(i + 1, i === 0
        ? { durum: 'onayda', kaynak: 'fason', kalemler: [{ ad: 'Deneme serbest', miktar: '2', birim: 'adet', kartBekliyor: true, uygulanan: 'MM-00009 · Deneme flanş', uygulananRevizyon: 'B', uygulananKod: 'MM-00009', uygulananAd: 'Deneme flanş', fasonAdim: 'UE-000031 · Op 30', malzemeNo: 7 }] }
        : {}));
      return json(200, { talepler: hepsi.slice(0, sinir), toplam: hepsi.length } satisfies TaleplerimCevabi);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}
// 4414: Talepler sayfası ön talepleri ve "Yeni talep"i oturumdaki talep-ac işlemiyle gösterir; oturum önceden yazılır.
// 4541 a: ön talebi görüp çeviren talep açan (planlama gibi) ayrıca satin-alma.on-talep taşır.
const TALEP_ACAN = ['satin-alma.talep-ac', 'satin-alma.on-talep', 'sayfa.taleplerim'];
const istemciKur = (islemler: readonly string[] = TALEP_ACAN) => {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler });
  return q;
};
const sar = (cocuk: ReactNode, adres: string | { pathname: string; search: string; state: unknown } = '/satin-alma/talepler', islemler?: readonly string[]) => render(
  <MemoryRouter initialEntries={[adres]}>
    <QueryClientProvider client={istemciKur(islemler)}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider>
  </MemoryRouter>,
);
const formPenceresi = () => within(screen.getByRole('dialog', { name: 'Yeni talep' }));
const durumSec = (ad: RegExp) => fireEvent.click(within(screen.getByRole('group', { name: 'Durum' })).getByRole('button', { name: ad }));

type Sorgu = Pick<typeof screen, 'getAllByRole'>;
// Tablo satırında (ilk hücre metniyle bulunur) sütun anahtarının hücre metni; sütun yoksa null.
function hucre(tablo: Sorgu, satir: string, sutun: string): string | null {
  const tr = tablo.getAllByRole('row').find((r: HTMLElement) => [...r.querySelectorAll('td')].some((td) => td.textContent === satir));
  if (!tr) throw new Error(`satır yok: ${satir}`);
  return tr.querySelector(`td[data-sutun="${sutun}"]`)?.textContent ?? null;
}
// Tablo boş hücreye "—" ve ekran okuyucu için "Girilmemiş" yazar.
const BOS = '—Girilmemiş';
const basliklar = (tablo: Sorgu) => tablo.getAllByRole('columnheader').map((th: HTMLElement) => th.getAttribute('data-sutun')).filter(Boolean);

// 4414: eski kısa liste ve kalem tablosunun kuralları talebin sayfasındadır: liste ucu verilen talepleri, süreç ucu boş süreci döner.
function talepSayfasiKur(talepler: Talebim[]) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-taleplerim?')) return json(200, { talepler, toplam: talepler.length } satisfies TaleplerimCevabi);
    const surec = /^\/satin-alma-taleplerim\/([^/]+)\/surec$/.exec(yol);
    if (surec) return json(200, { talepId: surec[1]!, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] } satisfies TalepSureci);
    if (yol === '/satin-alma-on-talepleri') return json(200, { onTalepler: [], yoksayilanlar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
}
async function talebiAc(no: string) {
  if (!screen.queryByRole('table', { name: 'Talepler' })) sar(<TaleplerimSayfasi />);
  fireEvent.click(await within(await screen.findByRole('table', { name: 'Talepler' })).findByText(no));
  await screen.findByRole('button', { name: /Taleplere dön/ });
}

// 4439: "Adıyla yazın" kart arama listesinin altındadır; liste kalemin arama kutusuna odaklanınca açılır.
const gonderBas = async () => { await kategoriGeldi(); fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ })); };
const adiylaYaz = () => {
  fireEvent.focus(screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!);
  fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); onListe = ON_TALEPLER; kartListesi = KARTLAR; });

const EMIRSIZ = 'Üretim emrine bağlı değil';
const emirAlani = () => screen.getByRole('button', { name: 'Üretim emri' }).textContent;
// Boş kaldığı, açık emirler geldikten sonra söylenebilir: liste açılıp kapanır.
const emirlerGeldi = async () => {
  const dugme = await screen.findByRole('button', { name: 'Üretim emri' });
  fireEvent.click(dugme);
  await within(screen.getByRole('listbox', { name: 'Üretim emri' })).findByRole('option', { name: /UE-000031/ });
  fireEvent.click(dugme);
};

describe('Ana sayfadan talep (#375)', () => {
  it('5284: onay bekleyen talep açılınca satın almaya düştü denmez; onay istemeyen talepte bugünkü yazı', async () => {
    for (const [acilan, yazi] of [[{ durum: 'talep_onayda' }, 'ST-2026-042 açıldı; onay bekliyor.'], [{ durum: 'taslak' }, 'ST-2026-042 açıldı; satın almaya düştü.']] as const) {
      sunucuKur({ kopuk: false, acilan });
      sar(<TalepAc />);
      adiylaYaz();
      fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'Deneme serbest' } });
      fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
      fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
      await gonderBas();
      expect((await screen.findByText(/^ST-2026-042 açıldı/)).textContent).toBe(yazi);
      cleanup();
    }
  });

  it('3462 a: kalem başına termin ve emir; yalnız varsayılandan farklı olan kalem gövdede taşır', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    fireEvent.change(screen.getByLabelText('İhtiyaç tarihi'), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText('Malzeme'), { target: { value: 'rulman' } });
    fireEvent.click(await screen.findByRole('option', { name: /HM-00007 Deneme rulman/ }));
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'Deneme serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(screen.getAllByLabelText(/^Miktar/)[1]!, { target: { value: '2' } });
    expect(screen.getAllByLabelText('Kalemin ihtiyaç tarihi').map((x) => (x as HTMLInputElement).value)).toEqual(['2026-12-05', '2026-12-05']);
    const emirler = screen.getAllByLabelText('Kalemin üretim emri');
    await listedenSec(emirler[1]!, /^UE-000031/);
    fireEvent.change(screen.getAllByLabelText('Kalemin ihtiyaç tarihi')[1]!, { target: { value: '2026-12-19' } });
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { ihtiyacTarihi: string; uretimEmriId: number | null; kalemler: Record<string, unknown>[] };
    expect([g.ihtiyacTarihi, g.uretimEmriId]).toEqual(['2026-12-05', null]);
    expect(['ihtiyacTarihi' in g.kalemler[0]!, 'uretimEmriId' in g.kalemler[0]!]).toEqual([false, false]);
    expect([g.kalemler[1]!.ihtiyacTarihi, g.kalemler[1]!.uretimEmriId]).toEqual(['2026-12-19', 31]);
  });

  it('kartlı ve adıyla yazılan kalemle talep gönderir; gövdede kişi alanı yok, kartsız kalem kart bekler', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    fireEvent.change(screen.getByLabelText('Malzeme'), { target: { value: 'rulman' } });
    fireEvent.click(await screen.findByRole('option', { name: /HM-00007 Deneme rulman/ }));
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '3,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    adiylaYaz();
    expect(screen.getByText('Kartsız kalem')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'Deneme serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(screen.getAllByLabelText(/^Miktar/)[1]!, { target: { value: '2' } });
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect(g.kalemler).toEqual([
      { malzemeNo: 7, ad: '', birim: '', miktar: '3.5', aciklama: '', uygulananMalzemeNo: null, isEmriId: null },
      { malzemeNo: null, ad: 'Deneme serbest', birim: 'adet', miktar: '2', aciklama: '', uygulananMalzemeNo: null, isEmriId: null },
    ]);
    expect(Object.keys(g).sort()).toEqual(['aciklama', 'id', 'ihtiyacTarihi', 'kalemler', 'kategori', 'projeId', 'tur', 'uretimEmriId']);
    expect([g.uretimEmriId, g.projeId, g.kategori]).toEqual([null, null, 'Kalite']);
    expect(g.tur).toBe('malzeme');
  });

  it.each([
    ['okunurken', () => new Promise<Response>(() => undefined), 'Kategoriler okunuyor.'],
    ['okunamayınca', () => Promise.resolve(json(500, { hata: 'ORN' })), 'Kategoriler okunamadı.'],
  ])('4689, 5450: kategoriler %s form bunu yazar ve kategorisiz talep göndermez', async (_, cevap, metin) => {
    const cagrilar = sunucuKur();
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((adres: string, istek?: RequestInit) => (adres.endsWith('/kategori-secenekleri') ? cevap() : asil(adres, istek))));
    sar(<TalepAc />);
    await waitFor(() => expect(document.getElementById('talep-kategori-yazi')?.textContent).toContain(metin), { timeout: 5000 });
    serbestKalem('2');
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    expect((await screen.findAllByText(/Kategori seçin\./)).length).toBeGreaterThan(0);
    expect(cagrilar.some((c) => c.yol === '/satin-alma-talepleri/hizli-ac')).toBe(false);
  });

  it('isteğe bağlı üretim emri: açık emirler listelenir, seçilen emir gövdeye girer; seçilmezse null gider', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    expect(emirAlani()).toBe(EMIRSIZ);
    await listedenSec(screen.getByRole('button', { name: 'Üretim emri' }), /UE-000031.*P-31 Deneme parça/);
    expect(emirAlani()).toBe('UE-000031');
    serbestKalem('2');
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect((cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { uretimEmriId: number | null }).uretimEmriId).toBe(31);
    await waitFor(() => expect(emirAlani()).toBe(EMIRSIZ));
  });

  it('talebin sayfasında üretim emri no görünür; emirsiz talepte satır yok; listede emir noyla aranır', async () => {
    talepSayfasiKur([talep(1, { uretimEmriNo: 'UE-000031' }), talep(2)]);
    sar(<TaleplerimSayfasi />);
    fireEvent.change(await screen.findByLabelText('Ara'), { target: { value: 'ue-000031' } });
    await waitFor(() => expect(screen.queryByText('ST-2026-002')).toBeNull());
    await talebiAc('ST-2026-001');
    expect(screen.getByText('Üretim emri', { selector: 'dt' }).nextElementSibling!.textContent).toBe('UE-000031');
    fireEvent.click(screen.getByRole('button', { name: /Taleplere dön/ }));
    fireEvent.change(await screen.findByLabelText('Ara'), { target: { value: '' } });
    await talebiAc('ST-2026-002');
    expect(screen.queryByText('Üretim emri', { selector: 'dt' })).toBeNull();
  });
  it('3711: talebin sayfasında kalemin beklenen gelişi sipariş terminidir; istenenden sonraysa "+N gün", bölünmüş kalemde en geç pay ve firma sayısı; siparişsizde boş, istenen gün ayrı sütunda', async () => {
    const g = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('tr-TR');
    const k = (ad: string, ek: Partial<Talebim['kalemler'][number]>): Talebim['kalemler'][number] =>
      ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ihtiyacTarihi: '2026-12-10', siparisTermini: null, ...ek });
    talepSayfasiKur([talep(1, { durum: 'siparis_verildi', ihtiyacTarihi: '2026-12-10', kalemler: [
      k('Deneme çubuk', { siparisTermini: '2026-12-20', siparisPayAdedi: 2 }),
      k('Deneme levha', { siparisTermini: '2026-12-10', siparisPayAdedi: 1 }),
      k('Deneme flanş', { siparisTermini: '2026-12-05', siparisPayAdedi: 1 }),
      k('Deneme burç', {}),
    ] })]);
    await talebiAc('ST-2026-001');
    const kalem = within(screen.getByRole('table', { name: 'ST-2026-001 kalemleri' }));
    expect(['Deneme çubuk', 'Deneme levha', 'Deneme flanş', 'Deneme burç'].map((ad) => hucre(kalem, ad, 'beklenen')))
      .toEqual([`${g('2026-12-20')}+10 gün2 firmada`, g('2026-12-10'), g('2026-12-05'), '—']);
    expect(hucre(kalem, 'Deneme çubuk', 'istenen')).toBe(g('2026-12-10'));
    expect(kalem.getByTitle('En geç payın günü').textContent).toBe('2 firmada');
  });
  it('4702: talebin sayfasında sipariş termini ayrı yazılır; ihtiyaç tarihi yetişmiyorsa uyarır; emirsiz talepte hiç görünmez', async () => {
    const g = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('tr-TR');
    const k = (ad: string, ihtiyacTarihi: string, ek: Partial<Talebim['kalemler'][number]>): Talebim['kalemler'][number] =>
      ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ihtiyacTarihi, ...ek });
    talepSayfasiKur([
      talep(1, { ihtiyacTarihi: '2026-12-20', uretimEmriNo: 'ORN-UE-1', kalemler: [
        k('Deneme çubuk', '2026-12-20', { musteriTermini: '2026-12-20' }), k('Deneme levha', '2026-12-23', { musteriTermini: '2026-12-20' }),
        k('Deneme flanş', '2026-12-10', { musteriTermini: '2026-12-20' }), k('Deneme burç', '2026-12-20', {}),
      ] }),
      talep(2, { ihtiyacTarihi: '2026-12-20', kalemler: [k('Deneme pul', '2026-12-20', {})] }),
    ]);
    await talebiAc('ST-2026-001');
    const kalem = within(screen.getByRole('table', { name: 'ST-2026-001 kalemleri' }));
    expect(['Deneme çubuk', 'Deneme levha', 'Deneme flanş', 'Deneme burç'].map((ad) => hucre(kalem, ad, 'musteri')))
      .toEqual([`${g('2026-12-20')}ihtiyaç tarihi aynı gün, üretime süre kalmaz`, `${g('2026-12-20')}ihtiyaç tarihi 3 gün sonra`, g('2026-12-20'), BOS]);
    const satir = screen.getByText('Sipariş termini', { selector: 'dt' }).parentElement;
    expect(satir?.textContent).toBe(`Sipariş termini${g('2026-12-20')}ihtiyaç tarihi aynı gün, üretime süre kalmaz`);
    expect(screen.getByText('İhtiyaç tarihi', { selector: 'dt' }).parentElement?.textContent).toBe(`İhtiyaç tarihi${g('2026-12-20')}`);
    fireEvent.click(screen.getByRole('button', { name: /Taleplere dön/ }));
    await talebiAc('ST-2026-002');
    expect(screen.queryByText('Sipariş termini')).toBeNull();
  });
  it('SAT-78 (2871): talebin sayfasında kalem kg karşılığını gösterir; karşılığı olmayan kalemde boş', async () => {
    talepSayfasiKur([talep(1, { kalemler: [
      { ad: 'Deneme çubuk', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, karsilik: { miktar: '10.25', birim: 'kg' } },
      { ad: 'Deneme levha', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, karsilik: null },
    ] })]);
    await talebiAc('ST-2026-001');
    const kalem = within(screen.getByRole('table', { name: 'ST-2026-001 kalemleri' }));
    expect(hucre(kalem, 'Deneme çubuk', 'karsilik')).toBe('≈ 10,25 kg');
    expect(hucre(kalem, 'Deneme levha', 'karsilik')).toBe(BOS);
  });
  it('SAT-78 (2871): yeni talepte kartın birim ağırlığı ve girilen miktarın kg karşılığı görünür', async () => {
    sunucuKur();
    sar(<TalepAc />);
    const kutu = screen.getByRole('combobox', { name: 'Malzeme' });
    fireEvent.focus(kutu);
    fireEvent.click(await screen.findByRole('option', { name: /HM-00007/ }));
    expect(screen.getByText('1 adet ≈ 2,5 kg')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '4' } });
    expect(screen.getByText('≈ 10 kg (1 adet ≈ 2,5 kg)')).toBeTruthy();
  });

  it('SAT-78 (2871): birim ağırlık parça başınadır; metre ya da alan stoklu kartta karşılık yok; 0,01 altı sıfır yazılmaz', () => {
    for (const b of ['m', 'M', 'mm', 'm²', 'm2']) expect(kartKarsiligi({ birim: b, stokBirimi: b, birimKg: 2.466 }, '1.5')).toBeNull();
    expect(kartKarsiligi({ birim: 'rulo', stokBirimi: 'rulo', birimKg: 12.5 }, '2')).toBe('≈ 25 kg (1 rulo ≈ 12,5 kg)');
    expect(karsilikYaz({ miktar: '0.004', birim: 'kg' })).toBe('< 0,01 kg');
    expect(karsilikYaz({ miktar: '0', birim: 'kg' })).toBe('≈ 0 kg');
  });

  it('SAT-79 (2871-1 a): taslak talepte Düzenle formu doldurur; kayıt sürümle düzenleme ucuna gider, var olan kalem kimliğiyle', async () => {
    const duzenlenen = talep(1, { surum: 3, aciklama: 'Eski not', duzenlenebilir: true, ihtiyacTarihi: '2026-12-01',
      kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', aciklama: '', ad: 'Deneme rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }] });
    const cagrilar: { yol: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      cagrilar.push({ yol, govde: istek?.body ? JSON.parse(String(istek.body)) : null });
      if (yol.startsWith('/satin-alma-taleplerim?')) return json(200, { talepler: [{ ...duzenlenen, benim: true }, talep(2, { durum: 'teklif_isteniyor', duzenlenebilir: false, benim: true })], toplam: 2 } satisfies TaleplerimCevabi);
      if (yol.endsWith('/talebimi-duzenle')) return json(200, { ...duzenlenen, surum: 4 });
      if (yol === '/satin-alma-on-talepleri') return json(200, onListe);
      if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByText('ST-2026-002'));
    await screen.findByRole('button', { name: /Taleplere dön/ });
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Taleplere dön/ }));
    fireEvent.click(await screen.findByText('ST-2026-001'));
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    expect(await screen.findByText(`${duzenlenen.no} düzenle`)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Talep türü' })).toBeNull();
    const miktar = screen.getByLabelText(/^Miktar \(adet\)/) as HTMLInputElement;
    expect(miktar.value).toBe('3');
    fireEvent.change(miktar, { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /^Değişiklikleri kaydet/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === `/satin-alma-talepleri/${duzenlenen.id}/talebimi-duzenle`)).toBe(true));
    expect(cagrilar.find((c) => c.yol.endsWith('/talebimi-duzenle'))!.govde).toEqual({
      surum: 3, ihtiyacTarihi: '2026-12-01', aciklama: 'Eski not', kategori: '',
      kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', malzemeNo: null, ad: '', birim: '', miktar: '5', aciklama: '', ihtiyacTarihi: '2026-12-01' }],
    });
  });

  it('SAT-80 (2876): teklif toplanırken "Güncelleme talebi aç" formu doldurur; yeni kimlikle güncelleme ucuna gider; grup satırda görünür', async () => {
    const kok = talep(1, { durum: 'teklif_isteniyor', surum: 5, aciklama: 'Eski not', guncellenebilir: true, ihtiyacTarihi: '2026-12-01',
      guncellemeGrubu: [{ id: '00000000-0000-4000-8000-000000000001', no: 'ST-2026-001', durum: 'teklif_isteniyor', kok: true }, { id: '00000000-0000-4000-8000-000000000009', no: 'ST-2026-009', durum: 'taslak', kok: false }],
      kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', aciklama: '', ad: 'Deneme rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }] });
    const cagrilar: { yol: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      cagrilar.push({ yol, govde: istek?.body ? JSON.parse(String(istek.body)) : null });
      if (yol.startsWith('/satin-alma-taleplerim?')) return json(200, { talepler: [{ ...kok, benim: true }], toplam: 1 } satisfies TaleplerimCevabi);
      if (yol.endsWith('/guncelleme-ac')) return json(200, talep(9, { durum: 'taslak' }));
      if (yol === '/satin-alma-on-talepleri') return json(200, onListe);
      if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    sar(<TaleplerimSayfasi />);
    // 4414: grup notu ve düzenleme düğmeleri talebin sayfasındadır; satıra basmak açar.
    fireEvent.click(await screen.findByText('ST-2026-001'));
    expect((await screen.findByText(/Güncellemeleri:/)).textContent).toContain('ST-2026-009 satın almada');
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Güncelleme talebi aç' }));
    expect(await screen.findByText(`${kok.no} güncelleme talebi`)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Miktar \(adet\)/), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: /^Güncelleme talebini gönder/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === `/satin-alma-talepleri/${kok.id}/guncelleme-ac`)).toBe(true));
    const govde = cagrilar.find((c) => c.yol.endsWith('/guncelleme-ac'))!.govde as Record<string, unknown>;
    expect(typeof govde.id).toBe('string');
    expect({ ...govde, id: undefined }).toEqual({
      id: undefined, surum: 5, ihtiyacTarihi: '2026-12-01', aciklama: 'Eski not', kategori: '',
      kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', malzemeNo: null, ad: '', birim: '', miktar: '6', aciklama: '', ihtiyacTarihi: '2026-12-01' }],
    });
  });

  it('4317 D2: talebin sayfasında Düzenle yalnız düzenlenebilir talepte, Güncelleme talebi aç yalnız teklif toplanırken; onaydaki talepte ikisi de yok', async () => {
    const kalemli = (ad: string) => [{ ad, miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }];
    talepSayfasiKur([
      talep(1, { durum: 'taslak', benim: true, duzenlenebilir: true, guncellenebilir: false, kalemler: kalemli('Deneme taslak') }),
      talep(2, { durum: 'teklif_isteniyor', benim: true, duzenlenebilir: false, guncellenebilir: true, kalemler: kalemli('Deneme teklifte') }),
      talep(3, { durum: 'onayda', benim: true, duzenlenebilir: false, guncellenebilir: false, kalemler: kalemli('Deneme onayda') }),
    ]);
    const dugmeler = () => ['Düzenle', 'Güncelleme talebi aç'].filter((ad) => screen.queryByRole('button', { name: ad }) !== null);
    const don = () => fireEvent.click(screen.getByRole('button', { name: /Taleplere dön/ }));
    await talebiAc('ST-2026-001');
    expect(dugmeler()).toEqual(['Düzenle']);
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    expect(await screen.findByText('ST-2026-001 düzenle')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    don();
    await talebiAc('ST-2026-002');
    expect(dugmeler()).toEqual(['Güncelleme talebi aç']);
    don();
    await talebiAc('ST-2026-003');
    expect(dugmeler()).toEqual([]);
    expect(screen.getByRole('table', { name: 'ST-2026-003 kalemleri' })).toBeTruthy();
  });
  it('#1192: kalem alanı odaklanınca açılır liste olur; ok ve Enter ile seçilir, satırda kategori ve birim görünür', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    const kutu = screen.getByRole('combobox', { name: 'Malzeme' });
    fireEvent.focus(kutu);
    expect(kutu.getAttribute('aria-expanded')).toBe('true');
    expect((await screen.findByRole('option', { name: /HM-00007/ })).textContent).toContain('Rulman · adet');
    expect(cagrilar.some((c) => c.yol === '/satin-alma-malzeme-secenekleri?ara=&tur=malzeme')).toBe(true);
    fireEvent.keyDown(kutu, { key: 'ArrowDown' });
    fireEvent.keyDown(kutu, { key: 'Enter' });
    expect(screen.getByText('Deneme rulman')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Malzeme' })).toBeNull();
  });

  const kartSec = async (ad: string) => {
    fireEvent.focus(screen.getByRole('combobox', { name: 'Malzeme' }));
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(ad) }));
  };
  it('3100 izinli: kg stoklu çubukta adet yazınca kg dolar; kg yazınca yaklaşık adet görünür; talep kg ile gider', async () => {
    const cagrilar = sunucuKur();
    kartListesi = KG_KARTLAR;
    sar(<TalepAc />);
    await kartSec('Deneme çubuk');
    expect(screen.getByText('1 parça ≈ 2,47 kg')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Adet'), { target: { value: '20' } });
    expect((screen.getByLabelText(/^Miktar \(kg\)/) as HTMLInputElement).value).toBe('49,32');
    fireEvent.change(screen.getByLabelText(/^Miktar \(kg\)/), { target: { value: '50' } });
    expect((screen.getByLabelText('Adet') as HTMLInputElement).value).toBe('');
    expect(screen.getByLabelText('Adet').getAttribute('placeholder')).toBe('≈ 20,3 adet');
    await gonderBas();
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/satin-alma-talepleri/hizli-ac')).toBe(true));
    const govde = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { kalemler: Record<string, unknown>[] };
    expect(govde.kalemler[0]).toMatchObject({ malzemeNo: 21, miktar: '50' });
    expect(JSON.stringify(govde)).not.toContain('adet');
  });
  it('3100 yasak: kesirli adet kg uydurmaz (kg boşalır, alan hatalı); sıfır kg yaklaşık adet göstermez', async () => {
    sunucuKur();
    kartListesi = KG_KARTLAR;
    sar(<TalepAc />);
    await kartSec('Deneme çubuk');
    const adet = screen.getByLabelText('Adet');
    fireEvent.change(adet, { target: { value: '2' } });
    expect((screen.getByLabelText(/^Miktar \(kg\)/) as HTMLInputElement).value).toBe('4,932');
    fireEvent.change(adet, { target: { value: '2,5' } });
    expect((screen.getByLabelText(/^Miktar \(kg\)/) as HTMLInputElement).value).toBe('');
    expect(adet.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Adet tam sayı olur; kesirli miktarı kg olarak yazın.');
    fireEvent.change(adet, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/^Miktar \(kg\)/), { target: { value: '0' } });
    expect(screen.getByLabelText('Adet').getAttribute('placeholder')).toBe('Kaç parça');
  });
  it('3100 yasak: parça ağırlığı olmayan kg kartta adet alanı yok, nedeni yazılır; adet stoklu kartta adet alanı yok', async () => {
    sunucuKur();
    kartListesi = KG_KARTLAR;
    sar(<TalepAc />);
    await kartSec('Deneme levha');
    expect(screen.queryByLabelText('Adet')).toBeNull();
    expect(screen.getByText('Kartta parça ağırlığı yok; adet karşılığı hesaplanamaz.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /kartı değiştir/ }));
    await kartSec('Deneme rulman');
    expect(screen.queryByLabelText('Adet')).toBeNull();
    expect(screen.queryByText(/parça ağırlığı yok/)).toBeNull();
  });
  it('3100: karşılık metni adet için bir ondalık yazar', () => {
    expect(karsilikYaz({ miktar: '20.27575', birim: 'adet' })).toBe('≈ 20,3 adet');
    expect(karsilikYaz({ miktar: '4', birim: 'adet' })).toBe('≈ 4 adet');
  });

  it('#1192: Hizmet seçilince liste yalnız hizmet kartlarını ister, kalemler sıfırlanır ve talep hizmet türüyle gider', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    adiylaYaz();
    fireEvent.click((await screen.findByRole('button', { name: 'Hizmet' })));
    // Adıyla yazın listeyi açarken malzeme kartlarını ister; tür değiştikten sonraki istekler yalnız hizmettir.
    const turdenOnce = cagrilar.length;
    expect((await screen.findByRole('button', { name: 'Hizmet' })).getAttribute('aria-pressed')).toBe('true');
    const kutu = screen.getByRole('combobox', { name: 'Hizmet' });
    fireEvent.change(kutu, { target: { value: 'kaplama' } });
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/satin-alma-malzeme-secenekleri?ara=kaplama&tur=hizmet')).toBe(true));
    expect(cagrilar.slice(turdenOnce).filter((c) => c.yol.startsWith('/satin-alma-malzeme-secenekleri?')).every((c) => c.yol.endsWith('tur=hizmet'))).toBe(true);
    fireEvent.click(await screen.findByRole('option', { name: /HZ-00011/ }));
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '8' } });
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { tur: string; kalemler: unknown[] };
    expect([g.tur, g.kalemler]).toEqual(['hizmet', [{ malzemeNo: 11, ad: '', birim: '', miktar: '8', aciklama: '', uygulananMalzemeNo: null, isEmriId: null }]]);
  });

  it('gönderilen talep ana sayfadaki satın alma sayılarını da yeniler', async () => {
    sunucuKur();
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const yenile = vi.spyOn(istemci, 'invalidateQueries');
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><TalepAc /></BildirimSaglayici></QueryClientProvider>);
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'Deneme serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect(yenile.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual(anahtarlar.ozet);
  });

  it('eksik kalemle gönderilmez; kart sayfasına yeni sekmede bağlantı vardır', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    await gonderBas();
    expect(screen.getByText('Malzemeyi seçin ya da adıyla yazın.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/satin-alma-talepleri/hizli-ac')).toBe(false);
    fireEvent.focus(screen.getByRole('combobox', { name: 'Malzeme' }));
    const bag = screen.getByRole('link', { name: 'Yeni kart aç' });
    expect(bag.getAttribute('href')).toBe(KART_SAYFASI.yol);
    expect([bag.getAttribute('target'), bag.getAttribute('rel')]).toEqual(['_blank', 'noopener']);
  });

  const serbestKalem = (miktar: string) => {
    adiylaYaz();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'Deneme serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: miktar } });
  };
  const gonderilenMiktar = (cagrilar: Cagri[]) =>
    (cagrilar.filter((c) => c.yol === '/satin-alma-talepleri/hizli-ac').at(-1)!.govde as { kalemler: { miktar: string }[] }).kalemler[0]!.miktar;

  it('Y2, denetim #37: "12.5" ve "12,5" on iki buçuk, "1.250,5" bin iki yüz elli buçuk; virgülsüz "1.250" belirsiz, okunamayan miktar gönderilmez', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    const gonderilenler: string[] = [];
    for (const [i, girilen] of ['12.5', '12,5', '1.250,5'].entries()) {
      if (i > 0) await screen.findByRole('combobox', { name: 'Malzeme' });
      serbestKalem(girilen);
      await gonderBas();
      await waitFor(() => expect(cagrilar.filter((c) => c.yol === '/satin-alma-talepleri/hizli-ac').length).toBe(i + 1));
      gonderilenler.push(gonderilenMiktar(cagrilar));
    }
    expect(gonderilenler).toEqual(['12.5', '12.5', '1250.5']);
    await screen.findByRole('combobox', { name: 'Malzeme' });
    const once = cagrilar.length;
    serbestKalem('1.250');
    for (const [yanlis, ileti] of [['1.250', BELIRSIZ_MIKTAR], ['iki', 'Miktarı sayı olarak yazın'], ['-3', 'Miktar sıfırdan büyük olmalı.']] as const) {
      fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: yanlis } });
      await gonderBas();
      await waitFor(() => expect(screen.getByText(new RegExp(ileti.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))).toBeTruthy());
    }
    expect(cagrilar.slice(once).some((c) => c.yol === '/satin-alma-talepleri/hizli-ac')).toBe(false);
  });

  it('KD-010: ağ kopunca elle yeniden gönderim aynı kimlikle gider; form değişince kimlik yenilenir', async () => {
    const ag = { kopuk: true };
    const cagrilar = sunucuKur(ag);
    sar(<TalepAc />);
    serbestKalem('2');
    await gonderBas();
    await screen.findByRole('alert', {}, { timeout: 8000 });
    const ac = () => cagrilar.filter((c) => c.yol === '/satin-alma-talepleri/hizli-ac');
    const ilk = ac()[0]!;
    expect(new Set(ac().map((c) => c.kimlik))).toEqual(new Set([ilk.kimlik]));
    expect(ilk.kimlik).toBe((ilk.govde as { id: string }).id);
    ag.kopuk = false;
    const dugme = screen.getByRole('button', { name: /^Talebi gönder/ }) as HTMLButtonElement;
    await waitFor(() => expect(dugme.disabled).toBe(false));
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect([ac().at(-1)!.kimlik, (ac().at(-1)!.govde as { id: string }).id]).toEqual([ilk.kimlik, ilk.kimlik]);
    serbestKalem('3');
    await gonderBas();
    await waitFor(() => expect(gonderilenMiktar(cagrilar)).toBe('3'));
    expect(ac().at(-1)!.kimlik).not.toBe(ilk.kimlik);
  }, 15_000);

  it('KD-010: tek kategori ekrana geldiği anda gönderilen talep, ağ kopunca da aynı kimlikle yeniden gider', async () => {
    const ag = { kopuk: true };
    const cagrilar = sunucuKur(ag);
    sar(<TalepAc />);
    serbestKalem('2');
    // Saat her okumada 6 ms ilerler: React çizim ile ertelenen etkiler arasında yavaş makinedeki gibi ara verir,
    // gözlemci de her makinede o arada, etkilerden önce basar.
    let an = performance.now();
    const saat = vi.spyOn(performance, 'now').mockImplementation(() => (an += 6));
    let basildi = false;
    const gozcu = new MutationObserver(() => {
      if (basildi || !screen.queryByRole('button', { name: 'KLT · Kalite', pressed: true })) return;
      basildi = true;
      screen.getByRole('button', { name: /^Talebi gönder/ }).click();
    });
    gozcu.observe(document.body, { subtree: true, childList: true, attributes: true });
    await screen.findByRole('alert', {}, { timeout: 8000 });
    gozcu.disconnect();
    saat.mockRestore();
    const ac = () => cagrilar.filter((c) => c.yol === '/satin-alma-talepleri/hizli-ac');
    const ilk = ac()[0]!;
    ag.kopuk = false;
    await waitFor(() => expect((screen.getByRole('button', { name: /^Talebi gönder/ }) as HTMLButtonElement).disabled).toBe(false));
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect(ac().at(-1)!.kimlik).toBe(ilk.kimlik);
  }, 15_000);
});

describe('4414: Talepler tek sayfa (eski Taleplerim bölümleri)', () => {
  it('Taleplerim menüde gizli; eski adres Talepler sayfasına yönlenir; ön talep ve talep aynı tabloda, sekme yok, Yeni talep form penceresini açar', async () => {
    expect(SAYFALAR.find((x) => x.yol === '/taleplerim')).toMatchObject({ islem: 'sayfa.taleplerim', menudeGizli: true });
    expect(rotalar.find((r) => r.yol === '/taleplerim')?.ekran).not.toBe(TaleplerimSayfasi);
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const tablo = within(await screen.findByRole('table', { name: 'Talepler' }));
    await tablo.findByText('ST-2026-001');
    expect(tablo.getByText('UE-000031 Op 30 Deneme ısıl işlem')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni talep' }));
    expect(formPenceresi().getByLabelText('Malzeme')).toBeTruthy();
  });

  it('1237: Ctrl K komutu adresle yeni talep penceresini, arama sonucu talebin sayfasını açar', async () => {
    sunucuKur();
    sar(<TaleplerimSayfasi />, '/satin-alma/talepler?bolum=yeni');
    expect(await screen.findByRole('dialog', { name: 'Yeni talep' })).toBeTruthy();
    cleanup();
    sar(<TaleplerimSayfasi />, `/satin-alma/talepler?talep=${talep(3).id}`);
    expect(await screen.findByText('ST-2026-003 · Deneme talep 3')).toBeTruthy();
  });

  it('898 a: ön talep "Talebe çevir" formu hizmet, emir, parça ve fason bağıyla doldurur; gönderimde bağ gövdeye girer, pencere kapanır', async () => {
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    const form = formPenceresi();
    await waitFor(() => expect((form.getByLabelText('Talep türü') as HTMLInputElement).value).toBe('Hizmet'));
    expect(form.queryByRole('button', { name: 'Malzeme' })).toBeNull();
    // 5123: ayrıntı açılmadan uygulanacak malzeme görünür; adım adı kutuyu doldurmaz, istenen işlem olarak ayrı yazar.
    expect(form.getByText('Deneme flanş')).toBeTruthy();
    expect((form.getByRole('combobox', { name: 'Hizmet' }) as HTMLInputElement).value).toBe('');
    expect(form.getByText('İstenen işlem:').parentElement?.textContent).toBe('İstenen işlem: Deneme ısıl işlem');
    expect(form.getByText('Kart seçilmedi')).toBeTruthy();
    expect(form.getByText(/Siparişe gitmesi için hizmet kartını şimdi seçin/), '3984: kartsız fason kalemi uyarısı').toBeTruthy();
    expect((form.getByLabelText('İhtiyaç tarihi') as HTMLInputElement).value).toBe('2026-11-03');
    await waitFor(() => expect(emirAlani()).toBe('UE-000031'));
    fireEvent.click(form.getByRole('button', { name: /^Talebi gönder/ }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect([g.tur, g.uretimEmriId, g.ihtiyacTarihi, g.kalemler]).toEqual(['hizmet', 31, '2026-11-03', [
      { malzemeNo: null, ad: 'Deneme ısıl işlem', birim: 'adet', miktar: '12', aciklama: '', uygulananMalzemeNo: 9, isEmriId: 501 },
    ]]);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yeni talep' })).toBeNull());
  });

  it('5591: başka birimli hizmet kartı seçilince emrin adedi o birimin miktarı olmaz; neden yazar, adetli karta dönünce adet geri gelir', async () => {
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    const form = formPenceresi();
    const miktar = () => form.getByLabelText<HTMLInputElement>(/^Miktar/);
    expect(miktar().value).toBe('12');
    fireEvent.focus(form.getByRole('combobox', { name: 'Hizmet' }));
    fireEvent.click(await screen.findByRole('option', { name: /Deneme kaplama/ }));
    expect([miktar().value, miktar().getAttribute('aria-label')]).toEqual(['', 'Miktar (saat)']);
    expect(form.getByText(/^Emirde 12 adet\. Bu kart saat ile alınır: miktarı saat olarak yazın\./)).toBeTruthy();
    fireEvent.click(form.getByRole('button', { name: /^Talebi gönder/ }));
    expect(cagrilar.some((c) => c.yol === '/satin-alma-talepleri/hizli-ac'), 'miktar yazılmadan gitmez').toBe(false);
    fireEvent.click(form.getByRole('button', { name: 'Kalem 1: kartı değiştir' }));
    expect(miktar().value).toBe('12');
    expect(form.queryByText(/ile alınır/)).toBeNull();
    fireEvent.focus(form.getByRole('combobox', { name: 'Hizmet' }));
    fireEvent.click(await screen.findByRole('option', { name: /Deneme kaplama/ }));
    fireEvent.change(miktar(), { target: { value: '2,5' } });
    fireEvent.click(form.getByRole('button', { name: /^Talebi gönder/ }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')?.govde).toMatchObject({ kalemler: [{ malzemeNo: 11, miktar: '2.5', isEmriId: 501 }] }));
  });

  it('5591: birim elle saat yazılıp saatlik kart seçilince emrin adedi saat olarak gitmez', async () => {
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    const form = formPenceresi();
    const miktar = () => form.getByLabelText<HTMLInputElement>(/^Miktar/);
    for (const b of ['ade', 'adet']) fireEvent.change(form.getByLabelText('Birim'), { target: { value: b } });
    expect(miktar().value, 'adet yeniden yazılınca emrin adedi durur').toBe('12');
    fireEvent.change(form.getByLabelText('Birim'), { target: { value: 'saat' } });
    expect(form.getByText(/^Emirde 12 adet\. Miktarı saat olarak yazın\./)).toBeTruthy();
    fireEvent.focus(form.getByRole('combobox', { name: 'Hizmet' }));
    fireEvent.click(await screen.findByRole('option', { name: /Deneme kaplama/ }));
    expect(miktar().value).toBe('');
    fireEvent.click(form.getByRole('button', { name: /^Talebi gönder/ }));
    expect(cagrilar.some((c) => c.yol === '/satin-alma-talepleri/hizli-ac')).toBe(false);
  });

  it('5123: fason ön talepte kutuya yazılan ad seçilmeden bırakılsa da gider; silinince adımın adı kalır', async () => {
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    const form = formPenceresi();
    const kutu = form.getByRole('combobox', { name: 'Hizmet' });
    fireEvent.change(kutu, { target: { value: 'ORN nikel kaplama 8 mikron' } });
    fireEvent.blur(kutu);
    expect(form.getByText('Yazdığınız adla gider.')).toBeTruthy();
    fireEvent.click(form.getByRole('button', { name: /^Talebi gönder/ }));
    const adlar = () => cagrilar.filter((c) => c.yol === '/satin-alma-talepleri/hizli-ac').map((c) => (c.govde as { kalemler: { ad: string }[] }).kalemler[0]!.ad);
    await waitFor(() => expect(adlar()).toEqual(['ORN nikel kaplama 8 mikron']));
    cleanup();
    const ikinci = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    fireEvent.change(formPenceresi().getByRole('combobox', { name: 'Hizmet' }), { target: { value: 'ORN' } });
    fireEvent.change(formPenceresi().getByRole('combobox', { name: 'Hizmet' }), { target: { value: '' } });
    fireEvent.click(formPenceresi().getByRole('button', { name: /^Talebi gönder/ }));
    await waitFor(() => expect(ikinci.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')?.govde).toMatchObject({ kalemler: [{ ad: 'Deneme ısıl işlem' }] }));
  });

  it('5123: boş kutuda "Adıyla yazın" adımın adını yazılabilir kutuya geçirir; adımın adıyla kart yoksa bütün hizmet kartları listelenir', async () => {
    sunucuKur();
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => (adres.includes('ara=Deneme') && adres.includes('tur=hizmet')
      ? new Response(JSON.stringify({ malzemeler: [] }), { status: 200 }) : asil(adres, istek))));
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    fireEvent.focus(formPenceresi().getByRole('combobox', { name: 'Hizmet' }));
    const liste = screen.getByRole('listbox', { name: 'Bulunan hizmet kartları' });
    expect(await within(liste).findAllByRole('option')).toHaveLength(HIZMETLER.malzemeler.length);
    expect(screen.queryByText(/kartı yok/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    expect((formPenceresi().getByRole('combobox', { name: 'Kalem adı' }) as HTMLInputElement).value).toBe('Deneme ısıl işlem');
  });

  // 3329: üretim emrinden "Satın alma talebi aç" taslakla ve emrin kimliğiyle gelir; form o emre bağlı açılır, emir yeniden seçtirilmez.
  const emirden = (uretimEmriId?: number) => ({ pathname: '/satin-alma/talepler', search: '?bolum=yeni', state: { taslak: [PLAN_TALEBI], ...(uretimEmriId === undefined ? {} : { uretimEmriId }) } });
  it('3329: emirden gelen plan taslağında üretim emri seçili gelir; gönderimde bağ gövdeye girer', async () => {
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />, emirden(31));
    await screen.findByRole('dialog', { name: 'Yeni talep' });
    expect((await formPenceresi().findByRole('button', { name: 'Malzeme' })).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(emirAlani()).toBe('UE-000031'));
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect([g.tur, g.uretimEmriId, g.ihtiyacTarihi]).toEqual(['malzeme', 31, '2026-11-10']);
  });

  it('3364: emirden gelen kimlik açık emirler listesinde yoksa seçim boş kalır, gövdeye bağ girmez', async () => {
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />, emirden(99));
    await emirlerGeldi();
    expect(emirAlani()).toBe(EMIRSIZ);
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect((cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { uretimEmriId: number | null }).uretimEmriId).toBeNull();
  });

  it('3364: emirden gelen talep gönderilince sonraki yeni talep emirsiz açılır', async () => {
    sunucuKur();
    sar(<TaleplerimSayfasi />, emirden(31));
    await waitFor(() => expect(emirAlani()).toBe('UE-000031'));
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yeni talep' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Yeni talep' }));
    await emirlerGeldi();
    expect(emirAlani()).toBe(EMIRSIZ);
  });

  it('3695: plan ihtiyacı satırı aynı malzeme için kişinin açık talebine bağlanır ve bağlantı talebin sayfasını açar', async () => {
    onListe = { onTalepler: [PLAN_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'ST-2026-001 talebini aç, durum Teklif onayında' }));
    expect(await screen.findByText('ST-2026-001 · Deneme talep 1')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('3364: emirden gelen form kapanıp emirsiz ön talep çevrilince emir alanı boş kalır', async () => {
    onListe = { onTalepler: [PLAN_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />, emirden(31));
    await waitFor(() => expect(emirAlani()).toBe('UE-000031'));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Yeni talep' })).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yeni talep' })).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    await emirlerGeldi();
    expect(emirAlani()).toBe(EMIRSIZ);
  });

  it('3329: emirsiz gelen plan taslağında üretim emri boş kalır', async () => {
    sunucuKur();
    sar(<TaleplerimSayfasi />, emirden());
    await emirlerGeldi();
    expect(emirAlani()).toBe(EMIRSIZ);
  });

  it('3979: siparişsiz gönderilmiş fason adım firmadaki adediyle görünür, gidiş tarihi yazılmaz; gönderilmemiş adım gidişini gösterir', async () => {
    onListe = { onTalepler: [{ ...ON_TALEP, firmada: 4 }, { ...ON_TALEP, isEmriId: 502, opNo: 40, gidis: null, firmada: null }], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    expect(await screen.findByText('Siparişsiz gönderildi')).toBeTruthy();
    expect(screen.getByText(/4 adet firmada; dönüş için talebe çevirin/)).toBeTruthy();
    expect(screen.getAllByText('Gidiş: planda yok')).toHaveLength(1);
    expect(screen.queryByText(/firmaya gönderilmemiş/)).toBeNull();
    expect(screen.getAllByText('Geç kalıyor'), 'gönderilmiş adımda gidiş aciliyeti yazılmaz').toHaveLength(1);
    expect(screen.getAllByText(/Deneme Fason A · ~4 gün/)).toHaveLength(2);
  });

  it('898 a: yoksayma nedenle gider; "Diğer" seçilince not zorunludur', async () => {
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Yoksay' }));
    const pencere = screen.getByRole('dialog');
    fireEvent.change(screen.getByLabelText('Neden'), { target: { value: 'Diğer' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yoksay' }));
    expect(within(pencere).getByRole('alert').textContent).toBe('Nedeni yazın.');
    fireEvent.change(screen.getByLabelText('Neden'), { target: { value: 'Başka talepte var' } });
    fireEvent.change(screen.getByLabelText('Not'), { target: { value: 'ST-2026-009' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yoksay' }));
    await screen.findByText('Ön talep yoksayıldı.');
    expect(cagrilar.find((c) => c.yol === '/satin-alma-on-talepleri/yoksay')!.govde).toEqual({ kaynak: 'fason', isEmriId: 501, neden: 'Başka talepte var: ST-2026-009' });
  });

  it('5151: ihtiyaçtan düşülen hazır parça satırda adediyle yazar', async () => {
    onListe = { onTalepler: [{ ...PLAN_TALEBI, hazirParca: 6 }], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    expect(await screen.findByText('6 hazır parça düşüldü; Planlama onayı bekliyor')).toBeTruthy();
  });

  it('898 a Dal 2: plan ihtiyacı hesabıyla görünür; talebe çevirince malzeme kartı ve kalan miktarla dolar; yoksayma malzemeyle gider', async () => {
    onListe = { onTalepler: [PLAN_TALEBI], yoksayilanlar: [] };
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    expect(await screen.findByText(/Eksik 10 − açık sipariş 2 − açık talep 1,5 = 6,5 adet/)).toBeTruthy();
    expect(screen.getByText('Stok kaydı yok')).toBeTruthy();
    expect(screen.queryByText(/hazır parça/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yoksay' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yoksay' }));
    await screen.findByText('Ön talep yoksayıldı.');
    expect(cagrilar.find((c) => c.yol === '/satin-alma-on-talepleri/yoksay')!.govde).toEqual({ kaynak: 'plan', malzemeNo: 7, neden: 'Stokta var, sayım güncel değil' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Talebe çevir' }));
    const form = formPenceresi();
    expect((await form.findByRole('button', { name: 'Malzeme' })).getAttribute('aria-pressed')).toBe('true');
    expect(form.getByText('Plan ihtiyacı', { selector: '.sa-talep-kaynak *' })).toBeTruthy();
    expect((form.getByLabelText('İhtiyaç tarihi') as HTMLInputElement).value).toBe('2026-11-10');
    fireEvent.click(form.getByRole('button', { name: /^Talebi gönder/ }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect([g.tur, g.uretimEmriId, g.kalemler]).toEqual(['malzeme', null, [
      { malzemeNo: 7, ad: '', birim: '', miktar: '6.5', aciklama: '', uygulananMalzemeNo: null, isEmriId: null },
    ]]);
  });

  it('4216 A: plan satırında emir kırılımı açılır; talebe çevirince her emir ve parti kendi kalemi (miktar, termin, emir bağı)', async () => {
    onListe = { onTalepler: [{
      ...PLAN_TALEBI, miktar: 145, gerekenTarih: '2026-12-22', emirler: ['ORN-UE-0412', 'ORN-UE-0412/2', 'ORN-UE-0412/3'],
      dagilim: [
        { emirId: 41, emirNo: 'ORN-UE-0412', miktar: 40, gerekenTarih: '2026-12-22' },
        { emirId: 42, emirNo: 'ORN-UE-0412/2', miktar: 40.5, gerekenTarih: '2026-12-23' },
        { emirId: 43, emirNo: 'ORN-UE-0412/3', miktar: 60, gerekenTarih: '2026-12-28' },
      ],
    } as OnTalep], yoksayilanlar: [] };
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByText('Emir kırılımı (3)'));
    const kirilim = within(await screen.findByRole('list', { name: 'HM-00007 emir kırılımı' }));
    expect(kirilim.getAllByRole('listitem').map((r) => r.textContent)).toEqual([
      'ORN-UE-0412 40 adet 22.12.2026', 'ORN-UE-0412/2 40,5 adet 23.12.2026', 'ORN-UE-0412/3 60 adet 28.12.2026',
    ]);
    expect(screen.getByText(/4,5 adet emre bağlanmadan tek kalem açılır/)).toBeTruthy();
    expect(screen.queryByRole('dialog'), 'kırılımı açmak satırı talebe çevirmez').toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Talebe çevir' }));
    expect((formPenceresi().getByLabelText('İhtiyaç tarihi') as HTMLInputElement).value).toBe('2026-12-22');
    await gonderBas();
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    const kalem = (miktar: string, ek: Record<string, unknown>) => ({ malzemeNo: 7, ad: '', birim: '', miktar, aciklama: '', uygulananMalzemeNo: null, isEmriId: null, ...ek });
    expect([g.uretimEmriId, g.kalemler]).toEqual([null, [
      kalem('40', { uretimEmriId: 41 }),
      kalem('40.5', { ihtiyacTarihi: '2026-12-23', uretimEmriId: 42 }),
      kalem('60', { ihtiyacTarihi: '2026-12-28', uretimEmriId: 43 }),
      kalem('4.5', {}),
    ]]);
  });

  it('3429-3 F3: satış siparişi kalemi siparişi ve müşterisiyle görünür, yoksayılmaz; talebe çevirince kart, miktar ve sipariş kalemiyle gider', async () => {
    onListe = { onTalepler: [SATIS_TALEBI], yoksayilanlar: [] };
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    expect((await screen.findAllByText(/ORN-SS-008/)).length).toBeGreaterThan(0);
    expect(screen.getByText('Deneme Müşteri')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yoksay' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Talebe çevir' }));
    const form = formPenceresi();
    await waitFor(() => expect((form.getByLabelText('Talep türü') as HTMLInputElement).value).toBe('Malzeme'));
    expect(form.queryByRole('button', { name: 'Hizmet' })).toBeNull();
    expect(form.getByText('Satış siparişi', { selector: '.sa-talep-kaynak *' })).toBeTruthy();
    fireEvent.click(form.getByRole('button', { name: /^Kalem 1 ayrıntı/ }));
    expect(form.getByText(/Kart siparişteki karttır/)).toBeTruthy();
    expect(form.queryByRole('button', { name: /kartı değiştir/ })).toBeNull();
    expect((form.getByLabelText('İhtiyaç tarihi') as HTMLInputElement).value).toBe('');
    fireEvent.click(form.getByRole('button', { name: /^Talebi gönder/ }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect([g.tur, g.kalemler]).toEqual(['malzeme', [
      { malzemeNo: 7, ad: '', birim: '', miktar: '4.5', aciklama: '', uygulananMalzemeNo: null, isEmriId: null, satisSiparisSatiriId: 81 },
    ]]);
  });

  it('4702: açılmış talebin ihtiyaç tarihi boşsa satırında kalemlerinin en yakın sipariş termini yazılır; tarih varsa yalnız tarih', async () => {
    const k = (musteriTermini: string): Talebim['kalemler'][number] => ({ ad: 'Deneme çubuk', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, musteriTermini });
    talepSayfasiKur([talep(1, { ihtiyacTarihi: null, kalemler: [k('2027-02-25'), k('2027-02-20')] }), talep(2, { ihtiyacTarihi: '2027-01-10', kalemler: [k('2027-02-20')] })]);
    sar(<TaleplerimSayfasi />);
    const satir = async (no: string) => (await screen.findByText(no)).closest('tr')!.querySelector('td[data-baslik="İhtiyaç tarihi"]')?.textContent;
    const g = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('tr-TR');
    expect([await satir('ST-2026-001'), await satir('ST-2026-002')]).toEqual([`Sipariş termini ${g('2027-02-20')}`, g('2027-01-10')]);
  });

  it('4702: fason ön talep talebe çevrilince sipariş termini kalemin tarihinin altında gelir', async () => {
    onListe = { onTalepler: [{ ...ON_TALEP, gerekenTarih: null, gidis: null, musteriTermini: '2026-12-20' }], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    const form = formPenceresi();
    expect((form.getByLabelText('Kalemin ihtiyaç tarihi') as HTMLInputElement).value).toBe('');
    expect(await form.findByText(`Sipariş termini ${new Date('2026-12-20T00:00:00').toLocaleDateString('tr-TR')}`)).toBeTruthy();
  });

  it('4702: planda olmayan ön talepte sipariş termini tarih yerine geçmez, bilgi olarak yazılır; talebe çevrilince kalemin tarihi boş gider', async () => {
    onListe = { onTalepler: [{ ...ON_TALEP, gerekenTarih: null, gidis: null, musteriTermini: '2026-12-20' }, SATIS_TALEBI, PLAN_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    await screen.findByText('UE-000031 Op 30 Deneme ısıl işlem');
    const g = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('tr-TR');
    expect(screen.getAllByRole('button', { name: 'Talebe çevir' }).map((b) => b.closest('tr')!.querySelector('td[data-baslik="İhtiyaç tarihi"]')?.textContent))
      .toEqual([`Sipariş termini ${g('2026-12-20')}`, `Sipariş termini ${g('2026-11-20')}`, g('2026-11-10')]);
    // Rozet yalnız plan tarihinden hesaplanır; geçmiş sipariş termini aciliyet doğurmaz.
    expect(screen.queryByText(/^(Geç kalıyor|Bugün açılmalı)$/)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Talebe çevir' })[1]!);
    const form = within(await screen.findByRole('dialog', { name: 'Yeni talep' }));
    expect((form.getByLabelText('İhtiyaç tarihi') as HTMLInputElement).value).toBe('');
    expect((form.getByLabelText('Kalemin ihtiyaç tarihi') as HTMLInputElement).value).toBe('');
    expect(form.getByText(`Sipariş termini ${g('2026-11-20')}`)).toBeTruthy();
  });

  it('3429-3 F3: "Ön talep" süzgecinde satış kalemi ile plan ihtiyacı tek talepte birleşir', async () => {
    onListe = { onTalepler: [ON_TALEP, PLAN_TALEBI, SATIS_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    await screen.findByText('UE-000031 Op 30 Deneme ısıl işlem');
    durumSec(/^Ön talep/);
    const kutular = await screen.findAllByRole('checkbox', { name: 'Seç: HM-00007 · Deneme rulman' });
    expect(kutular).toHaveLength(2);
    for (const k of kutular) fireEvent.click(k);
    fireEvent.click(screen.getByRole('button', { name: 'Tek talepte birleştir' }));
    const form = formPenceresi();
    await waitFor(() => expect((form.getByLabelText('Talep türü') as HTMLInputElement).value).toBe('Malzeme'));
  });

  it('898 a Dal 2: fason adım ve plan ihtiyacı birlikte birleştirilmez; uyarı çıkar, form açılmaz', async () => {
    onListe = { onTalepler: [ON_TALEP, PLAN_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    await screen.findByText('UE-000031 Op 30 Deneme ısıl işlem');
    durumSec(/^Ön talep/);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seç: UE-000031 Op 30 Deneme ısıl işlem' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: HM-00007 · Deneme rulman' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tek talepte birleştir' }));
    expect(await screen.findByText('Fason adım ile malzeme ihtiyacı ayrı talep olur.')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Yeni talep' })).toBeNull();
  });

  it('898 a: talepler durum süzgeciyle süzülür, aranır; talebin sayfasında uygulanan parça ve fason adım kendi sütunlarında', async () => {
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    await screen.findByText('ST-2026-012');
    durumSec(/^Geldi/);
    expect(await screen.findByText('Bu süzgeçle talep yok.')).toBeTruthy();
    durumSec(/^Hepsi/);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'talep 12' } });
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Talepler' })).getAllByRole('row').filter((r) => r.querySelector('td[data-sutun="no"]'))).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: '' } });
    fireEvent.click(await screen.findByText('ST-2026-001'));
    const kalem = within(await screen.findByRole('table', { name: 'ST-2026-001 kalemleri' }));
    expect(hucre(kalem, 'Deneme serbest', 'islenen')).toBe('Deneme flanşMM-00009 · Rev B');
    expect(hucre(kalem, 'Deneme serbest', 'fason')).toBe('UE-000031 · Op 30');
    expect(hucre(kalem, 'Deneme serbest', 'miktar')).toBe('2 adet');
  });
});

describe('4086: kalem listesi tablodur', () => {
  it('kalem tablosunda bütün kalemlerde boş sütun yoktur; onay bekleyen şartlı alternatif sütunda "Onayınızda" yazar', async () => {
    const sartli = { teklifId: '00000000-0000-4000-8000-000000000901', alternatif: { kalite: '6082', durum: null, yuzey: null, olcu: {} }, nedenler: [], izin: null, izinZaman: null, izinNotu: null };
    talepSayfasiKur([talep(5, { benim: true, kalemler: [
      { id: '00000000-0000-4000-8000-000000000801', ad: 'Deneme çubuk', miktar: '6', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, sartliAlternatifler: [sartli] },
      { id: '00000000-0000-4000-8000-000000000802', ad: 'Deneme lama', miktar: '1', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null },
    ] })]);
    await talebiAc('ST-2026-005');
    const kalem = within(screen.getByRole('table', { name: 'ST-2026-005 kalemleri' }));
    expect(basliklar(kalem)).toEqual(['kalem', 'miktar', 'gelen', 'kalan', 'istenen', 'nerede', 'beklenen', 'alternatif']);
    expect(hucre(kalem, 'Deneme çubuk', 'alternatif')).toBe('Onayınızda');
    expect(hucre(kalem, 'Deneme lama', 'alternatif')).toBe(BOS);
    expect(screen.getByText('Onayınızı bekliyor')).toBeTruthy();
  });
  it('kalem satırı açılınca malzeme kartının ayrıntısı görünür; karşılığı olan kalemde Karşılık sütunu değerini yazar', async () => {
    const malzeme = { kalite: '6061', durum: null, islem: null, olcu: null, aciklama: null, ayrinti: [{ ad: 'Standart', deger: 'ORN-EN 573' }] };
    talepSayfasiKur([talep(6, { benim: true, kalemler: [
      { id: '00000000-0000-4000-8000-000000000811', ad: 'Deneme çubuk', miktar: '24', birim: 'kg', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzeme, malzemeNo: 21, karsilik: { miktar: '9.7', birim: 'adet' } },
    ] })]);
    await talebiAc('ST-2026-006');
    const kalem = within(screen.getByRole('table', { name: 'ST-2026-006 kalemleri' }));
    expect(hucre(kalem, 'Deneme çubuk', 'karsilik')).toBe(karsilikYaz({ miktar: '9.7', birim: 'adet' }));
    expect(kalem.queryByText('ORN-EN 573')).toBeNull();
    fireEvent.click(kalem.getByRole('button', { name: 'Aç: Deneme çubuk' }));
    expect(kalem.getByText('Standart').tagName).toBe('DT');
    expect(kalem.getByText('ORN-EN 573').tagName).toBe('DD');
  });
  it('yoksayılan ön talepler "Ön talep" süzgecinin altındadır (ön talep kalmasa da); "Geri al" o kaydın kimliğiyle geri alır', async () => {
    onListe = { onTalepler: [], yoksayilanlar: [
      { id: 7, kaynak: 'plan', baslik: 'HM-00007 Deneme rulman', neden: 'Plan değişecek', kisiAdi: null, zaman: '2026-11-29T08:00:00Z' },
      { id: 8, kaynak: 'fason', baslik: 'UE-000031 Op 30', neden: 'Başka talepte var', kisiAdi: null, zaman: '2026-11-29T09:00:00Z' },
    ] };
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    await screen.findByText('ST-2026-001');
    expect(screen.queryByText('Yoksayılanlar (2)')).toBeNull();
    durumSec(/^Ön talep 0/);
    fireEvent.click(await screen.findByText('Yoksayılanlar (2)'));
    const tablo = within(screen.getByRole('table', { name: 'Yoksayılan ön talepler' }));
    fireEvent.click(within(tablo.getByRole('row', { name: /UE-000031 Op 30/ })).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/satin-alma-on-talepleri/geri-al')?.govde).toEqual({ id: 8 }));
  });

  it('seçilen ön talebin kutusu işaretli görünür; plan satırı yalnız açık talebe bağlanır', async () => {
    onListe = { onTalepler: [PLAN_TALEBI], yoksayilanlar: [] };
    const kalem = { ad: 'Deneme rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzemeNo: 7 };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = adres.replace('/api', '');
      if (yol === '/satin-alma-on-talepleri') return json(200, onListe);
      if (yol.startsWith('/satin-alma-taleplerim?')) {
        return json(200, { talepler: [talep(1, { durum: 'onayda', kalemler: [kalem] }), talep(2, { durum: 'teslim_alindi', kalemler: [kalem] })], toplam: 2 } satisfies TaleplerimCevabi);
      }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    sar(<TaleplerimSayfasi />);
    await screen.findByText('HM-00007 · Deneme rulman');
    durumSec(/^Ön talep/);
    const kutu = await screen.findByRole('checkbox', { name: 'Seç: HM-00007 · Deneme rulman' }) as HTMLInputElement;
    expect(kutu.checked).toBe(false);
    fireEvent.click(kutu);
    expect(kutu.checked).toBe(true);
    expect(screen.getByRole('button', { name: /^ST-2026-001 talebini aç/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^ST-2026-002 talebini aç/ }), 'teslim alınmış talep bağlanmaz').toBeNull();
  });
});
