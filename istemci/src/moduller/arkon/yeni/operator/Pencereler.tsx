import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { CokSatir, Dugme, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import { onerileriSuz } from '../../../../../../arkon/web/src/app/neden-kaynagi.ts';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import type { HataliGovdesi, HataliLotSecimi, HataliSayilmayanSorusu, SikNedenlerCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hurdaNedeniYokIletisi } from '../../../../../../arkon/web/src/data/hurda-nedeni.ts';
import { tmiEmirId, type TmiPaketi } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { sure } from '../cekirdek/bicim.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import type { DurusNedeni } from '../cekirdek/ayarlar.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import type { ScrapReason } from '../cekirdek/tipler.ts';
import { yerel } from '../cekirdek/yerel.ts';
import { useSimdi } from '../veri/baglam.ts';
import { Cubuk } from '../hazirlik/index.tsx';
import type { NumuneIstegi } from '../kalite/index.tsx';
import { CAGRI_ASAMALARI, CAGRI_ILETISI_HALLERI, HIZLI_YANITLAR, cagriTonu, type HizliYanit, simgeSec, tonDurumu, type VardiyaOzeti, yuzde as oranYaz } from './kurallar.ts';
import type { IsHazirligi } from './operator-hazirligi.ts';
import { sikNedenleriAyir } from './sik-nedenler.ts';
import { durusGorunumu, durusGruplari, type DurusGrubu } from './durus-gorunumu.ts';
import './durus-nedeni.css';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { TmiAdim } from '../veri/depo.ts';
import type { Cagri, CagriIletisi, Is } from './tipler.ts';
import { DUZELT_KILIDI_MS, useTusKilidi } from './tus-kilidi.ts';

// Operatör ekranının pencereleri (operator-parcalar.ts ScrapOv, ReasonOv, CallOv, CallTrackOv, NextPrepOv, ShiftOv).

const saatSaniye = (t: number) => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const saatDakika = (t: number) => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

/* ── hurda nedeni: dokununca kaydedilir; son seçilen işaretlidir ── */
export function HurdaPenceresi({ nedenler, kapat, sec }: { nedenler: readonly ScrapReason[]; kapat: () => void; sec: (kod: string) => void }) {
  const son = yerel.oku<string>('lastScrap');
  const L = nedenler.filter((r) => r.active !== false);
  const bos = hurdaNedeniYokIletisi(L);
  return (
    <Pencere acik kapat={kapat} baslik="Hurda nedeni?" alt={<Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>}>
      <p className="tc-ay1-soluk">Hurda +1 · dokun, kaydedilsin. Nedenler raporda hurda analizine gider.</p>
      {bos ? <p className="tc-ay1-soluk">{bos}</p> : null}
      <div className="tc-ay1-nedenler">
        {L.map((r) => (
          <button key={r.code} type="button" className="tc-ay1-neden" data-durum="durdu" data-onerilen={r.code === son || undefined} onClick={() => { yerel.yaz('lastScrap', r.code); sec(r.code); }}>
            <span className="tc-ay1-neden-simge"><Simge ad="trash" /></span><b>{r.l}</b><code>{r.code === son ? 'son seçilen' : r.code}</code>
          </button>
        ))}
      </div>
    </Pencere>
  );
}

// sayilmayanNedeni: önceki operasyonda sayılmamış parça ayrılırken sunucunun sorduğu neden (4988).
export interface HataliGirdisi { kod: string; adet: number; aciklama: string | null; lotId?: number; saglamdan?: boolean; sayilmayanNedeni?: string }

// 1034: TMI işinde "Hatalı" parçayı kaliteye ayırır; iş emri paketinde adım paketin `tmi.isEmriId` alanıdır (bölünmüş adımın payı
// tmi-ie-<n>-p<no> da dahil; 4018), alanı olmayan eski pakette kimlikten (tmi-ie-<n>) okunur. Emir paketinde adımı TMI seçer (çalışan
// adım). TMI'den gelmeyen işte istek yoktur (eski hurda sayımı kalır).
const paketAdimi = (pkg: TmiPaketi | null | undefined): number | null => {
  const alan: unknown = pkg?.tmi && typeof pkg.tmi === 'object' ? (pkg.tmi as { isEmriId?: unknown }).isEmriId : undefined;
  if (typeof alan === 'number' && Number.isSafeInteger(alan) && alan > 0) return alan;
  const m = typeof pkg?.id === 'string' ? /^tmi-ie-([1-9]\d*)$/.exec(pkg.id) : null;
  return m ? Number(m[1]) : null;
};
// 4019: bölünmüş adımın payında payın numarası (`tmi.parca.no`); sunucu kaydı payın makinesine yazar. Bölünmemiş pakette yoktur.
const paketPayi = (pkg: TmiPaketi | null | undefined): number | null => {
  const parca: unknown = pkg?.tmi && typeof pkg.tmi === 'object' ? (pkg.tmi as { parca?: unknown }).parca : undefined;
  const no: unknown = parca && typeof parca === 'object' ? (parca as { no?: unknown }).no : undefined;
  return typeof no === 'number' && Number.isSafeInteger(no) && no > 0 ? no : null;
};
export function hataliIstegi(pkg: TmiPaketi | null | undefined, g: HataliGirdisi): { emirId: number; govde: HataliGovdesi } | null {
  const emirId = tmiEmirId(pkg);
  if (emirId === null || !Number.isSafeInteger(g.adet) || g.adet < 1) return null;
  const isEmriId = paketAdimi(pkg);
  const payNo = isEmriId === null ? null : paketPayi(pkg);
  const aciklama = g.aciklama?.trim() || null;
  return {
    emirId,
    govde: {
      ...(isEmriId !== null && Number.isSafeInteger(isEmriId) ? { isEmriId } : {}), ...(payNo === null ? {} : { payNo }), hurdaNedeniKodu: g.kod, adet: g.adet, aciklama, ...(g.saglamdan === true ? { saglamdan: true } : {}),
      ...(g.sayilmayanNedeni === undefined ? {} : { sayilmayanNedeni: g.sayilmayanNedeni }),
    },
  };
}

// 4637 D6b (Hatalı −1): son hatalı kaydının adresi emir ve adımdır; adımı paketten bilinmeyen emir paketinde tuş kapalı kalır.
export function hataliIptalYeri(pkg: TmiPaketi | null | undefined): { emirId: number; isEmriId: number } | null {
  const emirId = tmiEmirId(pkg);
  const isEmriId = paketAdimi(pkg);
  return emirId === null || isEmriId === null ? null : { emirId, isEmriId };
}

/* ── hatalı parça (1034): operatör yalnız nedeni ve adedi seçer; rework, hurda ya da red kararını kalite verir ── */
// enCok: adımda henüz sayılmamış adet (TMI üst sınırı); bilinmiyorsa null, ekran sınır koymaz, sunucu denetler.
// 4694: lotu belli olmayan hatalı girişte sunucunun döndürdüğü adaylar; başka hatada null (ileti olduğu gibi yazılır).
export function hataliLotSecimi(h: unknown): HataliLotSecimi['lotlar'] | null {
  const a = h instanceof ApiHatasi ? h.govde.ayrinti as Partial<HataliLotSecimi> | null | undefined : null;
  return a?.neden === 'lot-secilmeli' && Array.isArray(a.lotlar) ? a.lotlar : null;
}

export function hataliSayilmayanSorusu(h: unknown): HataliSayilmayanSorusu | null {
  const a = h instanceof ApiHatasi ? h.govde.ayrinti as Partial<HataliSayilmayanSorusu> | null | undefined : null;
  return a?.neden === 'onceki-operasyonda-sayilmadi' && typeof a.adet === 'number' && typeof a.opNo === 'number' ? a as HataliSayilmayanSorusu : null;
}

function DigerNedenler({ adet, acikBasla = false, children }: { adet: number; acikBasla?: boolean; children: ReactNode }) {
  const [acik, acikYaz] = useState(acikBasla);
  return (
    <>
      <Dugme tur="ikincil" simge={acik ? 'minus' : 'plus'} aria-expanded={acik} onClick={() => acikYaz(!acik)}>{`Diğer nedenler (${String(adet)})`}</Dugme>
      {acik ? children : null}
    </>
  );
}

// İyi sayılmış parça hatalı çıktı (4870): ayrılırken iyi sayısından da düşer. engel doluysa seçenek kapalıdır ve nedeni yazar.
export interface SayilmisParca { iyi: number; engel: string | null }

export function HataliPenceresi({ nedenler, sayim = null, yukleniyor, kapat, kaydet, enCok = null, lotlar = null, ilk, sayilmis = null, olcu = null }: {
  // olcu: sınır dışı ölçünün metni; not olarak hazır gelir.
  sayim?: SikNedenlerCevabi['hatali'] | null; sayilmis?: SayilmisParca | null; olcu?: string | null;
  // ilk: lot sorusu pencere kapalıyken geldiyse girilmiş neden, adet ve not.
  lotlar?: HataliLotSecimi['lotlar'] | null; ilk?: HataliGirdisi | undefined; nedenler: readonly ScrapReason[]; yukleniyor: boolean; kapat: () => void; kaydet: (g: HataliGirdisi) => void; enCok?: number | null;
}) {
  const son = yerel.oku<string>('lastScrap');
  const L = nedenler.filter((r) => r.active !== false);
  const bos = hurdaNedeniYokIletisi(L);
  // Son seçilen neden bu parçanın nedeni olmayabilir: işaretlenir, önseçilmez.
  const [kod, kodYaz] = useState<string | null>(ilk?.kod ?? null);
  // Sayım açılıştakidir: sonradan gelen okuma, dokunulacak nedenin yerini değiştirmesin.
  const [acilisSayimi] = useState(sayim);
  const bolum = sikNedenleriAyir(L, acilisSayimi);
  const [adetMetni, adetYaz] = useState(String(ilk?.adet ?? 1));
  const [not, notYaz] = useState(ilk?.aciklama ?? olcu ?? '');
  // Pencere açıkken ölçüm geri alınırsa ölçüden gelen not da kalkar; kişinin yazdığı not kalır.
  const [notOlcusu, notOlcusuYaz] = useState(olcu);
  if (notOlcusu !== olcu) { notOlcusuYaz(olcu); if (not === notOlcusu) notYaz(olcu ?? ''); }
  const [lotId, lotYaz] = useState<number | null>(null);
  // Neden listesi uzun: lot sorusu altında, ekran dışında kalıyordu.
  const lotSorusu = useRef<HTMLDivElement>(null);
  useEffect(() => { if (lotlar !== null) lotSorusu.current?.scrollIntoView?.({ block: 'start' }); }, [lotlar]);
  const adet = /^\s*\d+\s*$/.test(adetMetni) ? Number(adetMetni) : Number.NaN;
  const adetBicimsiz = !Number.isSafeInteger(adet) || adet < 1;
  // Sayılmamış parça kalmadıysa hatalı çıkan sayılmış olandır; ikisi de varsa operatör seçer.
  const sayilmisAcik = sayilmis !== null && sayilmis.iyi > 0 && sayilmis.engel === null;
  const [secim, secimYaz] = useState<boolean | null>(ilk ? ilk.saglamdan === true : null);
  const saglamdan = sayilmisAcik && (secim ?? enCok === 0);
  const sinir = saglamdan ? sayilmis.iyi : enCok;
  const adetFazla = !adetBicimsiz && sinir !== null && adet > sinir;
  const adetGecersiz = adetBicimsiz || adetFazla;
  const lotYetmez = (l: HataliLotSecimi['lotlar'][number]): boolean => l.kalan !== null && !adetBicimsiz && adet > l.kalan;
  const secilenLot = lotlar?.find((l) => l.id === lotId && !lotYetmez(l)) ?? null;
  const lotEksik = lotlar !== null && secilenLot === null;
  const gonder = () => {
    if (kod === null || adetGecersiz || lotEksik || yukleniyor) return;
    yerel.yaz('lastScrap', kod);
    kaydet({ kod, adet, aciklama: not.trim() || null, ...(secilenLot === null ? {} : { lotId: secilenLot.id }), ...(saglamdan ? { saglamdan: true } : {}) });
  };
  const karo = (r: ScrapReason) => (
    <button key={r.code} type="button" role="radio" aria-checked={kod === r.code} className="tc-ay1-neden" data-durum="durdu"
      data-onerilen={kod === r.code || undefined} onClick={() => kodYaz(r.code)}>
      <span className="tc-ay1-neden-simge"><Simge ad="alert" /></span><b>{r.l}</b><code>{r.code === son ? 'son seçilen' : r.code}</code>
    </button>
  );
  return (
    <Pencere
      acik kapat={kapat} baslik="Hatalı parça"
      alt={<>
        <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
        <Dugme simge="alert" disabled={kod === null || adetGecersiz || lotEksik || yukleniyor} onClick={gonder}>Kaliteye ayır</Dugme>
      </>}
    >
      <p className="tc-ay1-soluk">Parça işten ayrılır ve kalite istasyonuna gider; rework, hurda ya da red kararını kalite verir.</p>
      {olcu === null ? null : <p className="tc-ay1-sinir-disi"><span className="tc-ay1-ust-yazi">Sınır dışı ölçü</span> <b className="tc-ay1-mono">{olcu}</b></p>}
      {/* Seçim iyi sayısını değiştirir: uzun neden listesinin altında ekran dışında kalmasın. */}
      {sayilmis === null || sayilmis.iyi <= 0 ? null : (
        <div className="tc-ay1-nedenler tc-ay1-nedenler-kucuk tc-ay1-lotlar" role="radiogroup" aria-label="Parça sayıldı mı?">
          {([[false, 'Henüz sayılmadı', enCok === null ? 'İyi sayısı değişmez' : `Sayılmamış ${String(enCok)} adet`], [true, 'İyi sayılmıştı', sayilmis.engel ?? `İyi ${String(sayilmis.iyi)}, sayıdan düşer`]] as const).map(([s, ad, alt]) => (
            <button key={ad} type="button" role="radio" aria-checked={saglamdan === s} className="tc-ay1-neden" data-durum={s && saglamdan ? 'durdu' : undefined}
              disabled={s && !sayilmisAcik} onClick={() => secimYaz(s)}>
              <span className="tc-ay1-neden-simge"><Simge ad={saglamdan === s ? 'check' : s ? 'minus' : 'plus'} boyut="k" /></span><span className="tc-ay1-neden-yazi"><b>{ad}</b><code>{alt}</code></span>
            </button>
          ))}
        </div>
      )}
      {bos ? <p className="tc-ay1-soluk">{bos}</p> : null}
      <div role="radiogroup" aria-label="Hata nedeni" className="tc-ay1-neden-grubu">
        {bolum === null ? <div className="tc-ay1-nedenler">{L.map(karo)}</div> : (
          <>
            <span className="tc-ay1-ust-yazi">Bu istasyonda sık seçilen</span>
            <div className="tc-ay1-nedenler">{bolum.sik.map(karo)}</div>
            <DigerNedenler adet={bolum.diger.length} acikBasla={bolum.diger.some((r) => r.code === kod)}>
              <div className="tc-ay1-nedenler">{bolum.diger.map(karo)}</div>
            </DigerNedenler>
          </>
        )}
      </div>
      <div className="tc-ay1-toplu-satir">
        <label className="tc-ay1-toplu-alan" data-tur="hurda">
          <span className="tc-ay1-ust-yazi">Adet</span>
          <input className="tc-ay1-mono" inputMode="numeric" pattern="[0-9]*" value={adetMetni} aria-label="Hatalı adet"
            {...(sinir === null ? {} : { max: sinir })}
            onChange={(e) => adetYaz(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') gonder(); }} />
        </label>
      </div>
      {adetBicimsiz ? <small className="tc-ay1-hata">Adet tam sayı ve en az 1 olmalı.</small> : null}
      {adetFazla ? <small className="tc-ay1-hata">{saglamdan ? `İyi sayılmış ${String(sinir)} adet var; hatalı adet bunu aşamaz.` : `Bu adımda sayılmamış ${String(sinir)} adet var; hatalı adet bunu aşamaz.`}</small> : null}
      {lotlar === null ? null : (
        <>
          <div role="alert" ref={lotSorusu}>
            <span className="tc-ay1-ust-yazi">Hatalı parça hangi lottan?</span>
            <p>Bu işte birden çok lot var; parçanın üstündeki etikete bakın.</p>
          </div>
          <div className="tc-ay1-nedenler tc-ay1-lotlar" role="radiogroup" aria-label="Hatalı parçanın lotu">
            {lotlar.map((l) => (
              <button key={l.id} type="button" role="radio" aria-checked={secilenLot?.id === l.id} className="tc-ay1-neden" data-durum={secilenLot?.id === l.id ? 'durdu' : undefined}
                disabled={lotYetmez(l)} onClick={() => lotYaz(l.id)}>
                <span className="tc-ay1-neden-simge"><Simge ad={secilenLot?.id === l.id ? 'check' : 'tag'} /></span><b className="tc-ay1-mono">{l.lotNo}</b>
                <code>{l.kalan === null ? 'adedi bilinmiyor' : lotYetmez(l) ? `yalnız ${String(l.kalan)} adet` : `${String(l.kalan)} adet`}</code>
              </button>
            ))}
          </div>
        </>
      )}
      <CokSatir etiket="Not" value={not} maxLength={300} onChange={(e) => notYaz(e.target.value)} />
    </Pencere>
  );
}

/* ── duruş nedeni: dokununca kaydedilir (yanlış dokunuş bildirimden geri alınır); bütün nedenler tek sayfada, sığmazsa önce gruplar ── */
export const NEDEN_KILIDI_MS = 500;
// "Bekleme(Kalite" gibi boşluksuz yazılmış ad dar karoda taşar: ayraçtan önce bölünebilir, ad değişmez.
const araliBol = (ad: string): string => ad.replace(/(\S)\(/g, '$1\u200B(');

// Bütün nedenler tek sayfaya sığmıyorsa (telefon, büyük yazı, sonradan eklenen nedenler) sayfa gruplara döner; hiçbir halde kaydırma istemez.
function useSigar(anahtar: string): readonly [RefObject<HTMLDivElement>, boolean] {
  const kutu = useRef<HTMLDivElement>(null);
  const [sigar, sigarYaz] = useState(true);
  // Ölçüm hep "hepsi" düzeninde yapılır: pencere büyüyünce sayfa gruplardan geri dönebilsin.
  const [deneme, denemeYaz] = useState(0);
  useLayoutEffect(() => {
    const el = kutu.current;
    if (el) sigarYaz(el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1);
  }, [anahtar, deneme]);
  useEffect(() => {
    const yeniden = () => { sigarYaz(true); denemeYaz((n) => n + 1); };
    window.addEventListener('resize', yeniden);
    return () => { window.removeEventListener('resize', yeniden); };
  }, []);
  return [kutu, sigar];
}

export function DurusPenceresi({ istasyon, nedenler, sayim = null, oneriler, otomatikCagri, isHali = '', kapat, kaydet }: {
  istasyon: string; nedenler: readonly DurusNedeni[]; sayim?: SikNedenlerCevabi['durus'] | null;
  // Ekrandaki iş ve durumu; pencere açıkken değişirse kaydet bunu bilir, duruş başka işe yazılmaz.
  isHali?: string; oneriler: readonly { code: string; why: string }[]; otomatikCagri: boolean;
  kapat: () => void; kaydet: (r: DurusNedeni, isDegisti: boolean) => void;
}) {
  const [acilisHali] = useState(isHali);
  // Durdur tek dokunuştur: hızlı ikinci dokunuş sayfanın altına gelen nedeni seçmesin. Grup değişince de yeni nedenler parmağın altına gelir.
  const [hazir, hazirYaz] = useState(false);
  const [grup, grupYaz] = useState<DurusGrubu | null>(null);
  useEffect(() => { hazirYaz(false); const z = setTimeout(() => { hazirYaz(true); }, NEDEN_KILIDI_MS); return () => { clearTimeout(z); }; }, [grup]);
  const [acilisSayimi] = useState(sayim);
  const one = onerileriSuz(oneriler, nedenler).filter((s, i, a) => a.findIndex((x) => x.code === s.code) === i).slice(0, 3);
  const sik = sikNedenleriAyir(nedenler, acilisSayimi)?.sik ?? [];
  // Önce duruma göre önerilen, sonra bu istasyonda sık seçilen; en çok dört.
  const ust = [...one.map((s) => nedenler.find((r) => r.code === s.code)), ...sik].filter((r, i, a): r is DurusNedeni => r !== undefined && a.indexOf(r) === i).slice(0, 4);
  const gruplar = durusGruplari(nedenler);
  const [kutu, sigar] = useSigar(gruplar.map((x) => x.nedenler.length).join());
  const karo = (r: DurusNedeni, buyuk = false) => {
    const { simge, isaret } = durusGorunumu(r.code, r.i);
    const oneri = one.find((s) => s.code === r.code)?.why;
    const ekip = r.team && otomatikCagri ? CAGRI_EKIPLERI.find((c) => c.k === r.team) : null;
    const ek = oneri ?? (ekip ? `${ekip.l} ${r.after ? `${r.after} dk sonra` : 'hemen'} çağrılır` : null);
    return (
      <button key={r.code} type="button" className="tc-dn-karo" data-buyuk={buyuk || undefined} data-onerilen={oneri ? true : undefined} data-sik={sik.includes(r) || undefined}
        data-kilitli={hazir ? undefined : ''} aria-disabled={hazir ? undefined : true} onClick={() => { if (hazir) kaydet(r, acilisHali !== isHali); }}>
        <span className="tc-dn-simge" aria-hidden="true"><Simge ad={simge} boyut="b" />{isaret ? <i data-isaret={isaret}><Simge ad={isaret} boyut="k" /></i> : null}</span>
        <span className="tc-dn-yazi"><b>{araliBol(r.l)}</b>{ek ? <small>{ek}</small> : null}</span>
      </button>
    );
  };
  const acikGrup = gruplar.find((x) => x.id === grup) ?? null;
  const grupBasligi = (x: { ad: string; simge: SimgeAdi }) => <span className="tc-dn-grup-adi"><Simge ad={x.simge} boyut="k" />{x.ad}</span>;
  return (
    <Pencere acik kapat={kapat} baslik={acikGrup ? `Neden durdu? · ${acikGrup.ad}` : 'Neden durdu?'} tur="tam"
      alt={acikGrup ? <><Dugme tur="ikincil" simge="back" onClick={() => grupYaz(null)}>Gruplar</Dugme><Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme></> : undefined}>
      <div className="tc-dn" ref={kutu} data-duzen={acikGrup ? 'grup' : sigar ? 'hepsi' : 'gruplar'} aria-label={`Duruş nedeni, ${istasyon}`} role="group">
        {acikGrup ? <div className="tc-dn-karolar">{acikGrup.nedenler.map((r) => karo(r, true))}</div>
          : sigar ? gruplar.map((x) => <div key={x.id} className="tc-dn-grup" role="group" aria-label={x.ad}>{grupBasligi(x)}<div>{x.nedenler.map((r) => karo(r))}</div></div>)
            : <>
              {ust.length > 0 ? <div className="tc-dn-ust" role="group" aria-label="Sık seçilen">{ust.map((r) => karo(r))}</div> : null}
              <div className="tc-dn-gruplar" role="group" aria-label="Gruplar">
                {gruplar.map((x) => (
                  <button key={x.id} type="button" className="tc-dn-grup-tusu" aria-label={`${x.ad}, ${String(x.nedenler.length)} neden`} onClick={() => { if (hazir) grupYaz(x.id); }}>
                    <span className="tc-dn-simge" aria-hidden="true"><Simge ad={x.simge} boyut="b" /></span><b>{x.ad}</b><small>{String(x.nedenler.length)}</small>
                  </button>
                ))}
              </div>
            </>}
      </div>
    </Pencere>
  );
}
/* ── Andon çağrısı ── */
// Süren çağrısı olan birim yeniden çağrılmaz: satırı aşamasını yazar, dokununca takibi açar.
export function CagriPenceresi({ kapat, cagir, acik, takip }: {
  kapat: () => void; cagir: (k: (typeof CAGRI_EKIPLERI)[number]) => void; acik: readonly Cagri[]; takip: (c: Cagri) => void;
}) {
  return (
    <Pencere acik kapat={kapat} baslik="Kimi çağıralım?">
      <p className="tc-ay1-soluk">Andon çağrısı · çağrı ilgili ekibin ekranına ve telefonuna düşer.</p>
      <div className="tc-ay1-nedenler">
        {CAGRI_EKIPLERI.map((c) => {
          const suren = acik.find((x) => x.k === c.k);
          return (
            <button key={c.k} type="button" className="tc-ay1-neden" data-durum={tonDurumu(cagriTonu(c.k))} data-suren={suren ? '' : undefined} onClick={() => (suren ? takip(suren) : cagir(c))}>
              <span className="tc-ay1-neden-simge"><Simge ad={c.simge} /></span><b>{c.l}</b>
              <code>{suren ? `${CAGRI_ASAMALARI[suren.stage] ?? ''} · ${saatDakika(suren.t0)}` : `${c.d} · ~${String(c.eta)} dk`}</code>
            </button>
          );
        })}
      </div>
    </Pencere>
  );
}

export function CagriTakibi({ cagri, kapat, yanitla, yeniden, bitir, baska }: {
  baska: () => void; cagri: Cagri; kapat: () => void; yanitla: (q: HizliYanit) => void; yeniden: (m: CagriIletisi) => void; bitir: () => void;
}) {
  const simdi = useSimdi(1000);
  return (
    <Pencere acik kapat={kapat} baslik={`${cagri.l}${cagri.who ? ` · ${cagri.who}` : ''}`} alt={<>
      <Dugme tur="ikincil" onClick={kapat}>Küçült</Dugme>
      <Dugme tur="ikincil" simge="help" onClick={baska}>Başka birim çağır</Dugme>
      <Dugme simge="check" onClick={bitir}>Çözüldü · kapat</Dugme>
    </>}>
      <p className="tc-ay1-soluk">Çağrı takibi · {sure((simdi - cagri.t0) / 1000).slice(3)} · {cagri.d}</p>
      <ol className="tc-ay1-asamalar" data-durum={tonDurumu(cagriTonu(cagri.k))}>
        {CAGRI_ASAMALARI.map((s, i) => (
          <li key={s} data-yapildi={i <= cagri.stage || undefined} aria-current={i === cagri.stage ? 'step' : undefined}>
            <span>{i < cagri.stage ? <Simge ad="check" boyut="k" /> : i + 1}</span><b>{s}</b><small>{cagri.times[i] ? saatSaniye(cagri.times[i]!) : '—'}</small>
          </li>
        ))}
      </ol>
      <div className="tc-ay1-sohbet">
        {cagri.msgs.map((m, i) => <div key={i} className="tc-ay1-balon" data-kimden={m.from}><span>{m.text}</span><small role={m.hal ? 'status' : undefined}>{saatDakika(m.at)}{m.hal ? ` · ${CAGRI_ILETISI_HALLERI[m.hal]}` : ''}{m.hal === 'gitmedi' && m.neden ? ` · ${m.neden}` : ''}</small>
          {m.hal === 'gitmedi' ? <Dugme tur="ikincil" onClick={() => yeniden(m)}>Yeniden gönder</Dugme> : null}
        </div>)}
      </div>
      <div className="tc-ay1-hizli">{HIZLI_YANITLAR.map((q) => <Dugme key={q.t} tur="ikincil" onClick={() => yanitla(q)}>{q.t}</Dugme>)}</div>
    </Pencere>
  );
}

/* ── sonraki işe ön hazırlık (4272: liste ve işaretler sunucuda; ön hazırlık talimatları ayrı bölüm, sayaca girmez) ── */
export function SonrakiHazirlik({ is, hazirlik, bagli, ileti, talimatlar, kapat, degistir }: {
  is: Is; hazirlik: IsHazirligi | null; bagli: boolean; ileti: string | null; talimatlar: readonly TmiAdim[] | null;
  kapat: () => void; degistir: (maddeId: number) => void;
}) {
  const [acik, acikYaz] = useState<number | null>(null);
  const onHazirlik = (talimatlar ?? []).filter((t) => t.asama === 'on_hazirlik');
  const bekleyen = hazirlik?.maddeler.some((m) => m.gonderiliyor) ?? false;
  return (
    <Pencere acik kapat={kapat} baslik={`${is.no} · Sıradaki işe hazırlan`} alt={<Dugme onClick={kapat}>Tamam</Dugme>}>
      <p className="tc-ay1-soluk">Sonraki iş · {is.op} · {is.part}{is.pkg ? ` · Rev ${is.pkg.rev}` : ''}{is.due ? ` · Termin ${tarihMetni(is.due)}` : ''}</p>
      {!bagli && bekleyen ? <p className="tc-ay1-alisma-serit" role="status"><Simge ad="alert" />Bağlantı yok · işaretler bağlantı gelince gönderilir</p> : null}
      {ileti ? <p className="tc-ay1-alisma-serit" role="status"><Simge ad="alert" />{ileti}</p> : null}
      {hazirlik === null ? <p className="tc-ay1-soluk">Hazırlık listesi okunamadı.</p> : hazirlik.y === 0 ? (
        <>
          <span className="tc-ay1-ust-yazi">Operatör hazırlığı</span>
          <p className="tc-ay1-soluk">Bu istasyon türü için hazırlık maddesi tanımlı değil. Yönetici Ayarlar › Üretim › Operatör hazırlığı'ndan ekler.</p>
        </>
      ) : (
        <>
          <div className="tc-ay1-hazirlik-ozet">
            <div><b>Hazırlık {hazirlik.x}/{hazirlik.y}</b><small>Mevcut iş sürerken hazırla; işaretler kaydedilir, başka cihazda da görünür. Başlatmayı durdurmaz.</small></div>
          </div>
          <span className="tc-ay1-ust-yazi">Operatör hazırlığı</span>
          <div className="tc-ay1-hazirlik">
            {hazirlik.maddeler.map((m) => (
              <button key={m.madde.id} type="button" role="checkbox" aria-checked={m.isaretli} aria-busy={m.gonderiliyor || undefined} className="tc-ay1-hazirlik-madde"
                data-gidiyor={m.gonderiliyor || undefined} onClick={() => degistir(m.madde.id)}>
                <span className="tc-ay1-kutu" aria-hidden="true"><Simge ad="check" /></span><Simge ad={simgeSec(m.madde.simge, 'check')} />
                <span><b>{m.madde.ad}</b><small>{[m.madde.aciklama, m.kisi && m.zaman ? `${m.kisi} · ${saatDakika(Date.parse(m.zaman))}` : null, m.gonderiliyor ? 'Gönderiliyor' : null]
                  .filter(Boolean).join(' · ')}</small></span>
              </button>
            ))}
          </div>
        </>
      )}
      {onHazirlik.length > 0 ? (
        <>
          <span className="tc-ay1-ust-yazi">Ön hazırlık talimatları (Proses) · sayaca girmez</span>
          <div className="tc-ay1-hazirlik">
            {onHazirlik.map((t) => (
              <div key={t.id} className="tc-ay1-hazirlik-talimat">
                <button type="button" className="tc-ay1-hazirlik-madde" aria-expanded={acik === t.id} onClick={() => acikYaz(acik === t.id ? null : t.id)}>
                  <Simge ad="file" /><span><b>{t.ad}</b><small>{t.zorunlu ? 'Zorunlu · ' : ''}ön hazırlık</small></span>
                  <span className="tc-ay1-hazirlik-ac">Talimatı aç<Simge ad="chev-right" /></span>
                </button>
                {acik === t.id ? <p className="tc-ay1-soluk">{t.aciklama ?? 'Açıklama yok · ayrıntı iş başlayınca Talimatlar sekmesinde.'}</p> : null}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </Pencere>
  );
}

/* ── vardiya özeti ve devir notu ── */
export function VardiyaPenceresi({ ozet, vardiyaEtiketi, kapat, devret }: {
  ozet: VardiyaOzeti; vardiyaEtiketi: string; kapat: () => void; devret: (not: string) => void;
}) {
  const [not, notYaz] = useState('');
  // Sunucusuz ön izlemede (1190) hatalı parça kaliteye hurda gibi girer; sunucuda oran rapordandır, karar bekleyen girmez (4804).
  // Hatalı sayısı sunucudan okunamadıysa (null) sayı da oran da yazılmaz.
  const kotu = ozet.scrap + (ozet.hatali ?? 0);
  const yerelKalite = ozet.hatali !== null && ozet.good + kotu ? ozet.good / (ozet.good + kotu) : null;
  const kalite = ozet.sunucu === undefined ? yerelKalite : ozet.sunucu.kalite;
  const kotuYazi = ozet.sunucu !== undefined ? `${ozet.sunucu.kayip ?? '—'} hurda ve red${ozet.sunucu.kararBekleyen ? ` · ${ozet.sunucu.kararBekleyen} karar bekliyor` : ''}`
    : ozet.hatali === undefined ? `${ozet.scrap} hurda` : `${ozet.hatali ?? '—'} hatalı${ozet.scrap ? ` · ${ozet.scrap} hurda` : ''}`;
  const yuzde = ozet.goal ? Math.min(100, Math.round(ozet.good / ozet.goal * 100)) : null;
  const olcum = ozet.mOk + ozet.mNok;
  return (
    <Pencere acik kapat={kapat} baslik={ozet.title || 'Vardiya özeti'} alt={<>
      <Dugme tur="ikincil" onClick={kapat}>Kapat</Dugme>
      <Dugme simge="check" onClick={() => devret(not)}>Vardiyayı devret</Dugme>
    </>}>
      <p className="tc-ay1-soluk">{vardiyaEtiketi} · {ozet.machine} · {ozet.headline}</p>
      <div className="tc-ay1-vardiya">
        <div className="tc-ay1-vardiya-kutu tc-ay1-vardiya-buyuk"><span className="tc-ay1-ust-yazi">Üretilen</span><b>{ozet.good.toLocaleString('tr-TR')}</b><small>iyi parça</small></div>
        <div className="tc-ay1-vardiya-kutu"><span className="tc-ay1-ust-yazi">Kalite</span><b>{oranYaz(kalite)}</b><small>{kotuYazi}</small></div>
        <div className="tc-ay1-vardiya-kutu"><span className="tc-ay1-ust-yazi">En iyi çevrim</span><b>{typeof ozet.best === 'number' ? `${ozet.best} sn` : ozet.best}</b><small>standart {ozet.std} sn</small></div>
        <div className="tc-ay1-vardiya-kutu"><span className="tc-ay1-ust-yazi">Ölçüm</span><b>{olcum ? `${ozet.mOk}/${olcum}` : '—'}</b><small>{ozet.mNok ? `${ozet.mNok} red · kaliteye iletildi` : olcum ? 'hepsi uygun' : 'ölçüm yok'}</small></div>
        <div className="tc-ay1-vardiya-kutu"><span className="tc-ay1-ust-yazi">Duruş</span><b>{ozet.stopMin} dk</b><small>{ozet.stops} olay{ozet.topReason ? ` · en çok ${ozet.topReason}` : ''}</small></div>
        <div className="tc-ay1-vardiya-kutu"><span className="tc-ay1-ust-yazi">Çağrı</span><b>{ozet.calls}</b><small>{ozet.calls ? (ozet.callAvg ? `ortalama varış ${ozet.callAvg}` : 'devam ediyor') : 'çağrı yok'}</small></div>
      </div>
      <div className="tc-ay1-ekip">
        <div><span className="tc-ay1-ust-yazi">Ekip hedefi</span><b>{yuzde === null ? '—' : `%${yuzde}`}</b></div>
        {yuzde === null ? null : <Cubuk yuzde={yuzde} ton="run" etiket="Ekip hedefi" />}
        <small className="tc-ay1-soluk">{ozet.hedefsiz ?? 'Bireysel sıralama yok · hücre birlikte değerlendirilir'}</small>
      </div>
      <CokSatir etiket="Sonraki vardiyaya not (isteğe bağlı)" rows={3} value={not} onChange={(e) => notYaz(e.target.value)} />
    </Pencere>
  );
}

/* ── kaliteye numune (A4 NumunePenceresi; operator.ts NumuneOv) ── */
const KaliteNumunesi = lazy(async () => ({ default: (await import('../kalite/index.tsx')).NumunePenceresi }));
export function NumunePenceresi({ istasyon, numune, kapat }: { istasyon: string; numune: NumuneIstegi; kapat: () => void }) {
  return <Suspense fallback={null}><KaliteNumunesi st={istasyon} numune={numune} kapat={kapat} /></Suspense>;
}

// 684: başka işe geçerken çalışan iş kendiliğinden durmaz, operatöre sorulur. Devam ederse istasyonda birden çok iş açık
// kalır; sayaç ve eylemler ekrandaki işe gider. 4649 2a: durdurursa neden hazır "İş değişimi"dir (duraklatma yok).
export function GecisPenceresi({ calisanlar, hedef, baslat = false, kapat, devam, durdur }: {
  calisanlar: readonly string[]; hedef: string;
  // Listeden Başlat: seçim yalnız hatırlanır, çalışan iş yeni iş başlarken durur.
  baslat?: boolean; kapat: () => void; devam: () => void; durdur: () => void;
}) {
  // Karttaki Başlat'a hızlı ikinci dokunuş bu pencerenin düğmesine düşmesin, dışına düşüp pencereyi de kapatmasın.
  const kilitli = useTusKilidi('gecis', DUZELT_KILIDI_MS, baslat);
  const bas = (f: () => void) => ({ 'data-kilitli': kilitli || undefined, 'aria-disabled': kilitli || undefined, onClick: () => { if (!kilitli) f(); } });
  return (
    <Pencere
      acik kapat={() => { if (!kilitli) kapat(); }} baslik="Çalışan iş ne olsun?"
      alt={(
        <>
          <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="ikincil" simge="stop" {...bas(durdur)}>{baslat ? 'Durdur ve başlat' : 'Durdur ve geç'}</Dugme>
          <Dugme simge="play" {...bas(devam)}>{baslat ? 'Çalışsın, başlat' : 'Devam etsin, geç'}</Dugme>
        </>
      )}
    >
      <p className="tc-ay1-gecis">{calisanlar.join(', ')} çalışıyor; {baslat ? `${hedef} başlayacak.` : `${hedef} işine geçiyorsun.`}</p>
      <p className="tc-ay1-soluk">Durdurursan duruş nedeni "İş değişimi" yazılır. {baslat ? 'Çalışırsa' : 'Devam ederse'} iki iş birlikte açık kalır.</p>
    </Pencere>
  );
}
