import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  OnRotaKaydetGovdesi, OnRotaMaddeleriCevabi, OnRotaMaddeleriKaydetGovdesi, OnRotaSecenekleriCevabi, OnRotaYazmaCevabi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import {
  CokSatir, degisenHucreler, DurumKutusu, Dugme, hucreMetni, KayitHatasi, Pencere, secenekEsle, Simge, Tablo, useBildirim, useHucreDuzeni, type DuzenSutunu, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  bosTaslak, degisiklikSayisi, eskiKritiklik, govdeye, hatalar as maddeHatalari, ISLEM_TURLERI, kayitliKritiklikler, kopyala, KRITIKLIKLER, kritiklikAdi,
  MADDE_SUTUNLARI, MADDE_TURLERI, opBagi, sonrakiNo, taslaktan, type MaddeAlani, type MaddeTaslagi,
} from './on-rota-madde.ts';
import { opHatalari, opKapali, opOku, opSutunlari, opYaz, sonrakiOpNo, type OpSutunu } from './on-rota-tablo.ts';
import { excelSatiri, MADDE_ALANI, OP_ALANI, SATIR_TURU_BASLIGI, TEK_TABLO_SUTUNLARI, tekTabloYapistir, type Ortak } from './tek-tablo.ts';
import {
  benzerdenOperasyonlar, bosOp, govdeKur, ilkDegerler, onerilerdenOperasyonlar, operasyonParcasi, sureBildirimi, sureleriUygula, type Degerler, type OnRota, type OpSatiri,
} from './on-rota-taslak.ts';
import { BenzerParcalarPenceresi } from './BenzerParcalarPenceresi.tsx';
import { KuralOnerileriPenceresi, oneriBildirimi } from './KuralOnerileriPenceresi.tsx';
import { SureOnerisiPenceresi } from './SureOnerisiPenceresi.tsx';
import { TakimOnerisiPenceresi } from './TakimOnerisiPenceresi.tsx';
import { takimBildirimi, takimlariUygula } from './takim-onerisi.ts';
import { IslemTuruPenceresi, MaddeFormu } from './OnRotaMaddeleri.tsx';
import './proses.css';

// Operasyon sırası ve eBOM maddeleri tek tabloda (4313 B, madde 6): madde "OP" hücresinde seçilen operasyonun altında durur, operasyonu
// tabloda olmayan madde "Genel maddeler"dedir. Satır türünün sormadığı hücre boş kalır (kutu çizilmez). Tek Kaydet bugünkü iki uca
// sırayla yazar: önce operasyonlar, dönen sürümle maddeler; ilki reddedilirse ikincisi gönderilmez.
type Satir = { k: string; tur: 'op'; o: OpSatiri } | { k: string; tur: 'madde'; t: MaddeTaslagi };

const SUTUNLAR = TEK_TABLO_SUTUNLARI;
const liste = (l: readonly string[]) => l.map((x) => ({ deger: x, baslik: x }));
const alanOf = (x: Satir, sutun: string): string | undefined => (x.tur === 'op' ? OP_ALANI[sutun as Ortak] : MADDE_ALANI[sutun as Ortak]);

let sayac = 0;
const yeniAnahtar = (): string => { sayac += 1; return `t${String(sayac)}`; };

// Excel'den yapıştırma (madde 7): operasyon ve madde satırları birlikte; önce kontrol, hatalı satır işaretlenir ve eklenmez.
function YapistirPenceresi({ ilk, d, kapat, ekle }: {
  ilk: string;
  d: { ilk: Degerler; ops: readonly OpSatiri[]; maddeler: readonly MaddeTaslagi[]; kayitli: ReadonlyMap<string, string>; s: OnRotaSecenekleriCevabi };
  kapat: () => void; ekle: (ops: OpSatiri[], maddeler: MaddeTaslagi[]) => void;
}) {
  const [metin, metinYaz] = useState(ilk);
  const sonuc = metin.trim() === '' ? null : tekTabloYapistir(metin, { ops: d.ops, maddeler: d.maddeler, s: d.s, yeniAnahtar });
  const yeniOp = sonuc?.satirlar.flatMap((x) => (x.tur === 'op' ? [x.o] : [])) ?? [];
  const yeniMadde = sonuc?.satirlar.flatMap((x) => (x.tur === 'madde' ? [x.t] : [])) ?? [];
  const opH = opHatalari({ ...d.ilk, operasyonlar: [...d.ops, ...yeniOp] }).hucre;
  const mH = maddeHatalari([...d.maddeler, ...yeniMadde], d.kayitli);
  type Y = NonNullable<typeof sonuc>['satirlar'][number] & { k: string; e: string | null };
  const satirlar: Y[] = (sonuc?.satirlar ?? []).map((x, i) => ({
    ...x, k: String(i),
    e: x.neden ?? (x.tur === 'op' ? Object.values(opH.get(x.o.k) ?? {})[0] : Object.values(mH.get(x.t.anahtar) ?? {})[0]) ?? null,
  }));
  const gecerli = satirlar.filter((x) => x.e === null);
  const hatali = satirlar.length - gecerli.length;
  const SUT: Sutun<Y>[] = [
    { anahtar: 'tur', baslik: SATIR_TURU_BASLIGI, kirilmaz: true, kartta: true, hucre: (x) => (x.tur === 'op' ? 'Operasyon' : 'Madde') },
    { anahtar: 'no', baslik: 'No', kirilmaz: true, kartta: true, hucre: (x) => (x.tur === 'op' ? `OP ${x.o.opNo}` : x.t.maddeNo) },
    // Neden tanımdan önce: telefonda kart kipinde de tam okunur, ekran dışında kalmaz.
    { anahtar: 'neden', baslik: 'Neden', kartta: true, kartTamSatir: true, hucre: (x) => (x.e === null ? '—' : <span className="tc-proses-om-hatali" role="alert">{x.e}</span>) },
    // Dar kartta değer etiketin yanında üç satıra bölünmesin: altına tam satır iner.
    { anahtar: 'tanim', baslik: 'Tanım / açıklama', kartta: true, kartTamSatir: true, hucre: (x) => <span>{(x.tur === 'op' ? x.o.tanim : x.t.aciklama) || '—'}</span> },
  ];
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik="Excel'den yapıştır"
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={gecerli.length === 0}
            onClick={() => { ekle(gecerli.flatMap((x) => (x.tur === 'op' ? [x.o] : [])), gecerli.flatMap((x) => (x.tur === 'madde' ? [x.t] : []))); }}>
            {gecerli.length} satırı ekle
          </Dugme>
        </>
      )}>
      <div className="tc-proses-om-yapistir tc-proses-tt-yapistir">
        <CokSatir etiket="Excel'den kopyaladığınız satırlar" rows={4} value={metin} onChange={(o) => { metinYaz(o.target.value); }}
          ipucu={`Başlık satırını da kopyalayın. "${SATIR_TURU_BASLIGI}" sütunu (Operasyon ya da Madde) ya da ayrı "Madde" sütunu satırın türünü söyler; ikisi de yoksa kritiklik, adet, işlem gibi madde alanı dolu satır maddedir.`} />
        {sonuc !== null && (
          <>
            <p className="tc-proses-not" role="status">
              {satirlar.length} satır ({yeniOp.length} operasyon, {yeniMadde.length} madde), {sonuc.sutunSayisi} sütun tanındı{sonuc.baslikli ? ' (başlıktan)' : ''}
              {hatali > 0 ? ` · ${String(hatali)} satır hatalı, eklenmez` : ''}{sonuc.tekrarlanan.length > 0 ? ` · aynı sütuna iki başlık: ${sonuc.tekrarlanan.join(', ')}` : ''}
            </p>
            <Tablo<Y> etiket="Yapıştırılan satırlar" sutunlar={SUT} satirlar={satirlar} satirAnahtari={(x) => x.k} />
          </>
        )}
      </div>
    </Pencere>
  );
}

export function OnRotaTekTablo({ r: canli }: { r: OnRota }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const secenekler = useQuery({ queryKey: anahtarlar.onRotaSecenekleri(), queryFn: () => api.get<OnRotaSecenekleriCevabi>('/proses/on-rota-secenekleri') });
  const maddeler = useQuery({ queryKey: anahtarlar.onRotaMaddeleri(canli.id), queryFn: () => api.get<OnRotaMaddeleriCevabi>(`/proses/on-rotalar/${String(canli.id)}/maddeler`) });
  const [ops, opsYaz] = useState<OpSatiri[] | null>(null);
  const [mad, madYaz] = useState<MaddeTaslagi[] | null>(null);
  const { kayit: r, yeni: yeniOps } = useAcilisParcasi(canli, operasyonParcasi, ops !== null);
  const { kayit: maddeKaydi, yeni: yeniMaddeler } = useAcilisParcasi(maddeler.data, (v) => v?.maddeler, mad !== null);
  const [cakisma, hataYaz] = useState<string | null>(null);
  const ilk = useMemo(() => ilkDegerler(r, null), [r]);
  const sunucuMadde = useMemo(() => (maddeKaydi?.maddeler ?? []).map((m) => taslaktan(m, `s${String(m.maddeNo)}`)), [maddeKaydi]);
  const [form, formYaz] = useState<string | null>(null);
  const [turSecili, turSeciliYaz] = useState<readonly MaddeTaslagi[] | null>(null);
  const [yapistirilan, yapistirilanYaz] = useState<string | null>(null);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [kismi, kismiYaz] = useState<string | null>(null);
  const [benzerAcik, benzerAcikYaz] = useState(false);
  const [oneriAcik, oneriAcikYaz] = useState(false);
  const [sureAcik, sureAcikYaz] = useState(false);
  const [takimAcik, takimAcikYaz] = useState(false);
  const [opKimlik, opKimlikYaz] = useState(yeniIstekKimligi);
  const [maddeKimlik, maddeKimlikYaz] = useState(yeniIstekKimligi);
  const opListe = ops ?? ilk.operasyonlar;
  const maddeListe = mad ?? sunucuMadde;
  const s = useMemo(() => secenekler.data ?? { operasyonTipleri: [], istasyonlar: [], makineler: [] }, [secenekler.data]);
  const opSut = useMemo(() => opSutunlari(s), [s]);
  const kayitli = useMemo(() => kayitliKritiklikler(sunucuMadde), [sunucuMadde]);
  const opNolari = useMemo(() => new Map(opListe.map((o) => [o.opNo.trim(), o])), [opListe]);

  // Madde satırının sütun tanımı: seçmeli hücreler listeden; kayıtlı eski kritiklik yalnız kendi satırında "(eski)" seçeneğidir.
  const maddeSutunu = (t: MaddeTaslagi, a: MaddeAlani, temel: DuzenSutunu): DuzenSutunu => {
    if (a === 'kritiklik') {
      return {
        ...temel, tur: 'secim', acilir: true,
        secenekler: [...KRITIKLIKLER.map((k) => ({ deger: k.deger, baslik: `${k.deger} · ${k.baslik}` })), ...(eskiKritiklik(t, kayitli) ? [{ deger: t.kritiklik.trim(), baslik: `${t.kritiklik.trim()} (eski)` }] : [])],
      };
    }
    if (a === 'operasyon') return { ...temel, tur: 'secim', acilir: true, secenekler: opListe.map((o) => ({ deger: o.opNo, baslik: `OP ${o.opNo}` })) };
    if (a === 'tur') return { ...temel, tur: 'secim', secenekler: liste(MADDE_TURLERI) };
    if (a === 'islemTuru') return { ...temel, tur: 'secim', secenekler: liste(ISLEM_TURLERI) };
    if (a === 'tezgah') return { ...temel, tur: 'secim', secenekler: s.istasyonlar.map((x) => ({ deger: x.kod, baslik: x.ad })) };
    const m = MADDE_SUTUNLARI.find((x) => x.anahtar === a);
    return { ...temel, tur: m?.uzun ? 'uzun' : m?.tur === 'metin' ? 'metin' : 'sayi' };
  };
  const satirSutunu = (x: Satir, sutun: Ortak): DuzenSutunu | null => {
    const b = SUTUNLAR.find((y) => y.anahtar === sutun)!;
    const temel: DuzenSutunu = { anahtar: sutun, baslik: b.baslik };
    if (x.tur === 'op') {
      const a = OP_ALANI[sutun];
      const o = a === undefined ? undefined : opSut.find((y) => y.anahtar === a);
      return o === undefined ? null : { ...o, anahtar: sutun, baslik: b.baslik };
    }
    const a = MADDE_ALANI[sutun];
    return a === undefined ? null : maddeSutunu(x.t, a, temel);
  };

  // Tablo sırası: her operasyonun ardından ona bağlı maddeler; operasyonu tabloda olmayan maddeler en sonda.
  const satirlar: Satir[] = useMemo(() => {
    const bagli = (o: OpSatiri) => maddeListe.filter((t) => opNolari.get(opBagi(t.operasyon)) === o).map((t): Satir => ({ k: `m-${t.anahtar}`, tur: 'madde', t }));
    return [
      ...opListe.flatMap((o): Satir[] => [{ k: `o-${o.k}`, tur: 'op', o }, ...bagli(o)]),
      ...maddeListe.filter((t) => !opNolari.has(opBagi(t.operasyon))).map((t): Satir => ({ k: `m-${t.anahtar}`, tur: 'madde', t })),
    ];
  }, [opListe, maddeListe, opNolari]);

  const oku = (x: Satir, sutun: string): string => {
    const a = alanOf(x, sutun);
    if (a === undefined) return '';
    return x.tur === 'op' ? opOku(x.o, a, s) : x.t[a as MaddeAlani];
  };
  const opDegistir = (f: (l: OpSatiri[]) => OpSatiri[]) => { opsYaz((l) => f(l ?? ilk.operasyonlar)); };
  const maddeDegistir = (f: (l: MaddeTaslagi[]) => MaddeTaslagi[]) => { madYaz((l) => f(l ?? sunucuMadde)); };
  const maddeHucresi = (anahtar: string, a: MaddeAlani, deger: string) => { maddeDegistir((l) => l.map((t) => (t.anahtar === anahtar ? { ...t, [a]: deger } : t))); };
  const duzenSutunlari = useMemo(() => SUTUNLAR.map((x): DuzenSutunu => ({ anahtar: x.anahtar, baslik: x.baslik, ...(x.anahtar === 'makineler' ? { kilitli: true } : {}) })), []);
  // Hücre düzeni sütun başına tek tanım bilir; seçenekler satır türüne göre değiştiği için düzene seçimli hücrenin başlığı verilir,
  // yazılan başlık satırın kendi seçenekleriyle değere çevrilir.
  const duzenOku = (x: Satir, sutun: string): string => { const ss = satirSutunu(x, sutun as Ortak); return ss === null ? '' : hucreMetni(ss, oku(x, sutun)); };
  const duzen = useHucreDuzeni<Satir>({
    satirlar, sutunlar: duzenSutunlari, satirAnahtari: (x) => x.k, oku: duzenOku, yazabilir: secenekler.isSuccess,
    etiket: (x) => (x.tur === 'op' ? `OP ${x.o.opNo}` : `Madde ${x.t.maddeNo}`),
    kapali: (x, sutun) => { const a = alanOf(x, sutun); return a === undefined || (x.tur === 'op' && opKapali(x.o, a, s)); },
    yaz: (k, sutun, deger) => {
      const x = satirlar.find((y) => y.k === k);
      const a = x === undefined ? undefined : alanOf(x, sutun);
      const ss = x === undefined ? null : satirSutunu(x, sutun as Ortak);
      if (x === undefined || a === undefined || ss === null) return;
      const v = ss.tur === 'secim' ? (secenekEsle(deger, ss.secenekler ?? []) ?? deger.trim()) : deger;
      if (x.tur === 'op') opDegistir((l) => l.map((o) => (o.k === x.o.k ? opYaz(o, a, v, s) : o)));
      else maddeHucresi(x.t.anahtar, a as MaddeAlani, v);
    },
  });
  // Yeni satır çizildikten sonra ilk hücresi açılır (hücre düzeni satırı ancak listede görünce açar).
  const [acilacak, acilacakYaz] = useState<{ k: string; sutun: Ortak } | null>(null);
  // Tablo 22 sütunla yana kayar; sağda görünmeyen sütun varken ipucu düğmesi çıkar (Arayüz bakışı D2 b1).
  const kapRef = useRef<HTMLDivElement>(null);
  const [sagdaVar, sagdaVarYaz] = useState(false);
  const hazir = !secenekler.isPending && !maddeler.isPending;
  useEffect(() => {
    const kap = kapRef.current?.querySelector<HTMLElement>('.tc-tablo-kap');
    if (!hazir || !kap) return undefined;
    const olc = () => { sagdaVarYaz(kap.scrollLeft + kap.clientWidth < kap.scrollWidth - 2); };
    olc();
    kap.addEventListener('scroll', olc, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(olc);
    ro?.observe(kap);
    return () => { kap.removeEventListener('scroll', olc); ro?.disconnect(); };
  }, [hazir]);
  const sagaKaydir = () => {
    const kap = kapRef.current?.querySelector<HTMLElement>('.tc-tablo-kap');
    kap?.scrollBy?.({ left: Math.round(kap.clientWidth * 0.8), behavior: 'smooth' });
  };
  useEffect(() => {
    if (acilacak !== null && satirlar.some((x) => x.k === acilacak.k)) { duzen.ac(acilacak.k, acilacak.sutun); acilacakYaz(null); }
  }, [acilacak, satirlar, duzen]);

  const opH = useMemo(() => opHatalari({ ...ilk, operasyonlar: opListe }), [ilk, opListe]);
  const mH = useMemo(() => maddeHatalari(maddeListe, kayitli), [maddeListe, kayitli]);
  const hataOf = (x: Satir, sutun: string): string | undefined => {
    const a = alanOf(x, sutun);
    if (a === undefined) return undefined;
    return x.tur === 'op' ? opH.hucre.get(x.o.k)?.[a as OpSutunu] : mH.get(x.t.anahtar)?.[a as MaddeAlani];
  };
  const opSutunAdlari = opSut.map((x) => x.anahtar);
  const opDegisen = ops === null ? new Map<string, Set<string>>() : degisenHucreler(ops, ilk.operasyonlar, (o) => o.k, opSutunAdlari, (o, a) => opOku(o, a, s));
  const maddeDegisen = mad === null ? new Map<string, Set<string>>()
    : degisenHucreler(mad, sunucuMadde, (t) => t.anahtar, MADDE_SUTUNLARI.map((x) => x.anahtar), (t, a) => t[a as MaddeAlani]);
  const degistiMi = (x: Satir, sutun: string): boolean => {
    const a = alanOf(x, sutun);
    if (a === undefined) return false;
    return x.tur === 'op' ? opDegisen.get(x.o.k)?.has(a) ?? false : maddeDegisen.get(x.t.anahtar)?.has(a) ?? false;
  };
  const opSilinen = ops === null ? 0 : ilk.operasyonlar.filter((o) => !ops.some((x) => x.k === o.k)).length;
  const opDegisiklik = opDegisen.size + opSilinen;
  const maddeDegisiklik = mad === null ? 0 : degisiklikSayisi(mad, sunucuMadde);
  const degisiklik = opDegisiklik + maddeDegisiklik;
  const kirli = degisiklik > 0;
  const hataSayisi = opH.hucre.size + mH.size + (opH.genel === null ? 0 : 1);

  const geriAl = () => { duzen.kapat(); opsYaz(null); madYaz(null); kismiYaz(null); hataYaz(null); };
  const kaydet = async () => {
    if (hataSayisi > 0) { bildirim.bildir('hata', 'Hatalı hücre var; kırmızı hücreleri düzeltin.'); return; }
    gonderiliyorYaz(true);
    hataYaz(null);
    let opYazildi = false;
    try {
      // İki liste ayrı okunur, sürüm ortaktır: yazılacak listelerden biri eskiyse eski sürüm gider ve sunucu ikisini de reddeder.
      let surum = Math.min(...(opDegisiklik > 0 ? [r.surum] : []), ...(maddeDegisiklik > 0 && maddeKaydi !== undefined ? [maddeKaydi.surum] : []));
      if (opDegisiklik > 0) {
        const govde: OnRotaKaydetGovdesi = { surum, ...govdeKur({ ...ilk, operasyonlar: opListe }, (id) => s.operasyonTipleri.find((t) => String(t.id) === id)?.ad) };
        const c = await tekrarKorumaliGonder((d) => api.post<OnRotaYazmaCevabi>(`/proses/on-rotalar/${String(r.id)}/kaydet`, govde,
          { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }), { istekKimligi: opKimlik });
        opKimlikYaz(yeniIstekKimligi());
        surum = c.surum;
        opYazildi = true;
      }
      if (maddeDegisiklik > 0) {
        const govde: OnRotaMaddeleriKaydetGovdesi = { surum, maddeler: maddeListe.map(govdeye) };
        await tekrarKorumaliGonder((d) => api.post<OnRotaYazmaCevabi>(`/proses/on-rotalar/${String(r.id)}/maddeler/kaydet`, govde,
          { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }), { istekKimligi: maddeKimlik });
        maddeKimlikYaz(yeniIstekKimligi());
      }
      await istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() });
      geriAl();
      bildirim.bildir('tamam', `${r.tanim} operasyonları ve maddeleri kaydedildi.`);
    } catch (e) {
      if (opYazildi) {
        // Operasyonlar yazıldı: taslağı kayıtlıya döner; maddeler ekranda kalır, yeni sürümle yeniden Kaydet'e basılır.
        await istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() });
        opsYaz(null);
        kismiYaz(`Operasyonlar kaydedildi; maddeler kaydedilmedi: ${hataIletisi(e, 'Maddeler kaydedilemedi.')} Maddeler ekranda duruyor, yeniden Kaydet'e basın.`);
      } else {
        const ileti = hataIletisi(e, opDegisiklik > 0 ? 'Operasyonlar kaydedilemedi; maddeler gönderilmedi.' : 'Maddeler kaydedilemedi.');
        if (eskiSurumHatasiMi(e)) { kismiYaz(null); hataYaz(ileti); void istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() }); }
        else bildirim.bildir('hata', ileti);
      }
    } finally {
      gonderiliyorYaz(false);
    }
  };

  if (secenekler.isPending || maddeler.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (secenekler.isError) return <DurumKutusu durum="hata" hata={secenekler.error} yenile={() => { void secenekler.refetch(); }} />;
  if (maddeler.isError) return <DurumKutusu durum="hata" hata={maddeler.error} yenile={() => { void maddeler.refetch(); }} />;

  const hucreCiz = (y: Satir, x: Ortak): ReactNode => {
    const ss = satirSutunu(y, x);
    // Satır türünün sormadığı hücre boştur: tablonun "girilmemiş" tiresi de çizilmez (Arayüz bakışı).
    if (ss === null) return <span className="tc-proses-tt-sorulmaz" aria-hidden="true" />;
    const ic = duzen.hucre(y, ss, { hata: hataOf(y, x), degisti: degistiMi(y, x) });
    if (x === 'no') return <span className="tc-proses-tt-no" data-tur={y.tur}><Simge ad={y.tur === 'op' ? 'route' : 'list'} boyut="k" />{ic}</span>;
    if (x === 'opBag' && y.tur === 'madde' && y.t.operasyon.trim() !== '' && !opNolari.has(opBagi(y.t.operasyon))) {
      return <span className="tc-proses-tt-uyari">{ic}<small>Operasyon tabloda yok</small></span>;
    }
    if (x === 'kritiklik' && y.tur === 'madde' && eskiKritiklik(y.t, kayitli)) return <span className="tc-proses-tt-uyari">{ic}<small>eski serbest sayı</small></span>;
    return ic;
  };
  const SUT: Sutun<Satir>[] = [
    ...SUTUNLAR.map((x): Sutun<Satir> => ({
      anahtar: x.anahtar, baslik: x.baslik, kirilmaz: x.anahtar === 'no' || x.anahtar === 'opBag', sabit: x.anahtar === 'no' ? 'sol' : undefined,
      hizala: x.sayi ? 'sag' : undefined, kartta: ['no', 'tip', 'tanim', 'kritiklik', 'ayar', 'birim'].includes(x.anahtar) ? true : undefined,
      csv: (y) => (y.tur === 'madde' && x.anahtar === 'kritiklik' ? kritiklikAdi(y.t.kritiklik) ?? y.t.kritiklik : oku(y, x.anahtar)),
      hucre: (y) => hucreCiz(y, x.anahtar),
    })),
    {
      anahtar: 'eylem', baslik: '', csv: false, kirilmaz: true, kartta: true, sabit: 'sag',
      hucre: (y) => (y.tur === 'op'
        ? <Dugme simge="trash" aria-label={`OP ${y.o.opNo} satırını sil`} onClick={() => { duzen.kapat(); opDegistir((l) => l.filter((o) => o.k !== y.o.k)); }} />
        : (
          <span className="tc-proses-nc-eylem">
            <Dugme simge="edit" aria-label={`Madde ${y.t.maddeNo} formda düzenle`} onClick={() => { duzen.kapat(); formYaz(y.t.anahtar); }} />
            <Dugme simge="trash" aria-label={`Madde ${y.t.maddeNo} satırını sil`} onClick={() => { duzen.kapat(); maddeDegistir((l) => l.filter((t) => t.anahtar !== y.t.anahtar)); }} />
          </span>
        )),
    },
  ];
  const grupYolu = (y: Satir): readonly string[] => {
    const o = y.tur === 'op' ? y.o : opNolari.get(opBagi(y.t.operasyon));
    return [o === undefined ? 'genel' : `op-${o.k}`];
  };
  const grupBasligi = (yol: readonly string[]): string => {
    const o = opListe.find((x) => `op-${x.k}` === yol[0]);
    if (o === undefined) return 'Genel maddeler (operasyona bağlı değil)';
    const tip = opOku(o, 'tip', s);
    return [`OP ${o.opNo}`, s.operasyonTipleri.find((t) => t.kod === tip)?.ad ?? (tip || null), o.tanim.trim() || null].filter(Boolean).join(' · ');
  };
  const maddeler2 = (secili: readonly Satir[]) => secili.flatMap((y) => (y.tur === 'madde' ? [y.t] : []));
  const toplu = {
    eylemler: [
      { anahtar: 'kopyala', baslik: 'Maddeleri kopyala', simge: 'layers' as const, yap: (x: readonly Satir[]) => { maddeDegistir((l) => kopyala(l, maddeler2(x), yeniAnahtar)); } },
      { anahtar: 'islem-turu', baslik: 'İşlem türünü değiştir', simge: 'edit' as const, yap: (x: readonly Satir[]) => { if (maddeler2(x).length > 0) turSeciliYaz(maddeler2(x)); } },
      {
        anahtar: 'sil', baslik: 'Sil', simge: 'trash' as const, ton: 'tehlike' as const,
        yap: (x: readonly Satir[]) => {
          const k = new Set(x.map((y) => y.k));
          duzen.kapat();
          opDegistir((l) => l.filter((o) => !k.has(`o-${o.k}`)));
          maddeDegistir((l) => l.filter((t) => !k.has(`m-${t.anahtar}`)));
        },
      },
    ],
  };
  const ilkHata = satirlar.map((y) => ({ y, e: SUTUNLAR.map((x) => hataOf(y, x.anahtar)).find((e) => e !== undefined) })).find((x) => x.e !== undefined);
  const eskiSayisi = maddeListe.filter((t) => eskiKritiklik(t, kayitli)).length;
  const ilkEski = maddeListe.find((t) => eskiKritiklik(t, kayitli));
  const yetim = maddeListe.filter((t) => t.operasyon.trim() !== '' && !opNolari.has(opBagi(t.operasyon))).length;
  const formdaki = form === null ? undefined : maddeListe.find((t) => t.anahtar === form);
  // Excel Türkçe açar (noktalı virgül, BOM); tek sayfa, satırlar ekrandaki sırayla.
  const excelIndir = () => {
    csvIndir(`${r.tanim} operasyonlar ve maddeler`, [SATIR_TURU_BASLIGI, ...SUTUNLAR.map((x) => x.baslik)],
      satirlar.map((y) => excelSatiri(y.tur, (x) => (satirSutunu(y, x) === null ? null : duzenOku(y, x)))));
  };
  const yapistirAc = (m: string) => { if (m.trim() !== '') yapistirilanYaz(m); };
  const yeniOp = () => {
    const o = bosOp(sonrakiOpNo(opListe));
    opDegistir((l) => [...l, o]);
    acilacakYaz({ k: `o-${o.k}`, sutun: 'tip' });
  };
  const yeniMadde = () => {
    const t = bosTaslak(yeniAnahtar(), sonrakiNo(maddeListe));
    maddeDegistir((l) => [...l, t]);
    acilacakYaz({ k: `m-${t.anahtar}`, sutun: 'tanim' });
  };
  return (
    <section className="tc-proses-oo" aria-label={`${r.tanim} operasyonlar ve maddeler`}>
      <div className="tc-proses-om-baslik">
        <h4>Operasyonlar ve eBOM maddeleri</h4>
        <small>{opListe.length} operasyon · {maddeListe.length} madde{kirli ? ' · kaydedilmemiş değişiklik var' : ''}</small>
        <div className="tc-proses-nc-eylem">
          <Dugme simge="upload" onClick={() => { yapistirilanYaz(''); }}>Excel'den yapıştır</Dugme>
          <Dugme simge="download" disabled={satirlar.length === 0} onClick={excelIndir}>Excel'e indir</Dugme>
          <Dugme simge="layers" disabled={r.malzeme === null} onClick={() => { benzerAcikYaz(true); }}
            {...(r.malzeme === null ? { title: 'Parça kartı olmayan ön rotada benzer parça aranamaz.' } : {})}>Benzer parçadan</Dugme>
          <Dugme simge="bolt" onClick={() => { oneriAcikYaz(true); }}>Kurallardan öner</Dugme>
          <Dugme simge="clock" disabled={r.malzeme === null} onClick={() => { sureAcikYaz(true); }}
            {...(r.malzeme === null ? { title: 'Parça kartı olmayan ön rotada süre önerilmez.' } : {})}>Süre öner</Dugme>
          <Dugme simge="takim" disabled={r.malzeme === null} onClick={() => { takimAcikYaz(true); }}
            {...(r.malzeme === null ? { title: 'Parça kartı olmayan ön rotada takım önerilmez.' } : {})}>Takım öner</Dugme>
          {/* Pasif düğmenin ipucu dokunmatikte görünmez (Arayüz ön bakışı): neden yanında yazılır. */}
          {r.malzeme === null && <small>Parça kartı yok: benzer parça, süre ve takım önerisi kartın 3B modelinden bulunur.</small>}
          {kirli && <Dugme simge="x" onClick={geriAl}>Değişiklikleri geri al</Dugme>}
          <Dugme tur="birincil" simge="check" disabled={!kirli} yukleniyor={gonderiliyor} onClick={() => { void kaydet(); }}>
            {kirli ? `Kaydet (${String(degisiklik)} değişiklik)` : 'Kaydet'}
          </Dugme>
        </div>
      </div>
      {r.durum === 'onayli' && kirli && <p className="tc-proses-not">Onaylı ön rota kaydedilince taslağa döner ve yeniden onay ister.</p>}
      <p className="tc-proses-om-ipucu" data-genis="">
        Hücreye basınca yazılır: Enter alttaki satıra, Tab sağdaki hücreye geçer, Esc vazgeçer. Madde, OP hücresinde seçilen operasyonun altına geçer; boş hücre o satırda sorulmaz. Yeni satır girişinde Ctrl+V Excel'den yapıştırır.
      </p>
      <p className="tc-proses-om-ipucu" data-dar="">Maddeyi kalem düğmesiyle formda düzenleyin; operasyonu "Düzenle" ile.</p>
      {kismi !== null && <p className="tc-proses-uyari" data-ton="hata" role="alert">{kismi}</p>}
      <KayitHatasi ileti={cakisma} yenile={yeniOps || yeniMaddeler ? geriAl : undefined} yazilanDurur />
      {(ilkHata !== undefined || opH.genel !== null) && (
        <p className="tc-proses-uyari" data-ton="hata" role="alert">
          {hataSayisi} satırda hatalı hücre var; kaydetmeden önce kırmızı hücreleri düzeltin. {opH.genel ?? (ilkHata === undefined ? '' : `${ilkHata.y.tur === 'op' ? `OP ${ilkHata.y.o.opNo}` : `Madde ${ilkHata.y.t.maddeNo}`} · ${ilkHata.e ?? ''}`)}
        </p>
      )}
      {(eskiSayisi > 0 || yetim > 0) && (
        <p className="tc-proses-uyari" data-ton="uyari" role="status">
          {[
            eskiSayisi > 0 ? `${String(eskiSayisi)} maddede eski serbest kritiklik sayısı var; değişmedikçe kayıt geçer, 1 Kritik, 2 Önemli ya da 3 Standart seçince düzelir.` : null,
            yetim > 0 ? `${String(yetim)} maddenin operasyonu tabloda yok; Genel maddelerde duruyor, OP hücresinden seçin.` : null,
          ].filter(Boolean).join(' ')}
          {ilkEski !== undefined && (
            <Dugme simge="chev-right" onClick={() => { acilacakYaz({ k: `m-${ilkEski.anahtar}`, sutun: 'kritiklik' }); }}>
              Madde {ilkEski.maddeNo} satırına git
            </Dugme>
          )}
        </p>
      )}
      <div ref={kapRef} className="tc-proses-tt-kap">
        {sagdaVar && (
          <div className="tc-proses-tt-kayar">
            <Dugme simge="chev-right" onClick={sagaKaydir}>Sağdaki sütunlar</Dugme>
          </div>
        )}
        <Tablo<Satir> etiket="Operasyonlar ve maddeler" sabitSira kip="kaydir" sutunlar={SUT} satirlar={satirlar} satirAnahtari={(y) => y.k}
          grup={{ yol: grupYolu, baslik: grupBasligi }} toplu={toplu}
          serit={(y) => ((y.tur === 'op' ? opH.hucre.has(y.o.k) : mH.has(y.t.anahtar)) ? 'hata' : y.tur === 'op' ? 'bilgi' : null)}
          bosMesaj="Operasyon ve madde yok. Aşağıdan ekleyin." />
      </div>
      <div className="tc-proses-tt-giris">
        <button type="button" className="tc-proses-om-giris" onClick={yeniOp} onPaste={(o) => { const m = o.clipboardData.getData('text/plain'); if (m.trim() !== '') { o.preventDefault(); yapistirAc(m); } }}>
          <Simge ad="plus" /><span className="tc-proses-om-giris-no">OP {sonrakiOpNo(opListe)}</span><span>Yeni operasyon</span>
        </button>
        <button type="button" className="tc-proses-om-giris" onClick={yeniMadde} onPaste={(o) => { const m = o.clipboardData.getData('text/plain'); if (m.trim() !== '') { o.preventDefault(); yapistirAc(m); } }}>
          <Simge ad="plus" /><span className="tc-proses-om-giris-no">{sonrakiNo(maddeListe)}</span><span>Yeni madde</span>
        </button>
      </div>
      {formdaki !== undefined && (
        <MaddeFormu t={formdaki} hata={mH.get(formdaki.anahtar) ?? {}} eski={eskiKritiklik(formdaki, kayitli)} kapat={() => { formYaz(null); }}
          yaz={(a, deger) => { maddeHucresi(formdaki.anahtar, a, deger); }} />
      )}
      {yapistirilan !== null && (
        <YapistirPenceresi ilk={yapistirilan} d={{ ilk, ops: opListe, maddeler: maddeListe, kayitli, s }} kapat={() => { yapistirilanYaz(null); }}
          ekle={(o, m) => { if (o.length > 0) opDegistir((l) => [...l, ...o]); if (m.length > 0) maddeDegistir((l) => [...l, ...m]); yapistirilanYaz(null); }} />
      )}
      {benzerAcik && r.malzeme !== null && (
        <BenzerParcalarPenceresi malzeme={{ id: r.malzeme.id, kod: r.malzeme.kod }} mevcutOperasyon={opListe.length}
          al={(p) => { opDegistir(() => benzerdenOperasyonlar(p)); }} kapat={() => { benzerAcikYaz(false); }} />
      )}
      {oneriAcik && (
        <KuralOnerileriPenceresi baslik={r.malzeme?.kod ?? r.tanim} mevcut={opListe} kapat={() => { oneriAcikYaz(false); }}
          girdi={{ malzemeNo: r.malzeme?.id ?? null, hamMalzeme: r.hamMalzeme ?? '', sartnameNotu: r.sartnameNotu ?? '', notlar: r.notlar ?? '', sertifikalar: r.sertifikalar }}
          ekle={(secilen) => {
            const { operasyonlar, sigmayan } = onerilerdenOperasyonlar(opListe, secilen, s.istasyonlar);
            opDegistir(() => operasyonlar);
            bildirim.bildir(sigmayan > 0 ? 'uyari' : 'tamam', oneriBildirimi(secilen.length, sigmayan));
          }} />
      )}
      {sureAcik && r.malzeme !== null && (
        <SureOnerisiPenceresi baslik={r.malzeme.kod} malzemeNo={r.malzeme.id} operasyonlar={opListe} tipler={s.operasyonTipleri} salt={false}
          kapat={() => { sureAcikYaz(false); }}
          uygula={(u) => { opDegistir((l) => sureleriUygula(l, u)); bildirim.bildir('tamam', sureBildirimi(u)); }} />
      )}
      {takimAcik && r.malzeme !== null && (
        <TakimOnerisiPenceresi baslik={r.malzeme.kod} malzemeNo={r.malzeme.id} operasyonlar={opListe} tipler={s.operasyonTipleri} salt={false}
          kapat={() => { takimAcikYaz(false); }}
          uygula={(u) => { opDegistir((l) => takimlariUygula(l, u)); bildirim.bildir('tamam', takimBildirimi(u)); }} />
      )}
      {turSecili !== null && (
        <IslemTuruPenceresi sayi={turSecili.length} kapat={() => { turSeciliYaz(null); }}
          uygula={(deger) => { const k = new Set(turSecili.map((t) => t.anahtar)); maddeDegistir((l) => l.map((t) => (k.has(t.anahtar) ? { ...t, islemTuru: deger } : t))); turSeciliYaz(null); }} />
      )}
    </section>
  );
}
