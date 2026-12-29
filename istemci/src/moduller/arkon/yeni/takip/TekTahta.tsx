import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { kuyrukSirasi, planFarkOzeti, planReferanslari } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import type { Pkg } from '../../../../../../arkon/shared/model.ts';
import { Dugme, DurumKutusu, Pencere, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { dakikaMetni, gunAySaat } from '../cekirdek/bicim.ts';
import { acilanIstasyon } from '../cekirdek/gecici-istasyon.ts';
import { istasyonBul, istasyonListesi } from '../cekirdek/tesis.ts';
import { suankiDurus } from '../cekirdek/vardiya.ts';
import { kalanMs, seritSirala, takvimle, terminCoz, type Tahmin } from '../pano/kurallar.ts';
import { IsMerkeziSuzgeci, useTelefon, useTesisSecimi, useYerelSecim } from '../pano/ortak.tsx';
import { PlanliDuruslar } from '../pano/PlanliDuruslar.tsx';
import { useSiraIslemleri } from '../pano/useSiraIslemleri.tsx';
import { useArkon, useSimdi } from '../veri/baglam.ts';
import { IsPanosu, type SiraSutunu } from './IsPanosu.tsx';
import {
  DIZILIMLER, bittiMi, gorunenIstasyonlar, isYeri, istasyonSutunlari, kisiSutunlari, makineSutunlari, planIsareti, sahipsizSutunu, tahtaIsleri, type Dizilim, type TahtaIsi, type TahtaSutunu,
} from './tahta.ts';
import { IS_TAKIBI, useIsTakibi } from './veri.ts';

// Üretim > İş panosu (5559): iş takibi ile istasyon sırası tek tahtada. İkisi ayrı okunur; biri okunamazsa öteki çizilir ve hangisinin
// okunamadığı yazar.
const kalan = (i: TahtaIsi): number => (bittiMi(i) || i.tur === 'butun' || i.p === null ? 0 : kalanMs(i.p, i.r));

export function TekTahta() {
  const { ayarlar, kisi, yetkiVar } = useArkon();
  const { tesis } = ayarlar;
  const onbellek = useQueryClient();
  const dar = useTelefon();
  const simdi = useSimdi(60000);
  const [wc, wcYaz, ortakTesis] = useTesisSecimi('planWc');
  const cihaz = acilanIstasyon(tesis, kisi, yetkiVar('prod.station')) || null;
  const v = useIsTakibi(cihaz);
  const islem = useSiraIslemleri(() => { void onbellek.invalidateQueries({ queryKey: IS_TAKIBI }); });
  // Sıra'nın eski adresiyle gelen kişi sıra sütunlarını görür; cihazdaki seçimi değişmez.
  const [arama] = useSearchParams();
  const siraAdresi = arama.get('bolum') === 'kuyruk';
  const [kayitli, kaydet] = useYerelSecim<Dizilim>('planKaynak', 'istasyon');
  const [gecici, geciciYaz] = useState<Dizilim | null>(siraAdresi && kayitli === 'durum' ? 'istasyon' : null);
  const secilen = gecici ?? kayitli;
  const dizilim = DIZILIMLER.includes(secilen) ? secilen : 'istasyon';
  const [bitenler, bitenlerYaz] = useState(false);
  const [karsilastir, karsilastirYaz] = useYerelSecim('planKarsilastir', false);
  const [duruslarAcik, duruslarAcikYaz] = useState(false);

  const okunuyor = <DurumKutusu durum="yukleniyor" />;
  const takipYenile = () => void v.refetch();
  if (!islem.hazir || (v.data === undefined && !v.isError)) return okunuyor;
  if (v.data === undefined && islem.hata && islem.paketler.length === 0) return <DurumKutusu durum="hata" hata={v.error} mesaj="İşler okunamadı." yenile={() => { takipYenile(); islem.yenile(); }} />;

  const istasyonlar = istasyonListesi(tesis, true);
  const tanimli = new Set(istasyonlar.map((x) => x.id));
  // İstasyonu tanımsız iş hiçbir iş merkezinde değildir; süzgeç onu gizlemez.
  const merkezde = (st: string): boolean => wc === '' || !tanimli.has(st) || istasyonBul(tesis, st).wc === wc;
  const takip = (v.data?.isler ?? []).filter((s) => merkezde(s.istasyon));
  const isler = tahtaIsleri(seritSirala(islem.paketler), islem.sonuclar, v.data?.isler ?? [], bitenler)
    // Bölünmüşün bütünü yalnız plan taslağını sıralayana ve yalnız istasyon sütununda çizilir: yapılabilecek tek işlem odur.
    .filter((i) => merkezde(isYeri(i).istasyon) && (i.tur !== 'butun' || (islem.planDuzenle && dizilim === 'istasyon')));
  const gorunen = gorunenIstasyonlar(istasyonlar, isler, wc, dar ? cihaz : null);
  const istasyonda = istasyonSutunlari(gorunen, isler);
  const sirali: TahtaSutunu[] = dizilim === 'makine' ? makineSutunlari(gorunen, isler) : dizilim === 'kisi' ? kisiSutunlari(islem.kisiler, gorunen.map((x) => x.id), isler) : istasyonda;

  const tahminler = new Map<string, Tahmin>(), geciken = new Set<string>(), planIsaretleri = new Map<string, { kisa: string; tam: string }>(), istasyonSirasi = new Map<string, number>();
  const tahminEt = (x: TahtaSutunu): Tahmin[] => {
    const l = x.isler.filter((i) => i.tur !== 'butun' && i.p !== null);
    const t = x.takvim === undefined ? [] : takvimle(x.takvim, l.map((i) => ({ ms: kalan(i) })), simdi, ayarlar);
    l.forEach((i, n) => {
      const p = i.p!, son = t[n], termin = terminCoz(p.due, p.createdAt);
      if (son === undefined || bittiMi(i)) return;
      tahminler.set(i.anahtar, son);
      if (termin && son.end && son.end > termin) geciken.add(i.anahtar);
    });
    return t;
  };
  const farklar = new Map<string, SiraSutunu['fark']>(), menuler = new Map<string, MenuOgesi[]>();
  for (const x of istasyonda) {
    const paketler = x.isler.flatMap((i): Pkg[] => (i.p === null || i.tur === 'butun' ? [] : [i.p]));
    const refler = planReferanslari(paketler);
    x.isler.filter((i) => i.tur !== 'butun').forEach((i, n) => {
      istasyonSirasi.set(i.anahtar, n + 1);
      const isaret = planIsareti(i.p, i.p === null ? undefined : refler.get(i.p));
      if (isaret !== null) planIsaretleri.set(i.anahtar, isaret);
    });
    const ozet = planFarkOzeti(refler.values());
    const farkli = ozet !== null && ozet.tur !== 'ayni';
    farklar.set(x.id, farkli ? { kisa: ozet.metin.split(':')[0]!, tam: ozet.metin } : null);
    const hazirlikSirali = paketler.some((p) => kuyrukSirasi(p) !== null);
    menuler.set(x.id, [
      ...(islem.kuyrukDuzenle ? [{ anahtar: 'don', baslik: 'Plan sırasına dön', simge: 'rotate' as const, pasif: !hazirlikSirali, pasifNedeni: 'Sıra elle değiştirilmemiş', sec: () => { islem.planaDon(x.id); } }] : []),
      ...(islem.planDuzenle ? [{ anahtar: 'oner', baslik: 'Bu sırayı plana öner', simge: 'gantt' as const, pasif: !farkli, pasifNedeni: 'Sıra planla aynı', sec: () => { islem.planaOner(x.id); } }] : []),
    ]);
  }
  const sutunlar = [...sahipsizSutunu(isler, tanimli), ...sirali].map((x): SiraSutunu => {
    const son = tahminEt(x).at(-1)?.end ?? null, sure = x.isler.reduce((t, i) => t + kalan(i), 0);
    const st = x.istasyon;
    return {
      ...x, not: x.isler.length === 0 ? '' : `${dakikaMetni(sure)}${son ? ` · biter ${gunAySaat(son)}` : ''}`, fark: st === undefined ? null : farklar.get(st) ?? null, menu: st === undefined ? [] : menuler.get(st) ?? [],
      durusta: st !== undefined && !!suankiDurus(st, simdi, ayarlar.planliDuruslar, tesis),
    };
  });

  const duruslar = ayarlar.planliDuruslar.filter((x) => x.active !== false).length;
  const durumda = dizilim === 'durum', durumNedeni = 'Durum sütunlarında kullanılmaz';
  const menu: MenuOgesi[] = [
    { anahtar: 'plan', baslik: karsilastir ? 'Plandaki yeri gizle' : 'Planla karşılaştır', simge: 'gantt', pasif: durumda, pasifNedeni: durumNedeni, sec: () => { karsilastirYaz(!karsilastir); } },
    { anahtar: 'biten', baslik: bitenler ? 'Tamamlananları gizle' : 'Tamamlananları göster', simge: 'check', pasif: durumda, pasifNedeni: durumNedeni, sec: () => { bitenlerYaz(!bitenler); } },
    { anahtar: 'durus', baslik: duruslar > 0 ? `Planlı duruşlar (${String(duruslar)})` : 'Planlı duruşlar', simge: 'clock', sec: () => { duruslarAcikYaz(true); } },
  ];
  const okunamadi = (mesaj: string, yenile: () => void) => <p className="tc-ip-bilgi" role="alert">{mesaj} <Dugme onClick={yenile}>Yeniden dene</Dugme></p>;
  return (
    <>
      {ortakTesis ? null : <IsMerkeziSuzgeci deger={wc} degistir={wcYaz} />}
      <IsPanosu veri={v.data === undefined ? null : { ...v.data, isler: takip }} ilkKapsam="hepsi"
        uyari={v.data === undefined ? okunamadi('İşlerin durumu okunamadı; yalnız istasyon sırası gösteriliyor.', takipYenile) : islem.hata ? okunamadi('İstasyon sırası okunamadı; sıra eski olabilir.', islem.yenile) : null}
        sira={{
          islem, dizilim, dizilimYaz: (d) => { geciciYaz(null); kaydet(d); }, sutunlar, isler, istasyonSirasi, tahminler, geciken, planIsaretleri, istasyonlar: gorunen.map((x) => x.id), menu, karsilastir,
        }} />
      {islem.pencereler}
      <Pencere acik={duruslarAcik} kapat={() => { duruslarAcikYaz(false); }} baslik="Planlı duruşlar" tur="yan" genis><PlanliDuruslar /></Pencere>
    </>
  );
}
