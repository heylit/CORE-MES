import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { bugun } from './bicim.ts';
import { donemAraligi } from './donem.ts';
import { cipSayisi, cipte, depoMetni, durumRozeti, gunNotu, gunu, isleriSirala, kilogramMetni, miktarOlcu, saatAraligi, tasimaSecilir, yolAdimlari, type GunCipi } from './isler.ts';
import { isSatiri } from './test-verisi.ts';

const B = '2026-12-25', ARALIK = donemAraligi('yakin', B);
const kalem = (anahtar: string, ek: Partial<SevkiyatIsi> = {}) => isSatiri({ anahtar, kaynak: 'urun', yon: 'gidis', asama: 'hazir', durum: 'hazir', ...ek });
const is = (anahtar: string, tarih: string, ek: Partial<SevkiyatIsi> = {}) => kalem(anahtar, { asama: 'planlandi', durum: 'aracta', tasima: 'biz', is: { id: 1, tarih, durum: 'planlandi', tetiklendi: null }, ...ek });
const cipler = (r: SevkiyatIsi, b = B) => (['geciken', 'bugun', 'yarin', 'hepsi'] as GunCipi[]).filter((c) => cipte(r, c, b, ARALIK));

afterEach(() => { vi.useRealTimers(); });

describe('gün çipleri (K4)', () => {
  it('geciken iş bugünde de görünür; yarınki yalnız yarında; uzak gün dönemin dışında kalır', () => {
    expect(cipler(is('a', '2026-12-24'))).toEqual(['geciken', 'bugun', 'hepsi']);
    expect(cipler(is('b', B))).toEqual(['bugun', 'hepsi']);
    expect(cipler(is('c', '2026-12-26'))).toEqual(['yarin', 'hepsi']);
    expect(cipler(is('d', '2027-03-01'))).toEqual([]);
  });

  it('tarihi olmayan ve günü gelmiş bekleyen iş bugündedir; hazır olmayanın geçmiş tahmini bugünün işi değildir', () => {
    expect(cipler(kalem('a'))).toEqual(['bugun', 'hepsi']);
    expect(cipler(kalem('b', { asama: 'havuzda', durum: 'arac-bekliyor', tasima: 'biz' }))).toEqual(['bugun', 'hepsi']);
    expect(cipler(kalem('c', { hazirTarihi: '2026-12-20', istenenTarih: '2026-12-30' }))).toEqual(['bugun', 'hepsi']);
    expect(cipler(kalem('d', { asama: 'hazir-degil', durum: 'hazir-degil', hazirTarihi: '2026-12-20' }))).toEqual(['hepsi']);
    expect(cipler(kalem('e', { asama: 'hazir-degil', durum: 'hazir-degil' }))).toEqual(['hepsi']);
  });

  it('biten iş gününde listede kalır ama sayıya girmez; araçta kalan yük gecikmiş sayılır', () => {
    const biten = is('a', '2026-12-24', { asama: 'tamamlandi', durum: 'tamamlandi' });
    const kalan = is('b', '2026-12-24', { asama: 'tamamlandi', durum: 'yuklendi', aractaKaldi: true });
    expect(cipler(biten)).toEqual(['hepsi']);
    expect(cipler(kalan)).toEqual(['geciken', 'bugun', 'hepsi']);
    const bugunBiten = is('c', B, { asama: 'tamamlandi', durum: 'tamamlandi' });
    expect(cipte(bugunBiten, 'bugun', B, ARALIK)).toBe(true);
    expect(cipSayisi([biten, kalan, bugunBiten], 'bugun', B, ARALIK)).toBe(1);
  });

  it('K2, K4: yüklenip sonucu yazılmayan iş ertesi gün gecikir, teslim yazılana kadar bugünde kalır', () => {
    const yuklu = (tarih: string) => is('a', tarih, { asama: 'tamamlandi', durum: 'yuklendi', is: { id: 1, tarih, durum: 'yolda', tetiklendi: null } });
    expect(cipler(yuklu(B))).toEqual(['bugun', 'hepsi']);
    expect(cipler(yuklu('2026-12-24'))).toEqual(['geciken', 'bugun', 'hepsi']);
    expect(cipler(yuklu('2026-11-01'))).toEqual(['geciken', 'bugun', 'hepsi']);
    expect(cipSayisi([yuklu('2026-11-01')], 'geciken', B, ARALIK)).toBe(1);
  });

  it('K4: istenen günü geçen iş ileri bir güne verilse de yola çıkana kadar gecikendir; bugünün işi sayılmaz', () => {
    const ileri = (durum: 'havuzda' | 'planlandi' | 'yolda', istenenTarih: string) => is('a', '2026-12-26', { istenenTarih, is: { id: 1, tarih: '2026-12-26', durum, tetiklendi: null } });
    for (const durum of ['havuzda', 'planlandi'] as const) {
      expect(cipler(ileri(durum, '2026-12-24'))).toEqual(['geciken', 'yarin', 'hepsi']);
      expect(cipler(ileri(durum, B))).toEqual(['yarin', 'hepsi']);
    }
    expect(cipler(ileri('yolda', '2026-12-24'))).toEqual(['yarin', 'hepsi']);
    expect(gunNotu(ileri('planlandi', '2026-12-24'), B)).toBe('istenen 24.12');
    expect(cipler(is('uzak', '2027-03-01', { istenenTarih: '2026-12-24' }))).toEqual(['geciken', 'hepsi']);
  });

  it('gece yarısında gün döner: aynı iş 23:59\'da yarında, 00:00\'da bugünde, ertesi gün gecikmiştir', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const r = is('a', '2026-12-26');
    const anda = (...z: [number, number, number, number, number]) => { vi.setSystemTime(new Date(...z)); return cipler(r, bugun()); };
    expect(anda(2026, 11, 25, 23, 59)).toEqual(['yarin', 'hepsi']);
    expect(anda(2026, 11, 26, 0, 0)).toEqual(['bugun', 'hepsi']);
    expect(anda(2026, 11, 27, 0, 0)).toEqual(['geciken', 'bugun', 'hepsi']);
  });

  it('gece yarısından sonra yapılan depo çıkışı tesis gününe yazılır (UTC metni bir önceki gündür)', () => {
    const r = kalem('a', { asama: 'tamamlandi', durum: 'tamamlandi', tasima: 'firma', depo: { kisiAd: 'Deneme Depocu', zaman: '2026-12-24T22:30:00.000Z', kabulAdet: null } });
    expect(gunu(r)).toBe(B);
  });
});

it('sıra: geciken, sonra gün, aynı günde elde olan iş; biten en altta', () => {
  const l = isleriSirala([is('biten', '2026-12-20', { asama: 'tamamlandi', durum: 'tamamlandi' }), kalem('tarihsiz'), is('yarin', '2026-12-26'), is('bugun-aracta', B), is('bugun-yuklu', B, { durum: 'yuklendi', aractaKaldi: true, asama: 'tamamlandi' }), is('geciken', '2026-12-23')], B);
  expect(l.map((r) => r.anahtar)).toEqual(['geciken', 'bugun-yuklu', 'bugun-aracta', 'yarin', 'tarihsiz', 'biten']);
});

describe('metinler', () => {
  it('K3: bilinmeyen değer uydurulmaz', () => {
    const r = kalem('a', { adet: null });
    expect([miktarOlcu(r), kilogramMetni(r), saatAraligi(r), gunu(r), gunNotu(r, B)]).toEqual([null, null, null, null, null]);
    expect(miktarOlcu(kalem('b', { adet: '4.0000', birim: 'kg', olcu: 'Ø40 x 210' }))).toBe('4 kg · Ø40 x 210');
    expect(saatAraligi(kalem('c', { saat: { enErken: '09:00', enGec: '11:30' } }))).toBe('09:00-11:30');
    expect(saatAraligi(kalem('d', { saat: { enErken: null, enGec: '11:30' } }))).toBe('11:30 öncesi');
  });

  it('K2: yüklü iş "Tamamlandı" yazmaz; araçta kalan yük ayrı görünür', () => {
    expect(durumRozeti(is('a', B, { asama: 'tamamlandi', durum: 'yuklendi' }))).toEqual({ ad: 'Yüklendi', ton: 'bilgi' });
    expect(durumRozeti(is('b', B, { asama: 'tamamlandi', durum: 'yuklendi', aractaKaldi: true }))).toEqual({ ad: 'Araçta kaldı', ton: 'hata' });
    expect(durumRozeti(kalem('c', { asama: 'tamamlandi', durum: 'tamamlandi', tasima: 'firma', yon: 'gelis' })).ad).toBe('Firma getirdi');
  });

  it('gün notu gecikmeyi, istenen günü ve geç kalacak tahmini söyler', () => {
    expect(gunNotu(is('a', '2026-12-23'), B)).toBe('2 gün gecikti');
    expect(gunNotu(is('b', B, { istenenTarih: '2026-12-28' }), B)).toBe('istenen 28.12');
    expect(gunNotu(kalem('c', { asama: 'hazir-degil', durum: 'hazir-degil', hazirTarihi: '2026-12-30', istenenTarih: '2026-12-28' }), B)).toBe('istenen 28.12 (+2 gün)');
  });

  it('yol: giden işte depo çıkışı teslimden önce, gelen işte kabul alıştan sonra; kalemsiz işte depo adımı yok', () => {
    const adlar = (r: SevkiyatIsi) => yolAdimlari(r).map((a) => `${a.durum === 'simdi' ? '>' : ''}${a.ad}`);
    expect(adlar(is('a', B, { kalemId: 3, asama: 'depoda', durum: 'onayli' }))).toEqual(['Üretim emri biter', 'Sevke gönderilir', 'Araca verilir', 'Araç onaylanır', '>Depo çıkışı', 'Teslim edilir']);
    expect(adlar(is('b', B, { yon: 'gelis', kaynak: 'alim', kalemId: 4, asama: 'depoda', durum: 'depoda' }))).toEqual(['Satın alma siparişi verilir', 'Sevke gönderilir', 'Araca verilir', 'Araç onaylanır', 'Alınır', '>Depo kabulü']);
    expect(adlar(is('c', B, { kaynak: 'elle', kalemId: null }))).toEqual(['İş elle girilir', 'Araca verilir', '>Araç onaylanır', 'Teslim edilir']);
    expect(adlar(kalem('d', { kalemId: 5, asama: 'depoda', durum: 'depoda', tasima: 'firma' }))).toEqual(['Üretim emri biter', 'Sevke gönderilir', '>Depo çıkışı']);
    for (const [elleTuru, yon, son] of [['malzeme', 'gelis', 'Alınır'], ['evrak', 'gidis', 'Teslim edilir'], ['arac', 'gidis', 'Bakım yapılır']] as const) {
      const r = is('e', B, { kaynak: 'elle', elleTuru, yon, kalemId: 6, durum: 'onayli' });
      expect(adlar(r)).toEqual(['İş elle girilir', 'Sevke gönderilir', 'Araca verilir', 'Araç onaylanır', `>${son}`]);
      expect(depoMetni(r)).toMatch(/^Depo hareketi yok/);
      expect(tasimaSecilir(r)).toBe(false);
    }
    expect(tasimaSecilir(is('f', B, { kaynak: 'elle', elleTuru: 'numune', kalemId: 7 }))).toBe(true);
  });
});
