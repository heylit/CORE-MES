import type { ReactNode } from 'react';
import type { SiparisAsamalariCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { LogoRozetCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { SiparisListeKalemi } from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikSiparisSatiri } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { LogoRozetHucresi, Rozet, kayitIziSutunu, kaynakSutunu, onaylayanSutunu, type LogoRozetBilgisi, type Sutun, logoRozetAdi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { BEKLEYEN_HALI, EksikDugmesi, eksikHucreMetni, eksikOzeti, logoPenceresiIpucu } from '../logo/disari.ts';
import { SIPARIS_DURUMU, fiyatMetni, kalanGun, miktarMetni, paraMetni, tarihMetni, terminMetni, zamanMetni } from './gorunum.ts';
import { IadeRozetleri, hedefMetni, iadeSayisi, sevkKalani, sevkiTamam } from './iade.tsx';
import { kalemSayisiHucresi, projeAdi, projeHucresi } from './liste-hucreleri.tsx';
import { logoCsv, logoHucresi, logoKalemSatirlari, logoSatiri, type LogoSatiri } from './logo-satiri.tsx';
import { AsamaRozeti, KalemFazlasi, SiparisFazlasi, fazlaKalemMetni, type FazlaKalem } from './SiparisAkisi.tsx';

// Satış siparişleri listesinin satırı ve sütunları; ekran ve CSV aynı sütunları kurar (CSV bütün listeyi, ekran açık sayfayı yazar).
// 4457 D4: kalem satırı siparişin alanlarını taşır (satıra basınca sipariş açılır); hücreler `kalemi` varken kalemin değerini yazar.
export type Siparis = Extract<BirlesikSiparisSatiri, { kaynak: 'core' }> & { kalemi?: SiparisListeKalemi };
// 4763: liste, siparişlerle birlikte eksiği yüzünden henüz sipariş olmamış Logo belgelerini de taşır; onların hücreleri logo-satiri.tsx'tedir.
export type Satir = Siparis | LogoSatiri;
export const satirYap = (x: BirlesikSiparisSatiri): Satir => (x.kaynak === 'logo' ? logoSatiri(x) : x);
export const kalemSatiriMi = (s: Satir): boolean => (s.kaynak === 'logo' ? s.logoKalemi !== undefined : s.kalemi !== undefined);
export const satirAnahtari = (s: Satir): string | number => (s.kaynak === 'logo'
  ? (s.logoKalemi === undefined ? s.id : `l${String(s.logoKayitNo)}-${String(s.logoKalemi.sira)}`) : s.kalemi ? `k${String(s.kalemi.id)}` : s.id);
export const satirNo = (s: Satir): string => (s.kaynak === 'logo' ? s.no ?? s.logoNo : s.no);
const siparisler = (l: readonly Satir[]): Siparis[] => l.filter((s): s is Siparis => s.kaynak === 'core');

type KalemSevki = NonNullable<SiparisAsamalariCevabi['asamalar'][number]['kalemler']>[number];
// Akış ucunun bir istekte aldığı en çok sipariş (sözleşmedeki SIPARIS_ASAMA_SINIRI); sayfa 200 satırda iki istek gider.
const AKIS_PARCASI = 100;
const ROZET_PARCASI = 200;
const parcala = (idler: readonly number[], boy: number): number[][] =>
  Array.from({ length: Math.ceil(idler.length / boy) }, (_x, i) => idler.slice(i * boy, (i + 1) * boy));

// Listenin başka uçlardan gelen kısmı: aşama ve sevk (akış), Logo rozeti.
export interface Bakis {
  asamalar: SiparisAsamalariCevabi | undefined;
  logo: (id: number) => LogoRozetBilgisi | null;
  logoHata: boolean;
}
export const siparisKimlikleri = (l: readonly Satir[]): number[] => siparisler(l).map((s) => s.id);
export const akistakiler = (l: readonly Satir[]): number[] => siparisler(l).filter((s) => s.durum !== 'taslak').map((s) => s.id);
export async function asamalariOku(idler: readonly number[]): Promise<SiparisAsamalariCevabi> {
  const cevaplar = await Promise.all(parcala(idler, AKIS_PARCASI).map((p) => api.get<SiparisAsamalariCevabi>(`/akis/siparis-asamalari?idler=${p.join(',')}`)));
  return { asamalar: cevaplar.flatMap((c) => c.asamalar) };
}
// CSV'nin bütün satırları için; okunamayan kısım ekrandaki gibi boş kalır.
export async function bakisOku(l: readonly Satir[]): Promise<Bakis> {
  const [asamalar, rozetler] = await Promise.all([
    asamalariOku(akistakiler(l)).catch(() => undefined),
    Promise.all(parcala(siparisKimlikleri(l), ROZET_PARCASI).map((p) => api.get<LogoRozetCevabi>(`/logo/belge-durumlari?tur=satis-siparisi&id=${p.join(',')}`)))
      .catch((): LogoRozetCevabi[] => []),
  ]);
  const harita = new Map(rozetler.flatMap((c) => c.durumlar).map((d) => [d.id, d]));
  return { asamalar, logo: (id) => harita.get(id) ?? null, logoHata: false };
}

const sayiMetni = (n: number): string => miktarMetni(String(n));
const kalemAdi = (k: SiparisListeKalemi): string => [k.malzemeKodu, k.malzemeAdi].filter(Boolean).join(' · ') || '—';
// Sipariş biriminde girilen kalem o birimle yazılır (sipariş içindeki gibi); sevk adedi kartın birimindedir.
const kalemMiktari = (k: SiparisListeKalemi): string => (k.siparisBirimi === null
  ? `${miktarMetni(k.miktar)}${k.birim ? ` ${k.birim}` : ''}` : `${miktarMetni(k.siparisBirimi.miktar)} ${k.siparisBirimi.ad}`);
const kalemFiyati = (k: SiparisListeKalemi, pb: string): string | null => (k.siparisBirimi?.birimFiyat != null
  ? `${fiyatMetni(k.siparisBirimi.birimFiyat, pb)} / ${k.siparisBirimi.ad}` : k.birimFiyat === null ? null : fiyatMetni(k.birimFiyat, pb));
const birimli = (n: number, k: SiparisListeKalemi): string => `${sayiMetni(n)}${k.birim ? ` ${k.birim}` : ''}`;
const sevkTamam = (k: SiparisListeKalemi, v: KalemSevki): boolean => v.sevkEdilen !== null && sevkiTamam(Number(k.miktar), v.sevkEdilen, v.iade);

const SUTUNLAR: Sutun<Siparis>[] = [
  {
    anahtar: 'no',
    baslik: 'Sipariş',
    sirala: true,
    sabit: 'sol',
    csv: (s) => s.no,
    hucre: (s) => (
      <span className="tc-sp-ad">
        <strong className="mono tc-sp-kod">{s.no}</strong>
        {s.logoBaglanacak === true && <span className="tc-sp-soluk">Logo'ya bağlanacak</span>}
      </span>
    ),
  },
  { anahtar: 'firma', kartta: true, baslik: 'Firma', sirala: true, hucre: (s) => s.firmaAd ?? `Firma ${s.firmaId}` },
  { anahtar: 'firmaKodu', baslik: 'Firma kodu', sirala: true, kirilmaz: true, hucre: (s) => s.firmaKodu ?? '—' },
  { anahtar: 'musteriSiparisNo', baslik: 'Müşteri sipariş no', sirala: true, kirilmaz: true, kartta: true, hucre: (s) => s.musteriSiparisNo ?? '—' },
  { anahtar: 'proje', baslik: 'Proje', sirala: true, kartta: true, hucre: (s) => projeHucresi(s.proje, s.kalemler, [s.musteriSiparisNo, s.no]), csv: (s) => projeAdi(s.proje) },
  { anahtar: 'odemeKosulu', baslik: 'Ödeme koşulu', sirala: true, bossaGizle: true, kes: true, hucre: (s) => s.odemeKosulu },
  { anahtar: 'aciklama', baslik: 'Açıklama', sirala: true, bossaGizle: true, kes: true, hucre: (s) => s.aciklama },
  { anahtar: 'siparisTarihi', baslik: 'Tarih', sirala: true, kirilmaz: true, hucre: (s) => tarihMetni(s.siparisTarihi) },
  {
    anahtar: 'termin',
    kartta: true,
    baslik: 'Termin',
    sirala: true,
    csv: (s) => (s.termin === null ? '' : tarihMetni(s.termin)),
    hucre: (s) => {
      const acik = s.durum === 'taslak' || s.durum === 'onayli';
      const kalan = acik && s.termin !== null ? kalanGun(s.termin) : null;
      return (
        <span className="tc-sp-ad tc-sp-termin-hucre">
          <span className={s.termin === null ? 'tc-sp-soluk' : undefined}>{terminMetni(s.termin)}</span>
          {kalan && <span className={kalan.gecikti ? 'tc-sp-gecikme' : 'tc-sp-soluk'}>{kalan.metin}</span>}
        </span>
      );
    },
  },
  { anahtar: 'tutar', kartta: true, baslik: 'Tutar (KDV dahil)', sirala: true, hizala: 'sag', kirilmaz: true, hucre: (s) => paraMetni(s.genelToplam, s.paraBirimi) },
  { anahtar: 'durum', baslik: 'Durum', sirala: true, hucre: (s) => <Rozet ton={SIPARIS_DURUMU[s.durum].ton}>{SIPARIS_DURUMU[s.durum].etiket}</Rozet> },
];

const ARSIV_SUTUNU: Sutun<Siparis> = {
  anahtar: 'arsivleyen',
  baslik: 'Arşivleyen',
  hucre: (s) => (s.arsiv === null ? '—' : (
    <span className="tc-sp-ad">
      <span>{s.arsiv.kisi ?? '—'}</span>
      <span className="tc-sp-soluk">{zamanMetni(s.arsiv.an)}</span>
    </span>
  )),
  csv: (s) => (s.arsiv === null ? '' : `${s.arsiv.kisi ?? '—'} · ${zamanMetni(s.arsiv.an)}`),
};

const IZ_SUTUNU: Sutun<Siparis> = { ...kayitIziSutunu<Siparis>((s) => s.iz), sirala: true };
const ONAYLAYAN: Sutun<Siparis> = { ...onaylayanSutunu<Siparis>((s) => s.onaylar), sirala: true };

const eksikMetni = (s: Siparis): string => eksikHucreMetni(s.eksik) ?? '';
const FIYATLI: ReadonlySet<string> = new Set(['tutar', 'birimFiyat']);
// Durum 1280'de kaydırmadan görünsün diye öndedir. Sonra eksik (4763), kalem, termin ve sevk; fiyat ve tarih sağda (ızgarada sıra kullanıcıya göre değişir).
const SIRA = ['no', 'durum', 'firma', 'firmaKodu', 'eksik', 'musteriSiparisNo', 'proje', 'kalem', 'termin', 'miktar', 'sevk', 'kalan', 'fazla', 'birimFiyat', 'tutar', 'siparisTarihi', 'odemeKosulu', 'aciklama'];
// Fazla sekmesinde aranan sayı telefonda yana kaydırmadan görünsün.
const FAZLA_SIRASI = ['no', 'fazla', ...SIRA.filter((a) => a !== 'no' && a !== 'fazla')];

export function sutunlariKur({ bakis, satirlar, ara, fiyatGorur, arsivde, fazlada, eksigiAc, pdf }: {
  bakis: Bakis; satirlar: readonly Satir[]; ara: string; fiyatGorur: boolean; arsivde: boolean; fazlada: boolean; eksigiAc: (s: Satir) => void; pdf: Sutun<Satir>;
}): Sutun<Satir>[] {
  const asama = new Map((bakis.asamalar?.asamalar ?? []).map((a) => [a.siparisId, a]));
  const sevk = new Map((bakis.asamalar?.asamalar ?? []).flatMap((a) => (a.kalemler ?? []).map((k) => [k.satirId, k] as const)));
  // Sevk bilgisi yoksa (taslak, okunamadı, ölçülmeyen kalem) hücre boş kalır; sıfır uydurulmaz.
  const kalemSevki = (s: Siparis, k: SiparisListeKalemi): KalemSevki | null => {
    const v = s.durum === 'taslak' ? undefined : sevk.get(k.id);
    return v === undefined || v.sevkEdilen === null ? null : v;
  };
  const sevkHucresi = (s: Siparis, k: SiparisListeKalemi): ReactNode => {
    const v = kalemSevki(s, k);
    if (v === null || v.sevkEdilen === null) return null;
    return (
      <span className="tc-sp-ad">
        <span>{`${sayiMetni(v.sevkEdilen)} / ${(v.iade?.ek ?? 0) > 0 ? hedefMetni(Number(k.miktar), v.iade) : birimli(Number(k.miktar), k)}`}</span>
        {v.yolda > 0 && <span className="tc-sp-soluk">{`${sayiMetni(v.yolda)} yolda`}</span>}
        {iadeSayisi(v.iade) !== null && <span className="tc-sp-soluk">{iadeSayisi(v.iade)}</span>}
      </span>
    );
  };
  const kalanHucresi = (s: Siparis, k: SiparisListeKalemi): string | null => {
    const v = kalemSevki(s, k);
    return v === null || v.sevkEdilen === null ? null : birimli(sevkKalani(Number(k.miktar), v.sevkEdilen, v.iade), k);
  };
  // Çok kalemli siparişin üst satırı kalem sayısıyla yazar: sevk edilen tamamlanan kalem, kalan bitmemiş kalemdir (ölçülen kalemler).
  const olculenler = (s: Siparis) => (s.kalemler ?? []).flatMap((k) => { const v = kalemSevki(s, k); return v === null ? [] : [{ k, v }]; });
  // 4827: siparişten fazla sevke alınan kalemler; akış okunamadıysa rozet de boş kalır.
  const fazlasi = (k: SiparisListeKalemi): FazlaKalem[] => { const f = sevk.get(k.id)?.fazla; return f == null ? [] : [{ satirId: k.id, ad: kalemAdi(k), ozet: f }]; };
  const tek = (s: Siparis): SiparisListeKalemi | null => (s.kalemler?.length === 1 ? s.kalemler[0] ?? null : null);
  const kalemSutunlari: Sutun<Siparis>[] = [
    {
      anahtar: 'kalem', kartta: true, baslik: 'Kalem', kes: true,
      hucre: (s) => { const k = tek(s); return k !== null ? kalemAdi(k) : kalemSayisiHucresi(ara, (s.kalemler ?? []).map((x) => ({ ad: kalemAdi(x), aranan: [[x.malzemeKodu, x.malzemeAdi]], proje: x.proje }))); },
      csv: (s) => { const k = tek(s); return k !== null ? kalemAdi(k) : s.kalemler === undefined || s.kalemler.length === 0 ? '' : `${String(s.kalemler.length)} kalem`; },
    },
    { anahtar: 'miktar', kartta: true, baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (s) => { const k = tek(s); return k === null ? null : kalemMiktari(k); } },
    { anahtar: 'birimFiyat', baslik: 'Birim fiyat', hizala: 'sag', kirilmaz: true, hucre: (s) => { const k = tek(s); return k === null ? null : kalemFiyati(k, s.paraBirimi); } },
    {
      anahtar: 'sevk', baslik: 'Sevk edilen', hizala: 'sag', kirilmaz: true,
      hucre: (s) => {
        const k = tek(s);
        if (k !== null) return sevkHucresi(s, k);
        const o = olculenler(s);
        return o.length === 0 ? null : `${String(o.filter((x) => sevkTamam(x.k, x.v)).length)} / ${String(o.length)} kalem`;
      },
      csv: (s) => { const o = olculenler(s); return o.length === 0 ? '' : `${String(o.filter((x) => sevkTamam(x.k, x.v)).length)}/${String(o.length)}`; },
    },
    {
      anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', kirilmaz: true,
      hucre: (s) => {
        const k = tek(s);
        if (k !== null) return kalanHucresi(s, k);
        const o = olculenler(s);
        return o.length === 0 ? null : `${String(o.filter((x) => !sevkTamam(x.k, x.v)).length)} kalem`;
      },
    },
  ];
  const fazlaSutunu: Sutun<Siparis> = {
    anahtar: 'fazla', kartta: true, baslik: 'Fazla', kirilmaz: true, bossaGizle: true, kartTamSatir: true,
    hucre: (s) => { const l = (s.kalemler ?? []).flatMap(fazlasi); return l.length === 0 ? null : <SiparisFazlasi fazlalar={l} />; },
    csv: (s) => { const l = (s.kalemler ?? []).flatMap(fazlasi); return l.length === 0 ? '' : fazlaKalemMetni(l); },
  };
  // Alt satırda yalnız kaleme ait hücreler dolar; öteki hücreler boş kalır (siparişin değeri üstteki satırdadır).
  const kalemHucresi: Record<string, (k: SiparisListeKalemi, s: Siparis) => ReactNode> = {
    no: (k) => <span className="tc-sp-soluk">{`${String(k.sira)}. kalem`}</span>,
    kalem: (k) => kalemAdi(k),
    proje: (k, s) => (k.proje ? projeHucresi(k.proje, [], [s.musteriSiparisNo, s.no]) : null),
    miktar: (k) => kalemMiktari(k),
    birimFiyat: (k, s) => kalemFiyati(k, s.paraBirimi),
    // Kalem tutarı KDV hariçtir; sütun başlığı siparişin KDV dahil tutarını söyler, karışmasın diye "+ KDV" yazılır.
    tutar: (k, s) => (k.tutar === null ? null : `${paraMetni(k.tutar, s.paraBirimi)} + KDV`),
    sevk: (k, s) => sevkHucresi(s, k),
    kalan: (k, s) => kalanHucresi(s, k),
    termin: (k, s) => terminMetni(k.termin ?? s.termin),
    fazla: (k) => { const [f] = fazlasi(k); return f === undefined ? null : <KalemFazlasi f={f} />; },
    durum: (k, s) => {
      const v = kalemSevki(s, k);
      if (v === null) return null;
      const hal = sevkTamam(k, v) ? <Rozet ton="tamam">Sevk edildi</Rozet> : (v.sevkEdilen ?? 0) > 0 ? <Rozet ton="bilgi">Kısmi sevk</Rozet> : v.yolda > 0 ? <Rozet ton="bilgi" gorunum="cizgi">Yolda</Rozet> : null;
      return v.iade === undefined ? hal : <span className="tc-sp-parti-cipleri">{hal}<IadeRozetleri iadeler={[v.iade]} /></span>;
    },
  };
  const durumSutunu: Sutun<Siparis> = {
    anahtar: 'durum', baslik: 'Durum', sirala: true,
    hucre: (s) => (
      <span className="tc-sp-parti-cipleri">
        <Rozet ton={SIPARIS_DURUMU[s.durum].ton}>{SIPARIS_DURUMU[s.durum].etiket}</Rozet>
        {s.durum === 'onayli' && <AsamaRozeti asama={asama.get(s.id)?.asama} terminRiski={asama.get(s.id)?.terminRiski} />}
        {s.durum === 'onayli' && <IadeRozetleri iadeler={(asama.get(s.id)?.kalemler ?? []).map((k) => k.iade)} />}
      </span>
    ),
    csv: (s) => SIPARIS_DURUMU[s.durum].etiket,
  };
  // 3344: Logo'ya gidiş rozeti.
  const logoSutunu: Sutun<Siparis> = {
    anahtar: 'logo', baslik: 'Logo', suzgecsiz: true, hucre: (s) => <LogoRozetHucresi bilgi={bakis.logo(s.id)} hata={bakis.logoHata} />,
    csv: (s) => { const d = bakis.logo(s.id); return d === null ? '' : logoRozetAdi(d); },
  };
  // 4763: neyin eksik olduğu; Logo'da kalan satır ya da bekleyen belgede düğme, eksiği tamamlama penceresini açar.
  const eksikDugmesi = (s: Satir, metin: string, ipucu: string | undefined): ReactNode => (
    <EksikDugmesi no={satirNo(s)} metin={metin} ipucu={ipucu} ac={() => { eksigiAc(s); }} />
  );
  const eksikSutunu: Sutun<Siparis> = {
    anahtar: 'eksik', kartta: true, baslik: 'Eksik', bossaGizle: true, kirilmaz: true, csv: eksikMetni,
    hucre: (s) => {
      const metin = eksikHucreMetni(s.eksik);
      const ipucu = logoPenceresiIpucu(s.eksik);
      if (metin === null) return null;
      return ipucu !== null ? eksikDugmesi(s, metin, ipucu) : <span className="tc-sp-soluk">{metin}</span>;
    },
  };
  // 3768: Firma kodu bizim firma kodumuzdur (3399 a), müşteri kodu değil. Görünen satırların hiçbirinde yoksa sütun çizilmez: kod
  // listesi tanımlı olmayan kurulumda boş sütun müşterinin kodu eksikmiş gibi okunuyordu.
  const kodlu = siparisler(satirlar).some((s) => s.firmaKodu !== null);
  // Arşivde yalnız iptal edilmiş sipariş durur; hep aynı olan Durum sütunu yerine arşivleyen gösterilir.
  const temel = (fazlada ? FAZLA_SIRASI : SIRA).flatMap((a) => [...SUTUNLAR, eksikSutunu, ...kalemSutunlari, fazlaSutunu].filter((k) => k.anahtar === a))
    .filter((k) => (fiyatGorur || !FIYATLI.has(k.anahtar)) && (!arsivde || k.anahtar !== 'durum') && (kodlu || k.anahtar !== 'firmaKodu'))
    .map((k) => (k.anahtar === 'durum' ? durumSutunu : k));
  const birlesik = (x: Sutun<Siparis>): Sutun<Satir> => {
    const { csv, siraDegeri: _sunucudaSiralanir, ...oteki } = x;
    const siparisHucresi = (s: Siparis): ReactNode => (s.kalemi ? (kalemHucresi[x.anahtar]?.(s.kalemi, s) ?? null) : x.hucre(s));
    return {
      ...oteki,
      suzgecMetni: undefined,
      hucre: (s) => {
        if (s.kaynak === 'core') return siparisHucresi(s);
        if (x.anahtar !== 'eksik' || s.logoKalemi !== undefined) return logoHucresi(x.anahtar, s, ara);
        return eksikDugmesi(s, eksikOzeti(s.eksik) ?? BEKLEYEN_HALI[s.hal].metin, s.nedenler.join('\n') || undefined);
      },
      csv: (s) => {
        if (s.kaynak === 'logo') return logoCsv(x.anahtar, s);
        if (typeof csv === 'function') return csv(s);
        const h = siparisHucresi(s);
        return typeof h === 'string' || typeof h === 'number' ? h : '';
      },
    };
  };
  const [no, ...oteki] = [...temel, logoSutunu, ...(arsivde ? [ARSIV_SUTUNU] : []), IZ_SUTUNU, ONAYLAYAN].map(birlesik);
  const kaynak = { ...kaynakSutunu<Satir>((s) => (kalemSatiriMi(s) ? null : s.kaynak === 'logo' || s.logodanAlindi === true ? 'logo' : 'core')), sirala: true };
  const bas = [no, ...(fazlada ? oteki.filter((s) => s.anahtar === 'fazla') : []), kaynak].filter((s) => s !== undefined);
  return [...bas, ...oteki.filter((s) => !bas.includes(s)), pdf];
}

// Tek kalemli satır zaten kalemin kendisidir; açılacak alt satır yoktur.
export const kalemSatirlari = (s: Satir): Satir[] | null => (s.kaynak === 'logo' ? logoKalemSatirlari(s)
  : s.kalemi || (s.kalemler?.length ?? 0) <= 1 ? null : (s.kalemler ?? []).map((k): Siparis => ({ ...s, kalemi: k })));
