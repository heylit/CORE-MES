import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type Dispatch, type SetStateAction } from 'react';
import type { KmPfmeaKaynagi, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { degisenHucreler, Dugme, ExcelYapistirPenceresi, hucreMetni, Tablo, useHucreDuzeni, type DuzenSutunu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { KONTROL_SIKLIKLARI, OLCU_ALETLERI } from '../../../ortak/cizim/kurallar.ts';
import { operasyonMetni, type RotaOperasyonu } from './gruplar.ts';
import { TopluDoldur } from './TopluDoldur.tsx';
import {
  BIRIMLER, KARAKTERISTIK_TIPLERI, SINIF_SIKLIK_ONERISI, balonHatalari, kontrolTaslagiKur, operasyonDegeri, prosesHatalari, prosesOperasyonMetni, prosesTaslagi, prosesZincirleri, siklikOnerileri,
  aralikSec, topluYaz, yapistirilanBalon, yapistirmaHatalari, yapistirmayiUygula, type YapistirilanBalon, type YapistirmaAlani, type BalonAlani, type BalonTaslagi, type KontrolSatiri, type KontrolTaslagi, type ProsesTaslagi,
} from './kontrol-plani.ts';

// 4207 dilim 4: kontrol planının düzenleme kipi. Balonun Excel alanları, tepki planı ve proses satırları hücre içinde yazılır (ortak hücre
// düzeni, dilim 1); hepsi tek taslaktadır, kaydı KontrolPlani yapar. Sınıf, oluşturan ve kontrol eden op başka sekmelerin işidir: kilitli.
interface BalonSatiri { no: number; k: KontrolSatiri; t: BalonTaslagi; tepki: string }

const secim = (l: readonly string[]) => l.map((x) => ({ deger: x, baslik: x }));
const BALON_SUTUNLARI: readonly DuzenSutunu[] = [
  { anahtar: 'no', baslik: 'Balon', kilitli: true },
  { anahtar: 'sinif', baslik: 'Sınıf', kilitli: true },
  { anahtar: 'tanim', baslik: 'Tanım', esAdlar: ['Teknik Resim Tanımı'] },
  { anahtar: 'detay', baslik: 'Sayfa / detay', esAdlar: ['Detay'] },
  { anahtar: 'tur', baslik: 'Tip', tur: 'secim', secenekler: secim(KARAKTERISTIK_TIPLERI) },
  { anahtar: 'nominal', baslik: 'Nominal' },
  { anahtar: 'tolerans', baslik: 'Tolerans' },
  { anahtar: 'alt', baslik: 'Alt sınır', tur: 'sayi', esAdlar: ['Alt Limit', 'LSL'] },
  { anahtar: 'ust', baslik: 'Üst sınır', tur: 'sayi', esAdlar: ['Üst Limit', 'USL'] },
  { anahtar: 'birim', baslik: 'Birim', tur: 'secim', secenekler: BIRIMLER.map((b) => ({ deger: b.deger, baslik: b.ad })) },
  { anahtar: 'datum', baslik: 'Datum' },
  { anahtar: 'adet', baslik: 'Adet', tur: 'sayi' },
  { anahtar: 'musteriKodu', baslik: 'Müşteri kodu', esAdlar: ['Müşteri Kritik Kodu'] },
  { anahtar: 'alet', baslik: 'Ölçüm ekipmanı', tur: 'secim', secenekler: secim(OLCU_ALETLERI), esAdlar: ['Alet'] },
  { anahtar: 'siklik', baslik: 'Sıklık', tur: 'secim', secenekler: secim(KONTROL_SIKLIKLARI), esAdlar: ['Kontrol Şartı'] },
  { anahtar: 'olcumNotu', baslik: 'Ölçüm notu', tur: 'uzun' },
  { anahtar: 'tepki', baslik: 'Tepki planı', tur: 'uzun' },
  { anahtar: 'olusturan', baslik: 'Oluşturan op', kilitli: true },
  { anahtar: 'kontrol', baslik: 'Kontrol eden op', kilitli: true },
];

// 4207-7a: yapıştırmada balon numarası satırı resimdeki balona bağlar (ızgarada kilitli); sınıf ve op sütunları yapıştırılmaz.
// Başlıksız yapıştırmada sıra: Balon, Tanım, Sayfa / detay, Tip, Nominal, ... (Excel'e ver dosyasının sırası).
// 4207-7d: Tip listesi yalnız öneridir; yapıştırma ve toplu yazmada listede olmayan tip reddedilmez (serbest metin).
const serbestTip = (s: DuzenSutunu): DuzenSutunu => (s.anahtar === 'tur' ? { anahtar: s.anahtar, baslik: s.baslik } : s);
const YAPISTIRMA_SUTUNLARI: readonly DuzenSutunu[] = BALON_SUTUNLARI.filter((s) => s.anahtar === 'no' || !s.kilitli)
  .map((s) => (s.anahtar === 'no' ? { ...s, kilitli: false, esAdlar: ['Balon No', 'No'] } : serbestTip(s)));
const TOPLU_SUTUNLAR: readonly DuzenSutunu[] = BALON_SUTUNLARI.filter((x) => !x.kilitli).map(serbestTip);
const yapistirmaOku = (y: YapistirilanBalon, sutun: string): string => (sutun === 'no' ? y.noMetni : y.alanlar[sutun as BalonAlani] ?? '');

function balonOku(s: BalonSatiri, sutun: string): string {
  if (sutun === 'no') return String(s.no);
  if (sutun === 'sinif') return s.k.sinif ?? '';
  if (sutun === 'olusturan') return s.k.olusturan ?? '';
  if (sutun === 'kontrol') return s.k.kontrolEden.join('; ');
  if (sutun === 'tepki') return s.tepki;
  return s.t[sutun as BalonAlani];
}

const PROSES_ALANLARI = ['operasyon', 'karakteristik', 'zincirNo', 'spesifikasyon', 'olcum', 'numune', 'siklik', 'tepki'] as const;
const prosesOku = (p: ProsesTaslagi, sutun: string): string => p[sutun as (typeof PROSES_ALANLARI)[number]];

export function KontrolPlaniIzgarasi({ resim, rota, pfmea, satirlar, taslak, taslakYaz, yaziyor }: {
  resim: KmResim; rota: readonly RotaOperasyonu[]; pfmea: KmPfmeaKaynagi | null; satirlar: readonly KontrolSatiri[];
  taslak: KontrolTaslagi; taslakYaz: Dispatch<SetStateAction<KontrolTaslagi | null>>; yaziyor: boolean;
}) {
  const kayitli = useMemo(() => kontrolTaslagiKur(resim), [resim]);
  const satirKur = (t: KontrolTaslagi) => satirlar.flatMap((k): BalonSatiri[] => {
    const b = t.balonlar[k.no];
    return b === undefined ? [] : [{ no: k.no, k, t: b, tepki: t.tepkiler[k.no] ?? '' }];
  });
  const balonlar = satirKur(taslak);
  const balonDegisen = degisenHucreler(balonlar, satirKur(kayitli), (s) => String(s.no), BALON_SUTUNLARI.map((s) => s.anahtar), balonOku);
  const balonHata = new Map(balonlar.map((s) => [s.no, { ...balonHatalari(s.t), ...(s.tepki.trim().length > 300 ? { tepki: 'En çok 300 karakter.' } : {}) }]));
  const balonYaz = (anahtar: string, sutun: string, deger: string) => {
    const no = Number(anahtar);
    taslakYaz((t) => {
      if (t === null) return t;
      if (sutun === 'tepki') return { ...t, tepkiler: { ...t.tepkiler, [no]: deger } };
      const b = t.balonlar[no];
      return b === undefined ? t : { ...t, balonlar: { ...t.balonlar, [no]: { ...b, [sutun]: deger } } };
    });
  };
  const balonDuzeni = useHucreDuzeni<BalonSatiri>({
    satirlar: balonlar, sutunlar: BALON_SUTUNLARI, satirAnahtari: (s) => String(s.no), oku: balonOku, yaz: balonYaz,
    yazabilir: !yaziyor, etiket: (s) => `Balon ${String(s.no)}`,
  });
  // 4207-7b: çoklu seçim (Shift ile aralık) ve seçilenlere toplu yazma; yazılan taslağa girer, hücreler "değişti" işaretli.
  const [secili, seciliYaz] = useState<ReadonlySet<number>>(new Set());
  const [sonSecilen, sonSecilenYaz] = useState<number | null>(null);
  const [topluSonuc, topluSonucYaz] = useState<string | null>(null);
  const sira = balonlar.map((b) => b.no);
  const sec = (no: number, shift: boolean) => { seciliYaz((x) => aralikSec(sira, x, sonSecilen, no, shift)); sonSecilenYaz(no); };
  // Yapıştırılan ya da toplu yazılan ilk hücre görünür alana getirilir (tablo kıvrımın altında ya da sütun yatay kaymada olabilir).
  const tabloKabi = useRef<HTMLDivElement>(null);
  const [odak, odakYaz] = useState<{ no: number; baslik: string } | null>(null);
  useEffect(() => {
    if (odak === null) return;
    const hucre = [...(tabloKabi.current?.querySelectorAll('[aria-label]') ?? [])].find((e) => e.getAttribute('aria-label')?.startsWith(`Balon ${String(odak.no)} ${odak.baslik}:`) === true);
    hucre?.scrollIntoView?.({ block: 'center', inline: 'center' });
    odakYaz(null);
  }, [odak]);
  const topluUygula = (sutun: DuzenSutunu, deger: string) => {
    const nolar = sira.filter((n) => secili.has(n));
    balonDuzeni.kapat();
    taslakYaz((t) => (t === null ? t : topluYaz(t, nolar, sutun.anahtar as YapistirmaAlani, deger)));
    const metin = deger === '' ? 'boşaltıldı' : `yazıldı: ${hucreMetni(sutun, deger)}`;
    topluSonucYaz(`${String(nolar.length)} balonda ${sutun.baslik} ${metin}. Kaydet ile yazılır.`);
    // Değişen sütun yatay kaymada ya da kıvrımın altında olabilir: ilk seçili balonun hücresi görünür alana gelir (7a yapıştırmasıyla aynı).
    if (nolar[0] !== undefined) odakYaz({ no: nolar[0], baslik: sutun.baslik });
  };
  const secimSutunu: Sutun<BalonSatiri> = {
    anahtar: 'sec', baslik: 'Seç', csv: false, kirilmaz: true, kartta: true,
    hucre: (b) => (
      <input type="checkbox" className="km-st-sec" checked={secili.has(b.no)} aria-label={`Balon ${String(b.no)} seç`} disabled={yaziyor}
        onClick={(o) => { sec(b.no, o.shiftKey); }} onChange={() => {}} />
    ),
  };
  const balonTablosu: Sutun<BalonSatiri>[] = [secimSutunu, ...BALON_SUTUNLARI.map((x): Sutun<BalonSatiri> => ({
    anahtar: x.anahtar, baslik: x.baslik, csv: false, sabit: x.anahtar === 'no' ? 'sol' : undefined, kirilmaz: x.anahtar === 'no' ? true : undefined,
    kartta: x.anahtar === 'no' ? undefined : true, kartTamSatir: x.tur === 'uzun' ? true : undefined, hizala: x.tur === 'sayi' ? 'sag' : undefined,
    hucre: (s) => balonDuzeni.hucre(s, x, { hata: balonHata.get(s.no)?.[x.anahtar as BalonAlani], degisti: balonDegisen.get(String(s.no))?.has(x.anahtar) ?? false }),
  }))];

  const zincirler = prosesZincirleri(pfmea);
  const zincirSecenekleri = [
    ...zincirler.map((z) => ({ deger: String(z.zincirNo), baslik: `Z${String(z.zincirNo)} · ${z.neden ?? z.hataTuru}` })),
    ...[...new Set(taslak.proses.map((p) => p.zincirNo))].filter((z) => z !== '' && !zincirler.some((x) => String(x.zincirNo) === z))
      .map((z) => ({ deger: z, baslik: `Z${z} · PFMEA'da yok` })),
  ];
  // Operasyonu bilinmeyen ya da rotadan kalkan satır kendi seçeneğiyle durur; kişi doğru operasyonu seçince bağlanır.
  const bagsizlar = new Map((resim.prosesKarakteristikleri ?? []).flatMap((p) => { const m = prosesOperasyonMetni(p, rota); return m.bagli ? [] : [[operasyonDegeri(p), m.metin] as const]; }));
  const prosesSutunlari: DuzenSutunu[] = [
    {
      anahtar: 'operasyon', baslik: 'Operasyon', tur: 'secim',
      secenekler: [...rota.map((o) => ({ deger: String(o.operasyonId), baslik: operasyonMetni(o) })), ...[...bagsizlar].map(([deger, baslik]) => ({ deger, baslik }))],
    },
    { anahtar: 'karakteristik', baslik: 'Karakteristik' },
    ...(zincirSecenekleri.length > 0 ? [{ anahtar: 'zincirNo', baslik: 'PFMEA zinciri', tur: 'secim' as const, secenekler: zincirSecenekleri }] : []),
    { anahtar: 'spesifikasyon', baslik: 'Spesifikasyon' },
    { anahtar: 'olcum', baslik: 'Ölçüm' },
    { anahtar: 'numune', baslik: 'Numune' },
    { anahtar: 'siklik', baslik: 'Sıklık' },
    { anahtar: 'tepki', baslik: 'Tepki planı', tur: 'uzun' },
  ];
  const prosesDegisen = degisenHucreler(taslak.proses, kayitli.proses, (p) => String(p.anahtar), PROSES_ALANLARI, prosesOku);
  const prosesYaz = (anahtar: string, alan: string, v: string) => {
    taslakYaz((t) => {
      if (t === null) return t;
      return {
        ...t, proses: t.proses.map((p) => {
          if (String(p.anahtar) !== anahtar) return p;
          const yeni = { ...p, [alan]: v };
          // Zincir seçilince boş ad ve operasyon zincirin nedeninden ve operasyonundan dolar; yazılmış değer ezilmez.
          const z = alan === 'zincirNo' ? zincirler.find((x) => String(x.zincirNo) === v) : undefined;
          if (z && yeni.karakteristik.trim() === '' && z.neden) yeni.karakteristik = z.neden.slice(0, 120);
          const zincirOpu = z?.opNo == null ? undefined : rota.find((o) => o.opNo === z.opNo);
          if (zincirOpu) yeni.operasyon = String(zincirOpu.operasyonId);
          return yeni;
        }),
      };
    });
  };
  const prosesDuzeni = useHucreDuzeni<ProsesTaslagi>({
    satirlar: taslak.proses, sutunlar: prosesSutunlari, satirAnahtari: (p) => String(p.anahtar), oku: prosesOku, yaz: prosesYaz,
    yazabilir: !yaziyor, etiket: (p) => `Proses satırı ${String(taslak.proses.indexOf(p) + 1)}`,
  });
  // Yeni satır çizildikten sonra karakteristik hücresi açılır (hücre düzeni satırı ancak listede görünce açar).
  const [acilacak, acilacakYaz] = useState<string | null>(null);
  useEffect(() => {
    if (acilacak !== null && taslak.proses.some((p) => String(p.anahtar) === acilacak)) { prosesDuzeni.ac(acilacak, 'karakteristik'); acilacakYaz(null); }
  }, [acilacak, taslak.proses, prosesDuzeni]);
  const prosesEkle = () => {
    const anahtar = Math.max(0, ...taslak.proses.map((p) => p.anahtar)) + 1;
    taslakYaz((t) => (t === null ? t : { ...t, proses: [...t.proses, prosesTaslagi({ operasyonId: rota[0]?.operasyonId, kayitliOpNo: rota[0]?.opNo }, anahtar)] }));
    acilacakYaz(String(anahtar));
  };
  const prosesTablosu: Sutun<ProsesTaslagi>[] = [
    ...prosesSutunlari.map((x): Sutun<ProsesTaslagi> => ({
      anahtar: x.anahtar, baslik: x.baslik, csv: false, sabit: x.anahtar === 'operasyon' ? 'sol' : undefined, kartTamSatir: x.tur === 'uzun' ? true : undefined,
      kartta: x.anahtar === 'operasyon' ? undefined : true,
      hucre: (p) => prosesDuzeni.hucre(p, x, { hata: prosesHatalari(p)[x.anahtar as keyof ProsesTaslagi], degisti: prosesDegisen.get(String(p.anahtar))?.has(x.anahtar) ?? false }),
    })),
    {
      anahtar: 'eylem', baslik: '', csv: false, kirilmaz: true, kartta: true, sabit: 'sag',
      hucre: (p) => (
        <Dugme tur="ikincil" simge="trash" disabled={yaziyor} aria-label={`Proses satırı ${String(taslak.proses.indexOf(p) + 1)} kaldır`}
          onClick={() => { prosesDuzeni.kapat(); taslakYaz((t) => (t === null ? t : { ...t, proses: t.proses.filter((x) => x.anahtar !== p.anahtar) })); }} />
      ),
    },
  ];

  const oneriler = siklikOnerileri(taslak, new Map(resim.balonlar.map((x) => [x.no, x.sinif ?? null])));
  // Doldurulan hücre ekran dışında kalabilir: ne yazıldığı Kaydet ya da Vazgeç'e kadar durum satırında söylenir (ızgara düzenleme bitince kapanır).
  const [onerilen, onerilenYaz] = useState<string | null>(null);
  const oneriUygula = () => {
    onerilenYaz(`${String(oneriler.size)} balonun sıklığı dolduruldu: ${[...oneriler].map(([no, v]) => `Balon ${String(no)} ${v}`).join(', ')}. Kaydet ile yazılır.`);
    taslakYaz((t) => (t === null ? t : {
      ...t, balonlar: Object.fromEntries(Object.entries(t.balonlar).map(([no, b]) => [no, { ...b, siklik: oneriler.get(Number(no)) ?? b.siklik }])),
    }));
  };
  const tablo = Object.entries(SINIF_SIKLIK_ONERISI).map(([k, v]) => `${k} ${v.toLocaleLowerCase('tr')}`).join(', ');
  // 4207-7a: Excel'den panoyla yapıştırma. Düğme ya da tablo üstünde Ctrl+V (açık hücre girdisi kendi yapıştırmasını alır).
  const [yapistirilan, yapistirilanYaz] = useState<string | null>(null);
  const [yapistirildi, yapistirildiYaz] = useState<string | null>(null);
  const panodan = (o: ClipboardEvent<HTMLDivElement>) => {
    if (yaziyor || (o.target instanceof HTMLElement && o.target.closest('input, textarea, select') !== null)) return;
    const m = o.clipboardData.getData('text/plain');
    if (m.trim() === '') return;
    o.preventDefault();
    balonDuzeni.kapat();
    yapistirilanYaz(m);
  };

  return (
    <>
      <p className="km-st-soluk">
        Hücreye basınca yazılır: Enter alttaki satıra, Tab sağdaki hücreye geçer, Esc vazgeçer. Kilitli sütunlar Karakteristik matrisi ve Gruplar sekmesinde değişir.
      </p>
      {oneriler.size > 0 && (
        <p className="km-st-kp-oneri" role="status">{oneriler.size} sınıflı balonun sıklığı boş. Taslak öneri tablosu ({tablo}); kalite rehberi gelince değişir.</p>
      )}
      {onerilen !== null && oneriler.size === 0 && <p className="km-st-kp-oneri" role="status">{onerilen}</p>}
      {/* 4207-7a Arayüz bakışı: tablo işlemleri tek düğme satırında, ipucu tek kısa satır (tablo kıvrımın üstünde kalsın). */}
      <div className="km-st-kp-arac" role="group" aria-label="Tablo işlemleri">
        {oneriler.size > 0 && <Dugme tur="ikincil" simge="check" disabled={yaziyor} onClick={oneriUygula}>Sınıfa göre sıklık öner</Dugme>}
        <Dugme tur="ikincil" simge="upload" disabled={yaziyor || balonlar.length === 0} onClick={() => { balonDuzeni.kapat(); yapistirilanYaz(''); }}>Excel'den yapıştır</Dugme>
        <Dugme tur="ikincil" simge="check" disabled={yaziyor || balonlar.length === 0}
          onClick={() => { seciliYaz(secili.size === sira.length ? new Set() : new Set(sira)); sonSecilenYaz(null); }}>
          {secili.size === sira.length && sira.length > 0 ? 'Seçimi kaldır' : 'Hepsini seç'}
        </Dugme>
        <span className="km-st-soluk">Ctrl+V: Excel satırları balon numarasıyla eşlenir. Shift ile aralık seçilir. Tip: listeden seçilir ya da serbest yazılır.</span>
      </div>
      {yapistirildi !== null && <p className="km-st-kp-oneri" role="status">{yapistirildi}</p>}
      <TopluDoldur sutunlar={TOPLU_SUTUNLAR} secili={secili.size} devreDisi={yaziyor} yaz={topluUygula}
        temizle={() => { seciliYaz(new Set()); sonSecilenYaz(null); }} />
      {topluSonuc !== null && <p className="km-st-kp-oneri" role="status">{topluSonuc}</p>}
      <div onPaste={panodan} ref={tabloKabi}>
        <Tablo etiket="Balonlama listesi" sabitSira kip="kayit" sutunlar={balonTablosu} satirlar={balonlar} satirAnahtari={(s) => s.no} bosMesaj="Resimde balon yok." />
      </div>
      {yapistirilan !== null && (
        <ExcelYapistirPenceresi<YapistirilanBalon> ilk={yapistirilan} sutunlar={YAPISTIRMA_SUTUNLARI} satirAnahtari={(y) => y.k} oku={yapistirmaOku}
          ipucu="Balon sütunu zorunlu. Başlık satırını da kopyalarsanız sütunlar adından eşlenir (Balon, Nominal, Alt sınır, Ölçüm ekipmanı...); yoksa Balon, Tanım, Sayfa / detay, Tip, Nominal sırası kullanılır."
          donustur={yapistirilanBalon} hatalar={(yeni) => yapistirmaHatalari(yeni, taslak)}
          kapat={() => { yapistirilanYaz(null); }}
          ekle={(satirlar) => {
            taslakYaz((t) => (t === null ? t : yapistirmayiUygula(t, satirlar)));
            const alanlar = [...new Set(satirlar.flatMap((y) => Object.keys(y.alanlar)))];
            const adlar = alanlar.map((a) => BALON_SUTUNLARI.find((x) => x.anahtar === a)?.baslik ?? a);
            yapistirildiYaz(`${String(satirlar.length)} balon Excel'den yapıştırıldı: ${satirlar.map((y) => `Balon ${y.noMetni}`).join(', ')} (${adlar.join(', ')}). Kaydet ile yazılır.`);
            const ilk = satirlar[0];
            if (ilk !== undefined && ilk.no !== null && adlar[0] !== undefined) odakYaz({ no: ilk.no, baslik: adlar[0] });
            yapistirilanYaz(null);
          }} />
      )}
      <h3 className="km-st-kp-alt-baslik">Proses karakteristikleri</h3>
      {taslak.proses.length === 0 ? <p className="km-st-soluk">Proses karakteristiği yok. Takım ömrü, fırın sıcaklığı gibi balonsuz parametreler burada yazılır.</p> : (
        <Tablo etiket="Proses karakteristikleri" sabitSira kip="kayit" sutunlar={prosesTablosu} satirlar={taslak.proses} satirAnahtari={(p) => p.anahtar} />
      )}
      <div><Dugme tur="ikincil" simge="plus" disabled={yaziyor || rota.length === 0} onClick={prosesEkle}>Proses satırı ekle</Dugme></div>
    </>
  );
}
