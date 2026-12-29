import { useState, type ComponentProps, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FasonOnTalep, MusteridenBeklenen, OnTalep, OnTalepleriCevabi, PlanOnTalep, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, Girdi, Pencere, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { DURUM, SURE, anahtarlar, cagri, gunYaz } from './ortak.ts';
import { GidisGecikti, GidisSatiri, gidisGeciktiMi } from '../gidis/gidis.tsx';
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
const ACIK_DURUM = (t: Talebim) => t.durum !== 'teslim_alindi' && t.durum !== 'iptal';
// Hücre içindeki düğme ve açılır bölüm satırın tıklamasını (Talebe çevir) tetiklemez.
const durdur = (e: { stopPropagation: () => void }) => e.stopPropagation();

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
const hesapMetni = (x: PlanOnTalep) => {
  const h = x.hesap;
  return `Eksik ${sayi(h.eksik)}${h.siparis > 0 ? ` − açık sipariş ${sayi(h.siparis)}` : ''}${h.talep > 0 ? ` − açık talep ${sayi(h.talep)}` : ''}`
    + `${h.yoksayilan > 0 ? ` − yoksayılan ${sayi(h.yoksayilan)}` : ''} = ${sayi(x.miktar)} ${x.birim}`;
};

// 4414: ön talepler tek tablonun satırlarıdır (TalepListesi); eski üç tablonun türe özel bilgisi satırın Talep hücresinde kalır:
// fason adımda firma, firma süresi, gidiş ya da siparişsiz gönderilen adet (3979) ve aciliyet; plan ihtiyacında hesap, stok kaydı uyarısı,
// kişinin aynı malzemeli açık talepleri (3695) ve emir kırılımı (4216 A); satış siparişi kaleminde müşteri (3429-3 F3).
export function OnTalepAyrintisi({ o, talepler, talepteGit }: { o: OnTalep; talepler: readonly Talebim[]; talepteGit: (t: Talebim) => void }) {
  const [bugun] = useState(() => new Date(new Date().toDateString()));
  if (o.kaynak === 'fason') {
    return (
      <>
        <small>
          {o.firmaBekleniyor === true ? 'Firma siparişte seçilir' : o.firmaAdi ?? 'Firma rotada yok'}
          {o.terminGun === null ? '' : ` · ~${String(o.terminGun)} gün`}
        </small>
        {o.firmada != null
          ? <small className="sa-ot-gonderildi"><Rozet ton="bilgi" gorunum="cizgi">Siparişsiz gönderildi</Rozet> {o.firmada.toLocaleString('tr-TR')} {o.birim} firmada; dönüş için talebe çevirin</small>
          : (
            <small className="sa-ot-tarih">
              <GidisSatiri gidis={o.gidis} />
              <AciliyetRozeti a={aciliyet(o.gerekenTarih, o.terminGun, bugun)} />
            </small>
          )}
      </>
    );
  }
  if (o.kaynak === 'siparis') return o.musteriAdi ? <small>{o.musteriAdi}</small> : null;
  const bagli = talepler.filter((t) => t.benim !== false && ACIK_DURUM(t) && t.kalemler.some((k) => k.malzemeNo === o.malzeme.no));
  return (
    <>
      <small className="sa-ot-hesap">
        {hesapMetni(o)}{o.stokBilinmiyor && <> <Rozet ton="uyari">Stok kaydı yok</Rozet></>}
        {o.hazirParca !== undefined && <span>{sayi(o.hazirParca)} hazır parça düşüldü; Planlama onayı bekliyor</span>}
      </small>
      {bagli.length > 0 && (
        <span className="sa-ot-bagli">
          {bagli.map((t) => (
            <Dugme key={t.id} simge="file" onClick={(e) => { durdur(e); talepteGit(t); }} aria-label={`${t.no} talebini aç, durum ${DURUM[t.durum].metin}`}>
              <span className="sa-talep-no">{t.no}</span> <Rozet ton={DURUM[t.durum].ton}>{DURUM[t.durum].metin}</Rozet>
            </Dugme>
          ))}
        </span>
      )}
      {(o.dagilim ?? []).length > 0 && (
        <details className="sa-ot-kirilim-ac" onClick={durdur}>
          <summary>Emir kırılımı ({(o.dagilim ?? []).length})</summary>
          <EmirKirilimi x={o} />
        </details>
      )}
    </>
  );
}

// Telefondaki kısa kayıtta (5238) ön talebin yalnız uyarıları; hesabı ve günleri "Ayrıntı"daki hücrededir.
export function onTalepUyarilari(o: OnTalep): ReactNode[] {
  if (o.kaynak === 'plan') return o.stokBilinmiyor ? [<Rozet key="stok" ton="uyari">Stok kaydı yok</Rozet>] : [];
  if (o.kaynak !== 'fason' || o.firmada != null) return [];
  const a = aciliyet(o.gerekenTarih, o.terminGun, new Date(new Date().toDateString()));
  return [...(a === null ? [] : [<AciliyetRozeti key="aciliyet" a={a} />]), ...(gidisGeciktiMi(o.gidis ?? null, false) ? [<GidisGecikti key="gidis" />] : [])];
}

// Müşterinin göndereceği malzeme satın alınmaz: eksiği "Ön talep"in altında ve kendi süzgecinde, kimden bekleneceğiyle durur.
// `arac` verilince kendi süzgecinin listesidir: arama ve süzgeçler bu tablonun üstünde durur.
export function MusteridenBeklenenler({ satirlar, arac }: { satirlar: readonly MusteridenBeklenen[]; arac?: ComponentProps<typeof Tablo<MusteridenBeklenen>>['arac'] }) {
  const sutunlar: Sutun<MusteridenBeklenen>[] = [
    { anahtar: 'malzeme', baslik: 'Malzeme', hucre: (x) => <span><b>{x.malzeme.kod}</b> {x.malzeme.ad}</span> },
    { anahtar: 'miktar', baslik: 'Eksik', hizala: 'sag', kirilmaz: true, hucre: (x) => `${sayi(x.miktar)} ${x.birim}`.trim() },
    { anahtar: 'tarih', baslik: 'Gereken', kirilmaz: true, bossaGizle: true, hucre: (x) => (x.gerekenTarih === null ? null : gunYaz(x.gerekenTarih)) },
    { anahtar: 'musteri', baslik: 'Müşteri', hucre: (x) => x.musteriAdi },
    { anahtar: 'isler', baslik: 'İş', hucre: (x) => x.isler.join(', ') },
  ];
  const tablo = (
    <Tablo etiket="Müşteriden beklenen malzemeler" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(x) => `${String(x.malzeme.no)}:${x.isler.join(',')}`}
      bosMesaj="Bu aramaya uyan malzeme yok." {...(arac === undefined ? {} : { arac })} />
  );
  if (arac !== undefined) return tablo;
  return satirlar.length === 0 ? null : (
    <details className="sa-ot-yoksay" open>
      <summary>Müşteriden beklenen ({satirlar.length})</summary>
      {tablo}
    </details>
  );
}

// Yoksayılan ön talepler: "Ön talep" süzgecinde tablonun altında; "Geri al" kaydı listeye döndürür.
export function Yoksayilanlar() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useQuery({ queryKey: anahtarlar.onTalepler, queryFn: () => cagri.get('/satin-alma-on-talepleri', SURE) });
  const geriAl = useMutation({
    mutationFn: (id: number) => cagri.post('/satin-alma-on-talepleri/geri-al', { govde: { id }, ...SURE }),
    onSuccess: () => void istemci.invalidateQueries({ queryKey: anahtarlar.onTalepler }),
    onError: (h) => bildir('hata', h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Kaydedilemedi; yeniden deneyin.'),
  });
  const yoksayilanlar = liste.data?.yoksayilanlar ?? [];
  if (yoksayilanlar.length === 0) return null;
  const sutunlar: Sutun<OnTalepleriCevabi['yoksayilanlar'][number]>[] = [
    { anahtar: 'baslik', baslik: 'Ön talep', kes: true, hucre: (y) => <b>{y.baslik}</b> },
    { anahtar: 'neden', baslik: 'Neden', kes: true, hucre: (y) => y.neden },
    { anahtar: 'kisi', baslik: 'Yoksayan', bossaGizle: true, hucre: (y) => y.kisiAdi },
    { anahtar: 'eylem', baslik: 'İşlem', sabit: 'sag', kirilmaz: true, csv: false, hucre: (y) => (
      <Dugme simge="rotate" yukleniyor={geriAl.isPending && geriAl.variables === y.id} onClick={() => geriAl.mutate(y.id)}>Geri al</Dugme>
    ) },
  ];
  return (
    <details className="sa-ot-yoksay">
      <summary>Yoksayılanlar ({yoksayilanlar.length})</summary>
      <Tablo etiket="Yoksayılan ön talepler" kip="kaydir" sutunlar={sutunlar} satirlar={yoksayilanlar} satirAnahtari={(y) => y.id} />
    </details>
  );
}

// 4414: tek tablodaki ön talep satırının "Yoksay" eylemi (bugünkü neden penceresi aynen).
export const onTalepAnahtari = anahtar;
export const onTalepBasligi = baslik;
export function useOnTalepYoksay(): { ac: (o: FasonOnTalep | PlanOnTalep) => void; pencere: ReactNode } {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [yoksayilan, yoksayilanYaz] = useState<YoksayilanOnTalep | null>(null);
  const [neden, nedenYaz] = useState<string>(NEDENLER.fason[0]!);
  const [not, notYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const yoksay = useMutation({
    mutationFn: (g: { o: YoksayilanOnTalep; neden: string }) => cagri.post('/satin-alma-on-talepleri/yoksay', {
      govde: g.o.kaynak === 'fason' ? { kaynak: 'fason', isEmriId: g.o.isEmriId, neden: g.neden } : { kaynak: 'plan', malzemeNo: g.o.malzeme.no, neden: g.neden },
      ...SURE,
    }),
    onSuccess: () => { bildir('tamam', 'Ön talep yoksayıldı.'); yoksayilanYaz(null); void istemci.invalidateQueries({ queryKey: anahtarlar.onTalepler }); },
    onError: (h) => hataYaz(h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Kaydedilemedi; yeniden deneyin.'),
  });
  const kaydet = () => {
    if (yoksayilan === null) return;
    const metin = (neden === DIGER ? not.trim() : [neden, not.trim()].filter(Boolean).join(': ')).slice(0, 200);
    if (metin === '') { hataYaz('Nedeni yazın.'); return; }
    yoksay.mutate({ o: yoksayilan, neden: metin });
  };
  const pencere = (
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
  );
  return { ac: (o) => { yoksayilanYaz(o); nedenYaz(NEDENLER[o.kaynak][0]!); notYaz(''); hataYaz(null); }, pencere };
}
export const onTalepTuru = talepTuru;
