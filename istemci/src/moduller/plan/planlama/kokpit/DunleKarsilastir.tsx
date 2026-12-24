import { useEffect, useMemo, useState } from 'react';
import type { DunkuPlanCevabi } from '#paylasilan/sozlesme/plan-dunle.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { gunSirasi, vardiyalar } from '../ic/veri/kurallar.ts';
import { saatOku } from '../motor/kurallar.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import {
  dunBuSaat, dunleFarki, dunleGruplari, enGec, girdiAni, HAZIR_AN_ADI, hazirAnEtiketi, hazirAnlar, hayaletKisaAdi, hayaletYerleri, kaymaMetni, saatFarki, yerelGirdi,
  type DunleGrubu, type DunleIsi, type DunleSatiri, type DunleYeri, type HazirAn,
} from './dunle.ts';
import type { KokpitModeli } from './kurallar.ts';
import './dunle.css';

type Okuma = { tur: 'okunuyor' } | { tur: 'hata'; ileti: string } | { tur: 'tamam'; cevap: DunkuPlanCevabi };

const GRUP_SIMGESI = { canli: 'upload', bekleyen: 'clock', nedensiz: 'alert' } as const;
// Emir no bölünmez (Arayüz 4); kayma yazısı satıra sığmazsa alta geçer.
interface IsMetni { no: string; ek: string }

// Panel ve şeritler tahtayı kıvrımın altına itebilir: Göster'den sonra seçilen iş sayfada görünür alana gelir (Arayüz D3 2). Tahtası
// olmayan görünümde (telefon listesi) iş bulunmaz, sayfa yerinde kalır.
function tahtadaGoster(isId: string): void {
  requestAnimationFrame(() => {
    document.querySelector(`.tc-pyq-is[data-is="${CSS.escape(isId)}"]`)?.scrollIntoView({ block: 'center', inline: 'nearest' });
  });
}

// D4: tahtadaki eski yer hayaletleri (seçilen andaki onaylı yerler) ve başlıkları.
export interface DunleHayaleti { yer: Record<string, DunleYeri>; ad: string; kisa: string }

export interface DunleOzellikleri {
  kapat: () => void;
  // Hayaletler Kokpit'in tahtasına verilir; panel kapanınca ya da kayıt yokken null.
  hayaletKoy?: (h: DunleHayaleti | null) => void;
  c: PlanlamaCalismasi;
  m: KokpitModeli;
  // Tahtayı işe kaydırır ve seçer (Kokpit'in "göster" yolu); telefonda iş listede açılır.
  goster: (emirId: string, isId: string) => void;
}

// 4236 K4: seçilen andaki onaylı plan ile tahtadaki planın karşılaştırması. Yalnız okur; planı değiştirmez. Açılışta dün akşam (takvim
// yoksa dün bu saat) seçilidir. Solda özet, sağda gruplar (ilk grup açık, ötekiler katlı; fazlası panelin içinde kayar).
export function DunleKarsilastir({ kapat, hayaletKoy, c, m, goster }: DunleOzellikleri) {
  const [simdi] = useState(() => Date.now());
  const [vardiya, dunkuVardiya] = useMemo(() => {
    const bugun = gunSirasi(c.D, tesisGunu(simdi)) ?? 0;
    return [vardiyalar(c.D, bugun), vardiyalar(c.D, bugun - 1)];
  }, [c.D, simdi]);
  const [sonCanli, setSonCanli] = useState<number | null>(null);
  const hazir = useMemo(() => hazirAnlar(simdi, vardiya, sonCanli, dunkuVardiya), [simdi, vardiya, dunkuVardiya, sonCanli]);
  const [secim, setSecim] = useState<HazirAn>(() => (hazirAnlar(simdi, vardiya, null, dunkuVardiya).dunAksam === undefined ? 'sec' : 'dunAksam'));
  const [elle, setElle] = useState(() => dunBuSaat(simdi));
  const an = secim === 'sec' ? elle : hazir[secim] ?? elle;
  const [okuma, setOkuma] = useState<Okuma>({ tur: 'okunuyor' });
  useEffect(() => {
    let gecerli = true; setOkuma({ tur: 'okunuyor' });
    api.get<DunkuPlanCevabi>(`/plan/planlama-calismasi/dunku-plan?an=${encodeURIComponent(new Date(an).toISOString())}`).then(
      (cevap) => {
        if (!gecerli) return;
        setOkuma({ tur: 'tamam', cevap });
        const son = cevap.canliyaAlmalar.reduce<number | null>((a, x) => Math.max(a ?? 0, Date.parse(x.zaman)), null);
        if (son !== null) setSonCanli((o) => Math.max(o ?? 0, son));
      },
      (h: unknown) => { if (gecerli) setOkuma({ tur: 'hata', ileti: hataIletisi(h, 'Dünkü plan okunamadı.') }); },
    );
    return () => { gecerli = false; };
  }, [an]);
  useEffect(() => {
    if (!hayaletKoy) return undefined;
    if (okuma.tur !== 'tamam' || !okuma.cevap.kayitVar) { hayaletKoy(null); return undefined; }
    const f = dunleFarki(okuma.cevap, m, (iso) => saatOku(c.D, tesisSaati(Date.parse(iso))));
    hayaletKoy({ yer: hayaletYerleri(f), ad: `${tarihSaatMetni(okuma.cevap.an)} itibarıyla onaylı yeri`, kisa: hayaletKisaAdi(secim, Date.parse(okuma.cevap.an)) });
    return () => { hayaletKoy(null); };
  }, [hayaletKoy, okuma, m, c.D, secim]);
  const secenekler = (['dunAksam', 'buSabah', 'sonCanli'] as const).filter((x) => hazir[x] !== undefined);
  return (
    <section className="tc-pyq-dunle" aria-label="Dünle karşılaştır" data-dunle="">
      <div className="tc-pyq-dunle-sol">
        <div className="tc-pyq-dunle-bas">
          <Simge ad="rotate" boyut="k" />
          <h2>Dünle karşılaştır</h2>
          <Dugme className="tc-pyq-dunle-kapat" simge="x" onClick={kapat}>Kapat</Dugme>
        </div>
        <div className="tc-pyq-dunle-an">
          <label>
            Karşılaştırılan
            <select className="tc-alan-kutu" value={secim} aria-label="Karşılaştırılan" onChange={(ev) => { const s = ev.target.value as HazirAn; if (s === 'sec') setElle(an); setSecim(s); }}>
              {secenekler.map((x) => <option key={x} value={x}>{hazirAnEtiketi(x, hazir[x]!)}</option>)}
              <option value="sec">{HAZIR_AN_ADI.sec}</option>
            </select>
          </label>
          {secim === 'sec' && (
            <input
              type="datetime-local" className="tc-alan-kutu" value={yerelGirdi(elle)} max={yerelGirdi(enGec(simdi))} aria-label="Karşılaştırılan an"
              onChange={(ev) => { const ms = girdiAni(ev.target.value); if (ms !== null && ms <= enGec(simdi)) setElle(ms); }}
            />
          )}
        </div>
        {okuma.tur === 'okunuyor' && <DurumKutusu durum="yukleniyor" />}
        {okuma.tur === 'hata' && <p className="tc-pyq-dunle-not" role="alert">{okuma.ileti}</p>}
        {okuma.tur === 'tamam' && <Ozet cevap={okuma.cevap} c={c} m={m} an={an} />}
      </div>
      {okuma.tur === 'tamam' && okuma.cevap.kayitVar && Object.keys(m.isler).length > 0 && <Gruplar cevap={okuma.cevap} c={c} m={m} goster={goster} />}
    </section>
  );
}

function useFark(cevap: DunkuPlanCevabi, c: PlanlamaCalismasi, m: KokpitModeli) {
  return useMemo(() => dunleFarki(cevap, m, (iso) => saatOku(c.D, tesisSaati(Date.parse(iso)))), [cevap, c.D, m]);
}

function Ozet({ cevap, c, m, an }: { cevap: DunkuPlanCevabi; c: PlanlamaCalismasi; m: KokpitModeli; an: number }) {
  const f = useFark(cevap, c, m);
  const no = useMemo(() => new Map(m.emirler.map((e) => [e.id, e.no])), [m.emirler]);
  if (!cevap.kayitVar) {
    return (
      <p className="tc-pyq-dunle-not" role="status" data-dunle-kayit="yok">
        {cevap.kayitBasi === null
          ? 'Onaylı plan geçmişinde kayıt yok.'
          : `Bu saatte kayıtlı onaylı plan yok; geçmiş ${tarihSaatMetni(cevap.kayitBasi)} tarihinden beri tutuluyor.`}
      </p>
    );
  }
  if (Object.keys(m.isler).length === 0) return <p className="tc-pyq-dunle-not" role="status" data-dunle-kayit="var">Tahtada plan yok; önce planı kurun.</p>;
  const sonAlma = cevap.canliyaAlmalar.at(-1);
  if (f.degisen.length === 0) {
    return (
      <p className="tc-pyq-dunle-not" role="status" data-dunle-kayit="var" data-dunle-bos="">
        {`${tarihSaatMetni(new Date(an).toISOString())} anından beri yeri değişen iş yok.`}
        {sonAlma ? ` Son canlıya alma ${tarihSaatMetni(sonAlma.zaman)}.` : ' Arada canlıya alma yok.'}
      </p>
    );
  }
  const ek = [
    f.enCok?.kayma != null ? `En çok ${saatFarki(f.enCok.kayma)} (${no.get(f.enCok.job) ?? f.enCok.job})` : null,
    f.sayi.yeni > 0 ? `${String(f.sayi.yeni)} yeni iş` : null,
    f.sayi.cikti > 0 ? `${String(f.sayi.cikti)} iş plandan çıktı` : null,
  ].filter((x) => x !== null);
  return (
    <div className="tc-pyq-dunle-ozet" role="status" data-dunle-kayit="var">
      <p className="tc-pyq-dunle-sayi" data-dunle-kayan={f.sayi.kaydi}>{`${String(f.sayi.kaydi)} iş yer değiştirdi`}</p>
      {ek.length > 0 && <p className="tc-pyq-dunle-not">{ek.join(' · ')}</p>}
      <p className="tc-pyq-dunle-rozetler">
        {f.terminKacti.length > 0 && <Rozet ton="hata">{`${String(f.terminKacti.length)} iş termini yeni kaçtı`}</Rozet>}
        <Rozet ton="pasif">{`${String(f.sayi.yerinde)} iş yerinde kaldı`}</Rozet>
      </p>
      <p className="tc-pyq-dunle-not tc-pyq-dunle-aciklama">Seçilen andaki onaylı plan ile şu an tahtadaki plan. Yalnız okur; planı değiştirmez.</p>
    </div>
  );
}

function Gruplar({ cevap, c, m, goster }: { cevap: DunkuPlanCevabi; c: PlanlamaCalismasi; m: KokpitModeli; goster: DunleOzellikleri['goster'] }) {
  const f = useFark(cevap, c, m);
  const gruplar = useMemo(() => dunleGruplari(f, cevap, (iso) => tarihSaatMetni(iso)), [f, cevap]);
  const no = useMemo(() => new Map(m.emirler.map((e) => [e.id, e.no])), [m.emirler]);
  const kod = useMemo(() => new Map(m.tezgahlar.map((t) => [t.id, t.kod])), [m.tezgahlar]);
  const kacan = useMemo(() => new Set(f.terminKacti), [f.terminKacti]);
  if (gruplar.length === 0) return null;
  const isMetni = (x: DunleIsi): IsMetni => ({ no: no.get(x.job) ?? x.job, ek: `${kaymaMetni(x, (t) => kod.get(t) ?? t)}${kacan.has(x.job) ? ' · termini kaçtı' : ''}` });
  return (
    <div className="tc-pyq-dunle-sag" data-dunle-gruplar="">
      {gruplar.map((g, i) => <Grup key={g.anahtar} g={g} acik={i === 0} isMetni={isMetni} no={no} goster={goster} />)}
    </div>
  );
}

function Grup({ g, acik, isMetni, no, goster }: { g: DunleGrubu; acik: boolean; isMetni: (x: DunleIsi) => IsMetni; no: ReadonlyMap<string, string>; goster: DunleOzellikleri['goster'] }) {
  return (
    <details className="tc-pyq-dunle-grup" open={acik} data-dunle-grup={g.tur}>
      <summary><Simge ad={GRUP_SIMGESI[g.tur]} boyut="k" /><b>{g.baslik}</b><span>{g.alt}</span></summary>
      <ul>{g.satirlar.map((s) => <Satir key={s.anahtar} s={s} isMetni={isMetni} no={no} goster={goster} />)}</ul>
    </details>
  );
}

function Satir({ s, isMetni, no, goster }: { s: DunleSatiri; isMetni: (x: DunleIsi) => IsMetni; no: ReadonlyMap<string, string>; goster: DunleOzellikleri['goster'] }) {
  const hedef = s.isler.find((x) => x.simdi !== null) ?? null;
  return (
    <li>
      <div className="tc-pyq-dunle-ne">
        <b>{s.ne}</b>
        {(s.isler.length > 0 || s.alt !== null) && (
          <small>
            {s.isler.map((x, i) => { const t = isMetni(x); return <span key={x.k}>{i > 0 ? ', ' : ''}<span className="tc-pyq-dunle-is">{t.no}</span> {t.ek}</span>; })}
            {s.alt !== null && `${s.isler.length > 0 ? ' · ' : ''}${s.alt}`}
          </small>
        )}
      </div>
      {hedef && (
        <Dugme className="tc-pyq-dunle-goster" tur="ikincil" simge="eye" aria-label={`Göster: ${no.get(hedef.job) ?? hedef.job}`} onClick={() => { goster(hedef.job, hedef.k); tahtadaGoster(hedef.k); }}>
          Göster
        </Dugme>
      )}
    </li>
  );
}
