import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KapaliSaatIsi, PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { Dugme, Rozet, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { planGuncel } from '../durum.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { bekleyenListesi } from '../kayit.ts';
import { useBekleyenKarari } from '../motor/coz.ts';
import { cikarmaOku } from '#paylasilan/plan-cikarilan.ts';
import { adlar } from './plandan-cikar.ts';
import { bitenler, derle, girdiKur, plandanBitenler, yerlesmeyenSiparisler, type OkunanPlan } from '../motor/kurallar.ts';
import type { OkunanFark } from '../motor/atolye/canli-farki.ts';
import { gunSaat, onizlemeEngeli, useGondermeOnizlemesi } from '../motor/atolye/canli-onizleme.ts';
import { CanliOnizleme, TerminHukumleri, type TaslakKilitleri } from '../motor/atolye/CanliOnizleme.tsx';
import { calismayiYolla, canliDegistiOku, GonderHatasi, gonderHataIletisi, gonderIletisi, type GonderHedefi, type GorulenSurumler } from '../motor/atolye/gonder.ts';
import {
  calismaEkMesai, ekMesaiKontrol, paAdaylar, paCalismaKontrol, paGecmisler, paRedVar, paRozet, PLAN_GUNCEL, planFarki, yerlesmeyenAyrintisi, type KontrolMaddesi, type PlanFarki, type SunucuSenaryosu,
} from '../motor/atolye/kurallar.ts';
import { Bekleyenler, Karsilastir, Kontrol, Yapilanlar } from '../motor/atolye/onay-parcalari.tsx';
import { hesapSuresiEki, useGecenSaniye } from '../motor/ust/HesapSuresi.tsx';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { emirNoOkuyucu } from '../ortak/emir-no.ts';
import { malzemeEksigiYazisi, type EmirMalzemeleri } from './malzeme.ts';
import { sonDegisiklikleriGeriAl, taslakOzeti, type TaslakYazici } from './taslak.ts';
import { farkSatirlari, planSatirlari, yayinDurumu, type YayinSatiri } from './yayin.ts';
import { Degisenler, KAPALI_SAAT_SONUCU, KapaliSaatSayisi, KapaliSaatUyarisi, MetinAlani, SecimListesi } from './YayinParcalari.tsx';
import { YayinPlani } from './YayinPlani.tsx';
import '../motor/motor.css';
import '../motor/atolye/atolye.css';
import './yayin.css';

// Canlıya alma şeridi (4838): Kokpit'in üst çubuğunun altında açılır, Kokpit görünür kalır; adresi `?sayfa=onay`. Değişen her iş eski ve yeni
// yeriyle listelenir, karar şeritte tek düğmeyle verilir. Şeridi açıp kapatmak hiçbir şey yazmaz; kişinin taslağı ortak plana yalnız karar
// düğmesiyle, canlıya almayla aynı işlemde geçer. Onay bekleyen planlar ve geçmiş sürümler aynı şeritte açılır.

const ONIZLEME_ADI = 'Önizleme';
const AD = (canliyaAlir: boolean): string => (canliyaAlir ? 'Canlıya al' : 'Onaya gönder');

export interface YayinKapisiOzellikleri {
  canliyaAlir: boolean;
  acik: boolean;
  // Şeridin açılmasını engelleyen durum (tur); null ise yok.
  kilit: string | null;
  fark: OkunanFark;
  taslak: TaslakYazici | null;
  bekleyen: number;
  onayda: number;
  bas: () => void;
}

// Üst çubuktaki tek kapı: gönderilecek varken birincil düğme ve sayı, yokken canlı sürüm; ikisi de aynı şeridi açıp kapatır.
export function YayinKapisi({ canliyaAlir, acik, kilit, fark, taslak, bekleyen, onayda, bas }: YayinKapisiOzellikleri) {
  const { n, yayinda, planSurumu } = yayinDurumu(fark.cevap, bekleyen);
  const oz = taslakOzeti(taslak?.cevap?.taslak ?? null);
  const calisiyor = taslak?.diziliyor === true;
  const gecen = useGecenSaniye(calisiyor);
  const uyari = oz.bozuk.length > 0 ? 'Artık geçerli olmayan değişikliğiniz var' : oz.bayat ? 'Plan bu arada değişti; değişiklikleriniz yeniden dizilmeli' : null;
  const canli = yayinda && oz.n === 0;
  const sayi = n !== null && n > 0 ? n : null;
  const yazi = canli ? `Canlı · sürüm ${String(planSurumu)}` : acik ? (sayi === null ? 'Canlıya alma' : `${String(sayi)} değişiklik`) : `${AD(canliyaAlir)}${sayi === null ? '' : ` · ${String(sayi)}`}`;
  return (
    <span className="ypn-kapi" data-yayin-kapisi="">
      <Dugme
        tur={!acik && !canli && (sayi !== null || oz.n > 0) ? 'birincil' : 'ikincil'} simge={uyari !== null ? 'alert' : canliyaAlir || canli ? 'check' : 'upload'} disabled={kilit !== null}
        aria-expanded={acik} title={kilit ?? uyari ?? (canli ? 'Plan canlıda; geçmiş ve onay bekleyenler burada' : 'Değişenleri ve kararı açar; açmak hiçbir şey göndermez')} onClick={bas}
      >
        {yazi}
      </Dugme>
      {calisiyor && <small className="ypn-sure"><span role="status">Güncelleniyor</span>{hesapSuresiEki(gecen) !== null && <span aria-hidden="true">{hesapSuresiEki(gecen)}</span>}</small>}
      {onayda > 0 && !acik && <button type="button" className="ypn-onay-say" disabled={kilit !== null} title="Onay bekleyen plan" onClick={bas}>{`${String(onayda)} onay`}</button>}
    </span>
  );
}

// Planların yerleşimi istenince okunur ve sürümüne göre saklanır; canlı plan yeni sürümde yeniden okunur.
type PlanDeposu = Readonly<Record<string, PlanCevabi | null>>;
function usePlanlar(istenen: readonly string[]): PlanDeposu {
  const [planlar, setPlanlar] = useState<PlanDeposu>({});
  const sorulan = useRef(new Set<string>());
  const acik = useRef(true);
  useEffect(() => { acik.current = true; return () => { acik.current = false; }; }, []);
  const anahtar = istenen.join(' ');
  useEffect(() => {
    for (const k of anahtar.split(' ')) {
      if (k === '' || sorulan.current.has(k)) continue;
      sorulan.current.add(k);
      const koy = (v: PlanCevabi | null): void => { if (acik.current) setPlanlar((x) => ({ ...x, [k]: v })); };
      api.get<PlanCevabi>(k.startsWith('canli') ? '/plan' : `/plan?taslak=${k.split('@')[0]!}`).then(koy, () => { koy(null); });
    }
  }, [anahtar]);
  return planlar;
}

export interface YayinSeridiOzellikleri {
  o: PlanlamaEkranOzellikleri;
  // Kişinin gördüğü çalışma (taslağı varsa onun görünümü) ve planı.
  c: PlanlamaCalismasi;
  p: OkunanPlan | null;
  malzeme: EmirMalzemeleri['satirlar'];
  taslak: TaslakYazici | null;
  fark: OkunanFark;
  sen: SenaryolarCevabi | null;
  senYaz: (s: SenaryolarCevabi) => void;
  // Kararı kapatan sayfa durumu (tur, bekleyen ayar, bölme önizlemesi).
  kilit: string | null;
  // Planı güncelle şu an plan şeridinde duruyor; ekranda ikincisi çizilmez (3504 b).
  ustteGuncelle: boolean;
  goster: (x: YayinSatiri) => void;
  // Değişen işlerin emirleri tahtada ve listelerde işaretlenir; null işareti kaldırır.
  yak: (emirNolari: readonly string[] | null) => void;
  kapat: () => void;
}

export function YayinSeridi(x: YayinSeridiOzellikleri) {
  const { o, c, fark, sen, senYaz, goster, yak, kapat } = x;
  const { bildir } = useBildirim();
  const kok = useRef<HTMLElement>(null);
  const kapatRef = useRef(kapat);
  kapatRef.current = kapat;
  const [bakilan, setBakilan] = useState<number | null>(null);
  const [gosterilen, setGosterilen] = useState<YayinSatiri | null>(null);
  const [ileti, setIleti] = useState<string | null>(null);
  const [kars, setKars] = useState<number[]>([]);
  const l = useMemo(() => sen?.senaryolar ?? [], [sen]);
  const canliSurum = sen?.canliSurum ?? null;
  const gecmis = useMemo(() => paGecmisler(l), [l]);
  const adaylar = useMemo(() => paAdaylar(l), [l]);
  const s = bakilan === null ? null : l.find((q) => q.id === bakilan) ?? null;
  // Geçmiş sürüm kendinden önceki sürümle, öteki planlar canlıyla karşılaştırılır.
  const gi = s === null ? -1 : gecmis.findIndex((g) => g.id === s.id);
  const oncekiSurum = gi < 0 ? null : gecmis[gi + 1] ?? null;
  const canliAnahtari = `canli@${String(canliSurum)}`;
  const planAnahtari = (q: SunucuSenaryosu): string => `${String(q.id)}@${String(q.surum)}`;
  const karsilastirilan = kars.map((id) => l.find((q) => q.id === id)).filter((q): q is SunucuSenaryosu => q !== undefined);
  const planlar = usePlanlar([canliAnahtari, ...(s === null ? [] : [planAnahtari(s)]), ...(oncekiSurum === null ? [] : [planAnahtari(oncekiSurum)]), ...karsilastirilan.map(planAnahtari)]);
  const canliPlan = planlar[canliAnahtari];
  const plan = s === null ? null : planlar[planAnahtari(s)];
  const onceki = gi < 0 ? canliPlan : oncekiSurum === null ? null : planlar[planAnahtari(oncekiSurum)];
  const satirlar = useMemo(() => (s === null ? farkSatirlari(fark.cevap, canliPlan ?? null) : plan && onceki !== undefined ? planSatirlari(plan, onceki, gi < 0 ? Date.now() : 0) : []), [s, fark.cevap, canliPlan, plan, onceki, gi]);

  // Geçmiş sürümün işleri bugünkü tahtada yanmaz: yerleri artık başka olabilir.
  const emirler = [...new Set(satirlar.map((q) => q.emirNo))].join('\n');
  const isaretle = gi < 0 && emirler !== '' ? emirler : null;
  useEffect(() => { yak(isaretle === null ? null : isaretle.split('\n')); }, [isaretle, yak]);
  useEffect(() => () => { yak(null); }, [yak]);

  // Esc: önce açık pencere ve menü, sonra yazılan alan, sonra başka plan, en son şerit kapanır.
  const bakRef = useRef(bakilan);
  bakRef.current = bakilan;
  useEffect(() => {
    // Telefonda üst çubuk uzundur: şerit ekranın altında kalıyorsa görünür yere getirilir.
    if ((kok.current?.getBoundingClientRect().top ?? 0) > window.innerHeight / 2) kok.current?.scrollIntoView?.({ block: 'start' });
    kok.current?.focus({ preventScroll: true });
    const tus = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], .tc-pyq-menu') !== null) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const alan = document.activeElement;
      if ((alan instanceof HTMLTextAreaElement || alan instanceof HTMLInputElement) && kok.current?.contains(alan) === true) { kok.current.focus({ preventScroll: true }); return; }
      if (bakRef.current !== null) { setBakilan(null); setGosterilen(null); return; }
      kapatRef.current();
    };
    document.addEventListener('keydown', tus, true);
    return () => { document.removeEventListener('keydown', tus, true); };
  }, []);

  const bak = (id: number | null): void => { setBakilan(id); setGosterilen(null); setIleti(null); };
  const bitti = useCallback((metin: string): void => {
    setBakilan(null); setGosterilen(null); setIleti(metin); bildir('tamam', metin);
    // Basılan düğme kalkar; odak sayfaya düşmesin.
    kok.current?.focus({ preventScroll: true });
  }, [bildir]);
  const gosterVeTut = (q: YayinSatiri): void => { setGosterilen(q); goster(q); };
  // Satıra basınca liste yukarıda kalır, ince satır ekranın üstüne oturur ve Kokpit'e yer açılır; iş yine de aşağıdaysa tahta kendisi kaydırır.
  const ince = useRef<HTMLDivElement>(null);
  useEffect(() => { if (gosterilen !== null) ince.current?.scrollIntoView?.({ block: 'start' }); }, [gosterilen]);
  const listeyeDon = (): void => { kok.current?.scrollIntoView?.({ block: 'start' }); kok.current?.focus({ preventScroll: true }); setGosterilen(null); };

  // Geçmiş uzun listede ekranın altında kalır; başlıktaki bağlantı oraya götürür (başka plan açıksa önce kişinin planına döner).
  const gecmiseGit = (): void => {
    if (bakilan !== null) bak(null);
    setTimeout(() => { const y = kok.current?.querySelector<HTMLElement>('.ypn-gecmis'); y?.scrollIntoView?.({ block: 'center' }); y?.focus({ preventScroll: true }); }, 0);
  };

  const canliyaAlir = o.yetki.planCanliyaAl;
  const { yayinda } = yayinDurumu(fark.cevap, 0);
  const son = o.depo.planSurumu?.sonCanliyaAlma ?? null;
  const baslik = s !== null ? (gi === 0 && canliSurum !== null ? `Sürüm ${String(canliSurum)}` : s.ad) : yayinda && satirlar.length === 0 ? 'Canlı plan' : AD(canliyaAlir);
  return (
    <>
      <section ref={kok} tabIndex={-1} className="ypn" data-pym-kap="" aria-label="Canlıya alma">
        <header className="ypn-bas">
          {s !== null && <button type="button" className="ypn-simge" aria-label="Planıma dön" title="Planıma dön" onClick={() => { bak(null); }}><Simge ad="chev-left" boyut="k" /></button>}
          <h2>{baslik}</h2>
          {s !== null && <Rozet ton={gi === 0 ? 'tamam' : paRozet(s)[1]}>{gi === 0 ? 'Canlı' : paRozet(s)[0]}</Rozet>}
          {canliSurum !== null && canliSurum > 0
            ? <span className="ypn-canli"><Simge ad="play" boyut="k" /><span>{`Canlıda sürüm ${String(canliSurum)}${son === null ? '' : ` · ${gunSaat(son.zaman)}${son.kisi === null ? '' : ` · ${son.kisi}`}`}`}</span><button type="button" className="ypn-bag" title="Geçmişe git" onClick={gecmiseGit}>Geçmiş</button></span>
            : canliSurum === 0 && <span className="ypn-canli"><span>Henüz canlı plan yok</span></span>}
          <button type="button" className="ypn-simge" aria-label="Kapat" title="Kapat (Esc)" onClick={kapat}><Simge ad="x" boyut="k" /></button>
        </header>
        {ileti !== null && <p className="ypn-sonuc" role="status"><Simge ad="check" boyut="k" /><span>{ileti}</span></p>}
        {s !== null && sen !== null ? (
          <YayinPlani
            key={s.id} o={o} s={s} sen={sen} senYaz={senYaz} plan={plan} onceki={onceki} satirlar={satirlar} gosterilen={gosterilen?.anahtar ?? null} goster={gosterVeTut}
            degisiklikVar={(x.taslak?.cevap?.taslak ?? null) !== null} calismaFarkli={!(fark.guncel && yayinda)} bitti={bitti} kapat={kapat}
          />
        ) : (
          <KendiPlani {...x} satirlar={satirlar} gosterilen={gosterilen?.anahtar ?? null} gosterVeTut={gosterVeTut} bitti={bitti} ustu={adaylar.length > 0 ? (
            <ul className="ypn-tam ypn-onaylar" aria-label="Onay bekleyen ve kayıtlı planlar">
              {adaylar.map((q) => (
                <li key={q.id}>
                  <button type="button" className="ypn-onay" data-durum={q.durum} onClick={() => { bak(q.id); }}>
                    <Simge ad="flag" boyut="k" />
                    <span><b>{q.durum !== 'onayda' ? `${paRozet(q)[0]}: ${q.ad}` : q.benim ? 'Onaya gönderdiğiniz plan' : `${q.onay?.gonderen ?? q.acan ?? 'Bir kişi'} onay bekliyor`}</b><small>{`${gunSaat(q.onay?.gonderme ?? q.acilma)}${q.onay?.geriNeden && q.durum === 'acik' ? ` · Neden: ${q.onay.geriNeden}` : q.onay?.not ? ` · ${q.onay.not}` : ''}`}</small></span>
                    <Simge ad="chev-right" boyut="k" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null} alti={(
            <>
              <section className="ypn-tam ypn-gecmis" aria-label="Geçmiş" tabIndex={-1}>
                <h3>Geçmiş</h3>
                {gecmis.length === 0 ? <p className="ypn-sessiz">Henüz canlıya alınmış plan yok.</p> : (
                  <ol tabIndex={0} aria-label="Canlıya alınmış planlar">
                    {gecmis.map((g, i) => (
                      <li key={g.id}><button type="button" onClick={() => { bak(g.id); }}><b>{i === 0 && canliSurum !== null ? `Sürüm ${String(canliSurum)}` : g.ad}</b>{i === 0 && <Rozet ton="tamam">Canlı</Rozet>}<small>{`${gunSaat(g.onay?.gonderme ?? g.acilma)} · ${g.acan ?? '—'}${g.gostergeler ? ` · ${String(g.gostergeler.geciken)} geç` : ''}${g.onay?.not ? ` · ${g.onay.not}` : ''}`}</small></button></li>
                    ))}
                  </ol>
                )}
              </section>
              <Kayitlar c={c} o={o} l={l} sen={sen} kars={kars} karsYaz={setKars} planlar={planlar} canliPlan={canliPlan ?? null} anahtar={planAnahtari} />
            </>
          )} />
        )}
      </section>
      {gosterilen !== null && (
        <div ref={ince} className="ypn-serit" role="status">
          <span><b className="mono">{`${gosterilen.emirNo} OP ${String(gosterilen.opNo)}`}</b><small>{gosterilen.yeni === null ? 'Plandan çıktı' : `${gosterilen.eski === null ? 'yeni' : gunSaat(gosterilen.eski.baslangic)} → ${gosterilen.yeni.ad ?? ''} ${gunSaat(gosterilen.yeni.baslangic)}`}</small></span>
          <Dugme simge="list" onClick={listeyeDon}>Listeye dön</Dugme>
        </div>
      )}
    </>
  );
}

// Seyrek bakılan kayıtlar kapalı durur: en çok üç planın canlıyla karşılaştırması ve canlıdan sonra yapılanlar.
function Kayitlar({ c, o, l, sen, kars, karsYaz, planlar, canliPlan, anahtar }: {
  c: PlanlamaCalismasi; o: PlanlamaEkranOzellikleri; l: readonly SunucuSenaryosu[]; sen: SenaryolarCevabi | null; kars: number[]; karsYaz: (k: number[]) => void;
  planlar: PlanDeposu; canliPlan: PlanCevabi | null; anahtar: (s: SunucuSenaryosu) => string;
}) {
  const secilebilir = [...paAdaylar([...l]), ...paGecmisler([...l]).slice(1, 9)];
  const kimlikle: Record<string, PlanCevabi | null> = { canli: canliPlan, ...Object.fromEntries(l.map((s) => [String(s.id), planlar[anahtar(s)] ?? null])) };
  const farkAl = (id: number): PlanFarki | null => { const a = kimlikle[String(id)]; return a ? planFarki(a, canliPlan, Date.now()) : null; };
  return (
    <details className="ypn-ayrinti">
      <summary>Planları karşılaştır, canlıdan sonra yapılanlar</summary>
      {secilebilir.length > 0 && (
        <fieldset className="ypn-kars">
          <legend>Canlıyla karşılaştırılacak planlar (en çok 3)</legend>
          {secilebilir.map((s) => (
            <label key={s.id}><input type="checkbox" checked={kars.includes(s.id)} onChange={() => { karsYaz(kars.includes(s.id) ? kars.filter((q) => q !== s.id) : [...kars, s.id].slice(-3)); }} /><span>{`${s.ad} · ${paRozet(s)[0]}`}</span></label>
          ))}
        </fieldset>
      )}
      {kars.length > 0 && <Karsilastir l={[...l]} canli={sen?.canli ?? null} canliSurum={sen?.canliSurum ?? null} kars={kars} temizle={() => { karsYaz([]); }} planlar={kimlikle} farkAl={farkAl} />}
      <Yapilanlar c={c} t0={o.depo.planSurumu?.sonCanliyaAlma?.zaman ?? null} canliVar={(sen?.canliSurum ?? 0) > 0} />
    </details>
  );
}

// 5388: plandan çıkarılan emirler. Canlıda yeri olan işler canlıya alınca kalkar; canlıda kilitli olanı kaldırma yetkisi yoksa yerinde kalır.
function cikarmaKontrolu(n: number, f: NonNullable<YayinSeridiOzellikleri['fark']['cevap']>['cikarilan']): KontrolMaddesi[] {
  return [
    ...(n === 0 ? [] : [['ok', `${String(n)} emir Kokpit'te plandan çıkarıldı${(f?.isler.length ?? 0) > 0 ? '; canlıya alınca canlı plandan da çıkar, bütünüyle çıkan emrin malzemesi satın alma ihtiyacından düşer' : ''}`] as KontrolMaddesi]),
    ...((f?.kilitli.length ?? 0) === 0 ? [] : [['uyari', `Canlıda kilitli olduğu için yerinde kalır: ${adlar(f!.kilitli)}`] as KontrolMaddesi]),
  ];
}

// Kişinin planı: ortak plan ve üstünde kendi değişiklikleri.
function KendiPlani({ o, c, p, malzeme, taslak, fark, sen, senYaz, kilit, ustteGuncelle, satirlar, gosterilen, gosterVeTut, bitti, ustu, alti }: YayinSeridiOzellikleri & {
  satirlar: readonly YayinSatiri[]; gosterilen: string | null; gosterVeTut: (x: YayinSatiri) => void; bitti: (ileti: string) => void; ustu: ReactNode; alti: ReactNode;
}) {
  const { bildir } = useBildirim();
  const hataBildir = useCallback((ileti: string) => { bildir('hata', ileti); }, [bildir]);
  const [metin, setMetin] = useState('');
  const [notAcik, setNotAcik] = useState(false);
  const [silSor, setSilSor] = useState(false);
  const [gidiyor, setGidiyor] = useState<GonderHedefi | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [gerekceIster, setGerekceIster] = useState<string | null>(null);
  const [canliUyarisi, setCanliUyarisi] = useState<string | null>(null);
  const [kapaliSaatRed, setKapaliSaatRed] = useState<{ gorulen: GorulenSurumler; isler: readonly KapaliSaatIsi[] } | null>(null);
  const gonderiliyor = useRef(false);
  const g = fark.cevap?.gonderme;
  const planSurumu = fark.cevap?.planSurumu ?? null;
  const oz = taslakOzeti(taslak?.cevap?.taslak ?? null);
  const taslakVar = (taslak?.cevap?.taslak ?? null) !== null;
  const { yayinda } = yayinDurumu(fark.cevap, bekleyenListesi(c).length);
  const yazP = o.yetki.planYaz && o.komut !== null, yazC = yazP && o.yetki.planCanliyaAl;
  const mesgul = taslak?.mesgul === true || taslak?.diziliyor === true;
  // Canlıya alınca çalışma yeniden okunur ve fark kısa süre eskir; o sırada düğme geri gelmez, son cevap yeni bir şey söyleyene kadar durur.
  const canliKayit = yayinda && oz.n === 0 && !mesgul && fark.hata === null;

  const guncel = planGuncel(c);
  const etkin = p !== null && yazP && guncel && !oz.bayat && oz.bozuk.length === 0 && !canliKayit;
  const gorulen = useMemo((): GorulenSurumler | null => (fark.guncel && g !== undefined && planSurumu !== null ? { calismaSurumu: g.calismaSurumu, taslakSurumu: g.taslakSurumu, planSurumu } : null), [fark.guncel, g, planSurumu]);
  const { durum: onizleme, yenidenDene } = useGondermeOnizlemesi({ gorulen, etkin, ad: ONIZLEME_ADI, eskidi: fark.yenile });

  // Taslak varken ortak planın bekleyenleri burada uygulanmaz: taslağın dizmesi onları zaten işler (Planı güncelle).
  const karar = useBekleyenKarari(taslakVar ? { ...o, komut: null } : o, hataBildir);
  const bekleyen = useMemo(() => bekleyenListesi(c), [c]);
  const emirler = o.depo.durum?.emirler ?? null;
  const malzemeEksigi = useMemo(() => (p === null ? null : malzemeEksigiYazisi(malzeme, p)), [malzeme, p]);
  const K = useMemo((): KontrolMaddesi[] => {
    if (p === null) return [];
    const biten = emirler ? bitenler(emirler, c.D) : plandanBitenler(c, p);
    // Planlamacının plandan çıkardığı emir yerleşmeyen değildir; kendi satırında yazar.
    const cikma = cikarmaOku(c), fail = p.fail.filter((id) => p.failNeden?.[id]?.kod !== 'cikarildi');
    const cikan = cikma.emirler.filter((id) => cikma.disarida(id) && !biten.siparis.has(id)).length;
    const planDisi = yerlesmeyenSiparisler(c, p, biten).filter((id) => !cikma.disarida(id));
    const emirNo = emirNoOkuyucu({ orders: c.D.siparisler.map((s) => ({ id: s.id, no: s['no'] })) }, emirler);
    const ayrinti = fail.length > 0 || planDisi.length > 0 ? yerlesmeyenAyrintisi(derle(girdiKur(c, biten, Date.now())), fail, planDisi, p.failNeden, emirNo) : '';
    return [...paCalismaKontrol(planGuncel(c), fail.length, true, bekleyen.length, planDisi.length, ayrinti, p.kisiTezgahIsleri?.length ?? 0, cikan), ...cikarmaKontrolu(cikan, fark.cevap?.cikarilan), ...ekMesaiKontrol(calismaEkMesai(c)), ...(malzemeEksigi === null ? [] : [['uyari', malzemeEksigi] as KontrolMaddesi])];
  }, [c, p, emirler, bekleyen, malzemeEksigi, fark.cevap]);
  const yazilamaz = fark.cevap?.yazilamaz ?? [];
  const kontrol: KontrolMaddesi[] = [...K, ...(yazilamaz.length > 0 ? [['uyari', `${String(yazilamaz.length)} iş canlı plana yazılamaz (iş emri yok ya da kapalı)`] as KontrolMaddesi] : []),
    ...(gerekceIster === null ? [] : [['uyari', gerekceIster] as KontrolMaddesi])];

  // Kilit düzeltmesi taslağa yazılır; biri yazılamazsa yazılanlar geri alınır. Araya başka değişiklik girdiyse Geri al onu alırdı, alınmaz.
  const sonAdim = useRef<number | null>(null);
  const adimRef = useRef(oz.n);
  adimRef.current = oz.n;
  const kilitler = useMemo((): TaslakKilitleri | null => (taslak === null || !taslakVar ? null : {
    tasi: async (isler) => {
      const once = adimRef.current;
      for (const [i, is] of isler.entries()) {
        if (!(await taslak.yaz({ tur: 'tasi', ...is }, i === isler.length - 1))) { if (i > 0) await sonDegisiklikleriGeriAl(taslak, i); return false; }
      }
      sonAdim.current = once + isler.length;
      return true;
    },
    kaldir: async (emirId) => {
      const once = adimRef.current;
      const tamam = await taslak.yaz({ tur: 'yeniden-planla', isler: [emirId], kilitKaldir: true });
      if (tamam) sonAdim.current = once + 1;
      return tamam;
    },
    geriAl: async (n) => {
      if (sonAdim.current !== adimRef.current) { hataBildir('Geri alınamadı: sonra başka değişiklik yaptınız. Üstteki Geri al ile sırayla alın.'); return false; }
      return sonDegisiklikleriGeriAl(taslak, n);
    },
  }), [taslak, taslakVar, hataBildir]);

  const catismalar = onizleme.tur === 'secim' ? onizleme.catismalar : [];
  // 4857: başlama saati geçmiş, başlamamış iş varken canlıya yazılan saatler Kokpit'tekinden ayrılır; karar plan güncellenince açılır.
  const eskidi = onizleme.tur === 'hazir' ? onizleme.veri.planEskidi ?? null : null;
  // 4931: kapalı saate düşen işler önizlemeden, arada düzen değiştiyse canlıya almanın reddinden gelir; ret yalnız gördüğü sürümler için geçerlidir.
  const kapaliSaat = kapaliSaatRed !== null && kapaliSaatRed.gorulen === gorulen ? kapaliSaatRed.isler : onizleme.tur === 'hazir' ? onizleme.veri.kapaliSaat ?? [] : [];
  const eksikGerekce = gerekceIster !== null && metin.trim() === '';
  const neden = p === null ? 'Plan kurulmadı; önce planı kurun.'
    : kilit !== null ? kilit
      : mesgul ? 'Plan yeniden diziliyor.'
        : oz.bozuk.length > 0 ? 'Artık geçerli olmayan değişikliği geri alınca açılır.'
          : oz.bayat || !guncel ? 'Plan güncellenince açılır.'
            : fark.hata !== null ? 'Değişenler okunamadığı için kapalı.'
              : !fark.guncel ? 'Liste yenilenince açılır.'
                : g?.secim === true || catismalar.length > 0 ? 'Seçimi uygulayınca açılır.'
                  : eskidi !== null ? 'Plan güncellenince açılır.'
                    : paRedVar(kontrol) ? 'Kontroldeki engel giderilince açılır.'
                      : onizlemeEngeli(onizleme, etkin) ?? (eksikGerekce ? 'Gerekçe yazınca açılır.' : null);
  const kapali = gidiyor !== null || neden !== null;

  const gonder = async (hedef: GonderHedefi): Promise<void> => {
    // Çift basış tek istektir: düğme yeniden çizilmeden gelen ikinci basış da burada durur.
    if (gonderiliyor.current || gorulen === null) return;
    gonderiliyor.current = true;
    setGidiyor(hedef); setHata(null);
    try {
      const r = await calismayiYolla({ o, c, gorulen, hedef, not: metin.trim() || null, dortSaatGerekcesi: hedef === 'canli' && gerekceIster !== null ? metin.trim() : null, ...(hedef === 'canli' && kapaliSaat.length > 0 ? { kapaliSaatKabul: kapaliSaat.map((x) => x.isEmriId) } : {}) });
      if (r.tur === 'secim') { setHata('Plan bu arada değişti, hiçbir şey gönderilmedi. Aşağıdaki seçimi yapın.'); fark.yenile(); yenidenDene(); return; }
      setMetin(''); setNotAcik(false); setGerekceIster(null); setCanliUyarisi(null);
      if (r.sonuc.senaryolar) senYaz(r.sonuc.senaryolar);
      taslak?.yenile(); fark.yenile(); o.yenile();
      bitti(gonderIletisi(hedef, r.sonuc));
    } catch (e) {
      const engel = e instanceof GonderHatasi ? e.engel : null;
      if (engel === 'gerekce') setGerekceIster(gonderHataIletisi(e));
      else if (e instanceof GonderHatasi && engel === 'kapali-saat') setKapaliSaatRed({ gorulen, isler: e.kapaliSaat });
      else if (engel === 'canli-degisti') setCanliUyarisi(await canliDegistiOku());
      else setHata(gonderHataIletisi(e));
      if (engel !== 'gerekce' && engel !== 'kapali-saat') { taslak?.yenile(); fark.yenile(); if (engel !== null) o.yenile(); else yenidenDene(); }
    } finally { gonderiliyor.current = false; setGidiyor(null); }
  };
  const geciken = sen?.canli?.geciken ?? null;
  const gecikenYazisi = p === null ? null : geciken === null || canliKayit || geciken === p.ozet.late ? `Kokpit'te geciken sipariş ${String(p.ozet.late)}${geciken === null || canliKayit ? '' : ', değişmiyor'}` : `Kokpit'te geciken sipariş ${String(p.ozet.late)}, bugün canlıda ${String(geciken)}`;
  const bekle = mesgul || gidiyor !== null, onizlenir = yazP && !canliKayit && onizleme.tur !== 'secim' && eskidi === null;
  return (
    <>
      <div className="ypn-govde">
        {canliUyarisi !== null && <p className="ypn-uyari" role="alert"><Simge ad="alert" boyut="k" /><span>{canliUyarisi}</span></p>}
        {ustu}
        {taslak !== null && g !== undefined && catismalar.length > 0 && <SecimListesi l={catismalar} bekle={bekle} yaz={(s) => { setHata(null); void taslak.secimYaz(s, g.calismaSurumu); }} />}
        <section className="ypn-degisen" aria-label="Canlıya göre değişenler" aria-busy={!fark.guncel || undefined}>
          <h3>Canlıya göre değişenler {satirlar.length > 0 && <span>{satirlar.length}</span>}</h3>
          {fark.hata !== null && <p className="ypn-hata" role="alert">{`Değişenler okunamadı: ${fark.hata} `}<button type="button" className="ypn-bag" onClick={fark.yenile}>Yeniden dene</button></p>}
          {fark.cevap === undefined ? fark.hata === null && <p className="ypn-sessiz" role="status">Okunuyor</p>
            : (
              <Degisenler l={satirlar} gosterilen={gosterilen} goster={gosterVeTut}
                bos={p === null ? 'Plan kurulmadı.' : canliKayit ? 'Yeri değişen iş yok.' : fark.guncel ? 'Yeri değişen iş yok; yalnız kilit, ek mesai ya da plan ayarı farklı.' : 'Okunuyor'} />
            )}
          {fark.cevap !== undefined && !fark.guncel && fark.hata === null && satirlar.length > 0 && <p className="ypn-sessiz" role="status">Liste yenileniyor</p>}
        </section>
        {p !== null && (
          <section className="ypn-kontrol" aria-label="Sonuç ve kontrol">
            <h3>Sonuç ve kontrol</h3>
            <ul className="ypn-ozet"><li><Simge ad="clock" boyut="k" /><span>{gecikenYazisi}</span></li>{onizlenir && etkin && <TerminHukumleri durum={onizleme} />}</ul>
            {oz.bozuk.map((b, i) => (
              <p key={`${String(i)}-${b.ne}`} className="ypn-hata" role="alert"><Simge ad="alert" boyut="k" /><span>{`Artık geçerli değil: ${b.ne} (${b.hata}). Geri al ile geri alın ya da değişiklikleri silin.`}</span></p>
            ))}
            {oz.uyarilar.map((u) => <p key={u} className="ypn-uyari" role="status" data-taslak-uyarisi=""><Simge ad="alert" boyut="k" /><span>{u}</span></p>)}
            {(oz.bayat || (taslakVar && !guncel)) && oz.bozuk.length === 0 && !mesgul && taslak !== null && (
              <p className="ypn-hata" role="alert"><Simge ad="alert" boyut="k" /><span>
                {ustteGuncelle ? 'Plan bu arada değişti. Önce üstteki Planı güncelle; sonra değişiklikleriniz yeni plana göre dizilir. ' : 'Plan bu arada değişti; değişiklikleriniz yeni plana göre yeniden dizilir. '}
                {!ustteGuncelle && <Dugme simge="rotate" disabled={bekle} onClick={() => { void taslak.diz(); }}>Planı güncelle</Dugme>}
              </span></p>
            )}
            {eskidi !== null && (
              <p className="ypn-hata" role="alert"><Simge ad="clock" boyut="k" /><span>
                {`Plan eskidi: başlama saati geçmiş ${String(eskidi.adet)} iş başlamadı (en eskisi ${gunSaat(eskidi.baslangic)}). Güncelleyince saatler şimdiden sayılır, iş sırası değişmez. `}
                {taslak !== null && <Dugme simge="rotate" disabled={bekle} onClick={() => { setHata(null); void taslak.yaz({ tur: 'yeniden-planla', isler: ['*'] }); }}>Planı güncelle</Dugme>}
              </span></p>
            )}
            {kapaliSaat.length > 0 && eskidi === null && (
              <KapaliSaatUyarisi isler={kapaliSaat} odakla={kapaliSaat === kapaliSaatRed?.isler}>
                {`Önerilen: planı yeniden kurun. ${KAPALI_SAAT_SONUCU} `}
                {taslak !== null && <Dugme tur="birincil" simge="rotate" disabled={bekle} onClick={() => { setHata(null); void taslak.yaz({ tur: 'yeniden-planla', isler: ['*'] }); }}>Planı yeniden kur</Dugme>}
              </KapaliSaatUyarisi>
            )}
            {/* Veri güncel, saatler geride: iki satır yan yana çelişkili okunur, yalnız eskime söylenir. */}
            <Kontrol K={eskidi === null ? kontrol : kontrol.filter(([, yazi]) => yazi !== PLAN_GUNCEL)} />
            {bekleyen.length > 0 && !oz.bayat && <Bekleyenler c={c} l={bekleyen} karar={karar} gidiyor={gidiyor !== null} />}
            {onizlenir && <CanliOnizleme o={o} c={c} p={p} durum={onizleme} yenidenDene={yenidenDene} etkin={etkin} taslak={kilitler} />}
          </section>
        )}
        {alti}
      </div>
      <footer className="ypn-karar">
        {canliKayit ? (
          <p className="ypn-canlida" role="status"><Simge ad="check" boyut="k" /><span>Bu plan canlıda; gönderilecek değişiklik yok.</span></p>
        ) : !yazP ? (
          <p className="ypn-sessiz">{o.yetki.planCanliyaAl ? 'Onay bekleyen plan listeden açılıp onaylanır. Kendi planını göndermek plan yazma yetkisi ister.' : 'Bu rol planı yalnız görür.'}</p>
        ) : silSor && taslak !== null ? (
          <>
            <p role="alert">{`${String(oz.n)} değişikliğiniz silinir; ortak plan ve canlı plan değişmez.`}</p>
            <span className="ypn-dugmeler">
              <Dugme onClick={() => { setSilSor(false); }}>Kalsın</Dugme>
              <Dugme tur="tehlike" simge="trash" disabled={bekle} onClick={() => { setSilSor(false); void taslak.vazgec(); }}>Değişiklikleri sil</Dugme>
            </span>
          </>
        ) : (
          <>
            {(gerekceIster !== null || notAcik) && (
              <MetinAlani etiket={gerekceIster !== null ? 'Gerekçe (zorunlu: 4 saat kuralı; onay kaydına adınızla yazılır)' : 'Not (karar geçmişine yazılır)'} deger={metin} yaz={setMetin} zorunlu={gerekceIster !== null} odakla />
            )}
            {(!(gerekceIster !== null || notAcik) || taslakVar) && (
              <span className="ypn-baglar">
                {gerekceIster === null && !notAcik && <button type="button" className="ypn-bag" onClick={() => { setNotAcik(true); }}><Simge ad="edit" boyut="k" />Not ekle</button>}
                {taslakVar && <button type="button" className="ypn-bag" disabled={bekle} onClick={() => { setSilSor(true); }}><Simge ad="trash" boyut="k" />Değişiklikleri sil</button>}
              </span>
            )}
            {yazC && kapaliSaat.length > 0 && eskidi === null && <KapaliSaatSayisi adet={kapaliSaat.length} />}
            <span className="ypn-dugmeler">
              <Dugme tur={yazC ? 'ikincil' : 'birincil'} simge="upload" disabled={kapali} yukleniyor={gidiyor === 'onay'} onClick={() => { void gonder('onay'); }}>Onaya gönder</Dugme>
              {yazC && <Dugme tur={kapaliSaat.length > 0 ? 'ikincil' : 'birincil'} simge="check" disabled={kapali} yukleniyor={gidiyor === 'canli'} onClick={() => { void gonder('canli'); }}>{canliUyarisi !== null || kapaliSaat.length > 0 ? 'Yine de canlıya al' : 'Canlıya al'}</Dugme>}
            </span>
            {hata !== null && <p className="ypn-hata" role="alert">{hata}</p>}
            {neden !== null && gidiyor === null && <p className="ypn-sessiz" role="status">{neden}</p>}
            <p className="ypn-sessiz">{yazC ? 'Canlıya alınca tezgâh kuyrukları ve operatör ekranı bu planı gösterir.' : 'Onaylanana kadar atölye eski planı görür.'}</p>
          </>
        )}
      </footer>
    </>
  );
}
