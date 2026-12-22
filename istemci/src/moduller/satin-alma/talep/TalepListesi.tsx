// 4414: Talepler tek tablodur (kullanıcı yazısı 12.12 19:36): ön talepler (fason adım, plan ihtiyacı, satış siparişi) ve bütün talepler aynı
// tabloda, hangi kısımdan geldiği "Talep sebebi" sütununda. Talebe basınca talebin sayfası açılır (TalepSayfasi); ön talep satırında
// "Talebe çevir" ve "Yoksay" durur. RFQ ve sipariş numarası herkese görünür; bağlantı yalnız satın alma okuyabilene (satin-alma.oku).
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { FasonOnTalep, OnTalep, PlanOnTalep, Talebim, TALEP_SEBEPLERI } from '#paylasilan/sozlesme/satin-alma.ts';
import { FiltreCipleri, LOGO_DURUM_ADI, LogoRozetHucresi, Rozet, Simge, Tablo, useBildirim, useIzgaraListesi, useLogoRozetleri, type FiltreCipi, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { useYetkiVarMi } from '../fiyat-yetkisi.ts';
import { kalemNerede } from './nerede.ts';
import { OnTalepAyrintisi, Yoksayilanlar, onTalepAnahtari, onTalepTuru } from './OnTalepler.tsx';
import { DURUM, beklemeIpucu, beklemeMetni, incelemeRozeti, talepMusteriTermini } from './ortak.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { talepEylemi } from './eylem-adresi.ts';
import { islemSutunu, type SatirIslemi } from '../ekran/islem-sutunu.tsx';
import { statuMetni, useFiyatOnayiPenceresi } from './TalepOnayiBandi.tsx';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';
import type { HazirBelge } from '../merkez/belge-pdf.ts';
import { BelgePenceresi } from '../ekran/BelgePenceresi.tsx';

export const SATIN_ALMA_OKUR = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] as const;
const ONCELIK: Record<NonNullable<Talebim['oncelik']>, { metin: string; ton: RozetTonu }> = {
  acil: { metin: 'Acil', ton: 'hata' }, normal: { metin: 'Normal', ton: 'bilgi' }, dusuk: { metin: 'Düşük', ton: 'pasif' },
};
type Kapsam = 'herkes' | 'benim';
type Durum = 'on' | 'sizde' | 'acik' | 'satin' | 'yolda' | 'geldi' | 'iptal' | 'hepsi';
// Sizi bekliyor: kendi talebinde onayınızı bekleyen şartlı alternatif (bugünkü kalem grubu talep satırına taşındı).
export const bekleyenIzin = (t: Talebim): number => (t.benim ? t.kalemler.reduce((n, k) => n + (k.sartliAlternatifler ?? []).filter((a) => a.izin === null).length, 0) : 0);
const durumGrubu = (t: Talebim): Exclude<Durum, 'on' | 'acik' | 'hepsi'> => (bekleyenIzin(t) > 0 ? 'sizde' : t.durum === 'iptal' ? 'iptal' : t.durum === 'teslim_alindi' ? 'geldi' : t.durum === 'siparis_verildi' ? 'yolda' : 'satin');
const DURUM_ADI: Record<Exclude<Durum, 'hepsi'>, string> = { on: 'Ön talep', sizde: 'Sizi bekliyor', acik: 'Açık', satin: 'Satın almada', yolda: 'Siparişte', geldi: 'Geldi', iptal: 'İptal' };

// "3 kalem · 1 açık · 2 siparişte": kalem kalem nerede olduğu (talep edenin dili; fiyatlı kalem sayısı yok).
export function kalemOzeti(t: Talebim): string {
  const n = t.kalemler.map((k) => kalemNerede(t, k).grup);
  const siparis = n.filter((g) => g === 'yolda').length;
  const geldi = n.filter((g) => g === 'geldi').length;
  const acik = n.filter((g) => g === 'sizde' || g === 'satin').length;
  return [`${String(t.kalemler.length)} kalem`, acik > 0 ? `${String(acik)} açık` : null, siparis > 0 ? `${String(siparis)} siparişte` : null,
    geldi > 0 ? `${String(geldi)} geldi` : null].filter(Boolean).join(' · ');
}

const teklifAdresi = (t: Talebim) => `/satin-alma/talepler?talep=${encodeURIComponent(t.id)}&bolum=quotes`;
const siparisAdresi = (t: Talebim) => `/satin-alma/talepler?talep=${encodeURIComponent(t.id)}&bolum=order`;

export const teklifMetni = (t: Talebim) => (t.teklifOzeti ? `${String(t.teklifOzeti.soruldu)} firma · ${String(t.teklifOzeti.fiyatVeren)} fiyat` : null);
// RFQ no ilk teklif isteğinde verilir; teklif sütunu kaç firmaya sorulduğunu ve kaçının fiyat verdiğini yazar.
function RfqHucresi({ t, baglanti }: { t: Talebim; baglanti: boolean }) {
  if (!t.rfqNo) return null;
  return baglanti ? <Link to={teklifAdresi(t)} className="sa-tl-bag">{t.rfqNo}</Link> : <span>{t.rfqNo}</span>;
}
function SiparisHucresi({ t, baglanti }: { t: Talebim; baglanti: boolean }) {
  const l = (t.siparisler ?? []).filter((s) => s.no !== null);
  if (l.length === 0) return null;
  const ilk = l[0]!.no!;
  const ek = l.length > 1 ? ` +${String(l.length - 1)}` : '';
  return (
    <span className="sa-tl-siparis" title={l.map((s) => s.no).join(', ')}>
      {baglanti ? <Link to={siparisAdresi(t)} className="sa-tl-bag mono">{ilk}</Link> : <span className="mono">{ilk}</span>}
      {ek && <span className="sa-talep-not">{ek}</span>}
    </span>
  );
}

type Sebep = (typeof TALEP_SEBEPLERI)[number];
export const SEBEP_ADI: Record<Sebep, string> = { elle: 'Serbest talep', fason: 'Fason adım', plan: 'Plan ihtiyacı', siparis: 'Satış siparişi', emir: 'Üretim emri' };
// 4708: siparişin sebebi talebinin sebebidir; yalnız serbest olanın adı değişir.
export const SIPARIS_SEBEBI_ADI: Record<Sebep, string> = { ...SEBEP_ADI, elle: 'Serbest sipariş' };
export const SEBEP_SIMGESI = { elle: 'edit', fason: 'wrench', plan: 'box', siparis: 'file', emir: 'layers' } as const;
const talepSebebi = (t: Talebim): Sebep => t.sebep ?? (t.kaynak === 'fason' ? 'fason' : t.uretimEmriNo ? 'emir' : 'elle');
export type TalepSatiri = { tur: 'talep'; t: Talebim } | { tur: 'on'; o: OnTalep };
const miktarYaz = (m: number | string) => (typeof m === 'string' ? m.replace('.', ',') : m.toLocaleString('tr-TR', { maximumFractionDigits: 4 }));
// 4473 (kullanıcı 14.12): tarihler tam yazılır (20.12.2026); talep tarihi açılış anının tesisteki günüdür.
const gunYaz = tarihMetni;
const talepGunu = (t: Talebim) => tarihMetni(tesisSaati(Date.parse(t.olusturma)).slice(0, 10));
const onBaslik = (o: OnTalep) => (o.kaynak === 'fason' ? `${o.emirNo} Op ${String(o.opNo)}${o.adim ? ` ${o.adim}` : ''}` : `${o.malzeme.kod} · ${o.malzeme.ad}`);
// 4702: ihtiyaç tarihi plandan gelir; boşsa sipariş termini tarih yerine geçmez, yalnız bilgi olarak yazılır.
const onTermini = (o: OnTalep): string | null => (o.kaynak === 'plan' ? null : o.musteriTermini ?? null);
const siparisReferansi = (termin: string | null): string | null => (termin === null ? null : `Sipariş termini ${gunYaz(termin)}`);
const ihtiyacHucresi = (gun: string | null | undefined, termin: string | null): ReactNode =>
  (gun ? gunYaz(gun) : termin === null ? null : <small title="Müşteri siparişinin termini; ihtiyaç tarihi boş">{siparisReferansi(termin)}</small>);
const onAlt = (o: OnTalep) => [`${miktarYaz(o.miktar)} ${o.birim}`, o.gerekenTarih ? `gereken ${gunYaz(o.gerekenTarih)}` : siparisReferansi(onTermini(o)),
  o.kaynak === 'fason' ? (o.parca ? o.parca.kod : null) : o.kaynak === 'plan' ? (o.emirler.length ? o.emirler.slice(0, 2).join(', ') + (o.emirler.length > 2 ? ` +${String(o.emirler.length - 2)}` : '') : null) : o.siparisNo,
].filter(Boolean).join(' · ');
// 4433: ön talebin Kalemler hücresi miktar ve kaynağın numarası; gereken tarih İhtiyaç tarihi sütunundadır.
const onKalem = (o: OnTalep) => [`${miktarYaz(o.miktar)} ${o.birim}`,
  o.kaynak === 'fason' ? (o.parca ? o.parca.kod : null) : o.kaynak === 'plan' ? (o.emirler.length ? o.emirler[0]! + (o.emirler.length > 1 ? ` +${String(o.emirler.length - 1)}` : '') : null) : o.siparisNo,
].filter(Boolean).join(' · ');
const ONCELIK_SIRASI: Record<NonNullable<Talebim['oncelik']>, number> = { acil: 0, normal: 1, dusuk: 2 };
// Sıralama değeri gösterilen metinden farklı olanlar: ihtiyaç tarihi ISO, öncelik önem sırası, kalem sayısı sayı.
// 4571 (kullanıcı 17.12 08:00Z): son açılan talep en üstte. Ön talep henüz açılmamıştır, talep tarihi yoktur: iki yönde de açılmış
// taleplerin altında kalır (boş değer sonda).
const SIRA_DEGERI = {
  tarih: (x: TalepSatiri) => (x.tur === 'talep' ? x.t.olusturma : null),
  ihtiyac: (x: TalepSatiri) => (x.tur === 'talep' ? x.t.ihtiyacTarihi : x.o.gerekenTarih) ?? null,
  oncelik: (x: TalepSatiri) => (x.tur === 'talep' && x.t.oncelik ? ONCELIK_SIRASI[x.t.oncelik] : null),
  kalem: (x: TalepSatiri) => (x.tur === 'talep' ? x.t.kalemler.length : null),
};
// 4473: yeni açılan talep üstte; kullanıcı başka sütuna göre sıralayabilir.
const ILK_SIRALAMA = { alan: 'tarih', yon: 'azalan' } as const;
const satirAnahtari = (x: TalepSatiri) => (x.tur === 'talep' ? x.t.id : `on-${onTalepAnahtari(x.o)}`);
const sebebi = (x: TalepSatiri): Sebep => (x.tur === 'talep' ? talepSebebi(x.t) : x.o.kaynak);

// 4532 (kullanıcı 16.12): firmasız boş Teklif Talep Formu; kayıtlı olmayan tedarikçiye elden ya da kendi postasıyla verilir. Talebin bütün
// kalemlerini taşır, Tedarikçi kutusu elle doldurulur. Formu sunucu üretir (firmalı formla aynı düzen); iptal ve kalemsiz talepte yok.
export const genelFormVar = (t: Talebim): boolean => t.durum !== 'iptal' && t.kalemler.length > 0;
// 4551 madde 2: genel (firmasız) form da firmalı formla aynı pencerede açılır; yanda düzenleme paneli, Yazdır / PDF panelde yazılanı basar.
function GenelFormHucresi({ t }: { t: Talebim }) {
  const [acik, acikYaz] = useState(false);
  if (!genelFormVar(t)) return null;
  const belge: HazirBelge = { html: '', pdf: { tur: 'teklif-talebi', talepId: t.id, firmaId: null, no: t.rfqNo ?? t.no }, formTalepId: t.id,
    kilitli: ['onayda', 'siparis_verildi', 'teslim_alindi', 'iptal'].includes(t.durum) };
  return (
    <>
      <button type="button" className="sa-tl-genel-form" title="Genel satın alma teklif talep formu: düzenle ve PDF al"
        onClick={(e) => { e.stopPropagation(); acikYaz(true); }}><Simge ad="file" boyut="k" /> Form</button>
      {/* Pencere tabloya taşınır (portal); tıklama satırı açmasın. */}
      <span className="sa-tl-pencere-kabi" onClick={(e) => { e.stopPropagation(); }}>
        <BelgePenceresi baslik={`Genel Teklif Talep Formu · ${t.rfqNo ?? t.no}`} html={acik ? belge : null} kapat={() => { acikYaz(false); }} />
      </span>
    </>
  );
}

// 4417: talebin o anki adımının tuşu Talep hücresinin altında; basmak talebin sayfasını açmaz, yalnız hedefe gider.
// 4557: teklif fiyat onayında satırda iki düğme: Onayla ve Reddet; ikisi de karar penceresini açar.
// 4665: talep onayında tek düğme "İncele ve onayla" talebin sayfasını açar; karar sayfadaki bantta verilir, satırdan karar yazılmaz.
function talepIslemi(t: Talebim, islemler: readonly string[], git: (adres: string) => void, onayAc: (t: Talebim, odak: 'onay' | 'ret') => void): SatirIslemi[] {
  const e = talepEylemi(t, islemler);
  if (!e) return [];
  if (e.etiket === 'Teklifi onayla') {
    return [
      { etiket: 'Onayla', simge: 'check', ad: `${t.no} fiyatı onayla`, yap: () => { onayAc(t, 'onay'); } },
      { etiket: 'Reddet', simge: 'x', ton: 'ret', ad: `${t.no} fiyatı reddet`, yap: () => { onayAc(t, 'ret'); } },
    ];
  }
  return [{ etiket: e.etiket, simge: e.simge, yap: () => { git(e.adres); } }];
}

export function TalepDurumu({ t }: { t: Talebim }) {
  const i = incelemeRozeti(t);
  if (!i) return <Rozet ton={t.statu === 'teklif_onaylandi' ? 'tamam' : DURUM[t.durum].ton}>{statuMetni(t)}</Rozet>;
  return <span className="sa-tl-durum" title={beklemeIpucu(i)}><Rozet ton={i.ton}>{i.metin}</Rozet>{i.bekleyenGun !== null && <span className="sa-talep-not">{beklemeMetni(i.bekleyenGun)}</span>}</span>;
}

export function TalepListesi({ talepler, onTalepler, yukleniyor, sec, cevir, yoksay, birlestir }: {
  talepler: readonly Talebim[]; onTalepler: readonly OnTalep[]; yukleniyor: boolean; sec: (t: Talebim) => void;
  cevir: ((l: readonly OnTalep[]) => void) | null; yoksay: ((o: FasonOnTalep | PlanOnTalep) => void) | null;
  // 2414 a: talepleri birleştirme satin-alma.yaz'dadır; yalnız "Satın almada" süzgecinde seçilir (birleşebilen durumlar).
  birlestir: ((l: readonly Talebim[]) => void) | null;
}) {
  const satinAlma = useYetkiVarMi(SATIN_ALMA_OKUR) === true;
  const satinAlmaYazar = useYetkiVarMi(['satin-alma.yaz']) === true;
  const islemler = useOturum().data?.islemler ?? [];
  const git = useNavigate();
  const { bildir } = useBildirim();
  const onay = useFiyatOnayiPenceresi();
  const [kapsam, kapsamYaz] = useState<Kapsam>('herkes');
  const [durum, durumYaz] = useState<Durum>('acik');
  const [ara, araYaz] = useState('');
  const hepsi = useMemo<TalepSatiri[]>(() => [...onTalepler.map((o) => ({ tur: 'on' as const, o })), ...talepler.map((t) => ({ tur: 'talep' as const, t }))], [talepler, onTalepler]);
  // Ön talebin sahibi yoktur (sistem önerir); "Benim"de yalnız kişinin kendi talepleri.
  const kapsamda = useMemo(() => hepsi.filter((x) => kapsam === 'herkes' || (x.tur === 'talep' && x.t.benim === true)), [hepsi, kapsam]);
  const uyar = (x: TalepSatiri, d: Durum) => {
    if (x.tur === 'on') return d === 'on' || d === 'acik' || d === 'hepsi';
    const t = x.t;
    return d === 'hepsi' ? true : d === 'on' ? false : d === 'acik' ? ['sizde', 'satin', 'yolda'].includes(durumGrubu(t)) : durumGrubu(t) === d;
  };
  const metin = ara.trim().toLocaleLowerCase('tr');
  const aranan = (x: TalepSatiri) => (x.tur === 'on'
    ? [onBaslik(x.o), onAlt(x.o), SEBEP_ADI[x.o.kaynak]]
    : [x.t.no, x.t.baslik, x.t.talepEdenAdi ?? '', x.t.rfqNo ?? '', SEBEP_ADI[talepSebebi(x.t)], x.t.uretimEmriNo ?? '', ...x.t.kalemler.flatMap((k) => [k.ad, k.uretimEmriNo ?? '']), ...(x.t.siparisler ?? []).map((s) => s.no ?? '')]
  ).join(' ').toLocaleLowerCase('tr');
  const satirlar = kapsamda.filter((x) => uyar(x, durum) && (metin === '' || aranan(x).includes(metin)));
  const say = (d: Durum) => kapsamda.filter((x) => uyar(x, d)).length;
  const durumlar: FiltreCipi<Durum>[] = (['on', 'sizde', 'acik', 'satin', 'yolda', 'geldi', 'iptal', 'hepsi'] as const)
    // Talep açan "Ön talep" süzgecini ön talep kalmasa da görür: Yoksayılanlar o süzgecin altındadır.
    .filter((d) => (d !== 'sizde' || say('sizde') > 0) && (d !== 'on' || onTalepler.length > 0 || cevir !== null))
    .map((d) => ({ deger: d, baslik: `${d === 'hepsi' ? 'Hepsi' : DURUM_ADI[d]} ${String(say(d))}` }));
  const kapsamlar: FiltreCipi<Kapsam>[] = [
    { deger: 'herkes', baslik: `Herkes ${String(hepsi.length)}` },
    { deger: 'benim', baslik: `Benim ${String(talepler.filter((t) => t.benim === true).length)}` },
  ];
  const onIslemleri = (o: OnTalep): (SatirIslemi | null)[] => (cevir ? [
    { etiket: 'Talebe çevir', simge: 'edit', yap: () => { cevir([o]); } },
    yoksay && o.kaynak !== 'siparis' ? { etiket: 'Yoksay', simge: 'x', yalnizSimge: true, yap: () => { yoksay(o); } } : null,
  ] : []);
  const talepte = <T,>(f: (t: Talebim) => T, on: (o: OnTalep) => T) => (x: TalepSatiri) => (x.tur === 'talep' ? f(x.t) : on(x.o));
  // 4540 (6): Logo durumu (giden kutusu ya da Logo'dan alınan talep); rozet satın almayı görene, görünen satırlar için tek istek.
  const logo = useLogoRozetleri('talep', satirlar.flatMap((x) => (x.tur === 'talep' && x.t.sayi !== undefined ? [x.t.sayi] : [])), satinAlma);
  const logoBilgisi = (t: Talebim) => (t.sayi === undefined ? null : logo.durum(t.sayi));
  const sutunlar: Sutun<TalepSatiri>[] = [
    // Ön talebin numarası yoktur; CSV ve seçim kutusunun adı ön talebin başlığını taşır ("Seç: UE-000031 Op 30 ...").
    { anahtar: 'no', baslik: 'Talep no', sirala: true, mono: true, kirilmaz: true, sabit: 'sol', hucre: talepte<ReactNode>((t) => t.no, () => <span className="sa-talep-not">—</span>), csv: talepte((t) => t.no, onBaslik) },
    { anahtar: 'tarih', baslik: 'Talep tarihi', sirala: true, kirilmaz: true, kartta: true, csv: talepte((t) => talepGunu(t), () => null), suzgecMetni: talepte((t) => talepGunu(t), () => null),
      hucre: talepte<ReactNode>((t) => <time dateTime={t.olusturma}>{talepGunu(t)}</time>, () => null) },
    // 4507 (madde 6), 4665: taslak talep İşlemde; onayda bekleyen talep süre dolunca İşleme alınmadı ve bekleme günü (CSV'de aynı metin).
    { anahtar: 'durum', baslik: 'Durum', sirala: true, kirilmaz: true, kartRozet: true, csv: talepte((t) => {
      const i = incelemeRozeti(t);
      return i === null ? statuMetni(t) : i.bekleyenGun === null ? i.metin : `${i.metin} (${beklemeMetni(i.bekleyenGun)})`;
    }, () => 'Ön talep'),
      hucre: talepte((t) => <TalepDurumu t={t} />, () => <Rozet ton="pasif" gorunum="cizgi">Ön talep</Rozet>) },
    // 4433: her bilgi kendi sütununda; hücre tek satırdır. Sığmayan sütunlar kayar (Talep no solda, İşlem sağda sabit), dar ekranda gizlenmez.
    { anahtar: 'talep', baslik: 'Talep', sirala: true, kes: true, kartta: true, csv: talepte((t) => t.baslik, onBaslik), hucre: talepte<ReactNode>((t) => (
      <span className="sa-tl-tek">
        {bekleyenIzin(t) > 0 && <span className="sa-talep-uyari" role="img" aria-label="Alternatif onayınızda" title="Alternatif onayınızda"><Simge ad="alert" boyut="k" /></span>}
        <b>{t.baslik}</b>
      </span>
    ), (o) => <b>{onBaslik(o)}</b>) },
    // 4507: emirli talepte emrin projesi; yalnız listede projeli talep varken çizilir.
    { anahtar: 'proje', baslik: 'Proje', sirala: true, kes: true, kartta: true, bossaGizle: true, csv: talepte((t) => t.proje?.kod ?? null, () => null),
      hucre: talepte<ReactNode>((t) => (t.proje ? <span title={t.proje.ad}>{t.proje.kod}</span> : null), () => null) },
    { anahtar: 'kalem', baslik: 'Kalemler', sirala: true, kes: true, kartta: true, csv: talepte(kalemOzeti, onKalem), hucre: talepte<ReactNode>((t) => kalemOzeti(t), (o) => onKalem(o)) },
    { anahtar: 'ihtiyac', baslik: 'İhtiyaç tarihi', sirala: true, kirilmaz: true, kartta: true, csv: talepte((t) => t.ihtiyacTarihi ?? null, (o) => o.gerekenTarih ?? null),
      suzgecMetni: (x) => { const g = x.tur === 'talep' ? x.t.ihtiyacTarihi : x.o.gerekenTarih; return g ? gunYaz(g) : null; },
      hucre: talepte((t) => ihtiyacHucresi(t.ihtiyacTarihi, talepMusteriTermini(t)), (o) => ihtiyacHucresi(o.gerekenTarih, onTermini(o))) },
    // Ön talebin hesabı (firma, gidiş, stok); yalnız listede ön talep varken çizilir.
    { anahtar: 'ayrinti', baslik: 'Ön talep ayrıntısı', kes: true, bossaGizle: true, suzgecsiz: true, csv: false,
      hucre: talepte<ReactNode>(() => null, (o) => <span className="sa-tl-ayrinti"><OnTalepAyrintisi o={o} talepler={talepler} talepteGit={sec} /></span>) },
    { anahtar: 'eden', baslik: 'Talep eden', sirala: true, kes: true, kartta: true, csv: talepte((t) => t.talepEdenAdi ?? null, () => null), hucre: talepte((t) => (
      <span className="sa-tl-eden">{t.talepEdenAdi}{t.benim && <Rozet ton="bilgi" gorunum="cizgi">Siz</Rozet>}</span>
    ), () => null) },
    { anahtar: 'oncelik', baslik: 'Öncelik', sirala: true, kirilmaz: true, kartta: true, csv: talepte((t) => (t.oncelik ? ONCELIK[t.oncelik].metin : null), () => null),
      hucre: talepte((t) => (t.oncelik && t.oncelik !== 'normal' ? <Rozet ton={ONCELIK[t.oncelik].ton} gorunum="cizgi">{ONCELIK[t.oncelik].metin}</Rozet> : t.oncelik ? ONCELIK[t.oncelik].metin : null), () => null) },
    { anahtar: 'sebep', baslik: 'Talep sebebi', sirala: true, kirilmaz: true, kartta: true, csv: (x) => SEBEP_ADI[sebebi(x)],
      hucre: (x) => <span className="sa-tl-sebep"><Simge ad={SEBEP_SIMGESI[sebebi(x)]} boyut="k" />{SEBEP_ADI[sebebi(x)]}</span> },
    // 4543 a: talebin kategorisi (ayardaki liste ya da serbest ad); kategorisiz talepte boş. Sütun süzgeci değere göre süzer.
    { anahtar: 'kategori', baslik: 'Kategori', sirala: true, kirilmaz: true, kartta: true, csv: talepte((t) => t.kategori ?? null, () => null),
      hucre: talepte((t) => t.kategori ?? null, () => null) },
    { anahtar: 'rfq', baslik: 'RFQ no', sirala: true, mono: true, kirilmaz: true, kartta: true, csv: talepte((t) => t.rfqNo ?? null, () => null), hucre: talepte((t) => <RfqHucresi t={t} baglanti={satinAlma} />, () => null) },
    { anahtar: 'teklif', baslik: 'Teklif', sirala: true, kirilmaz: true, kartta: true, csv: talepte(teklifMetni, () => null), hucre: talepte(teklifMetni, () => null) },
    // Belge ucu satin-alma.yaz ister; yetkisi olmayana sütun çizilmez.
    ...(satinAlmaYazar ? [{ anahtar: 'genel-form', baslik: 'Genel teklif formu', kirilmaz: true, kartta: true, suzgecsiz: true, csv: false as const,
      hucre: talepte<ReactNode>((t) => <GenelFormHucresi t={t} />, () => null) }] : []),
    { anahtar: 'siparis', baslik: 'Sipariş no', sirala: true, kirilmaz: true, kartta: true, csv: talepte((t) => (t.siparisler ?? []).map((s) => s.no).filter(Boolean).join(' ') || null, () => null),
      hucre: talepte((t) => <SiparisHucresi t={t} baglanti={satinAlma} />, () => null) },
    ...(satinAlma ? [{ anahtar: 'logo', baslik: 'Logo', kirilmaz: true, kartta: true, suzgecsiz: true,
      csv: talepte((t) => { const b = logoBilgisi(t); return b === null ? null : LOGO_DURUM_ADI[b.durum]; }, () => null),
      hucre: talepte<ReactNode>((t) => <LogoRozetHucresi bilgi={logoBilgisi(t)} hata={logo.hata} />, () => null) }] : []),
    islemSutunu<TalepSatiri>((x) => (x.tur === 'talep' ? talepIslemi(x.t, islemler, (a) => { void git(a); }, onay.ac) : onIslemleri(x.o))),
  ];
  // 4433 (kullanıcı 06:17 "ortak tablo yapısında olsun"): ortak veri ızgarası; başlık menüsünde sıralama, süzgeç ve değer listesi,
  // sütun genişliği, sırası, sabitleme ve gizleme (4070, 4284). Kimin/Durum çipleri ve arama ızgaradan önce süzer.
  const izgara = useIzgaraListesi<TalepSatiri>({ anahtar: 'satin-alma-talepler', sutunlar, satirlar, degerListesi: true, siraDegeri: SIRA_DEGERI,
    ilkSiralama: ILK_SIRALAMA });
  // Seçim sütunu yalnız birleşebilen satırların süzgecinde: "Ön talep"te ön talepler (bugünkü kural: yalnız aynı tür), "Satın almada"
  // satın almanın talep birleştirmesi (2414 a). Öteki görünümde seçim sütunu yoktur, sütunlar 1280'de ilk ekranda kalır.
  const onBirlestir = (s: readonly TalepSatiri[]) => {
    const on = s.flatMap((x) => (x.tur === 'on' ? [x.o] : []));
    if (!cevir) return;
    if (on.length < 2) { bildir('uyari', 'En az iki ön talep seçin.'); return; }
    if (new Set(on.map(onTalepTuru)).size > 1) { bildir('uyari', 'Fason adım ile malzeme ihtiyacı ayrı talep olur.'); return; }
    cevir(on);
  };
  const talepBirlestir = (s: readonly TalepSatiri[]) => {
    const l = s.flatMap((x) => (x.tur === 'talep' ? [x.t] : []));
    if (!birlestir) return;
    if (l.length < 2) { bildir('uyari', 'En az iki talep seçin.'); return; }
    birlestir(l);
  };
  const toplu = durum === 'on' && cevir
    ? { eylemler: [{ anahtar: 'on-birlestir', baslik: 'Tek talepte birleştir', simge: 'layers' as const, ton: 'birincil' as const, yap: onBirlestir }] }
    : durum === 'satin' && birlestir
      ? { eylemler: [{ anahtar: 'birlestir', baslik: 'Birleştir', simge: 'layers' as const, ton: 'birincil' as const, yap: talepBirlestir }], buyukSecim: true }
      : undefined;
  return (
    <div className="sa-taleplerim">
      <Tablo
        etiket="Talepler" kip={toplu ? 'kaydir' : 'kayit'} sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={satirAnahtari} yukleniyor={yukleniyor} izgara={izgara.izgara}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} {...(toplu ? { toplu } : {})}
        bosMesaj={izgara.suzuluyor ? 'Sütun süzgecine uyan talep yok.' : 'Bu süzgeçle talep yok.'}
        serit={(x) => (x.tur === 'on' ? null : bekleyenIzin(x.t) > 0 ? 'uyari' : x.t.durum === 'iptal' ? 'pasif' : x.t.oncelik === 'acil' ? 'hata' : x.t.durum === 'onayda' ? 'uyari' : null)}
        satirSec={(x) => { if (x.tur === 'talep') sec(x.t); else if (cevir) cevir([x.o]); }}
        arac={{
          arama: { deger: ara, degistir: araYaz, yerTutucu: 'Talep, kalem, kişi, emir, sipariş no' },
          suzgec: { etiket: 'Durum', secili: durum, sec: (d) => durumYaz(d as Durum), secenekler: durumlar },
          sol: <FiltreCipleri etiket="Kimin" secenekler={kapsamlar} secili={kapsam} sec={kapsamYaz} />,
          csv: { ad: 'talepler' },
          gorunum: izgara.gorunum,
        }}
      />
      {onay.pencere}
      {durum === 'on' && cevir && <Yoksayilanlar />}
      {!satinAlma && <p className="sa-talep-not sa-ts-kilit"><Simge ad="lock" boyut="k" /> RFQ ve sipariş numaraları görünür; açmak satın alma yetkisiyle.</p>}
    </div>
  );
}
