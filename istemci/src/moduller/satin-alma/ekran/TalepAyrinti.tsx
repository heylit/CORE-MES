import { useEffect, useRef, useState, type RefObject } from 'react';
import { DurumKutusu, Dugme, Menu, OnayPenceresi, Pencere, Rozet, SayfaBasligi, Simge, type MenuOgesi } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { budgetUse, durumEtiketi } from '../merkez/calc.ts';
import { PRIO } from '../merkez/constants.ts';
import { S, V, backend } from '../merkez/store.ts';
import { ayirmaNedeni } from '../merkez/birlestirme.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { AYRINTI, eylemCalistir, go, toast } from '../merkez/ui.ts';
import { dayDiff, fmtDate, money, pct, todayStr } from '../merkez/util.ts';
import { grupMetni } from '../merkez/guncelleme-grubu.ts';
import {
  KARAR_SONRASI, TUTAR_ETIKETI, adimBilgisi, adimSirasi, basliktakiTutar, gecikmisMi, kimde, nextStep, render, talepBolumu, talepIslemleri, type NextBtn,
} from '../merkez/views.ts';
import { gelisGunu } from '../merkez/kimlik.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { TalepCizimleri } from '../talep/Cizimler.tsx';
import { KimlikSeridi, durumTonu } from './KimlikSeridi.tsx';
import { MalzemeSeridi } from './MalzemeSeridi.tsx';
import { TeklifToplamaGovdesi, tedarikciEkle, teklifleriGir } from './TeklifToplama.tsx';

// Talep ayrıntısı: altı adımlı şerit (biten adım onay işaretli ve okunur, gelinmemiş adım soluk ve basılmaz), üstünde "Şimdi yapılacak"
// ve tek ana düğme. Seçili adımın içeriği merkezin gövdesindedir (#main); düğmeler merkezin işlemlerini adıyla çağırır.
// Merkezin yedi bölümünden "Teklif al" ve "Teklifler" tek Teklif adımıdır (içinde iki bölüm); Geçmiş ve Çizimler "Diğer" menüsündedir.
const SERIT: readonly (readonly [anahtar: string, baslik: string, bolumler: readonly string[], simge: SimgeAdi])[] = [
  ['items', 'Kalemler', ['items'], 'list'], ['teklif', 'Teklif', ['rfq', 'quotes'], 'tag'], ['compare', 'Karar', ['compare'], 'chart'],
  ['approval', 'Onay', ['approval'], 'clipboard-check'], ['order', 'Sipariş', ['order'], 'cart'], ['delivery', 'Teslim', ['delivery'], 'truck'],
];
const BOLUM_ADI: Record<string, string> = {
  items: 'Kalemler', rfq: 'Teklif al', quotes: 'Teklifler', compare: 'Karar', approval: 'Onay', order: 'Sipariş', delivery: 'Teslim', log: 'Geçmiş',
};
export interface SeritAdimi { anahtar: string; baslik: string; bolumler: readonly string[]; simge: SimgeAdi; hal: 'bitti' | 'simdi' | 'bekliyor'; acilir: boolean; secili: boolean }
// curI merkezin adım sırasıdır (0-6, 7 hepsi bitti, -1 iptal); Teklif al (1) ve Teklifler (2) şeritte aynı adımdır. `sunulan`:
// "Şimdi yapılacak"ın düğmelerinin açtığı bölümler (teklif toplanırken gelen tekliflerle Karar gibi); o adım da açılır.
export function seritAdimlari(curI: number, sec: string, sunulan: readonly string[] = []): SeritAdimi[] {
  const simdi = curI <= 1 ? curI : curI - 1;
  return SERIT.map(([anahtar, baslik, bolumler, simge], i) => {
    const secili = bolumler.includes(sec);
    // İptal talepte nerede kaldığı bilinmez; bütün adımlar bugünkü gibi okunur. Adresten açılan ileri adım da seçili kalır.
    const acilir = curI < 0 || i <= simdi || secili || bolumler.some((b) => sunulan.includes(b));
    return { anahtar, baslik, bolumler, simge, hal: curI < 0 ? 'bekliyor' : i < simdi ? 'bitti' : i === simdi ? 'simdi' : 'bekliyor', acilir, secili };
  });
}
// Adıma basınca açılan bölüm: Teklif adımında, sıra teklif istemekteyse Teklif al, öteki hâllerde Teklifler.
export function adimBolumu(a: Pick<SeritAdimi, 'anahtar' | 'bolumler'>, curI: number): string {
  return a.anahtar === 'teklif' && curI !== 1 ? 'quotes' : a.bolumler[0]!;
}
const bolumAc = (k: string) => { V.tab = k; render(); };

function AdimSeridi({ r, sec, curI, sunulan, yazar, kap }: {
  r: PurchaseRequest; sec: string; curI: number; sunulan: readonly string[]; yazar: boolean; kap: RefObject<HTMLDivElement>;
}) {
  const [cizimAcik, cizimYaz] = useState(false);
  const diger: MenuOgesi[] = [
    { anahtar: 'log', baslik: 'Geçmiş', simge: 'clock', sec: () => { bolumAc('log'); } },
    { anahtar: 'cizim', baslik: 'Çizimler', simge: 'file', sec: () => { cizimYaz(true); } },
  ];
  return (
    <>
      <div ref={kap} className="sa-adim-serit-kap">
        <ol className="sa-adim-serit" aria-label="Talebin adımları">
          {seritAdimlari(curI, sec, sunulan).map((a) => (
            <li key={a.anahtar}>
              <button
                type="button" className="sa-adim" data-hal={a.hal} data-bolum={a.bolumler.join(' ')} aria-pressed={a.secili} aria-current={a.hal === 'simdi' ? 'step' : undefined}
                disabled={!a.acilir} title={a.acilir ? undefined : 'Talep bu adıma henüz gelmedi'}
                onClick={() => { if (!a.secili) bolumAc(adimBolumu(a, curI)); }}
              >
                <Simge ad={a.hal === 'bitti' ? 'check' : a.simge} boyut="k" />
                <span>{a.baslik}</span>
              </button>
            </li>
          ))}
        </ol>
        <Menu etiket={`${r.title}: diğer`} metin="Diğer" ogeler={diger} />
      </div>
      <Pencere acik={cizimAcik} kapat={() => { cizimYaz(false); }} baslik={`${r.no} çizimleri`} tur="yan">
        <TalepCizimleri talepId={r.id} yazabilir={yazar && r.status !== 'cancelled'} gorunum="satin-alma" />
      </Pencere>
    </>
  );
}
const ISLEM_SIMGESI: Record<string, SimgeAdi> = {
  'req-edit': 'edit', rfq: 'tag', 'approval-form': 'file', 'req-uncancel': 'rotate', 'req-cancel': 'x', 'req-delete': 'trash',
};
const DONUS: Record<string, string> = { dash: "Bugün'e dön", requests: 'Taleplere dön', orders: 'Siparişlere dön' };

const dugmeVerisi = (b: NextBtn): Record<string, string> => (b[3] ? { tab: b[3] } : {});
function calistir(b: NextBtn) {
  if (b[0] === 'tab') { V.tab = b[3] ?? null; render(); return; }
  // 4442: "Tedarikçi ekle" teklif tablosunun ekleme penceresini, "Teklifleri gir" tablonun giriş kipini açar.
  if (b[0] === 'rfq' && tedarikciEkle()) return;
  if (b[0] === 'bulk' && teklifleriGir()) return;
  eylemCalistir(b[0], dugmeVerisi(b));
}

// 3466-3 (H1): başlığın altında yalnız durum rozetleri; talebin bilgileri eşit kutulu bir ızgarada, her kutuda ad, değer ve kısa açıklama.
function Meta({ r }: { r: PurchaseRequest }) {
  const bugun = todayStr();
  return (
    <span className="sa-ekran-meta">
      <Rozet ton={durumTonu(r, bugun)}>{durumEtiketi(r)}</Rozet>
      {r.priority === 'urgent' && <Rozet ton="hata">{PRIO.urgent}</Rozet>}
    </span>
  );
}
const gunMetni = (d: number, ileri: string, geri: string): string => (d === 0 ? 'bugün' : d > 0 ? `${String(d)} ${ileri}` : `${String(-d)} ${geri}`);
function Bilgiler({ r }: { r: PurchaseRequest }) {
  const bugun = todayStr();
  const gelis = gelisGunu(r);
  const acik = ['draft', 'rfq', 'eval', 'approval'].includes(r.status);
  const tutar = basliktakiTutar(r);
  const nq = (r.quotes ?? []).length, nr = (r.rfqs ?? []).length;
  const bu = r.department ? budgetUse(r.department, bugun.slice(0, 4)) : null;
  const grup = grupMetni(r);
  const kutular: { ad: string; simge: SimgeAdi; deger: string; alt?: string }[] = [];
  if (gelis) kutular.push({ ad: 'Talep tarihi', simge: 'clock', deger: fmtDate(gelis), alt: gunMetni(dayDiff(gelis, bugun), 'gün önce', 'gün sonra') });
  if (r.needDate) kutular.push({ ad: 'İstenen termin', simge: 'calendar', deger: fmtDate(r.needDate), ...(acik ? { alt: gunMetni(dayDiff(bugun, r.needDate), 'gün var', 'gün geçti') } : {}) });
  if (r.requester || r.department) kutular.push({ ad: 'Talep eden', simge: 'user', deger: r.requester || r.department, ...(r.requester && r.department ? { alt: r.department } : {}) });
  if (r.uretimEmriNo) kutular.push({ ad: 'Üretim emri', simge: 'route', deger: r.uretimEmriNo });
  kutular.push({ ad: 'Teklif ve tutar', simge: 'lira', deger: `${String(nq)} teklif${nr ? ` / ${String(nr)} istendi` : ''}`, ...(tutar ? { alt: `${TUTAR_ETIKETI[tutar.tur]} ${money(tutar.tl, 'TRY', 0).replace(/ /g, '\u00a0')}` } : {}) });
  if (bu?.budget) kutular.push({ ad: `${r.department} bütçesi`, simge: 'chart', deger: pct((bu.used / bu.budget) * 100) });
  if (grup) kutular.push({ ad: 'Grup', simge: 'layers', deger: grup });
  return (
    <dl className="sa-ekran-bilgi" aria-label="Talebin bilgileri">
      {kutular.map((k) => (
        <div key={k.ad} className={k.ad === 'İstenen termin' && gecikmisMi(r, bugun) ? 'sa-ekran-bilgi-gec' : undefined}>
          <dt><Simge ad={k.simge} boyut="k" />{k.ad}</dt>
          <dd className="sa-ekran-bilgi-deger">{k.deger}</dd>
          {k.alt && <dd className="sa-ekran-bilgi-alt">{k.alt}</dd>}
        </div>
      ))}
    </dl>
  );
}

// 2414 a: birleşik talepte kaynaklar ve "Ayır"; kaynak talepte birleşik talebe işaret. Ayırma teklif ve karar yokken sunucuda da açıktır.
function BirlesikSerit({ r, yazar }: { r: PurchaseRequest; yazar: boolean }) {
  const [onayAcik, onayYaz] = useState(false);
  const [sunuluyor, sunuluyorYaz] = useState(false);
  const kaynaklar = r.kaynaklar ?? [];
  if (kaynaklar.length === 0) {
    return r.birlesme ? <p className="sa-ekran-adim-ozet" role="status">Bu talep {r.birlesme.no} talebine birleştirildi; değişiklik birleşik talepte yapılır.</p> : null;
  }
  const neden = ayirmaNedeni(r);
  const ayir = () => {
    sunuluyorYaz(true);
    void backend.talepAyir(r.id).then((tamam) => {
      sunuluyorYaz(false);
      onayYaz(false);
      if (tamam) toast(`${r.no} ayrıldı; kaynak talepler kalemleriyle geri döndü.`);
    });
  };
  return (
    <div className="sa-ekran-birlesik" role="region" aria-label="Birleşik talep">
      <Simge ad="layers" />
      <span className="sa-ekran-govde">
        <b>Birleşik talep {r.no} <Rozet ton={durumTonu(r, todayStr())}>{durumEtiketi(r)}</Rozet></b>
        <small>Kaynak talepler: {kaynaklar.map((k) => k.no).join(', ')}</small>
        {neden !== null && yazar && <small id="sa-ayir-neden">{neden}</small>}
      </span>
      {yazar && (
        <Dugme simge="rotate" disabled={neden !== null} {...(neden !== null ? { title: neden, 'aria-describedby': 'sa-ayir-neden' } : {})} onClick={() => { onayYaz(true); }}>Ayır</Dugme>
      )}
      <OnayPenceresi acik={onayAcik} baslik={`${r.no} ayrılsın mı`} onayMetni="Ayır" tehlikeli yukleniyor={sunuluyor} onayla={ayir} vazgec={() => { onayYaz(false); }}>
        <p>Bütün kaynak talepler ({kaynaklar.map((k) => k.no).join(', ')}) kalemleriyle geri döner; {r.no} iptal edilir.</p>
      </OnayPenceresi>
    </div>
  );
}

// K2 (4373): ilk çizimde şerit üste kaydırılır, ama altındaki adım gövdesi sonra çizilir; o an sayfa kısa olduğundan kaydırma sayfa
// sonunda durur ve şerit üste varamaz. Kullanıcı kaydırana ya da bir şeye dokunana kadar kökün içeriği her büyüdüğünde yeniden kaydırılır.
const KULLANICI_OLAYLARI = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
function seridiUsteTut(serit: HTMLElement | null): (() => void) | undefined {
  if (!serit) return undefined;
  const kaydir = () => { serit.scrollIntoView?.({ block: 'start' }); };
  kaydir();
  const kok = serit.closest('.sa-kok');
  if (!kok || typeof ResizeObserver === 'undefined') return undefined;
  const izle = new ResizeObserver(kaydir);
  for (const c of kok.children) izle.observe(c);
  const birak = () => {
    izle.disconnect();
    for (const o of KULLANICI_OLAYLARI) window.removeEventListener(o, birak, true);
  };
  for (const o of KULLANICI_OLAYLARI) window.addEventListener(o, birak, { capture: true, passive: true });
  return birak;
}

export function TalepAyrinti() {
  // 3442-2: yazan çizim ekler (Diğer > Çizimler). Kanca erken dönüşten önce.
  const yazar = (useOturum().data?.islemler ?? []).includes('satin-alma.yaz');
  const r = V.id ? S.requests[V.id] : undefined;
  // K2: Kalemler adımıyla açılan talepte kalemler ilk ekranda başlar; adım şeridi (üstündeki bilgi, bant ve çizimle) en üste kayar.
  const seritRef = useRef<HTMLDivElement>(null);
  const acilanId = useRef<string | null>(null);
  const birak = useRef<(() => void) | undefined>(undefined);
  const kalemlerAcik = r !== undefined && talepBolumu(r) === 'items';
  useEffect(() => {
    if (!r || acilanId.current === r.id) return;
    acilanId.current = r.id;
    birak.current?.();
    birak.current = kalemlerAcik ? seridiUsteTut(seritRef.current) : undefined;
  });
  useEffect(() => () => { birak.current?.(); birak.current = undefined; acilanId.current = null; }, []);
  const donus = DONUS[AYRINTI.donus] ?? 'Taleplere dön';
  const geri = (
    <div className="sa-ekran-geri">
      <Dugme tur="ikincil" simge="chev-left" onClick={() => { if (AYRINTI.geri) AYRINTI.geri(); else go(AYRINTI.donus); }} data-sa-geri="">{donus}</Dugme>
      {r && <span className="sa-ekran-kimlik-no">{r.no}</span>}
    </div>
  );
  if (!r) return <div className="sa-ekran">{geri}<DurumKutusu durum="bos" mesaj="Talep bulunamadı; silinmiş olabilir." /></div>;

  const sec = talepBolumu(r);
  // 4442: Teklif adımı (eski Teklif al ve Teklifler bölümleri) tek teklif tablosudur; Teklifler sayfasıyla aynı gövde.
  const teklifAdimi = sec === 'rfq' || sec === 'quotes';
  const curI = adimSirasi(r);
  const n = nextStep(r);
  // Açık adıma götüren düğme tekrar çizilmez (eski "Şimdi yapılacak" bandının kuralı).
  const dugmeler = n.b.filter(([act, , , t]) => !(act === 'tab' && (t === sec || (t === 'decision' && KARAR_SONRASI.includes(sec)))));
  const ana = dugmeler.find((b) => b[2]) ?? null;
  const diger = dugmeler.filter((b) => b !== ana);
  const kim = kimde(r);
  const bilgi = adimBilgisi(r);
  const eylemler: MenuOgesi[] = [
    ...diger.map((b): MenuOgesi => ({ anahtar: `n-${b[0]}-${b[3] ?? ''}`, baslik: b[1], simge: 'next', sec: () => { calistir(b); } })),
    ...talepIslemleri(r).map(([act, baslik, tehlike]): MenuOgesi => ({
      anahtar: act, baslik, simge: ISLEM_SIMGESI[act] ?? 'more', sec: () => { eylemCalistir(act); }, ...(tehlike ? { ton: 'tehlike' as const } : {}),
    })),
  ];
  // Ana düğme ve menü "Şimdi yapılacak" bandında (3466-b b); iptal talepte bant yok, menü başlıkta kalır.
  const bant = r.status !== 'cancelled';
  return (
    <div className="sa-ekran sa-ekran-ayrinti sa-ekran-talep-ayrinti">
      <KimlikSeridi r={r} adim={BOLUM_ADI[sec] ?? ''} baslik=".sa-ekran-ayrinti .tc-sbaslik" />
      {geri}
      <SayfaBasligi
        baslik={r.title}
        simge="tag"
        alt={<Meta r={r} />}
        {...(bant ? {} : { eylemler, ...(ana ? { birincil: { etiket: ana[1], yap: () => { calistir(ana); } } } : {}) })}
      />
      <Bilgiler r={r} />
      <BirlesikSerit r={r} yazar={yazar} />
      {sec !== 'items' && <MalzemeSeridi r={r} />}
      {bant && (
        <div className={`sa-ekran-simdi${n.cls ? ` sa-ekran-simdi-${n.cls}` : ''}`} role="status">
          <Simge ad={n.cls === 'bad' ? 'alert' : n.cls === 'done' ? 'check' : 'flag'} />
          <span className="sa-ekran-govde">
            <b>{n.cls === 'done' ? n.t : `Şimdi yapılacak: ${n.t}`}</b>
            <small>{[n.s, kim ? `Bekleyen: ${kim}.` : ''].filter(Boolean).join(' ')}</small>
          </span>
          {(ana || eylemler.length > 0) && (
            <span className="sa-ekran-simdi-eylem">
              {ana && <Dugme tur="birincil" onClick={() => { calistir(ana); }}>{ana[1]}</Dugme>}
              {eylemler.length > 0 && <Menu etiket={`${r.title}: diğer işlemler`} ogeler={eylemler} ipucu="Diğer işlemler" />}
            </span>
          )}
        </div>
      )}
      <AdimSeridi r={r} sec={sec} curI={curI} sunulan={n.b.flatMap((b) => (b[0] === 'tab' && b[3] ? [b[3]] : []))} yazar={yazar} kap={seritRef} />
      {teklifAdimi ? <TeklifToplamaGovdesi key={r.id} r={r} /> : sec === 'log' ? <p className="sa-ekran-adim-ozet">Geçmiş</p> : bilgi[sec] && <p className="sa-ekran-adim-ozet">{BOLUM_ADI[sec]}: {bilgi[sec]}</p>}
    </div>
  );
}
