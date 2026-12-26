import { describe, expect, it } from 'vitest';
import { ONERILEN_IKINCI_MENU } from '../planlama-menusu.ts';
import { GORUNUM_KAYITLARI, gorunumAdresi, gorunumOku, eskiEkranYolu, eskiEkranYonlendirmesi, menuGorunumu } from './gorunumler.ts';
import { YER_GRUPLARI, yerOku } from './ayarlar/yerler.ts';

describe('Yeni sayfaların adresleri (5121)', () => {
  const git = (parca: string, q = ''): string | null => eskiEkranYonlendirmesi(parca, new URLSearchParams(q));
  it('eski adres yeni sayfaya gider, öteki sorgular korunur; yeni sayfanın kendi adresi yönlenmez', () => {
    expect(git('ysiparis')).toBe('/plan/siparisler');
    expect(git('sevkiyat')).toBe('/plan/siparisler?bakis=takvim');
    expect(git('sevkiyat', 'x=1')).toBe('/plan/siparisler?x=1&bakis=takvim');
    expect(git('siparisler', 'bolum=sevkiyat&liste=gec')).toBe('/plan/siparisler?liste=gec&bakis=takvim');
    expect(git('siparisler', 'bolum=ysiparis')).toBe('/plan/siparisler');
    expect(git('denge')).toBe('/plan/siparisler?bakis=maliyet');
    expect(git('maliyetler', 'bolum=denge')).toBe('/plan/siparisler?bakis=maliyet');
    expect(git('maliyetler')).toBe('/plan/siparisler?bakis=maliyet');
    expect(git('malzplan')).toBe('/plan/malzeme');
    expect(git('malzeme', 'bolum=malzplan')).toBe('/plan/malzeme');
    expect(git('terminler')).toBe('/plan/malzeme?liste=hepsi');
    expect(git('malzeme', 'bolum=terminler&x=1')).toBe('/plan/malzeme?x=1&liste=hepsi');
    expect(git('fasonplan')).toBe('/plan/malzeme?liste=fason');
    expect(git('kapasite', 'bolum=fasonplan')).toBe('/plan/malzeme?liste=fason');
    expect(git('mesaiplan')).toBe('/plan/kapasite');
    expect(git('kapasite', 'bolum=mesaiplan')).toBe('/plan/kapasite');
    expect(git('ufuk')).toBe('/plan/kapasite?sure=hafta');
    expect(git('yillik')).toBe('/plan/kapasite?sure=yil');
    expect(git('kapasite', 'bolum=yillik')).toBe('/plan/kapasite?sure=yil');
    for (const [p, q] of [['siparisler', ''], ['siparisler', 'liste=gec'], ['siparisler', 'eski=sevkiyat'], ['malzeme', ''], ['malzeme', 'liste=fason'], ['malzeme', 'eski=terminler'], ['kapasite', ''], ['kapasite', 'sure=yil'], ['kapasite', 'eski=ufuk'], ['kokpit', '']] as const) expect(git(p, q)).toBeNull();
  });
  it('kalkan Maliyet, Raporlar ve Plan verisi sayfaları ile Ayarlar\'ın eski bölümleri Ayarlar ve raporlar\'daki yerine gider', () => {
    const TABLO: readonly (readonly [string, string, string])[] = [
      ['maliyetler', 'bolum=giderler', 'gider'], ['maliyet', '', 'maliyet'], ['giderler', '', 'gider'],
      ['raporlar', '', 'eksik'], ['raporlar', 'bolum=plan-sagligi', 'saglik'], ['raporlar', 'bolum=analiz', 'analiz'], ['raporlar', 'bolum=yok', 'eksik'],
      ['veri', 'bolum=kisitlar', 'katalog'], ['veri', 'bolum=tezgahlar', 'tezgahlar'], ['veri', 'bolum=rotalar', 'rotalar'], ['veri', 'bolum=takvim', 'takvim'], ['veri', 'bolum=personel', 'personel'],
      ['veri', 'bolum=malzeme', 'malzeme'], ['veri', 'bolum=fason', 'aparat'], ['veri', 'bolum=ayar', 'matris'], ['veri', 'bolum=denetim', 'denetim'], ['veri', 'bolum=defter', 'defter'], ['veri', 'bolum=iz', 'iz'],
      ['ayarlar', 'bolum=kontrol', 'kontrol'], ['ayarlar', 'bolum=zaman', 'zaman'], ['ayarlar', 'bolum=tampon', 'tampon'], ['ayarlar', 'bolum=kisitlar', 'kisit'], ['ayarlar', 'bolum=motor', 'motor'],
      ['ayarlar', 'bolum=oncelik', 'oncelik'], ['ayarlar', 'bolum=sistem', 'sistem'],
    ];
    for (const [parca, q, yer] of TABLO) { expect(git(parca, q), `${parca}?${q}`).toBe(`/plan/ayarlar?yer=${yer}`); expect(yerOku(yer)?.k).toBe(yer); }
    expect(git('veri')).toBe('/plan/siparisler?liste=hepsi');
    expect(git('veri', 'bolum=siparisler')).toBe('/plan/siparisler?liste=hepsi');
    expect(git('veri', 'bolum=takvim&x=1')).toBe('/plan/ayarlar?x=1&yer=takvim');
    for (const [p, q] of [['ayarlar', ''], ['ayarlar', 'yer=motor'], ['ayarlar', 'bolum=yok']] as const) expect(git(p, q)).toBeNull();
    for (const e of ['veri', 'maliyet', 'giderler', 'raporlar'] as const) { expect(gorunumOku(e)).toBe(e); expect(menuGorunumu(e)).toBe('ayarlar'); }
  });
  it('menüde beş sayfa vardır; genel aramanın alt maddeleri Ayarlar ve raporlar\'ın yerleridir', () => {
    expect(ONERILEN_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler.map((m) => m.baslik as string))).toEqual(['Kokpit', 'Satış siparişleri', 'Malzeme ve fason', 'Kapasite', 'Ayarlar ve raporlar']);
    expect(GORUNUM_KAYITLARI.map((k) => k.anahtar)).toEqual(['kokpit', 'siparisler', 'malzeme', 'kapasite', 'ayarlar', 'plan']);
    const m = ONERILEN_IKINCI_MENU.gruplar.flatMap((g) => g.maddeler.flatMap((x) => (x.anahtar === 'ayarlar' ? x.bolumler : [])));
    const yerler = YER_GRUPLARI.flatMap((g) => g.yerler);
    expect(m.map((b) => b.yol).sort()).toEqual(yerler.map((y) => `/plan/ayarlar?yer=${y.k}`).sort());
    expect(yerler.filter((y) => y.islem !== undefined).map((y) => [y.k, y.islem])).toEqual([['maliyet', 'finans.maliyet-oku'], ['plan-maliyeti', 'finans.maliyet-oku'], ['gider', 'finans.maliyet-oku']]);
  });
  it('eski ekranın adıyla geçiş yeni sayfanın adresini verir; menüdeki alt maddeler de aynı adreslerdir', () => {
    expect(gorunumAdresi('ysiparis')).toBe('/plan/siparisler');
    expect(gorunumAdresi('sevkiyat')).toBe('/plan/siparisler?bakis=takvim');
    expect(menuGorunumu('sevkiyat')).toBe('siparisler');
    const m = ONERILEN_IKINCI_MENU.gruplar[0].maddeler.find((x) => x.anahtar === 'siparisler');
    expect(m?.baslik).toBe('Satış siparişleri');
    expect(m && 'bolumler' in m ? m.bolumler.map((b) => b.yol) : []).toEqual(['/plan/siparisler', '/plan/siparisler?bakis=takvim', '/plan/siparisler?bakis=maliyet']);
    expect(gorunumAdresi('fasonplan')).toBe('/plan/malzeme?liste=fason');
    for (const e of ['malzplan', 'terminler', 'fasonplan'] as const) expect(menuGorunumu(e)).toBe('malzeme');
    const z = ONERILEN_IKINCI_MENU.gruplar[0].maddeler.find((x) => x.anahtar === 'malzeme');
    expect(z?.baslik).toBe('Malzeme ve fason');
    expect(z && 'bolumler' in z ? z.bolumler.map((b) => b.yol) : []).toEqual(['/plan/malzeme', '/plan/malzeme?liste=fason', '/plan/malzeme?bakis=takvim']);
    for (const e of ['mesaiplan', 'ufuk', 'yillik'] as const) { expect(menuGorunumu(e)).toBe('kapasite'); expect(eskiEkranYolu(e)).toBe(`/plan/kapasite?eski=${e}`); }
    const k = ONERILEN_IKINCI_MENU.gruplar[0].maddeler.find((x) => x.anahtar === 'kapasite');
    expect(k && 'bolumler' in k ? k.bolumler.map((b) => b.yol) : []).toEqual(['/plan/kapasite', '/plan/kapasite?sure=hafta', '/plan/kapasite?sure=yil']);
  });
});
