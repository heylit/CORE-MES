import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { Dugme, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import type { OkunanPlan } from '../motor/kurallar.ts';
import type { OkunanFark } from '../motor/atolye/canli-farki.ts';
import { gunSaat } from '../motor/atolye/canli-onizleme.ts';
import type { GonderHedefi } from '../motor/atolye/gonder.ts';
import { paAdaylar, paGecmisler, paRozet, planFarki, type PlanFarki, type SunucuSenaryosu } from '../motor/atolye/kurallar.ts';
import { Karsilastir, Yapilanlar } from '../motor/atolye/onay-parcalari.tsx';
import { hesapSuresiEki, useGecenSaniye } from '../motor/ust/HesapSuresi.tsx';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { CanliyaAl, YayinSonu, type YayinSonucu } from './CanliyaAl.tsx';
import { kontroleDonus } from './canliya-al.ts';
import type { EmirMalzemeleri } from './malzeme.ts';
import { taslakOzeti, type TaslakYazici } from './taslak.ts';
import { farkSatirlari, planSatirlari, yayinDurumu, type YayinSatiri } from './yayin.ts';
import { YayinPlani } from './YayinPlani.tsx';
import '../motor/motor.css';
import '../motor/atolye/atolye.css';
import './yayin.css';

// Canlıya alma penceresi (4838, 5518): Kokpit'in üst çubuğunun altında açılır, Kokpit görünür kalır; adresi `?sayfa=onay`. Üç aşaması vardır:
// kontrol, yazılıyor, sonuç. Açıp kapatmak hiçbir şey yazmaz; kişinin taslağı ortak plana yalnız karar düğmesiyle, canlıya almayla aynı
// işlemde geçer. Onay bekleyen planlar kontrolün başında, geçmiş sürümler kendi görünümünde açılır.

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
  // Plan yazılıyor: cevap gelene kadar pencere kapatılamaz.
  yaziliyor: boolean;
  bas: () => void;
}

// Üst çubuktaki tek kapı: gönderilecek varken birincil düğme ve sayı, yokken canlı sürüm; ikisi de aynı şeridi açıp kapatır.
export function YayinKapisi({ canliyaAlir, acik, kilit, fark, taslak, bekleyen, onayda, yaziliyor, bas }: YayinKapisiOzellikleri) {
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
        tur={!acik && !canli && (sayi !== null || oz.n > 0) ? 'birincil' : 'ikincil'} simge={uyari !== null ? 'alert' : canliyaAlir || canli ? 'check' : 'upload'} disabled={kilit !== null || yaziliyor}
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
  // Listeye dönüldü: Kokpit'te gösterilen işin işareti ve açık özeti kapanır.
  listede?: () => void;
  // Değişen işlerin emirleri tahtada ve listelerde işaretlenir; null işareti kaldırır.
  yak: (emirNolari: readonly string[] | null) => void;
  yaziliyorYaz: (v: boolean) => void;
  kapat: () => void;
}

export function YayinSeridi(x: YayinSeridiOzellikleri) {
  const { o, c, fark, sen, senYaz, goster, yak, yaziliyorYaz, kapat } = x;
  const kok = useRef<HTMLElement>(null);
  const kapatRef = useRef(kapat);
  kapatRef.current = kapat;
  const [bakilan, setBakilan] = useState<number | null>(null);
  const [gosterilen, setGosterilen] = useState<YayinSatiri | null>(null);
  const [ileti, setIleti] = useState<string | null>(null);
  const [gecmisAcik, setGecmisAcik] = useState(false);
  const [gidiyor, setGidiyor] = useState<GonderHedefi | null>(null);
  const [sonuc, setSonuc] = useState<YayinSonucu | null>(null);
  const [sonucAcik, setSonucAcik] = useState(false);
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
  // Kişi tezgâhının adı Kokpit'in tezgâh listesindedir; canlı planda o kişinin işi yoksa adı da yoktur.
  const kisiYeri = useMemo(() => {
    const ad = new Map(c.D.tezgahlar.map((t) => [t.id, t.kod ?? t.ad ?? null])), ops = x.p?.ops ?? {};
    return (k: string | null): string | null => { const m = k === null ? undefined : ops[k]?.m; return m === undefined || !m.startsWith('kisi-') ? null : ad.get(m) ?? null; };
  }, [c, x.p]);
  const kendi = useMemo(() => farkSatirlari(fark.cevap, canliPlan ?? null, kisiYeri), [fark.cevap, canliPlan, kisiYeri]);
  const planinSatirlari = useMemo(() => (s !== null && plan && onceki !== undefined ? planSatirlari(plan, onceki, gi < 0 ? Date.now() : 0) : []), [s, plan, onceki, gi]);

  // Geçmiş sürümün işleri bugünkü tahtada yanmaz: yerleri artık başka olabilir.
  const emirler = [...new Set((s === null ? kendi : planinSatirlari).map((q) => q.emirNo))].join('\n');
  const isaretle = gi < 0 && emirler !== '' ? emirler : null;
  useEffect(() => { yak(isaretle === null ? null : isaretle.split('\n')); }, [isaretle, yak]);
  useEffect(() => () => { yak(null); }, [yak]);

  useEffect(() => { yaziliyorYaz(gidiyor !== null); }, [gidiyor, yaziliyorYaz]);
  useEffect(() => () => { yaziliyorYaz(false); }, [yaziliyorYaz]);

  // Sonuç gösterilirken yalnız gönderimden sonra gelen cevap okunur; yeni bir değişiklik görülünce pencere kontrole döner.
  const taban = useRef<string | null>(null);
  const { yayinda } = yayinDurumu(fark.cevap, 0);
  useEffect(() => {
    const f = fark.cevap, g = f?.gonderme;
    if (sonuc === null || !sonucAcik || !fark.guncel || f == null || g === undefined || f === sonuc.oncekiCevap) return;
    const r = kontroleDonus(taban.current, { calismaSurumu: g.calismaSurumu, taslakSurumu: g.taslakSurumu, planSurumu: f.planSurumu, yayinda }, sonuc.surum);
    taban.current = r.taban;
    if (r.don) setSonucAcik(false);
  }, [fark.cevap, fark.guncel, sonuc, sonucAcik, yayinda]);

  // Esc: önce açık pencere ve menü, sonra yazılan alan, sonra başka plan ve geçmiş, en son pencere kapanır. Plan yazılırken kapanmaz.
  const bakRef = useRef(bakilan), gecmisRef = useRef(gecmisAcik), gidiyorRef = useRef(gidiyor);
  bakRef.current = bakilan; gecmisRef.current = gecmisAcik; gidiyorRef.current = gidiyor;
  useEffect(() => {
    // Telefonda üst çubuk uzundur: şerit ekranın altında kalıyorsa görünür yere getirilir.
    if ((kok.current?.getBoundingClientRect().top ?? 0) > window.innerHeight / 2) kok.current?.scrollIntoView?.({ block: 'start' });
    kok.current?.focus({ preventScroll: true });
    const tus = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], .tc-pyq-menu') !== null) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (gidiyorRef.current !== null) return;
      const alan = document.activeElement;
      if ((alan instanceof HTMLTextAreaElement || alan instanceof HTMLInputElement) && kok.current?.contains(alan) === true) { kok.current.focus({ preventScroll: true }); return; }
      if (bakRef.current !== null) { setBakilan(null); setGosterilen(null); return; }
      if (gecmisRef.current) { setGecmisAcik(false); setGosterilen(null); return; }
      kapatRef.current();
    };
    document.addEventListener('keydown', tus, true);
    return () => { document.removeEventListener('keydown', tus, true); };
  }, []);

  // Görünüm değişince basılan düğme kalkar; odak pencerede kalır.
  const odakla = (): void => { kok.current?.focus({ preventScroll: true }); };
  const bak = (id: number | null): void => { setBakilan(id); setGosterilen(null); setIleti(null); odakla(); };
  const gecmisYaz = (acik: boolean): void => { setGecmisAcik(acik); setGosterilen(null); odakla(); };
  // Pencere açıkken sonuç yalnız pencerede yazar; ayrıca bildirim çıkmaz.
  const bitti = useCallback((metin: string): void => {
    setBakilan(null); setGecmisAcik(false); setGosterilen(null); setIleti(metin);
    // Basılan düğme kalkar; odak sayfaya düşmesin.
    kok.current?.focus({ preventScroll: true });
  }, []);
  const alindi = useCallback((r: YayinSonucu): void => {
    taban.current = null;
    setSonuc(r); setSonucAcik(true); setIleti(null); setGosterilen(null);
    kok.current?.focus({ preventScroll: true });
  }, []);
  const gosterVeTut = (q: YayinSatiri): void => { setGosterilen(q); goster(q); };
  // Satıra basınca liste yukarıda kalır, ince satır ekranın üstüne oturur ve Kokpit'e yer açılır; iş yine de aşağıdaysa tahta kendisi kaydırır.
  const ince = useRef<HTMLDivElement>(null);
  useEffect(() => { if (gosterilen !== null) ince.current?.scrollIntoView?.({ block: 'start' }); }, [gosterilen]);
  const listeyeDon = (): void => { kok.current?.scrollIntoView?.({ block: 'start' }); kok.current?.focus({ preventScroll: true }); setGosterilen(null); x.listede?.(); };

  const canliyaAlir = o.yetki.planCanliyaAl;
  const son = o.depo.planSurumu?.sonCanliyaAlma ?? null;
  const canlida = yayinda && kendi.length === 0 && (x.taslak?.cevap?.taslak ?? null) === null;
  const kontrolde = s === null && !gecmisAcik, sonucta = kontrolde && gidiyor === null && sonucAcik && sonuc !== null;
  const baslik = s !== null ? (gi === 0 && canliSurum !== null ? `Sürüm ${String(canliSurum)}` : s.ad) : gecmisAcik ? 'Geçmiş' : canlida && !sonucta && gidiyor === null ? 'Canlı plan' : AD(canliyaAlir);
  const asamaVar = kontrolde && baslik !== 'Canlı plan' && o.yetki.planYaz;
  const hedef = gidiyor ?? (sonucta ? sonuc.hedef : canliyaAlir ? 'canli' : 'onay');
  return (
    <>
      <section ref={kok} tabIndex={-1} className="ypn" data-pym-kap="" aria-label="Canlıya alma">
        <header className="ypn-bas">
          {s !== null ? <button type="button" className="ypn-simge" aria-label={gecmisAcik ? 'Geçmişe dön' : 'Planıma dön'} title={gecmisAcik ? 'Geçmişe dön' : 'Planıma dön'} onClick={() => { bak(null); }}><Simge ad="chev-left" boyut="k" /></button>
            : gecmisAcik && <button type="button" className="ypn-simge" aria-label="Geri" title="Geri" onClick={() => { gecmisYaz(false); }}><Simge ad="chev-left" boyut="k" /></button>}
          <h2>{baslik}</h2>
          {s !== null && <Rozet ton={gi === 0 ? 'tamam' : paRozet(s)[1]}>{gi === 0 ? 'Canlı' : paRozet(s)[0]}</Rozet>}
          {asamaVar && <Asamalar hedef={hedef} simdi={sonucta ? 3 : gidiyor !== null ? 1 : 0} />}
          {!asamaVar && s === null && (canliSurum !== null && canliSurum > 0
            ? <span className="ypn-canli"><Simge ad="play" boyut="k" /><span>{`Canlıda sürüm ${String(canliSurum)}${son === null ? '' : ` · ${gunSaat(son.zaman)}${son.kisi === null ? '' : ` · ${son.kisi}`}`}`}</span></span>
            : canliSurum === 0 && <span className="ypn-canli"><span>Henüz canlı plan yok</span></span>)}
          <span className="ypn-bas-sag">
            {kontrolde && gidiyor === null && sonuc !== null && !sonucAcik && <button type="button" className="ypn-bag" onClick={() => { taban.current = null; setSonucAcik(true); odakla(); }}>Son alma</button>}
            {kontrolde && gidiyor === null && <button type="button" className="ypn-bag" onClick={() => { gecmisYaz(true); }}><Simge ad="clock" boyut="k" />Geçmiş</button>}
            <button type="button" className="ypn-simge" aria-label="Kapat" title="Kapat (Esc)" disabled={gidiyor !== null} onClick={kapat}><Simge ad="x" boyut="k" /></button>
          </span>
        </header>
        {ileti !== null && <p className="ypn-sonuc" role="status"><Simge ad="check" boyut="k" /><span>{ileti}</span></p>}
        {s !== null && sen !== null && (
          <YayinPlani
            key={s.id} o={o} s={s} sen={sen} senYaz={senYaz} plan={plan} onceki={onceki} satirlar={planinSatirlari} gosterilen={gosterilen?.anahtar ?? null} goster={gosterVeTut}
            degisiklikVar={(x.taslak?.cevap?.taslak ?? null) !== null} calismaFarkli={!(fark.guncel && yayinda)} bitti={bitti} kapat={kapat}
          />
        )}
        {s === null && gecmisAcik && (
          <div className="ypn-tek">
            <section className="ypn-gecmis" aria-label="Geçmiş" tabIndex={-1}>
              {gecmis.length === 0 ? <p className="ypn-sessiz">Henüz canlıya alınmış plan yok.</p> : (
                <ol aria-label="Canlıya alınmış planlar">
                  {gecmis.map((g, i) => (
                    <li key={g.id}><button type="button" onClick={() => { bak(g.id); }}><b>{i === 0 && canliSurum !== null ? `Sürüm ${String(canliSurum)}` : g.ad}</b>{i === 0 && <Rozet ton="tamam">Canlı</Rozet>}<small>{`${gunSaat(g.onay?.gonderme ?? g.acilma)} · ${g.acan ?? '—'}${g.gostergeler ? ` · ${String(g.gostergeler.geciken)} geç` : ''}${g.onay?.not ? ` · ${g.onay.not}` : ''}`}</small></button></li>
                  ))}
                </ol>
              )}
            </section>
            <Kayitlar c={c} o={o} l={l} sen={sen} kars={kars} karsYaz={setKars} planlar={planlar} canliPlan={canliPlan ?? null} anahtar={planAnahtari} />
          </div>
        )}
        {kontrolde && gidiyor !== null && (
          <div className="ypn-bekle" role="status">
            <span className="ypn-doner" aria-hidden="true" />
            <b>{gidiyor === 'canli' ? `${kendi.length > 0 ? `${String(kendi.length)} iş` : 'Plan'} atölyeye yazılıyor` : 'Plan onaya gönderiliyor'}</b>
            <p>Bitene kadar atölye eski planı görür.</p>
          </div>
        )}
        {sonucta && <YayinSonu r={sonuc} gosterilen={gosterilen?.anahtar ?? null} goster={gosterVeTut} kapat={kapat} />}
        {/* Yazılan not ve gerekçe başka görünüme bakınca silinmesin diye kontrol bağlı kalır. */}
        <div hidden={!kontrolde || gidiyor !== null || sonucta} className="ypn-tek">
          <CanliyaAl
            {...x} satirlar={kendi} canliPlan={canliPlan} gosterilen={gosterilen?.anahtar ?? null} gosterVeTut={gosterVeTut} gidiyor={gidiyor} gidiyorYaz={setGidiyor} alindi={alindi}
            ustu={adaylar.length > 0 ? (
              <ul className="ypn-onaylar" aria-label="Onay bekleyen ve kayıtlı planlar">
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
            ) : null}
          />
        </div>
      </section>
      {gosterilen !== null && (
        <div ref={ince} className="ypn-serit" role="status">
          <span><b className="mono">{`${gosterilen.emirNo}${gosterilen.opNo > 0 ? ` OP ${String(gosterilen.opNo)}` : ''}`}</b>{(gosterilen.eski !== null || gosterilen.yeni !== null) && <small>{gosterilen.yeni === null ? 'Plandan çıktı' : `${gosterilen.eski === null ? 'yeni' : gunSaat(gosterilen.eski.baslangic)} → ${gosterilen.yeni.ad ?? ''} ${gunSaat(gosterilen.yeni.baslangic)}`}</small>}</span>
          <Dugme simge="list" onClick={listeyeDon}>Listeye dön</Dugme>
        </div>
      )}
    </>
  );
}

function Asamalar({ hedef, simdi }: { hedef: GonderHedefi; simdi: number }) {
  return (
    <ol className="ypn-asama" aria-label="Aşama">
      {(hedef === 'canli' ? ['Kontrol', 'Alınıyor', 'Alındı'] : ['Kontrol', 'Gönderiliyor', 'Gönderildi']).map((ad, i) => (
        <li key={ad} data-d={i < simdi ? 'bitti' : i === simdi ? 'simdi' : undefined} aria-current={i === Math.min(simdi, 2) ? 'step' : undefined}><i>{i < simdi ? <Simge ad="check" boyut="k" /> : i + 1}</i>{ad}</li>
      ))}
    </ol>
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
