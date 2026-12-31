import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { KalemIadesiOzeti, SiparisIadeKarariGovdesi, SiparisIadeleriCevabi } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { hedefMetni, iadeRozetMetinleri, iadeSayisi, iadeYerineGiden, sevkHedefi, sevkKalani, sevkiTamam } from './iade.tsx';
import { SiparisIadeleri } from './SiparisIadeleri.tsx';

// 5818 (T7): dönen parçanın sayıları ve satışın kararı. Veriler ORN- örnektir.
type Iade = SiparisIadeleriCevabi['kalemler'][number]['iadeler'][number];
const ozet = (ek: Partial<KalemIadesiOzeti> = {}): KalemIadesiOzeti => ({ donen: 2, bekleyen: 2, gonderilecek: 0, yerineBekleyen: 0, ek: 0, ...ek });
const iade = (ek: Partial<Iade> = {}): Iade => ({
  malKabulSatiriId: 90, malKabulId: 9, malKabulNo: 'MK-ORN-9', an: '2026-12-20T09:00:00+03:00', lotNo: 'ORN-L1', teslimSira: null, neden: 'hatali', aciklama: 'çapak', miktar: 2, geriGonderilen: 0,
  donen: 2, bekleyen: 2, gonderilecek: 0, gonderilmeyecek: 0, eski: false, kararlar: [], ...ek,
});
const cevapla = (i: Iade[], ek: Partial<SiparisIadeleriCevabi> = {}): SiparisIadeleriCevabi => ({
  gonderilebilir: true, kalemler: i.length === 0 ? [] : [{ satirId: 50, birim: 'adet', giden: 7, kalan: 5, fazla: 0, donen: 2, bekleyen: 2, gonderilecek: 0, yerineBekleyen: 0, iadeler: i }], ...ek,
});
const SIPARIS = {
  id: 5, no: 'SS-2026-0005', surum: 3, durum: 'onayli', arsiv: null, satirlar: [{ id: 50, sira: 1, malzemeNo: 31, malzemeKodu: 'ORN-1', malzemeAdi: 'ORN Flanş', karsilama: 'uret' }],
} as unknown as SiparisAyrintisi;
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function kur(ilk: SiparisIadeleriCevabi, { islemler = ['siparisler.oku', 'siparisler.yaz', 'sayfa.stok'], siparis = SIPARIS, yaz = () => json(200, cevapla([])) }: { islemler?: Islem[]; siparis?: SiparisAyrintisi; yaz?: (g: SiparisIadeKarariGovdesi, kacinci: number) => Response } = {}) {
  const yazilan: SiparisIadeKarariGovdesi[] = [];
  let okuma = 0;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'Deneme Satışçı', islemler } });
    if (yol === '/siparisler/5/iadeler') { okuma += 1; return json(200, ilk); }
    if (yol === '/siparisler/5/iade-karari') { yazilan.push(JSON.parse(String(secenek?.body)) as SiparisIadeKarariGovdesi); return yaz(yazilan.at(-1)!, yazilan.length); }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const agac = (s: SiparisAyrintisi) => <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><SiparisIadeleri siparis={s} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>;
  const { rerender } = render(agac(siparis));
  return { yazilan, okuma: () => okuma, siparisDegisti: (s: SiparisAyrintisi) => { rerender(agac(s)); } };
}
const ac = async (ad: RegExp = /karar ver$/) => { fireEvent.click(await screen.findByRole('button', { name: ad })); return within(await screen.findByRole('dialog')); };
const kaydet = (p: ReturnType<typeof within>, ad = 'Kaydet') => fireEvent.click(p.getByRole('button', { name: ad }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5818: siparişe dönen parça', () => {
  it('sayılar: kalan iadenin yerine gidecek adetle büyür, karar bekleyen kalem tamam sayılmaz', () => {
    expect([sevkHedefi(12, undefined), sevkKalani(12, 7, undefined), sevkiTamam(12, 12, undefined), iadeSayisi(undefined), iadeYerineGiden(undefined)]).toEqual([12, 5, true, null, 0]);
    expect([sevkKalani(12, 7, ozet()), sevkiTamam(12, 12, ozet()), iadeSayisi(ozet())]).toEqual([5, false, '2 iade']);
    const karar = ozet({ bekleyen: 0, gonderilecek: 2, yerineBekleyen: 1, ek: 2 });
    expect([sevkHedefi(12, karar), sevkKalani(12, 7, karar), sevkiTamam(12, 12, karar), sevkiTamam(12, 14, karar), iadeYerineGiden(karar)]).toEqual([14, 7, false, true, 1]);
    expect(sevkKalani(2.5, 2.4, ozet({ ek: 0.2 }))).toBe(0.3);
    expect([hedefMetni(12, undefined), hedefMetni(12, ozet()), hedefMetni(12, karar)]).toEqual(['12', '12', '12 + 2 iade']);
    expect(iadeRozetMetinleri([ozet(), undefined, ozet({ bekleyen: 1, yerineBekleyen: 3 })])).toEqual(['3 iade karar bekliyor', 'İade yerine 3 bekliyor']);
    expect(iadeRozetMetinleri([ozet({ bekleyen: 0 })])).toEqual([]);
  });

  it('iadesi olmayan siparişte bölüm yok; iade satırı belgeyi, adedi, nedeni ve hâlini yazar', async () => {
    const bos = kur(cevapla([]));
    await waitFor(() => expect(bos.okuma()).toBe(1));
    expect(screen.queryByText('Müşteriden dönenler')).toBeNull();
    cleanup();
    kur(cevapla([iade(), iade({ malKabulSatiriId: 91, malKabulNo: 'MK-ORN-10', geriGonderilen: 2, donen: 0, bekleyen: 0 }), iade({ malKabulSatiriId: 92, malKabulNo: 'MK-ORN-11', eski: true })]));
    const satirlar = within(await screen.findByRole('table', { name: 'Müşteriden dönenler' })).getAllByRole('row').slice(1).map((r) => r.textContent);
    for (const m of ['1 · ORN Flanş', 'MK-ORN-9', '2 adet', 'Hatalı: çapak', 'Karar bekliyor', 'Karar ver']) expect(satirlar[0]).toContain(m);
    expect(satirlar[1]).toContain('Müşteriye geri gönderildi');
    expect(satirlar[1]).not.toContain('Karar ver');
    expect(satirlar[2]).toContain('Eski iade, karar verilmedi');
    expect(screen.getByRole('link', { name: 'MK-ORN-9' }).getAttribute('href')).toBe('/stok/mal-kabul/9');
  });

  it('yetkisi olmayan kararı görür, veremez; stoğu açamayanda belge bağlantı değildir', async () => {
    kur(cevapla([iade()]), { islemler: ['siparisler.oku'] });
    expect((await screen.findByRole('table', { name: 'Müşteriden dönenler' })).textContent).toContain('Karar bekliyor');
    expect(screen.queryByRole('button', { name: /karar ver/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'MK-ORN-9' })).toBeNull();
  });

  it('seçenek işaretsiz gelir; "Gönderilecek" bütün adedi yollar', async () => {
    const { yazilan } = kur(cevapla([iade()]));
    const p = await ac();
    expect(p.getAllByRole<HTMLInputElement>('radio').map((r) => r.checked)).toEqual([false, false, false]);
    kaydet(p);
    expect(p.getByRole('alert').textContent).toBe('Bir seçenek seçin.');
    fireEvent.click(p.getByRole('radio', { name: 'Gönderilecek' }));
    expect(p.getByText(/Üretim emri kendiliğinden açılmaz/)).toBeTruthy();
    kaydet(p);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(yazilan).toEqual([{ malKabulSatiriId: 90, gonderilecek: '2', gonderilmeyecek: '0', neden: null, aciklama: null, sonKararId: null }]);
  });

  it('bir kısmı: adet sınırı ve neden istenir, kalan adet gönderilmeyecek olur', async () => {
    const { yazilan } = kur(cevapla([iade({ neden: 'yanlis_fazla' })]));
    const p = await ac();
    fireEvent.click(p.getByRole('radio', { name: 'Bir kısmı' }));
    fireEvent.change(p.getByLabelText(/^Yenisi gönderilecek/), { target: { value: '2' } });
    kaydet(p);
    expect(p.getAllByRole('alert').map((x) => x.textContent)).toEqual(['0 ile 2 arasında bir adet yazın.', 'Neden seçin.']);
    fireEvent.change(p.getByLabelText(/^Yenisi gönderilecek/), { target: { value: '0,5' } });
    expect(p.getByText('Kalan 1,5 adet için yenisi gönderilmeyecek.')).toBeTruthy();
    expect(p.getByText(/"Fazla gönderilmişti" uygun olabilir/)).toBeTruthy();
    fireEvent.change(p.getByLabelText(/^Gönderilmeme nedeni/), { target: { value: 'diger' } });
    kaydet(p);
    expect(p.getByRole('alert').textContent).toBe('Neden "Diğer" ise açıklama yazın.');
    expect(yazilan).toEqual([]);
    fireEvent.change(p.getByLabelText(/^Açıklama/), { target: { value: ' ORN not ' } });
    kaydet(p);
    await waitFor(() => expect(yazilan).toEqual([{ malKabulSatiriId: 90, gonderilecek: '0.5', gonderilmeyecek: '1.5', neden: 'diger', aciklama: 'ORN not', sonKararId: null }]));
  });

  it('fazla doğuran karar görülen sayıyla onaylanır; seçim değişince onay düşer', async () => {
    const kararli = iade({ bekleyen: 0, gonderilecek: 2, kararlar: [{ id: 7, gonderilecek: 2, gonderilmeyecek: 0, neden: null, aciklama: null, kisi: 'Deneme Satışçı', an: '2026-12-21T09:00:00+03:00' }] });
    const { yazilan } = kur(cevapla([kararli]), {
      yaz: (g) => (g.gorulenFazla === 2 ? json(200, cevapla([])) : json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Bu kararla 2 adet fazla görünecek.', ayrinti: { iadeFazlasi: 2 } } satisfies HataGovdesi)),
    });
    const p = await ac(/kararı değiştir$/);
    expect(p.getByRole<HTMLInputElement>('radio', { name: 'Gönderilecek' }).checked).toBe(true);
    fireEvent.click(p.getByRole('radio', { name: 'Gönderilmeyecek' }));
    fireEvent.change(p.getByLabelText(/^Gönderilmeme nedeni/), { target: { value: 'tutar_dusulecek' } });
    expect(p.getByText("İade faturası Logo'da kesilir.")).toBeTruthy();
    kaydet(p);
    await p.findByText('Bu kararla 2 adet fazla görünecek.');
    fireEvent.change(p.getByLabelText(/^Gönderilmeme nedeni/), { target: { value: 'musteri_istemiyor' } });
    kaydet(p);
    kaydet(p, await p.findByRole('button', { name: 'Yine de kaydet' }).then((d) => d.textContent));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(yazilan.map((g) => [g.gonderilmeyecek, g.neden, g.sonKararId, g.gorulenFazla])).toEqual([['2', 'tutar_dusulecek', 7, undefined], ['2', 'musteri_istemiyor', 7, undefined], ['2', 'musteri_istemiyor', 7, 2]]);
  });

  it('sipariş aynı sayfada kapanınca pencere yeni hâle göre açılır, iadeler yeniden okunur', async () => {
    const { okuma, siparisDegisti } = kur(cevapla([iade()]));
    await screen.findByRole('button', { name: /karar ver$/ });
    siparisDegisti({ ...SIPARIS, durum: 'kapandi', surum: 4 });
    const p = await ac();
    expect(p.queryByRole('radio')).toBeNull();
    expect(p.getByText('Sipariş kapalı; yenisi için yeni sipariş açın.')).toBeTruthy();
    await waitFor(() => expect(okuma()).toBe(2));
  });

  it('kapalı siparişte "Gönderilecek" sunulmaz; arada değişen karar kaydı yeniler', async () => {
    const { yazilan, okuma } = kur(cevapla([iade()], { gonderilebilir: false }), {
      siparis: { ...SIPARIS, durum: 'kapandi' }, yaz: () => json(409, { kod: 'CAKISMA', mesaj: 'Bu iadenin kararı bu sırada değişti.' } satisfies HataGovdesi),
    });
    const p = await ac();
    expect(p.queryByRole('radio')).toBeNull();
    expect(p.getByText('Sipariş kapalı; yenisi için yeni sipariş açın.')).toBeTruthy();
    kaydet(p);
    fireEvent.click(await p.findByRole('button', { name: 'Kaydı yenile' }));
    expect(yazilan.map((g) => [g.gonderilecek, g.gonderilmeyecek, g.neden])).toEqual([['0', '2', 'ayri_siparis']]);
    await waitFor(() => expect(okuma()).toBe(2));
  });
});
