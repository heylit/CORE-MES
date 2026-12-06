import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FasonOnTalep, OnTalep, OnTalepleriCevabi, PlanOnTalep, SiparisOnTalep, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Pencere, Rozet, Secim, Simge, Tablo, useBildirim, useIzgaraListesi, useTelefon, type SiraDegeri, type Sutun } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { DURUM, SURE, anahtarlar, cagri, gunYaz } from './ortak.ts';
import { GidisSatiri } from '../gidis/gidis.tsx';
import './talep.css';

// 3429-3 F3: satış siparişi kalemi yoksayılmaz; kalem siparişte değişir (yol ya da onay).
type YoksayilanOnTalep = FasonOnTalep | PlanOnTalep;
const NEDENLER: Record<YoksayilanOnTalep['kaynak'], readonly string[]> = {
  fason: ['Atölyede yapılacak, fasona gitmeyecek', 'Başka talepte var', 'Stoktan ya da hazır parçadan karşılanacak', 'Diğer'],
  plan: ['Stokta var, sayım güncel değil', 'Başka talepte ya da siparişte var', 'Plan değişecek', 'Diğer'],
};
const DIGER = 'Diğer';
const GUN_MS = 86_400_000;

// Aciliyet: gereken gün eksi firmanın fason günü bugünü geçtiyse geç kalıyor, iki gün içindeyse bugün açılmalı. Tarihi ya da günü
// bilinmeyende rozet yoktur. Plan ihtiyacında tedarik süresi bilinmez; yalnız gereken gün sayılır.
function aciliyet(gerekenTarih: string | null, gun: number | null, bugun: Date): 'gec' | 'bugun' | null {
  if (gerekenTarih === null || gun === null) return null;
  const kalan = Math.round((new Date(`${gerekenTarih}T00:00:00`).getTime() - bugun.getTime()) / GUN_MS) - gun;
  return kalan < 0 ? 'gec' : kalan <= 2 ? 'bugun' : null;
}
const adimAdi = (o: { opNo: number; adim: string | null }) => `Op ${o.opNo}${o.adim ? ` ${o.adim}` : ''}`;
const anahtar = (o: OnTalep) => (o.kaynak === 'fason' ? `f${o.isEmriId}` : o.kaynak === 'plan' ? `p${o.malzeme.no}` : `s${o.siparisSatiriId}`);
const baslik = (o: OnTalep) => (o.kaynak === 'fason' ? `${o.emirNo} ${adimAdi(o)}` : `${o.malzeme.kod} ${o.malzeme.ad}`);
// Fason adım hizmet, plan ihtiyacı ve satış kalemi malzeme talebi açar; aynı türdekiler birleşir.
const talepTuru = (o: OnTalep) => (o.kaynak === 'fason' ? 'hizmet' : 'malzeme');
const sayi = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 4 });

function AciliyetRozeti({ a }: { a: 'gec' | 'bugun' | null }) {
  return a === 'gec' ? <Rozet ton="hata">Geç kalıyor</Rozet> : a === 'bugun' ? <Rozet ton="uyari">Bugün açılmalı</Rozet> : null;
}
function Eylemler({ cevir, yoksay }: { cevir: () => void; yoksay?: () => void }) {
  return (
    <span className="sa-ot-eylem">
      {/* Telefonda yalnız simge kalır ki "Talebe çevir" dar kapta görünsün; ad düğmenin erişilebilir adıdır. */}
      {yoksay && <Dugme simge="x" aria-label="Yoksay" title="Yoksay" onClick={yoksay}><span className="sa-ot-dar-gizli">Yoksay</span></Dugme>}
      <Dugme tur="birincil" simge="check" onClick={cevir}>Talebe çevir</Dugme>
    </span>
  );
}

// 4086: ön talepler üç ayrı tablodur (fason adım, plan ihtiyacı, satış kalemi); her türün kendi sütunları vardır, boş sütun taşınmaz.
// Seçim kutusu solda, eylemler sağda yapışık; tarih ve sayı sütunları başlıktan sıralanır. Telefonda da tablodur ve yana kayar (3906 b).
const ACIK_DURUM = (t: Talebim) => t.durum !== 'teslim_alindi' && t.durum !== 'iptal';
interface Ortak { secili: ReadonlySet<string>; isaretle: (k: string, v: boolean) => void; cevir: (o: OnTalep) => void; bugun: Date }
const secSutunu = <S extends OnTalep>(ad: (o: S) => string, { secili, isaretle }: Ortak): Sutun<S> => ({
  anahtar: 'sec', baslik: 'Seç', sabit: 'sol', kirilmaz: true, csv: false, suzgecsiz: true,
  hucre: (o) => <IsaretKutusu etiket={`${ad(o)} seç`} checked={secili.has(anahtar(o))} onChange={(e) => isaretle(anahtar(o), e.target.checked)} className="sa-ot-sec" />,
});
const miktarSutunu = <S extends OnTalep>(): Sutun<S> => ({
  anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kirilmaz: true, sirala: true,
  csv: (o) => `${sayi(Number(o.miktar))} ${o.birim}`, hucre: (o) => `${sayi(Number(o.miktar))} ${o.birim}`,
});
const tarihSutunu = <S extends OnTalep>(baslik: string, gun: (o: S) => number | null, bugun: Date): Sutun<S> => ({
  anahtar: 'gereken', baslik, kirilmaz: true, sirala: true, csv: (o) => o.gerekenTarih,
  hucre: (o) => (o.gerekenTarih === null ? null : (
    <span className="sa-ot-tarih">{gunYaz(o.gerekenTarih)} <AciliyetRozeti a={aciliyet(o.gerekenTarih, gun(o), bugun)} /></span>
  )),
});
const eylemSutunu = <S extends OnTalep>(cevir: (o: S) => void, yoksay?: (o: S) => void): Sutun<S> => ({
  anahtar: 'eylem', baslik: 'İşlem', sabit: 'sag', kirilmaz: true, csv: false, suzgecsiz: true,
  hucre: (o) => <Eylemler cevir={() => cevir(o)} {...(yoksay ? { yoksay: () => yoksay(o) } : {})} />,
});
// Sıra değeri ekranda yazandan ayrıdır: miktar sayı, tarih ISO; boş değer yöne bakmadan sonda kalır (ortak ızgara kancası, 4070).
const SIRA: Readonly<Record<string, (o: OnTalep) => SiraDegeri>> = {
  miktar: (o) => Number(o.miktar), gereken: (o) => o.gerekenTarih,
};

// Ortak tablo 1024 altında sağa yapışık sütunu satırla akıtır (kayan-tablo.css); İşlem sütunu orada en sonda kalıp ekran dışına
// düşmesin diye dar ekranda seçimin hemen sağına alınır.
const DAR = '(max-width: 1023px)';
const darAbone = (f: () => void) => {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const m = window.matchMedia(DAR);
  m.addEventListener?.('change', f);
  return () => m.removeEventListener?.('change', f);
};
const darMi = () => typeof window.matchMedia === 'function' && window.matchMedia(DAR).matches;
function darDuzen<S>(sutunlar: readonly Sutun<S>[]): readonly Sutun<S>[] {
  const eylem = sutunlar.find((s) => s.anahtar === 'eylem');
  if (!eylem) return sutunlar;
  const geri = sutunlar.filter((s) => s !== eylem);
  const i = geri.findIndex((s) => s.anahtar === 'sec') + 1;
  return [...geri.slice(0, i), { ...eylem, sabit: undefined }, ...geri.slice(i)];
}

// Telefonda ön talep kayıt kartıdır (kip kayit): başlık talebin kimliği (emir, malzeme ya da sipariş no), altında seçim ve ana
// alanlar, eylemler kartın altında. Tablo dar kapta kimliği göstermeden düğmeye bastırırdı.
const KARTTA = new Set(['sec', 'adim', 'ad', 'malzeme', 'miktar', 'gereken', 'eylem']);
// Uzun ad dar kartta harf harf kırılmasın: etiketin altında tam satır.
const TAM_SATIR = new Set(['ad', 'malzeme']);
function kartDuzeni<S>(sutunlar: readonly Sutun<S>[]): readonly Sutun<S>[] {
  const sec = sutunlar.find((s) => s.anahtar === 'sec');
  const geri = sutunlar.filter((s) => s !== sec).map((s, i) => (i === 0 ? s : { ...s, kartta: KARTTA.has(s.anahtar), kartTamSatir: TAM_SATIR.has(s.anahtar) }));
  return sec ? [geri[0]!, { ...sec, sabit: undefined, kartta: true }, ...geri.slice(1)] : geri;
}

function OnTalepTablosu<S extends OnTalep>({ tablo, etiket, sutunlar, satirlar, bos, ayrinti }: {
  tablo: string; etiket: string; sutunlar: readonly Sutun<S>[]; satirlar: readonly S[]; bos: string; ayrinti?: (o: S) => ReactNode;
}) {
  const dar = useSyncExternalStore(darAbone, darMi, () => false);
  const telefon = useTelefon();
  const gorunen = telefon ? kartDuzeni(sutunlar) : dar ? darDuzen(sutunlar) : sutunlar;
  const izgara = useIzgaraListesi<S>({ anahtar: tablo, sutunlar: gorunen, satirlar, siraDegeri: SIRA });
  return (
    <div className="sa-ot-tablo">
      <Tablo etiket={etiket} kip="kayit" izgara={izgara.izgara} sutunlar={gorunen} satirlar={izgara.satirlar}
        satirAnahtari={anahtar} siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} bosMesaj={bos} arac={{ gorunum: izgara.gorunum }}
        {...(ayrinti ? { ayrinti } : {})} />
    </div>
  );
}

// Aciliyet firmaya gidişin zamanıdır; adım siparişsiz gönderilmişse gidiş geçmiştir, rozet yanıltır.
function fasonSutunlari(o: Ortak, yoksay: (x: FasonOnTalep) => void): Sutun<FasonOnTalep>[] {
  return [
    secSutunu((x) => `${x.emirNo} ${adimAdi(x)}`, o),
    { anahtar: 'emir', baslik: 'Emir no', mono: true, kirilmaz: true, sirala: true, hucre: (x) => x.emirNo },
    { anahtar: 'adim', baslik: 'Fason adım', csv: (x) => adimAdi(x), hucre: (x) => adimAdi(x) },
    { anahtar: 'malzeme', baslik: 'Uygulanacak malzeme', kes: true, sirala: true, csv: (x) => (x.parca ? `${x.parca.kod} ${x.parca.ad}` : x.urun),
      hucre: (x) => (x.parca ? <span className="sa-ot-iki"><span className="sa-talep-no">{x.parca.kod}</span> {x.parca.ad}</span> : x.urun) },
    miktarSutunu(),
    tarihSutunu('Gereken', (x) => (x.firmada != null ? null : x.terminGun), o.bugun),
    { anahtar: 'firma', baslik: 'Firma', kes: true, csv: (x) => (x.firmaBekleniyor === true ? 'bekleniyor' : x.firmaAdi),
      hucre: (x) => (x.firmaBekleniyor === true ? <span className="sa-talep-not">bekleniyor (siparişte seçilir)</span> : (x.firmaAdi ?? <span className="sa-talep-not">rotada yok</span>)) },
    { anahtar: 'sure', baslik: 'Firma süresi', hizala: 'sag', kirilmaz: true, bossaGizle: true, csv: (x) => x.terminGun, hucre: (x) => (x.terminGun === null ? null : `~${String(x.terminGun)} gün`) },
    { anahtar: 'gidis', baslik: 'Gidiş', csv: (x) => (x.firmada != null ? `${String(x.firmada)} ${x.birim} firmada` : x.gidis ?? null),
      hucre: (x) => (x.firmada != null
        ? <span className="sa-ot-gonderildi"><Rozet ton="bilgi" gorunum="cizgi">Siparişsiz gönderildi</Rozet> {x.firmada.toLocaleString('tr-TR')} {x.birim} firmada; dönüş için talebe çevirin</span>
        : <GidisSatiri gidis={x.gidis} kaynak={x.gidisKaynagi} gerekenTarih={x.gerekenTarih} terminGun={x.terminGun} />) },
    eylemSutunu((x) => o.cevir(x), yoksay),
  ];
}

// 3695: bu malzeme için kişinin açık talepleri ön talepten izlenir; bağlantı Taleplerim listesini açar (talebi seçmez).
function planSutunlari(o: Ortak, yoksay: (x: PlanOnTalep) => void, talepler: readonly Talebim[], talepteGit: (t: Talebim) => void): Sutun<PlanOnTalep>[] {
  const bagli = (x: PlanOnTalep) => talepler.filter((t) => ACIK_DURUM(t) && t.kalemler.some((k) => k.malzemeNo === x.malzeme.no));
  return [
    secSutunu((x) => x.malzeme.kod, o),
    { anahtar: 'malzeme', baslik: 'Malzeme no', mono: true, kirilmaz: true, sirala: true, hucre: (x) => x.malzeme.kod },
    { anahtar: 'ad', baslik: 'Malzeme adı', kes: true, hucre: (x) => x.malzeme.ad || x.malzeme.kod },
    miktarSutunu(),
    tarihSutunu('Gereken', () => 0, o.bugun),
    { anahtar: 'emirler', baslik: 'Kullanan emirler', csv: (x) => x.emirler.join(', '),
      hucre: (x) => `${x.emirler.slice(0, 3).join(', ')}${x.emirler.length > 3 ? ` +${String(x.emirler.length - 3)}` : ''}` },
    { anahtar: 'hesap', baslik: 'Hesap', csv: (x) => hesapMetni(x), hucre: (x) => (
      <span className="sa-ot-hesap">{hesapMetni(x)}{x.stokBilinmiyor && <> <Rozet ton="uyari">Stok kaydı yok</Rozet></>}</span>
    ) },
    { anahtar: 'talep', baslik: 'Açık talebim', bossaGizle: true, csv: (x) => bagli(x).map((t) => t.no).join(', ') || null, hucre: (x) => {
      const l = bagli(x);
      return l.length === 0 ? null : (
        <span className="sa-ot-bagli">
          {l.map((t) => (
            <Dugme key={t.id} simge="file" onClick={() => talepteGit(t)} aria-label={`${t.no} talebini Taleplerim listesinde göster, durum ${DURUM[t.durum].metin}`}>
              <span className="sa-talep-no">{t.no}</span> <Rozet ton={DURUM[t.durum].ton}>{DURUM[t.durum].metin}</Rozet>
            </Dugme>
          ))}
        </span>
      );
    } },
    eylemSutunu((x) => o.cevir(x), yoksay),
  ];
}
// 4216 A: plan satırı açılınca kalanın emir ve parti kırılımı; "Talebe çevir" her satırı ayrı kalem açar. Kırılımı olmayan (eski) satırda ok yoktur.
function EmirKirilimi({ x }: { x: PlanOnTalep }) {
  const l = x.dagilim ?? [];
  const disarida = Math.round((x.miktar - l.reduce((t, d) => t + d.miktar, 0)) * 10_000) / 10_000;
  return (
    <div className="sa-ot-kirilim">
      <ul className="sa-ot-kirilim-liste" aria-label={`${x.malzeme.kod} emir kırılımı`}>
        {l.map((d) => (
          <li key={d.emirId}>
            <span className="sa-talep-no">{d.emirNo}</span> <span>{sayi(d.miktar)} {x.birim}</span> <span className="sa-talep-not">{gunYaz(d.gerekenTarih)}</span>
          </li>
        ))}
      </ul>
      <p className="sa-talep-not">
        Talebe çevirince her emir ayrı kalem olur (miktar, termin ve emir bağıyla). Açık sipariş ve talep önce bağlı olduğu emirden, bağsız olanı en erken gereken emirden düşülür.
        {disarida > 0 ? ` ${sayi(disarida)} ${x.birim} emre bağlanmadan tek kalem açılır.` : ''}
      </p>
    </div>
  );
}
const planAyrintisi = (x: PlanOnTalep): ReactNode => ((x.dagilim ?? []).length === 0 ? null : <EmirKirilimi x={x} />);

const hesapMetni = (x: PlanOnTalep) => {
  const h = x.hesap;
  return `Eksik ${sayi(h.eksik)}${h.siparis > 0 ? ` − açık sipariş ${sayi(h.siparis)}` : ''}${h.talep > 0 ? ` − açık talep ${sayi(h.talep)}` : ''}`
    + `${h.yoksayilan > 0 ? ` − yoksayılan ${sayi(h.yoksayilan)}` : ''} = ${sayi(x.miktar)} ${x.birim}`;
};

// 3429-3 F3: onaylı satış siparişinin "Satın al" kalemi. Miktar kalemin, gereken tarih kalemin (yoksa siparişin) termini; yoksayılmaz.
function satisSutunlari(o: Ortak): Sutun<SiparisOnTalep>[] {
  return [
    secSutunu((x) => `${x.siparisNo} ${x.malzeme.kod}`, o),
    { anahtar: 'siparis', baslik: 'Sipariş no', mono: true, kirilmaz: true, sirala: true, hucre: (x) => x.siparisNo },
    { anahtar: 'musteri', baslik: 'Müşteri', kes: true, bossaGizle: true, hucre: (x) => x.musteriAdi },
    { anahtar: 'malzeme', baslik: 'Malzeme no', mono: true, kirilmaz: true, sirala: true, hucre: (x) => x.malzeme.kod },
    { anahtar: 'ad', baslik: 'Malzeme adı', kes: true, hucre: (x) => x.malzeme.ad || x.malzeme.kod },
    miktarSutunu(),
    tarihSutunu('Termin', () => 0, o.bugun),
    eylemSutunu((x) => o.cevir(x)),
  ];
}

// 898 a: sistemin önerdiği ön talepler: rotadaki fason adımlar ve canlı planın malzeme eksiği. Ön talep satın almaya gitmez; "Talebe çevir"
// formu dolu açar, gerekmeyen nedeniyle yoksayılır. Birleştirme yalnız aynı türdendir (fason hizmet, plan malzeme talebi açar).
export function OnTalepler({ cevir, talepler = [], talepteGit = () => undefined }: {
  cevir: (l: readonly OnTalep[]) => void; talepler?: readonly Talebim[]; talepteGit?: (t: Talebim) => void;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useQuery({ queryKey: anahtarlar.onTalepler, queryFn: () => cagri.get('/satin-alma-on-talepleri', SURE) });
  const [secili, seciliYaz] = useState<ReadonlySet<string>>(new Set());
  const [yoksayilan, yoksayilanYaz] = useState<YoksayilanOnTalep | null>(null);
  const [neden, nedenYaz] = useState<string>(NEDENLER.fason[0]!);
  const [not, notYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const [bugun] = useState(() => new Date(new Date().toDateString()));
  const yenile = () => void istemci.invalidateQueries({ queryKey: anahtarlar.onTalepler });
  const iletisi = (h: unknown) => (h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Kaydedilemedi; yeniden deneyin.');
  const yoksay = useMutation({
    mutationFn: (g: { o: YoksayilanOnTalep; neden: string }) => cagri.post('/satin-alma-on-talepleri/yoksay', {
      govde: g.o.kaynak === 'fason' ? { kaynak: 'fason', isEmriId: g.o.isEmriId, neden: g.neden } : { kaynak: 'plan', malzemeNo: g.o.malzeme.no, neden: g.neden },
      ...SURE,
    }),
    onSuccess: () => { bildir('tamam', 'Ön talep yoksayıldı.'); yoksayilanYaz(null); yenile(); },
    onError: (h) => hataYaz(iletisi(h)),
  });
  const geriAl = useMutation({
    mutationFn: (id: number) => cagri.post('/satin-alma-on-talepleri/geri-al', { govde: { id }, ...SURE }),
    onSuccess: yenile,
    onError: (h) => bildir('hata', iletisi(h)),
  });
  const ac = (o: YoksayilanOnTalep) => { yoksayilanYaz(o); nedenYaz(NEDENLER[o.kaynak][0]!); notYaz(''); hataYaz(null); };
  const kaydet = () => {
    if (yoksayilan === null) return;
    const metin = (neden === DIGER ? not.trim() : [neden, not.trim()].filter(Boolean).join(': ')).slice(0, 200);
    if (metin === '') { hataYaz('Nedeni yazın.'); return; }
    yoksay.mutate({ o: yoksayilan, neden: metin });
  };

  const ontalepler = liste.data?.onTalepler ?? [];
  const fasonlar = ontalepler.filter((o): o is FasonOnTalep => o.kaynak === 'fason');
  const planlar = ontalepler.filter((o): o is PlanOnTalep => o.kaynak === 'plan');
  const satislar = ontalepler.filter((o): o is SiparisOnTalep => o.kaynak === 'siparis');
  const secilenler = ontalepler.filter((o) => secili.has(anahtar(o)));
  const isaretle = (k: string, v: boolean) => seciliYaz((s) => { const y = new Set(s); if (v) y.add(k); else y.delete(k); return y; });
  const karisik = new Set(secilenler.map(talepTuru)).size > 1;
  const emirler = new Set(secilenler.flatMap((o) => (o.kaynak === 'fason' ? [o.uretimEmriId] : [])));
  const ortak: Ortak = { secili, isaretle, cevir: (o) => cevir([o]), bugun };
  const yoksayilanSutunlari: Sutun<OnTalepleriCevabi['yoksayilanlar'][number]>[] = [
    { anahtar: 'baslik', baslik: 'Ön talep', kes: true, hucre: (y) => <b>{y.baslik}</b> },
    { anahtar: 'neden', baslik: 'Neden', kes: true, hucre: (y) => y.neden },
    { anahtar: 'kisi', baslik: 'Yoksayan', bossaGizle: true, hucre: (y) => y.kisiAdi },
    { anahtar: 'eylem', baslik: 'İşlem', sabit: 'sag', kirilmaz: true, csv: false, hucre: (y) => (
      <Dugme simge="rotate" yukleniyor={geriAl.isPending && geriAl.variables === y.id} onClick={() => geriAl.mutate(y.id)}>Geri al</Dugme>
    ) },
  ];

  return (
    <Kart baslik="Ön talepler">
      <p className="sa-talep-not">
        Ön talep satın almaya gitmez. "Talebe çevir" deyince form dolu açılır; miktarı ve tarihi değiştirip gönderirsiniz. Gerekmeyeni nedeniyle yoksayın.
      </p>
      {liste.isPending ? <DurumKutusu durum="yukleniyor" />
        : liste.isError ? <DurumKutusu durum="hata" mesaj="Ön talepler okunamadı." yenile={() => void liste.refetch()} />
          : (
            <>
              <h3 className="sa-ot-grup"><Simge ad="wrench" boyut="k" /> Rotadaki fason adımlar <span className="sa-talep-not">siparişi ve talebi olmayan; siparişsiz gönderilmiş adım da burada</span></h3>
              <OnTalepTablosu tablo="taleplerim-on-fason" etiket="Rotadaki fason adımlar" sutunlar={fasonSutunlari(ortak, ac)} satirlar={fasonlar} bos="Bekleyen fason ön talep yok." />
              <h3 className="sa-ot-grup"><Simge ad="box" boyut="k" /> Plan ihtiyacı <span className="sa-talep-not">canlı planın stokla, açık sipariş ve taleple karşılanmayan malzemesi</span></h3>
              <OnTalepTablosu tablo="taleplerim-on-plan" etiket="Plan ihtiyacı" sutunlar={planSutunlari(ortak, ac, talepler, talepteGit)} satirlar={planlar} bos="Canlı planda karşılanmayan malzeme yok." ayrinti={planAyrintisi} />
              <h3 className="sa-ot-grup"><Simge ad="file" boyut="k" /> Satış siparişi kalemleri <span className="sa-talep-not">onaylı siparişte "Satın al" yolundaki, talebi açılmamış; yoksayılmaz, sipariş tarafında değişir</span></h3>
              <OnTalepTablosu tablo="taleplerim-on-satis" etiket="Satış siparişi kalemleri" sutunlar={satisSutunlari(ortak)} satirlar={satislar} bos="Talebi bekleyen satış siparişi kalemi yok." />
              {secilenler.length > 1 && (
                <div className="sa-ot-serit" role="region" aria-label="Seçili ön talepler">
                  <span>
                    {secilenler.length} ön talep seçildi
                    {karisik ? ' · fason adım ile malzeme ihtiyacı ayrı talep olur' : emirler.size > 1 ? ' · farklı emirler, talep emre bağlanmaz' : ''}
                  </span>
                  <span className="sa-ot-eylem">
                    <Dugme onClick={() => seciliYaz(new Set())}>Seçimi kaldır</Dugme>
                    <Dugme tur="birincil" simge="layers" disabled={karisik} onClick={() => cevir(secilenler)}>Tek talepte birleştir</Dugme>
                  </span>
                </div>
              )}
              {liste.data.yoksayilanlar.length > 0 && (
                <details className="sa-ot-yoksay">
                  <summary>Yoksayılanlar ({liste.data.yoksayilanlar.length})</summary>
                  <Tablo etiket="Yoksayılan ön talepler" kip="kaydir" sutunlar={yoksayilanSutunlari} satirlar={liste.data.yoksayilanlar} satirAnahtari={(y) => y.id} />
                </details>
              )}
            </>
          )}
      <Pencere acik={yoksayilan !== null} kapat={() => yoksayilanYaz(null)} baslik={yoksayilan ? `Yoksay: ${baslik(yoksayilan)}` : 'Yoksay'}
        alt={<>
          <Dugme onClick={() => yoksayilanYaz(null)}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="x" yukleniyor={yoksay.isPending} onClick={kaydet}>Yoksay</Dugme>
        </>}>
        <div className="sa-talep">
          <p className="sa-talep-not">
            Ön talep listeden kalkar, "Yoksayılanlar"da kalır; geri alınabilir.{yoksayilan?.kaynak === 'plan' ? ' İhtiyaç bu miktarı aşarsa artan kısım yeniden düşer.' : ''}
          </p>
          <Secim etiket="Neden" value={neden} onChange={(e) => nedenYaz(e.target.value)}
            secenekler={NEDENLER[yoksayilan?.kaynak ?? 'fason'].map((n) => ({ deger: n, baslik: n }))} />
          <Girdi etiket={neden === DIGER ? 'Neden (zorunlu)' : 'Not'} value={not} maxLength={150} onChange={(e) => notYaz(e.target.value)} />
          {hata && <p className="sa-talep-hata" role="alert">{hata}</p>}
        </div>
      </Pencere>
    </Kart>
  );
}
