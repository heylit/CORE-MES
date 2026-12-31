import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Aciliyet, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { IsSatiri } from '../../rota/ana-sayfa.ts';
import type { SimgeAdi } from '../../tasarim/simgeler.ts';
import { Simge } from '../Simge.tsx';
import type { WidgetTanimi } from './dizilim.ts';
import { DERECE, ertelemeyiUygula, satirAnahtari, useErtelemeler } from './erteleme.ts';
import type { KaynakDurumu, KaynakVerileri } from './kaynak-verisi.tsx';
import { ACIL_ADI, isDurumu, isSatirlari, saatMetni } from './WidgetIcerik.tsx';

export type IsTonu = 'dikkat' | 'uyari' | 'olagan' | 'iyi' | 'sonuk';
const TONU: Readonly<Record<Aciliyet, IsTonu>> = { gecikmis: 'dikkat', bekliyor: 'uyari', bugun: 'olagan', hafta: 'sonuk' };
const ACIL_SIMGESI: Readonly<Record<Aciliyet, SimgeAdi>> = { gecikmis: 'alert', bekliyor: 'clock', bugun: 'calendar', hafta: 'calendar' };

const GUN_MS = 86_400_000;
// Halkadaki sayı yalnız kalemin bildirdiğidir: kayıt adedi, yoksa son tarihe kalan gün. İkisi de yoksa simge durur, sayı uydurulmaz.
export function isSayisi({ adet, sonTarih }: Pick<IsKalemi, 'adet' | 'sonTarih'>, simdi: number): { sayi: string; birim: string } | null {
  if (adet !== undefined) return { sayi: adet > 999 ? '999+' : String(adet), birim: 'kayıt' };
  if (sonTarih === null) return null;
  const gun = Math.round((Date.parse(tesisGunu(new Date(sonTarih))) - Date.parse(tesisGunu(simdi))) / GUN_MS);
  if (!Number.isFinite(gun)) return null;
  return gun === 0 ? { sayi: 'Bugün', birim: '' } : { sayi: String(Math.min(999, Math.abs(gun))), birim: gun < 0 ? 'gün geçti' : 'gün kaldı' };
}

export interface SiradakiDurum {
  // Kişinin baktığı iş; null: gösterilecek iş yok.
  satir: IsSatiri | null;
  sira: number;
  adet: number;
  ertelenen: number;
  donus: number | null;
  // undefined: okunuyor; null: hiçbiri okunamadı; eksik: bir kısmı okunamadı.
  durum: undefined | null | 'tam' | 'eksik';
  // Ekrandaki iş kişi bakarken geldi.
  yeni: boolean;
  // Daha acil bir iş geldi ama kişi kartla uğraşıyor: kart altından değişmez, işaret bekler.
  bekleyenYeni: boolean;
  gez: (yon: -1 | 1) => void;
  ertele: () => void;
  hepsiniGetir: () => void;
  yeniyeGec: () => void;
  // İmleç ya da odak işin üstünde.
  tut: (tutuluyor: boolean) => void;
}

// Gelen iş bu kadar süre "Yeni" yazar.
export const YENI_MS = 30 * 60_000;
// tutma: iş yalnız imleç ya da odak üstünde olduğu için duruyor, kişi gezip seçmedi.
interface Bakilan { anahtar: string; sira: number; tutma: boolean }

// Kart Ana sayfadaki sıranın başını gösterir. Kişi gezdiği işte kalır; ekrandakinden daha acil yeni bir iş gelirse kart ona döner.
// gorunum: işi gösteren biçim (kart, küçük satır, düzenleme). Biçim değişince eskisinin tuttuğu ve gezdiği iş kalmaz, baştan başlanır.
export function useSiradaki(tanim: WidgetTanimi | undefined, veriler: KaynakVerileri['veriler'], kisiId: number, simdi: number, gorunum: string): SiradakiDurum {
  const { ertelemeler, ertele, hepsiniGetir, dusenleriSil } = useErtelemeler(kisiId);
  const [bakilan, bakilanYaz] = useState<Bakilan | null>(null);
  const [tutuluyor, tutuluyorYaz] = useState(false);
  const [gelen, yeniYaz] = useState<{ anahtar: string; an: number } | null>(null);
  const yeniAnahtar = gelen?.anahtar ?? null;
  const gorulen = useRef<{ kaynaklar: ReadonlySet<string>; isler: ReadonlySet<string> }>({ kaynaklar: new Set(), isler: new Set() });
  // Kalkan biçim odağın ve imlecin çıktığını haber vermez.
  useLayoutEffect(() => { tutuluyorYaz(false); bakilanYaz(null); }, [gorunum]);
  const satirlar = useMemo(() => (tanim === undefined ? [] : isSatirlari(tanim, veriler, true)), [tanim, veriler]);
  const okunan = tanim === undefined ? undefined : isDurumu(tanim, veriler);
  const { gorunen, ertelenen, donus } = ertelemeyiUygula(satirlar, ertelemeler, simdi);

  const yeri = bakilan === null ? 0 : gorunen.findIndex((s) => satirAnahtari(s) === bakilan.anahtar);
  // Bakılan iş listeden düştüyse yerine gelen gösterilir.
  const sira = Math.max(0, yeri >= 0 ? yeri : Math.min(bakilan?.sira ?? 0, gorunen.length - 1));
  const satir = gorunen[sira] ?? null;
  const ekrandaki = satir === null ? null : satirAnahtari(satir);
  const bas = gorunen[0];

  useEffect(() => {
    if (tanim === undefined) return;
    const { kaynaklar, isler } = gorulen.current;
    const okunmus = tanim.kaynaklar.map((k) => k.anahtar).filter((a) => Array.isArray(veriler.get(a)));
    dusenleriSil(okunmus, new Set(satirlar.map(satirAnahtari)));
    // İlk okuması şimdi gelen kaynağın işi yeni değildir: açılışta ve bağlantı düzelince kart atlamasın.
    const yeni = bas !== undefined && kaynaklar.has(bas.kaynak.anahtar) && !isler.has(satirAnahtari(bas));
    gorulen.current = { kaynaklar: new Set([...kaynaklar, ...okunmus]), isler: new Set([...isler, ...satirlar.map(satirAnahtari)]) };
    if (!yeni) return;
    const oteki = bakilan === null ? gorunen[1] : satir;
    if (oteki !== null && oteki !== undefined && DERECE[bas.kalem.aciliyet] >= DERECE[oteki.kalem.aciliyet]) return;
    yeniYaz({ anahtar: satirAnahtari(bas), an: simdi });
    if (!tutuluyor) bakilanYaz(null);
  // Yalnız gelen veri "yeni" yapar; kişinin gezmesi, ertelemesi ve saatin ilerlemesi yapmaz.
  }, [satirlar]);

  const gosterilecek = (s: IsSatiri | undefined, yeniSira: number) => { bakilanYaz(s === undefined || (yeniSira === 0 && !tutuluyor) ? null : { anahtar: satirAnahtari(s), sira: yeniSira, tutma: yeniSira === 0 }); };
  return {
    satir, sira, adet: gorunen.length, ertelenen, donus,
    durum: okunan !== true ? okunan : tanim?.kaynaklar.some((k) => veriler.get(k.anahtar) === null) === true ? 'eksik' : 'tam',
    yeni: gelen !== null && ekrandaki === yeniAnahtar && simdi - gelen.an < YENI_MS,
    bekleyenYeni: yeniAnahtar !== null && yeniAnahtar !== ekrandaki && gorunen.some((s) => satirAnahtari(s) === yeniAnahtar),
    gez: (yon) => { const yeniSira = (sira + yon + gorunen.length) % gorunen.length; yeniYaz(null); gosterilecek(gorunen[yeniSira], yeniSira); },
    ertele: () => {
      if (satir === null) return;
      if (yeniAnahtar === ekrandaki) yeniYaz(null);
      const kalan = gorunen.filter((s) => s !== satir);
      gosterilecek(kalan[0], 0);
      ertele(satir);
    },
    hepsiniGetir,
    yeniyeGec: () => { gosterilecek(bas, 0); },
    tut: (yeniTutus) => {
      tutuluyorYaz(yeniTutus);
      if (yeniTutus) { if (bakilan === null && ekrandaki !== null) bakilanYaz({ anahtar: ekrandaki, sira, tutma: true }); return; }
      // Bırakınca başa dönülür; kişi yalnız gezip seçtiği işte kalır.
      if (bakilan?.tutma === true || sira === 0 || (yeniAnahtar !== null && yeniAnahtar !== ekrandaki)) bakilanYaz(null);
    },
  };
}

// Gösterilecek iş yokken: ertelenen iş "yok" sayılmaz, okunamayan kaynak varken de "yok" denmez.
const ayniGun = (a: number, b: number) => tesisGunu(a) === tesisGunu(b);
function bosYazisi({ ertelenen, donus, durum }: SiradakiDurum, simdi: number): { simge: SimgeAdi; ton: IsTonu; baslik: string; not: string | null } {
  if (durum === undefined) return { simge: 'clock', ton: 'sonuk', baslik: 'İşleriniz okunuyor…', not: null };
  if (durum === null) return { simge: 'alert', ton: 'uyari', baslik: 'İşleriniz alınamadı', not: 'Bağlantı gelince kendiliğinden yenilenir.' };
  if (ertelenen > 0 && donus !== null) return { simge: 'clock', ton: 'sonuk', baslik: `${String(ertelenen)} iş ertelendi`, not: `${ertelenen === 1 ? '' : 'İlki '}${ayniGun(donus, simdi) ? '' : 'yarın '}${saatMetni(donus)} olunca geri gelir.` };
  if (durum === 'eksik') return { simge: 'alert', ton: 'uyari', baslik: 'Bazı işler alınamadı', not: 'Okunabilenlerde bekleyen iş yok.' };
  return { simge: 'check', ton: 'iyi', baslik: 'Bekleyen işiniz yok', not: null };
}
export const siradakiTonu = (d: SiradakiDurum, simdi: number): IsTonu => (d.satir === null ? bosYazisi(d, simdi).ton : TONU[d.satir.kalem.aciliyet]);

export function Halkasi({ simge, sayi, oran = null }: { simge: SimgeAdi; sayi: { sayi: string; birim: string } | null; oran?: number | null }) {
  return (
    <span className="tc-wg-ms-halka" aria-hidden="true">
      {oran !== null && <svg viewBox="0 0 100 100" focusable="false"><circle cx="50" cy="50" r="47" pathLength="100" strokeDasharray={`${String(oran)} 100`} /></svg>}
      {sayi === null ? <Simge ad={simge} /> : <b className="mono" data-uzun={sayi.sayi.length > 3 || undefined}>{sayi.sayi}{sayi.birim !== '' && <small>{sayi.birim}</small>}</b>}
    </span>
  );
}

// Okuma düştüyse son iyi iş durur, eskidiği söylenir.
const hataYazisi = (durum: SiradakiDurum, okuma: KaynakDurumu | undefined): string | null =>
  (okuma?.hata === true && okuma.saat > 0 ? `Yenilenemedi, son değer ${saatMetni(okuma.saat)}` : durum.satir !== null && durum.durum === 'eksik' ? 'Bazı işler alınamadı' : null);

interface KartOzellikleri { durum: SiradakiDurum; okuma: KaynakDurumu | undefined; simdi: number }

// Kişi basmak üzereyken iş altından değişmez.
function tutma(tut: SiradakiDurum['tut']) {
  const al = () => { tut(true); };
  const birak = (o: { currentTarget: HTMLElement }) => {
    const k = o.currentTarget;
    // Odak ya da imleç kutunun içinde bir yerden ötekine geçmiş olabilir. Öteki programa geçen kişinin odağı kutuda kalır, o sayılmaz.
    k.ownerDocument.defaultView?.setTimeout(() => { if (k.isConnected && !k.matches(k.ownerDocument.hasFocus() ? ':hover, :focus-within' : ':hover')) tut(false); }, 0);
  };
  return { onPointerEnter: al, onFocus: al, onPointerLeave: birak, onBlur: birak };
}

export function SiradakiKart({ durum, okuma, simdi }: KartOzellikleri) {
  const { satir, sira, adet, yeni, bekleyenYeni, tut } = durum;
  const kutu = useRef<HTMLElement>(null);
  const basilan = useRef(false);
  // "Sonra"dan sonra düğme kalkabilir: odak kartın kalan ilk düğmesine geçer, belgenin başına düşmez.
  useEffect(() => {
    if (!basilan.current) return;
    basilan.current = false;
    const k = kutu.current;
    if (k !== null && !k.contains(k.ownerDocument.activeElement)) k.querySelector<HTMLElement>('a, button')?.focus();
  });
  const bos = satir === null ? bosYazisi(durum, simdi) : null;
  const not = satir === null ? bos!.not : satir.kalem.ayrinti ?? satir.kalem.neden;
  const hata = hataYazisi(durum, okuma);
  const arka = satir === null ? 0 : Math.min(2, adet - 1);
  return (
    <section
      ref={kutu} className="tc-wg-ms-kart" aria-label="Sıradaki iş" data-wg-blok="" data-ton={siradakiTonu(durum, simdi)} data-arka={arka > 0 ? arka : undefined}
      {...tutma(tut)}
    >
      <div className="tc-wg-ms-yuz">
        <div className="tc-wg-ms-orta" key={satir === null ? 'bos' : satirAnahtari(satir)}>
          {satir === null ? <Halkasi simge={bos!.simge} sayi={null} /> : <Halkasi simge={satir.kaynak.simge} sayi={isSayisi(satir.kalem, simdi)} />}
          <div>
            {satir !== null && <p className="tc-wg-ms-etiket"><Simge ad={yeni ? 'bell' : ACIL_SIMGESI[satir.kalem.aciliyet]} boyut="k" />{yeni && 'Yeni, '}{yeni ? ACIL_ADI[satir.kalem.aciliyet].toLocaleLowerCase('tr-TR') : ACIL_ADI[satir.kalem.aciliyet]}<span>{satir.kaynak.baslik}</span></p>}
            <h3>{satir?.kalem.baslik ?? bos!.baslik}</h3>
            {not !== null && <p className="tc-wg-ms-not">{not}</p>}
          </div>
        </div>
        {satir !== null && (
          <div className="tc-wg-ms-dugmeler">
            <Link className="tc-wg-ms-ana" to={satir.kalem.yol}>{satir.kalem.eylem}<Simge ad="forward" boyut="k" /></Link>
            <button type="button" className="tc-wg-ms-iki" title="Bir saat sonra yeniden göster" onClick={() => { basilan.current = true; durum.ertele(); }}><Simge ad="clock" boyut="k" />Sonra</button>
            {adet > 1 && (
              <span className="tc-wg-ms-gez" role="group" aria-label="Bekleyen işler">
                <button type="button" className="tc-wg-arac" aria-label="Önceki iş" title="Önceki iş" onClick={() => { durum.gez(-1); }}><Simge ad="chev-left" boyut="k" /></button>
                <span className="mono">{sira + 1}/{adet}</span>
                <button type="button" className="tc-wg-arac" aria-label="Sonraki iş" title="Sonraki iş" onClick={() => { durum.gez(1); }}><Simge ad="chev-right" boyut="k" /></button>
              </span>
            )}
          </div>
        )}
        {bekleyenYeni && <button type="button" className="tc-wg-ms-yeni" onClick={() => { basilan.current = true; durum.yeniyeGec(); }}><Simge ad="bell" boyut="k" />Daha acil yeni iş geldi</button>}
        {satir === null && durum.ertelenen > 0 && (
          <div className="tc-wg-ms-dugmeler"><button type="button" className="tc-wg-ms-iki" onClick={() => { basilan.current = true; durum.hepsiniGetir(); }}><Simge ad="eye" boyut="k" />Şimdi göster</button></div>
        )}
        {hata !== null && <p className="tc-wg-ms-eksik"><Simge ad="alert" boyut="k" />{hata}</p>}
      </div>
      <span className="tc-wg-okunur" role="status">{yeni || bekleyenYeni ? 'Daha acil yeni iş geldi' : ''}</span>
    </section>
  );
}

export function SiradakiKucuk({ durum, okuma, simdi }: KartOzellikleri) {
  const { satir, adet, yeni, bekleyenYeni } = durum;
  const hata = hataYazisi(durum, okuma);
  const bos = satir === null ? bosYazisi(durum, simdi) : null;
  const alt = hata ?? (satir === null ? bos!.not : bekleyenYeni ? 'Daha acil yeni iş geldi' : `${yeni ? 'Yeni, ' : ''}${ACIL_ADI[satir.kalem.aciliyet]}${adet > 1 ? `, ${String(adet - 1)} iş daha` : ''}`);
  const baslik = satir?.kalem.baslik ?? bos!.baslik;
  return (
    <section className="tc-wg-ms-kucuk" aria-label="Sıradaki iş" {...tutma(durum.tut)}>
      {satir === null ? <Halkasi simge={bos!.simge} sayi={null} /> : <Halkasi simge={satir.kaynak.simge} sayi={isSayisi(satir.kalem, simdi)} />}
      <div><b title={baslik}>{baslik}</b>{alt !== null && <small title={alt}>{alt}</small>}</div>
      {satir !== null && <Link className="tc-wg-ms-ana" to={satir.kalem.yol} aria-label={`Aç: ${baslik}`} title={satir.kalem.eylem}>Aç</Link>}
    </section>
  );
}
