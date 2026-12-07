import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString } from 'pdf-lib';
import type { PpapDosyaCevabi, PpapIcerik, PpapOgesi, PpapPaketOzeti } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { csvHucresi, type Sutun } from '../../../../ortak/arayuz/index.ts';
import {
  EklenemeyenPdf, bolumluBelgePdf, type BelgeBolumu, type BelgeLogosu, type BelgeParcasi, type BolumluBelge, type YaziTipleri,
} from '../../../../ortak/pdf/index.ts';
import { asamaAdi } from '../../studyo/kontrol-plani.ts';
import type { KmKontrolAsamasi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { yeterlilikKur } from '../../studyo/yeterlilik.ts';
import { YOK, trd, zamanKisa } from '../bicim.ts';
import {
  AKIS_SUTUNLARI, ALET_SUTUNLARI, BALON_SUTUNLARI, DEGISIKLIK_SUTUNLARI, MALZEME_SUTUNLARI, MSA_SUTUNLARI, NUMUNE_SUTUNLARI, PFMEA_SUTUNLARI,
  YETERLILIK_SUTUNLARI, baglamaMetni,
} from './OgeIcerigi.tsx';
import {
  DURUM_ADI, GEREK_ADI, NEDEN_ADI, PSW_ADI, agirlikMetni, boyutMetni, kisiUnvanMetni, olcumSonucMetni, sinirMetni,
} from './ppap-kurallari.ts';

// 4206 D3c-2: PPAP paketinin PDF'i paketin donmuş içeriğinden istemcide üretilir (KURGU 2.3-2.5, 2.8, 21). Sıra: kapak, içindekiler,
// PSW, gönderilecek öğeler numara sırasıyla (eksik öğenin yerine EKSİK sayfası), öğe eklerinin sayfaları. Seviye kuralı öğenin `gerek`
// alanından okunur (sunucunun GEREK_TABLOSU'nu paket dondurmuştur): müşteri kopyasına yalnız "gönder" girer; iç kopya hepsini alır ve
// filigranlıdır. Paket içeriği gevşektir (eski biçim, eksik alan): öğe başına çizim korunur, okunamayan öğe yerine not yazılır.
// Tablolar ekrandaki sütunların CSV değerleridir (ekranla aynı sütunlar, aynı metin).

export interface PpapPaketIcerigi { bicim?: unknown; dosya?: unknown; ogeler?: unknown }
export interface PpapPdfGirdisi {
  dosyaId: number;
  paketNo: number;
  // Paketin hazırlayanı ve elektronik onayı (4206 D4, karar 11): PSW kutularına ve onay tablosuna basılır.
  paket: Pick<PpapPaketOzeti, 'hazirlama' | 'hazirlayanAd' | 'hazirlayanUnvan' | 'onaylayanAd' | 'onaylayanUnvan' | 'onaylandi'>;
  icerik: PpapPaketIcerigi;
  icKopya: boolean;
  // Kurum logosu (Sistem Ayarları); yoksa ortak başlık boş logo kutusu çizer.
  logo?: BelgeLogosu | null;
  // Paket ekinin baytları (paket anahtarından); okunamazsa hata atar, yerine not yazılır.
  ek: (oge: number, ozet: string) => Promise<Uint8Array>;
}

const PSW_OGESI = 18;

// Kurum logosu veri adresinden (data:image/...;base64): yalnız PNG ve JPEG gömülür; WebP ya da bozuk adres null.
export function logoBelgesi(adres: string | null | undefined): BelgeLogosu | null {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(adres ?? '');
  if (m === null) return null;
  try {
    return { tur: m[1] === 'png' ? 'png' : 'jpg', veri: Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)) };
  } catch {
    return null;
  }
}

// Müşteri kopyasında EKSİK sayfası olacak öğe sayısı (PDF üretmeden önce kullanıcıya söylenir); içerik okunamazsa null.
export function eksikOgeSayisi(icerik: PpapPaketIcerigi): number | null {
  const c = paketDosyasi(icerik);
  return c === null ? null : c.ogeler.filter((o) => o.oge !== PSW_OGESI && pdfOgeKipi(o, false) === 'eksik').length;
}
export type PdfOgeKipi = 'icerik' | 'eksik' | 'gerekmez' | 'sakla' | 'musteri';
// Öğe PDF'te nasıl yer alır: gerekmez her kopyada gerekçesiyle içindekilerde; sakla ve belirlenmemiş (seviye 4) müşteri kopyasına
// girmez; giren öğe tamam değilse EKSİK sayfası olur (PPAP-4 hazırlık sayacıyla aynı kural: tamam ve gerekmez hazırdır).
export function pdfOgeKipi(o: Pick<PpapOgesi, 'gerek' | 'durum'>, icKopya: boolean): PdfOgeKipi {
  if (o.durum === 'gerekmez') return 'gerekmez';
  if (!icKopya && o.gerek !== 'gonder') return o.gerek === 'musteri' ? 'musteri' : 'sakla';
  return o.durum === 'tamam' ? 'icerik' : 'eksik';
}
const KIP_METNI: Readonly<Record<PdfOgeKipi, string>> = {
  icerik: 'Pakette', eksik: 'EKSİK', gerekmez: 'Gerekmez', sakla: 'Atölyede saklanır, istenince gösterilir', musteri: 'Müşteri belirlemedi',
};

const metin = (d: unknown): string => (d === null || d === undefined || d === '' ? YOK : String(d));
export function tablo<S>(sutunlar: readonly Sutun<S>[], satirlar: readonly S[], bos: string): BelgeBolumu {
  const alinan = sutunlar.filter((s) => s.csv !== false && s.baslik !== '');
  if (satirlar.length === 0) return { tur: 'paragraf', metin: bos };
  return { tur: 'tablo', sutunlar: alinan.map((s) => ({ baslik: s.baslik })), satirlar: satirlar.map((r) => alinan.map((s) => metin(csvHucresi(s, r)))) };
}
const not = (m: string): BelgeBolumu => ({ tur: 'paragraf', metin: m });
type IcerikOf<T extends PpapIcerik['tur']> = Extract<PpapIcerik, { tur: T }>;
type Yayin = IcerikOf<'kontrol-plani'>['yayinlar'][number];
type Olcum = IcerikOf<'boyutsal'>['olcumler'][number];

// Öğe içeriğinin bölümleri; yatay sayfa geniş tablolu öğelerde (6 PFMEA, 9 boyutsal sonuçlar, 11 Cpk).
export function ogeBolumleri(i: PpapIcerik): { yon: 'dikey' | 'yatay'; bolumler: BelgeBolumu[] } {
  switch (i.tur) {
    case 'resim': return { yon: 'dikey', bolumler: [not(`Resim Rev ${metin(i.revizyon)} · ${String(i.balonlar.length)} balon`), tablo(BALON_SUTUNLARI, i.balonlar, 'Bu resimde balon yok.')] };
    case 'msa': return { yon: 'dikey', bolumler: [tablo(MSA_SUTUNLARI, i.calismalar, 'Bu resimde MSA çalışması yok.')] };
    case 'numune': return { yon: 'dikey', bolumler: [tablo(NUMUNE_SUTUNLARI, i.numuneler, 'Bu resmin balonları için istenmiş numune yok.')] };
    case 'yeterlilik': return { yon: 'yatay', bolumler: [tablo(YETERLILIK_SUTUNLARI, yeterlilikKur({ balonlar: i.balonlar }, i.olcumler, i.esikler), 'Bu resimde balon yok.')] };
    case 'degisiklik':
      if (!i.bagli) return { yon: 'dikey', bolumler: [not('Değişiklik kaynağı bağlı değil; kayıtlar okunamadı.')] };
      if (i.toplam === 0) return { yon: 'dikey', bolumler: [not('Bu parçaya bağlı değişiklik kaydı yok.')] };
      if (i.kayitlar === undefined) return { yon: 'dikey', bolumler: [not(`${String(i.toplam)} değişiklik kaydı.`)] };
      return { yon: 'dikey', bolumler: [
        not(`Parça kartına bağlı değişiklikler: emirler her durumda, talepler açıkken.${i.toplam > i.kayitlar.length ? ` Son ${String(i.kayitlar.length)} (toplam ${String(i.toplam)}).` : ''}`),
        tablo(DEGISIKLIK_SUTUNLARI, i.kayitlar, ''),
      ] };
    case 'akis':
      if (!i.bagli) return { yon: 'dikey', bolumler: [not('Proses bağlı değil; rota okunamadı.')] };
      if (i.rotaRevizyonu === null) return { yon: 'dikey', bolumler: [not('Yürürlükte rota yok.')] };
      return { yon: 'dikey', bolumler: [not(`Rota Rev ${i.rotaRevizyonu} · ${String(i.adimlar.length)} operasyon`), tablo(AKIS_SUTUNLARI, i.adimlar, 'Rotada operasyon yok.')] };
    case 'pfmea':
      if (!i.bagli) return { yon: 'dikey', bolumler: [not('PFMEA bağlı değil; zincirler okunamadı.')] };
      if (i.pfmea === null) return { yon: 'dikey', bolumler: [not("Bu parçanın PFMEA'sı yok.")] };
      return { yon: 'yatay', bolumler: [
        not(`${i.pfmea.yayinliRevizyon === null ? 'Taslak' : `Yayında Rev ${String(i.pfmea.yayinliRevizyon)}`} · ${String(i.pfmea.zincirler.length)} zincir`),
        tablo(PFMEA_SUTUNLARI, i.pfmea.zincirler, "PFMEA'da zincir yok."),
      ] };
    case 'aparat':
      if (i.balonSayisi === 0) return { yon: 'dikey', bolumler: [not('Bu resimde balon yok.')] };
      return { yon: 'dikey', bolumler: [
        { tur: 'baslik', metin: 'Ölçü aletleri (balonlardan)' },
        tablo(ALET_SUTUNLARI, i.aletler, 'Hiçbir balona ölçü aleti yazılmamış.'),
        ...(i.aletsiz.length > 0 ? [not(`Aleti yazılmamış: ${String(i.aletsiz.length)} balon (no ${i.aletsiz.join(', ')})`)] : []),
        { tur: 'baslik', metin: 'Bağlama aparatı' },
        not(i.baglama === null ? 'Proses bağlama bilgisi yok.' : baglamaMetni(i.baglama)),
      ] };
    case 'malzeme':
      if (i.numuneSayisi === 0) return { yon: 'dikey', bolumler: [not('Pakete girecek numune yok.')] };
      return { yon: 'yatay', bolumler: [
        not(`Numunelerin emirlerine sarf edilen partiler. ${String(i.numuneSayisi)} numune, ${String(i.emirSayisi)} emir.`),
        tablo(MALZEME_SUTUNLARI, i.satirlar, 'Numunelerin emirlerine malzeme sarfı yok.'),
        ...(i.partisizSarf > 0 ? [not(`Partisi olmayan sarf: ${String(i.partisizSarf)} satır (listede yok).`)] : []),
      ] };
    case 'kontrol-plani': {
      const pakette = i.seciliRevizyon ?? i.yayinlar[0]?.revizyon ?? null;
      const sutunlar: Sutun<Yayin>[] = [
        { anahtar: 'rev', baslik: 'Yayın', hucre: (y) => `Rev ${String(y.revizyon)}` },
        { anahtar: 'cizim', baslik: 'Çizim rev', hucre: (y) => y.cizimRevizyonu ?? YOK },
        { anahtar: 'asama', baslik: 'Aşama', hucre: (y) => asamaAdi(y.asama as KmKontrolAsamasi | null) },
        { anahtar: 'tarih', baslik: 'Yayın tarihi', hucre: (y) => trd(y.yayin) },
        { anahtar: 'paket', baslik: 'Pakette', hucre: (y) => (y.revizyon !== pakette ? '' : i.seciliRevizyon === null ? 'Son yayın (seçilmedi)' : 'Pakete girecek') },
      ];
      return { yon: 'dikey', bolumler: [tablo(sutunlar, i.yayinlar, 'Yayınlanmış kontrol planı yok.')] };
    }
    case 'boyutsal': {
      const emir = new Map(i.numuneler.map((n) => [n.id, n.emirNo]));
      const sutunlar: Sutun<Olcum>[] = [
        { anahtar: 'numune', baslik: 'Numune', hucre: (o) => emir.get(o.numuneId) ?? `#${String(o.numuneId)}` },
        { anahtar: 'balon', baslik: 'Balon', hucre: (o) => (o.balonNo === null ? YOK : String(o.balonNo)) },
        { anahtar: 'nominal', baslik: 'Ölçü', hucre: (o) => o.nominal ?? YOK },
        { anahtar: 'sinir', baslik: 'Tolerans', hucre: (o) => sinirMetni(o) },
        { anahtar: 'olculen', baslik: 'Ölçülen', hucre: (o) => olcumSonucMetni(o) },
        { anahtar: 'sonuc', baslik: 'Sonuç', hucre: (o) => (o.uygun ? 'Uygun' : 'Uygun değil') },
      ];
      if (i.secili.length === 0) return { yon: 'dikey', bolumler: [not('Pakete girecek numune seçilmedi.')] };
      return { yon: 'yatay', bolumler: [not(`${String(i.secili.length)} numune`), tablo(sutunlar, i.olcumler, 'Seçili numunelerde ölçüm yok.')] };
    }
    case 'ek': {
      type Ek = IcerikOf<'ek'>['ekler'][number];
      const sutunlar: Sutun<Ek>[] = [
        { anahtar: 'ad', baslik: 'Dosya', hucre: (e) => e.ad },
        { anahtar: 'boyut', baslik: 'Boyut', hucre: (e) => boyutMetni(e.boyut) },
        { anahtar: 'ekleyen', baslik: 'Ekleyen', hucre: (e) => e.ekleyenAd ?? YOK },
        { anahtar: 'zaman', baslik: 'Tarih', hucre: (e) => trd(e.zaman) },
      ];
      return { yon: 'dikey', bolumler: [tablo(sutunlar, i.ekler, 'Bu öğede ek yok.')] };
    }
    case 'yok': return { yon: 'dikey', bolumler: [] };
  }
}

const nesne = (x: unknown): Record<string, unknown> | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? x as Record<string, unknown> : null);
export const ogeYerImi = (o: { oge: number; ad: string }): string => `${String(o.oge)}. ${o.ad}`;

// Paketin dosya özeti ve öğe listesi; biçimi bozuksa null (PDF üretilmez, ekran söyler).
export function paketDosyasi(icerik: PpapPaketIcerigi): PpapDosyaCevabi | null {
  const d = nesne(icerik.dosya);
  if (d === null || nesne(d['dosya']) === null || !Array.isArray(d['ogeler'])) return null;
  return d as unknown as PpapDosyaCevabi;
}

// PDF'in parçaları. `sayfalar` yer imi adından sayfa numarasına (ikinci geçiş); verilmezse içindekilerde sayfa "—".
export async function ppapPdfModeli(g: PpapPdfGirdisi, sayfalar: ReadonlyMap<string, number> | null = null): Promise<BolumluBelge> {
  const c = paketDosyasi(g.icerik);
  if (c === null) throw new Error('Paket içeriği okunamadı (dosya özeti yok).');
  const d = c.dosya;
  const p = g.paket;
  const ogeler = [...c.ogeler].sort((a, b) => a.oge - b.oge);
  const icerikler = nesne(g.icerik.ogeler) ?? {};
  const kimlik = `PPAP-${String(d.id)}/P${String(g.paketNo)}`;
  const parca = [d.parcaKodu, d.parcaAdi].filter((x) => x !== null).join(' ') || YOK;
  const bilgiler = [
    { etiket: 'Parça', deger: parca }, { etiket: 'Revizyon', deger: metin(d.revizyon) }, { etiket: 'Sunum seviyesi', deger: String(d.seviye) },
    { etiket: 'Sunum nedeni', deger: NEDEN_ADI[d.neden] ?? metin(d.neden) }, { etiket: 'Paket', deger: `P${String(g.paketNo)}` },
    { etiket: 'Hazırlama', deger: zamanKisa(p.hazirlama) }, { etiket: 'Hazırlayan', deger: metin(kisiUnvanMetni(p.hazirlayanAd, p.hazirlayanUnvan)) },
    // D4'ten önce hazırlanan pakette PSW alanları yoktur: "—".
    { etiket: 'Müşteri', deger: metin(d.musteriAd) }, { etiket: 'Sipariş no', deger: metin(d.siparisNo) },
    { etiket: 'Parça ağırlığı', deger: metin(agirlikMetni(d.parcaAgirligiKg)) },
  ];
  // PSW'de hazırlayan ve onaylayan elektronik onaydır (ad, görev, zaman); kutular ıslak imza yeridir. Müşteri kutusu boş kalır.
  const onaylar: BelgeBolumu = { tur: 'tablo', sutunlar: [{ baslik: 'Rol' }, { baslik: 'Ad' }, { baslik: 'Görev' }, { baslik: 'Zaman' }, { baslik: 'Biçim' }], satirlar: [
    ['Hazırlayan', metin(p.hazirlayanAd), metin(p.hazirlayanUnvan), zamanKisa(p.hazirlama), p.hazirlayanAd ? 'Elektronik onay' : YOK],
    ['Onaylayan', metin(p.onaylayanAd), metin(p.onaylayanUnvan), zamanKisa(p.onaylandi), p.onaylandi ? 'Elektronik onay' : 'Onaylanmadı'],
  ] };
  const kutu = (rol: string, ad: string | null, zaman: string | null): string =>
    (ad ? `${rol} (ıslak imza)\n${ad}\nTarih: ${zamanKisa(zaman)}` : `${rol}\nAd, unvan:\nTarih:`);
  const sayfa = (ad: string): string => { const s = sayfalar?.get(ad); return s === undefined ? YOK : String(s); };
  const kipler = new Map(ogeler.map((o) => [o.oge, o.oge === PSW_OGESI ? 'icerik' as const : pdfOgeKipi(o, g.icKopya)]));
  const parcalar: BelgeParcasi[] = [
    { tur: 'belge', yerImi: 'Kapak', model: {
      baslik: 'PPAP Paketi', altBaslik: `${kimlik} · ${parca} · Rev ${metin(d.revizyon)}`, bilgiler,
      bolumler: [
        not(`Gönderilecek ${String(d.gonderilecek)} öğeden ${String(d.hazir)} hazır.`),
        ...(d.seviye === 5 ? [not('Seviye 5: bütün kayıtlar sahada incelenir; pakette yalnız PSW ve içindekiler vardır.')] : []),
        ...(g.icKopya ? [not('İç arşiv kopyası: müşteriye gönderilmez; saklanan öğeler de dahildir.')] : []),
      ],
    } },
    { tur: 'belge', yerImi: 'İçindekiler', model: { baslik: 'İçindekiler', bolumler: [{
      tur: 'tablo',
      sutunlar: [{ baslik: 'No', oran: 0.5 }, { baslik: 'Öğe', oran: 3 }, { baslik: 'Gereği', oran: 1.2 }, { baslik: 'Durum', oran: 2.2 }, { baslik: 'Sayfa', oran: 0.7, hiza: 'sag' }],
      satirlar: ogeler.map((o) => {
        const kip = kipler.get(o.oge)!;
        const durum = kip === 'gerekmez' && o.aciklama ? `Gerekmez: ${o.aciklama}` : kip === 'icerik' ? (o.durum === null ? 'Pakette' : DURUM_ADI[o.durum].metin) : KIP_METNI[kip];
        const yer = o.oge === PSW_OGESI ? sayfa('PSW') : kip === 'icerik' || kip === 'eksik' ? sayfa(ogeYerImi(o)) : YOK;
        return [String(o.oge), o.ad, GEREK_ADI[o.gerek] ?? metin(o.gerek), durum, yer];
      }),
    }] } },
    { tur: 'belge', yerImi: 'PSW', model: {
      baslik: 'Parça sunum garantisi (PSW)', bilgiler: [...bilgiler, { etiket: 'PSW durumu', deger: PSW_ADI[d.pswDurumu]?.metin ?? metin(d.pswDurumu) }],
      bolumler: [
        not('Firma beyanı: bu paketteki ölçüm ve test sonuçları müşteri çizimi ve şartnamesine göre üretilen numune parçalara aittir.'),
        { tur: 'baslik', metin: 'Onaylar' }, onaylar,
      ],
      imzalar: [kutu('Hazırlayan', p.hazirlayanAd, p.hazirlama), kutu('Onaylayan', p.onaylayanAd, p.onaylandi), kutu('Müşteri', null, null)],
    } },
  ];
  for (const o of ogeler) {
    const kip = kipler.get(o.oge)!;
    if (o.oge === PSW_OGESI || (kip !== 'icerik' && kip !== 'eksik')) continue;
    const yerImi = ogeYerImi(o);
    if (kip === 'eksik') {
      parcalar.push({ tur: 'belge', yerImi, model: { baslik: `${yerImi}: EKSİK`, bolumler: [
        not(`Bu öğe gönderilecek ama hazır değil (durum: ${o.durum === null ? 'bilinmiyor' : DURUM_ADI[o.durum].metin}). Paket gönderilmeden önce tamamlanmalı.`),
      ] } });
      continue;
    }
    const ham = icerikler[String(o.oge)];
    let govde: { yon: 'dikey' | 'yatay'; bolumler: BelgeBolumu[] };
    try {
      govde = ham === undefined ? { yon: 'dikey', bolumler: [] } : ogeBolumleri(ham as PpapIcerik);
    } catch {
      govde = { yon: 'dikey', bolumler: [not('Bu öğenin paketteki içeriği okunamadı (eski ya da eksik biçim).')] };
    }
    const ozet = o.ozet ? [not(o.ozet)] : [];
    const aciklama = o.aciklama ? [not(`Açıklama: ${o.aciklama}`)] : [];
    parcalar.push({ tur: 'belge', yerImi, model: { baslik: yerImi, yon: govde.yon, bolumler: [...ozet, ...govde.bolumler, ...aciklama] } });
    const ek = nesne(ham);
    if (ek?.['tur'] === 'ek' && Array.isArray(ek['ekler'])) {
      for (const e of ek['ekler'] as { ozet: string; ad: string; tur: string }[]) {
        const ad = `${String(o.oge)}. Ek: ${e.ad}`;
        try {
          const veri = await g.ek(o.oge, e.ozet);
          if (e.tur === 'pdf') parcalar.push({ tur: 'pdf', yerImi: ad, veri });
          else if (e.tur === 'png' || e.tur === 'jpeg' || e.tur === 'jpg') parcalar.push({ tur: 'resim', yerImi: ad, baslik: ad, resim: { tur: e.tur === 'png' ? 'png' : 'jpg', veri } });
          else parcalar.push({ tur: 'belge', yerImi: ad, model: { baslik: ad, bolumler: [not('Bu ek türü PDF\'e eklenmez; dosya ayrıca verilir.')] } });
        } catch {
          parcalar.push({ tur: 'belge', yerImi: ad, model: { baslik: ad, bolumler: [not('Ek okunamadı.')] } });
        }
      }
    }
  }
  return {
    baslik: `PPAP Paketi ${kimlik}`,
    kagitBasligi: { logo: g.logo ?? null, ad: 'PPAP Paketi', kimlik: [{ etiket: 'Paket', deger: kimlik }, { etiket: 'Parça', deger: `${parca} · Rev ${metin(d.revizyon)}` }] },
    altBilgi: `${kimlik} · ${zamanKisa(p.hazirlama)}`,
    filigran: g.icKopya ? 'İÇ KOPYA' : null,
    parcalar,
  };
}

// Üretilen PDF'in yer imlerinden sayfa numaraları (1'den). İçindekiler satır sayısı sabit olduğu için ikinci geçişte sayfalar kaymaz.
export async function yerImiSayfalari(veri: Uint8Array): Promise<Map<string, number>> {
  const pdf = await PDFDocument.load(veri, { updateMetadata: false });
  const sira = new Map(pdf.getPages().map((p, i) => [p.ref.toString(), i + 1]));
  const sonuc = new Map<string, number>();
  const kok = pdf.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  let im = kok?.get(PDFName.of('First'));
  for (let say = 0; im instanceof PDFRef && say < 10000; say++) {
    const d = pdf.context.lookup(im, PDFDict);
    const baslik = d.get(PDFName.of('Title'));
    const hedef = d.lookupMaybe(PDFName.of('Dest'), PDFArray)?.get(0);
    const ad = baslik instanceof PDFHexString || baslik instanceof PDFString ? baslik.decodeText() : null;
    if (ad !== null && hedef instanceof PDFRef) sonuc.set(ad, sira.get(hedef.toString()) ?? 0);
    im = d.get(PDFName.of('Next'));
  }
  return sonuc;
}

// İki geçiş: önce sayfalar bulunur, sonra içindekiler numarayla çizilir. Okunamayan (şifreli, bozuk) ek PDF'in yerine not konur.
export async function ppapPdf(g: PpapPdfGirdisi, yaziTipleri?: YaziTipleri | 'yerlesik'): Promise<Uint8Array> {
  const okunamayan = new Set<string>();
  const uret = async (sayfalar: ReadonlyMap<string, number> | null): Promise<Uint8Array> => {
    for (;;) {
      const model = await ppapPdfModeli(g, sayfalar);
      model.parcalar = model.parcalar.map((p) => (p.tur === 'pdf' && okunamayan.has(p.yerImi)
        ? { tur: 'belge', yerImi: p.yerImi, model: { baslik: p.yerImi, bolumler: [not('Ek PDF eklenemedi (şifreli ya da bozuk); dosya ayrıca verilir.')] } }
        : p));
      try {
        return await bolumluBelgePdf(model, yaziTipleri);
      } catch (h) {
        if (!(h instanceof EklenemeyenPdf) || okunamayan.has(h.yerImi)) throw h;
        okunamayan.add(h.yerImi);
      }
    }
  };
  return uret(await yerImiSayfalari(await uret(null)));
}
