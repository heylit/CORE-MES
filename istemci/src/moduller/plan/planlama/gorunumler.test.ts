import { describe, expect, it } from 'vitest';
import { ONERILEN_IKINCI_MENU } from '../planlama-menusu.ts';
import { BOLUMLU_SAYFALAR, GORUNUM_KAYITLARI, bolumMu, bolumOku, bolumluSayfaMi, gorunumAdresi, gorunumOku, menuGorunumu, siparisYonlendirmesi, type BolumluSayfa, type SayfaBolumu } from './gorunumler.ts';

const SAYFALAR = Object.keys(BOLUMLU_SAYFALAR) as BolumluSayfa[];

describe('bölümlü sayfalar (3038, 4246)', () => {
  it('her bölümlü sayfa menüde bir görünümdür; bölüm anahtarı tektir ve menü anahtarıyla çakışmaz', () => {
    const menu = GORUNUM_KAYITLARI.map((k) => k.anahtar as string);
    const butun = SAYFALAR.flatMap((s) => BOLUMLU_SAYFALAR[s].map((b) => b.anahtar as string));
    for (const s of SAYFALAR) expect(menu).toContain(s);
    expect(new Set(butun).size).toBe(butun.length);
    for (const b of butun) expect(menu).not.toContain(b);
  });

  it('eski sayfa adresi bölüm olarak okunur, sayfasının maddesine bağlanır; ilk bölüm sorgusuz, ötekiler sorgulu adrestedir', () => {
    for (const s of SAYFALAR) {
      BOLUMLU_SAYFALAR[s].forEach((b, i) => {
        expect(bolumMu(b.anahtar)).toBe(true);
        expect(gorunumOku(b.anahtar)).toBe(b.anahtar);
        expect(menuGorunumu(b.anahtar)).toBe(s);
        expect(gorunumAdresi(b.anahtar)).toBe(i === 0 ? `/plan/${s}` : `/plan/${s}?bolum=${b.anahtar}`);
        expect(bolumOku(s, new URLSearchParams({ bolum: b.anahtar }))).toBe(b.anahtar);
      });
      expect(bolumluSayfaMi(s)).toBe(true);
      expect(gorunumAdresi(s)).toBe(`/plan/${s}`);
    }
  });

  it('menü verisindeki sekme yolu (genel arama onu açar) sekmenin adresidir; ilk sekmenin yolu maddenin yoludur', () => {
    const maddeler = ONERILEN_IKINCI_MENU.gruplar.flatMap((g): readonly { anahtar: string; yol: string; bolumler?: readonly { anahtar: string; yol: string }[] }[] => g.maddeler);
    for (const s of SAYFALAR) {
      const m = maddeler.find((x) => x.anahtar === s);
      const liste = m?.bolumler ?? [];
      expect(liste[0]?.yol).toBe(m?.yol);
      for (const b of liste) expect(b.yol).toBe(gorunumAdresi(b.anahtar as SayfaBolumu));
    }
  });

  it('sorguda bölüm yoksa ya da başka sayfanınsa sayfanın ilk bölümü açılır', () => {
    for (const s of SAYFALAR) {
      const ilk = BOLUMLU_SAYFALAR[s][0].anahtar;
      expect(bolumOku(s, new URLSearchParams())).toBe(ilk);
      expect(bolumOku(s, new URLSearchParams({ bolum: 'yok-boyle-bolum' }))).toBe(ilk);
      // Başka sayfanın bölümü bu sayfada açılmaz.
      for (const o of SAYFALAR.filter((x) => x !== s)) expect(bolumOku(s, new URLSearchParams({ bolum: BOLUMLU_SAYFALAR[o][1]?.anahtar ?? BOLUMLU_SAYFALAR[o][0].anahtar }))).toBe(ilk);
    }
    expect(SAYFALAR.length).toBeGreaterThan(1);
    expect(bolumMu('kokpit')).toBe(false);
    expect(bolumMu(null)).toBe(false);
    expect(menuGorunumu('kokpit')).toBe('kokpit');
  });
});

describe('Satış siparişleri adresleri (5121)', () => {
  const git = (parca: string, q = ''): string | null => siparisYonlendirmesi(parca, new URLSearchParams(q));
  it('eski adres yeni sayfaya gider, öteki sorgular korunur; yeni sayfanın kendi adresi yönlenmez', () => {
    expect(git('ysiparis')).toBe('/plan/siparisler');
    expect(git('sevkiyat')).toBe('/plan/siparisler?bakis=takvim');
    expect(git('sevkiyat', 'x=1')).toBe('/plan/siparisler?x=1&bakis=takvim');
    expect(git('siparisler', 'bolum=sevkiyat&liste=gec')).toBe('/plan/siparisler?liste=gec&bakis=takvim');
    expect(git('siparisler', 'bolum=ysiparis')).toBe('/plan/siparisler');
    expect(git('denge')).toBe('/plan/siparisler?bakis=maliyet');
    expect(git('maliyetler', 'bolum=denge')).toBe('/plan/siparisler?bakis=maliyet');
    for (const [p, q] of [['siparisler', ''], ['siparisler', 'liste=gec'], ['siparisler', 'eski=sevkiyat'], ['maliyetler', 'bolum=giderler'], ['malzeme', 'bolum=terminler'], ['kokpit', '']] as const) expect(git(p, q)).toBeNull();
  });
  it('eski ekranın adıyla geçiş yeni sayfanın adresini verir; menüdeki alt maddeler de aynı adreslerdir', () => {
    expect(gorunumAdresi('ysiparis')).toBe('/plan/siparisler');
    expect(gorunumAdresi('sevkiyat')).toBe('/plan/siparisler?bakis=takvim');
    expect(menuGorunumu('sevkiyat')).toBe('siparisler');
    const m = ONERILEN_IKINCI_MENU.gruplar[0].maddeler.find((x) => x.anahtar === 'siparisler');
    expect(m?.baslik).toBe('Satış siparişleri');
    expect(m && 'bolumler' in m ? m.bolumler.map((b) => b.yol) : []).toEqual(['/plan/siparisler', '/plan/siparisler?bakis=takvim', '/plan/siparisler?bakis=maliyet']);
  });
});
