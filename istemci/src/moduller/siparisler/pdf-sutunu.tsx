import type { SiparisAyrintisi, TeklifAyrintiCevabi, TeklifSurumuCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { takvimTermini } from '#paylasilan/teslim-takvimi.ts';
import { Dugme, type Sutun } from '../../ortak/arayuz/index.ts';
import type { LogoBekleyenBelge } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BEKLEYEN_HALI, eksikOzeti } from '../logo/disari.ts';
import { girdiMetni } from './gorunum.ts';
import { siparisOzeti } from './siparis-ozeti.ts';
import type { KagitKalemi, KagitVerisi } from './siparis-pdf.ts';

// Kullanıcı 20:56 (4423-D5): satış Siparişler, Teklifler ve RFQ tablolarında satır başına PDF. Şekil satın alma Siparişler'deki
// PDF sütunuyla aynıdır (4418-D6): "PDF" başlıklı, simge düğmeli, CSV'ye girmez. Satır seçimini (kayda gitme) tetiklemez.
// Sağa sabitlidir ve dardır (başlık menüsü yok, düğme simge boyunda): geniş ekranda yanındaki sütunları örtmez; kart kipinde de görünür.
export function pdfSutunu<S extends { id: number }>({ etiket, ipucu, ac, mesgul, var: vardir = () => true }: {
  etiket: (satir: S) => string;
  ipucu: string;
  ac: (satir: S) => void;
  // PDF'i hazırlanan satır; düğmesi meşgul görünür, ikinci basış yok sayılır.
  mesgul: number | null;
  var?: (satir: S) => boolean;
}): Sutun<S> {
  return {
    anahtar: 'pdf', baslik: 'PDF', kirilmaz: true, suzgecsiz: true, eylem: true, csv: false, sabit: 'sag', kartta: true,
    hucre: (s) => vardir(s) && (
      <Dugme
        className="tc-sp-pdf" simge="file" aria-label={etiket(s)} title={ipucu} aria-busy={mesgul === s.id || undefined}
        onClick={(o) => { o.stopPropagation(); if (mesgul !== s.id) ac(s); }}
      />
    ),
  };
}

// Kayıtlı siparişin basım kâğıdı: formdaki "PDF indir" ile aynı veri, kayıttan. Sipariş biriminde girilmiş kalem o birimle basılır;
// kalem termini siparişin termininden ayrıysa (ya da takvimliyse) yazılır. Fiyatı görmeyene kâğıtta tutar yoktur (fiyatGorur).
// `eksik`: siparişe girmemiş Logo satırlarının özeti (4763); kâğıt "EKSİK BELGE" ibaresi taşır.
export function kayittanKagit(s: SiparisAyrintisi, fiyatGorur: boolean, eksik: string | null = null): KagitVerisi {
  const kalemler: KagitKalemi[] = s.satirlar.map((m) => {
    const fiyat = m.siparisBirimi !== null ? m.siparisBirimi.birimFiyat : m.birimFiyat;
    const takvimli = takvimTermini(m.teslimTakvimi ?? []);
    return {
      kod: m.malzemeKodu, ad: m.malzemeAdi ?? m.malzemeKodu ?? `Kart ${String(m.malzemeNo)}`,
      miktar: girdiMetni(m.siparisBirimi?.miktar ?? m.miktar), birim: m.siparisBirimi?.ad ?? m.birim,
      birimFiyat: fiyat === null ? '' : girdiMetni(fiyat),
      termin: takvimli ?? (m.termin === null || m.termin === s.termin ? null : m.termin), aciklama: m.aciklama ?? '',
    };
  });
  const kdvOrani = girdiMetni(s.kdvOrani);
  return {
    no: s.no, firma: s.firmaAd ?? `Firma ${String(s.firmaId)}`, musteriSiparisNo: s.musteriSiparisNo ?? '', siparisTarihi: s.siparisTarihi,
    termin: s.termin ?? '', paraBirimi: s.paraBirimi, kdvOrani, odemeKosulu: s.odemeKosulu ?? '',
    odemeVadesiGun: s.odemeVadesiGun === null ? '' : String(s.odemeVadesiGun), aciklama: s.aciklama ?? '',
    kalemler, ozet: siparisOzeti(kalemler, kdvOrani), fiyatGorur, eksik, onaylayan: s.onaylayan ?? null,
  };
}

// 4763: henüz sipariş olmamış Logo belgesinin kâğıdı. Bilinmeyen (para birimi, KDV, ödeme; Logo'da yoksa termin) boş basılır, uydurulmaz.
export function logoBelgesindenKagit(b: LogoBekleyenBelge, fiyatGorur: boolean): KagitVerisi {
  const kalemler: KagitKalemi[] = b.kalemler.map((k) => ({
    kod: k.kod, ad: k.ad ?? k.kod ?? 'Adı okunamadı', miktar: k.miktar === null ? '' : girdiMetni(k.miktar), birim: k.birim,
    birimFiyat: k.birimFiyat === null ? '' : girdiMetni(k.birimFiyat), termin: null, aciklama: [k.aciklama, k.eksik].filter(Boolean).join(' · '),
  }));
  return {
    no: b.no ?? b.logoNo, firma: b.coreFirma?.ad ?? b.cariAdi ?? b.cariKodu, musteriSiparisNo: b.musteriSiparisNo ?? '', siparisTarihi: b.tarih,
    termin: b.termin ?? '', paraBirimi: b.paraBirimi ?? '', kdvOrani: '', odemeKosulu: '', odemeVadesiGun: '', aciklama: `Logo no: ${b.logoNo}`,
    kalemler, ozet: siparisOzeti(kalemler, ''), fiyatGorur, eksik: eksikOzeti(b.eksik) ?? BEKLEYEN_HALI[b.hal].metin,
  };
}

// Teklif ayrıntısındaki gibi: kabul edilmiş sürüm varsa o, yoksa son sürüm basılır.
export function basilanSurum(t: TeklifAyrintiCevabi): TeklifSurumuCevabi | null {
  const son = t.surumler.at(-1) ?? null;
  return t.kabulSurumu === null ? son : (t.surumler.find((s) => s.surumNo === t.kabulSurumu) ?? son);
}
