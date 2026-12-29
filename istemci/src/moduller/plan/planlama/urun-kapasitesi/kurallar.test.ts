import { describe, expect, it } from 'vitest';
import { bilinmeyenVar, gosterilenAylar, ilkAyOku, kaydir, notlar, ozet, sonucBasligi, sonuclariHesapla } from './kurallar.ts';
import { AYLAR, ayli, cevap, istasyon, op, urun } from './test-veri.ts';

const HEPSI = { paylas: true, oneUret: true };
const cozum = (u: ReturnType<typeof urun>, i = [istasyon({ id: 1 })], p = {}) => { const c = cevap([u], i, p); return { c, r: sonuclariHesapla(c, HEPSI).get(u.id)!, n: notlar(u, c) }; };

describe('ürün kapasite planı ekran kuralları (5548)', () => {
  it('dönem 12 ay geri, 24 ay ileri sınırında durur; bozuk ya da uzak ay bu aya döner; geçmiş ayın sırası yoktur', () => {
    expect([ilkAyOku(null, '2027-01'), ilkAyOku('x', '2027-01'), ilkAyOku('2030-01', '2027-01'), ilkAyOku('2026-03', '2027-01')]).toEqual(['2027-01', '2027-01', '2027-01', '2026-03']);
    expect([kaydir('2027-01', '2027-01', 3), kaydir('2028-12', '2027-01', 3), kaydir('2026-02', '2027-01', -3)]).toEqual(['2027-04', '2029-01', '2026-01']);
    const l = gosterilenAylar('2026-11', '2027-01');
    expect(l).toHaveLength(12);
    expect(l.slice(0, 4).map((a) => [a.ay, a.sira])).toEqual([['2026-11', null], ['2026-12', null], ['2027-01', 0], ['2027-02', 1]]);
  });

  it('başlık: yetişen, geriden gelen, eksik kalan', () => {
    const b = (adet: Record<number, number>, oneUret = true) => { const c = cevap([urun(1, ayli(adet), [op(10, 1, ayli(adet))])], [istasyon({ id: 1 })]); const r = sonuclariHesapla(c, { paylas: true, oneUret }).get(1)!; return [sonucBasligi(r, AYLAR, false), ozet(r).metin]; };
    expect(b({ 0: 50 })).toEqual(['Her ay yetişir', 'Yetişir']);
    expect(b({ 2: 150 }, false)).toEqual(['Mart 2027 ayında geri kalır (en çok 50 adet), Aralık 2027 sonunda yetişir', 'Geriden gelir']);
    expect(b({ 11: 1500 })).toEqual(['Yetişmiyor: Aralık 2027 sonunda 300 adet eksik kalır', '300 eksik']);
  });

  it('K8: süresi olmayan operasyon, vardiyasız istasyon, terminsiz ve rotasız adet varken "yetişir" denmez; nedeni adıyla yazar', () => {
    const suresiz = cozum(urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 })), op(30, 1, ayli({}), { suresizAdet: 10, dkAdet: null, birimDk: null })]));
    expect(sonucBasligi(suresiz.r, AYLAR, true)).toContain('Sonuç eksik');
    expect(suresiz.n).toContainEqual({ ton: 'uyari', metin: 'OP 30 İş 30: süresi yok, 10 adedin yükü sayılmadı.', rota: true });
    const vardiyasiz = cozum(urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 }))]), [istasyon({ id: 1, neden: 'vardiya-yok', takvimsiz: 2, kapasiteDk: AYLAR.map(() => null), gun: AYLAR.map(() => null), takvimDk: AYLAR.map(() => null) })]);
    expect([vardiyasiz.r.durum, vardiyasiz.n[0]!.metin]).toEqual(['bilinmiyor', 'ORN İstasyon 1: vardiyası girilmemiş, kapasitesi bilinmiyor.']);
    for (const p of [{ terminsiz: 5 }, { rotasizEmir: 5 }, { altParcali: 5 }, { rotaYok: true }]) {
      const s = cozum(urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 }))], p));
      expect([s.r.durum, s.n.filter((x) => x.ton === 'uyari').length], JSON.stringify(p)).toEqual(['bilinmiyor', 1]);
    }
  });

  it('görülemeyen sipariş sıfır sayılmaz; kişi saatini görememek yalnız insanlı istasyonu etkiler; taslak ve gecikmiş bilgi notudur', () => {
    const u = urun(1, ayli({ 0: 10 }), [op(10, 1, ayli({ 0: 10 }))], { taslak: 10, gecikmis: 4 });
    expect([bilinmeyenVar(u, ['siparis']), bilinmeyenVar(u, ['kisi']), bilinmeyenVar(u, [])]).toEqual([true, false, false]);
    expect(cozum(u, undefined, { gizli: ['siparis'] }).n[0]!.metin).toBe('Siparişler sizin yetkinizde görünmüyor; yalnız üretim emirleri sayıldı.');
    expect(cozum(u).n.map((n) => n.ton)).toEqual(['bilgi', 'bilgi']);
    expect(cozum(u).r.durum).toBe('yetisir');
  });

  it('bilinmeyen varken ispatlanan açık "en az" diye yazılır', () => {
    const s = cozum(urun(1, ayli({ 11: 1500 }), [op(10, 1, ayli({ 11: 1500 }))], { terminsiz: 5 }));
    expect(sonucBasligi(s.r, AYLAR, true)).toBe('Yetişmiyor: Aralık 2027 sonunda en az 300 adet eksik kalır');
  });
});
