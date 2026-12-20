import { describe, expect, it } from 'vitest';
import type { AdimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { BOS_LISTE_SUZGECI, adimEksikSayisi, eksikMi, gerekliMi, gorunumOku, listeGruplari, listeSayimi, listeSutunlari, operasyonGruplari, sayimMetni } from './hazirlik-listesi.ts';

type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
type Madde = Adim['maddeler'][number];
const ELLE_EKSIK = { tur: 'eksik', gerekce: 'Aparat yok', kisiAdi: 'ORN-Kişi', zaman: '2026-12-08T09:00:00.000Z' } as const;
const ELLE_HAZIR = { tur: 'hazir', gerekce: 'ORN gerekçe', kisiAdi: 'ORN-Kişi', zaman: '2026-12-08T09:00:00.000Z' } as const;
const madde = (m: Madde['madde'], hal: Madde['hal'], ham: Madde['ham'] = hal, elle: Madde['elle'] = null): Madde => ({ madde: m, hal, ham, elle });
const adim = (isEmriId: number, opNo: number, ad: string, maddeler: Madde[], durum: Adim['durum'] = 'bekliyor'): Adim =>
  ({ isEmriId, opNo, ad, durum, hedef: 10, yapilan: 0, yuzde: 0, sistemStatusu: 'baslayabilir', elle: null, sablondanFark: 0, maddeler });
const emir = (emirId: number, emirNo: string, adimlar: Adim[], durum: Emir['durum'] = 'planli'): Emir =>
  ({ emirId, emirNo, urun: { kod: `ORN-U${String(emirId)}`, ad: emirId === 2 ? 'Deneme flanş' : 'Deneme mil' }, durum, teslim: null, adimlar });

const EMIRLER: Emir[] = [
  emir(1, 'UE-1', [
    adim(11, 10, 'Kesim', [madde('cnc', 'tamam')], 'tamam'),
    adim(12, 20, 'Tornalama', [madde('cnc', 'eksik'), madde('yayin', 'eksik'), madde('rota', 'tamam'), madde('ayna', 'gerekmez'), madde('wps', 'gerekmez')]),
    // Gerekmeyen madde elle "hazır değil" yazılmış: görünür ve sayılır.
    adim(13, 30, 'Frezeleme', [madde('rota', 'tamam'), madde('aparat', 'eksik', 'gerekmez', ELLE_EKSIK)]),
  ], 'basladi'),
  emir(2, 'UE-2', [adim(21, 10, 'Paketleme', [madde('ambalaj', 'tamam'), madde('cnc', 'gerekmez')])]),
  emir(3, 'UE-3', [adim(31, 10, 'Kesim', [madde('kaynak-sarf', 'eksik')])], 'iptal'),
];

describe('4292 hazırlık listesi kuralları', () => {
  it('gerekmez madde gereken değil; elle değer yazılmış gerekmez madde gereken ve eksik sayılır', () => {
    expect(gerekliMi(madde('ayna', 'gerekmez'))).toBe(false);
    expect(gerekliMi(madde('aparat', 'eksik', 'gerekmez', ELLE_EKSIK))).toBe(true);
    expect(eksikMi(madde('aparat', 'eksik', 'gerekmez', ELLE_EKSIK))).toBe(true);
    expect(eksikMi(madde('cnc', 'bilinmiyor'))).toBe(false);
    // Elle değer sistem hâlinin önüne geçer: elle hazır yazılan eksik sayılmaz, elle hazır değil yazılan sayılır.
    expect(eksikMi(madde('aparat', 'eksik', 'eksik', ELLE_HAZIR))).toBe(false);
    expect(eksikMi(madde('aparat', 'tamam', 'tamam', ELLE_EKSIK))).toBe(true);
    expect(adimEksikSayisi(adim(41, 10, 'Kesim', [madde('cnc', 'eksik', 'eksik', ELLE_HAZIR), madde('rota', 'tamam', 'tamam', ELLE_EKSIK)]))).toBe(1);
  });

  it('bitmiş adım ve kapalı emir satır değil; sütunlar yalnız görünen adımlardan birinde gereken maddeler, tanım sırasıyla', () => {
    const g = listeGruplari(EMIRLER, BOS_LISTE_SUZGECI);
    expect(g.map((x) => [x.emir.emirNo, x.kalemler.map((k) => k.adim.opNo)])).toEqual([['UE-1', [20, 30]], ['UE-2', [10]]]);
    expect(listeSutunlari(g)).toEqual(['cnc', 'rota', 'yayin', 'aparat', 'ambalaj']);
    // Sütun sırası adımlarda görülme sırası değil, madde tanım sırası: ilk adım sonraki bir maddeyi istese de NC önce gelir.
    const ters = listeGruplari([emir(5, 'UE-5', [adim(51, 10, 'Paketleme', [madde('ambalaj', 'eksik')]), adim(52, 20, 'Tornalama', [madde('cnc', 'eksik')])])], BOS_LISTE_SUZGECI);
    expect(listeSutunlari(ters)).toEqual(['cnc', 'ambalaj']);
  });

  it('arama emir no, ürün ve OP üzerinde; "yalnız eksikli" hepsi hazır adımı gizler; sütunlar kalan adımlara göre daralır', () => {
    const ara = (arama: string) => listeGruplari(EMIRLER, { arama, yalnizEksik: false }).flatMap((x) => x.kalemler.map((k) => k.anahtar));
    expect(ara('ue-2')).toEqual(['2:21']);
    expect(ara('flanş')).toEqual(['2:21']);
    expect(ara('op 30')).toEqual(['1:13']);
    expect(ara('frezeleme')).toEqual(['1:13']);
    const eksikli = listeGruplari(EMIRLER, { arama: '', yalnizEksik: true });
    expect(eksikli.flatMap((x) => x.kalemler.map((k) => k.anahtar))).toEqual(['1:12', '1:13']);
    expect(listeSutunlari(eksikli)).not.toContain('ambalaj');
  });

  it('sayım: adım, eksikli adım, eksik madde; Terminal eksiği ayrıca yazılır', () => {
    const g = listeGruplari(EMIRLER, BOS_LISTE_SUZGECI);
    const a12 = g[0]?.kalemler[0]?.adim;
    expect(a12 === undefined ? null : adimEksikSayisi(a12)).toBe(2);
    const s = listeSayimi(g);
    expect(s).toEqual({ adim: 3, eksikAdim: 2, eksikHucre: 3, terminal: 1 });
    expect(sayimMetni(s)).toBe('3 adım, 2 adımda 3 eksik (1 tanesi Terminal)');
    expect(sayimMetni({ ...s, terminal: 0 })).toBe('3 adım, 2 adımda 3 eksik');
  });
});

describe('4627 operasyona göre gruplama', () => {
  const TURLER = [{ operasyonTipiId: null, ad: 'Varsayılan' }, { operasyonTipiId: 7, ad: 'ORN torna' }, { operasyonTipiId: 9, ad: 'ORN freze' }];
  const turlu = (a: Adim, operasyonTipiId: number | null | undefined): Adim => ({ ...a, operasyonTipiId });
  const E: Emir[] = [
    emir(1, 'UE-1', [turlu(adim(11, 10, 'Freze', [madde('cnc', 'eksik')]), 9), turlu(adim(12, 20, 'Torna', [madde('cnc', 'tamam')]), 7)]),
    emir(2, 'UE-2', [turlu(adim(21, 10, 'Torna', [madde('cnc', 'eksik')]), 7), turlu(adim(22, 20, 'Eski', [madde('rota', 'tamam')]), undefined), turlu(adim(23, 30, 'Silinen tür', [madde('rota', 'tamam')]), 99)]),
  ];

  it('gruplar tür listesinin sırasıyla, Varsayılan en sonda; grup içinde emir sırası korunur; adım kaybolmaz', () => {
    const g = operasyonGruplari(listeGruplari(E, BOS_LISTE_SUZGECI), TURLER);
    expect(g.map((x) => x.tur.ad)).toEqual(['ORN torna', 'ORN freze', 'Varsayılan']);
    expect(g[0]?.kalemler.map((k) => `${k.emir.emirNo}/${String(k.adim.opNo)}`)).toEqual(['UE-1/20', 'UE-2/10']);
    // Türü gelmeyen (eski sunucu) ve listede olmayan tür Varsayılan'a düşer.
    expect(g[2]?.kalemler.map((k) => k.adim.isEmriId)).toEqual([22, 23]);
    expect(g.flatMap((x) => x.kalemler).length).toBe(5);
  });

  it('süzgeç önce uygulanır: boş kalan tür grubu çizilmez; sayım gruplamadan bağımsızdır', () => {
    const suz = { arama: '', yalnizEksik: true };
    const emirGruplari = listeGruplari(E, suz);
    const g = operasyonGruplari(emirGruplari, TURLER);
    expect(g.map((x) => x.tur.ad)).toEqual(['ORN torna', 'ORN freze']);
    expect(listeSayimi(g)).toEqual(listeSayimi(emirGruplari));
  });

  it('adres değeri: yalnız "operasyon" operasyona göredir', () => {
    expect(gorunumOku('operasyon')).toBe('operasyon');
    expect(gorunumOku(null)).toBe('emir');
    expect(gorunumOku('x')).toBe('emir');
  });
});
