import { cokluAyir, puanOrtalamasi } from '#paylasilan/sozlesme/formlar-olcum.ts';
import { kurallariUygula } from '#paylasilan/sozlesme/formlar-kural.ts';
import { baslangicSatirlari, hucreAnahtari, izgaraSatirlari, izgaraSutunPaylari } from '#paylasilan/sozlesme/formlar-izgara.ts';
import { KAYIT_TURLERI } from '#paylasilan/kayit-aramasi.ts';
import type { KayitCevabi, Oge, OgeCevabi, SablonIcerigi } from '#paylasilan/sozlesme/formlar.ts';
import { belgePdf, pdfDosyaAdi, pdfIndir, type BelgeBolumu, type BelgeLogosu, type BelgeModeli } from '../../ortak/pdf/index.ts';
import { ikiliOku } from '../../ortak/veri/dosya-aktarimi.ts';
import { resmiCiz } from '../../ortak/veri/foto-hazirla.ts';
import { boyMetni, ekYolu } from './ekler.ts';
import { GIZLILIK_ADI, KAYIT_DURUMU, hesapMetni, kosulMetni, ogeNumaralari, tarihMetni, yinelenenBasliklar, zamanMetni } from './gorunum.ts';

// 4016-4: doldurulan formun kâğıdı. Başlık tablosu (logo, form adı, doküman no, rev, rev tarihi, sayfa) her sayfada; öğeler
// ekrandaki sırayla numaralı; altta hazırlayan ve onaylayan imza kutuları. Onaylanmamış kayıtta durum bilgi satırında yazar.

const BOS = '—';
const MADDE_ADI = { uygun: 'Uygun', 'uygun-degil': 'Uygun değil', ud: 'UD' } as const;

function alanDegeri(oge: Extract<Oge, { tur: 'alan' }>, c: OgeCevabi | undefined): string {
  const d = c !== undefined && 'deger' in c ? c.deger : null;
  if (d === null || d.trim() === '') return BOS;
  switch (oge.tip) {
    case 'evet-hayir': return d === 'evet' ? 'Evet' : d === 'hayir' ? 'Hayır' : d;
    case 'coklu': return cokluAyir(d).join(', ') || BOS;
    case 'tarih': return tarihMetni(d);
    case 'sayi': return oge.birim ? `${d} ${oge.birim}` : d;
    case 'metin': case 'cok-satir': case 'saat': case 'secim': return d;
  }
}

// 4102: imza kutuları kâğıtta elle imzalanır; her rol bir sütun, altında ad ve imza satırı.
function imzaKutulari(oge: Extract<Oge, { tur: 'imza-kutulari' }>): BelgeBolumu[] {
  return [{ tur: 'baslik', metin: oge.baslik }, {
    tur: 'tablo', sutunlar: oge.roller.map((r) => ({ baslik: r })),
    satirlar: [oge.roller.map(() => 'Ad soyad:'), oge.roller.map(() => 'Tarih / imza:')],
  }];
}

function izgaraBolumleri(oge: Extract<Oge, { tur: 'izgara' }>, hucreler: Readonly<Record<string, string>>): BelgeBolumu[] {
  return [{ tur: 'baslik', metin: oge.baslik }, {
    tur: 'izgara', paylar: izgaraSutunPaylari(oge),
    satirlar: izgaraSatirlari(oge).map((satir) => satir.map((h) => ({
      s: h.s, k: h.k, ss: h.ss, ks: h.ks, kalin: h.rol === 'baslik', metin: h.rol === 'doldur' ? (hucreler[hucreAnahtari(h.s, h.k)] ?? '') : (h.metin ?? ''),
    }))),
  }];
}

// Başlıktaki kimlik tablosu: gizlilik (varsa) en üstte, bölüm (varsa) sayfanın üstünde; sayfa satırını belge-pdf ekler.
function kimlikSatirlari(k: { gizlilik: SablonIcerigi['gizlilik']; kod: string; revNo: string | null; revTarihi: string | null; bolum: string | null }) {
  return [
    ...(k.gizlilik ? [{ etiket: 'Gizlilik', deger: GIZLILIK_ADI[k.gizlilik] }] : []),
    { etiket: 'Doküman no', deger: k.kod }, { etiket: 'Rev no', deger: k.revNo ?? BOS }, { etiket: 'Rev tarihi', deger: tarihMetni(k.revTarihi) },
    ...(k.bolum ? [{ etiket: 'Bölüm', deger: k.bolum }] : []),
  ];
}

// Forma eklenen fotoğrafların kâğıda basılacak küçük hâli, içerik özetiyle; okunamayan null.
export type EkResimleri = ReadonlyMap<string, BelgeLogosu | null>;

// Numara öğenin başlığının önüne "1. " ya da bölüm içinde "1.2. " olarak eklenir.
const onEk = (n: string | null): string => (n === null ? '' : `${n}. `);

function ogeBolumleri(oge: Oge, no: string, c: OgeCevabi | undefined, kayit: KayitCevabi, resimler: EkResimleri): BelgeBolumu[] {
  const baslik: BelgeBolumu = { tur: 'baslik', metin: `${no}${oge.baslik}` };
  switch (oge.tur) {
    case 'alan': return [{ tur: 'liste', satirlar: [{ etiket: `${no}${oge.baslik}`, deger: alanDegeri(oge, c) }] }];
    case 'bagli-alan': return [{ tur: 'liste', satirlar: [{ etiket: `${no}${oge.baslik}`, deger: c !== undefined && 'bagli' in c && c.bagli !== null ? c.bagli.ad : BOS }] }];
    case 'kontrol-maddeleri': {
      const m = c !== undefined && 'maddeler' in c ? c.maddeler : [];
      return [baslik, {
        tur: 'tablo',
        sutunlar: [{ baslik: 'Madde', oran: 4 }, { baslik: 'Sonuç', oran: 1.4 }, { baslik: 'Açıklama', oran: 3 }],
        satirlar: oge.maddeler.map((ad, i) => {
          const s = m[i];
          return [ad, s?.cevap ? MADDE_ADI[s.cevap] : BOS, s?.aciklama ?? ''];
        }),
      }];
    }
    case 'puan-tablosu': {
      const p = oge.olcutler.map((_, i) => (c !== undefined && 'puanlar' in c ? (c.puanlar[i] ?? null) : null));
      const ort = puanOrtalamasi(oge.olcutler.map((o) => o.agirlik), p);
      const ortMetni = ort === null ? BOS : String(ort).replace('.', ',');
      const esik = oge.esik === null || ort === null ? [] : [{ etiket: 'Eşik', deger: ort >= oge.esik ? `${String(oge.esik)} ve üstü` : `${String(oge.esik)} altında` }];
      return [baslik, {
        tur: 'tablo',
        sutunlar: [{ baslik: 'Ölçüt', oran: 4 }, { baslik: 'Ağırlık', oran: 1, hiza: 'sag' }, { baslik: `Puan (1-${String(oge.olcek)})`, oran: 1, hiza: 'sag' }],
        satirlar: oge.olcutler.map((o, i) => [o.ad, String(o.agirlik), p[i] === null || p[i] === undefined ? BOS : String(p[i])]),
        toplamlar: [{ etiket: 'Ağırlıklı ortalama', deger: ortMetni }, ...esik],
      }];
    }
    case 'tablo': {
      const satirlar = c !== undefined && 'satirlar' in c && c.satirlar.length > 0 ? c.satirlar : (oge.sabitSatirlar ?? []);
      const sonuclar = kayit.olcumSonuclari[oge.anahtar] ?? [];
      const olcum = oge.sutunlar.some((s) => s.tur === 'olculen') && oge.sutunlar.some((s) => s.tur === 'nominal');
      return [baslik, {
        tur: 'tablo',
        sutunlar: [...oge.sutunlar.map((s) => ({ baslik: s.ad })), ...(olcum ? [{ baslik: 'Sonuç' }] : [])],
        satirlar: satirlar.map((s, i) => [...oge.sutunlar.map((_, j) => s[j] ?? ''), ...(olcum ? [sonuclar[i] ?? BOS] : [])]),
      }];
    }
    case 'faaliyet-tablosu': {
      const f = c !== undefined && 'faaliyetler' in c ? c.faaliyetler : [];
      return [baslik, {
        tur: 'tablo',
        sutunlar: [{ baslik: 'Faaliyet', oran: 4 }, { baslik: 'Sorumlu', oran: 2 }, { baslik: 'Termin', oran: 1.3 }, { baslik: 'Durum', oran: 1 }],
        satirlar: f.map((x) => [x.faaliyet, x.sorumluAd ?? BOS, tarihMetni(x.termin), x.durum === 'tamam' ? 'Tamam' : 'Açık']),
      }];
    }
    case 'sabit-metin': return [{ tur: 'paragraf', metin: oge.metin }];
    case 'ek': {
      const ekler = kayit.ekler[oge.anahtar] ?? [];
      if (ekler.length === 0) return [{ tur: 'liste', satirlar: [{ etiket: `${no}${oge.baslik}`, deger: BOS }] }];
      const fotolar = ekler.filter((e) => e.tur !== 'pdf');
      const belgeler = ekler.filter((e) => e.tur === 'pdf');
      return [
        baslik,
        ...(fotolar.length > 0 ? [{ tur: 'resimler' as const, resimler: fotolar.map((e) => ({ ad: e.ad, resim: resimler.get(e.ozet) ?? null })) }] : []),
        ...(belgeler.length > 0 ? [{ tur: 'liste' as const, satirlar: belgeler.map((e) => ({ etiket: e.ad, deger: `PDF, ${boyMetni(e.boyut)}` })) }] : []),
      ];
    }
    case 'bolum-basligi': return [baslik];
    case 'imza-kutulari': return imzaKutulari(oge);
    case 'izgara': return izgaraBolumleri(oge, c !== undefined && 'hucreler' in c ? c.hucreler : {});
  }
}

// Ardışık tek satırlık öğeler (alan, bağlı alan, ek) tek listede birleşir; tablolar kendi başlığıyla gelir.
export function kayitBelgesi(kayit: KayitCevabi, logo: BelgeLogosu | null, resimler: EkResimleri = new Map()): BelgeModeli {
  const s = kayit.sablon;
  const bolumler: BelgeBolumu[] = [];
  const numaralar = ogeNumaralari(s.icerik.ogeler);
  const yinelenen = yinelenenBasliklar(s.icerik.ogeler);
  const { gizli } = kurallariUygula(s.icerik.ogeler, kayit.cevaplar);
  for (const [i, o] of s.icerik.ogeler.entries()) {
    if (gizli.has(o.anahtar)) continue;
    for (const b of ogeBolumleri(o, onEk(numaralar[i] ?? null), kayit.cevaplar[o.anahtar], kayit, resimler)) {
      if (b.tur === 'baslik' && yinelenen[i] === true && !gizli.has(s.icerik.ogeler[i - 1]?.anahtar ?? '')) continue;
      const onceki = bolumler.at(-1);
      if (b.tur === 'liste' && onceki?.tur === 'liste') onceki.satirlar.push(...b.satirlar);
      else bolumler.push(b);
    }
  }
  const imza = (ad: string, kisi: { ad: string } | null, zaman: string | null) => (kisi === null ? ad : `${ad}\n${kisi.ad}\n${zamanMetni(zaman)}`);
  return {
    baslik: `${s.ad} ${kayit.no}`,
    yon: s.yon,
    kagit: s.icerik.kagit,
    kagitBasligi: {
      logo, ad: s.ad,
      kimlik: kimlikSatirlari({ gizlilik: s.icerik.gizlilik, kod: s.kod, revNo: s.revNo, revTarihi: s.revTarihi, bolum: s.kategori }),
    },
    bilgiler: [
      { etiket: 'Kayıt no', deger: kayit.no },
      { etiket: 'Durum', deger: KAYIT_DURUMU[kayit.durum].ad },
      ...(kayit.baglam === null ? [] : [{ etiket: KAYIT_TURLERI[kayit.baglam.tur].ad, deger: kayit.baglam.ad }]),
    ],
    bolumler,
    imzalar: [imza('Hazırlayan', kayit.hazirlayan, kayit.olusturma), imza('Onaylayan', kayit.onaylayan, kayit.onayZamani)],
    altBilgi: `CORE MES · ${kayit.no}`,
  };
}

const VERI_ADRESI = /^data:image\/(png|jpeg|webp);base64,(.+)$/;
const ikili = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (h) => h.charCodeAt(0));

// Kurum logosu PNG, JPEG ya da WebP veri adresidir. PDF yalnız PNG ve JPEG gömer: WebP tarayıcıda PNG'ye çevrilir;
// çevrilemezse logo kutusu boş kalır, belge yine basılır.
export async function logoHazirla(veriAdresi: string | null): Promise<BelgeLogosu | null> {
  const m = veriAdresi === null ? null : VERI_ADRESI.exec(veriAdresi);
  if (m === null || veriAdresi === null) return null;
  if (m[1] === 'png') return { tur: 'png', veri: ikili(m[2] ?? '') };
  if (m[1] === 'jpeg') return { tur: 'jpg', veri: ikili(m[2] ?? '') };
  try {
    const resim = new Image();
    resim.src = veriAdresi;
    await resim.decode();
    const tuval = document.createElement('canvas');
    tuval.width = resim.naturalWidth;
    tuval.height = resim.naturalHeight;
    tuval.getContext('2d')?.drawImage(resim, 0, 0);
    const png = VERI_ADRESI.exec(tuval.toDataURL('image/png'));
    return png?.[1] === 'png' ? { tur: 'png', veri: ikili(png[2] ?? '') } : null;
  } catch {
    return null;
  }
}

// Kâğıtta 6 cm'lik kutuya basılan fotoğraf için yeterli uzun kenar; on fotoğraflı PDF e-postayla gidebilsin.
const KAGIT_KENARI = 1000;
export async function ekResimleri(kayit: KayitCevabi): Promise<EkResimleri> {
  const sonuc = new Map<string, BelgeLogosu | null>();
  for (const [oge, ekler] of Object.entries(kayit.ekler)) {
    for (const e of ekler) {
      if (e.tur === 'pdf' || sonuc.has(e.ozet)) continue;
      const resim = await ikiliOku(`${ekYolu(kayit.id, oge, e.ozet)}/dosya`)
        .then((veri) => resmiCiz(new Blob([new Uint8Array(veri)], { type: `image/${e.tur}` }), KAGIT_KENARI, 'image/jpeg', 0.8))
        .then(async (b): Promise<BelgeLogosu> => ({ tur: 'jpg', veri: await b.arrayBuffer() }))
        .catch(() => null);
      sonuc.set(e.ozet, resim);
    }
  }
  return sonuc;
}

// Dönen sayı okunamayan fotoğraflardır: PDF yine iner, kişiye söylenir.
export async function formPdfIndir(kayit: KayitCevabi, logoVeriAdresi: string | null): Promise<number> {
  const resimler = await ekResimleri(kayit);
  const veri = await belgePdf(kayitBelgesi(kayit, await logoHazirla(logoVeriAdresi), resimler));
  pdfIndir(veri, pdfDosyaAdi(`${kayit.sablon.kod} ${kayit.no}`));
  return [...resimler.values()].filter((r) => r === null).length;
}

// 4102-2: şablonun boş kâğıdı (PDF ön izleme). Doldurulacak yerler boş satırdır; tablo ve faaliyet tablosu birkaç boş satırla,
// kontrol maddeleri ve puan tablosu kendi satırlarıyla basılır. Yayınlanmamış şablonda bilgi satırı TASLAK der; bölüm ve gizlilik başlıkta.
export const BOS_SATIR = 5;
export interface SablonKagidi {
  ad: string; kod: string; yon: 'dikey' | 'yatay'; revNo: string | null; revTarihi: string | null; bolum: string | null; taslak: boolean;
  icerik: { ogeler: readonly Oge[]; gizlilik?: SablonIcerigi['gizlilik']; kagit?: SablonIcerigi['kagit'] };
}
const bosSatirlar = (n: number, sutun: number): string[][] => Array.from({ length: n }, () => Array.from({ length: sutun }, () => ''));
// Boş kâğıtta hiçbir öğe gizlenmez: ne zaman doldurulacağı ve nasıl hesaplanacağı yazıyla durur.
function kuralli(bolumler: BelgeBolumu[], oge: Oge, ogeler: readonly Oge[]): BelgeBolumu[] {
  const kosul = kosulMetni(oge, ogeler);
  const kural = [...(kosul === null ? [] : [`${kosul} doldurulur.`]), ...(oge.tur === 'alan' && oge.hesap != null ? [`Hesap: ${hesapMetni(oge.hesap, ogeler)}`] : [])].join(' ');
  if (kural === '') return bolumler;
  const ilk = bolumler[0];
  if (ilk?.tur === 'liste') return [{ ...ilk, satirlar: ilk.satirlar.map((s) => ({ ...s, not: [s.not, kural].filter(Boolean).join(' · ') })) }];
  return bolumler.toSpliced(ilk?.tur === 'baslik' ? 1 : 0, 0, { tur: 'paragraf', metin: kural });
}
function bosBolumler(oge: Oge, no: string): BelgeBolumu[] {
  const baslik: BelgeBolumu = { tur: 'baslik', metin: `${no}${oge.baslik}` };
  switch (oge.tur) {
    case 'alan': case 'bagli-alan': case 'ek': return [{ tur: 'liste', satirlar: [{ etiket: `${no}${oge.baslik}`, deger: '', not: oge.ipucu }] }];
    case 'kontrol-maddeleri':
      return [baslik, {
        tur: 'tablo',
        sutunlar: [{ baslik: 'Madde', oran: 4 }, { baslik: 'Uygun', oran: 1 }, { baslik: 'Uygun değil', oran: 1.2 }, ...(oge.udVar ? [{ baslik: 'UD', oran: 0.8 }] : []), { baslik: 'Açıklama', oran: 3 }],
        satirlar: oge.maddeler.map((m) => [m, '', '', ...(oge.udVar ? [''] : []), '']),
      }];
    case 'puan-tablosu':
      return [baslik, {
        tur: 'tablo',
        sutunlar: [{ baslik: 'Ölçüt', oran: 4 }, { baslik: 'Ağırlık', oran: 1, hiza: 'sag' }, { baslik: `Puan (1-${String(oge.olcek)})`, oran: 1, hiza: 'sag' }],
        satirlar: oge.olcutler.map((o) => [o.ad, String(o.agirlik), '']),
      }];
    case 'tablo': {
      const olcum = oge.sutunlar.some((s) => s.tur === 'olculen') && oge.sutunlar.some((s) => s.tur === 'nominal');
      const sutunlar = [...oge.sutunlar.map((s) => ({ baslik: s.ad })), ...(olcum ? [{ baslik: 'Sonuç' }] : [])];
      return [baslik, { tur: 'tablo', sutunlar, satirlar: oge.sabitSatirlar === undefined && oge.bosSatir === undefined
        ? bosSatirlar(Math.min(BOS_SATIR, oge.satirEnCok), sutunlar.length)
        : baslangicSatirlari(oge).map((s) => [...s, ...(olcum ? [''] : [])]) }];
    }
    case 'faaliyet-tablosu':
      return [baslik, {
        tur: 'tablo',
        sutunlar: [{ baslik: 'Faaliyet', oran: 4 }, { baslik: 'Sorumlu', oran: 2 }, { baslik: 'Termin', oran: 1.3 }, { baslik: 'Durum', oran: 1 }],
        satirlar: bosSatirlar(3, 4),
      }];
    case 'sabit-metin': return [{ tur: 'paragraf', metin: oge.metin }];
    case 'bolum-basligi': return [baslik];
    case 'imza-kutulari': return imzaKutulari(oge);
    case 'izgara': return izgaraBolumleri(oge, {});
  }
}

export function sablonBelgesi(s: SablonKagidi, logo: BelgeLogosu | null): BelgeModeli {
  const bolumler: BelgeBolumu[] = [];
  const numaralar = ogeNumaralari(s.icerik.ogeler);
  const yinelenen = yinelenenBasliklar(s.icerik.ogeler);
  for (const [i, o] of s.icerik.ogeler.entries()) {
    for (const b of kuralli(bosBolumler(o, onEk(numaralar[i] ?? null)), o, s.icerik.ogeler)) {
      if (b.tur === 'baslik' && yinelenen[i] === true) continue;
      const onceki = bolumler.at(-1);
      if (b.tur === 'liste' && onceki?.tur === 'liste') onceki.satirlar.push(...b.satirlar);
      else bolumler.push(b);
    }
  }
  return {
    baslik: s.ad,
    yon: s.yon,
    kagit: s.icerik.kagit,
    kagitBasligi: {
      logo, ad: s.ad,
      kimlik: kimlikSatirlari({ gizlilik: s.icerik.gizlilik, kod: s.kod, revNo: s.revNo, revTarihi: s.revTarihi, bolum: s.bolum }),
    },
    bilgiler: [
      ...(s.taslak ? [{ etiket: 'Durum', deger: 'TASLAK (yayınlanmadı)' }] : []),
    ],
    bolumler,
    imzalar: ['Hazırlayan', 'Onaylayan'],
    altBilgi: `CORE MES · ${s.kod}`,
  };
}

export async function sablonPdf(s: SablonKagidi, logoVeriAdresi: string | null): Promise<Uint8Array> {
  return belgePdf(sablonBelgesi(s, await logoHazirla(logoVeriAdresi)));
}
