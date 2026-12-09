import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { AcikEmirlerCevabi, MalzemeSecenekleriCevabi, OnTalep, OnTalepleriCevabi, Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { BELIRSIZ_MIKTAR } from '../../../ortak/veri/miktar.ts';
import { OnTalepler } from './OnTalepler.tsx';
import { TalepAc } from './TalepAc.tsx';
import { Taleplerim } from './Taleplerim.tsx';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';
import { anahtarlar, karsilikYaz, kartKarsiligi } from './ortak.ts';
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
  miktar: '4.5', birim: 'adet', gerekenTarih: '2026-11-20',
};
let onListe: OnTalepleriCevabi = ON_TALEPLER;
let kartListesi: MalzemeSecenekleriCevabi = KARTLAR;

interface Cagri { yol: string; govde: unknown; kimlik: string | undefined }
// ag.kopuk: hızlı açma isteği cevapsız kalır (sunucuya ulaşılamaz).
function sunucuKur(ag = { kopuk: false }): Cagri[] {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    cagrilar.push({ yol, govde: istek?.body ? JSON.parse(String(istek.body)) : null, kimlik: (istek?.headers as Record<string, string> | undefined)?.['istek-kimligi'] });
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, yol.includes('tur=hizmet') ? HIZMETLER : kartListesi);
    if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
    if (yol === '/satin-alma-on-talepleri') return json(200, onListe);
    if (yol === '/satin-alma-on-talepleri/yoksay') return json(200, { tamam: true });
    if (yol === '/satin-alma-on-talepleri/geri-al') return json(200, { tamam: true });
    if (yol === '/satin-alma-talepleri/hizli-ac') {
      if (ag.kopuk) throw new TypeError('Failed to fetch');
      return json(200, talep(1, { no: 'ST-2026-042' }));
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
const sar = (cocuk: ReactNode, adres = '/taleplerim') => render(
  <MemoryRouter initialEntries={[adres]}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider>
  </MemoryRouter>,
);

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

afterEach(() => { cleanup(); vi.unstubAllGlobals(); onListe = ON_TALEPLER; kartListesi = KARTLAR; });

describe('Ana sayfadan talep (#375)', () => {
  it('3462 a: kalem başına termin ve emir; yalnız varsayılandan farklı olan kalem gövdede taşır', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    fireEvent.change(screen.getByLabelText('İstenen tarih'), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText('Malzeme'), { target: { value: 'rulman' } });
    fireEvent.click(await screen.findByRole('option', { name: /HM-00007 Deneme rulman/ }));
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'Deneme serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(screen.getAllByLabelText(/^Miktar/)[1]!, { target: { value: '2' } });
    expect(screen.getAllByLabelText('Termin').map((x) => (x as HTMLInputElement).value)).toEqual(['2026-12-05', '2026-12-05']);
    const emirler = screen.getAllByLabelText('Kalemin üretim emri');
    await within(emirler[1]!).findByRole('option', { name: 'UE-000031' });
    fireEvent.change(emirler[1]!, { target: { value: '31' } });
    fireEvent.change(screen.getAllByLabelText('Termin')[1]!, { target: { value: '2026-12-19' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    expect(screen.getByText('kart bekliyor')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'Deneme serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(screen.getAllByLabelText(/^Miktar/)[1]!, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect(g.kalemler).toEqual([
      { malzemeNo: 7, ad: '', birim: '', miktar: '3.5', aciklama: '', uygulananMalzemeNo: null, isEmriId: null },
      { malzemeNo: null, ad: 'Deneme serbest', birim: 'adet', miktar: '2', aciklama: '', uygulananMalzemeNo: null, isEmriId: null },
    ]);
    expect(Object.keys(g).sort()).toEqual(['aciklama', 'id', 'ihtiyacTarihi', 'kalemler', 'tur', 'uretimEmriId']);
    expect(g.uretimEmriId).toBeNull();
    expect(g.tur).toBe('malzeme');
  });

  it('isteğe bağlı üretim emri: açık emirler listelenir, seçilen emir gövdeye girer; seçilmezse null gider', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    const secim = await screen.findByLabelText(/Üretim emri/);
    await within(secim).findByRole('option', { name: /UE-000031 · P-31 Deneme parça/ });
    expect((secim as HTMLSelectElement).value).toBe('');
    fireEvent.change(secim, { target: { value: '31' } });
    serbestKalem('2');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect((cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { uretimEmriId: number | null }).uretimEmriId).toBe(31);
    await waitFor(() => expect((screen.getByLabelText(/Üretim emri/) as HTMLSelectElement).value).toBe(''));
  });

  it('Taleplerim satırında emir no görünür', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { talepler: [talep(1, { uretimEmriNo: 'UE-000031' })], toplam: 1 } satisfies TaleplerimCevabi)));
    sar(<Taleplerim />);
    expect((await screen.findByText(/üretim emri UE-000031/)).textContent).toContain('UE-000031');
  });

  it('3711: Taleplerim siparişli kalemde sipariş terminini etiketli yazar; istenenden sonraysa "N gün geç" düz metni, bölünmüş kalemde en geç pay ipucu; siparişsizde istenen tarih kalır', async () => {
    const g = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('tr-TR');
    const k = (ad: string, ek: Partial<Talebim['kalemler'][number]>): Talebim['kalemler'][number] =>
      ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ihtiyacTarihi: '2026-12-10', siparisTermini: null, ...ek });
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { talepler: [talep(1, { durum: 'siparis_verildi', ihtiyacTarihi: '2026-12-10', kalemler: [
      k('Deneme çubuk', { siparisTermini: '2026-12-20', siparisPayAdedi: 2 }),
      k('Deneme levha', { siparisTermini: '2026-12-10', siparisPayAdedi: 1 }),
      k('Deneme flanş', { siparisTermini: '2026-12-05', siparisPayAdedi: 1 }),
      k('Deneme burç', {}),
    ] })], toplam: 1 } satisfies TaleplerimCevabi)));
    sar(<Taleplerim tam />);
    fireEvent.click(await screen.findByText('Deneme çubuk', { selector: 'td b' }));
    const kalemTablosu = within(screen.getByRole('table', { name: 'ST-2026-001 kalemleri' }));
    const hucre = (ad: string) => within(kalemTablosu.getByText(ad).closest('tr')!).getByText((_, e) => e?.getAttribute('data-baslik') === 'Termin' && e.tagName === 'TD').textContent;
    expect(hucre('Deneme çubuk')).toBe(`${g('2026-12-20')}sipariş · istenen ${g('2026-12-10')} · 10 gün geç`);
    expect(hucre('Deneme levha')).toBe(`${g('2026-12-10')}sipariş`);
    expect(hucre('Deneme flanş')).toBe(`${g('2026-12-05')}sipariş · istenen ${g('2026-12-10')}`);
    expect(hucre('Deneme burç')).toBe(g('2026-12-10'));
    expect(screen.getByTitle('Birden çok firmaya bölünmüş; en geç payın günü').textContent).toBe(g('2026-12-20'));
  });

  it('SAT-78 (2871): Taleplerim kalemi kg karşılığını gösterir; karşılığı olmayan kalemde gösterilmez', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { talepler: [talep(1, { kalemler: [
      { ad: 'Deneme çubuk', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, karsilik: { miktar: '10.25', birim: 'kg' } },
      { ad: 'Deneme levha', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, karsilik: null },
    ] })], toplam: 1 } satisfies TaleplerimCevabi)));
    sar(<Taleplerim />);
    const satir = await screen.findByText(/Deneme çubuk 4 adet/);
    expect(satir.textContent).toContain('Deneme çubuk 4 adet (≈ 10,25 kg), Deneme levha 3 adet');
    expect(satir.textContent).not.toContain('Deneme levha 3 adet (');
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
      if (yol.startsWith('/satin-alma-taleplerim?')) return json(200, { talepler: [duzenlenen, talep(2, { durum: 'teklif_isteniyor', duzenlenebilir: false })], toplam: 2 } satisfies TaleplerimCevabi);
      if (yol.endsWith('/talebimi-duzenle')) return json(200, { ...duzenlenen, surum: 4 });
      if (yol === '/satin-alma-on-talepleri') return json(200, onListe);
      if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    sar(<TaleplerimSayfasi />, '/taleplerim?bolum=liste');
    fireEvent.click(await screen.findByText('ST-2026-002'));
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    fireEvent.click(screen.getByText('ST-2026-001'));
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    expect(await screen.findByText(`Talebi düzenle: ${duzenlenen.no}`)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Talep türü' })).toBeNull();
    const miktar = screen.getByLabelText(/^Miktar \(adet\)/) as HTMLInputElement;
    expect(miktar.value).toBe('3');
    fireEvent.change(miktar, { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri kaydet' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === `/satin-alma-talepleri/${duzenlenen.id}/talebimi-duzenle`)).toBe(true));
    expect(cagrilar.find((c) => c.yol.endsWith('/talebimi-duzenle'))!.govde).toEqual({
      surum: 3, ihtiyacTarihi: '2026-12-01', aciklama: 'Eski not',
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
      if (yol.startsWith('/satin-alma-taleplerim?')) return json(200, { talepler: [kok], toplam: 1 } satisfies TaleplerimCevabi);
      if (yol.endsWith('/guncelleme-ac')) return json(200, talep(9, { durum: 'taslak' }));
      if (yol === '/satin-alma-on-talepleri') return json(200, onListe);
      if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    }));
    sar(<TaleplerimSayfasi />, '/taleplerim?bolum=liste');
    // 3797: grup notu ve düzenleme düğmeleri satır açılınca görünür; satıra basmak açar.
    fireEvent.click(await screen.findByText('ST-2026-001'));
    expect((await screen.findByText(/Güncellemeleri:/)).textContent).toContain('ST-2026-009 satın almada');
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Güncelleme talebi aç' }));
    expect(await screen.findByText(`Güncelleme talebi: ${kok.no}`)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Miktar \(adet\)/), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Güncelleme talebini gönder' }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === `/satin-alma-talepleri/${kok.id}/guncelleme-ac`)).toBe(true));
    const govde = cagrilar.find((c) => c.yol.endsWith('/guncelleme-ac'))!.govde as Record<string, unknown>;
    expect(typeof govde.id).toBe('string');
    expect({ ...govde, id: undefined }).toEqual({
      id: undefined, surum: 5, ihtiyacTarihi: '2026-12-01', aciklama: 'Eski not',
      kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', malzemeNo: null, ad: '', birim: '', miktar: '6', aciklama: '', ihtiyacTarihi: '2026-12-01' }],
    });
  });

  it('4317 D2: yan pencerede Düzenle yalnız düzenlenebilir talepte, Güncelleme talebi aç yalnız teklif toplanırken; onaydaki talepte ikisi de yok', async () => {
    const kalemli = (ad: string) => [{ ad, miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }];
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { talepler: [
      talep(1, { durum: 'taslak', duzenlenebilir: true, guncellenebilir: false, kalemler: kalemli('Deneme taslak') }),
      talep(2, { durum: 'teklif_isteniyor', duzenlenebilir: false, guncellenebilir: true, kalemler: kalemli('Deneme teklifte') }),
      talep(3, { durum: 'onayda', duzenlenebilir: false, guncellenebilir: false, kalemler: kalemli('Deneme onayda') }),
    ], toplam: 3 } satisfies TaleplerimCevabi)));
    const duzenle = vi.fn();
    sar(<Taleplerim tam duzenle={duzenle} />);
    const pencere = async (ad: string) => {
      fireEvent.click(await screen.findByText(ad, { selector: 'td b' }));
      return within(screen.getByRole('dialog', { name: ad }));
    };
    const kapat = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    const taslak = await pencere('Deneme taslak');
    expect(taslak.queryByRole('button', { name: 'Güncelleme talebi aç' })).toBeNull();
    fireEvent.click(taslak.getByRole('button', { name: 'Düzenle' }));
    expect(duzenle).toHaveBeenLastCalledWith(expect.objectContaining({ no: 'ST-2026-001' }), 'duzenle');
    await kapat();
    const teklifte = await pencere('Deneme teklifte');
    expect(teklifte.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    fireEvent.click(teklifte.getByRole('button', { name: 'Güncelleme talebi aç' }));
    expect(duzenle).toHaveBeenLastCalledWith(expect.objectContaining({ no: 'ST-2026-002' }), 'guncelle');
    await kapat();
    const onayda = await pencere('Deneme onayda');
    expect(onayda.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(onayda.queryByRole('button', { name: 'Güncelleme talebi aç' })).toBeNull();
    expect(onayda.getByRole('table', { name: 'ST-2026-003 kalemleri' })).toBeTruthy();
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
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Değiştir' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hizmet' }));
    expect(screen.getByRole('button', { name: 'Hizmet' }).getAttribute('aria-pressed')).toBe('true');
    const kutu = screen.getByRole('combobox', { name: 'Hizmet' });
    fireEvent.change(kutu, { target: { value: 'kaplama' } });
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/satin-alma-malzeme-secenekleri?ara=kaplama&tur=hizmet')).toBe(true));
    expect(cagrilar.filter((c) => c.yol.startsWith('/satin-alma-malzeme-secenekleri?')).every((c) => c.yol.endsWith('tur=hizmet'))).toBe(true);
    fireEvent.click(await screen.findByRole('option', { name: /HZ-00011/ }));
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { tur: string; kalemler: unknown[] };
    expect([g.tur, g.kalemler]).toEqual(['hizmet', [{ malzemeNo: 11, ad: '', birim: '', miktar: '8', aciklama: '', uygulananMalzemeNo: null, isEmriId: null }]]);
  });

  it('gönderilen talep ana sayfadaki satın alma sayılarını da yeniler', async () => {
    sunucuKur();
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const yenile = vi.spyOn(istemci, 'invalidateQueries');
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><TalepAc /></BildirimSaglayici></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'Deneme serbest' } });
    fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect(yenile.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual(anahtarlar.ozet);
  });

  it('eksik kalemle gönderilmez; kart sayfasına yeni sekmede bağlantı vardır', async () => {
    const cagrilar = sunucuKur();
    sar(<TalepAc />);
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/malzemeyi seçin/);
    expect(cagrilar.some((c) => c.yol === '/satin-alma-talepleri/hizli-ac')).toBe(false);
    const bag = screen.getByRole('link', { name: /Kataloğu/ });
    expect([bag.getAttribute('target'), bag.getAttribute('rel')]).toEqual(['_blank', 'noopener']);
  });

  const serbestKalem = (miktar: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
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
      if (i > 0) await screen.findByRole('button', { name: 'Adıyla yazın' });
      serbestKalem(girilen);
      fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
      await waitFor(() => expect(cagrilar.filter((c) => c.yol === '/satin-alma-talepleri/hizli-ac').length).toBe(i + 1));
      gonderilenler.push(gonderilenMiktar(cagrilar));
    }
    expect(gonderilenler).toEqual(['12.5', '12.5', '1250.5']);
    await screen.findByRole('button', { name: 'Adıyla yazın' });
    const once = cagrilar.length;
    serbestKalem('1.250');
    for (const [yanlis, ileti] of [['1.250', BELIRSIZ_MIKTAR], ['iki', 'Miktarı sayı olarak yazın'], ['-3', 'Miktar sıfırdan büyük olmalı.']] as const) {
      fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: yanlis } });
      fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(ileti));
    }
    expect(cagrilar.slice(once).some((c) => c.yol === '/satin-alma-talepleri/hizli-ac')).toBe(false);
  });

  it('KD-010: ağ kopunca elle yeniden gönderim aynı kimlikle gider; form değişince kimlik yenilenir', async () => {
    const ag = { kopuk: true };
    const cagrilar = sunucuKur(ag);
    sar(<TalepAc />);
    serbestKalem('2');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByRole('alert', {}, { timeout: 8000 });
    const ac = () => cagrilar.filter((c) => c.yol === '/satin-alma-talepleri/hizli-ac');
    const ilk = ac()[0]!;
    expect(new Set(ac().map((c) => c.kimlik))).toEqual(new Set([ilk.kimlik]));
    expect(ilk.kimlik).toBe((ilk.govde as { id: string }).id);
    ag.kopuk = false;
    const dugme = screen.getByRole('button', { name: 'Talebi gönder' }) as HTMLButtonElement;
    await waitFor(() => expect(dugme.disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect([ac().at(-1)!.kimlik, (ac().at(-1)!.govde as { id: string }).id]).toEqual([ilk.kimlik, ilk.kimlik]);
    serbestKalem('3');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilenMiktar(cagrilar)).toBe('3'));
    expect(ac().at(-1)!.kimlik).not.toBe(ilk.kimlik);
  }, 15_000);

  it('Taleplerim son 10 talebi durumuyla gösterir, kart bekleyeni işaretler; "Tümü" hepsini açar', async () => {
    const cagrilar = sunucuKur();
    sar(<Taleplerim />);
    await screen.findByText('ST-2026-001');
    expect(screen.getAllByRole('listitem')).toHaveLength(10);
    expect(screen.getByText('Onayda')).toBeTruthy();
    expect(screen.getByText('1 kalem kart bekliyor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tümü (12)' }));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(12));
    expect(cagrilar.map((c) => c.yol)).toContain('/satin-alma-taleplerim?sinir=500');
  });
});

describe('Planlama menüsünde Taleplerim sayfası (12.10.2026)', () => {
  it('menüde Planlama grubundadır; rotası ön talepleri, kişinin taleplerini ve talep formunu üç bölümde açar', async () => {
    expect(SAYFALAR.find((x) => x.yol === '/taleplerim')).toMatchObject({ islem: 'sayfa.taleplerim', grup: 'Planlama', baslik: 'Taleplerim' });
    expect(rotalar.find((r) => r.yol === '/taleplerim')?.ekran).toBe(TaleplerimSayfasi);
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    expect((await screen.findAllByText('UE-000031')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: /^Taleplerim/ }));
    expect(await screen.findByText(/ST-2026-001/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Yeni talep/ }));
    expect(screen.getByLabelText('Malzeme')).toBeTruthy();
  });

  it('1237: Ctrl K komutu adresle yeni talep bölümünü, arama sonucu talep listesini açar', async () => {
    sunucuKur();
    sar(<TaleplerimSayfasi />, '/taleplerim?bolum=yeni');
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Yeni talep/ }).getAttribute('aria-selected')).toBe('true'));
    cleanup();
    sar(<TaleplerimSayfasi />, '/taleplerim?bolum=liste');
    expect(await screen.findByText(/ST-2026-001/)).toBeTruthy();
  });

  it('898 a: ön talep "Talebe çevir" formu hizmet, emir, parça ve fason bağıyla doldurur; gönderimde bağ gövdeye girer', async () => {
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    expect(screen.getByRole('button', { name: 'Hizmet' }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByRole('button', { name: 'Malzeme' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Deneme flanş')).toBeTruthy();
    expect((screen.getByLabelText(/Kalem adı/) as HTMLInputElement).value).toBe('Deneme ısıl işlem');
    expect(screen.getByText(/Siparişe gitmesi için hizmet kartını şimdi seçin/), '3984: kartsız fason kalemi uyarısı').toBeTruthy();
    expect((screen.getByLabelText('İstenen tarih') as HTMLInputElement).value).toBe('2026-11-03');
    await waitFor(() => expect((screen.getByLabelText(/Üretim emri/) as HTMLSelectElement).value).toBe('31'));
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect([g.tur, g.uretimEmriId, g.ihtiyacTarihi, g.kalemler]).toEqual(['hizmet', 31, '2026-11-03', [
      { malzemeNo: null, ad: 'Deneme ısıl işlem', birim: 'adet', miktar: '12', aciklama: '', uygulananMalzemeNo: 9, isEmriId: 501 },
    ]]);
    expect(screen.getByRole('tab', { name: /^Taleplerim/ }).getAttribute('aria-selected')).toBe('true');
  });

  // 3329: üretim emrinden "Satın alma talebi aç" taslakla ve emrin kimliğiyle gelir; form o emre bağlı açılır, emir yeniden seçtirilmez.
  it('3329: emirden gelen plan taslağında üretim emri seçili gelir; gönderimde bağ gövdeye girer', async () => {
    const cagrilar = sunucuKur();
    render(
      <MemoryRouter initialEntries={[{ pathname: '/taleplerim', search: '?bolum=yeni', state: { taslak: [PLAN_TALEBI], uretimEmriId: 31 } }]}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Yeni talep/ }).getAttribute('aria-selected')).toBe('true'));
    expect(screen.getByRole('button', { name: 'Malzeme' }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect((screen.getByLabelText(/Üretim emri/) as HTMLSelectElement).value).toBe('31'));
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect([g.tur, g.uretimEmriId, g.ihtiyacTarihi]).toEqual(['malzeme', 31, '2026-11-10']);
  });

  it('3364: emirden gelen kimlik açık emirler listesinde yoksa seçim boş kalır, gövdeye bağ girmez', async () => {
    const cagrilar = sunucuKur();
    render(
      <MemoryRouter initialEntries={[{ pathname: '/taleplerim', search: '?bolum=yeni', state: { taslak: [PLAN_TALEBI], uretimEmriId: 99 } }]}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider>
      </MemoryRouter>,
    );
    await within(await screen.findByLabelText(/Üretim emri/)).findByRole('option', { name: /UE-000031/ });
    expect((screen.getByLabelText(/Üretim emri/) as HTMLSelectElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    expect((cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as { uretimEmriId: number | null }).uretimEmriId).toBeNull();
  });

  const emirdenAc = () => render(
    <MemoryRouter initialEntries={[{ pathname: '/taleplerim', search: '?bolum=yeni', state: { taslak: [PLAN_TALEBI], uretimEmriId: 31 } }]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider>
    </MemoryRouter>,
  );
  const emirAlani = () => (screen.getByLabelText(/Üretim emri/) as HTMLSelectElement).value;

  it('3364: emirden gelen talep gönderilince sonraki yeni talep emirsiz açılır', async () => {
    sunucuKur();
    emirdenAc();
    await waitFor(() => expect(emirAlani()).toBe('31'));
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    fireEvent.click(screen.getByRole('tab', { name: /^Yeni talep/ }));
    await waitFor(() => expect(emirAlani()).toBe(''));
  });

  it('3695: plan ihtiyacı satırı aynı malzeme için kişinin açık talebine bağlanır ve bağlantı listeyi açar', async () => {
    onListe = { onTalepler: [PLAN_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const bag = await screen.findByRole('button', { name: 'ST-2026-001 talebini Taleplerim listesinde göster, durum Onayda' });
    fireEvent.click(bag);
    expect((await screen.findByRole('tab', { name: /Taleplerim/ })).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByText(/ST-2026-001/)).toBeTruthy();
  });

  it('3364: emirden gelen form açıkken emirsiz ön talep çevrilince emir alanı boş kalır', async () => {
    onListe = { onTalepler: [PLAN_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    emirdenAc();
    await waitFor(() => expect(emirAlani()).toBe('31'));
    fireEvent.click(screen.getByRole('tab', { name: /^Ön talepler/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Talebe çevir' }));
    await waitFor(() => expect(emirAlani()).toBe(''));
  });

  it('3329: emirsiz gelen plan taslağında üretim emri boş kalır', async () => {
    sunucuKur();
    render(
      <MemoryRouter initialEntries={[{ pathname: '/taleplerim', search: '?bolum=yeni', state: { taslak: [PLAN_TALEBI] } }]}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider>
      </MemoryRouter>,
    );
    await within(await screen.findByLabelText(/Üretim emri/)).findByRole('option', { name: /UE-000031/ });
    expect((screen.getByLabelText(/Üretim emri/) as HTMLSelectElement).value).toBe('');
  });

  it('3979: siparişsiz gönderilmiş fason adım firmadaki adediyle görünür, gidiş tarihi yazılmaz; gönderilmemiş adım gidişini gösterir', async () => {
    onListe = { onTalepler: [{ ...ON_TALEP, firmada: 4 }, { ...ON_TALEP, isEmriId: 502, opNo: 40, gidis: null, firmada: null }], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    expect(await screen.findByText('Siparişsiz gönderildi')).toBeTruthy();
    expect(screen.getByText(/4 adet firmada; dönüş için talebe çevirin/)).toBeTruthy();
    expect(screen.getAllByText(/^Gidiş: bilinmiyor/)).toHaveLength(1);
    expect(screen.queryByText(/firmaya gönderilmemiş/)).toBeNull();
    expect(screen.getAllByText('Geç kalıyor'), 'gönderilmiş adımda gidiş aciliyeti yazılmaz').toHaveLength(1);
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

  it('898 a Dal 2: plan ihtiyacı hesabıyla görünür; talebe çevirince malzeme kartı ve kalan miktarla dolar; yoksayma malzemeyle gider', async () => {
    onListe = { onTalepler: [PLAN_TALEBI], yoksayilanlar: [] };
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    expect(await screen.findByText(/Eksik 10 − açık sipariş 2 − açık talep 1,5/)).toBeTruthy();
    expect(screen.getByText('Stok kaydı yok')).toBeTruthy();
    expect(screen.getByText('Bekleyen fason ön talep yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yoksay' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yoksay' }));
    await screen.findByText('Ön talep yoksayıldı.');
    expect(cagrilar.find((c) => c.yol === '/satin-alma-on-talepleri/yoksay')!.govde).toEqual({ kaynak: 'plan', malzemeNo: 7, neden: 'Stokta var, sayım güncel değil' });
    fireEvent.click(screen.getByRole('button', { name: 'Talebe çevir' }));
    expect(screen.getByRole('button', { name: 'Malzeme' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Plan ihtiyacı', { selector: '.sa-talep-kaynak *' })).toBeTruthy();
    expect((screen.getByLabelText('İstenen tarih') as HTMLInputElement).value).toBe('2026-11-10');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect([g.tur, g.uretimEmriId, g.kalemler]).toEqual(['malzeme', null, [
      { malzemeNo: 7, ad: '', birim: '', miktar: '6.5', aciklama: '', uygulananMalzemeNo: null, isEmriId: null },
    ]]);
  });

  it('4216 A: plan satırı açılınca emir kırılımı görünür; talebe çevirince her emir ve parti kendi kalemi (miktar, termin, emir bağı)', async () => {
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
    await screen.findByText(/Eksik 10/);
    fireEvent.click(screen.getByRole('button', { name: /^Aç:/ }));
    const kirilim = within(await screen.findByRole('list', { name: 'HM-00007 emir kırılımı' }));
    expect(kirilim.getAllByRole('listitem').map((r) => r.textContent)).toEqual([
      'ORN-UE-0412 40 adet 22.12.2026', 'ORN-UE-0412/2 40,5 adet 23.12.2026', 'ORN-UE-0412/3 60 adet 28.12.2026',
    ]);
    expect(screen.getByText(/4,5 adet emre bağlanmadan tek kalem açılır/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Talebe çevir' }));
    expect((screen.getByLabelText('İstenen tarih') as HTMLInputElement).value).toBe('2026-12-22');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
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

  it('3429-3 F3: satış siparişi kalemi siparişiyle görünür, yoksayılmaz; talebe çevirince kart, miktar ve sipariş kalemiyle gider', async () => {
    onListe = { onTalepler: [SATIS_TALEBI], yoksayilanlar: [] };
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    expect(await screen.findByText('ORN-SS-008')).toBeTruthy();
    expect(screen.getByText(/Deneme Müşteri/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yoksay' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Talebe çevir' }));
    expect(screen.getByRole('button', { name: 'Malzeme' }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByRole('button', { name: 'Hizmet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Satış siparişi', { selector: '.sa-talep-kaynak *' })).toBeTruthy();
    expect(screen.getByText(/Kart siparişteki karttır/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Değiştir' })).toBeNull();
    expect((screen.getByLabelText('İstenen tarih') as HTMLInputElement).value).toBe('2026-11-20');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await screen.findByText('ST-2026-042 açıldı; satın almaya düştü.');
    const g = cagrilar.find((c) => c.yol === '/satin-alma-talepleri/hizli-ac')!.govde as Record<string, unknown>;
    expect([g.tur, g.kalemler]).toEqual(['malzeme', [
      { malzemeNo: 7, ad: '', birim: '', miktar: '4.5', aciklama: '', uygulananMalzemeNo: null, isEmriId: null, satisSiparisSatiriId: 81 },
    ]]);
  });

  it('3429-3 F3: satış kalemi ile plan ihtiyacı aynı malzeme talebinde birleşir; fason adımla birleşmez', async () => {
    onListe = { onTalepler: [ON_TALEP, PLAN_TALEBI, SATIS_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByLabelText('HM-00007 seç'));
    fireEvent.click(screen.getByLabelText('ORN-SS-008 HM-00007 seç'));
    expect((screen.getByRole('button', { name: 'Tek talepte birleştir' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByLabelText('UE-000031 Op 30 Deneme ısıl işlem seç'));
    expect(screen.getByText(/fason adım ile malzeme ihtiyacı ayrı talep olur/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Tek talepte birleştir' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('898 a Dal 2: fason adım ve plan ihtiyacı birlikte seçilince birleştirme kapalıdır', async () => {
    onListe = { onTalepler: [ON_TALEP, PLAN_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByLabelText('UE-000031 Op 30 Deneme ısıl işlem seç'));
    fireEvent.click(screen.getByLabelText('HM-00007 seç'));
    expect(screen.getByText(/fason adım ile malzeme ihtiyacı ayrı talep olur/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Tek talepte birleştir' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('898 a: Taleplerim bölümü kalem kalemdir, gruba göre süzer, arar; satır açılınca uygulanan parça ve fason adım görünür', async () => {
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(screen.getByRole('tab', { name: /^Taleplerim/ }));
    await screen.findByText(/ST-2026-012/);
    fireEvent.click(screen.getByRole('button', { name: /^Geldi/, pressed: false }));
    expect(await screen.findByText('Bu süzgeçle kalem yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Açık/ }));
    const satir = await screen.findByText('Deneme serbest', { selector: 'td b' });
    expect(screen.getByText(/işlenen Deneme flanş · UE-000031 · Op 30/)).toBeTruthy();
    fireEvent.click(satir);
    // 4086: işlenen malzeme (parça, kod, Rev), fason adım ve miktar kalem tablosunda ayrı sütunlardır; tablo kalemin yan penceresindedir.
    const kalem = within(within(screen.getByRole('dialog', { name: 'Deneme serbest' })).getByRole('table', { name: 'ST-2026-001 kalemleri' }));
    expect(hucre(kalem, 'Deneme serbest', 'islenen')).toBe('Deneme flanşMM-00009 · Rev B');
    expect(hucre(kalem, 'Deneme serbest', 'fason')).toBe('UE-000031 · Op 30');
    expect(hucre(kalem, 'Deneme serbest', 'miktar')).toBe('2 adet');
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'talep 12' } });
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Taleplerim kalemleri' })).getAllByRole('row').filter((r) => r.querySelector('td[data-sutun="kalem"]'))).toHaveLength(1));
  });
});

describe('4086: ön talepler ve kalem listesi tablodur', () => {
  it('ön talepler türüne göre üç tablodur; her tür kendi sütunlarıyla, değer kendi hücresinde', async () => {
    onListe = { onTalepler: [ON_TALEP, PLAN_TALEBI, SATIS_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const fason = within(await screen.findByRole('table', { name: 'Rotadaki fason adımlar' }));
    expect(basliklar(fason)).toEqual(['sec', 'emir', 'adim', 'malzeme', 'miktar', 'gereken', 'firma', 'sure', 'gidis', 'eylem']);
    expect(hucre(fason, 'UE-000031', 'malzeme')).toBe('MM-00009 Deneme flanş');
    expect(hucre(fason, 'UE-000031', 'firma')).toBe('Deneme Fason A');
    expect(hucre(fason, 'UE-000031', 'miktar')).toBe('12 adet');
    const plan = within(screen.getByRole('table', { name: 'Plan ihtiyacı' }));
    expect(basliklar(plan)).toEqual(['sec', 'malzeme', 'ad', 'miktar', 'gereken', 'emirler', 'hesap', 'talep', 'eylem']);
    expect(hucre(plan, 'HM-00007', 'hesap')).toBe('Eksik 10 − açık sipariş 2 − açık talep 1,5 = 6,5 adet Stok kaydı yok');
    expect(hucre(plan, 'HM-00007', 'emirler')).toBe('UE-000031, UE-000032');
    const satis = within(screen.getByRole('table', { name: 'Satış siparişi kalemleri' }));
    expect(hucre(satis, 'ORN-SS-008', 'musteri')).toBe('Deneme Müşteri');
    expect(within(satis.getByRole('row', { name: /ORN-SS-008/ })).queryByRole('button', { name: 'Yoksay' }), 'satış kalemi yoksayılmaz').toBeNull();
  });

  it('1024 altında İşlem sütunu seçimin hemen sağındadır, ekran dışına düşmez; geniş ekranda en sağda', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    onListe = { onTalepler: [ON_TALEP, PLAN_TALEBI, SATIS_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    for (const ad of ['Rotadaki fason adımlar', 'Plan ihtiyacı', 'Satış siparişi kalemleri']) {
      expect(basliklar(within(await screen.findByRole('table', { name: ad }))).slice(0, 2), ad).toEqual(['sec', 'eylem']);
    }
  });

  it('telefonda ön talep kayıt kartıdır: başlık emir no, seçim ve Talebe çevir kartta görünür', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const fason = await screen.findByRole('table', { name: 'Rotadaki fason adımlar' });
    const gorunen = [...fason.querySelectorAll('tbody tr:first-child td[data-sutun]:not([data-kart-gizli])')].map((td) => td.getAttribute('data-sutun'));
    expect(gorunen).toEqual(['emir', 'sec', 'adim', 'malzeme', 'miktar', 'gereken', 'eylem']);
    expect(fason.querySelector('td.tc-tablo-kart-baslik')?.textContent).toBe('UE-000031');
  });

  it('ön talep tablosu Gereken sütununa göre sıralanır; boş tarih sonda kalır', async () => {
    onListe = { onTalepler: [
      { ...ON_TALEP, isEmriId: 1, emirNo: 'UE-000001', gerekenTarih: '2026-11-20' },
      { ...ON_TALEP, isEmriId: 2, emirNo: 'UE-000002', gerekenTarih: null },
      { ...ON_TALEP, isEmriId: 3, emirNo: 'UE-000003', gerekenTarih: '2026-11-05' },
    ], yoksayilanlar: [] };
    sunucuKur();
    sar(<TaleplerimSayfasi />);
    const fason = within(await screen.findByRole('table', { name: 'Rotadaki fason adımlar' }));
    const sira = () => fason.getAllByRole('row').slice(1).map((r) => r.querySelector('td[data-sutun="emir"]')?.textContent);
    expect(sira()).toEqual(['UE-000001', 'UE-000002', 'UE-000003']);
    fireEvent.click(fason.getByRole('columnheader', { name: 'Gereken' }).querySelector('button')!);
    await waitFor(() => expect(sira()).toEqual(['UE-000003', 'UE-000001', 'UE-000002']));
  });

  it('kalem tablosunda bütün kalemlerde boş sütun yoktur; onay bekleyen şartlı alternatif sütunda "Onayınızda" yazar', async () => {
    const sartli = { teklifId: '00000000-0000-4000-8000-000000000901', alternatif: { kalite: '6082', durum: null, yuzey: null, olcu: {} }, nedenler: [], izin: null, izinZaman: null, izinNotu: null };
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { talepler: [talep(5, { kalemler: [
      { id: '00000000-0000-4000-8000-000000000801', ad: 'Deneme çubuk', miktar: '6', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, sartliAlternatifler: [sartli] },
      { id: '00000000-0000-4000-8000-000000000802', ad: 'Deneme lama', miktar: '1', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null },
    ] })], toplam: 1 } satisfies TaleplerimCevabi)));
    sar(<Taleplerim tam />);
    fireEvent.click(await screen.findByText('Deneme çubuk', { selector: 'td b' }));
    const kalem = within(await screen.findByRole('table', { name: 'ST-2026-005 kalemleri' }));
    expect(basliklar(kalem)).toEqual(['kalem', 'miktar', 'alternatif']);
    expect(hucre(kalem, 'Deneme çubuk', 'alternatif')).toBe('Onayınızda');
    expect(hucre(kalem, 'Deneme lama', 'alternatif')).toBe(BOS);
    expect(screen.getByText('Onayınızı bekliyor')).toBeTruthy();
  });

  it('kalem satırı açılınca malzeme kartının ayrıntısı görünür; karşılığı olan kalemde Karşılık sütunu değerini yazar', async () => {
    const malzeme = { kalite: '6061', durum: null, islem: null, olcu: null, aciklama: null, ayrinti: [{ ad: 'Standart', deger: 'ORN-EN 573' }] };
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { talepler: [talep(6, { kalemler: [
      { id: '00000000-0000-4000-8000-000000000811', ad: 'Deneme çubuk', miktar: '24', birim: 'kg', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzeme, malzemeNo: 21, karsilik: { miktar: '9.7', birim: 'adet' } },
    ] })], toplam: 1 } satisfies TaleplerimCevabi)));
    sar(<Taleplerim tam />);
    fireEvent.click(await screen.findByText('Deneme çubuk', { selector: 'td b' }));
    const kalem = within(await screen.findByRole('table', { name: 'ST-2026-006 kalemleri' }));
    expect(hucre(kalem, 'Deneme çubuk', 'karsilik')).toBe(karsilikYaz({ miktar: '9.7', birim: 'adet' }));
    expect(kalem.queryByText('ORN-EN 573')).toBeNull();
    fireEvent.click(kalem.getByRole('button', { name: 'Aç: Deneme çubuk' }));
    expect(kalem.getByText('Standart').tagName).toBe('DT');
    expect(kalem.getByText('ORN-EN 573').tagName).toBe('DD');
  });

  it('yoksayılan ön talep tablosunda "Geri al" o kaydın kimliğiyle geri alır', async () => {
    onListe = { onTalepler: [], yoksayilanlar: [
      { id: 7, kaynak: 'plan', baslik: 'HM-00007 Deneme rulman', neden: 'Plan değişecek', kisiAdi: null, zaman: '2026-11-29T08:00:00Z' },
      { id: 8, kaynak: 'fason', baslik: 'UE-000031 Op 30', neden: 'Başka talepte var', kisiAdi: null, zaman: '2026-11-29T09:00:00Z' },
    ] };
    const cagrilar = sunucuKur();
    sar(<TaleplerimSayfasi />);
    fireEvent.click(await screen.findByText('Yoksayılanlar (2)'));
    const tablo = within(screen.getByRole('table', { name: 'Yoksayılan ön talepler' }));
    fireEvent.click(within(tablo.getByRole('row', { name: /UE-000031 Op 30/ })).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/satin-alma-on-talepleri/geri-al')?.govde).toEqual({ id: 8 }));
  });

  it('seçilen ön talebin kutusu işaretli görünür; plan satırı yalnız açık talebe bağlanır', async () => {
    onListe = { onTalepler: [PLAN_TALEBI], yoksayilanlar: [] };
    sunucuKur();
    const kalem = { ad: 'Deneme rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, malzemeNo: 7 };
    sar(<OnTalepler cevir={() => undefined} talepler={[talep(1, { durum: 'onayda', kalemler: [kalem] }), talep(2, { durum: 'teslim_alindi', kalemler: [kalem] })]} />);
    const kutu = await screen.findByLabelText('HM-00007 seç') as HTMLInputElement;
    expect(kutu.checked).toBe(false);
    fireEvent.click(kutu);
    expect(kutu.checked).toBe(true);
    expect(screen.getByRole('button', { name: /^ST-2026-001 talebini/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^ST-2026-002 talebini/ }), 'teslim alınmış talep bağlanmaz').toBeNull();
  });
});
