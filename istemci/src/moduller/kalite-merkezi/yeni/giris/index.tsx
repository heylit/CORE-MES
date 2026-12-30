import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type {
  KmFasonGkkKarari, KmFasonGkkSatiri, KmGirisBekleyenCevabi, KmGirisKaydi, KmGirisKayitlariCevabi, KmKaynaktaMuayeneSatiri,
} from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { DurumKutusu, Dugme, Girdi, Rozet, SayfaBasligi, Simge, Tablo, useIzgaraListesi, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { YOK, zamanKisa } from '../bicim.ts';
import { useYapilanMuayeneler } from '../../../uretim-emirleri/disari.ts';
import { GIRIS_ANAHTARI } from '../bugun/GirisKarari.tsx';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import { FasonKarari } from './FasonKarari.tsx';
import { GkkFormu, gkkPdfAdresi } from './GkkFormu.tsx';
import { KaynaktaMuayene } from './KaynaktaMuayene.tsx';
import { LotEtiketiDugmesi } from './LotEtiketiDugmesi.tsx';
import { MuayenePenceresi } from './muayene/MuayenePenceresi.tsx';
import {
  MUAYENE_SUTUNLARI, YAPILAN_MUAYENE_SUTUNLARI, bugun, muayeneIslemi, muayeneSatirAnahtari, muayeneSatirlari, siradakiIs, type MuayeneIsi, type MuayeneListeSatiri,
} from './muayene/satirlar.tsx';
import {
  GIRIS_KAYITLARI_ANAHTARI, GKK_TURU_ADI, bekleyenAnahtari, gkkSonucu, miktarMetni, sonucMetni, type BekleyenSatir,
} from './ortak.ts';
import './giris.css';

// Bekleyen sayısı sunucudan gelir (Bugün ve Üretim Terminali ile aynı sorgu); KmVerisi'nde olmadığından menü sayacı yoktur.
export const GirisKontroluSayaci: KmSayaci = null;

type SekmeAdi = 'bekleyen' | 'karar' | 'kaynakta' | 'yapilan';
const YOKLAMA_MS = 15_000;
const GUN_MS = 86_400_000;
const VARSAYILAN_GUN = 30;

// 4589: bekleme günü mal kabulden (fason dönüşünde son dönüşten) bugüne; sıralama gün sayısıyla.
const GUN = 86_400_000;
const beklemeGunu = (zaman: string): number => Math.max(0, Math.floor((Date.now() - Date.parse(zaman)) / GUN));
const beklemeMetni = (zaman: string): string => { const g = beklemeGunu(zaman); return g === 0 ? 'Bugün' : `${String(g)} gün`; };
const listeMetni = (d: readonly string[] | undefined): string | null => (d === undefined || d.length === 0 ? null : d.join(', '));
const yaziOrNull = (d: string | null | undefined): string | null => d ?? null;

// Satın alma bağı ve kart özü sütunları (4589): iki satırlı hücreler (talep üstte, sipariş altta; talep eden üstte, proje/emir altta) ki
// ayrıntı yatay kaydırmadan görünsün. Eski sunucuda boştur; bütün satırlarda boşsa sütun çizilmez.
const ikiSatir = (ust: string | null | undefined, alt: string | null | undefined, mono = false) => (!ust && !alt ? null : (
  <span className="tc-km-gkk-hucre"><b className={mono ? 'tc-km-gkk-mono' : undefined}>{ust ?? YOK}</b>{alt ? <small className={mono ? 'tc-km-gkk-mono' : undefined}>{alt}</small> : null}</span>
));
const lotHucresi = (lot: string | null, firma: string | null) => (
  <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-mono">{lot ?? YOK}</b><small>{firma ?? YOK}</small></span>
);
const satinAlmaSutunlari = <S,>(k: (s: S) => KmGirisKaydi | null): Sutun<S>[] => [
  { anahtar: 'talep', baslik: 'Talep / sipariş', kirilmaz: true, sirala: true, bossaGizle: true, kartta: true,
    csv: (s) => [k(s)?.talepNo, k(s)?.siparisNo].filter(Boolean).join(' / ') || null, hucre: (s) => ikiSatir(k(s)?.talepNo, k(s)?.siparisNo, true) },
  { anahtar: 'talepEden', baslik: 'Talep eden / proje', sirala: true, bossaGizle: true, kes: true,
    csv: (s) => [k(s)?.talepEden, k(s)?.projeEmir].filter(Boolean).join(' / ') || null, hucre: (s) => ikiSatir(k(s)?.talepEden, k(s)?.projeEmir) },
];
const sertifikaHucresi = (k: KmGirisKaydi) => (
  <span className="tc-km-gkk-hucre">
    {k.sertifikaVar ? <Rozet ton="tamam">Var</Rozet> : <Rozet ton="uyari">Yok</Rozet>}
    {listeMetni(k.istenenSertifikalar) ? <small>İstenen: {listeMetni(k.istenenSertifikalar)}</small> : null}
  </span>
);
const sertifikaCsv = (k: KmGirisKaydi): string => `${k.sertifikaVar ? 'Var' : 'Yok'}${listeMetni(k.istenenSertifikalar) ? ` (istenen ${listeMetni(k.istenenSertifikalar) ?? ''})` : ''}`;
const malzemeHucresi = (k: KmGirisKaydi) => (
  <span className="tc-km-gkk-hucre"><b>{k.malzemeKod ?? `#${String(k.malzemeId)}`}</b><small>{[k.malzemeAd, k.kartTuru].filter(Boolean).join(' · ')}</small></span>
);
const malzemeCsv = (k: KmGirisKaydi): string => `${k.malzemeKod ?? ''} ${k.malzemeAd ?? ''}`.trim();
const ORTAK_SUTUNLAR: Sutun<KmGirisKaydi>[] = [
  {
    anahtar: 'malKabul', baslik: 'Mal kabul', kirilmaz: true, sirala: true,
    hucre: (k) => <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-mono">{k.malKabulNo}</b><small>{zamanKisa(k.zaman)}</small></span>,
    csv: (k) => k.malKabulNo,
  },
  ...satinAlmaSutunlari<KmGirisKaydi>((k) => k),
  { anahtar: 'malzeme', baslik: 'Malzeme', kartta: true, sirala: true, kes: true, hucre: malzemeHucresi, csv: malzemeCsv },
  {
    anahtar: 'lot', baslik: 'Lot / tedarikçi', sirala: true, kartta: true, kes: true, hucre: (k) => lotHucresi(k.partiEtiketi, k.tedarikciAdi),
    csv: (k) => [k.partiEtiketi, k.tedarikciAdi].filter(Boolean).join(' / ') || null,
  },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, hucre: (k) => `${miktarMetni(k.miktar)} ${k.birim ?? ''}`.trim() },
];
// 3809: Bekleyen iki kaynağı tek tabloda gösterir. Fason satırının kimliği emir ve OP'dir; lotu ve sertifikası yoktur, miktarı
// "bekleyen / gelen" adettir. Fason dönüşü karantinada karar bekliyor olsa da hatalı lot kararı değildir: yalnız burada görünür.
const fasonMiktari = (f: KmFasonGkkSatiri): string =>
  f.bekleyenAdet === null ? `${miktarMetni(f.bekleyen)} ${f.birim ?? ''}`.trim() : `${String(f.bekleyenAdet)} / ${String(f.gelenAdet ?? 0)} adet`;
const satirMiktari = (s: BekleyenSatir): string => (s.tur === 'fason' ? fasonMiktari(s.f) : `${miktarMetni(s.k.miktar)} ${s.k.birim ?? ''}`.trim());
// 4825: red dönen adet gelene ve bekleyene girmez.
const redDonusMetni = (s: BekleyenSatir): string | null => (s.tur === 'fason' && (s.f.redDonenAdet ?? 0) > 0 ? `ayrıca ${String(s.f.redDonenAdet)} adet red döndü` : null);
// 4477: siparişsiz ("diğer") giriş de GKK'ya gelir; satın alma diye gösterilmez.
const girisKaynagi = (k: KmGirisKaydi): string => (k.iade === true ? 'Müşteri iadesi' : k.siparisNo === null ? 'Siparişsiz giriş' : 'Satın alma');
const bekleyenZamani = (s: BekleyenSatir): string => (s.tur === 'fason' ? s.f.sonZaman : s.k.zaman);
const BEKLEYEN_SUTUNLARI: Sutun<BekleyenSatir>[] = [
  {
    anahtar: 'kimlik', baslik: 'Kayıt', kirilmaz: true, sirala: true,
    hucre: (s) => (s.tur === 'fason'
      ? <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-mono">{s.f.emirNo} · OP {s.f.opNo}</b><small>{s.f.malKabulNo ?? ''} {zamanKisa(s.f.sonZaman)}</small></span>
      : <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-mono">{s.k.malKabulNo}</b><small>{zamanKisa(s.k.zaman)}</small>{s.k.yenidenGiris && <Rozet ton="uyari">Yeniden girildi</Rozet>}</span>),
    csv: (s) => (s.tur === 'fason' ? `${s.f.emirNo} OP ${String(s.f.opNo)}` : s.k.yenidenGiris ? `${s.k.malKabulNo} (yeniden girildi)` : s.k.malKabulNo),
  },
  ...satinAlmaSutunlari<BekleyenSatir>((s) => (s.tur === 'fason' ? null : s.k)),
  {
    anahtar: 'malzeme', baslik: 'Malzeme', kartta: true, sirala: true, kes: true,
    hucre: (s) => (s.tur === 'fason'
      ? <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-kod">{s.f.parcaNo}</b><small>{s.f.parcaAd}</small>{s.f.parcaHali && <small>{parcaStatusuMetni(s.f.parcaHali)}</small>}</span>
      : malzemeHucresi(s.k)),
    csv: (s) => (s.tur === 'fason' ? [s.f.parcaNo, s.f.parcaAd, s.f.parcaHali && parcaStatusuMetni(s.f.parcaHali)].filter(Boolean).join(' ') : malzemeCsv(s.k)),
  },
  {
    anahtar: 'lot', baslik: 'Lot / tedarikçi', sirala: true, kes: true,
    hucre: (s) => lotHucresi(s.tur === 'fason' ? null : s.k.partiEtiketi, s.tur === 'fason' ? s.f.firmaAdi : s.k.tedarikciAdi),
    csv: (s) => [s.tur === 'fason' ? null : s.k.partiEtiketi, s.tur === 'fason' ? s.f.firmaAdi : s.k.tedarikciAdi].filter(Boolean).join(' / ') || null,
  },
  {
    anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, kartta: true, sirala: true,
    hucre: (s) => (redDonusMetni(s) === null ? satirMiktari(s) : <span className="tc-km-gkk-hucre"><span>{satirMiktari(s)}</span><small>{redDonusMetni(s)}</small></span>),
    csv: (s) => [satirMiktari(s), redDonusMetni(s)].filter(Boolean).join(', '),
  },
  { anahtar: 'sertifika', baslik: 'Sertifika', sirala: true, hucre: (s) => (s.tur === 'fason' ? YOK : sertifikaHucresi(s.k)), csv: (s) => (s.tur === 'fason' ? '' : sertifikaCsv(s.k)) },
  {
    anahtar: 'bekleme', baslik: 'Bekleme', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true,
    hucre: (s) => <time dateTime={bekleyenZamani(s)}>{beklemeMetni(bekleyenZamani(s))}</time>, csv: (s) => beklemeGunu(bekleyenZamani(s)),
  },
  {
    anahtar: 'durum', baslik: 'Kaynak', sirala: true, kartRozet: true,
    hucre: (s) => (s.tur === 'fason' ? <Rozet ton="bilgi">Fason dönüşü</Rozet> : <Rozet>{girisKaynagi(s.k)}</Rozet>),
    csv: (s) => (s.tur === 'fason' ? 'Fason dönüşü' : girisKaynagi(s.k)),
  },
];
const FASON_SONUC: Record<KmFasonGkkKarari['sonuc'], { ad: string; ton: 'tamam' | 'uyari' | 'hata' }> = {
  serbest: { ad: 'Serbest', ton: 'tamam' }, sartli: { ad: 'Şartlı', ton: 'uyari' }, red: { ad: 'Red', ton: 'hata' },
};
const FASON_YAPILAN_SUTUNLARI: Sutun<KmFasonGkkKarari>[] = [
  { anahtar: 'emir', baslik: 'Emir', mono: true, kirilmaz: true, hucre: (k) => `${k.emirNo ?? YOK} · OP ${String(k.opNo)}` },
  { anahtar: 'durum', baslik: 'Sonuç', hucre: (k) => <Rozet ton={FASON_SONUC[k.sonuc].ton}>{FASON_SONUC[k.sonuc].ad}</Rozet>, csv: (k) => FASON_SONUC[k.sonuc].ad },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (k) => miktarMetni(k.miktar) },
  { anahtar: 'kisi', baslik: 'GKK', kartta: true, hucre: (k) => <span className="tc-km-gkk-hucre"><span>{k.kisiAd ?? YOK}</span><small>{zamanKisa(k.zaman)}</small></span>, csv: (k) => k.kisiAd ?? '' },
];
const GKK_NO_SUTUNU: Sutun<KmGirisKaydi> = {
  anahtar: 'gkkNo', baslik: 'GKK no', kirilmaz: true, sirala: true,
  hucre: (k) => <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-mono">{k.gkkNo ?? YOK}</b><small>{GKK_TURU_ADI[k.gkkTuru]}</small></span>,
  csv: (k) => k.gkkNo ?? '',
};
const FORM_SUTUNU: Sutun<KmGirisKaydi> = { anahtar: 'form', baslik: 'Form', mono: true, kirilmaz: true, sirala: true, bossaGizle: true, hucre: (k) => yaziOrNull(k.sablonKodu) };
const GKK_KISI_SUTUNU: Sutun<KmGirisKaydi> = {
  anahtar: 'gkk', baslik: 'GKK yapan', sirala: true,
  hucre: (k) => <span className="tc-km-gkk-hucre"><span>{k.gkkKisiAd ?? YOK}</span><small>{zamanKisa(k.gkkZaman)}</small></span>, csv: (k) => k.gkkKisiAd ?? '',
};
const KARAR_SUTUNLARI: Sutun<KmGirisKaydi>[] = [
  GKK_NO_SUTUNU,
  ...ORTAK_SUTUNLAR,
  FORM_SUTUNU,
  { anahtar: 'hatali', baslik: 'Hatalı', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, hucre: (k) => miktarMetni(k.hataliMiktar) },
  GKK_KISI_SUTUNU,
];
const SONUC_TONU = { kabul: 'tamam', kismi: 'uyari', sartli: 'uyari', ret: 'hata' } as const;
const YAPILAN_SUTUNLARI: Sutun<KmGirisKaydi>[] = [
  GKK_NO_SUTUNU,
  ...ORTAK_SUTUNLAR,
  FORM_SUTUNU,
  { anahtar: 'sonuc', baslik: 'Sonuç', sirala: true, kartRozet: true, hucre: (k) => <Rozet ton={SONUC_TONU[gkkSonucu(k) ?? 'kabul']}>{sonucMetni(k)}</Rozet>, csv: (k) => sonucMetni(k) },
  { anahtar: 'ncr', baslik: 'NCR', mono: true, kirilmaz: true, sirala: true, bossaGizle: true, hucre: (k) => k.ncrNo ?? null },
  GKK_KISI_SUTUNU,
];
const SIRA_DEGERI = {
  malKabul: (k: KmGirisKaydi) => k.zaman, gkk: (k: KmGirisKaydi) => k.gkkZaman, miktar: (k: KmGirisKaydi) => Number(k.miktar), hatali: (k: KmGirisKaydi) => Number(k.hataliMiktar ?? 0),
};
const BEKLEYEN_SIRA_DEGERI = {
  kimlik: bekleyenZamani, bekleme: (s: BekleyenSatir) => beklemeGunu(bekleyenZamani(s)),
  miktar: (s: BekleyenSatir) => Number(s.tur === 'fason' ? s.f.bekleyen : s.k.miktar),
};

// 4589: satırın işlem düğmeleri tek yerde (ortak tablo ilkesi 4547): tek yazılı düğme (GKK, Karar ver ya da Aç), öbürleri simge.
function KayitIslemi({ k, ac }: { k: KmGirisKaydi; ac: (id: number) => void }) {
  const ana = k.durum === 'gkk_bekliyor' ? 'GKK yap' : k.durum === 'karar_bekliyor' ? 'Karar ver' : 'Aç';
  const pdfAdi = k.durum === 'kapandi' ? `${k.gkkNo ?? k.malKabulNo} GKK formu (PDF)` : `${k.malKabulNo} boş GKK formu`;
  return (
    <span className="tc-km-gkk-islem">
      <Dugme tur={k.durum === 'kapandi' ? 'ikincil' : 'birincil'} onClick={(e) => { e.stopPropagation(); ac(k.malKabulSatirId); }}>{ana}</Dugme>
      <a className="tc-dugme tc-dugme-ikincil tc-dugme-normal tc-km-gkk-etiket-dugme tc-km-gkk-ikon-dugme" href={gkkPdfAdresi(k.malKabulSatirId, k.durum === 'gkk_bekliyor')}
        target="_blank" rel="noopener" aria-label={pdfAdi} title={pdfAdi} onClick={(e) => { e.stopPropagation(); }}><Simge ad="file" /></a>
      {k.durum === 'kapandi' && <LotEtiketiDugmesi partiId={k.partiId} lotNo={k.partiEtiketi} ikon />}
    </span>
  );
}

// 3117: giriş kalite kontrolü listesi. Satın alma lotları (kartı GKK isteyen) ve fason dönüşleri; görünüm tablonun durum çipleriyle
// seçilir (4589, ortak tablo ilkesi 4547): Bekleyen, Karar bekleyen, Kaynağında muayene, Yapılan. Satır mal kabul satırına bağlı GKK
// formunu açar. Liste ve form GKK uçlarının yetkisindedir (kalite-merkezi.onayla).
export function GirisKontrolu({ veri, yetki, gecis, gecisTamam }: EkranOzellikleri) {
  const [sekme, sekmeYaz] = useState<SekmeAdi>('bekleyen');
  const [baslangic, baslangicYaz] = useState(() => tesisGunu(Date.now() - (VARSAYILAN_GUN - 1) * GUN_MS));
  const [bitis, bitisYaz] = useState(() => tesisGunu(Date.now()));
  const [acik, acikYaz] = useState<number | null>(null);
  const [fasonAcik, fasonAcikYaz] = useState<KmFasonGkkSatiri | null>(null);
  const [muayeneAcik, muayeneAcikYaz] = useState<KmKaynaktaMuayeneSatiri | null>(null);
  const [tanimliAcik, tanimliAcikYaz] = useState<{ isEmriId: number; is: MuayeneIsi } | null>(null);
  const muayeneAc = (s: MuayeneListeSatiri) => { if (s.tur === 'e') muayeneAcikYaz(s.e); else tanimliAcikYaz({ isEmriId: s.m.isEmriId, is: siradakiIs(s.m, bugun()) }); };

  useEffect(() => {
    if (!gecis) return;
    gecisTamam();
    const id = Number(gecis.ac);
    if (Number.isInteger(id) && id > 0) acikYaz(id);
  }, [gecis]);

  const bekleyenler = useQuery({
    queryKey: GIRIS_ANAHTARI, queryFn: () => api.get<KmGirisBekleyenCevabi>('/kalite-merkezi/giris/bekleyenler'),
    refetchInterval: YOKLAMA_MS, enabled: yetki.onayla,
  });
  const aralikGecerli = baslangic !== '' && bitis !== '' && baslangic <= bitis;
  const yapilanlar = useQuery({
    queryKey: [...GIRIS_KAYITLARI_ANAHTARI, baslangic, bitis],
    queryFn: () => api.get<KmGirisKayitlariCevabi>(`/kalite-merkezi/giris/kayitlar?baslangic=${baslangic}&bitis=${bitis}`),
    enabled: yetki.onayla && sekme === 'yapilan' && aralikGecerli,
  });

  const tum = bekleyenler.data?.kayitlar ?? [];
  const fason = bekleyenler.data?.fason ?? [];
  const kaynakta = bekleyenler.data?.kaynakta ?? [];
  const muayeneler = useMemo(() => muayeneSatirlari(bekleyenler.data), [bekleyenler.data]);
  const yapilanMuayeneler = useYapilanMuayeneler(baslangic, bitis, yetki.onayla && sekme === 'yapilan' && aralikGecerli);
  const gkkBekleyen = tum.filter((k) => k.durum === 'gkk_bekliyor');
  const kararBekleyen = tum.filter((k) => k.durum === 'karar_bekliyor');
  const bekleyenSatirlari: BekleyenSatir[] = useMemo(() => [
    ...fason.map((f) => ({ tur: 'fason' as const, f })),
    ...gkkBekleyen.map((k) => ({ tur: 'satin_alma' as const, k })),
  ], [bekleyenler.data]);
  const kayitSatirlari = sekme === 'karar' ? kararBekleyen : (yapilanlar.data?.kayitlar ?? []);
  const kayitSutunlari = useMemo(() => [...(sekme === 'karar' ? KARAR_SUTUNLARI : YAPILAN_SUTUNLARI), {
    anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const, hucre: (k: KmGirisKaydi) => <KayitIslemi k={k} ac={acikYaz} />,
  }], [sekme]);
  const bekleyenSutunlari = useMemo(() => [...BEKLEYEN_SUTUNLARI, {
    anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const,
    hucre: (x: BekleyenSatir) => (x.tur === 'fason'
      ? <Dugme tur="birincil" onClick={(e) => { e.stopPropagation(); fasonAcikYaz(x.f); }}>Karar ver</Dugme>
      : <KayitIslemi k={x.k} ac={acikYaz} />),
  }], []);
  const kaynaktaSutunlari = useMemo(() => [...MUAYENE_SUTUNLARI, muayeneIslemi(muayeneAc)], []);
  const [ara, araYaz] = useAdresAramasi();
  const bekleyenIzgara = useIzgaraListesi<BekleyenSatir>({
    anahtar: 'km-gkk-bekleyen', sutunlar: bekleyenSutunlari, satirlar: bekleyenSatirlari, degerListesi: true, siraDegeri: BEKLEYEN_SIRA_DEGERI,
    arama: { deger: ara, degistir: araYaz, yerTutucu: 'Mal kabul, emir, malzeme, lot, tedarikçi, talep, sipariş' },
  });
  const [kaynakAra, kaynakAraYaz] = useAdresAramasi('kaynak-ara');
  const kaynaktaIzgara = useIzgaraListesi<MuayeneListeSatiri>({
    anahtar: 'km-gkk-kaynakta', sutunlar: kaynaktaSutunlari, satirlar: muayeneler, degerListesi: true, arama: { deger: kaynakAra, degistir: kaynakAraYaz, yerTutucu: 'Emir, OP, parça, firma' },
  });
  const [gkkAra, gkkAraYaz] = useAdresAramasi('gkk-ara');
  const kayitIzgara = useIzgaraListesi<KmGirisKaydi>({
    anahtar: sekme === 'karar' ? 'km-gkk-karar' : 'km-gkk-yapilan', sutunlar: kayitSutunlari, satirlar: kayitSatirlari, degerListesi: true, siraDegeri: SIRA_DEGERI,
    arama: { deger: gkkAra, degistir: gkkAraYaz, yerTutucu: 'GKK no, mal kabul, malzeme, lot, tedarikçi, talep, sipariş' },
  });

  if (!yetki.onayla) {
    return (
      <div className="tc-km-gkk">
        <SayfaBasligi baslik="Giriş kontrolü (GKK)" simge="clipboard-check" />
        <DurumKutusu durum="bos" mesaj="GKK onay yetkisiyle yapılır">
          <p>Satın alma lotlarının giriş kalite kontrolünü kalite onay yetkisi olan kişi verir.</p>
        </DurumKutusu>
      </div>
    );
  }

  if (acik !== null) {
    return (
      <div className="tc-km-gkk">
        <SayfaBasligi baslik="Giriş kontrolü (GKK)" simge="clipboard-check" />
        <GkkFormu id={acik} sablonlar={veri.tpl} kapat={() => { acikYaz(null); }} />
      </div>
    );
  }

  const fasonYapilan = sekme === 'yapilan' ? (yapilanlar.data?.fason ?? []) : [];
  const asagidakiler = [fasonYapilan.length > 0 ? 'fason dönüşü' : null, (yapilanMuayeneler.data?.satirlar.length ?? 0) > 0 ? 'kaynağında muayene' : null].filter((x) => x !== null).join(' ve ');
  const sorgu = sekme === 'yapilan' ? yapilanlar : bekleyenler;
  const yukleniyor = sorgu.isPending && (sekme !== 'yapilan' || aralikGecerli);
  const durumCipleri = {
    etiket: 'GKK durumu', secili: sekme, sec: (d: string) => { sekmeYaz(d as SekmeAdi); },
    secenekler: [
      { deger: 'bekleyen', baslik: `Bekleyen ${String(gkkBekleyen.length + fason.length)}`, simge: 'clock' as const },
      { deger: 'karar', baslik: `Karar bekleyen ${String(kararBekleyen.length)}`, simge: 'alert' as const },
      { deger: 'kaynakta', baslik: `Kaynağında muayene ${String(muayeneler.length)}`, simge: 'clipboard-check' as const },
      { deger: 'yapilan', baslik: 'Yapılan', simge: 'check' as const },
    ],
  };
  const arac = <S,>(iz: { arama?: NonNullable<ReturnType<typeof useIzgaraListesi<S>>['arama']>; gorunum: ReturnType<typeof useIzgaraListesi<S>>['gorunum'] }) => ({
    ...(iz.arama ? { arama: iz.arama } : {}), suzgec: durumCipleri, csv: { ad: `gkk-${sekme}` }, gorunum: iz.gorunum,
  });
  const bosMesaj = (suzuluyor: boolean, bos: string) => (suzuluyor ? 'Aramaya ya da süzgece uyan kayıt yok' : bos);

  return (
    <div className="tc-km-gkk">
      <SayfaBasligi
        baslik="Giriş kontrolü (GKK)" simge="clipboard-check"
        alt={`${String(gkkBekleyen.length + fason.length)} GKK bekliyor, ${String(kararBekleyen.length)} karar bekliyor, ${String(muayeneler.length)} kaynağında muayene`}
      />
      <p className="tc-km-gkk-soluk">Kartı GKK isteyen ya da reddedilip yeniden girilen satın alma ve siparişsiz giriş lotları, müşteri iadeleri ve fason dönüşleri. Fason kararı emrin GKK adımını, muayene onayı muayene adımını kapatır.</p>
      {sekme === 'yapilan' && (
        <div className="tc-km-gkk-aralik">
          <Girdi etiket="Başlangıç" type="date" value={baslangic} max={bitis} onChange={(e) => { baslangicYaz(e.target.value); }} />
          <Girdi etiket="Bitiş" type="date" value={bitis} min={baslangic} onChange={(e) => { bitisYaz(e.target.value); }}
            hata={aralikGecerli ? undefined : 'Başlangıç bitişten sonra olamaz.'} />
        </div>
      )}
      {sorgu.isError
        ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
        : sekme === 'bekleyen'
          ? (
            <Tablo
              etiket="Bekleyen GKK" kip="kayit" sutunlar={bekleyenSutunlari} satirlar={bekleyenIzgara.satirlar} satirAnahtari={bekleyenAnahtari}
              izgara={bekleyenIzgara.izgara} siralama={bekleyenIzgara.siralama} siralamaDegistir={bekleyenIzgara.siralamaDegistir}
              satirSec={(x) => { if (x.tur === 'fason') fasonAcikYaz(x.f); else acikYaz(x.k.malKabulSatirId); }}
              yukleniyor={yukleniyor} bosMesaj={bosMesaj(bekleyenIzgara.suzuluyor, 'Bekleyen GKK yok')}
              bosEylem={!bekleyenIzgara.suzuluyor && !bekleyenler.isPending
                ? <Dugme tur="ikincil" onClick={() => { sekmeYaz('yapilan'); }}>Yapılanlara bak</Dugme> : undefined}
              arac={arac(bekleyenIzgara)}
            />
          )
          : sekme === 'kaynakta'
            ? (
              <Tablo
                etiket="Kaynağında muayene" kip="kayit" sutunlar={kaynaktaSutunlari} satirlar={kaynaktaIzgara.satirlar} satirAnahtari={muayeneSatirAnahtari}
                izgara={kaynaktaIzgara.izgara} siralama={kaynaktaIzgara.siralama} siralamaDegistir={kaynaktaIzgara.siralamaDegistir}
                satirSec={muayeneAc} yukleniyor={yukleniyor} bosMesaj={bosMesaj(kaynaktaIzgara.suzuluyor, 'Bekleyen kaynağında muayene yok')}
                arac={arac(kaynaktaIzgara)}
              />
            )
            : (
              <Tablo
                etiket={sekme === 'karar' ? 'Karar bekleyen' : 'Yapılan GKK'} kip="kayit"
                sutunlar={kayitSutunlari} satirlar={kayitIzgara.satirlar} satirAnahtari={(k) => k.malKabulSatirId}
                izgara={kayitIzgara.izgara} siralama={kayitIzgara.siralama} siralamaDegistir={kayitIzgara.siralamaDegistir}
                satirSec={(k) => { acikYaz(k.malKabulSatirId); }}
                yukleniyor={yukleniyor}
                bosMesaj={bosMesaj(kayitIzgara.suzuluyor, sekme === 'karar' ? 'Kararı bekleyen hatalı lot yok'
                  : asagidakiler !== '' ? `Bu aralıkta mal kabul GKK'sı yok; ${asagidakiler} kararları aşağıda.` : 'Bu aralıkta yapılan GKK yok')}
                arac={arac(kayitIzgara)}
              />
            )}
      {sekme === 'yapilan' && fasonYapilan.length > 0 && <h3 className="tc-km-gkk-bolum">Fason dönüşü kararları</h3>}
      {sekme === 'yapilan' && fasonYapilan.length > 0 && (
        <Tablo etiket="Fason dönüşü kararları" sutunlar={FASON_YAPILAN_SUTUNLARI} satirlar={fasonYapilan}
          satirAnahtari={(k) => `${String(k.uretimEmriId)}-${String(k.opNo)}-${k.zaman}-${k.sonuc}-${k.miktar}`} bosMesaj="" />
      )}
      {sekme === 'yapilan' && (yapilanMuayeneler.data?.satirlar.length ?? 0) > 0 && (
        <>
          <h3 className="tc-km-gkk-bolum">Kaynağında muayene kararları</h3>
          <Tablo etiket="Kaynağında muayene kararları" sutunlar={YAPILAN_MUAYENE_SUTUNLARI} satirlar={yapilanMuayeneler.data?.satirlar ?? []}
            satirAnahtari={(k) => `${String(k.isEmriId)}-${String(k.kararNo)}`} satirSec={(k) => { tanimliAcikYaz({ isEmriId: k.isEmriId, is: 'karar' }); }} bosMesaj="" />
        </>
      )}
      {sekme === 'yapilan' && yapilanMuayeneler.isError && <DurumKutusu durum="hata" hata={yapilanMuayeneler.error} yenile={() => { void yapilanMuayeneler.refetch(); }} />}
      {tanimliAcik !== null && <MuayenePenceresi isEmriId={tanimliAcik.isEmriId} ilk={tanimliAcik.is} kapat={() => { tanimliAcikYaz(null); }} />}
      {fasonAcik !== null && <FasonKarari satir={fasonAcik} kapat={() => { fasonAcikYaz(null); }} />}
      {muayeneAcik !== null && <KaynaktaMuayene satir={kaynakta.find((m) => m.muayeneIsEmriId === muayeneAcik.muayeneIsEmriId) ?? muayeneAcik} kapat={() => { muayeneAcikYaz(null); }} />}
      {sekme === 'yapilan' && yapilanlar.data?.sinirda && (
        <p className="tc-km-gkk-soluk">İlk {String(yapilanlar.data.kayitlar.length)} kayıt gösteriliyor; aralığı daraltın.</p>
      )}
    </div>
  );
}
