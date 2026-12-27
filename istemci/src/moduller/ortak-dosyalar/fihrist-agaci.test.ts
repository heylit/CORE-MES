import { describe, expect, it } from 'vitest';
import type { FihristCevabi, FihristDosyasi, Klasor } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import {
  agacKur, hepsiniAc, hepsiniKapat, istenenKlasorler, kendiligindenAcik, satirlar, vurguParcalari, yolu, type Dal, type DalDurumu, type Dugum, type Satir,
} from './fihrist-agaci.ts';

const klasor = (id: number, ustId: number | null, ad: string): Klasor => ({ id, ustId, ad, ozelYetki: false, duzey: 'gorur', dosyaSayisi: 0, surum: 1, kaynak: null });
const sayi = (id: number, kendi = 0, dosya = kendi, altKlasor = 0): FihristCevabi['klasorler'][number] => ({ id, kendi, dosya, klasor: altKlasor, son: null });
const dosya = (id: number, klasorId: number): FihristDosyasi => ({
  id, klasorId, ad: `ORN-${String(id)}.pdf`, surumSirasi: 1, boyut: 1000, yukleyenAd: null, zaman: '2026-11-03T08:12:00Z',
});
const HEPSI_ACIK: DalDurumu = { acik: () => true, tamami: new Set() };
const BOS_DAL = (): Dal => ({ tur: 'var', dosyalar: [] });
const yazi = (s: Satir): string => (s.tur === 'klasor' ? `${String(s.derinlik)} ${s.d.ad}` : s.tur === 'dosya' ? `${String(s.derinlik)} ${s.d.ad}` : s.tur === 'daha' ? `+${String(s.kalan)} ${s.ne}` : s.tur);
const aralik = (n: number) => Array.from({ length: n }, (_x, i) => i + 1);

describe('fihrist ağacı (5362)', () => {
  it('ad sırası Türkçe ve sayı duyarlıdır; süzgeç cevabında olmayan klasör altıyla birlikte çizilmez', () => {
    const kl = [klasor(1, null, 'Şablon'), klasor(2, null, 'Sipariş 10'), klasor(3, null, 'Sipariş 9'), klasor(4, null, 'Çizim'), klasor(5, null, 'Cihaz'), klasor(6, 4, 'Alt')];
    expect(agacKur(kl, kl.map((k) => sayi(k.id))).map((d) => d.ad)).toEqual(['Cihaz', 'Çizim', 'Sipariş 9', 'Sipariş 10', 'Şablon']);
    expect(agacKur(kl, [sayi(1), sayi(6)]).map((d) => d.ad)).toEqual(['Şablon']);
  });

  it('klasör yolu kökten başlar; üstü listede olmayan klasör kendisiyle biter', () => {
    const kl = [klasor(1, null, 'A'), klasor(2, 1, 'B'), klasor(3, 2, 'C')];
    expect(yolu(kl, 3).map((k) => k.ad)).toEqual(['A', 'B', 'C']);
    expect(yolu(kl.slice(1), 3).map((k) => k.ad)).toEqual(['B', 'C']);
    expect(yolu(kl, null)).toEqual([]);
  });

  it('ilk açılış: küçük ana klasör açık, altı çok olan kapalı; tek klasör görende tek alt klasör de açık', () => {
    const kl = [klasor(1, null, 'Az'), klasor(2, 1, 'Az alt'), klasor(3, null, 'Çok'), ...aralik(7).map((i) => klasor(10 + i, 3, `Alt ${String(i)}`))];
    const agac = agacKur(kl, kl.map((k) => sayi(k.id, 1)));
    const acik = kendiligindenAcik(agac, false, 0);
    expect(agac.map((d) => [d.ad, acik(d, 0)])).toEqual([['Az', true], ['Çok', false]]);
    expect(acik(agac[0]?.altlar[0] as Dugum, 1)).toBe(false);
    const tek = agacKur(kl.slice(0, 2), [sayi(1), sayi(2, 1)]);
    expect(kendiligindenAcik(tek, false, 0)(tek[0]?.altlar[0] as Dugum, 1)).toBe(true);
  });

  it('aramada 60 dosyaya kadar uyan dallar açılır, üstünde yalnız ana dallar; dosyası uymayan klasör kapalı kalır', () => {
    const kl = [klasor(1, null, 'A'), klasor(2, 1, 'B'), klasor(3, 1, 'Boş')];
    const agac = agacKur(kl, [sayi(1, 0, 5, 2), sayi(2, 5), sayi(3)]);
    const [b, bos] = agac[0]?.altlar as [Dugum, Dugum];
    expect([kendiligindenAcik(agac, true, 60)(b, 1), kendiligindenAcik(agac, true, 60)(bos, 1)]).toEqual([true, false]);
    expect([kendiligindenAcik(agac, true, 61)(agac[0] as Dugum, 0), kendiligindenAcik(agac, true, 61)(b, 1)]).toEqual([true, false]);
  });

  it('dal 20 satır gösterir, kalan sayısını yazar; birkaç fazlası için düğme çıkmaz; istenince tamamı gelir', () => {
    const kl = aralik(26).map((i) => klasor(i, null, `K${String(i)}`));
    const agac = agacKur(kl, kl.map((k) => sayi(k.id)));
    expect(satirlar(agac, HEPSI_ACIK, BOS_DAL).map(yazi).slice(19)).toEqual(['0 K20', '+6 klasör']);
    expect(satirlar(agac.slice(0, 25), HEPSI_ACIK, BOS_DAL)).toHaveLength(25);
    expect(satirlar(agac, { ...HEPSI_ACIK, tamami: new Set(['k0']) }, BOS_DAL)).toHaveLength(26);
  });

  it('dosyalar alt klasörlerden sonra gelir; kalan sayısı sunucunun kestiği dosyaları da kapsar, 200 dosyadan sonrası klasör sayfasındadır', () => {
    const kl = [klasor(1, null, 'A'), klasor(2, 1, 'B')];
    const agac = agacKur(kl, [sayi(1, 250, 250, 1), sayi(2)]);
    const gelen: Dal = { tur: 'var', dosyalar: aralik(200).map((i) => dosya(i, 1)) };
    const ilk = satirlar(agac, HEPSI_ACIK, () => gelen);
    expect(ilk.slice(0, 3).map(yazi)).toEqual(['0 A', '1 B', '1 ORN-1.pdf']);
    expect(ilk.at(-1)).toMatchObject({ tur: 'daha' });
    expect(yazi(ilk.at(-1) as Satir)).toBe('+230 dosya');
    const son = satirlar(agac, { ...HEPSI_ACIK, tamami: new Set(['d1']) }, () => gelen).at(-1) as Satir;
    expect(yazi(son)).toBe('+50 dosya');
    expect(son.tur === 'daha' && son.klasorde).toBe(true);
    expect(ilk.at(-1)?.tur === 'daha' && (ilk.at(-1) as { klasorde: boolean }).klasorde).toBe(false);
  });

  it('dosyası yalnız çizilen, açık ve kendi dosyası olan klasörün istenir', () => {
    const kl = [klasor(1, null, 'A'), klasor(2, 1, 'B'), klasor(3, 1, 'C'), klasor(4, null, 'D')];
    const agac = agacKur(kl, [sayi(1, 0, 3, 2), sayi(2, 3), sayi(3), sayi(4, 2)]);
    expect(istenenKlasorler(agac, HEPSI_ACIK)).toEqual([2, 4]);
    expect(istenenKlasorler(agac, { ...HEPSI_ACIK, acik: (d) => d.id !== 1 })).toEqual([4]);
  });

  it('Hepsini aç 300 klasöre kadar hepsini, üstünde yalnız alt klasörü olanları açar; Hepsini kapat hepsini kapatır', () => {
    const kur = (n: number) => { const kl = [klasor(1000, null, 'Kök'), ...aralik(n - 1).map((i) => klasor(i, 1000, `K${String(i)}`))]; return agacKur(kl, kl.map((k) => sayi(k.id, 1))); };
    const az = hepsiniAc(kur(300));
    expect([az.dosyasiz, [...az.dallar.values()].every(Boolean)]).toEqual([false, true]);
    const cok = hepsiniAc(kur(301));
    expect([cok.dosyasiz, [...cok.dallar].filter(([, acik]) => acik).map(([id]) => id)]).toEqual([true, [1000]]);
    expect([...hepsiniKapat(kur(3)).values()]).toEqual([false, false, false]);
  });

  it('bekleyen ve düşen dal kendi satırını gösterir', () => {
    const agac = agacKur([klasor(1, null, 'A')], [sayi(1, 4)]);
    expect(satirlar(agac, HEPSI_ACIK, () => ({ tur: 'bekliyor' })).map(yazi)).toEqual(['0 A', 'bekliyor']);
    expect(satirlar(agac, HEPSI_ACIK, () => ({ tur: 'hata' })).map(yazi)).toEqual(['0 A', 'hata']);
  });

  it('vurgu uyan bütün kelimeleri, geçtikleri her yerde boyar; metnin kendisi değişmez', () => {
    const boyali = (metin: string, ara: string) => vurguParcalari(metin, ara).map((p) => (p.uyan ? `[${p.metin}]` : p.metin)).join('');
    expect(boyali('Işık çizimi, çizim.pdf', 'isik cizim')).toBe('[Işık] [çizim]i, [çizim].pdf');
    expect(boyali('kapak-kap', 'kap pak')).toBe('[kapak]-[kap]');
    expect(boyali('ORN.pdf', 'yok')).toBe('ORN.pdf');
    expect(boyali('ORN.pdf', '')).toBe('ORN.pdf');
    expect(vurguParcalari('', 'orn')).toEqual([]);
  });
});
