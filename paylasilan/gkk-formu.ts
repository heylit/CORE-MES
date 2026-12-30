import type { BelgeLogosu } from './pdf/belge-pdf.ts';
import type { FormBandi, Izgara, IzgaraHucresi, IzgaraliKagit } from './satin-alma-form-pdf.ts';
import { gkkBosKunyesi, gkkKunyesi, gkkMiktarMetni, gkkTalepVeKart, miktarBasliklari, type GkkKunyeGrubu } from './gkk-kunyesi.ts';
import { gkkIskeleti, type GkkSablonu } from './gkk-sablonlari.ts';
import { KALIBRASYON_UYARISI, SONUC_ADI, aletAdi, gkkSonucu, numunePlaniMetni, olcumSinirSonucu } from './gkk-sonucu.ts';
import { belgeTarihi } from './satin-alma-belgeleri.ts';
import type { KmGirisCevabi, KmGkkDogrulama, KmGkkKontrolu } from './sozlesme/kalite-merkezi.ts';

// 5677: Giriş Kalite Kontrol Formu kâğıdı ekrandaki formla aynı bölümleri aynı sırayla taşır. Boş form elle doldurulur; dolu form kayıttaki
// sonuçları yazar, saklanmamış sonucu uydurmaz. Fiyat girmez. Saf: DOM, ağ ve saat yok.

export const GKK_FORMU_BASLIGI = 'GİRİŞ KALİTE KONTROL FORMU';
export const GKK_NO_BOS = 'Kaydedince verilir';
export const GKK_BOS_NOTU = 'İşaretlenmeyen madde bakılmadı sayılır.';

// undefined: kayıt sonucu saklamamış (eski ölçüm); çizgi basılır.
type Yanit = 'uygun' | 'uygun_degil' | 'bakilmadi' | undefined;
interface Olcum { ad: string; istenen: string; alt: string; ust: string; olculen: string; alet: string; aletUyarisi: boolean; yanit: Yanit }
interface Element { ad: string; alt: string; ust: string; sertifika: string; olculen: string }
interface Tek { ad: string; alt: string; ust: string; olculen: string; sekil: string; yanit: Yanit; istenmez: boolean }
interface GkkKagidi {
  bos: boolean; gkkNo: string; malKabul: string; form: string; sablonAdi: string;
  kunye: readonly GkkKunyeGrubu[];
  maddeler: readonly { baslik: string; liste: readonly { metin: string; yanit: Yanit }[]; alanlar: readonly { ad: string; deger: string }[] }[];
  kontrolYok: boolean;
  plan: string;
  olcumler: readonly Olcum[];
  islemler: readonly { ad: string; yanit: Yanit }[];
  seriler: readonly { no: string; hatali: boolean }[];
  sahte: { ek: string; kimya: { elementler: readonly Element[]; olcumlu: boolean; sekil: string; yanit: Yanit } | null; tekler: readonly Tek[] } | null;
  sonuc: {
    secili: string | null; ncrNo: string; adetler: readonly { ad: string; deger: string }[]; notlar: readonly { ad: string; deger: string }[];
    yapan: string; tarih: string; kararVeren: string; kararTarihi: string;
  };
}

const SERI_SUTUNU = 6;
const BOS_SERI = 12, BOS_ISLEM = 4, ELLE_OLCUM = 3;
// Boş kâğıtta sık elementler hazır yazılır, son iki sütun elle adlandırılır.
const BOS_ELEMENTLER = ['Si', 'Fe', 'Cu', 'Mn', 'Mg', 'Cr', 'Zn', 'Ti', '', ''];
const DORT = [1, 1, 1, 1].map((genislik) => ({ genislik }));

const yanitHucresi = (bos: boolean, y: Yanit): IzgaraHucresi => {
  if (bos) return { kutular: [{ ad: 'Uygun' }, { ad: 'Değil' }] };
  if (y === undefined) return { deger: '—', ton: 'soluk' };
  return y === 'bakilmadi' ? { deger: 'Bakılmadı', ton: 'soluk' } : y === 'uygun' ? { deger: 'Uygun', ton: 'uygun' } : { deger: 'Uygun değil', ton: 'degil' };
};
// Dörtlü satır; son satırın son hücresi boşluğu kapatır.
function dorderli(l: readonly IzgaraHucresi[]): IzgaraHucresi[][] {
  const satirlar: IzgaraHucresi[][] = [];
  let dolu = 4;
  for (const h of l) {
    const en = h.genis ?? 1;
    if (dolu + en > 4) { genislet(satirlar.at(-1), 4 - dolu); satirlar.push([]); dolu = 0; }
    satirlar.at(-1)!.push(h);
    dolu += en;
  }
  genislet(satirlar.at(-1), 4 - dolu);
  return satirlar;
}
function genislet(satir: IzgaraHucresi[] | undefined, fazla: number): void {
  const son = satir?.at(-1);
  if (son && fazla > 0) satir![satir!.length - 1] = { ...son, genis: (son.genis ?? 1) + fazla };
}
const parcala = <T,>(l: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

const kunyeSatiri = (l: readonly GkkKunyeGrubu[]): number => l.reduce((t, g) => t + dorderli(g.alanlar.map((a) => (a.genis ? { genis: 2 } : {}))).length, 0);
const BOS_SATIR_MM = 6.8, BOS_KUNYE_MM = 8.4, EN_AZ_OLCUM = 4;

function kagit(g: GkkKagidi, bant: FormBandi, logo: BelgeLogosu | null): IzgaraliKagit {
  const { bos } = g;
  const v = (d: string | null): string => d || (bos ? '' : '—');
  const yanit = (y: Yanit) => yanitHucresi(bos, y);
  const satirH = bos ? BOS_SATIR_MM : 4.8, alanH = bos ? BOS_KUNYE_MM : 7;
  const [metinEn, sonucEn] = bos ? [34, 17] : [38, 12];
  let bolum = 0;
  const bolumlu = (baslik: string, l: Izgara[], ek?: string): Izgara[] => l.map((b, i) => {
    if (i > 0) return b;
    bolum += 1;
    return { ...b, no: String(bolum), baslik, aralik: undefined, ...(ek ? { baslikEk: ek } : {}) };
  });

  // Grup adı kâğıda yazılmaz, araya boşluk girer: tek sayfaya sığması bundan önemli.
  const kunye = g.kunye.filter((x) => x.alanlar.length > 0).map((x): Izgara => ({
    tur: 'izgara', sutunlar: DORT, enAz: alanH, aralik: 0.8,
    satirlar: dorderli(x.alanlar.map((a) => ({ etiket: a.ad, deger: v(a.deger), ...(a.genis ? { genis: 2 } : {}), ...(!bos && a.ton === 'uyari' ? { ton: 'uyari' as const, kalin: true } : {}) }))),
  }));

  // Kontrol bölümleri en çok ikişer yan yana; tek kalan bölüm satırın tamamını kullanır.
  const kontroller = parcala(g.maddeler.filter((m) => m.liste.length > 0), 2).map((cift): Izgara => ({
    tur: 'izgara', enAz: satirH, aralik: 0.8, boya: 2,
    sutunlar: cift.flatMap((m) => [{ baslik: m.baslik || 'Kontrol', genislik: cift.length === 1 ? metinEn * 2 + sonucEn : metinEn }, { baslik: 'Sonuç', genislik: sonucEn }]),
    satirlar: Array.from({ length: Math.max(...cift.map((m) => m.liste.length)) }, (_, j) => cift.flatMap((m): IzgaraHucresi[] => { const x = m.liste[j]; return x ? [{ deger: x.metin }, yanit(x.yanit)] : [{}, {}]; })),
  }));
  const alanlar = g.maddeler.flatMap((m) => m.alanlar);
  if (alanlar.length > 0) kontroller.push({ tur: 'izgara', enAz: alanH, aralik: 0.8, sutunlar: DORT, satirlar: dorderli(alanlar.map((a) => ({ etiket: a.ad, deger: v(a.deger) }))) });

  const olculer: Izgara[] = [];
  if (g.olcumler.length > 0) olculer.push({
    tur: 'izgara', enAz: satirH,
    sutunlar: [{ baslik: 'Özellik', genislik: 20 }, { baslik: 'İstenen', genislik: 12 }, { baslik: 'En az', genislik: 10, hiza: 'orta' }, { baslik: 'En çok', genislik: 10, hiza: 'orta' }, { baslik: 'Ölçülen', genislik: 11, hiza: 'orta' }, { baslik: 'Ölçü aleti', genislik: 18 }, { baslik: 'Sonuç', genislik: bos ? 19 : 13 }],
    satirlar: g.olcumler.map((o) => [{ deger: o.ad, kalin: true }, o.istenen, o.alt, o.ust, { deger: o.olculen, hiza: 'orta', kalin: true }, { deger: o.alet, ...(o.aletUyarisi ? { ton: 'uyari' as const } : {}) }, yanit(o.yanit)]),
  });
  if (g.islemler.length > 0) olculer.push({
    tur: 'izgara', enAz: satirH, aralik: 1.2, boya: 2, sutunlar: [0, 1].flatMap(() => [{ baslik: 'İşlem', genislik: metinEn }, { baslik: 'Sonuç', genislik: sonucEn }]),
    satirlar: parcala(g.islemler, 2).map(([a, b]) => [{ deger: a!.ad }, yanit(a!.yanit), ...(b ? [{ deger: b.ad }, yanit(b.yanit)] : [{}, {}])]),
  });
  if (g.seriler.length > 0) olculer.push({
    tur: 'izgara', altBaslik: 'Seri numaraları', aralik: 1.2, enAz: satirH, boya: 1, sutunlar: Array.from({ length: SERI_SUTUNU }, () => ({ genislik: 1 })),
    satirlar: parcala(g.seriler, SERI_SUTUNU).map((l) => Array.from({ length: SERI_SUTUNU }, (_, j): IzgaraHucresi => { const x = l[j]; return x ? { deger: x.hatali ? `${x.no} (hatalı)` : x.no, ...(x.hatali ? { ton: 'degil' as const } : {}) } : {}; })),
  });

  const sekil = (t: string): IzgaraHucresi => (bos ? { kutular: [{ ad: 'Sertifika' }, { ad: 'Cihaz' }] } : { deger: v(t) });
  const sahte: Izgara[] = [];
  const kimya = g.sahte?.kimya ?? null;
  if (kimya) {
    const e = kimya.elementler;
    const satir = (ad: string, al: (x: Element) => string, sinanan: boolean): IzgaraHucresi[] => [{ deger: ad, kalin: true }, ...e.map((x): IzgaraHucresi => (
      { deger: al(x), hiza: 'orta', ...(sinanan && olcumSinirSonucu({ alt: x.alt, ust: x.ust, olculen: al(x) }) === 'uygun_degil' ? { ton: 'degil' as const } : {}) }))];
    sahte.push({ tur: 'izgara', enAz: satirH, boya: 1, sutunlar: [{ baslik: 'Kimyasal bileşim (%)', genislik: 20 }, ...e.map((x) => ({ baslik: x.ad, genislik: 9, hiza: 'orta' as const }))],
      satirlar: [satir('En az', (x) => x.alt, false), satir('En çok', (x) => x.ust, false), satir('Sertifika', (x) => x.sertifika, !kimya.olcumlu), ...(kimya.olcumlu || bos ? [satir('Ölçülen', (x) => x.olculen, true)] : [])] });
  }
  if (g.sahte) sahte.push({
    tur: 'izgara', aralik: 1.2, enAz: satirH,
    sutunlar: [{ baslik: 'Kontrol', genislik: 20 }, { baslik: 'En az', genislik: 10, hiza: 'orta' }, { baslik: 'En çok', genislik: 10, hiza: 'orta' }, { baslik: 'Ölçülen', genislik: 11, hiza: 'orta' }, { baslik: 'Doğrulama şekli', genislik: 30 }, { baslik: 'Sonuç', genislik: bos ? 19 : 13 }],
    satirlar: [
      ...(kimya ? [[{ deger: 'Kimyasal bileşim', kalin: true }, { deger: 'yukarıdaki tablo', genis: 3, ton: 'soluk' as const, hiza: 'orta' as const }, sekil(kimya.sekil), yanit(kimya.yanit)]] : []),
      ...g.sahte.tekler.map((t): IzgaraHucresi[] => [{ deger: t.ad, kalin: true }, { deger: t.alt }, { deger: t.ust }, { deger: t.olculen, hiza: 'orta', kalin: true }, t.istenmez ? {} : sekil(t.sekil), t.istenmez ? { deger: 'İstenmiyor', ton: 'soluk' } : yanit(t.yanit)]),
    ],
  });

  const s = g.sonuc;
  const imza = (ad: string, tarih: string): string => v([ad, tarih].filter((x) => x !== '').join(' · '));
  const sonuc: Izgara[] = [
    { tur: 'izgara', sutunlar: DORT, enAz: bos ? 8 : 7.4, birlikte: true, arkaya: bos && g.sahte === null && g.olcumler.length > 0, satirlar: [
      [{ etiket: 'Karar', genis: 3, kutular: Object.values(SONUC_ADI).map((ad) => ({ ad, secili: ad === s.secili })) }, { etiket: 'Uygunsuzluk no', deger: v(s.ncrNo) }],
      [...s.adetler.map((x) => ({ etiket: x.ad, deger: v(x.deger) })), { etiket: 'Tarih', deger: v(s.tarih) }],
      ...(bos ? [] : parcala(s.notlar, 2).map((l) => l.map((n) => ({ etiket: n.ad, deger: n.deger, kalin: false, genis: 4 / l.length })))),
    ] },
    ...(bos ? [{ tur: 'izgara' as const, aralik: 0, enAz: 32, birlikte: true, sutunlar: [{ genislik: 1 }, { genislik: 1 }], satirlar: [s.notlar.map((n) => ({ etiket: n.ad }))] }] : []),
    { tur: 'izgara', aralik: 1.2, enAz: bos ? 20 : 11, sutunlar: Array.from({ length: bos ? 2 : 3 }, () => ({ genislik: 1 })), satirlar: [[
      { etiket: 'GKK yapan', deger: imza(s.yapan, s.tarih), dip: bos ? 'Ad, imza' : 'İmza' },
      ...(bos ? [] : [{ etiket: 'Kararı veren', deger: imza(s.kararVeren, s.kararTarihi) }]),
      { etiket: 'Onaylayan', dip: 'Ad, imza, tarih' },
    ]] },
  ];
  const alt: IzgaraliKagit['alt'] = [
    ...bolumlu('Gelen malzeme', kunye),
    ...bolumlu('Belge ve gözle kontrol', kontroller, bos ? GKK_BOS_NOTU : g.sablonAdi),
    ...(g.kontrolYok ? [{ tur: 'not' as const, metin: 'Bu kayıtta kontrol maddeleri saklanmamış.' }] : []),
    ...bolumlu('Ölçümler', olculer, g.plan),
    ...bolumlu('Sahte parça kontrolü', sahte.map((b, i) => (i === 0 ? { ...b, arkaya: bos } : b)), g.sahte?.ek),
    ...bolumlu('Sonuç', sonuc),
    ...(bos ? [{ tur: 'not' as const, metin: GKK_BOS_NOTU }] : []),
  ];
  return {
    belgeAdi: `${GKK_FORMU_BASLIGI} ${g.gkkNo && g.gkkNo !== GKK_NO_BOS ? g.gkkNo : g.malKabul || g.form}`, baslik: GKK_FORMU_BASLIGI, bant, logo,
    kunye: [['GKK no', g.gkkNo || ' '], ['Mal kabul', g.malKabul || ' '], ['Form', g.form]],
    giris: [], sutunlar: [], satirlar: [], toplamEtiketSutunu: 0, toplamlar: [], alt, devamAlt: 'Devamı sonraki sayfada',
  };
}

const formAdi = (s: { kod: string; rev: string } | undefined): string => (s ? `${s.kod} rev ${s.rev}` : '—');

// Kontrolün doldurulmamış hâli: şablonun maddeleri, kartın ölçüleri ve işlemleri; kalanı elle yazılacak boş satırlardır.
function bosKontrol(s: GkkSablonu | undefined, sahteIstenir: boolean, kunye: readonly GkkKunyeGrubu[], kart: { olculer: readonly { ad: string; deger: string }[]; islemler: readonly string[]; standart: string; sertifikaNo: string }) {
  const bosluk = '........................';
  // Kaydın künyesi türün boş künyesinden uzunsa ölçü satırı o kadar azalır: tek satır arka yüze düşmesin.
  const uzayan = Math.max(0, kunyeSatiri(kunye) - kunyeSatiri(gkkBosKunyesi()));
  const bosYer = Math.max(EN_AZ_OLCUM, (s?.gkk.islem || s?.gkk.seri ? 8 : 12) - Math.ceil((uzayan * BOS_KUNYE_MM) / BOS_SATIR_MM));
  const satirSayisi = Math.max(bosYer, kart.olculer.length + ELLE_OLCUM);
  const tek = (ad: string): Tek => ({ ad, alt: '', ust: '', olculen: '', sekil: '', yanit: undefined, istenmez: false });
  return {
    maddeler: (s ? gkkIskeleti(s.dsl) : []).map((b) => ({ baslik: b.baslik, liste: b.liste.map((metin) => ({ metin, yanit: undefined })), alanlar: b.alanlar.map((x) => ({ ad: x.etiket, deger: '' })) })),
    kontrolYok: false,
    plan: 'Muayene seviyesi ........  AQL ........  Ölçülen adet ........',
    olcumler: s?.gkk.olcu ? Array.from({ length: satirSayisi }, (_, i): Olcum => ({ ad: kart.olculer[i]?.ad ?? '', istenen: kart.olculer[i]?.deger ?? '', alt: '', ust: '', olculen: '', alet: '', aletUyarisi: false, yanit: undefined })) : [],
    islemler: s?.gkk.islem ? Array.from({ length: Math.max(BOS_ISLEM, kart.islemler.length) }, (_, i) => ({ ad: kart.islemler[i] ?? '', yanit: undefined })) : [],
    seriler: s?.gkk.seri ? Array.from({ length: BOS_SERI }, () => ({ no: '', hatali: false })) : [],
    sahte: sahteIstenir ? {
      ek: `Standart ${kart.standart || bosluk}  Sertifika no ${kart.sertifikaNo || bosluk}`,
      kimya: { elementler: BOS_ELEMENTLER.map((ad) => ({ ad, alt: '', ust: '', sertifika: '', olculen: '' })), olcumlu: true, sekil: '', yanit: undefined }, tekler: [tek('Sertlik'), tek('İletkenlik')],
    } : null,
  };
}
const bosSonuc = (birim: string | null, gelen: string): GkkKagidi['sonuc'] => {
  const b = miktarBasliklari(birim);
  return {
    secili: null, ncrNo: '', adetler: [{ ad: b.gelen, deger: gelen }, { ad: b.uygun, deger: '' }, { ad: b.uygunsuz, deger: '' }], notlar: [{ ad: 'Gerekçe / şart', deger: '' }, { ad: 'Notlar', deger: '' }],
    yapan: '', tarih: '', kararVeren: '', kararTarihi: '',
  };
};

function doluSahte(d: KmGkkDogrulama, sertifikaNo: string | null): NonNullable<GkkKagidi['sahte']> {
  const tek = (ad: string, t: KmGkkDogrulama['sertlik']): Tek => ({
    ad: t?.birim ? `${ad} (${t.birim})` : ad, alt: t?.alt ?? '', ust: t?.ust ?? '', olculen: t?.olculen ?? '', sekil: t?.sekil ?? '', yanit: t?.sonuc, istenmez: t === null,
  });
  return {
    ek: [d.kimya?.standart, sertifikaNo && `sertifika ${sertifikaNo}`].filter(Boolean).join(' · '),
    kimya: d.kimya ? {
      elementler: d.kimya.elementler.map((e) => ({ ad: e.ad, alt: e.alt ?? '', ust: e.ust ?? '', sertifika: e.sertifika ?? '', olculen: e.olculen ?? '' })),
      olcumlu: d.kimya.elementler.some((e) => e.olculen !== null), sekil: d.kimya.sekil ?? '', yanit: d.kimya.sonuc,
    } : null,
    tekler: [tek('Sertlik', d.sertlik), tek('İletkenlik', d.iletkenlik)],
  };
}
const doluKontrol = (k: KmGkkKontrolu | null, sertifikaNo: string | null) => ({
  maddeler: (k?.bolumler ?? []).map((b) => ({ baslik: b.baslik, liste: b.maddeler.map((m) => ({ metin: m.metin, yanit: m.sonuc })), alanlar: b.alanlar.map((a) => ({ ad: a.etiket, deger: a.deger })) })),
  kontrolYok: k === null,
  plan: k?.numunePlani ? numunePlaniMetni(k.numunePlani) : '',
  olcumler: (k?.olcumler ?? []).map((o): Olcum => {
    const uyari = o.alet ? KALIBRASYON_UYARISI[o.alet.kalibrasyon] : null;
    return { ad: o.ad, istenen: o.istenen ?? '', alt: o.alt ?? '', ust: o.ust ?? '', olculen: o.olculen ?? '', alet: o.alet ? `${aletAdi(o.alet)}${uyari === null ? '' : ` (${uyari.toLocaleLowerCase('tr')})`}` : '', aletUyarisi: uyari !== null, yanit: o.sonuc };
  }),
  islemler: (k?.islemler ?? []).map((i) => ({ ad: i.ad, yanit: i.sonuc })),
  seriler: k?.seriler ?? [],
  sahte: k?.dogrulama ? doluSahte(k.dogrulama, sertifikaNo) : null,
});

const KARAR_ADI = { kabul: 'Kabul', sartli_kabul: 'Şartlı kabul', red: 'Ret' } as const;
function doluSonuc({ kayit: k }: KmGirisCevabi): GkkKagidi['sonuc'] {
  const s = gkkSonucu(k), b = miktarBasliklari(k.birim), iade = k.iade === true;
  const miktar = (m: string | null): string => { const x = gkkMiktarMetni(m); return x === null ? '' : `${x} ${k.birim ?? ''}`.trim(); };
  const karar = k.karar === null ? (s === null && k.hataliMiktar !== null ? 'Karar bekliyor' : null) : k.iadeKarari?.ozet ?? KARAR_ADI[k.karar];
  return {
    secili: s === null ? null : SONUC_ADI[s], ncrNo: k.ncrNo ?? '',
    adetler: [{ ad: b.gelen, deger: miktar(k.miktar) }, { ad: iade ? 'İlk kontrolde sağlam' : b.uygun, deger: miktar(k.kabulMiktar) }, { ad: iade ? 'İlk kontrolde hatalı' : b.uygunsuz, deger: miktar(k.hataliMiktar) }],
    notlar: [{ ad: 'Hatalının kararı', deger: karar }, { ad: k.karar === null ? 'Not' : k.karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe', deger: k.not }].flatMap((n) => (n.deger ? [{ ad: n.ad, deger: n.deger }] : [])),
    yapan: k.gkkKisiAd ?? '', tarih: belgeTarihi(k.gkkZaman), kararVeren: k.kararKisiAd ?? '', kararTarihi: belgeTarihi(k.kararZaman),
  };
}

// Mal kabul satırının formu. bos: künye kayıttan hazır gelir, kontroller elle doldurulur; değilse kayıttaki kontrol basılır.
export function gkkFormuKagidi(c: KmGirisCevabi, sablon: GkkSablonu | undefined, bos: boolean, bant: FormBandi, logo: BelgeLogosu | null): IzgaraliKagit {
  const { kayit: k, ayrinti: a } = c;
  const kunye = [...gkkKunyesi(c), gkkTalepVeKart(c)];
  const ust = { bos, malKabul: `${k.malKabulNo} · ${belgeTarihi(k.zaman)}`, kunye };
  if (!bos) {
    const s = a.kontrol?.sablon;
    return kagit({ ...ust, gkkNo: k.gkkNo ?? '', form: formAdi(s), sablonAdi: s?.ad ?? '', ...doluKontrol(a.kontrol, a.sertifikaNo), sonuc: doluSonuc(c) }, bant, logo);
  }
  return kagit({
    ...ust, gkkNo: GKK_NO_BOS, form: formAdi(sablon), sablonAdi: '',
    ...bosKontrol(sablon, k.gkkTuru === 'hammadde', kunye, { olculer: a.olculer, islemler: a.islemler, standart: a.standartlar.join(', '), sertifikaNo: a.sertifikaNo ?? '' }),
    sonuc: bosSonuc(k.birim, `${gkkMiktarMetni(k.miktar) ?? ''} ${k.birim ?? ''}`.trim()),
  }, bant, logo);
}

// Kayıtsız boş form (Formlar): içinde hiçbir kaydın verisi yoktur.
export function gkkBosFormKagidi(sablon: GkkSablonu, bant: FormBandi, logo: BelgeLogosu | null): IzgaraliKagit {
  return kagit({
    bos: true, gkkNo: '', malKabul: '', form: formAdi(sablon), sablonAdi: '', kunye: gkkBosKunyesi(),
    ...bosKontrol(sablon, sablon.gkk.turler.includes('hammadde'), [], { olculer: [], islemler: [], standart: '', sertifikaNo: '' }), sonuc: bosSonuc(null, ''),
  }, bant, logo);
}
