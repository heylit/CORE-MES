import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ButceRaporuCevabi, SapmaNotu } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { json } from '../test-ortak.tsx';
import type { FinansYetkisi } from '../veri.ts';
import { bekleyenBirimler, nedenSatirlari, notYazani, raporAyi, raporCsv, raporIlkSecimi, raporNotlari, satirDurumu, type RaporSatiri } from './gerceklesme.ts';
import { Gerceklesme } from './Gerceklesme.tsx';
import { Butce } from './index.tsx';
import { ekranAc, OKUR, tuvalsiz } from './test-yardim.tsx';

vi.mock('../../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));
beforeEach(tuvalsiz);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.mocked(csvIndir).mockClear(); });

const ONAYLAYAN: FinansYetkisi = { ...OKUR, butceOnayla: true };
const satir = (kalem: RaporSatiri['kalem'], y: Partial<RaporSatiri> = {}): RaporSatiri => ({
  kalem, ay: { butce: '1000.00', gerceklesen: '400.00', sapma: '-600.00' }, birikimli: { butce: '3000.00', gerceklesen: '3400.00', sapma: '400.00', oran: 13.33, sinirAsildi: true },
  baglanan: '600.00', yillikButce: '12000.00', tahmin: '11500.00', butcesizAy: 0, sapmaNotu: null, ...y,
});
const not = (y: Partial<SapmaNotu> = {}): SapmaNotu => ({
  ay: 3, neden: 'ORN neden', onlem: null, butce: '3000.00', gerceklesen: '3400.00', kisi: { id: 2, ad: 'Deneme Kişi' }, zaman: '2027-04-02T08:00:00.000Z', eskiTutar: false, ...y,
});
const BOS = { butce: null, gerceklesen: '0.00', sapma: null, oran: null, sinirAsildi: false };
const NOTLAR: NonNullable<ButceRaporuCevabi['notlar']> = {
  siparistenDagitilan: 0, siparisiBagsiz: { adet: 0, tutar: '0.00' }, faturasiBaglanmamis: { adet: 0, tutar: '0.00' }, faturasiEksik: { adet: 0, tutar: '0.00' }, sonrakiYil: { adet: 0, tutar: '0.00' }, hesaplanamayan: 0, yaklasik: 0, eslenmemisBirim: 0,
};
const rapor = (y: Partial<ButceRaporuCevabi> = {}): ButceRaporuCevabi => ({
  yil: 2027, ay: 1, birim: 'hepsi', personelHaric: false, notYazar: false, nedenBekleyen: [], birimler: [{ no: 4, ad: 'Deneme Birim' }], kaynak: { surumNo: 1, onay: '2026-12-01T21:30:00.000Z' },
  satirlar: [satir('gelir', { birikimli: { ...BOS, butce: '9000.00', gerceklesen: '9000.00', sapma: '0.00', oran: 0 } }), satir('uretim_maliyeti'), satir('egitim', { ay: { butce: null, gerceklesen: '0.00', sapma: null }, birikimli: BOS, baglanan: '0.00', yillikButce: null, butcesizAy: 12 })],
  giderToplami: satir(null), notlar: NOTLAR, notKayitlari: [], ...y,
});
function sunucu(cevap: (p: URLSearchParams) => ButceRaporuCevabi) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => { istekler.push(adres); return json(200, cevap(new URL(adres, 'http://x').searchParams)); }));
  return istekler;
}
const ac = (yetki = ONAYLAYAN) => { ekranAc(Butce, yetki); fireEvent.click(screen.getByRole('button', { name: 'Gerçekleşme' })); };

describe('4947 madde 22: gerçekleşme raporu', () => {
  it('birimi olmayan okur görünümü açamaz; birim müdüründe yalnız kendi birimi açılır, birim seçimi ve yıl bütçesi yoktur', async () => {
    const mudur = (birimler: { no: number; ad: string }[]) => {
      const istekler: string[] = [];
      vi.stubGlobal('fetch', vi.fn(async (adres: string) => { istekler.push(adres); return json(200, adres.endsWith('/kapsam') ? { tam: false, birimler } : rapor({ birim: 4, personelHaric: true })); }));
      return istekler;
    };
    const bos = mudur([]);
    ekranAc(Butce, OKUR);
    await waitFor(() => expect(bos).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Gerçekleşme' })).toBeNull();
    cleanup();
    const istekler = mudur([{ no: 4, ad: 'Deneme Birim' }]);
    ekranAc(Butce, OKUR);
    fireEvent.click(await screen.findByRole('button', { name: 'Gerçekleşme' }));
    await screen.findByText('Oca 2027, Deneme Birim');
    expect(istekler.at(-1)).toBe('/api/finans/butce-raporu?yil=2027&ay=1&birim=4');
    expect(screen.getAllByText(/personel hariç/).map((x) => x.textContent)).toEqual(['Gider ve yatırım, Oca 2027, personel hariç', 'Yıl sonu tahmini, personel hariç', '2027 bütçesi, onay 2 Ara 2026; personel hariç']);
    expect([screen.queryByLabelText('Birim'), screen.queryByRole('button', { name: 'Yıl bütçesi' })]).toEqual([null, null]);
  });

  it('sınırı aşan kalemin nedeni yazılır: seçilen dönem ve birimle bir kez gider, rapor yenilenir; yazamayan yalnız okur', async () => {
    const yazilan: unknown[] = [];
    let r = rapor({ notYazar: true, nedenBekleyen: [{ birim: 'hepsi', kalem: 'uretim_maliyeti' }, { birim: 4, kalem: 'egitim' }, { birim: 4, kalem: 'personel' }, { birim: null, kalem: 'yatirim' }] });
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
      if (istek?.method !== 'POST') return json(200, r);
      yazilan.push([adres, JSON.parse(String(istek.body))]);
      r = rapor({ notYazar: true, satirlar: r.satirlar.map((s) => (s.kalem === 'uretim_maliyeti' ? { ...s, sapmaNotu: not({ ay: 1, neden: 'ORN zam', onlem: 'ORN yeni teklif', eskiTutar: true }) } : s)) });
      return json(200, { id: 1 });
    }));
    ac();
    await screen.findByText('1 kalem neden bekliyor');
    expect(screen.getByRole('button', { name: 'Deneme Birim: Eğitim, Personel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Şirket geneli: Yatırım' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Neden yaz' }));
    const pencere = within(screen.getByRole('dialog'));
    const kaydet = pencere.getByRole<HTMLButtonElement>('button', { name: 'Kaydet' });
    fireEvent.change(pencere.getByLabelText(/^Neden/), { target: { value: ' a ' } });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(pencere.getByLabelText(/^Neden/), { target: { value: ' ORN zam ' } });
    fireEvent.change(pencere.getByLabelText(/^Önlem/), { target: { value: 'x' } });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(pencere.getByLabelText(/^Önlem/), { target: { value: 'ORN yeni teklif' } });
    fireEvent.submit(kaydet.form!);
    await screen.findByText('Deneme Kişi, 2 Nis 2027; eski tutara göre: gerçekleşen ₺3.400, bütçe ₺3.000');
    expect(yazilan).toEqual([['/api/finans/butce-raporu/sapma-notu', { yil: 2027, ay: 1, birim: 'hepsi', kalem: 'uretim_maliyeti', neden: 'ORN zam', onlem: 'ORN yeni teklif' }]]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Önlem: ORN yeni teklif')).toBeTruthy();
    expect(screen.getByText('Oca 2027 için bekleyen yok')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nedeni değiştir' }));
    expect(within(screen.getByRole('dialog')).getByLabelText<HTMLTextAreaElement>(/^Neden/).value).toBe('ORN zam');

    cleanup();
    sunucu(() => rapor({ nedenBekleyen: [{ birim: 'hepsi', kalem: 'uretim_maliyeti' }] }));
    ac();
    expect(await screen.findByText('Neden yazılmadı.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Neden yaz' })).toBeNull();
  });

  it('tablo sunucunun sayılarını yazar; bütçesi girilmemiş kalem sıfır değil çizgidir, sınırı aşan işaretlenir', async () => {
    const istekler = sunucu(() => rapor());
    ac();
    const tablo = await screen.findByRole('table', { name: 'Bütçe gerçekleşme raporu: Oca 2027, bütün birimler' });
    expect(istekler).toEqual(['/api/finans/butce-raporu?yil=2027&ay=1&birim=hepsi']);
    const satirlar = within(tablo).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((h) => h.textContent));
    expect(satirlar[1]).toEqual(['Üretim maliyeti (malzeme, fason, takım)', '₺400₺1.000', '₺3.400₺3.000', '₺400%13,3', '₺600', '₺11.500₺12.000', 'Bütçe aşıldı']);
    expect([satirlar[0]![4], satirlar[0]![6]]).toEqual(['—', 'Hedefte']);
    expect([satirlar[2]![1], satirlar[2]![2], satirlar[2]![3], satirlar[2]![6]]).toEqual(['₺0—', '₺0—', '—', '—']);
    expect(satirlar.at(-1)![0]).toBe('Gider ve yatırım toplamı');
    expect(screen.getByText('2027 bütçesi, onay 2 Ara 2026')).toBeTruthy();
  });

  it('birim ve ay seçimi yeni rapor ister; CSV ekrandaki cevaptan yazılır, ek istek gitmez', async () => {
    const istekler = sunucu((p) => rapor({ ay: Number(p.get('ay')), birim: p.get('birim') === 'hepsi' ? 'hepsi' : p.get('birim') === 'genel' ? null : Number(p.get('birim')) }));
    ac();
    await screen.findByText('Oca 2027, bütün birimler');
    fireEvent.change(screen.getByLabelText('Birim'), { target: { value: '4' } });
    await screen.findByText('Oca 2027, Deneme Birim');
    fireEvent.change(screen.getByLabelText('Ay'), { target: { value: '3' } });
    await screen.findByText('Oca-Mar 2027, Deneme Birim');
    fireEvent.change(screen.getByLabelText('Birim'), { target: { value: 'genel' } });
    await screen.findByText('Oca-Mar 2027, Şirket geneli');
    expect(istekler.map((i) => i.split('?')[1])).toEqual(['yil=2027&ay=1&birim=hepsi', 'yil=2027&ay=1&birim=4', 'yil=2027&ay=3&birim=4', 'yil=2027&ay=3&birim=genel']);
    fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
    expect(vi.mocked(csvIndir).mock.calls[0]![0]).toBe('butce-gerceklesme-2027-03');
    expect(istekler).toHaveLength(4);
  });

  it('notlardaki fatura ve siparişler numarasıyla açılır; kaydı gelmeyen rolde düğme yoktur', async () => {
    const kayit = { not: 'siparisiBagsiz' as const, no: 'ORN-F1', firma: 'Deneme Tedarikçi', tarih: '2027-01-05', tutar: '184250.00' };
    sunucu((s) => rapor({ notKayitlari: s.get('birim') === '4' ? [] : [kayit, { ...kayit, not: 'hesaplanamayan', no: 'ORN-S1', firma: null, tarih: null, tutar: null }] }));
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Notlardaki fatura ve siparişler' }));
    const pencere = within(screen.getByRole('dialog'));
    const satirlari = (ad: string) => within(pencere.getByRole('table', { name: ad })).getAllByRole('row').slice(1).map((x) => within(x).getAllByRole('cell').map((h) => h.textContent));
    const basliklar = (ad: string) => within(pencere.getByRole('table', { name: ad })).getAllByRole('columnheader').map((h) => h.textContent);
    expect([basliklar('Siparişe bağlanmamış fatura'), basliklar('Kuru olmayan sipariş')]).toEqual([['Fatura no', 'Firma', 'Fatura tarihi', 'Tutar'], ['Sipariş no', 'Firma', 'Termin', 'Tutar']]);
    expect(satirlari('Siparişe bağlanmamış fatura')).toEqual([['ORN-F1', 'Deneme Tedarikçi', '5 Oca 2027', '₺184.250']]);
    expect(satirlari('Kuru olmayan sipariş')).toEqual([['ORN-S1', '—', '—', '—']]);
    fireEvent.click(pencere.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    fireEvent.change(screen.getByLabelText('Birim'), { target: { value: '4' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Notlardaki fatura ve siparişler' })).toBeNull());
  });

  it('adresle açılan görünüm de yetki ister', async () => {
    sunucu(() => rapor());
    function Adresle(o: Parameters<typeof Butce>[0]) {
      const [, yaz] = useSearchParams();
      useEffect(() => { yaz({ gorunum: 'gerceklesme' }); }, [yaz]);
      return <Butce {...o} />;
    }
    ekranAc(Adresle, ONAYLAYAN);
    await screen.findByText('Oca 2027, bütün birimler');
    cleanup();
    const birimsiz: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => { birimsiz.push(adres); return json(200, adres.endsWith('/kapsam') ? { tam: false, birimler: [] } : rapor()); }));
    ekranAc(Adresle, OKUR);
    await waitFor(() => expect(birimsiz).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText(/yükleniyor/i)).toBeNull());
    expect([birimsiz.filter((x) => !x.endsWith('/kapsam')), screen.queryByText(/bütün birimler/)]).toEqual([[], null]);
  });

  it('yıl değişince ay o yılın ayına döner; bütçenin altı eksi, aşımı renkli yazar; personel hariçse başlıkta söyler', async () => {
    const altinda = satir('egitim', { birikimli: { butce: '3000.00', gerceklesen: '2000.00', sapma: '-1000.00', oran: -33.33, sinirAsildi: false } });
    const istekler = sunucu((p) => rapor({ yil: Number(p.get('yil')), ay: Number(p.get('ay')), personelHaric: true, satirlar: [altinda, satir('uretim_maliyeti')] }));
    ekranAc(() => <Gerceklesme bugun="2027-10-02" birimleri={null} gorunumSeridi={null} />, ONAYLAYAN);
    const tablo = await screen.findByRole('table', { name: /Oca-Eki 2027/ });
    const sapmalar = within(tablo).getAllByRole('row').slice(1, 3).map((x) => within(x).getAllByRole('cell')[3]!);
    expect(sapmalar.map((x) => [x.textContent, x.querySelector('.tc-fc-eksi') !== null])).toEqual([['-₺1.000-%33,3', false], ['₺400%13,3', true]]);
    expect(screen.getByText(/bütçesi, onay .*; personel hariç/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Yıl'), { target: { value: '2028' } });
    await screen.findByRole('table', { name: /: Oca 2028/ });
    expect(istekler.at(-1)).toContain('yil=2028&ay=1&');
  });

  it('onaylı yıl bütçesi yoksa rapor çizilmez, nedeni yazar', async () => {
    sunucu(() => rapor({ kaynak: null, satirlar: [], giderToplami: null, notlar: null }));
    ac();
    await waitFor(() => expect(screen.getByText('2027 için onaylı yıl bütçesi yok. Rapor, bütçe onaylanınca açılır.')).toBeTruthy());
    expect([screen.queryByRole('table'), screen.queryByRole('button', { name: 'CSV' })]).toEqual([null, null]);
  });
});

describe('gerçekleşme raporunun hesapları', () => {
  it('notlar yalnız doluysa yazılır', () => {
    expect(raporNotlari(rapor({ satirlar: [satir('uretim_maliyeti')] }))).toEqual([]);
    const n = raporNotlari(rapor({
      satirlar: [satir(null), satir('egitim', { butcesizAy: 2 })],
      notlar: { siparistenDagitilan: 1, siparisiBagsiz: { adet: 2, tutar: '50.00' }, faturasiBaglanmamis: { adet: 3, tutar: '60.00' }, faturasiEksik: { adet: 4, tutar: '70.00' }, sonrakiYil: { adet: 8, tutar: '80.00' }, hesaplanamayan: 5, yaklasik: 6, eslenmemisBirim: 7 },
    }));
    expect(n.map((x) => /\d+/.exec(x)?.[0] ?? '')).toEqual(['1', '2', '4', '3', '8', '6', '5', '7', '', '']);
    expect(n.at(-1)).toMatch(/Eğitim/);
    // Teslimi bu yıl olup faturası gelmeyen mal da burada sayılır: metin teslim tarihi söylemez.
    expect(n[4]).toBe('8 sipariş satırı 2027 bağlananında değil, sonraki yılda sayılıyor (₺80).');
  });

  it('neden bekleyen: seçilen birimin satırları ile öteki birimler ayrıdır; önceki ayın notu görünür ama beklemeyi bitirmez', () => {
    const r = rapor({ ay: 3, birim: 'hepsi', satirlar: [satir('uretim_maliyeti', { sapmaNotu: not({ ay: 2 }) }), satir('egitim', { birikimli: { ...BOS }, sapmaNotu: not() }), satir('yatirim', { birikimli: { ...BOS } }), satir(null)], nedenBekleyen: [{ birim: 'hepsi', kalem: 'uretim_maliyeti' }, { birim: 4, kalem: 'egitim' }] });
    expect(nedenSatirlari(r).map((x) => [x.kalem, x.bekliyor])).toEqual([['uretim_maliyeti', true], ['egitim', false]]);
    expect(bekleyenBirimler(r)).toEqual([{ birim: 4, kalemler: ['egitim'] }]);
    expect(bekleyenBirimler({ ...r, birim: 4 })).toEqual([]);
    expect(notYazani(not({ ay: 2 }), 3)).toBe('Deneme Kişi, 2 Nis 2027; Şub ayı için yazıldı');
  });

  it('CSV toplamı da taşır, boş tutar boş hücredir; durum gelirde hedefi söyler', () => {
    const c = raporCsv(rapor());
    expect(c.satirlar[1]).toEqual(['Üretim maliyeti (malzeme, fason, takım)', 1000, 400, -600, 3000, 3400, 400, 13.33, 600, 12000, 11500, 'Bütçe aşıldı', '', '']);
    expect(c.satirlar[2]).toEqual(['Eğitim', null, 0, null, null, 0, null, null, 0, null, 11500, '', '', '']);
    const notlu = (y: Partial<SapmaNotu> = {}) => raporCsv(rapor({ ay: 3, satirlar: [satir('egitim', { sapmaNotu: not({ onlem: 'ORN önlem', ...y }) })] })).satirlar[0]!.slice(-2);
    expect([notlu(), notlu({ ay: 2 })]).toEqual([['ORN neden', 'ORN önlem'], ['Şub: ORN neden', 'ORN önlem']]);
    expect(c.satirlar.at(-1)![0]).toBe('Gider ve yatırım toplamı');
    expect(c.satirlar.every((s) => s.length === c.basliklar.length)).toBe(true);
    const durum = (kalem: RaporSatiri['kalem'], gerceklesen: string, sapma: string, oran: number) => satirDurumu(satir(kalem, { birikimli: { butce: '1000.00', gerceklesen, sapma, oran, sinirAsildi: false } }))?.ad;
    expect([durum('egitim', '1099.00', '99.00', 9.9), durum('egitim', '1000.00', '0.00', 0), durum('gelir', '950.00', '-50.00', -5), durum('gelir', '1050.00', '50.00', 5)]).toEqual(['Sınır içinde', 'Bütçe içinde', 'Sınır içinde', 'Hedefte']);
    expect([satirDurumu(satir('gelir'))?.ad, satirDurumu(satir('gelir', { birikimli: { butce: '100.00', gerceklesen: '0.00', sapma: '-100.00', oran: -100, sinirAsildi: false } }))?.ad, satirDurumu(satir('egitim', { birikimli: { ...BOS, gerceklesen: '5.00' } }))?.ad]).toEqual(['Hedefin altında', 'Ay bitmedi', 'Bütçe yok']);
  });

  it('bu yıl bu ayla, biten yıl aralıkla, başlamamış yıl ocakla açılır', () => {
    expect([raporAyi(2027, '2027-06-10'), raporAyi(2026, '2027-06-10'), raporAyi(2028, '2027-06-10')]).toEqual([6, 12, 1]);
    expect(raporIlkSecimi('2026-12-24')).toEqual({ yillar: [2027], yil: 2027, ay: 1 });
    expect(raporIlkSecimi('2027-10-02')).toEqual({ yillar: [2027, 2028], yil: 2027, ay: 10 });
  });
});
