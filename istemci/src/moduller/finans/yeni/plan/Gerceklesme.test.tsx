import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ButceRaporuCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { json } from '../test-ortak.tsx';
import type { FinansYetkisi } from '../veri.ts';
import { raporAyi, raporCsv, raporIlkSecimi, raporNotlari, satirDurumu, type RaporSatiri } from './gerceklesme.ts';
import { Butce } from './index.tsx';
import { ekranAc, OKUR, tuvalsiz } from './test-yardim.tsx';

vi.mock('../../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));
beforeEach(tuvalsiz);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.mocked(csvIndir).mockClear(); });

const ONAYLAYAN: FinansYetkisi = { ...OKUR, butceOnayla: true };
const satir = (kalem: RaporSatiri['kalem'], y: Partial<RaporSatiri> = {}): RaporSatiri => ({
  kalem, ay: { butce: '1000.00', gerceklesen: '400.00', sapma: '-600.00' }, birikimli: { butce: '3000.00', gerceklesen: '3400.00', sapma: '400.00', oran: 13.33, sinirAsildi: true },
  baglanan: '600.00', yillikButce: '12000.00', tahmin: '11500.00', butcesizAy: 0, ...y,
});
const BOS = { butce: null, gerceklesen: '0.00', sapma: null, oran: null, sinirAsildi: false };
const NOTLAR: NonNullable<ButceRaporuCevabi['notlar']> = {
  siparistenDagitilan: 0, siparisiBagsiz: { adet: 0, tutar: '0.00' }, faturasiBaglanmamis: { adet: 0, tutar: '0.00' }, faturasiEksik: { adet: 0, tutar: '0.00' }, sonrakiYil: { adet: 0, tutar: '0.00' }, hesaplanamayan: 0, yaklasik: 0, eslenmemisBirim: 0,
};
const rapor = (y: Partial<ButceRaporuCevabi> = {}): ButceRaporuCevabi => ({
  yil: 2027, ay: 1, birim: 'hepsi', personelHaric: false, birimler: [{ no: 4, ad: 'Deneme Birim' }], kaynak: { surumNo: 1, onay: '2026-12-01T21:30:00.000Z' },
  satirlar: [satir('gelir', { birikimli: { ...BOS, butce: '9000.00', gerceklesen: '9000.00', sapma: '0.00', oran: 0 } }), satir('uretim_maliyeti'), satir('egitim', { ay: { butce: null, gerceklesen: '0.00', sapma: null }, birikimli: BOS, baglanan: '0.00', yillikButce: null, butcesizAy: 12 })],
  giderToplami: satir(null), notlar: NOTLAR, ...y,
});
function sunucu(cevap: (p: URLSearchParams) => ButceRaporuCevabi) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => { istekler.push(adres); return json(200, cevap(new URL(adres, 'http://x').searchParams)); }));
  return istekler;
}
const ac = (yetki = ONAYLAYAN) => { ekranAc(Butce, yetki); fireEvent.click(screen.getByRole('button', { name: 'Gerçekleşme' })); };

describe('4947 madde 22: gerçekleşme raporu', () => {
  it('yalnız bütçeyi giren ve onaylayan görünümü açar', () => {
    sunucu(() => rapor());
    ekranAc(Butce, OKUR);
    expect(screen.queryByRole('button', { name: 'Gerçekleşme' })).toBeNull();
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
  });

  it('CSV toplamı da taşır, boş tutar boş hücredir; durum gelirde hedefi söyler', () => {
    const c = raporCsv(rapor());
    expect(c.satirlar[1]).toEqual(['Üretim maliyeti (malzeme, fason, takım)', 1000, 400, -600, 3000, 3400, 400, 13.33, 600, 12000, 11500, 'Bütçe aşıldı']);
    expect(c.satirlar[2]).toEqual(['Eğitim', null, 0, null, null, 0, null, null, 0, null, 11500, '']);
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
