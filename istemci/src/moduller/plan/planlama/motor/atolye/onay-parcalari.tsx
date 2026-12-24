import { useState, type ReactNode } from 'react';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { Kart, Rozet, Simge } from '../../../../../ortak/arayuz/index.ts';
import { GEREKCE_EN_COK } from '../../kayit.ts';
import type { PlanlamaEkranOzellikleri } from '../../gorunumler.ts';
import type { BekleyenDegisiklik, PlanlamaCalismasi } from '../../tipler.ts';
import { KURULUYOR, type BekleyenKarari } from '../coz.ts';
import { degisken } from '../ortak.tsx';
import { MotorKurali } from './MotorKurali.tsx';
import {
  agirlikliGecikme, ayarSaat, ekMesaiFarki, farkKur, gecikmeSaat, paEmirFarki, paRozet, saatFarki, sonBitis, sunucuEkMesai, tlEksikUyarisi, tlKarsilastirilir,
  yerlesmeyen, zamanYaz, type Gostergeler, type KontrolMaddesi, type PlanFarki, type SunucuSenaryosu,
} from './kurallar.ts';

// Canlıya alma şeridinin parçaları: kontrol listesi, bekleyen veri değişiklikleri, seçilen planın canlıyla ayrıntılı farkı, karşılaştırma ve
// canlıdan sonra yapılanlar. Karar ve gönderme şerittedir (kokpit/YayinSeridi.tsx).
const sayi = (x: number, k = 0) => x.toLocaleString('tr-TR', { maximumFractionDigits: k, minimumFractionDigits: k });
const yuzde = (x: number | null | undefined) => (x == null ? '—' : `%${Math.round(x)}`);

function Fark({ a, b, k = 1, kucukIyi = true }: { a: number | null | undefined; b: number | null | undefined; k?: number; kucukIyi?: boolean }) {
  const f = farkKur(a, b, k, kucukIyi);
  return f ? <span className={f.iyi ? 'tc-pym-pa-iyi' : 'tc-pym-pa-kotu'}>{f.metin}</span> : null;
}
// 2311 S9: kuru bilinmeyen emir varken Plan TL eksik toplamdır; yanında uyarı simgesi, ekran okuyucuya metni.
function TlUyarisi({ g }: { g: Gostergeler | null | undefined }) {
  const m = tlEksikUyarisi(g);
  return m ? <span className="tc-pym-pa-kotu" title={m}> <Simge ad="alert" boyut="k" /><span className="tc-gizli-etiket">{m}</span></span> : null;
}

export function Kontrol({ K }: { K: KontrolMaddesi[] }) {
  return (
    <ul className="tc-pym-pa-kontrol">
      {K.map(([d, t], i) => <li key={i} data-d={d}><Simge ad={d === 'ok' ? 'check' : d === 'red' ? 'x' : 'alert'} boyut="k" /><span>{t}</span></li>)}
    </ul>
  );
}

// Bekleyen değişiklikler (755 a): plan bayatlatan her değişiklik burada uygulanır ya da reddedilir; bekleyen kalmayınca gönderme açılır.
// Uygula yalnız etkilediği işleri yeniden dizer (kilitli ve donuk işler yerinde); reddet değişikliği geri alır. Kaydı olmayan önceki
// değişiklik yalnız uygulanır (787 a). Ret gerekçe ister; gerekçe ve karar değişiklik defterine girer (2129-2 b).
export function Bekleyenler({ c, l, karar, gidiyor }: { c: PlanlamaCalismasi; l: BekleyenDegisiklik[]; karar: BekleyenKarari | null; gidiyor: boolean }) {
  const ad = (id: string) => c.D.siparisler.find((x) => x.id === id)?.ad ?? id;
  const isler = (e: BekleyenDegisiklik) => (e.isler.includes('*') ? 'Bütün işler' : e.isler.map(ad).join(', ') || '—');
  const [ret, retYaz] = useState<string[] | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const kapali = gidiyor || !karar || karar.suruyor || ret !== null;
  const reddedilir = l.filter((e) => e.geri !== null).map((e) => e.id);
  const retAc = (idler: string[]) => { gerekceYaz(''); retYaz(idler); };
  const reddet = () => { if (karar && ret && gerekce.trim() && karar.reddet(ret, gerekce)) retYaz(null); };
  return (
    <section className="tc-pym-pa-bolum">
      <h3><Simge ad="rotate" boyut="k" /> Bekleyen değişiklikler ({l.length})</h3>
      <ul className="tc-pym-pa-kontrol">
        {l.map((e) => (
          <li key={e.id} data-d="uyari">
            <Simge ad="alert" boyut="k" />
            <span>{e.ne}{e.ayrinti ? ` (${e.ayrinti})` : ''} · {e.kim || '—'} · {e.t ? zamanYaz(new Date(e.t).toISOString()) : '—'} · Etkilenen: {isler(e)}</span>
            {karar && (
              <span className="tc-pym-pa-dugmeler">
                <button type="button" className="tc-dugme tc-pym-kucuk" disabled={kapali} onClick={() => karar.uygula(l, [e.id])}><Simge ad="play" boyut="k" />Uygula</button>
                <button type="button" className="tc-dugme tc-pym-kucuk tc-pym-hayalet" disabled={kapali || e.geri === null} title={e.geri === null ? 'Ayrıntısı tutulmadı; yalnız uygulanabilir.' : undefined}
                  onClick={() => retAc([e.id])}><Simge ad="x" boyut="k" />Reddet</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {karar && l.length > 1 && (
        <div className="tc-pym-pa-dugmeler">
          <button type="button" className="tc-dugme tc-pym-kucuk" disabled={kapali} onClick={() => karar.uygula(l, l.map((e) => e.id))}><Simge ad="play" boyut="k" />Hepsini uygula</button>
          <button type="button" className="tc-dugme tc-pym-kucuk tc-pym-hayalet" disabled={kapali || reddedilir.length === 0} onClick={() => retAc(reddedilir)}><Simge ad="x" boyut="k" />Hepsini reddet</button>
        </div>
      )}
      {karar && ret !== null && (
        <form className="tc-pym-pa-ret" aria-label="Ret gerekçesi" onSubmit={(ev) => { ev.preventDefault(); reddet(); }}>
          <label>
            <span>{ret.length > 1 ? `${String(ret.length)} değişikliği reddetme gerekçesi` : 'Reddetme gerekçesi'}</span>
            <input className="tc-alan-kutu" value={gerekce} maxLength={GEREKCE_EN_COK} onChange={(ev) => { gerekceYaz(ev.target.value); }} />
          </label>
          <span className="tc-pym-pa-dugmeler">
            <button type="submit" className="tc-dugme tc-pym-kucuk" disabled={gidiyor || karar.suruyor || gerekce.trim() === ''}><Simge ad="x" boyut="k" />Reddet</button>
            <button type="button" className="tc-dugme tc-pym-kucuk tc-pym-hayalet" onClick={() => { retYaz(null); }}>Vazgeç</button>
          </span>
          <span className="tc-pym-pa-kucuk">Gerekçe değişiklik defterine kişi ve zamanla yazılır.</span>
        </form>
      )}
      {karar?.suruyor && <p className="tc-pym-pa-kucuk">{KURULUYOR}</p>}
    </section>
  );
}

// Planın canlıya göre ayrıntılı farkı. Plan okunamadıysa senaryonun etki özetinden yazılır, okunmayan yerde çizgi durur.
export function PlanAyrintisi({ s, canli: r, pa, pc, f, o, motorDegisti }: {
  s: SunucuSenaryosu; canli: Gostergeler | null; pa: PlanCevabi | null; pc: PlanCevabi | null; f: PlanFarki | null; o: PlanlamaEkranOzellikleri; motorDegisti: () => void;
}) {
  const g = s.gostergeler;
  const em = sunucuEkMesai(pa), emc = sunucuEkMesai(pc);
  const emf = pa ? ekMesaiFarki(pa, pc) : [];
  const tz = s.etki?.yukuDegisenIstasyonlar ?? [];
  const ga = pa ? agirlikliGecikme(pa) : null; const gc = pc ? agirlikliGecikme(pc) : null;
  const tezler = f ? Object.entries(f.tez).sort((a, b) => b[1] - a[1]).slice(0, 8) : [];
  const enc = tezler[0]?.[1] ?? 1;
  // Bitişi değişen siparişler: iki planın emir bitişlerinden (termin farkıyla); plan okunamadıysa senaryonun etki özetinden.
  const sip: { emirNo: string; once: string | null; sonra: string | null; d: number | null; T0: number | null; T1: number | null }[] = f && r
    ? f.sip.map((x) => ({ ...x, d: x.once && x.sonra ? x.d : null }))
    : (s.etki?.tarihiDegisenEmirler ?? []).map((x) => ({ emirNo: x.emirNo, once: x.canli, sonra: x.senaryo, d: saatFarki(x.canli, x.senaryo), T0: null, T1: null }));
  return (
    <>
      <ul className="tc-pym-pa-kiyas">
        <li><small>Yeri değişen iş</small><b className="mono">{r && f ? sayi(f.tasinan + f.yeni) : '—'}</b><span className="tc-pym-pa-kucuk">{!r ? 'canlı yok' : f ? `${f.tezgah} tezgâh, ${f.sira} sıra, ${f.saat} yalnız saat, ${f.yeni} yeni` : `${s.degisiklikler.length} değişiklik`}</span></li>
        <li><small>Geciken sipariş</small><b className="mono">{r ? `${r.geciken} → ` : ''}{g ? g.geciken : '—'}</b></li>
        <li><small>{ga && !ga.agirlikli ? 'Gecikme' : 'Ağırlıklı gecikme'}</small><b className="mono">{gc && ga ? `${sayi(gc.saat, 1)} → ` : ''}{ga ? `${sayi(ga.saat, 1)} sa` : '—'}</b>{gc && ga && <Fark a={ga.saat} b={gc.saat} />}</li>
        <li><small>Plan TL</small><b className="mono">{g?.maliyetTl != null ? sayi(g.maliyetTl) : '—'}</b><TlUyarisi g={g} />{r && g && tlKarsilastirilir(g, r) && <Fark a={g.maliyetTl!} b={r.maliyetTl!} k={0} />}</li>
        <li><small>Ayar</small><b className="mono">{ayarSaat(pa) == null ? '—' : `${sayi(ayarSaat(pa) ?? 0, 1)} sa`}</b>{pc && <Fark a={ayarSaat(pa)} b={ayarSaat(pc)} />}</li>
        <li><small>Ek mesai</small><b className="mono">{em ? `${sayi(em.saat, 1)} sa` : '—'}</b>{em && emc && <Fark a={em.saat} b={emc.saat} />}</li>
      </ul>
      <div className="tc-pym-pa-iki">
        <section className="tc-pym-pa-bolum">
          <h3><Simge ad="list" boyut="k" /> Veri ve karar farkı</h3>
          {s.degisiklikler.length + emf.length ? (
            <ul className="tc-pym-pa-degis">
              {s.degisiklikler.slice(0, 12).map((d) => <li key={d.id}><Simge ad="edit" boyut="k" /><span>{d.ozet}</span></li>)}
              {s.degisiklikler.length > 12 && <li className="tc-pym-pa-kucuk">{`ve ${s.degisiklikler.length - 12} değişiklik daha`}</li>}
              {emf.slice(0, 12).map(([sm, t]) => <li key={t}><Simge ad={sm} boyut="k" /><span>{t}</span></li>)}
              {emf.length > 12 && <li className="tc-pym-pa-kucuk">{`ve ${emf.length - 12} ek mesai değişikliği daha`}</li>}
            </ul>
          ) : <p className="tc-pym-pa-kucuk">{r ? 'Canlıya göre değişiklik yok.' : 'Karşılaştırılacak canlı plan yok.'}</p>}
        </section>
        <section className="tc-pym-pa-bolum">
          <h3><Simge ad="cpu" boyut="k" /> Tezgâh başına değişen iş</h3>
          {f && r ? (tezler.length ? (
            <ul className="tc-pym-pa-tez">
              {tezler.map(([m, n]) => (
                <li key={m}><b className="mono">{m}</b><span className="tc-pym-pa-cubuk"><i ref={degisken({ '--p': Math.round((100 * n) / enc) })} /></span><span className="mono">{n}</span></li>
              ))}
            </ul>
          ) : <p className="tc-pym-pa-kucuk">Tezgâh değişikliği yok.</p>) : tz.length ? (
            <ul className="tc-pym-pa-tez">
              {tz.slice(0, 8).map((x) => (
                <li key={x.ad}><b className="mono">{x.ad}</b><span className="tc-pym-pa-cubuk"><i ref={degisken({ '--p': Math.max(0, Math.min(100, Math.round(x.senaryoYuzde ?? 0))) })} /></span><span className="mono">{`${yuzde(x.canliYuzde)} → ${yuzde(x.senaryoYuzde)}`}</span></li>
              ))}
            </ul>
          ) : <p className="tc-pym-pa-kucuk">Tezgâh değişikliği yok.</p>}
        </section>
      </div>
      <MotorKurali s={s} yazabilir={s.benim && o.yetki.planYaz} degisti={motorDegisti} />
      <section className="tc-pym-pa-bolum">
        <h3><Simge ad="clock" boyut="k" /> Bitişi değişen siparişler</h3>
        {sip.length ? (
          <div className="tc-pym-pa-kap">
            <table className="tc-tablo tc-pym-pa-tablo">
              <thead><tr><th scope="col">Sipariş</th><th scope="col" className="tc-pym-pa-num">Canlıda bitiş</th><th scope="col" className="tc-pym-pa-num">Bu planda</th><th scope="col" className="tc-pym-pa-num">Fark</th><th scope="col">Termin</th></tr></thead>
              <tbody>
                {sip.slice(0, 10).map((x) => (
                  <tr key={x.emirNo}>
                    <td data-baslik="Sipariş" className="mono">{x.emirNo}</td>
                    <td data-baslik="Canlıda bitiş" className="tc-pym-pa-num mono">{x.once ? zamanYaz(x.once) : 'yok'}</td>
                    <td data-baslik="Bu planda" className="tc-pym-pa-num mono">{x.sonra ? zamanYaz(x.sonra) : 'yok'}</td>
                    <td data-baslik="Fark" className="tc-pym-pa-num">{x.d == null ? '—' : <span className={`${x.d < 0 ? 'tc-pym-pa-iyi' : 'tc-pym-pa-kotu'} mono`}>{`${x.d > 0 ? '+' : '−'}${sayi(Math.abs(x.d), 1)} sa`}</span>}</td>
                    <td data-baslik="Termin">{(x.T1 ?? 0) > 0.05 ? <span className="tc-pym-pa-kotu">{`${sayi(x.T1 ?? 0, 1)} sa geç`}</span> : (x.T0 ?? 0) > 0.05 ? <span className="tc-pym-pa-iyi">zamanına girdi</span> : x.T1 == null ? '—' : <span className="tc-pym-pa-kucuk">zamanında</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="tc-pym-pa-kucuk">{r ? 'Bitişi değişen sipariş yok.' : ''}</p>}
        {sip.length > 10 && <p className="tc-pym-pa-kucuk">{`Bitişi değişen ${sip.length} siparişin en çok değişen 10'u.`}</p>}
      </section>
    </>
  );
}

export function KararGecmisi({ s }: { s: SunucuSenaryosu }) {
  const kg = [
    ...(s.onay?.gonderen ? [{ kim: s.onay.gonderen, ne: 'onaya gönderdi', z: s.onay.gonderme, not: s.onay.not }] : []),
    ...(s.onay?.geriGonderen ? [{ kim: s.onay.geriGonderen, ne: 'geri gönderdi', z: s.onay.geriGonderme ?? '', not: s.onay.geriNeden }] : []),
  ].sort((a, b) => b.z.localeCompare(a.z));
  if (kg.length === 0) return null;
  return (
    <section className="tc-pym-pa-bolum">
      <h3><Simge ad="book" boyut="k" /> Karar geçmişi</h3>
      <ol className="tc-pym-pa-gecmis">
        {kg.map((k) => <li key={k.ne + k.z}><b>{k.kim}</b>{` ${k.ne}`}<small>{` · ${zamanYaz(k.z)}`}</small>{k.not && <q>{k.not}</q>}</li>)}
      </ol>
    </section>
  );
}

export function Karsilastir({ l, canli, canliSurum, kars, temizle, planlar, farkAl }: {
  l: SunucuSenaryosu[]; canli: Gostergeler | null; canliSurum: number | null; kars: number[]; temizle: () => void;
  planlar: Record<string, PlanCevabi | null>; farkAl: (id: number) => PlanFarki | null;
}) {
  const secili = kars.map((id) => l.find((s) => s.id === id)).filter((s): s is SunucuSenaryosu => !!s);
  const tasinan = (id: number) => { const f = farkAl(id); return f ? f.tasinan + f.yeni : null; };
  const sutun: { ad: string; rozet: readonly [string, 'bilgi' | 'tamam' | 'uyari' | 'pasif']; g: Gostergeler | null; p: PlanCevabi | null; d: number | null }[] = [
    ...(canli ? [{ ad: `Canlı · sürüm ${canliSurum ?? '—'}`, rozet: ['Canlı', 'tamam'] as const, g: canli, p: planlar.canli ?? null, d: 0 }] : []),
    ...secili.map((s) => ({ ad: s.ad, rozet: paRozet(s), g: s.gostergeler, p: planlar[String(s.id)] ?? null, d: canli ? tasinan(s.id) : null })),
  ].slice(0, 4);
  const yardim = <p className="tc-pym-pa-kucuk">Listeden en çok üç plan işaretleyin; canlı plan her zaman ilk sütundur.</p>;
  const sag = kars.length ? <button type="button" className="tc-dugme tc-pym-kucuk tc-pym-hayalet" onClick={temizle}><Simge ad="x" boyut="k" />Temizle</button> : undefined;
  if (sutun.length < 2) return <Kart baslik="Karşılaştırma" simge="chart" sag={sag}>{yardim}</Kart>;
  // ek: hücre yanına not; kiyas false ise en iyi ve fark gösterilmez (eksik toplam, S9).
  const satir = (ad: string, f: (x: (typeof sutun)[number]) => number | null | undefined, fmt: (x: number) => string, kucukIyi = true,
    ek?: (x: (typeof sutun)[number]) => ReactNode, kiyas = true) => {
    const v = sutun.map(f);
    const g = v.filter((x): x is number => x != null && Number.isFinite(x));
    const en = kiyas && g.length ? (kucukIyi ? Math.min(...g) : Math.max(...g)) : null;
    const tek = v.filter((x) => x === en).length < v.length;
    return (
      <tr key={ad}>
        <th scope="row">{ad}</th>
        {v.map((x, i) => (
          <td key={i} className={`tc-pym-pa-num mono${tek && x === en ? ' tc-pym-pa-en-iyi' : ''}`}>
            {x == null || !Number.isFinite(x) ? '—' : fmt(x)}{ek?.(sutun[i]!)}
            {kiyas && i > 0 && x != null && v[0] != null && farkKur(x, v[0], 1, kucukIyi) && <><br /><Fark a={x} b={v[0]} kucukIyi={kucukIyi} /></>}
          </td>
        ))}
      </tr>
    );
  };
  const emir = emirFarki(secili, planlar);
  return (
    <Kart baslik="Karşılaştırma" simge="chart" sag={sag}>
      <div className="tc-pym-pa-kap">
        <table className="tc-tablo tc-pym-pa-tablo">
          <thead><tr><th scope="col" />{sutun.map((s) => <th key={s.ad} scope="col" className="tc-pym-pa-num">{s.ad}<br /><Rozet ton={s.rozet[1]}>{s.rozet[0]}</Rozet></th>)}</tr></thead>
          <tbody>
            {satir('Geciken sipariş', (s) => s.g?.geciken, (x) => sayi(x))}
            {satir(sutun.every((s) => !s.p || agirlikliGecikme(s.p).agirlikli) ? 'Ağırlıklı gecikme (sa)' : 'Gecikme (sa)', (s) => (s.p ? agirlikliGecikme(s.p).saat : null), (x) => sayi(x, 1))}
            {satir('Plan TL (bin)', (s) => (s.g?.maliyetTl != null ? s.g.maliyetTl / 1000 : null), (x) => sayi(x), true, (s) => <TlUyarisi g={s.g} />,
              sutun.every((s) => tlKarsilastirilir(s.g, sutun[0]!.g)))}
            {satir('Ayar (sa)', (s) => ayarSaat(s.p), (x) => sayi(x, 1))}
            {satir('Ek mesai (sa)', (s) => s.p?.ekMesai?.toplamSaat, (x) => sayi(x, 1))}
            {satir('Son bitiş', (s) => { const b = s.p ? sonBitis(s.p) : null; return b ? Date.parse(b) / 3_600_000 : null; }, (x) => zamanYaz(new Date(x * 3_600_000).toISOString()))}
            {satir('Canlıya göre yeri değişen iş', (s) => s.d, (x) => sayi(x))}
            {satir('Yerleşmeyen iş', (s) => yerlesmeyen(s.g), (x) => sayi(x))}
          </tbody>
        </table>
      </div>
      {emir.length > 0 && (
        <>
          <h3 className="tc-pym-pa-alt"><Simge ad="clock" boyut="k" /> Bitişi planlar arasında değişen siparişler</h3>
          <div className="tc-pym-pa-kap">
            <table className="tc-tablo tc-pym-pa-tablo">
              <thead><tr><th scope="col">Sipariş</th><th scope="col" className="tc-pym-pa-num">Canlı</th>{secili.map((s) => <th key={s.id} scope="col" className="tc-pym-pa-num">{s.ad}</th>)}</tr></thead>
              <tbody>
                {emir.map((x) => (
                  <tr key={x.emirNo}><th scope="row" className="mono">{x.emirNo}</th><td className="tc-pym-pa-num mono">{zamanYaz(x.canli)}</td>{x.senaryo.map((v, i) => <td key={i} className="tc-pym-pa-num mono">{zamanYaz(v)}{(x.gec[i] ?? 0) > 0.05 && <><br /><span className="tc-pym-pa-kotu">{`${sayi(x.gec[i] ?? 0, 1)} sa geç`}</span></>}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="tc-pym-pa-kucuk">Altı çizili değer o satırdaki en iyisidir; renkli fark ilk sütuna göredir.</p>
    </Kart>
  );
}

// Bitişi planlar arasında değişen siparişler: planlar okunduysa emir bitişlerinden (termin gecikmesiyle), yoksa senaryoların etki özetinden.
function emirFarki(secili: SunucuSenaryosu[], planlar: Record<string, PlanCevabi | null>) {
  const pc = planlar.canli; const ps = secili.map((s) => planlar[String(s.id)] ?? null);
  if (!pc || ps.some((p) => !p)) return paEmirFarki(secili).map((x) => ({ ...x, gec: x.senaryo.map((): number | null => null) }));
  const tam = ps as PlanCevabi[];
  const bul = (p: PlanCevabi, j: string) => p.emirler.find((e) => e.emirNo === j) ?? null;
  const tum = new Set([...pc.emirler.map((e) => e.emirNo), ...tam.flatMap((p) => p.emirler.map((e) => e.emirNo))]);
  return [...tum].map((j) => {
    const c = bul(pc, j); const v = tam.map((p) => bul(p, j));
    const t = [c, ...v].map((e) => (e?.bitis ? Date.parse(e.bitis) : Number.NaN));
    const g = t.filter((x) => !Number.isNaN(x));
    return { emirNo: j, canli: c?.bitis ?? null, senaryo: v.map((e) => e?.bitis ?? null), gec: v.map((e) => (e ? gecikmeSaat(e.bitis, e.teslim) : null)),
      yay: g.length < t.length ? 1e9 : (Math.max(...g) - Math.min(...g)) / 3_600_000 };
  }).filter((x) => x.yay > 0.5).sort((a, b) => b.yay - a.yay).slice(0, 15);
}

export function Yapilanlar({ c, t0, canliVar }: { c: PlanlamaCalismasi | null; t0: string | null; canliVar: boolean }) {
  const bas = t0 ? Date.parse(t0) : 0;
  const l = (c?.iz ?? []).filter((x) => x.t > (Number.isNaN(bas) ? 0 : bas));
  return (
    <Kart baslik="Canlıdan sonra yapılanlar" simge="book" baslikEki={l.length ? <span className="tc-pym-pa-kucuk">{`${l.length} kayıt`}</span> : undefined}>
      {l.length ? (
        <ul className="tc-pym-pa-iz">
          {l.slice(0, 12).map((x, i) => (
            <li key={`${x.t}-${i}`}><span><b>{x.ne}</b>{x.ayrinti ? ` · ${x.ayrinti}` : ''}</span><small>{`${x.kim} · ${x.sayfa || ''} · ${zamanYaz(new Date(x.t).toISOString())}`}</small></li>
          ))}
        </ul>
      ) : <p className="tc-pym-pa-kucuk">{canliVar ? 'Canlıya alındıktan sonra değişiklik yapılmadı.' : 'Henüz kayıt yok.'}</p>}
    </Kart>
  );
}
