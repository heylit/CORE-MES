import { useMemo, useRef, useState } from 'react';
import type { KmKontrolAsamasi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { EMIR_DURUM_ADLARI, SINIF_ADLARI, TALEP_DURUM_ADLARI } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { PpapIcerik } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { Dugme, DurumKutusu, IsaretKutusu, Rozet, Simge, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { KayitHatasi } from '../../../../ortak/arayuz/KayitHatasi.tsx';
import { useAcilisParcasi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle, ikiliOku, kaydet } from '../../../../ortak/veri/dosya-aktarimi.ts';
import { ONCELIK_ADI, asamaAdi } from '../../studyo/kontrol-plani.ts';
import { SinifRozeti } from '../../studyo/SinifRozeti.tsx';
import { DURUMLAR, endeksMetni, yeterlilikKur, type YeterlilikSatiri } from '../../studyo/yeterlilik.ts';
import { YOK, iki, ondalik, trd } from '../bicim.ts';
import { boyutMetni, grrDegeri, kalibrasyonOzeti, MSA_DURUMU, NUMUNE_KARARI, olcumSonucMetni, sinirMetni } from './ppap-kurallari.ts';
import { ppapEkYolu, usePpapEki, usePpapOgeIcerigi, usePpapSecimi } from './veri.ts';
import { DosyaHatasiKutusu, type ReddedilenDeneme } from './DosyaHatasiKutusu.tsx';

// 4206 D1a, D1b: PPAP öğesinin ayrıntısında o adımın gerçek verisi: 1 balon listesi, 7 kontrol planı yayınları (pakete girecek yayın seçilir),
// 8 MSA, 9 boyutsal sonuçlar (pakete girecek numuneler seçilir), 11 ilk proses çalışmaları (Cpk), 14 numuneler. D2a: 5 proses akışı,
// 6 PFMEA, 16 ölçü aletleri ve bağlama (Proses'ten bağlı çözücülerle okunur; bağlı değilse söylenir).
// D2c: elle öğelerin (3, 4, 12, 13, 15, 17) kanıt dosyaları eklenir, indirilir, kaldırılır.
// D2b-2a: 10 malzeme partileri (öğe 9'da seçilen numunelerin emirlerine sarf; Stok'tan salt okuma).
export const ICERIKLI_OGELER: ReadonlySet<number> = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
// Sözleşmedeki PPAP_EK_OGELERI ile aynı (istemci sözleşmeden değer ithal etmez).
export const EK_OGELERI: ReadonlySet<number> = new Set([3, 4, 12, 13, 15, 17]);

type Balon = Extract<PpapIcerik, { tur: 'resim' }>['balonlar'][number];
type Msa = Extract<PpapIcerik, { tur: 'msa' }>['calismalar'][number];
type Numune = Extract<PpapIcerik, { tur: 'numune' }>['numuneler'][number];

export const BALON_SUTUNLARI: Sutun<Balon>[] = [
  { anahtar: 'no', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (b) => String(b.no) },
  { anahtar: 'nominal', baslik: 'Ölçü', hucre: (b) => b.nominal, kartta: true },
  { anahtar: 'sinir', baslik: 'Tolerans', kirilmaz: true, hucre: (b) => sinirMetni(b), kartta: true },
  { anahtar: 'tur', baslik: 'Tür', hucre: (b) => b.tur ?? YOK },
  {
    anahtar: 'sinif', baslik: 'Sınıf', kirilmaz: true, csv: (b) => b.sinif ?? (b.kritik ? 'Kritik' : ''),
    hucre: (b) => (b.sinif !== null ? <SinifRozeti sinif={b.sinif} /> : b.kritik ? <SinifRozeti sinif="Kritik" /> : YOK),
  },
];
export const MSA_SUTUNLARI: Sutun<Msa>[] = [
  { anahtar: 'balon', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (c) => String(c.balonNo) },
  { anahtar: 'olcu', baslik: 'Ölçü', hucre: (c) => c.olcu ?? 'Balon kaldırıldı', kartta: true },
  { anahtar: 'alet', baslik: 'Alet', hucre: (c) => c.alet ?? YOK },
  {
    anahtar: 'grr', baslik: '%GRR', hizala: 'sag', kirilmaz: true, kartta: true,
    csv: (c) => { const g = grrDegeri(c); return g === null ? '' : `${iki(g.deger)} (${g.taban})`; },
    hucre: (c) => { const g = grrDegeri(c); return g === null ? YOK : <>{iki(g.deger)} <small className="km-ppap-grr-taban">{g.taban}</small></>; },
  },
  { anahtar: 'ndc', baslik: 'ndc', hizala: 'sag', kirilmaz: true, hucre: (c) => (c.ndc === null ? YOK : String(c.ndc)) },
  {
    anahtar: 'durum', baslik: 'Karar', kirilmaz: true, csv: (c) => (c.durum === null ? '' : MSA_DURUMU[c.durum].metin),
    hucre: (c) => (c.durum === null ? <Rozet ton="pasif" gorunum="cizgi">Değerlendirilmedi</Rozet> : <Rozet ton={MSA_DURUMU[c.durum].ton}>{MSA_DURUMU[c.durum].metin}</Rozet>),
  },
  { anahtar: 'tarih', baslik: 'Güncelleme', kirilmaz: true, hucre: (c) => trd(c.guncellendi) },
];
export const NUMUNE_SUTUNLARI: Sutun<Numune>[] = [
  { anahtar: 'emir', baslik: 'Emir', kirilmaz: true, mono: true, hucre: (n) => n.emirNo ?? YOK },
  { anahtar: 'op', baslik: 'Op', kirilmaz: true, hucre: (n) => String(n.opNo) },
  { anahtar: 'neden', baslik: 'Neden', hucre: (n) => n.neden, kartta: true },
  { anahtar: 'balon', baslik: 'Ölçüm sayısı', hizala: 'sag', kirilmaz: true, hucre: (n) => String(n.balonSayisi) },
  { anahtar: 'parca', baslik: 'Parça', hizala: 'sag', kirilmaz: true, hucre: (n) => (n.parcaSayisi === null ? YOK : String(n.parcaSayisi)) },
  {
    anahtar: 'karar', baslik: 'Karar', kirilmaz: true, csv: (n) => (n.karar === null ? 'Kararsız' : NUMUNE_KARARI[n.karar].metin),
    hucre: (n) => (n.karar === null ? <Rozet ton="pasif" gorunum="cizgi">Kararsız</Rozet> : <Rozet ton={NUMUNE_KARARI[n.karar].ton}>{NUMUNE_KARARI[n.karar].metin}</Rozet>),
    kartta: true,
  },
  { anahtar: 'tarih', baslik: 'İstendi', kirilmaz: true, hucre: (n) => trd(n.istendi) },
];

type Adim = Extract<PpapIcerik, { tur: 'akis' }>['adimlar'][number];
type Degisiklik = NonNullable<Extract<PpapIcerik, { tur: 'degisiklik' }>['kayitlar']>[number];
// 4206 D2b-2b: öğe 2 değişiklik kayıtları; durum ve sınıf adları Değişiklik Yönetimi'nin paylaşılan sabitlerinden.
const degisiklikDurumu = (d: Degisiklik): string =>
  (d.tur === 'emir' ? (EMIR_DURUM_ADLARI as Readonly<Record<string, string>>)[d.durum] : (TALEP_DURUM_ADLARI as Readonly<Record<string, string>>)[d.durum]) ?? d.durum;
export const DEGISIKLIK_SUTUNLARI: Sutun<Degisiklik>[] = [
  { anahtar: 'no', baslik: 'No', kirilmaz: true, mono: true, hucre: (d) => d.no },
  { anahtar: 'tur', baslik: 'Tür', kartta: true, hucre: (d) => (d.tur === 'emir' ? 'Emir (ECO)' : 'Talep (ECR)') },
  { anahtar: 'baslik', baslik: 'Başlık', kartta: true, kartTamSatir: true, hucre: (d) => d.baslik },
  {
    anahtar: 'sinif', baslik: 'Sınıf', kirilmaz: true, kartta: true, csv: (d) => d.sinif ?? '',
    hucre: (d) => (d.sinif === null ? YOK : <span title={(SINIF_ADLARI as Readonly<Record<string, string>>)[d.sinif]}>{d.sinif}</span>),
  },
  { anahtar: 'durum', baslik: 'Durum', kartta: true, hucre: degisiklikDurumu },
  { anahtar: 'acilis', baslik: 'Açılış', kirilmaz: true, kartta: true, hucre: (d) => trd(d.acilis) },
  { anahtar: 'kapanis', baslik: 'Kapanış', kirilmaz: true, kartta: true, hucre: (d) => trd(d.kapanis) },
];
type Zincir = NonNullable<Extract<PpapIcerik, { tur: 'pfmea' }>['pfmea']>['zincirler'][number];
type Alet = Extract<PpapIcerik, { tur: 'aparat' }>['aletler'][number];
const sayi = (n: number | null): string => (n === null ? YOK : String(n));
export const AKIS_SUTUNLARI: Sutun<Adim>[] = [
  { anahtar: 'op', baslik: 'Op', kirilmaz: true, mono: true, hucre: (a) => String(a.opNo) },
  { anahtar: 'ad', baslik: 'Operasyon', hucre: (a) => a.ad, kartta: true },
  {
    anahtar: 'yer', baslik: 'Yer', kirilmaz: true, kartta: true, csv: (a) => (a.fason ? 'Fason' : (a.tezgah ?? '')),
    hucre: (a) => (a.fason ? <Rozet ton="bilgi" gorunum="cizgi">Fason</Rozet> : (a.tezgah ?? YOK)),
  },
  { anahtar: 'olusan', baslik: 'Oluşturduğu karakteristik', hizala: 'sag', kirilmaz: true, hucre: (a) => sayi(a.olusan) },
  { anahtar: 'kontrol', baslik: 'Kontrol ettiği', hizala: 'sag', kirilmaz: true, hucre: (a) => sayi(a.kontrolEdilen) },
];
const AP_TONU: Record<NonNullable<Zincir['oncelik']>, RozetTonu> = { yuksek: 'hata', orta: 'uyari', dusuk: 'tamam' };
export const PFMEA_SUTUNLARI: Sutun<Zincir>[] = [
  { anahtar: 'no', baslik: 'Zincir', kirilmaz: true, mono: true, hucre: (z) => `Z${String(z.zincirNo)}` },
  { anahtar: 'op', baslik: 'Op', kirilmaz: true, hucre: (z) => sayi(z.opNo) },
  { anahtar: 'balon', baslik: 'Balon', kirilmaz: true, hucre: (z) => sayi(z.balonNo) },
  { anahtar: 'hata', baslik: 'Hata türü', hucre: (z) => z.hataTuru, kartta: true },
  { anahtar: 'siddet', baslik: 'S', hizala: 'sag', kirilmaz: true, hucre: (z) => sayi(z.siddet), kartta: true },
  { anahtar: 'neden', baslik: 'Neden', hucre: (z) => z.neden ?? YOK },
  { anahtar: 'onleme', baslik: 'Önleme', hucre: (z) => z.onleme ?? YOK },
  { anahtar: 'tespit', baslik: 'Tespit', hucre: (z) => z.tespit ?? YOK },
  {
    anahtar: 'ap', baslik: 'AP', kirilmaz: true, kartta: true, csv: (z) => (z.oncelik === null ? '' : ONCELIK_ADI[z.oncelik]),
    hucre: (z) => (z.oncelik === null ? YOK : <Rozet ton={AP_TONU[z.oncelik]}>{ONCELIK_ADI[z.oncelik]}</Rozet>),
  },
];
export const ALET_SUTUNLARI: Sutun<Alet>[] = [
  { anahtar: 'alet', baslik: 'Ölçü aleti', hucre: (a) => a.alet },
  { anahtar: 'sayi', baslik: 'Balon sayısı', hizala: 'sag', kirilmaz: true, hucre: (a) => String(a.balonlar.length), kartta: true },
  { anahtar: 'balonlar', baslik: 'Balonlar', hucre: (a) => a.balonlar.join(', '), kartta: true },
  {
    anahtar: 'kalibrasyon', baslik: 'Kalibrasyon', kartta: true,
    csv: (a) => { const k = kalibrasyonOzeti(a.kalibrasyon); return k.no === null ? k.metin : `${k.metin} (${k.no}${k.vade === null ? '' : ` · vade ${k.vade}`})`; },
    hucre: (a) => {
      const k = kalibrasyonOzeti(a.kalibrasyon);
      return <span className="km-ppap-kalibrasyon"><Rozet ton={k.ton}>{k.metin}</Rozet>{k.no !== null && <span className="km-st-soluk">{k.no}</span>}{k.vade !== null && <span className="km-st-soluk">vade <span className="km-ppap-vade">{k.vade}</span></span>}</span>;
    },
  },
];

function DegisiklikIcerigi({ i }: { i: IcerikOf<'degisiklik'> }) {
  if (!i.bagli) return <p className="km-ppap-not">Değişiklik kaynağı bağlı değil; kayıtlar okunamıyor.</p>;
  if (i.toplam === 0) return <p className="km-ppap-not">Bu parçaya bağlı değişiklik kaydı yok.</p>;
  if (i.kayitlar === undefined) {
    return <p className="km-ppap-not">{`${String(i.toplam)} değişiklik kaydı; ayrıntıyı değişiklik okuma izni olan görür.`}</p>;
  }
  return (
    <>
      <p className="km-ppap-not">
        Parça kartına bağlı değişiklikler: emirler her durumda, talepler açıkken.
        {i.toplam > i.kayitlar.length && ` Son ${String(i.kayitlar.length)} gösteriliyor (toplam ${String(i.toplam)}).`}
      </p>
      <Tablo<Degisiklik> etiket="Değişiklik kayıtları" sutunlar={DEGISIKLIK_SUTUNLARI} satirlar={i.kayitlar} satirAnahtari={(d) => d.no} />
    </>
  );
}

function AkisIcerigi({ i }: { i: IcerikOf<'akis'> }) {
  if (!i.bagli) return <p className="km-ppap-not">Proses bağlı değil; rota okunamıyor.</p>;
  if (i.rotaRevizyonu === null) return <p className="km-ppap-not">Yürürlükte rota yok.</p>;
  return (
    <>
      <p className="km-ppap-not">Rota Rev {i.rotaRevizyonu} · {String(i.adimlar.length)} operasyon</p>
      <Tablo<Adim> etiket="Proses akışı" sabitSira sutunlar={AKIS_SUTUNLARI} satirlar={i.adimlar} satirAnahtari={(a) => a.opNo} bosMesaj="Rotada operasyon yok." />
    </>
  );
}

function PfmeaIcerigi({ i }: { i: IcerikOf<'pfmea'> }) {
  if (!i.bagli) return <p className="km-ppap-not">PFMEA bağlı değil; zincirler okunamıyor.</p>;
  if (i.pfmea === null) return <p className="km-ppap-not">Bu parçanın PFMEA'sı yok.</p>;
  return (
    <>
      <p className="km-ppap-not">
        {i.pfmea.yayinliRevizyon === null ? <Rozet ton="uyari" gorunum="cizgi">Taslak</Rozet> : `Yayında Rev ${String(i.pfmea.yayinliRevizyon)}`} · {String(i.pfmea.zincirler.length)} zincir
      </p>
      <Tablo<Zincir> etiket="PFMEA zincirleri" sutunlar={PFMEA_SUTUNLARI} satirlar={i.pfmea.zincirler} satirAnahtari={(z) => z.zincirNo} bosMesaj="PFMEA'da zincir yok." />
    </>
  );
}

// Bağlama halkasının özeti yoksa ham durum kodu değil okunur etiket yazılır.
const BAGLAMA_DURUMU: Readonly<Record<string, string>> = {
  tamam: 'Aparat tanımlı', eksik: 'Aparatı eksik program var', gerekmez: 'Aparat gerekmez', yok: 'NC programı yok', 'kaynak-yok': 'Proseste kayıt yok', bilinmiyor: 'Bilinmiyor (okunamadı)',
};
export const baglamaMetni = (b: { durum: string; ozet: string | null }): string => b.ozet ?? BAGLAMA_DURUMU[b.durum] ?? 'Bilinmiyor';

function AparatIcerigi({ i }: { i: IcerikOf<'aparat'> }) {
  if (i.balonSayisi === 0) return <p className="km-ppap-not">Bu resimde balon yok.</p>;
  return (
    <>
      <h4 className="km-ppap-alt-baslik">Ölçü aletleri (balonlardan)</h4>
      <Tablo<Alet> etiket="Ölçü aletleri" sutunlar={ALET_SUTUNLARI} satirlar={i.aletler} satirAnahtari={(a) => a.alet} bosMesaj="Hiçbir balona ölçü aleti yazılmamış." />
      {i.aletsiz.length > 0 && <p className="km-ppap-not">Aleti yazılmamış: {String(i.aletsiz.length)} balon (no {i.aletsiz.join(', ')})</p>}
      <h4 className="km-ppap-alt-baslik">Bağlama aparatı</h4>
      <p className="km-ppap-not">{i.baglama === null ? 'Proses bağlama bilgisi yok.' : baglamaMetni(i.baglama)}</p>
    </>
  );
}

type MalzemeSatiri = Extract<PpapIcerik, { tur: 'malzeme' }>['satirlar'][number];
// Sarf veritabanında "3.000" metnidir; Türkçe okurda üç bin okunur. Sayı tr-TR biçimiyle, kartın birimiyle yazılır.
const sarfMetni = (m: MalzemeSatiri): string => [ondalik(Number(m.miktar)), m.birim].filter((x) => x !== null).join(' ');
export const MALZEME_SUTUNLARI: Sutun<MalzemeSatiri>[] = [
  { anahtar: 'emir', baslik: 'Emir', kirilmaz: true, mono: true, hucre: (m) => m.emirNo ?? YOK },
  { anahtar: 'malzeme', baslik: 'Malzeme', kartTamSatir: true, hucre: (m) => [m.malzemeKodu, m.malzemeAdi].filter((x) => x !== null).join(' · ') || YOK },
  { anahtar: 'lot', baslik: 'Lot', kirilmaz: true, mono: true, kartta: true, hucre: (m) => m.lotNo ?? YOK },
  { anahtar: 'tedarikci', baslik: 'Tedarikçi parti', kartta: true, hucre: (m) => m.tedarikciPartiNo ?? YOK },
  { anahtar: 'dokum', baslik: 'Döküm no', kirilmaz: true, kartta: true, hucre: (m) => m.dokumNo ?? YOK },
  { anahtar: 'sertifika', baslik: 'Sertifika no', kirilmaz: true, kartta: true, hucre: (m) => m.sertifikaNo ?? YOK },
  { anahtar: 'miktar', baslik: 'Sarf', hizala: 'sag', kirilmaz: true, kartta: true, hucre: sarfMetni },
  {
    anahtar: 'belge', baslik: 'Sertifika dosyası', kartta: true, kartTamSatir: true, hucre: (m) => <SertifikaDosyalari m={m} />,
    csv: (m) => (m.belgeSayisi === 0 ? '' : m.belgeler === undefined ? `${String(m.belgeSayisi)} belge` : m.belgeler.map((b) => (b.revKodu === null ? b.ad : `${b.ad} (Rev ${b.revKodu})`)).join('; ')),
  },
];
// 4206 D2b-2c: dosya Stok'un parti belge ucundan yeni sekmede iner (yayındaki revizyon). Stok okuma izni olmayana sunucu adları
// göndermez; yalnız sayı yazılır.
function SertifikaDosyalari({ m }: { m: MalzemeSatiri }) {
  if (m.belgeSayisi === 0) return YOK;
  // Açıklama dokunmatikte de okunsun diye ipucunda değil, yazının yanında (Arayüz D2b-2c).
  if (m.belgeler === undefined) return <span>{`${String(m.belgeSayisi)} belge `}<span className="km-st-soluk">(stok izni gerekir)</span></span>;
  return (
    <span className="km-ppap-belgeler">
      {m.belgeler.map((b) => (
        <a key={b.belgeId} href={`/api/stok/partiler/${String(m.partiId)}/belgeler/${String(b.belgeId)}`} target="_blank" rel="noopener" className="tc-km-baglanti">
          <Simge ad="file" /><span>{b.revKodu === null ? b.ad : `${b.ad} (Rev ${b.revKodu})`}</span>
        </a>
      ))}
    </span>
  );
}

// Öğe 10 (4206 D2b-2a): kaynak öğe 9'da pakete giren numunelerin emirleridir; ayrı seçim yok.
function MalzemeIcerigi({ i }: { i: IcerikOf<'malzeme'> }) {
  if (i.numuneSayisi === 0) return <p className="km-ppap-not">Pakete girecek numune yok; önce öğe 9'da numune seçin.</p>;
  return (
    <>
      <p className="km-ppap-not">Numunelerin emirlerine sarf edilen partiler; fason ve yarı mamul belgeleri dahil değil. {String(i.numuneSayisi)} numune, {String(i.emirSayisi)} emir.</p>
      <div className="km-ppap-malzeme">
        <Tablo<MalzemeSatiri> etiket="Malzeme partileri" sutunlar={MALZEME_SUTUNLARI} satirlar={i.satirlar} satirAnahtari={(m) => `${m.emirNo ?? ''}|${String(m.partiId)}`}
          bosMesaj="Numunelerin emirlerine malzeme sarfı yok." />
      </div>
      {i.partisizSarf > 0 && <p className="km-ppap-not">Partisi olmayan sarf: {String(i.partisizSarf)} satır (listede yok).</p>}
    </>
  );
}

type Yayin = Extract<PpapIcerik, { tur: 'kontrol-plani' }>['yayinlar'][number];
type Olcum = Extract<PpapIcerik, { tur: 'boyutsal' }>['olcumler'][number];
type IcerikOf<T extends PpapIcerik['tur']> = Extract<PpapIcerik, { tur: T }>;

const secenMetni = (s: { secenAd: string | null; secildi: string } | null): string | null => (s === null ? null : `Seçen ${s.secenAd ?? YOK} · ${trd(s.secildi)}`);

function useSecimYaz(dosyaId: number, oge: number) {
  const m = usePpapSecimi(dosyaId, oge);
  const { bildir } = useBildirim();
  const yaz = async (kayitlar: number[], surum: number, hata?: (ileti: string) => void): Promise<boolean> => {
    try {
      await m.mutateAsync({ kayitlar, surum });
      bildir('tamam', 'Pakete girecek seçim kaydedildi');
      return true;
    } catch (e) {
      const ileti = hataIletisi(e, 'Seçim kaydedilemedi.');
      if (hata) hata(ileti);
      else bildir('hata', ileti);
      return false;
    }
  };
  return { yaz, mesgul: m.isPending };
}

// Form yoktur, yazılan kaybolmaz: tablo kendiliğinden yenilenir, sayfayı yenilemek gerekmez.
export const YAYIN_DEGISTI_ILETISI = 'Dosya bu arada değişti; tabloda günceli görünüyor. Gerekiyorsa yayını yeniden seçin.';

// Öğe 7: seçim yoksa son yayın pakete girer (saklanmaz); seçimden sonra yayınlanan revizyon seçimi değiştirmez, uyarıyla gösterilir.
function KontrolPlaniIcerigi({ i, dosyaId, surum, yazilir }: { i: IcerikOf<'kontrol-plani'>; dosyaId: number; surum: number; yazilir: boolean }) {
  const { yaz, mesgul } = useSecimYaz(dosyaId, 7);
  const [hata, hataYaz] = useState<ReddedilenDeneme | null>(null);
  const al = (revizyon: number) => { hataYaz(null); return yaz([revizyon], surum, (ileti) => hataYaz({ ileti, surum })); };
  const son = i.yayinlar[0]?.revizyon ?? null;
  const pakette = i.seciliRevizyon ?? son;
  const sutunlar: Sutun<Yayin>[] = [
    { anahtar: 'rev', baslik: 'Yayın', kirilmaz: true, mono: true, hucre: (y) => `Rev ${String(y.revizyon)}` },
    { anahtar: 'cizim', baslik: 'Çizim rev', kirilmaz: true, hucre: (y) => y.cizimRevizyonu ?? YOK },
    { anahtar: 'asama', baslik: 'Aşama', hucre: (y) => asamaAdi(y.asama as KmKontrolAsamasi | null), kartta: true },
    { anahtar: 'tarih', baslik: 'Yayın tarihi', kirilmaz: true, hucre: (y) => trd(y.yayin) },
    {
      anahtar: 'paket', baslik: 'Pakette', kirilmaz: true, kartta: true, csv: (y) => (y.revizyon === pakette ? 'Pakete girecek' : ''),
      hucre: (y) => (y.revizyon !== pakette
        ? (yazilir ? <Dugme simge="check" disabled={mesgul} onClick={() => void al(y.revizyon)}>Pakete al</Dugme> : '')
        : i.seciliRevizyon === null ? <Rozet ton="bilgi" gorunum="cizgi">Son yayın (seçilmedi)</Rozet> : <Rozet ton="tamam">Pakete girecek</Rozet>),
    },
  ];
  return (
    <>
      {i.seciliRevizyon !== null && son !== null && son > i.seciliRevizyon && (
        <p className="km-ppap-uyari" role="status">Daha yeni yayın var (Rev {son}). Pakete girecek yayın değişmedi; gerekiyorsa yeni yayını alın.</p>
      )}
      {i.kapali && <p className="km-ppap-not">Gönderilen ya da kapanan dosyada seçim değişmez.</p>}
      <KayitHatasi ileti={hata !== null && hata.surum !== surum ? YAYIN_DEGISTI_ILETISI : hata?.ileti ?? null} />
      <Tablo<Yayin> etiket="Kontrol planı yayınları" sutunlar={sutunlar} satirlar={i.yayinlar} satirAnahtari={(y) => y.revizyon}
        serit={(y) => (y.revizyon === pakette ? 'tamam' : null)} bosMesaj="Yayınlanmış kontrol planı yok." />
      {secenMetni(i.secim) && <p className="km-ppap-not">{secenMetni(i.secim)}</p>}
    </>
  );
}

// Öğe 9: numuneler seçilir; seçililerin balon başına son ölçümü, uygunsuz satır işaretli (öğe durumu değişmez; elle işaret ayrıdır).
function BoyutsalIcerik({ i, dosyaId, surum, yazilir }: { i: IcerikOf<'boyutsal'>; dosyaId: number; surum: number; yazilir: boolean }) {
  const { yaz, mesgul } = useSecimYaz(dosyaId, 9);
  const [taslak, taslakYaz] = useState<ReadonlySet<number> | null>(null);
  const [hata, hataYaz] = useState<ReddedilenDeneme | null>(null);
  const canli = useMemo(() => ({ surum, secili: i.secili }), [surum, i.secili]);
  const acilis = useAcilisParcasi(canli, (x) => x.secili, taslak !== null);
  const secim = taslak ?? new Set(acilis.kayit.secili);
  const degisti = secim.size !== acilis.kayit.secili.length || acilis.kayit.secili.some((n) => !secim.has(n));
  const emir = new Map(i.numuneler.map((n) => [n.id, n.emirNo]));
  const degistir = (id: number, acik: boolean) => taslakYaz((s) => { const y = new Set(s ?? secim); if (acik) y.add(id); else y.delete(id); return y; });
  const kaydet = async () => {
    const gonderilen = acilis.kayit.surum;
    hataYaz(null);
    if (await yaz([...secim], gonderilen, (ileti) => hataYaz({ ileti, surum: gonderilen }))) taslakYaz(null);
  };
  const numuneSutunlari: Sutun<Numune>[] = [
    {
      anahtar: 'sec', baslik: 'Pakette', kirilmaz: true, csv: (n) => (i.secili.includes(n.id) ? 'Seçili' : ''),
      hucre: (n) => (yazilir
        ? <IsaretKutusu etiket="Pakete al" checked={secim.has(n.id)} onChange={(e) => degistir(n.id, e.target.checked)} aria-label={`Numune ${n.emirNo ?? String(n.id)} op ${String(n.opNo)} pakete al`} />
        : i.secili.includes(n.id) ? <Rozet ton="tamam">Seçili</Rozet> : ''),
    },
    ...NUMUNE_SUTUNLARI.filter((x) => x.anahtar !== 'balon' && x.anahtar !== 'parca'),
  ];
  const olcumSutunlari: Sutun<Olcum>[] = [
    { anahtar: 'numune', baslik: 'Numune', kirilmaz: true, mono: true, hucre: (o) => emir.get(o.numuneId) ?? `#${String(o.numuneId)}` },
    { anahtar: 'balon', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (o) => (o.balonNo === null ? YOK : String(o.balonNo)) },
    { anahtar: 'nominal', baslik: 'Ölçü', hucre: (o) => o.nominal ?? YOK, kartta: true },
    { anahtar: 'sinir', baslik: 'Tolerans', kirilmaz: true, hucre: (o) => sinirMetni(o) },
    { anahtar: 'olculen', baslik: 'Ölçülen', hizala: 'sag', kirilmaz: true, mono: true, hucre: (o) => olcumSonucMetni(o), kartta: true },
    {
      anahtar: 'sonuc', baslik: 'Sonuç', kirilmaz: true, kartta: true, csv: (o) => (o.uygun ? 'Uygun' : 'Uygun değil'),
      hucre: (o) => (o.uygun ? <Rozet ton="tamam">Uygun</Rozet> : <Rozet ton="hata">Uygun değil</Rozet>),
    },
  ];
  return (
    <>
      {i.kapali && <p className="km-ppap-not">Gönderilen ya da kapanan dosyada seçim değişmez.</p>}
      <DosyaHatasiKutusu hata={hata} surum={surum} yenile={acilis.yeni === null ? undefined : () => { taslakYaz(null); hataYaz(null); }} />
      <h4 className="km-ppap-alt-baslik">Numuneler: pakete girecekleri işaretleyin</h4>
      <Tablo<Numune> etiket="Numuneler" sutunlar={numuneSutunlari} satirlar={i.numuneler} satirAnahtari={(n) => n.id}
        serit={(n) => (i.secili.includes(n.id) ? 'tamam' : null)} bosMesaj="Bu resmin balonları için istenmiş numune yok." />
      {yazilir && i.numuneler.length > 0 && (
        <div className="km-ppap-secim">
          <span className="km-ppap-not">{secim.size} numune seçili</span>
          <Dugme tur="birincil" simge="check" disabled={!degisti || secim.size === 0 || mesgul} yukleniyor={mesgul}
            onClick={() => void kaydet()}>Seçimi kaydet</Dugme>
        </div>
      )}
      {secenMetni(i.secim) && <p className="km-ppap-not">{secenMetni(i.secim)}</p>}
      <h4 className="km-ppap-alt-baslik">Seçili numunelerin ölçümleri</h4>
      {i.secili.length === 0
        ? <p className="km-ppap-not">Pakete girecek numune seçilmedi.</p>
        : <Tablo<Olcum> etiket="Boyutsal sonuçlar" sutunlar={olcumSutunlari} satirlar={i.olcumler} satirAnahtari={(o) => `${String(o.numuneId)}-${String(o.balonNo)}`}
            serit={(o) => (o.uygun ? null : 'hata')} bosMesaj="Seçili numunelerde ölçüm yok." />}
    </>
  );
}

export const YETERLILIK_SUTUNLARI: Sutun<YeterlilikSatiri>[] = [
  { anahtar: 'no', baslik: 'Balon', kirilmaz: true, mono: true, hucre: (s) => String(s.no) },
  { anahtar: 'olcu', baslik: 'Ölçü', hucre: (s) => s.olcu, kartta: true },
  { anahtar: 'sinif', baslik: 'Sınıf', kirilmaz: true, csv: (s) => s.sinif ?? '', hucre: (s) => (s.sinif === null ? YOK : <SinifRozeti sinif={s.sinif} />) },
  { anahtar: 'tolerans', baslik: 'Tolerans', kirilmaz: true, hucre: (s) => s.tolerans || YOK },
  { anahtar: 'n', baslik: 'n', hizala: 'sag', kirilmaz: true, hucre: (s) => `${String(s.n)}${s.kirpildi ? ' (son)' : ''}` },
  { anahtar: 'cp', baslik: 'Cp', hizala: 'sag', kirilmaz: true, hucre: (s) => endeksMetni(s.cp) },
  { anahtar: 'cpk', baslik: 'Cpk', hizala: 'sag', kirilmaz: true, hucre: (s) => endeksMetni(s.cpk), kartta: true },
  { anahtar: 'ppk', baslik: 'Ppk', hizala: 'sag', kirilmaz: true, hucre: (s) => endeksMetni(s.ppk), kartta: true },
  {
    anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartta: true, csv: (s) => DURUMLAR[s.durum].ad,
    hucre: (s) => <Rozet ton={DURUMLAR[s.durum].ton}>{DURUMLAR[s.durum].ad}</Rozet>,
  },
];

type Ek = IcerikOf<'ek'>['ekler'][number];
const EK_MIME: Readonly<Record<string, string>> = { pdf: 'application/pdf', png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg' };

function EkIcerigi({ i, dosyaId, oge, surum, yazilir }: { i: IcerikOf<'ek'>; dosyaId: number; oge: number; surum: number; yazilir: boolean }) {
  const m = usePpapEki(dosyaId, oge);
  const { bildir } = useBildirim();
  const secici = useRef<HTMLInputElement>(null);
  const [yukleniyor, yukleniyorYaz] = useState<number | null>(null);
  const mesgul = m.isPending || yukleniyor !== null;
  const ekle = async (dosya: File): Promise<void> => {
    yukleniyorYaz(0);
    try {
      const ozet = await dosyaYukle(new Uint8Array(await dosya.arrayBuffer()), (oran) => { yukleniyorYaz(oran); });
      await m.mutateAsync({ tur: 'ekle', govde: { ozet, ad: dosya.name || 'ek.pdf', surum } });
      bildir('tamam', `Ek eklendi: ${dosya.name}`);
    } catch (e) {
      bildir('hata', e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'Ek eklenemedi.'));
    } finally {
      yukleniyorYaz(null);
    }
  };
  const kaldir = async (e: Ek): Promise<void> => {
    try {
      await m.mutateAsync({ tur: 'kaldir', ozet: e.ozet, surum });
      bildir('tamam', `Ek kaldırıldı: ${e.ad}`);
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Ek kaldırılamadı.'));
    }
  };
  const indir = async (e: Ek): Promise<void> => {
    try {
      kaydet(await ikiliOku(ppapEkYolu(dosyaId, oge, e.ozet)), e.ad, EK_MIME[e.tur] ?? 'application/octet-stream');
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Ek indirilemedi.'));
    }
  };
  const sutunlar: Sutun<Ek>[] = [
    { anahtar: 'ad', baslik: 'Dosya', kartTamSatir: true, csv: (e) => e.ad, hucre: (e) => <Dugme simge="download" onClick={() => void indir(e)}>{e.ad}</Dugme> },
    { anahtar: 'boyut', baslik: 'Boyut', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (e) => boyutMetni(e.boyut) },
    { anahtar: 'ekleyen', baslik: 'Ekleyen', kartta: true, hucre: (e) => e.ekleyenAd ?? YOK },
    { anahtar: 'zaman', baslik: 'Tarih', kirilmaz: true, hucre: (e) => trd(e.zaman) },
    ...(yazilir ? [{
      anahtar: 'kaldir', baslik: '', csv: false, kirilmaz: true, kartta: true,
      hucre: (e: Ek) => <Dugme simge="trash" disabled={mesgul} aria-label={`${e.ad} ekini kaldır`} onClick={() => void kaldir(e)}>Kaldır</Dugme>,
    } satisfies Sutun<Ek>] : []),
  ];
  return (
    <>
      {i.kapali && <p className="km-ppap-not">Gönderilen ya da kapanan dosyada ek eklenmez, kaldırılmaz.</p>}
      {yazilir && (
        <div className="km-ppap-ek-ekle">
          <input ref={secici} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" aria-label="Ek dosya seç"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void ekle(f); }} />
          <Dugme simge="upload" disabled={mesgul} yukleniyor={yukleniyor !== null} onClick={() => secici.current?.click()}>Ek ekle</Dugme>
          {yukleniyor !== null && <span className="km-ppap-not" role="status">Yükleniyor %{Math.round(yukleniyor * 100)}</span>}
        </div>
      )}
      <Tablo<Ek> etiket="Ekler" sutunlar={sutunlar} satirlar={i.ekler} satirAnahtari={(e) => e.ozet} bosMesaj="Bu öğede ek yok." />
    </>
  );
}

export function OgeIcerigi({ dosyaId, oge, surum, yazilir }: { dosyaId: number; oge: number; surum: number; yazilir: boolean }) {
  const sorgu = usePpapOgeIcerigi(dosyaId, oge, surum, ICERIKLI_OGELER.has(oge));
  if (!ICERIKLI_OGELER.has(oge)) return null;
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => void sorgu.refetch()} />;
  const i = sorgu.data.icerik;
  return (
    <section className="km-ppap-icerik" aria-label="Öğenin verisi">
      {i.tur === 'resim' && (
        <Tablo<Balon> etiket="Balon listesi" sutunlar={BALON_SUTUNLARI} satirlar={i.balonlar} satirAnahtari={(b) => b.no}
          bosMesaj="Bu resimde balon yok." />
      )}
      {i.tur === 'msa' && (
        <Tablo<Msa> etiket="MSA çalışmaları" sutunlar={MSA_SUTUNLARI} satirlar={i.calismalar} satirAnahtari={(c) => c.id}
          bosMesaj="Bu resimde MSA çalışması yok." />
      )}
      {i.tur === 'kontrol-plani' && <KontrolPlaniIcerigi i={i} dosyaId={dosyaId} surum={sorgu.data.surum} yazilir={yazilir && !i.kapali} />}
      {i.tur === 'boyutsal' && <BoyutsalIcerik i={i} dosyaId={dosyaId} surum={sorgu.data.surum} yazilir={yazilir && !i.kapali} />}
      {i.tur === 'yeterlilik' && (
        <Tablo<YeterlilikSatiri> etiket="İlk proses çalışmaları" sutunlar={YETERLILIK_SUTUNLARI} satirlar={yeterlilikKur({ balonlar: i.balonlar }, i.olcumler, i.esikler)}
          satirAnahtari={(s) => s.no} bosMesaj="Bu resimde balon yok." />
      )}
      {i.tur === 'yeterlilik' && i.balonlar.length > 0 && <p className="km-ppap-not">Özel sınıflı balonlar (CC, KK, SC, İç önemli) önce, sonra balon sırası.</p>}
      {i.tur === 'degisiklik' && <DegisiklikIcerigi i={i} />}
      {i.tur === 'akis' && <AkisIcerigi i={i} />}
      {i.tur === 'pfmea' && <PfmeaIcerigi i={i} />}
      {i.tur === 'aparat' && <AparatIcerigi i={i} />}
      {i.tur === 'malzeme' && <MalzemeIcerigi i={i} />}
      {i.tur === 'ek' && <EkIcerigi i={i} dosyaId={dosyaId} oge={oge} surum={surum} yazilir={yazilir && !i.kapali} />}
      {i.tur === 'numune' && (
        <Tablo<Numune> etiket="Numuneler" sutunlar={NUMUNE_SUTUNLARI} satirlar={i.numuneler} satirAnahtari={(n) => n.id}
          bosMesaj="Bu resmin balonları için istenmiş numune yok." />
      )}
    </section>
  );
}
