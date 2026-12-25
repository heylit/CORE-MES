import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { FormEki, KayitCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { DosyaHatasi } from '../../ortak/veri/dosya-aktarimi.ts';
import { KayitSayfasi } from './FormDoldur.tsx';
import { ekResimleri, kayitBelgesi } from './form-pdf.ts';
import { bosOge, ogeOzeti } from './gorunum.ts';
import { turCevir } from './oge.ts';
import { satirdanOge } from './yazidan.ts';

const aktarim = vi.hoisted(() => ({ yukle: vi.fn() }));
vi.mock('../../ortak/veri/dosya-aktarimi.ts', async (asil) => ({ ...await asil<object>(), dosyaYukle: aktarim.yukle }));
vi.mock('../../ortak/veri/foto-hazirla.ts', async (asil) => ({ ...await asil<object>(), fotografHazirla: async (d: File) => ({ veri: new Uint8Array([1]), ad: d.name }) }));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const EK: FormEki = { ozet: 'a'.repeat(64), ad: 'ORN-bir.jpg', boyut: 1536 * 1024, tur: 'jpeg', ekleyen: { id: 4, ad: 'ORN-Teknisyen' }, zaman: '2026-12-24T09:15:00+03:00' };
const KAYIT = {
  id: 7, no: 'FK-2026-0007', durum: 'taslak',
  sablon: {
    sablonId: 3, surumId: 9, kod: 'ORN-FR-021', ad: 'ORN-Hasar formu', kategori: 'Kalite', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12',
    icerik: { ogeler: [
      { anahtar: 'miktar', baslik: 'Miktar', ipucu: null, tur: 'alan', tip: 'sayi', zorunlu: false, birim: null, secenekler: [] },
      { anahtar: 'foto', baslik: 'Fotoğraf', ipucu: null, tur: 'ek', enCok: 2, zorunlu: true },
    ] },
  },
  cevaplar: {}, ekler: {}, ekGecmisi: [], olcumSonuclari: {},
  hazirlayan: { id: 4, ad: 'ORN-Teknisyen' }, olusturma: '2026-11-30T09:15:00+03:00', guncelleme: null, onaylayan: null, onayZamani: null,
  yazabilir: true, onaylayabilir: false, geriGonderme: null, baglam: null, surum: 1,
} satisfies KayitCevabi;

interface Istek { yol: string; govde: unknown; kimlik: string | undefined }
// `ekle` ek-ekle ucunun cevabını verir; atarsa bağlantı kesilmiş sayılır.
function ac(kayit: KayitCevabi, ekle: (n: number) => Response = () => json(200, { ekler: { foto: [EK] }, ekGecmisi: [] })) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s: RequestInit = {}) => {
    const yol = adres.replace('/api', '');
    if (s.method === 'POST') istekler.push({ yol, govde: s.body === undefined ? null : JSON.parse(String(s.body)), kimlik: (s.headers as Record<string, string> | undefined)?.[ISTEK_KIMLIGI_BASLIGI] });
    if (yol === '/formlar/kayitlar/7') return json(200, kayit);
    if (yol.endsWith('/ek-ekle')) return ekle(istekler.filter((x) => x.yol.endsWith('/ek-ekle')).length);
    if (yol.endsWith('/kaldir')) return json(200, { ekler: {}, ekGecmisi: [] });
    if (yol.endsWith('/kaydet')) return json(200, { ...kayit, cevaplar: (istekler.at(-1)?.govde as { cevaplar: KayitCevabi['cevaplar'] }).cevaplar, ekler: { foto: [EK] }, surum: 2 });
    return json(200, { logo: null });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/formlar/kayitlar/7']}><Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
const foto = (ad: string) => new File(['x'], ad, { type: 'image/jpeg' });
const sec = async (...dosyalar: File[]) => { fireEvent.change(await screen.findByLabelText('Fotoğraf: dosya seç'), { target: { files: dosyalar } }); };
const dugme = (ad: string) => screen.getByRole<HTMLButtonElement>('button', { name: ad });

beforeEach(() => { aktarim.yukle.mockReset().mockResolvedValue('a'.repeat(64)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Forma dosya ekleme (4886 D2b)', () => {
  it('cevap yazılıyken dosya eklenir: yazılan kalır, sonraki kaydetme cevabı ilk sürümle gönderir', async () => {
    const istekler = ac(KAYIT);
    fireEvent.change(await screen.findByRole('textbox', { name: /^Miktar/ }), { target: { value: '12' } });
    await sec(foto('ORN-bir.jpg'));
    expect(await screen.findByText('1,5 MB · ORN-Teknisyen · 24.12.2026 09:15')).toBeTruthy();
    expect(istekler[0]).toMatchObject({ yol: '/formlar/kayitlar/7/ek-ekle', govde: { oge: 'foto', ozet: 'a'.repeat(64), ad: 'ORN-bir.jpg' } });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /^Miktar/ }).value).toBe('12');
    fireEvent.click(dugme('Taslağı kaydet'));
    await waitFor(() => expect(istekler).toHaveLength(2));
    expect(istekler[1]?.govde).toEqual({ surum: 1, cevaplar: { miktar: { deger: '12' } } });
  });

  it('dosyalar sırayla gider: ilki bağlanmadan ikincisi başlamaz', async () => {
    const istekler = ac(KAYIT);
    const birak: (() => void)[] = [];
    aktarim.yukle.mockImplementation(() => new Promise<string>((tamam) => { birak.push(() => tamam('a'.repeat(64))); }));
    await sec(foto('ORN-bir.jpg'), foto('ORN-iki.jpg'));
    await waitFor(() => expect(birak).toHaveLength(1));
    await new Promise((r) => { setTimeout(r, 20); });
    expect(birak).toHaveLength(1);
    birak[0]?.();
    await waitFor(() => expect(birak).toHaveLength(2));
    expect(istekler).toHaveLength(1);
  });

  it('bağlama kesilirse "Eklenmedi" yazar, form gönderilmez; yeniden deneme aynı kimlikle gider', async () => {
    const istekler = ac(KAYIT, (n) => { if (n === 1) throw new TypeError('kesildi'); return json(200, { ekler: { foto: [EK] }, ekGecmisi: [] }); });
    await sec(foto('ORN-bir.jpg'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Eklenmedi\./);
    expect(dugme('Onaya gönder').disabled).toBe(true);
    fireEvent.click(dugme('Yeniden dene'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(istekler.map((x) => x.kimlik)).toEqual([istekler[0]?.kimlik, istekler[0]?.kimlik]);
    expect(istekler[0]?.kimlik).toBeTruthy();
    expect(dugme('Onaya gönder').disabled).toBe(false);
  });

  it('yüklenirken kaydedilmez ve gönderilmez', async () => {
    let bitir = (_: string): void => undefined;
    aktarim.yukle.mockReturnValue(new Promise<string>((c) => { bitir = c; }));
    ac(KAYIT);
    fireEvent.change(await screen.findByRole('textbox', { name: /^Miktar/ }), { target: { value: '12' } });
    await sec(foto('ORN-bir.jpg'));
    expect([dugme('Taslağı kaydet').disabled, dugme('Onaya gönder').disabled]).toEqual([true, true]);
    bitir('a'.repeat(64));
    await waitFor(() => expect(dugme('Onaya gönder').disabled).toBe(false));
  });

  it('koşulla gizlenen ekte yarım kalan yükleme göndermeyi kilitlemez (4886 D5)', async () => {
    aktarim.yukle.mockReturnValue(new Promise<string>(() => undefined));
    const [miktar, ek] = KAYIT.sablon.icerik.ogeler;
    const sonuc = { anahtar: 'sonuc', baslik: 'Sonuç', ipucu: null, tur: 'alan' as const, tip: 'secim' as const, zorunlu: false, birim: null, secenekler: ['Kabul', 'Ret'] };
    ac({ ...KAYIT, cevaplar: { sonuc: { deger: 'Ret' } }, sablon: { ...KAYIT.sablon, icerik: { ogeler: [sonuc, miktar!, { ...ek!, kosul: { oge: 'sonuc', degerler: ['Ret'] } }] } } });
    await sec(foto('ORN-bir.jpg'));
    expect(dugme('Onaya gönder').disabled).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: /^Sonuç/ }), { target: { value: 'Kabul' } });
    await waitFor(() => expect(dugme('Onaya gönder').disabled).toBe(false));
  });

  it('sınırı aşan ve türü uymayan dosya nedeniyle yazar; türü uymayan yer tutmaz, sığan eklenir', async () => {
    const istekler = ac({ ...KAYIT, ekler: { foto: [{ ...EK, ozet: 'b'.repeat(64), ad: 'ORN-eski.jpg' }] } });
    await sec(new File(['x'], 'ORN-tablo.xlsx', { type: 'application/vnd.ms-excel' }), foto('ORN-iki.jpg'), foto('ORN-uc.jpg'));
    expect((await screen.findAllByRole('alert')).map((x) => x.textContent)).toEqual([
      'Eklenmedi. Yalnız fotoğraf (PNG, JPEG, WEBP) ya da PDF eklenir.', 'Eklenmedi. Bu alana en çok 2 dosya eklenir.',
    ]);
    await waitFor(() => expect(istekler.map((x) => (x.govde as { ad: string }).ad)).toEqual(['ORN-iki.jpg']));
    // Türü uymayan dosyada yeniden denemenin sonucu değişmez: yalnız sınıra takılanda düğme vardır.
    expect(screen.getAllByRole('button', { name: 'Yeniden dene' })).toHaveLength(1);
    fireEvent.click(dugme('ORN-tablo.xlsx: vazgeç'));
    aktarim.yukle.mockRejectedValue(new DosyaHatasi('Dosya boş.'));
    fireEvent.click(dugme('Yeniden dene'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Eklenmedi. Dosya boş.'));
  });

  it('süren yükleme de yer tutar: ikinci seçim sınırı aşamaz', async () => {
    aktarim.yukle.mockReturnValue(new Promise<string>(() => undefined));
    ac({ ...KAYIT, ekler: { foto: [{ ...EK, ozet: 'b'.repeat(64), ad: 'ORN-eski.jpg' }] } });
    await sec(foto('ORN-bir.jpg'));
    await sec(foto('ORN-iki.jpg'));
    expect((await screen.findAllByRole('alert')).map((x) => x.textContent)).toEqual(['Eklenmedi. Bu alana en çok 2 dosya eklenir.']);
  });

  it('10 MB sınırını aşan PDF yüklenmeden boyuyla reddedilir', async () => {
    ac(KAYIT);
    const pdf = new File(['x'], 'ORN-buyuk.pdf', { type: 'application/pdf' });
    Object.defineProperty(pdf, 'size', { value: 11 * 1024 * 1024 });
    await sec(pdf);
    expect((await screen.findByRole('alert')).textContent).toBe('Eklenmedi. Dosya 11,0 MB; en çok 10,0 MB olabilir.');
    expect(aktarim.yukle).not.toHaveBeenCalled();
  });

  it('okunamayan fotoğraf PDF hazırlığını durdurmaz', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(500, {})));
    expect([...await ekResimleri({ ...KAYIT, ekler: { foto: [EK] } })]).toEqual([[EK.ozet, null]]);
  });

  it('bağlanıp cevabı kaybolan dosyadan vazgeçilince ekranda ekli görünür', async () => {
    let bagli = false;
    ac(KAYIT, () => { bagli = true; throw new TypeError('kesildi'); });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, s: RequestInit = {}) =>
      (bagli && adres.endsWith('/formlar/kayitlar/7') ? json(200, { ...KAYIT, ekler: { foto: [EK] } }) : asil(adres, s))));
    await sec(foto('ORN-bir.jpg'));
    await screen.findByRole('alert');
    fireEvent.click(dugme('ORN-bir.jpg: vazgeç'));
    expect(await screen.findByRole('button', { name: 'ORN-bir.jpg: sil' })).toBeTruthy();
  });

  it('dolu alanda seçim kapanır; silinince açılır', async () => {
    ac({ ...KAYIT, ekler: { foto: [EK, { ...EK, ozet: 'b'.repeat(64), ad: 'ORN-iki.pdf', tur: 'pdf' }] } });
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Dosya seç' })).disabled).toBe(true);
    fireEvent.click(dugme('ORN-bir.jpg: sil'));
    await waitFor(() => expect(dugme('Dosya seç').disabled).toBe(false));
  });

  it('silinen dosya geri alınır: yeniden yüklenmeden aynı adla bağlanır', async () => {
    const istekler = ac({ ...KAYIT, ekler: { foto: [EK] } });
    await screen.findByText('ORN-bir.jpg');
    fireEvent.click(dugme('ORN-bir.jpg: sil'));
    expect(await screen.findByText('ORN-bir.jpg silindi.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ORN-bir.jpg: sil' })).toBeNull();
    fireEvent.click(dugme('Geri al'));
    expect(await screen.findByRole('button', { name: 'ORN-bir.jpg: sil' })).toBeTruthy();
    expect(istekler.at(-1)).toMatchObject({ yol: '/formlar/kayitlar/7/ek-ekle', govde: { oge: 'foto', ozet: EK.ozet, ad: 'ORN-bir.jpg' } });
    expect(aktarim.yukle).not.toHaveBeenCalled();
  });

  it('onaylayan dosyayı ve gönderildikten sonra değişeni görür; ekleyip silemez', async () => {
    ac({
      ...KAYIT, durum: 'onay-bekliyor', yazabilir: false, onaylayabilir: true, ekler: { foto: [EK] },
      ekGecmisi: [{ olay: 'ek-sildi', oge: 'foto', ad: 'ORN-eski.jpg', kisi: { id: 4, ad: 'ORN-Teknisyen' }, zaman: '2026-12-24T09:20:00+03:00' }],
    });
    const alan = await screen.findByRole('group', { name: /Fotoğraf/ });
    expect(within(alan).getByText('ORN-eski.jpg silindi · ORN-Teknisyen · 24.12.2026 09:20')).toBeTruthy();
    expect(within(alan).getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringContaining('ORN-bir.jpg') as string]);
  });

  it('kâğıtta fotoğraf öğenin yerinde, PDF adıyla; okunamayan resim boş geçmez', () => {
    const m = kayitBelgesi({ ...KAYIT, ekler: { foto: [EK, { ...EK, ozet: 'c'.repeat(64), ad: 'ORN-rapor.pdf', tur: 'pdf', boyut: 2048 }] } }, null);
    expect(m.bolumler.slice(1)).toEqual([
      { tur: 'baslik', metin: '2. Fotoğraf' },
      { tur: 'resimler', resimler: [{ ad: 'ORN-bir.jpg', resim: null }] },
      { tur: 'liste', satirlar: [{ etiket: 'ORN-rapor.pdf', deger: 'PDF, 2 KB' }] },
    ]);
  });

  it('form kurarken: sondaki * eki zorunlu yapar, tür değişince korunur; işaretsiz ekin içeriği eskisiyle aynıdır', () => {
    expect(satirdanOge('Fotoğraf *')).toMatchObject({ tur: 'ek', zorunlu: true });
    expect(satirdanOge('Fotoğraf')).not.toHaveProperty('zorunlu');
    expect(bosOge('ek')).not.toHaveProperty('zorunlu');
    const ek = turCevir({ ...bosOge('alan'), zorunlu: true } as Parameters<typeof turCevir>[0], 'ek');
    expect(ek).toMatchObject({ tur: 'ek', zorunlu: true });
    expect(ogeOzeti(ek)).toBe('En çok 3 dosya · zorunlu');
    expect(turCevir(ek, 'metin')).toMatchObject({ tur: 'alan', zorunlu: true });
  });
});
