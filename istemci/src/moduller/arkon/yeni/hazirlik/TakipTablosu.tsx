import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Dugme, GorunumSekmeleri, Ilerleme, Menu, OnayPenceresi, Simge, sutunSuzgeciUygula, Tablo, type MenuOgesi, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { duzenCoz, useTabloDuzeni } from '../../../../ortak/veri/tablo-tercihi.ts';
import type { HazirlikCevabi, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ilkParcaKarari } from '../../../../../../arkon/web/src/data/ilk-parca.ts';
import { paketleriGrupla, type GrupAdi, type PaketGrubu } from '../../../../../../arkon/web/src/data/paket-grup.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { YOK, sayi } from '../cekirdek/bicim.ts';
import { IS_DURUMLARI } from '../cekirdek/sabitler.ts';
import type { HazirlikSatiri } from '../operator/HazirlikListesi.tsx';
import { BeklemeCipi, Cip } from './denetimler.tsx';
import { MADDE_SIRASI, hazirlikBeklenir, paketHazirligi } from './HazirlikTakibi.tsx';
import {
  IS_DURUMU_ADI, PAKET_DURUMLARI, TAKIP_SUZGECLERI, calisiyorMu, eksikleGonderildi, uyariylaGonderildi, geriCekilebilir, isHali, takipSuzgeciOku, topluGeriCekilebilir, takipEmirleri,
  type AdimDilimi, type IsDurumu, type IsHali, type TakipSatiri, type TakipSuzgeci,
} from './kurallar.ts';
import { sayfaAdresi } from '../adresler.ts';
import { kmDoldurulabilir, kmPlanBagsiz } from './km-cizim.ts';
import {
  HUCRE_GORUNUMU, MADDE_SUTUNLARI, SUTUNLAR, emirAdedi, emirHucresi, enKotuIlkParca, gizliOku, gizliYazi, hucreOzeti, kisiBilgisi, makineEtiketi, makineMetni, ozelSutunMu,
  ilkParcaDurumu, planBilgisi, sorunluMu, type EmirAdedi, type KisiBilgisi, type MakineEtiketi, type SonKisi, type HucreDurumu, type IlkParcaDurumu, type SutunAnahtari, type SutunSecenegi,
} from './HazirlikOzeti.ts';
import { PlanCipi } from './PlanCipi.tsx';
import { topluGonderilebilir } from './toplu.ts';
import { cizimBekliyor } from './malzeme-cizimi.ts';
import type { Pkg, Plant, Result, Ton } from './tipler.ts';

// 3111, 3606-2: Üretim Terminali Hazırlık'ın tek listesi. Emir (ya da seçilen grup) başlığı altında her adım tek satır: adım, paket,
// hazırlık (durum ve eksik maddelerin adı), üretim. Seçilenler terminale toplu gönderilir, benzer paketten ya da Kalite Merkezi'nden
// doldurulur, operatörden geri çekilir (pencereler TopluPencereler.tsx'te; yazma ve yetki öncekiyle aynı).
// Bütün maddeleri ızgarada görmek Adım Durumu sayfasındadır; burada yalnız eksik ve uyarılı maddeler adıyla görünür.
interface Ozellikler {
  paketler: readonly Pkg[];
  sonuclar: Readonly<Record<string, Result>>;
  hazirlik: ReadonlyMap<number, HazirlikCevabi>;
  // Okuma bitti mi (başarıyla ya da değil): bitmeden hücrenin yeri ayrılır, bittikten sonra veri yoksa hiçbir şey çizilmez.
  hazirlikOkundu: boolean;
  suz: TakipSuzgeci;
  suzYaz: (d: TakipSuzgeci) => void;
  // Süzgeç menüsündeki "Eksik madde" seçimi; boşsa süzülmez.
  eksikMadde: HazirlikMaddesi | '';
  grup: PaketGrubu;
  grupAdi?: GrupAdi;
  yayinlar: boolean;
  seciliId: string | null;
  // Madde çipi paketin ilgili sekmesini açar: talimat "Talimat ve adımlar", ötekiler "Terminale gönder" (maddeler orada).
  ac: (p: Pkg, sekme?: 'steps' | 'pub', tiklanan?: HTMLElement) => void;
  geriCekSor: (l: readonly Pkg[], toplu: boolean) => void;
  duzenler: boolean;
  // 4487: Kalite onayı bekleyen satırda Onayla (pkg.approve); onay Hazırlık'ın Kalite onayı sekmesinde verilir.
  onaylar: boolean;
  // Hiç paket yokken boş durumdaki "Yeni paket" (yetki duzenler).
  yeni: () => void;
  gonderSor: (l: readonly Pkg[]) => void;
  benzerSor: (l: readonly Pkg[]) => void;
  kmDoldurSor: (l: readonly Pkg[]) => void;
  kmYenileSor: (l: readonly Pkg[]) => void;
  // 4386: makine adı tesisten, terminaldeki son kişi durum kayıtlarından (paket kimliğine göre).
  tesis: Plant;
  sonKisiler: ReadonlyMap<string, SonKisi>;
  // 4487 B: iş paketi sağ panelde açıkken tablo daralır; yalnız operasyon ve durum kalır (seçim ve süzgeç yerinde).
  dar?: boolean;
}

const saat = (ms: number) => new Date(ms).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const IS_DURUMU_TONU: Readonly<Record<IsDurumu, Ton>> = {
  hazirlanacak: 'idle', eksik: 'stop', uyarili: 'hold', kalite: 'hold', hazir: 'run', terminalde: 'run', biten: 'done',
};
const DILIM_ADI: Readonly<Record<AdimDilimi, string>> = {
  bitti: 'Tamamlandı', calisiyor: 'Çalışıyor', durdu: 'Duraklatıldı ya da durdu', sirada: 'Sırada', taslak: 'Taslak', yok: 'Paket yok',
};
// Eksik maddeler: durduranlar önce, sonra uyarılılar, sabit madde sırasıyla.
export function eksikMaddeler(l: readonly HazirlikSatiri[]): { madde: HazirlikMaddesi; durdurur: boolean }[] {
  return l.filter((x) => x.hal === 'eksik')
    .map((x) => ({ madde: x.madde, durdurur: !x.uyarir }))
    .sort((a, b) => Number(b.durdurur) - Number(a.durdurur) || MADDE_SIRASI[a.madde] - MADDE_SIRASI[b.madde]);
}

// 4487: satırın iş durumu (çip) ve açıklaması hazırlık cevabından; hazırlığı beklenmeyen ya da okunmamış paket durumu bilinmez.
const maddeAdi = (m: string) => HAZIRLIK_MADDE_BILGISI[m as HazirlikMaddesi].ad;
export const satirHali = (hz: ReadonlyMap<number, HazirlikCevabi>, x: TakipSatiri): IsHali =>
  isHali(x, x.paket && hazirlikBeklenir(x.paket) ? paketHazirligi(hz, x.paket) : null, maddeAdi);
// 3795: "Plan bağsız" süzgeci kontrol planı dolu ama Kalite Merkezi'ne bağlı olmayan paketleri gösterir (satırdaki işaret de bu süzgeci açar).
// Süzgeç menüsündeki eksik madde seçimi yalnız o maddesi eksik paketleri bırakır.
export function ekSuzgec(hz: ReadonlyMap<number, HazirlikCevabi>, d: TakipSuzgeci, eksikMadde: HazirlikMaddesi | ''): ((x: TakipSatiri) => boolean) | null {
  const durumSart = d === 'kmBagsiz' ? (x: TakipSatiri) => !!x.paket && kmPlanBagsiz(x.paket)
    // 4471 (Risk U2): Uyarır satırıyla eksik gönderilen işler; tam sürüm gönderilince düşer.
    : d === 'uyariyla' ? (x: TakipSatiri) => !!x.paket && uyariylaGonderildi(x.paket) : null;
  if (eksikMadde === '') return durumSart;
  return (x) => {
    const h = x.paket ? paketHazirligi(hz, x.paket) : null;
    return !!h && h.some((m) => m.madde === eksikMadde && m.hal === 'eksik') && (durumSart === null || durumSart(x));
  };
}

// 3816: hücre maddenin hâlini simge ve yazıyla söyler (renk tek başına anlam taşımaz). Yalnız sorunlu hücre düğmedir ve paketi
// maddenin bulunduğu sekmede açar; sorunsuz hücre odaklanmaz.
function OzetHucresi({ durum, madde, etiket, ek, yazi, bekliyor, ac }: {
  durum: HucreDurumu; madde: HazirlikMaddesi | null; etiket: string; ek?: string; yazi?: string; bekliyor?: boolean; ac?: (el: HTMLElement) => void;
}) {
  if (durum === 'yok') return bekliyor ? <span className="tc-ay2-takip-yer" aria-hidden="true" /> : yazi ? <span className="tc-ay2-takip-tek">{yazi}</span> : <span className="tc-ay2-soluk">{YOK}</span>;
  const g = HUCRE_GORUNUMU[durum];
  const ad = madde ? HAZIRLIK_MADDE_BILGISI[madde].ad : '';
  const icerik = <>{g.simge ? <Simge ad={g.simge} boyut="k" /> : null}{yazi ?? g.metin}{ek ? <small> · {ek}</small> : null}</>;
  if (sorunluMu(durum) && ac) {
    return (
      <button
        type="button" className="tc-ay2-takip-madde" data-ton={g.ton === 'stop' ? 'stop' : 'hold'}
        title={`${ad}: ${durum === 'durur' ? 'eksik, başlatmayı durdurur' : 'eksik, uyarıyla başlar'}`}
        aria-label={`${etiket}: ${ad} ${durum === 'durur' ? 'eksik' : 'uyarılı'}${ek ? `, ${ek}` : ''}, paketi aç`}
        onClick={(o) => { o.stopPropagation(); ac(o.currentTarget); }}
      >{icerik}</button>
    );
  }
  return <span className="tc-ay2-takip-hal" data-ton={g.ton} title={ad ? `${ad}: ${g.metin}` : undefined}>{icerik}</span>;
}

const MADDE_INDEKSI: ReadonlyMap<string, number> = new Map(MADDE_SUTUNLARI.map((k, i) => [k.anahtar, i]));
// 4487: varsayılan sütunlar azaldı; eski anahtardaki seçim yeni düzene taşınmaz (herkes sade tabloyla başlar).
const GIZLI_ANAHTARI = 'tmi.hazirlik.gizli-sutunlar.2';
const gizliYukle = (): ReadonlySet<SutunAnahtari> => { try { return gizliOku(window.localStorage.getItem(GIZLI_ANAHTARI)); } catch { return gizliOku(null); } };

// 3820: termin riski tek dil: turuncu saat ve yazı (Arayüz tur 2, 5).
function TerminRiski({ ek }: { ek?: string }) {
  return <span className="tc-ay2-takip-hal" data-ton="hold" title="Plan bitişi terminden sonra"><Simge ad="clock" boyut="k" />Termin sonrası bitiyor{ek ? <small> · {ek}</small> : null}</span>;
}
const ILK_PARCA_GORUNUMU: Readonly<Record<Exclude<IlkParcaDurumu, null>, { simge: 'check' | 'alert' | 'clock'; metin: string; ton: 'run' | 'hold' | 'idle' }>> = {
  onay: { simge: 'check', metin: 'Onaylı', ton: 'run' },
  ret: { simge: 'alert', metin: 'Reddedildi', ton: 'hold' },
  bekliyor: { simge: 'clock', metin: 'Karar bekliyor', ton: 'idle' },
};
function IlkParcaHucresi({ durum }: { durum: IlkParcaDurumu }) {
  if (durum === null) return <span className="tc-ay2-soluk">{YOK}</span>;
  const g = ILK_PARCA_GORUNUMU[durum];
  return <span className="tc-ay2-takip-hal" data-ton={g.ton} title="İlk parça kararı Kalite Merkezi'nde verilir"><Simge ad={g.simge} boyut="k" />{g.metin}</span>;
}

// Sütun seçimi tarayıcıda kalır (kişiye özel görünüm, veri değil). Gizli sütunda sorun varsa düğme söyler; eksik gizlenip unutulmasın.
// Açılır menü: Esc ve dışarı tıklama kapatır (Esc'te odak düğmeye döner).
function SutunSecici({ gizli, gizliYaz, sorunluGizli }: { gizli: ReadonlySet<SutunAnahtari>; gizliYaz: (g: ReadonlySet<SutunAnahtari>) => void; sorunluGizli: readonly string[] }) {
  const degistir = (a: SutunAnahtari, goster: boolean) => { const y = new Set(gizli); if (goster) y.delete(a); else y.add(a); gizliYaz(y); };
  const ref = useRef<HTMLDetailsElement>(null);
  const [acik, acikYaz] = useState(false);
  useEffect(() => {
    if (!acik) return undefined;
    const kapat = () => { if (ref.current) ref.current.open = false; };
    const tik = (o: PointerEvent) => { if (o.target instanceof Node && !ref.current?.contains(o.target)) kapat(); };
    const tus = (o: KeyboardEvent) => {
      if (o.key !== 'Escape' || !(o.target instanceof Node) || !ref.current?.contains(o.target)) return;
      o.preventDefault(); kapat(); ref.current?.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', tik);
    document.addEventListener('keydown', tus);
    return () => { document.removeEventListener('pointerdown', tik); document.removeEventListener('keydown', tus); };
  }, [acik]);
  return (
    <details className="tc-ay2-takip-sutunlar" ref={ref} onToggle={(o) => {
      const acilan = o.currentTarget.open;
      acikYaz(acilan);
      // Seçici uzun (31 seçenek): açılınca görünür alana kaydırılır ki alt kısmı alt gezintinin altında kalmasın.
      if (acilan) o.currentTarget.querySelector('fieldset')?.scrollIntoView?.({ block: 'nearest' });
    }}>
      <summary title={sorunluGizli.length ? `Gizli sütunda sorun var: ${sorunluGizli.join(', ')}` : undefined}>
        <Simge ad="list" boyut="k" />Sütunlar{gizli.size ? <small> · {gizli.size} gizli</small> : null}
        {sorunluGizli.length ? <span className="tc-ay2-takip-hal" data-ton="hold"><Simge ad="alert" boyut="k" />{sorunluGizli.length} sütunda sorun</span> : null}
      </summary>
      <fieldset>
        <legend className="tc-gizli-etiket">Görünen sütunlar</legend>
        <button type="button" className="tc-ay2-takip-hepsi" onClick={() => gizliYaz(gizliOku(null))}>Varsayılana dön</button>
        {SUTUNLAR.map((k) => (
          <label key={k.anahtar}>
            <input type="checkbox" checked={!gizli.has(k.anahtar)} onChange={(o) => degistir(k.anahtar, o.target.checked)} />
            <span>{k.baslik.startsWith(k.grup) ? null : <small>{k.grup}</small>} {k.baslik}</span>
          </label>
        ))}
      </fieldset>
    </details>
  );
}

// 3884 A: veri ızgarası (Malzeme Kataloğu ile aynı ortak Tablo). Emir satırı ve altında operasyon satırları aynı sütunlardadır;
// Seç, Emir · adım ve Durum sabit, başlık tek satır; sütun genişliği, sırası ve sabitleme başlık menüsünden, düzen tarayıcıda.
// Sütun süzgecine (başlık menüsü) yazılan metin emir ya da operasyon satırında aranır; eşleşen operasyonu olan emir açık gelir.
const IZGARA = 'arkon-hazirlik-takip';
type SutunSuzgeci = Readonly<Record<string, string>>;
const BOS_SUZGEC: SutunSuzgeci = {};
const SAYFA_BOYU = 50;
const HAZIR_GORUNUMLER = [{ ad: 'Tümü', deger: { suz: 'tumu', sutunSuzgeci: {} } }];
const metinKaydi = (d: unknown): d is Record<string, string> => typeof d === 'object' && d !== null && !Array.isArray(d) && Object.values(d).every((v) => typeof v === 'string');

type OpBilgisi = {
  s: TakipSatiri; h: ReturnType<typeof paketHazirligi>; hal: IsHali; hucreler: ReturnType<typeof hucreOzeti>[]; plan: ReturnType<typeof planBilgisi>; ilkParca: IlkParcaDurumu;
  makine: MakineEtiketi | null; kisi: KisiBilgisi;
};
interface EmirVerisi {
  e: ReturnType<typeof takipEmirleri>[number];
  emirde: string[]; secilen: number; hepsi: boolean; acikAdim: TakipSatiri[]; hazir: number; durur: number; uyarili: number;
  maddeHazir: number; maddeToplam: number;
  oplar: OpBilgisi[]; acikOplar: OpBilgisi[]; bagsiz: number; calisan: TakipSatiri[]; kisiler: string[]; basla: number | null;
  riskli: number; ilk: IlkParcaDurumu; fason: boolean; makineler: string[]; adet: EmirAdedi;
}
// 4488: satır nesnesi paketi taşımaz (tablo satırın imzasını çıkarır; paket dosya baytı taşıyabilir). Satırda yalnız anahtarlar ve
// içeriğin özeti (imza) durur; hücre emrin ve operasyonun verisini anahtarla haritadan okur.
type Satir = { tur: 'emir'; anahtar: string; emir: string; acik: boolean; imza: string } | { tur: 'op'; anahtar: string; emir: string; paketId: string | null; imza: string };
type OpSatiri = Extract<Satir, { tur: 'op' }>;

// 4387: büyük listede Hazırlık'ın her çizimi (paket panelinde yazmak, sekme değiştirmek) tabloyu baştan çizip saniyelerce
// kilitliyordu; tablo yalnız kendi özellikleri değişince çizilir, satır nesneleri değişmeyen emirde aynı kalır.
export const TakipTablosu = memo(function TakipTablosu({
  paketler, sonuclar, hazirlik, hazirlikOkundu, suz, suzYaz, eksikMadde, grup, grupAdi, yayinlar, seciliId, ac, geriCekSor, duzenler, onaylar, yeni, gonderSor, benzerSor,
  kmDoldurSor, kmYenileSor, tesis, sonKisiler, dar = false,
}: Ozellikler) {
  const git = useNavigate();
  const gruplar = useMemo(() => paketleriGrupla(paketler, grup, grupAdi), [paketler, grup, grupAdi]);
  // İş durumu satır başına bir kez hesaplanır (çip süzgeci, sayılar ve hücreler aynı sonucu okur).
  const haller = useMemo(() => new WeakMap<TakipSatiri, IsHali>(), [hazirlik]);
  const halOf = (x: TakipSatiri): IsHali => { let h = haller.get(x); if (!h) { h = satirHali(hazirlik, x); haller.set(x, h); } return h; };
  const durumu = (x: TakipSatiri) => halOf(x).durum;
  const emirGrubu = grup === 'emir';
  const emirler = useMemo(
    () => takipEmirleri(gruplar, sonuclar, hazirlik, suz, ekSuzgec(hazirlik, suz, eksikMadde), emirGrubu, durumu),
    [gruplar, sonuclar, hazirlik, suz, eksikMadde, emirGrubu],
  );
  // Çipteki sayı o çipte görünecek satır sayısıdır (paketsiz adım dahil).
  const sayilar = useMemo(() => new Map(TAKIP_SUZGECLERI.map(([k]) => {
    const l = takipEmirleri(gruplar, sonuclar, hazirlik, k, ekSuzgec(hazirlik, k, eksikMadde), emirGrubu, durumu).flatMap((e) => e.satirlar);
    return [k, l.length] as const;
  })), [gruplar, sonuclar, hazirlik, eksikMadde, emirGrubu]);
  // Seç sütunu yalnız toplu seçimde görünür (4487: varsayılan tablo sade).
  const [topluSecim, topluSecimYaz] = useState(false);
  const [secili, seciliYaz] = useState<ReadonlySet<string>>(() => new Set());
  const [sayfaHam, sayfaYaz] = useState<{ anahtar: string; sayfa: number }>(() => ({ anahtar: '', sayfa: 1 }));
  // 3816: emir satırı tek satırdır; operasyonlar açılır. Kullanıcının açıp kapadığı hatırlanır; seçili paketin emri ve tek emirli liste açık gelir.
  const [acilan, acilanYaz] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  // 4487: satır operasyondur; emir başlığının altındaki operasyonlar açık gelir, kullanıcı kapatabilir.
  const acikMi = (anahtar: string) => acilan.get(anahtar) ?? true;
  const acKapa = (anahtar: string, on: boolean) => acilanYaz((o) => new Map(o).set(anahtar, on));
  const hepsiAcik = emirler.length > 0 && emirler.every((e) => acikMi(e.anahtar));
  const hepsiniAc = (on: boolean) => acilanYaz(new Map(emirler.map((e) => [e.anahtar, on])));
  // 3820: görünen sütunlar ve operasyon satırının hücre verisi (hazırlık özeti, plan, ilk parça).
  const [gizli, gizliYaz] = useState<ReadonlySet<SutunAnahtari>>(gizliYukle);
  const gizliKaydet = (g: ReadonlySet<SutunAnahtari>) => { gizliYaz(g); try { window.localStorage.setItem(GIZLI_ANAHTARI, gizliYazi(g)); } catch { /* tarayıcı saklamıyorsa bu oturumda kalır */ } };
  const gorunenSecenekler = SUTUNLAR.filter((k) => !gizli.has(k.anahtar));
  const [sutunSuzgeci, sutunSuzgeciYaz] = useState<SutunSuzgeci>(BOS_SUZGEC);
  const [duzen, duzenYaz] = useTabloDuzeni(IZGARA);
  const opBilgileri = (satirlar: readonly TakipSatiri[]): OpBilgisi[] => satirlar.map((s) => {
    const p = s.paket;
    const h = p ? paketHazirligi(hazirlik, p) : null;
    const okundu = !!p && hazirlikOkundu && hazirlikBeklenir(p);
    const plan = planBilgisi(p ?? {});
    return {
      s, h, hal: halOf(s), hucreler: MADDE_SUTUNLARI.map((k) => hucreOzeti(p && !s.bitti ? h : [], k, okundu)),
      plan, ilkParca: p && !s.bitti ? ilkParcaDurumu(p, ilkParcaKarari(p)) : null,
      makine: p ? makineEtiketi(p, tesis) : null, kisi: p ? kisiBilgisi(p, plan, sonKisiler.get(p.id)) : null,
    };
  });
  // Seçilebilir: yayındaki başlamamış iş (geri çekme) ya da gönderilebilir iş (3362-1). Başlamış iş tek tek çekilir.
  const secilebilirMi = (p: Pkg, r: Result | null | undefined) => topluGeriCekilebilir(p, r) || topluGonderilebilir(p, r);
  const secilebilir = useMemo(() => new Set(emirler.flatMap((e) => e.satirlar.flatMap((s) => (s.paket && secilebilirMi(s.paket, s.sonuc) ? [s.paket.id] : [])))), [emirler]);
  // Hücre özetleri (hazırlık, plan, ilk parça) yalnız veri değişince hesaplanır; seçim ve aç-kapa bunları yeniden hesaplatmaz.
  // opBilgileri yalnız hazirlik, hazirlikOkundu, tesis ve sonKisiler'i okur; hepsi bağımlılıktadır.
  const emirOplari = useMemo(() => new Map(emirler.map((e) => [e, opBilgileri(e.satirlar)] as const)), [emirler, hazirlik, hazirlikOkundu, tesis, sonKisiler]);
  const maddeSayisi = (oplar: readonly OpBilgisi[]) => oplar.reduce((a, x) => (x.hal.toplam === null || x.hal.hazir === null ? a
    : { hazir: a.hazir + x.hal.hazir, toplam: a.toplam + x.hal.toplam }), { hazir: 0, toplam: 0 });
  // Değişmeyen emrin verisi ve satırları aynı nesne kalır: tablonun canlı vurgusu yalnız değişen satırı karşılaştırır.
  const oncekiVeri = useRef(new Map<string, EmirVerisi>());
  const veriler: EmirVerisi[] = emirler.map((e) => {
    const emirde = e.satirlar.flatMap((s) => (s.paket && secilebilir.has(s.paket.id) ? [s.paket.id] : []));
    const secilen = emirde.filter((id) => secili.has(id)).length;
    const oplar = emirOplari.get(e) ?? opBilgileri(e.satirlar);
    const eski = oncekiVeri.current.get(e.anahtar);
    if (eski && eski.e === e && eski.oplar === oplar && eski.secilen === secilen && eski.emirde.join('\u0000') === emirde.join('\u0000')) return eski;
    // "Hazır" sayısı açık adımların hazırlığıdır: paketsiz ve bitmiş adım paydadadır ama hazır sayılmaz (renk tek başına anlam taşımaz).
    const acikAdim = e.satirlar.filter((s) => !s.bitti);
    const acikOplar = oplar.filter((x) => !x.s.bitti && x.s.paket);
    const madde = maddeSayisi(acikOplar);
    return {
      maddeHazir: madde.hazir, maddeToplam: madde.toplam,
      e, emirde, secilen, hepsi: emirde.length > 0 && secilen === emirde.length, acikAdim,
      hazir: acikAdim.filter((s) => durumu(s) === 'hazir').length, durur: acikAdim.filter((s) => durumu(s) === 'eksik').length,
      uyarili: acikAdim.filter((s) => durumu(s) === 'uyarili').length, oplar, acikOplar,
      bagsiz: e.satirlar.filter((s) => s.paket && kmPlanBagsiz(s.paket)).length,
      calisan: e.satirlar.filter((s) => s.sonuc && IS_DURUMLARI[s.sonuc.state] && s.durum === 'production'),
      kisiler: [...new Set(acikOplar.flatMap((x) => (x.kisi ? [x.kisi.ad] : [])))],
      makineler: [...new Set(acikOplar.flatMap((x) => (x.makine ? [x.makine.ad ?? x.makine.kod] : [])))].filter(Boolean),
      adet: emirAdedi(e.satirlar),
      basla: acikOplar.reduce<number | null>((a, x) => (x.plan.baslangic !== null && (a === null || x.plan.baslangic < a) ? x.plan.baslangic : a), null),
      riskli: acikOplar.filter((x) => x.plan.terminRiski).length,
      ilk: enKotuIlkParca(acikOplar.map((x) => x.ilkParca)),
      fason: e.satirlar.some((s) => s.paket?.tmi?.fasonDonusu === true),
    };
  });
  oncekiVeri.current = new Map(veriler.map((v) => [v.e.anahtar, v]));
  const veriHaritasi = oncekiVeri.current;
  const opAnahtari = (x: OpBilgisi) => (x.s.paket ? `p:${x.s.paket.id}` : `s:${x.s.anahtar}`);
  const opHaritasi = new Map(veriler.flatMap((v) => v.oplar.map((x) => [opAnahtari(x), x] as const)));
  const V = (r: Satir): EmirVerisi => veriHaritasi.get(r.emir)!;
  const X = (r: OpSatiri): OpBilgisi => opHaritasi.get(r.anahtar)!;
  // 4487: eksik hazırlık maddesi Açıklama'da adıyla yazılır; gizli madde sütunu ayrıca uyarı vermez (varsayılan tabloda hepsi gizli).
  const sorunluGizli = SUTUNLAR.filter((k) => gizli.has(k.anahtar) && !MADDE_INDEKSI.has(k.anahtar) && veriler.some((v) => v.oplar.some((x) => {
    if (x.s.bitti || !x.s.paket) return false;
    return (k.anahtar === 'planBas' && x.plan.terminRiski) || (k.anahtar === 'ilkParca' && x.ilkParca === 'ret');
  }))).map((k) => k.baslik);
  const gecerli = [...secili].filter((id) => secilebilir.has(id));
  const isaretle = (ids: readonly string[], on: boolean) => seciliYaz((o) => { const y = new Set(o); for (const id of ids) { if (on) y.add(id); else y.delete(id); } return y; });
  const seciliPaketler = () => paketler.filter((p) => gecerli.includes(p.id));
  const sonucu = (p: Pkg) => sonuclar[p.id];
  const gonderilecek = seciliPaketler().filter((p) => topluGonderilebilir(p, sonucu(p)));
  const cekilecek = seciliPaketler().filter((p) => topluGeriCekilebilir(p, sonucu(p)));
  const doldurulacak = seciliPaketler().filter((p) => p.status === 'draft');
  const kmDoldurulacak = seciliPaketler().filter(kmDoldurulabilir);
  const kmYenilenecek = seciliPaketler().filter(kmPlanBagsiz);

  // Telefonda çubuk tek satır kalsın: tek birincil işlem görünür (gönder; gönderilecek yoksa geri çek), gerisi tek menüde.
  const cekGorunur = !gonderilecek.length && cekilecek.length > 0;
  const digerIslemler: MenuOgesi[] = [
    ...(cekilecek.length && !cekGorunur ? [{ anahtar: 'cek', baslik: `${String(cekilecek.length)} işi operatörden geri çek`, simge: 'rotate' as const, ton: 'tehlike' as const, sec: () => geriCekSor(cekilecek, true) }] : []),
    ...(duzenler && doldurulacak.length ? [{ anahtar: 'benzer', baslik: 'Benzer paketten al', simge: 'layers' as const, sec: () => benzerSor(doldurulacak) }] : []),
    ...(duzenler ? [{
      anahtar: 'km', baslik: 'Kalite Merkezi’nden doldur', simge: 'target' as const, sec: () => kmDoldurSor(kmDoldurulacak),
      pasif: !kmDoldurulacak.length, pasifNedeni: kmDoldurulacak.length ? undefined : 'Seçilenlerin hepsi dolu ya da Kalite Merkezi’ne bağlı',
    }] : []),
    ...(duzenler ? [{
      anahtar: 'kmYenile', baslik: 'Kalite Merkezi’nden yenile', simge: 'rotate' as const, sec: () => kmYenileSor(kmYenilenecek),
      pasif: !kmYenilenecek.length, pasifNedeni: kmYenilenecek.length ? undefined : 'Seçilenlerde Kalite Merkezi’ne bağsız plan yok',
    }] : []),
    { anahtar: 'kaldir', baslik: 'Seçimi kaldır', simge: 'x', sec: () => seciliYaz(new Set()) },
  ];

  const opAdi = (p: Pkg, s: TakipSatiri) => `${p.no} Op ${String(s.opNo ?? '')}`;
  const emirMaddesi = (v: EmirVerisi, i: number) => emirHucresi(v.acikOplar.map((x) => x.hucreler[i]!));

  // Hücre içeriği ve süzgeç metni satır türüne göre; ikisi aynı yerden gelir ki süzgeç gördüğünü bulsun.
  const maddeHucresi = (k: SutunSecenegi, i: number, r: Satir): ReactNode => {
    if (r.tur === 'emir') {
      const v = V(r);
      const o = emirMaddesi(v, i);
      const ilkOp = o.ilk === null ? null : v.acikOplar[o.ilk] ?? null;
      const hucre = (
        <OzetHucresi
          durum={o.durum} ek={o.sorunlu > 1 ? `${String(o.sorunlu)} op` : undefined} bekliyor={!hazirlikOkundu && o.durum === 'yok' && v.acikAdim.length > 0}
          etiket={`${v.e.no} ${k.baslik}`} madde={o.madde}
          ac={ilkOp && ilkOp.s.paket && o.madde ? (el) => ac(ilkOp.s.paket!, o.madde === 'talimat' ? 'steps' : 'pub', el) : undefined}
        />
      );
      if (k.anahtar !== 'makine' || !v.makineler.length) return hucre;
      return <span className="tc-ay2-takip-uretim" title={v.makineler.join(', ')}>{hucre}<small>{v.makineler.length === 1 ? v.makineler[0] : `${String(v.makineler.length)} makine`}</small></span>;
    }
    const { s } = X(r);
    const p = s.paket;
    if (!p) return k.anahtar === 'paket' ? <Cip ton="stop">{s.bitti ? 'Paket yok · adım tamamlandı' : 'Paket yok'}</Cip> : <span className="tc-ay2-soluk">{YOK}</span>;
    const o = X(r).hucreler[i]!;
    if (o.emirDuzeyi && !sorunluMu(o.durum) && o.durum !== 'yok' && o.durum !== 'okunmadi') return <span className="tc-ay2-soluk" title="Bu madde emrin geneli için denetlenir">↑ emirle aynı</span>;
    const m = k.anahtar === 'makine' ? X(r).makine : null;
    const hucre = (
      <OzetHucresi
        durum={o.durum} etiket={`${opAdi(p, s)} ${k.baslik}`} madde={o.madde} bekliyor={!hazirlikOkundu && hazirlikBeklenir(p) && !s.bitti}
        yazi={m ? m.ad ?? (m.kod || undefined) : undefined}
        ac={o.madde ? (el) => ac(p, o.madde === 'talimat' ? 'steps' : 'pub', el) : undefined}
      />
    );
    return m?.ad && m.kod ? <span className="tc-ay2-takip-uretim">{hucre}<small className="tc-ay2-mono">{m.kod}</small></span> : hucre;
  };
  const maddeMetni = (k: SutunSecenegi, i: number, r: Satir): string => {
    if (r.tur === 'emir') return `${HUCRE_GORUNUMU[emirMaddesi(V(r), i).durum].metin}${k.anahtar === 'makine' && V(r).makineler.length ? ` ${V(r).makineler.join(', ')}` : ''}`;
    const p = X(r).s.paket;
    if (!p) return k.anahtar === 'paket' ? 'Paket yok' : '';
    const o = X(r).hucreler[i]!;
    const m = X(r).makine;
    return k.anahtar === 'makine' && m ? makineMetni(m) : HUCRE_GORUNUMU[o.durum].metin;
  };
  const yok = <span className="tc-ay2-soluk">{YOK}</span>;
  const digerHucre = (k: SutunSecenegi, r: Satir): ReactNode => {
    if (ozelSutunMu(k.anahtar)) return null;
    if (r.tur === 'emir') {
      const v = V(r);
      switch (k.anahtar) {
        case 'kisi': return v.kisiler.length ? <span className="tc-ay2-takip-kisi" title={v.kisiler.join(', ')}><Simge ad="user" boyut="k" />{v.kisiler.length > 1 ? `${v.kisiler[0]!} +${String(v.kisiler.length - 1)}` : v.kisiler[0]}</span> : yok;
        case 'planBas': return (
          <span className="tc-ay2-takip-cip-satir">
            {v.basla !== null ? <span className="tc-ay2-takip-tek">{saat(v.basla)}</span> : yok}
            {v.riskli ? <TerminRiski ek={v.riskli > 1 ? `${String(v.riskli)} op` : undefined} /> : null}
          </span>
        );
        case 'fason': return v.fason ? <span className="tc-ay2-takip-hal" data-ton="idle"><Simge ad="truck" boyut="k" />Fason adımı var</span> : yok;
        case 'ilkParca': return <IlkParcaHucresi durum={v.ilk} />;
        case 'kontrolPlani': return v.bagsiz ? (
          <button
            type="button" className="tc-ay2-takip-madde" data-ton="hold" title="Kontrol planı Kalite Merkezi’ne bağlı değil; bu paketleri listele"
            aria-label={`${v.e.no}: ${String(v.bagsiz)} operasyonda kontrol planı Kalite Merkezi’ne bağlı değil, bağsız planlı paketleri listele`}
            onClick={(o) => { o.stopPropagation(); suzYaz('kmBagsiz'); }}
          ><Simge ad="target" boyut="k" />Bağsız{v.bagsiz > 1 ? ` · ${String(v.bagsiz)} op` : ''}</button>
        ) : yok;
        case 'paket': return (
          <span className="tc-ay2-takip-uretim">
            <span className="tc-ay2-takip-serit" role="img" aria-label={v.e.dilimler.map((d, j) => `${String(j + 1)}. adım ${DILIM_ADI[d]}`).join(', ')}>
              {v.e.dilimler.map((d, j) => <i key={j} data-dilim={d} title={`${String(j + 1)}. adım · ${DILIM_ADI[d]}`} />)}
            </span>
            <small>{v.e.biten}/{v.e.dilimler.length} adım tamamlandı</small>
          </span>
        );
        case 'uretim': {
          const { adet } = v;
          const calisan = v.calisan.length ? `${v.calisan.map((s) => (s.opNo !== null ? `Op ${String(s.opNo)}` : s.ad)).join(', ')} üretimde` : null;
          if (adet.biten === null && !calisan) return yok;
          return (
            <span className="tc-ay2-takip-uretim" title="Biten: son operasyondan çıkan sağlam adet">
              <b className="tc-ay2-mono">{adet.biten !== null ? sayi(adet.biten) : YOK} / {adet.hedef !== null ? sayi(adet.hedef) : YOK} bitti</b>
              {calisan || adet.hurda ? (
                <small>
                  {calisan}
                  {adet.hurda ? <span className="tc-ay2-kirmizi tc-ay2-takip-tek">{calisan ? ' · ' : ''}{sayi(adet.hurda)} hurda</span> : null}
                </small>
              ) : null}
            </span>
          );
        }
        case 'rota': case 'cizim': case 'makine': case 'malzeme': case 'nc': case 'takim': case 'aparat': case 'olcu': case 'talimat': return null;
      }
    }
    const { s, plan, ilkParca } = X(r);
    const p = s.paket;
    if (!p) return k.anahtar === 'paket' ? <Cip ton="stop">{s.bitti ? 'Paket yok · adım tamamlandı' : 'Paket yok'}</Cip> : yok;
    const rs = s.sonuc;
    switch (k.anahtar) {
      case 'kisi': {
        const { kisi } = X(r);
        if (kisi && kisi.kaynak !== 'terminal') {
          return <span className="tc-ay2-takip-kisi" title={kisi.kaynak === 'plan' ? 'Plandaki kişi' : 'İşin atandığı kişi'}><Simge ad="user" boyut="k" />{kisi.ad}</span>;
        }
        if (kisi) {
          return (
            <span className="tc-ay2-takip-uretim" title={`Terminalde son hareket ${saat(kisi.at)}`}>
              <span className="tc-ay2-takip-kisi"><Simge ad="user" boyut="k" />{kisi.ad}</span>
              <small>Terminalde · {saat(kisi.at)}</small>
            </span>
          );
        }
        return <span className="tc-ay2-soluk">{plan.kisiPlani ? 'Okunmadı' : YOK}</span>;
      }
      case 'planBas': return (
        <span className="tc-ay2-takip-cip-satir">
          {plan.baslangic !== null ? <span className="tc-ay2-takip-tek" title={plan.bitis !== null ? `Bitiş ${saat(plan.bitis)}` : undefined}>{saat(plan.baslangic)}</span> : yok}
          {plan.terminRiski ? <TerminRiski /> : null}
        </span>
      );
      case 'fason': return <span className="tc-ay2-soluk">{p.tmi?.fasonDonusu ? '↑ emirle aynı' : YOK}</span>;
      case 'ilkParca': return <IlkParcaHucresi durum={ilkParca} />;
      case 'kontrolPlani': return kmPlanBagsiz(p) ? (
        <button
          type="button" className="tc-ay2-takip-madde" data-ton="hold" title="Kontrol planı Kalite Merkezi’ne bağlı değil; bu paketleri listele"
          aria-label={`${opAdi(p, s)}: kontrol planı Kalite Merkezi’ne bağlı değil, bağsız planlı paketleri listele`}
          onClick={(o) => { o.stopPropagation(); suzYaz('kmBagsiz'); }}
        ><Simge ad="target" boyut="k" />Plan bağsız</button>
      ) : (p.plan || []).length ? <span className="tc-ay2-takip-tek">{(p.plan || []).length} nokta</span> : yok;
      case 'paket': {
        const d = PAKET_DURUMLARI[s.durum];
        const acikNot = rs ? (rs.pins || []).filter((z) => z.status !== 'done').length : 0;
        return (
          <span className="tc-ay2-takip-cip-satir">
            <Cip ton={d.ton}>{d.l.replace('Paket: ', '')}</Cip>
            {p.dirty && p.status !== 'draft' ? <Cip ton="hold">Değişiklik var</Cip> : null}
            {eksikleGonderildi(p) ? <Cip ton="hold">Eksikle gönderildi</Cip> : null}
            {uyariylaGonderildi(p) ? <span title={`Eksik: ${p.history?.at(-1)?.uyari?.m.join(', ') ?? ''}`}><Cip ton="hold">Uyarıyla gönderildi</Cip></span> : null}
            <PlanCipi paket={p} />
            {acikNot ? <Cip ton="hazard">{acikNot} not</Cip> : null}
          </span>
        );
      }
      case 'uretim': {
        const nOlcum = rs ? Object.keys(rs.meas || {}).length : 0;
        const nRed = rs ? Object.values(rs.meas || {}).filter((m) => !m.ok).length : 0;
        return (
          <span className="tc-ay2-takip-uretim" title={rs ? `Son hareket ${saat(rs.at)}` : undefined}>
            <b className="tc-ay2-mono">{rs ? sayi(rs.good) : YOK} / {p.target ? sayi(p.target) : YOK} adet</b>
            <small>
              {rs && IS_DURUMLARI[rs.state] ? IS_DURUMLARI[rs.state].etiket : 'Başlamadı'}
              {rs && rs.scrap ? <span className="tc-ay2-kirmizi tc-ay2-takip-tek"> · {sayi(rs.scrap)} hurda</span> : null}
              {nOlcum ? <span className="tc-ay2-takip-tek"> · {nOlcum}/{(p.plan || []).length} ölçüldü</span> : null}
              {nRed ? <b className="tc-ay2-kirmizi tc-ay2-takip-tek"> · {nRed} red</b> : null}
            </small>
          </span>
        );
      }
      case 'rota': case 'cizim': case 'makine': case 'malzeme': case 'nc': case 'takim': case 'aparat': case 'olcu': case 'talimat': return null;
    }
  };
  const digerMetni = (k: SutunSecenegi, r: Satir): string => {
    if (ozelSutunMu(k.anahtar)) return '';
    if (r.tur === 'emir') {
      const v = V(r);
      switch (k.anahtar) {
        case 'kisi': return v.kisiler.join(', ');
        case 'planBas': return `${v.basla !== null ? saat(v.basla) : ''}${v.riskli ? ' Termin sonrası bitiyor' : ''}`;
        case 'fason': return v.fason ? 'Fason adımı var' : '';
        case 'ilkParca': return v.ilk ? ILK_PARCA_GORUNUMU[v.ilk].metin : '';
        case 'kontrolPlani': return v.bagsiz ? 'Bağsız' : '';
        case 'paket': return `${String(v.e.biten)}/${String(v.e.dilimler.length)} adım tamamlandı`;
        case 'uretim': return `${v.adet.biten !== null ? `${String(v.adet.biten)}/${v.adet.hedef !== null ? String(v.adet.hedef) : ''} bitti` : ''}${v.calisan.length ? ' üretimde' : ''}`.trim();
        case 'rota': case 'cizim': case 'makine': case 'malzeme': case 'nc': case 'takim': case 'aparat': case 'olcu': case 'talimat': return '';
      }
    }
    const { s, plan, ilkParca } = X(r);
    const p = s.paket;
    if (!p) return k.anahtar === 'paket' ? 'Paket yok' : '';
    switch (k.anahtar) {
      case 'kisi': return X(r).kisi?.ad ?? '';
      case 'planBas': return `${plan.baslangic !== null ? saat(plan.baslangic) : ''}${plan.terminRiski ? ' Termin sonrası bitiyor' : ''}`;
      case 'fason': return '';
      case 'ilkParca': return ilkParca ? ILK_PARCA_GORUNUMU[ilkParca].metin : '';
      case 'kontrolPlani': return kmPlanBagsiz(p) ? 'Plan bağsız' : '';
      case 'paket': return PAKET_DURUMLARI[s.durum].l.replace('Paket: ', '');
      case 'uretim': return `${s.sonuc ? String(s.sonuc.good) : ''}/${p.target ? String(p.target) : ''} ${s.sonuc && IS_DURUMLARI[s.sonuc.state] ? IS_DURUMLARI[s.sonuc.state].etiket : 'Başlamadı'}`;
      case 'rota': case 'cizim': case 'makine': case 'malzeme': case 'nc': case 'takim': case 'aparat': case 'olcu': case 'talimat': return '';
    }
  };
  // 4487: emir satırının durumu açık operasyonlarının özetidir; operasyon satırınınki iş durumudur (çip ile aynı).
  const durumMetni = (r: Satir): string => {
    if (r.tur === 'emir') {
      const v = V(r);
      if (!v.acikAdim.length) return 'Tamamlandı';
      return v.durur ? 'Eksik' : v.uyarili ? 'Uyarılı' : 'Hazır';
    }
    return IS_DURUMU_ADI[X(r).hal.durum];
  };
  const hazirlikMetni = (r: Satir): string => {
    const [n, m] = r.tur === 'emir' ? [V(r).maddeHazir, V(r).maddeToplam] : [X(r).hal.hazir, X(r).hal.toplam];
    return n === null || m === null || m === 0 ? '' : `${String(n)}/${String(m)}`;
  };
  const aciklamaMetni = (r: Satir): string => (r.tur === 'emir' ? '' : X(r).hal.aciklama ?? '');
  const kaliteAc = () => { void git(sayfaAdresi('kalite')); };
  const islemHucresi = (r: OpSatiri): ReactNode => {
    const { s, hal } = X(r);
    const p = s.paket;
    if (!p) return null;
    const acDugmesi = (metin: string, simge?: 'edit') => (
      <Dugme tur="ikincil" simge={simge} onClick={(o) => { o.stopPropagation(); ac(p, undefined, o.currentTarget); }}>{metin}</Dugme>
    );
    const gonder = () => (
      <Dugme
        tur="birincil" simge="next" title={`${opAdi(p, s)} terminale gönder`}
        aria-label={`${opAdi(p, s)} terminale gönder`} onClick={(o) => { o.stopPropagation(); gonderSor([p]); }}
      >Gönder</Dugme>
    );
    const cek = (
      <Dugme
        tur="ikincil" simge="rotate" title="Operatörden geri çek" aria-label={`${opAdi(p, s)} operatörden geri çek`}
        data-ton={calisiyorMu(s.sonuc) ? 'stop' : undefined} onClick={(o) => { o.stopPropagation(); geriCekSor([p], false); }}
      >Geri çek</Dugme>
    );
    // Satırda tek düğme: işin sıradaki adımı (İşlem sütunu 1280'de sağa sabit kalacak kadar dar). Öteki işlemler paketin içinde.
    switch (hal.durum) {
      case 'biten': return acDugmesi('Aç');
      case 'kalite': return onaylar
        ? <Dugme tur="ikincil" simge="check" aria-label={`${opAdi(p, s)} kalite onayına git`} onClick={(o) => { o.stopPropagation(); kaliteAc(); }}>Onayla</Dugme>
        : acDugmesi('Aç');
      case 'terminalde':
        if (yayinlar && (p.dirty || cizimBekliyor(p)) && topluGonderilebilir(p, s.sonuc)) return gonder();
        return yayinlar && geriCekilebilir(p) ? cek : acDugmesi('Aç');
      case 'hazir': case 'uyarili':
        if (yayinlar && topluGonderilebilir(p, s.sonuc)) return gonder();
        return duzenler ? acDugmesi('Hazırla', 'edit') : acDugmesi('Aç');
      case 'hazirlanacak': case 'eksik':
        return duzenler ? acDugmesi('Hazırla', 'edit') : acDugmesi('Aç');
    }
  };
  const adMetni = (r: Satir): string => {
    if (r.tur === 'emir') {
      const v = V(r);
      return [v.e.no, v.e.urun ?? '', v.e.rev ? `Rev ${v.e.rev}` : '', v.adet.hedef !== null ? `${String(v.adet.hedef)} adet` : ''].join(' ');
    }
    const { s, makine } = X(r);
    const op = s.opNo !== null ? `Op ${String(s.opNo)}` : '';
    return s.paket ? `${s.paket.op || op} ${makine ? makineMetni(makine) : ''}` : `${op} ${s.ad}`;
  };

  const tumSutunlar: Sutun<Satir>[] = [
    // Emir ilk sütundur: dar ekranda yalnız ilk sütun sabit kalır, yana kayınca satırın hangi emir olduğu görünür.
    {
      anahtar: 'ad', baslik: 'Emir · adım', sabit: 'sol', csv: adMetni,
      hucre: (r) => {
        if (r.tur === 'emir') {
          const v = V(r); const { acik } = r;
          return (
            <span className="tc-ay2-takip-emir-ic">
              <button
                type="button" className="tc-ay2-takip-ac tc-ay2-takip-acici" aria-expanded={acik}
                aria-label={`${v.e.no} operasyonlarını ${acik ? 'kapat' : 'aç'}`} onClick={(o) => { o.stopPropagation(); acKapa(v.e.anahtar, !acik); }}
              ><Simge ad={acik ? 'down' : 'chev-right'} boyut="k" /><b className="tc-ay2-mono">{v.e.no}</b></button>
              {v.e.urun ? <span className="tc-ay2-soluk" title={v.e.urun}>{v.e.urun}</span> : null}
              {v.e.rev ? <span className="tc-ay2-rev">Rev {v.e.rev}</span> : null}
              {v.e.acil ? <Cip ton="stop">Acil</Cip> : null}
              <BeklemeCipi neden={v.e.bekletme} />
              <small className="tc-ay2-takip-emir-alt">
                {v.adet.hedef !== null ? <span className="tc-ay2-mono">{sayi(v.adet.hedef)} adet</span> : null}
                {v.e.termin ? <span data-risk={v.riskli ? '' : undefined}>{v.riskli ? <Simge ad="clock" boyut="k" /> : null}Termin {tarihMetni(v.e.termin)}</span> : null}
                <span>{v.e.satirlar.length} operasyon</span>
              </small>
            </span>
          );
        }
        const { s, makine } = X(r);
        const p = s.paket;
        if (!p) return <span className="tc-ay2-takip-op tc-ay2-soluk">{s.opNo !== null ? `Op ${String(s.opNo)} · ` : ''}{s.ad}</span>;
        return (
          <button type="button" className="tc-ay2-takip-ac tc-ay2-takip-op" aria-current={seciliId === p.id ? 'true' : undefined} onClick={(o) => { o.stopPropagation(); ac(p, undefined, o.currentTarget); }}>
            <b>{p.op || (s.opNo !== null ? `Op ${String(s.opNo)}` : 'Operasyon girilmedi')}</b>
            {makine?.ad ? <small>{makine.ad}</small> : <small className="tc-ay2-mono">{makine?.kod || YOK}</small>}
          </button>
        );
      },
    },
    ...(yayinlar && topluSecim ? [{
      anahtar: 'sec', baslik: 'Seç', suzgecsiz: true, eylem: true, csv: false as const,
      hucre: (r: Satir) => {
        if (r.tur === 'emir') {
          const v = V(r);
          return v.emirde.length ? (
            <label className="tc-ay2-takip-kutu-alan" onClick={(o) => o.stopPropagation()}>
              <input
                type="checkbox" className="tc-ay2-takip-emir-kutu" aria-label={`${v.e.no} işlerinin hepsini seç`} checked={v.hepsi}
                ref={(el) => { if (el) el.indeterminate = v.secilen > 0 && !v.hepsi; }} onChange={(o) => isaretle(v.emirde, o.target.checked)}
              />
            </label>
          ) : <span />;
        }
        const p = X(r).s.paket;
        if (!p) return <span />;
        const toplu = secilebilir.has(p.id);
        return (
          <label className="tc-ay2-takip-kutu-alan" onClick={(o) => o.stopPropagation()}>
            <input
              type="checkbox" aria-label={`${opAdi(p, X(r).s)} seç`} checked={toplu && secili.has(p.id)} disabled={!toplu}
              title={toplu ? undefined : geriCekilebilir(p) ? 'Başlamış iş tek tek geri çekilir' : 'İş bitti'}
              onChange={(o) => isaretle([p.id], o.target.checked)}
            />
          </label>
        );
      },
    }] : []),
    ...gorunenSecenekler.map((k): Sutun<Satir> => {
      const i = MADDE_INDEKSI.get(k.anahtar);
      return i !== undefined
        ? { anahtar: k.anahtar, baslik: k.baslik, kirilmaz: true, csv: (r) => maddeMetni(k, i, r), hucre: (r) => maddeHucresi(k, i, r) }
        : { anahtar: k.anahtar, baslik: k.baslik, kirilmaz: k.anahtar !== 'uretim', csv: (r) => digerMetni(k, r), hucre: (r) => digerHucre(k, r) };
    }),
    {
      anahtar: 'hazirlik', baslik: 'Hazırlık', kirilmaz: true, csv: hazirlikMetni,
      hucre: (r) => {
        const [n, m] = r.tur === 'emir' ? [V(r).maddeHazir, V(r).maddeToplam] : [X(r).hal.hazir, X(r).hal.toplam];
        if (r.tur === 'op' && X(r).s.paket && !hazirlikOkundu && hazirlikBeklenir(X(r).s.paket!) && !X(r).s.bitti) return <span className="tc-ay2-takip-yer" aria-hidden="true" />;
        if (n === null || m === null || m === 0) return yok;
        const ilerleme = (
          <span className="tc-uh-hazirlik">
            <span className="tc-ay2-mono">{n} / {m}</span>
            <Ilerleme deger={n} en={m} etiket="Hazır madde" ton={n === m ? 'tamam' : 'uyari'} ince />
          </span>
        );
        const p = r.tur === 'op' ? X(r).s.paket : null;
        const emir = p ? tmiEmirId(p) : null;
        // Maddelerin hepsi Adım Durumu'ndadır (eski Durum sütunundaki bağ).
        return p ? <Link className="tc-ay2-takip-hazirlik" to={`/adim-durumu${emir === null ? '' : `?emir=${String(emir)}`}`} onClick={(o) => o.stopPropagation()} title="Adım Durumu'nda aç">{ilerleme}</Link> : ilerleme;
      },
    },
    {
      anahtar: 'durum', baslik: 'Durum', kirilmaz: true, csv: durumMetni,
      hucre: (r) => {
        if (r.tur === 'emir') {
          const v = V(r);
          return !v.acikAdim.length ? <Cip ton="done">Tamamlandı</Cip>
            : !hazirlikOkundu ? <span className="tc-ay2-takip-yer" aria-hidden="true" />
            : v.durur ? <Cip ton="stop">Eksik · {v.durur}/{v.acikAdim.length}</Cip>
            : v.uyarili ? <Cip ton="hold">Uyarılı · {v.uyarili}/{v.acikAdim.length}</Cip>
            : <Cip ton="run">{v.hazir}/{v.acikAdim.length} hazır</Cip>;
        }
        const { s, hal } = X(r);
        if (s.paket && !hazirlikOkundu && hazirlikBeklenir(s.paket) && !s.bitti) return <span className="tc-ay2-takip-yer" aria-hidden="true" />;
        return <Cip ton={IS_DURUMU_TONU[hal.durum]}>{IS_DURUMU_ADI[hal.durum]}</Cip>;
      },
    },
    {
      anahtar: 'aciklama', baslik: 'Açıklama', csv: aciklamaMetni,
      // Emir satırında açıklama ve işlem yoktur (boş hücre, "—" değil: eksik veri değil).
      hucre: (r) => { const t = aciklamaMetni(r); return t ? <span className="tc-uh-aciklama" title={t}>{t}</span> : r.tur === 'emir' ? <span /> : null; },
    },
    {
      anahtar: 'islem', baslik: 'İşlem', sabit: 'sag', kirilmaz: true, suzgecsiz: true, csv: false,
      hucre: (r) => (r.tur === 'emir' ? <span /> : islemHucresi(r)),
    },
  ];
  const sutunlar = dar ? tumSutunlar.filter((k) => k.anahtar === 'ad' || k.anahtar === 'durum') : tumSutunlar;
  // Emir satırı ve açık paketin satırı biçimini satır türünden alır (hazirlik.css `tr[data-tur~=...]`; 4392).
  const satirTuru = (r: Satir) => (r.tur === 'emir' ? 'emir' : r.paketId !== null && r.paketId === seciliId ? 'op guncel' : 'op');
  const metin = (k: Sutun<Satir>, r: Satir) => { const c = k.csv; return typeof c === 'function' ? String(c(r) ?? '') : ''; };
  const suzgecVar = Object.values(sutunSuzgeci).some((x) => x.trim());
  const oncekiSatir = useRef(new Map<string, Satir>());
  const yeniSatir = new Map<string, Satir>();
  // Değişmeyen satır aynı nesne kalır; imza tablonun canlı vurgusunun karşılaştırdığı içeriktir (sayılar ve durumlar, paket değil).
  const satiri = <R extends Satir>(r: R): R => {
    const eski = oncekiSatir.current.get(r.anahtar);
    const ayni = eski !== undefined && eski.tur === r.tur && eski.imza === r.imza && (r.tur === 'emir' ? eski.tur === 'emir' && eski.acik === r.acik : true);
    const sonuc = ayni ? eski as R : r;
    yeniSatir.set(r.anahtar, sonuc);
    return sonuc;
  };
  const emirImzasi = (v: EmirVerisi) => JSON.stringify([v.e.no, v.e.urun, v.e.termin, v.e.acil, v.e.bekletme, v.e.dilimler, v.hazir, v.durur, v.uyarili, v.maddeHazir, v.maddeToplam,
    v.adet, v.kisiler, v.makineler, v.riskli, v.ilk, v.bagsiz, v.calisan.length]);
  const opImzasi = (x: OpBilgisi) => {
    const p = x.s.paket, r = x.s.sonuc;
    return JSON.stringify([x.s.durum, x.s.bitti, x.hal, p ? [p.status, p.version ?? null, p.dirty ?? null, p.updatedAt ?? null, p.op, p.machine] : null,
      r ? [r.state, r.good, r.scrap, r.at] : null, x.hucreler.map((h) => h.durum), x.plan, x.ilkParca, x.makine, x.kisi]);
  };
  const bloklar: Satir[][] = veriler.map((v) => {
    const acik = acikMi(v.e.anahtar);
    const emirSatiri = satiri({ tur: 'emir' as const, anahtar: `e:${v.e.anahtar}`, emir: v.e.anahtar, acik, imza: emirImzasi(v) });
    const opSatirlari: Satir[] = v.oplar.map((x) => satiri({ tur: 'op', anahtar: opAnahtari(x), emir: v.e.anahtar, paketId: x.s.paket?.id ?? null, imza: opImzasi(x) }));
    if (!suzgecVar) return acik ? [emirSatiri, ...opSatirlari] : [emirSatiri];
    const emirTutar = sutunSuzgeciUygula(sutunlar, [emirSatiri], sutunSuzgeci, metin).length > 0;
    const tutanOplar = sutunSuzgeciUygula(sutunlar, opSatirlari, sutunSuzgeci, metin);
    if (!emirTutar && !tutanOplar.length) return [];
    const emirAcik: Satir = { ...emirSatiri, acik: acilan.get(v.e.anahtar) ?? true };
    return emirAcik.acik ? [emirAcik, ...(tutanOplar.length ? tutanOplar : opSatirlari)] : [emirAcik];
  }).filter((b) => b.length > 0);
  // 4393: liste emir başına sayfalanır (emir ve açık operasyonları aynı sayfada kalır). Uzun listede "Bütün operasyonları aç"
  // binlerce hücre çizip sayfayı kilitliyordu; bir sayfada en çok SAYFA_BOYU emir çizilir. Süzgeç değişince ilk sayfaya dönülür,
  // açık paketin emri başka sayfadaysa o sayfaya gidilir.
  // Sayfa, seçildiği süzgeçle birlikte saklanır: süzgeç (durum çipi, eksik madde, sütun süzgeci, gruplama) değişince 1. sayfa okunur.
  const sayfaAnahtari = JSON.stringify([suz, eksikMadde, sutunSuzgeci, grup]);
  const sayfaSayisi = Math.max(1, Math.ceil(bloklar.length / SAYFA_BOYU));
  // Süzgeç değişince saklı sayfa da 1'e iner; yoksa eski süzgece dönünce eski sayfa geri gelirdi.
  if (sayfaHam.anahtar !== sayfaAnahtari) sayfaYaz({ anahtar: sayfaAnahtari, sayfa: 1 });
  const sayfa = sayfaHam.anahtar === sayfaAnahtari ? Math.min(sayfaHam.sayfa, sayfaSayisi) : 1;
  const sayfaGit = (n: number) => { sayfaYaz({ anahtar: sayfaAnahtari, sayfa: n }); };
  const seciliBlok = seciliId === null ? -1 : bloklar.findIndex((b) => b.some((r) => r.tur === 'op' && r.paketId === seciliId));
  const seciliSayfa = seciliBlok < 0 ? null : Math.floor(seciliBlok / SAYFA_BOYU) + 1;
  // Paket açılınca ya da açık paketin emri başka sayfaya kayınca o sayfaya gidilir; kullanıcı sayfayı değiştirirse açık paket onu geri çekmez.
  useEffect(() => {
    if (seciliSayfa !== null) sayfaYaz({ anahtar: sayfaAnahtari, sayfa: seciliSayfa });
  }, [seciliId, seciliSayfa]);
  const satirlar: Satir[] = bloklar.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU).flat();
  oncekiSatir.current = yeniSatir;
  const satirSec = (r: Satir) => {
    if (r.tur === 'emir') { acKapa(V(r).e.anahtar, !r.acik); return; }
    const p = X(r).s.paket;
    // Çekmece kapanınca odak satıra döner; Tablo satır öğesini vermez, anahtarından bulunur.
    if (p) ac(p, undefined, [...document.querySelectorAll<HTMLElement>('tr[data-satir]')].find((el) => el.dataset.satir === r.anahtar));
  };
  const suzgecDegistir = (a: string, d: string) => { sutunSuzgeciYaz((o) => ({ ...o, [a]: d })); };
  // Kayıtlı görünüm: iş durumu, sütun süzgeci, gizli sütunlar ve sütun düzeni.
  const simdikiGorunum = () => ({ suz, sutunSuzgeci, gizli: JSON.parse(gizliYazi(gizli)) as unknown, duzen });
  const gorunumUygula = (d: unknown) => {
    if (typeof d !== 'object' || d === null) return;
    const g = d as Record<string, unknown>;
    if (typeof g.suz === 'string') suzYaz(takipSuzgeciOku(g.suz));
    if (metinKaydi(g.sutunSuzgeci)) sutunSuzgeciYaz(g.sutunSuzgeci);
    if (Array.isArray(g.gizli)) gizliKaydet(gizliOku(JSON.stringify(g.gizli)));
    if (typeof g.duzen === 'object' && g.duzen !== null) duzenYaz(duzenCoz(JSON.stringify(g.duzen)));
  };

  return (
    <div className="tc-ay2-takip">
      <div className="tc-ay2-takip-cipler" role="group" aria-label="İş durumu">
        {TAKIP_SUZGECLERI.map(([k, l]) => {
          const n = sayilar.get(k) ?? 0;
          if ((k === 'kmBagsiz' || k === 'uyariyla') && n === 0 && suz !== k) return null;
          return (
            <button key={k} type="button" className="tc-ay2-takip-cip" aria-pressed={suz === k} data-sifir={n === 0 ? '' : undefined} data-ton={k === 'eksik' && n ? 'stop' : undefined} onClick={() => suzYaz(k)}>
              {l} <span className="tc-ay2-takip-cip-sayi">{n}</span>
            </button>
          );
        })}
      </div>
      <GorunumSekmeleri etiket="Kayıtlı görünümler" tablo={IZGARA} hazir={HAZIR_GORUNUMLER} simdiki={simdikiGorunum} uygula={gorunumUygula} />
      {yayinlar && topluSecim && gecerli.length ? (
        <div className="tc-ay2-takip-toplu" role="toolbar" aria-label="Seçilenler">
          <span role="status">{gecerli.length} iş seçili</span>
          {gonderilecek.length ? <Dugme tur="birincil" simge="next" title={`${String(gonderilecek.length)} işi terminale gönder`} onClick={() => gonderSor(gonderilecek)}>{gonderilecek.length} işi gönder</Dugme> : null}
          {cekGorunur ? <Dugme tur="tehlike" simge="rotate" title={`${String(cekilecek.length)} işi operatörden geri çek`} onClick={() => geriCekSor(cekilecek, true)}>{cekilecek.length} işi geri çek</Dugme> : null}
          <Menu etiket="Seçilenler için diğer işlemler" ipucu="Diğer işlemler" ogeler={digerIslemler} />
        </div>
      ) : null}
      {emirler.length === 0 ? (
        <div className="tc-ay2-soluk tc-ay2-bos-satir" role="status">
          {paketler.length ? (
            <>Bu durumda iş yok.{suz !== 'tumu' ? <Dugme tur="ikincil" onClick={() => suzYaz('tumu')}>Tümünü göster</Dugme> : null}</>
          ) : (
            <>Hazırlanacak iş yok. Üretim emri açılınca operasyonları burada görünür.{duzenler ? <Dugme tur="birincil" simge="plus" onClick={yeni}>Yeni paket</Dugme> : null}</>
          )}
        </div>
      ) : null}
      <div className="tc-ay2-takip-ust">
        {dar ? null : <SutunSecici gizli={gizli} gizliYaz={gizliKaydet} sorunluGizli={sorunluGizli} />}
        {yayinlar && emirler.length ? (
          <button
            type="button" className="tc-ay2-takip-hepsi" aria-pressed={topluSecim}
            title={topluSecim ? 'Toplu seçimi kapat' : 'Birden çok işi seçip birlikte gönder ya da geri çek'}
            onClick={() => { if (topluSecim) seciliYaz(new Set()); topluSecimYaz(!topluSecim); }}
          ><Simge ad="check" boyut="k" />{topluSecim ? 'Seçimi bitir' : 'Toplu seç'}</button>
        ) : null}
        {emirler.length > 1 ? (
          <button
            type="button" className="tc-ay2-takip-hepsi" aria-pressed={hepsiAcik} aria-label={hepsiAcik ? 'Operasyonları kapat' : 'Bütün operasyonları aç'}
            title={hepsiAcik ? 'Operasyonları kapat' : bloklar.length > SAYFA_BOYU ? 'Bütün sayfalardaki operasyonları açar' : 'Bütün operasyonları aç'} onClick={() => hepsiniAc(!hepsiAcik)}
          >
            <Simge ad={hepsiAcik ? 'up' : 'down'} boyut="k" /><span className="tc-ay2-takip-dar-gizli">{hepsiAcik ? 'Operasyonları kapat' : 'Bütün operasyonları aç'}</span>
          </button>
        ) : null}
      </div>
      {emirler.length ? (
        <div className="tc-ay2-takip-izgara" data-kutulu={yayinlar && topluSecim ? '' : undefined} data-dar={dar ? '' : undefined}>
          <Tablo
            etiket="Hazırlık listesi"
            kip="kaydir"
            sutunlar={sutunlar}
            satirlar={satirlar}
            satirAnahtari={(r) => r.anahtar}
            satirTuru={satirTuru}
            satirSec={satirSec}
            sayfalama={bloklar.length > SAYFA_BOYU ? { sayfa, sayfaBoyu: SAYFA_BOYU, toplam: bloklar.length, degistir: sayfaGit, etiket: 'Hazırlık listesi sayfaları' } : undefined}
            bosMesaj="Süzgece uyan iş yok."
            izgara={{
              anahtar: IZGARA,
              gizle: (a) => { if (SUTUNLAR.some((k) => k.anahtar === a)) gizliKaydet(new Set([...gizli, a as SutunAnahtari])); },
              suzgec: { degerler: sutunSuzgeci, degistir: suzgecDegistir },
            }}
          />
        </div>
      ) : null}
    </div>
  );
});

// Tek ve toplu geri çekme aynı pencereden geçer (ayrıntıdaki düğme dahil). Başlamış iş ayrıca söylenir.
export function GeriCekPenceresi({ paketler, sonuclar, mesgul, kapat, onayla }: {
  paketler: readonly Pkg[] | null; sonuclar: Readonly<Record<string, Result>>; mesgul: boolean; kapat: () => void; onayla: (l: readonly Pkg[]) => void;
}) {
  const l = (paketler ?? []).filter(geriCekilebilir);
  const calisan = l.filter((p) => calisiyorMu(sonuclar[p.id])).length;
  const ad = (p: Pkg) => `${p.no} · ${p.op || (p.tmi?.opNo !== undefined ? `Op ${String(p.tmi.opNo)}` : 'Operasyon girilmedi')}`;
  return (
    <OnayPenceresi
      acik={paketler !== null} baslik="Operatörden geri çek" tehlikeli yukleniyor={mesgul}
      onayMetni={l.length > 1 ? `${String(l.length)} işi geri çek` : 'Geri çek'}
      onayla={() => { if (l.length) onayla(l); else kapat(); }} vazgec={kapat}
    >
      {l.length === 1 ? <p><b>{ad(l[0]!)}</b> operatör ekranından kalkar.</p> : null}
      {l.length > 1 ? (
        <>
          <p>{l.length} iş operatör ekranından kalkar:</p>
          <ul className="tc-ay2-takip-liste">{l.map((p) => <li key={p.id}>{ad(p)}</li>)}</ul>
        </>
      ) : null}
      {calisan ? <p className="tc-ay2-kirmizi tc-ay2-takip-uyari"><Simge ad="alert" boyut="k" /><span>{l.length === 1 ? 'Bu iş' : `${String(calisan)} iş`} şu an operatörde başlamış durumda; operatörün ekranından düşer.</span></p> : null}
      {l.length ? <p>Sayım, ölçüm ve gönderim geçmişi silinmez. Yeniden terminale gönderene kadar operatör göremez.</p> : <p>Geri çekilecek iş yok.</p>}
    </OnayPenceresi>
  );
}
