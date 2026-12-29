import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { KAYIT_GITMEDI, KAYIT_REDDI_OLAYI } from '../../../../../../arkon/web/src/data/gonderim-hatasi.ts';
import { aqlPlani } from '../../../../../../arkon/web/src/data/muayene-lotu.ts';
import { numuneReddiEksigi, numuneTeslimi, yoldaMi } from '../../../../../../arkon/web/src/data/numune.ts';
import { Link } from 'react-router-dom';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { useKaliteKuyrugu, useTerminalFormlari } from '../../../kalite-merkezi/disari.ts';
import { sayi, iki } from '../cekirdek/bicim.ts';
import { useArkon } from '../veri/baglam.ts';
import { AdetAlani, SayimBolumu, type KaliteSayimi } from './KaliteSayimi.tsx';
import { NumuneOlcumu, kmNumunesi } from './NumuneOlcumu.tsx';
import { FormSec } from './kalite-terminali/FormSec.tsx';
import { KararKuyrugu } from './kalite-terminali/KararKuyrugu.tsx';
import { kuyrukToplami } from './kalite-terminali/kurallar.ts';
import './kalite-terminali/kalite-terminali.css';
import { LOT_SINIFLARI, NUMUNE_KART_TESLIMI_OLAYI, kabulAdediOku, kabulAdediOnerisi, kaliteIstasyonuNumuneleri, lotKarariEksigi, lotKarariOku, lotSayisi, okutulanNumuneler, oncekiLotKararlari, yenidenSunumOku, type YenidenSunum } from './kurallar.ts';
import type { Is, KaliteNumunesi, LotKarari, LotSinifi, Result } from './tipler.ts';

// 564 1 b, 6 a, 600 a: kalite istasyonu terminalinin orta sütunu. Sayaç yerine iki iş: "Teslim al" ile gelen numunelerin Kabul/Red'i ve
// aktif işin lotunun Kabul/Red'i. Kararın kendisi Kalite Merkezi'nindir: numune kararı ilk parça kararı olarak, lot kararı lot kaydı olarak
// sunucuda Kalite Merkezi'ne yazılır; Arkon ayrı karar tutmaz. Red ölçü ve gerekçe ister; ölçüm kalite formundadır ("Ölç", 798).
// İlk parça numunesinin kararı Kalite Merkezi'nin uçlarıyla verilir: Kalite Merkezi'nde ya da bu terminalin karar kuyruğunda (2196-1 a).
// 2196, 2196-2 a: kuyruk "kalite-merkezi.onayla" işlemi olana, formlar "kalite-merkezi.yaz" işlemi olana görünür; yetki kart okutan kişinindir.
type Sekme = 'numune' | 'karar' | 'form';
// Bu terminalden verilen, sunucunun kaydı henüz görülmeyen lot kararı ve Kabul'le girilen adet. Adet kayıt gelince yazılır (AQL ile tutmayan
// ya da reddedilen kararın adedi yazılmaz).
const KAYIT_YOKLAMA_MS = 5000;
const PAKET_YOKLAMA_MS = 60_000;
// yeniden: yeniden karara sunulan ret kaydı (4816); belgede hâlâ o ret duruyorsa verilen kararın kaydı gelmemiştir.
interface VerilenKarar { pkgId: string; at: number; adet: number; kisi: string | null; yeniden: string | null }

export function KaliteGorunumu(p: {
  istasyon: string; is: Is; izinli: boolean; olcebilir: boolean; soyle: (metin: string, ton: 'ok' | 'stop') => void; okut?: (() => void) | null;
  sayim?: KaliteSayimi | null;
}) {
  const { soyle } = p;
  const verilenKarar = useState<VerilenKarar | null>(null);
  const verilenYaz = verilenKarar[1];
  // Sunucunun reddi (rol, eksik, AQL ile tutmayan karar) hangi sekme açık olursa olsun görünür ve verilen kararın beklemesini bitirir (4907).
  useEffect(() => {
    const f = (e: Event) => {
      const d = (e as CustomEvent<{ store?: string; msg?: string; kararAt?: unknown }>).detail;
      if (d?.store !== 'results' && d?.store !== 'requests') return;
      soyle(`${KAYIT_GITMEDI} · ${d.msg || ''}`, 'stop');
      if (d.kararAt !== undefined) verilenYaz((v) => (v?.at === d.kararAt ? null : v));
    };
    window.addEventListener(KAYIT_REDDI_OLAYI, f);
    return () => window.removeEventListener(KAYIT_REDDI_OLAYI, f);
  }, [soyle, verilenYaz]);
  const kuyruk = useKaliteKuyrugu();
  const formlar = useTerminalFormlari();
  const kuyrukYazisi = kuyruk.yukleniyor ? 'Karar kuyruğu' : `Karar kuyruğu · ${String(kuyrukToplami(kuyruk) ?? 'alınamadı')}`;
  const [sekme, sekmeYaz] = useState<Sekme>('numune');
  const sekmeler: { s: Sekme; ad: string; simge: 'target' | 'check' | 'clipboard-check' }[] = [
    { s: 'numune', ad: 'Numune ve lot', simge: 'target' },
    ...(kuyruk.onaylayabilir ? [{ s: 'karar' as const, ad: kuyrukYazisi, simge: 'check' as const }] : []),
    ...(formlar.yazabilir ? [{ s: 'form' as const, ad: 'Formlar', simge: 'clipboard-check' as const }] : []),
  ];
  const acik = sekmeler.some((x) => x.s === sekme) ? sekme : 'numune';
  return (
    <div className="tc-kt-ekran">
      {sekmeler.length > 1 ? (
        <div className="tc-kt-sekmeler" role="tablist" aria-label="Kalite istasyonu">
          {sekmeler.map((x) => (
            <button key={x.s} type="button" role="tab" aria-selected={acik === x.s} onClick={() => sekmeYaz(x.s)}><Simge ad={x.simge} boyut="k" />{x.ad}</button>
          ))}
        </div>
      ) : null}
      {acik === 'karar' ? <KararKuyrugu kuyruk={kuyruk} soyle={p.soyle} />
        : acik === 'form' ? <FormSec bolum={`${p.istasyon} · ${p.is.no}${p.is.op ? ` ${p.is.op}` : ''}`} soyle={p.soyle} />
          : <NumuneVeLot {...p} sayim={p.sayim ?? null} verilenKarar={verilenKarar} kuyrugaGec={kuyruk.onaylayabilir ? () => sekmeYaz('karar') : null} />}
    </div>
  );
}

function NumuneVeLot({ istasyon, is: o, izinli, olcebilir, soyle, kuyrugaGec, okut = null, sayim, verilenKarar }: {
  istasyon: string; is: Is; izinli: boolean; olcebilir: boolean; soyle: (metin: string, ton: 'ok' | 'stop') => void; kuyrugaGec: (() => void) | null;
  okut?: (() => void) | null; sayim: KaliteSayimi | null; verilenKarar: [VerilenKarar | null, Dispatch<SetStateAction<VerilenKarar | null>>];
}) {
  const { depo, kisi } = useArkon();
  const [numuneler, numunelerYaz] = useState<KaliteNumunesi[]>([]);
  const [sonuc, sonucYaz] = useState<Result | null>(null);
  const [olculen, olculenYaz] = useState<KaliteNumunesi | null>(null);
  const [gidiyor, gidiyorYaz] = useState(false);
  const pkgId = o.pkg?.id ?? null;
  const [verilen, verilenYaz] = verilenKarar;
  const yazilanKarar = useRef<number | null>(null);

  const yenile = useCallback(async () => {
    numunelerYaz(kaliteIstasyonuNumuneleri((await depo.DB.all('requests')) as KaliteNumunesi[], istasyon));
    sonucYaz(pkgId ? ((await depo.DB.get('results', pkgId)) as Result | undefined) ?? null : null);
  }, [depo, istasyon, pkgId]);
  useEffect(() => {
    void yenile();
    return depo.Bus.on((m) => {
      if (m.type === 'sample' || m.type === 'sample-result' || (m.type === '$merged' && (m.store === 'requests' || m.store === 'results')) || (m.type === '$db' && m.store === 'results' && m.id === pkgId)) void yenile();
    });
  }, [depo, pkgId, yenile]);
  // Reddedilen yazımın yerel kopyası sunucudakiyle tazelenir.
  useEffect(() => {
    const f = (e: Event) => { const store = (e as CustomEvent<{ store?: string }>).detail?.store; if (store === 'results' || store === 'requests') void yenile(); };
    window.addEventListener(KAYIT_REDDI_OLAYI, f);
    return () => window.removeEventListener(KAYIT_REDDI_OLAYI, f);
  }, [yenile]);
  // 4718: karar kaydı gelince kabul edilen adet adıma sağlam yazılır. Adet yazma anındaki kalanla sınırlanır (arada sayılan parça ikinci kez
  // yazılmaz); kimliği karar kaydınındır, aynı kararın adedi yeniden gönderilse de bir kez sayılır.
  const kayitli = lotKarariOku(sonuc);
  // İşin ilerleme yazımı sürerken okunan yerel kopyada karar yoktur (4907): verilen karar, belgede görünmese de kaydı gelene dek beklenir.
  const beklenen = verilen !== null && verilen.pkgId === pkgId ? verilen : null;
  const kayit = kayitli?.kayit !== undefined && kayitli.kayit.no !== beklenen?.yeniden ? kayitli.kayit : null;
  const kayitBekler = kayit === null && (kayitli !== null || beklenen !== null);
  // Bağlantı yokken verilen karar kuyruktan sonra gider ve bunu duyuran ileti yoktur: kayıt gelene dek belge aralıkla okunur.
  useEffect(() => {
    if (!kayitBekler) return undefined;
    const t = setInterval(() => { void yenile(); }, KAYIT_YOKLAMA_MS);
    return () => clearInterval(t);
  }, [kayitBekler, yenile]);
  useEffect(() => {
    if (beklenen === null || sonuc?.id !== beklenen.pkgId || kayit === null || yazilanKarar.current === beklenen.at) return;
    yazilanKarar.current = beklenen.at;
    verilenYaz(null);
    if (kayitli?.at !== beklenen.at) { soyle('Bu lot için önce başka bir karar kaydedilmiş; sizin kararınız yazılmadı', 'stop'); return; }
    const adet = Math.min(beklenen.adet, sayim?.kalan ?? 0);
    if (kayit.karar !== 'Kabul' || adet <= 0) return;
    // Sayım yazanın adıyla kaydedilir: arada başka kişi kart okuttuysa kararı verenin adedi onun adına yazılmaz.
    if (beklenen.kisi !== (kisi?.id ?? null) || sayim?.yaz?.(adet, `lot:${kayit.no}`) !== true) soyle(`Lot kabul edildi ama ${sayi(adet)} parça sağlam yazılamadı; Sayım bölümünden yazın`, 'stop');
  });

  // 5572: uygunsuzluğun kapandığını duyuran ileti yoktur; kabul edilmiş ama parçası kırmızı kalmış lotun paketi aralıkla okunur.
  const [okunanPaket, okunanPaketYaz] = useState<Is['pkg'] | null>(null);
  const izlenen = kayit?.karar === 'Kabul' && o.state !== 'done' && oncekiLotKararlari(sonuc).length > 0 && (kayit.uyari !== undefined || yenidenSunumOku(o.pkg, kayitli) !== null) ? pkgId : null;
  useEffect(() => {
    okunanPaketYaz(null);
    if (izlenen === null) return undefined;
    let gecerli = true;
    const oku = () => { void depo.DB.get('pkgs', izlenen).then((p) => { if (gecerli && p) okunanPaketYaz(p as Is['pkg']); }).catch(() => undefined); };
    oku();
    const t = setInterval(oku, PAKET_YOKLAMA_MS);
    return () => { gecerli = false; clearInterval(t); };
  }, [depo, izlenen, o.pkg]);

  // 3718 a: yoldaki numuneyi kalite teslim alır (refakat kartı okutarak ya da düğmeyle); damgayı sunucu yazar, ret iletisi KAYIT_REDDI ile gelir.
  const teslimAlabilir = izinli || olcebilir;
  const teslimAl = useCallback(async (r: KaliteNumunesi, yol: 'okutma' | 'dugme') => {
    if (!teslimAlabilir) return;
    // Damga sunucunundur (istemcinin yazdığını atar, kendi saatiyle yazar); yerel kopyadaki damga yalnız satırın sunucu yanıtını
    // beklemeden "Teslim alındı"ya geçmesi içindir, eşitlemede sunucununki yerine geçer.
    await depo.DB.put('requests', { ...r, teslimAl: yol, numuneTeslimAlindi: { at: Date.now(), kisi: kisi?.name ?? '', yol } });
    soyle(`Numune teslim alındı · ${r.no}`, 'ok');
    await yenile();
  }, [depo, kisi, soyle, teslimAlabilir, yenile]);
  useEffect(() => {
    const f = (e: Event) => {
      const ids = (e as CustomEvent<{ teslimIdler?: number[] }>).detail?.teslimIdler ?? [];
      for (const r of okutulanNumuneler(numuneler.filter(yoldaMi), ids)) void teslimAl(r, 'okutma');
    };
    window.addEventListener(NUMUNE_KART_TESLIMI_OLAYI, f);
    return () => window.removeEventListener(NUMUNE_KART_TESLIMI_OLAYI, f);
  }, [numuneler, teslimAl]);
  const yolda = numuneler.filter(yoldaMi);
  const gelen = numuneler.filter((r) => !yoldaMi(r));

  const numuneKarari = async (r: KaliteNumunesi, status: 'approved' | 'rejected', not: string) => {
    if (!izinli) return;
    const n: KaliteNumunesi = { ...r, status, decidedAt: Date.now(), decidedBy: kisi?.name ?? '', note: not.trim() };
    await depo.DB.put('requests', n);
    depo.Bus.send({ type: 'sample-result', reqId: r.id, id: r.pkgId, no: r.no, status, machine: r.machine });
    soyle(status === 'rejected' ? `Numune reddedildi · ${r.no}` : `Numune kabul edildi · ${r.no}`, status === 'rejected' ? 'stop' : 'ok');
    await yenile();
  };
  const lotKarariVer = async (lk: LotKarari, adet: number) => {
    if (!izinli || !pkgId) return;
    verilenYaz({ pkgId, at: lk.at, adet, kisi: kisi?.id ?? null, yeniden: lk.yeniden ?? null });
    gidiyorYaz(true);
    try {
      const res = ((await depo.DB.get('results', pkgId)) as Result | undefined) ?? ({ id: pkgId, no: o.no, meas: {}, pins: [] } as unknown as Result);
      await depo.DB.put('results', { ...res, lotKarari: lk, at: Date.now() });
      depo.Bus.send({ type: 'result', id: pkgId, no: o.no });
    } catch (h) {
      // Kuyruğa da alınamayan karar (cihaz deposu dolu, bağlantı yok) ret olayı üretmez: beklenecek kayıt yoktur, karar yeniden sorulur.
      verilenYaz((v) => (v?.at === lk.at ? null : v));
      soyle(`${KAYIT_GITMEDI} · ${h instanceof Error ? h.message : ''}`, 'stop');
    } finally { gidiyorYaz(false); }
    await yenile();
  };

  return (
    <div className="tc-ay1-kalite">
      {yolda.length ? (
        <section className="tc-ay1-toplu" aria-label="Yoldaki numuneler">
          <div className="tc-ay1-toplu-ust">
            <Simge ad="truck" boyut="k" /><span className="tc-ay1-ust-yazi">Yolda</span>
            <small className="tc-ay1-soluk">{sayi(yolda.length)} numune</small>
          </div>
          <div className="tc-ay1-not tc-ay1-okut-ipucu" role="note">
            <Simge ad="scan" boyut="k" /><span>Numunenin malzeme kartını okutun: yoldaki numune teslim alınır, ölçüm açılır.</span>
            {okut ? <Dugme tur="ikincil" simge="camera" onClick={okut}>Kamerayla okut</Dugme> : null}
          </div>
          {yolda.map((r) => <YoldakiNumune key={r.id} r={r} teslimAlabilir={teslimAlabilir} teslimAl={() => { void teslimAl(r, 'dugme'); }} />)}
        </section>
      ) : null}
      <section className="tc-ay1-toplu" aria-label="Gelen numuneler">
        <div className="tc-ay1-toplu-ust">
          <Simge ad={yolda.length ? 'cube' : 'target'} boyut="k" /><span className="tc-ay1-ust-yazi">{yolda.length ? 'Teslim alındı' : 'Gelen numuneler'}</span>
          <small className="tc-ay1-soluk">{gelen.length ? `${sayi(gelen.length)} numune bekliyor` : 'Bekleyen numune yok'}</small>
        </div>
        {gelen.map((r) => <NumuneSatiri key={r.id} r={r} izinli={izinli} kuyrugaGec={kuyrugaGec} olc={() => olculenYaz(r)} karar={(s, n) => { void numuneKarari(r, s, n); }} />)}
      </section>
      {olculen ? <NumuneOlcumu r={olculen} yazabilir={olcebilir} kapat={() => { olculenYaz(null); void yenile(); }} /> : null}
      {o.pkg && !o.empty ? <LotKarti key={pkgId} is={izlenen !== null && okunanPaket !== null ? { ...o, pkg: okunanPaket } : o} sonuc={sonuc} bekler={kayitBekler} izinli={izinli} sayim={sayim} ver={(lk, adet) => { void lotKarariVer(lk, adet); }} /> : null}
      {o.pkg && !o.empty && sayim ? <SayimBolumu key={`sayim-${o.pkg.id}-${String(sayim.iyi)}`} s={sayim} bekler={gidiyor || kayitBekler} reddedildi={kayitli?.karar === 'ret'} kararOnce={izinli && kayitli === null && !kayitBekler && !lotDurduruldu(o)} /> : null}
    </div>
  );
}

// Ölçüm Kalite Merkezi kaydındadır; sunucu numuneye ölçülen balon sayısını yazar (`kmOlculen`). Eski numune kendi sonucunu sayar.
const olculenSayisi = (r: KaliteNumunesi): number => { const n = (r as { kmOlculen?: unknown }).kmOlculen; return typeof n === 'number' ? n : Object.keys(r.results || {}).length; };
const teslimMetni = (r: KaliteNumunesi): string => {
  const t = numuneTeslimi(r);
  if (!t) return '';
  const z = new Date(t.at);
  return ` · teslim alındı ${iki(z.getHours())}:${iki(z.getMinutes())}${t.kisi ? ` · ${t.kisi}` : ''}`;
};
const ilkParcaNumunesi = (r: KaliteNumunesi): boolean => (r as { ilkParca?: unknown }).ilkParca === true;

function IlkParcaNotu({ kuyrugaGec }: { kuyrugaGec: (() => void) | null }) {
  const kaliteMerkezi = useYetki().var('sayfa.kalite-merkezi');
  if (kuyrugaGec) {
    return (
      <small role="note"><Simge ad="check" boyut="k" /> İlk parça kararı karar kuyruğunda · <button type="button" className="tc-kt-bag" onClick={kuyrugaGec}>Kuyruğu aç</button></small>
    );
  }
  return (
    <small role="note"><Simge ad="check" boyut="k" /> İlk parça kararı Kalite Merkezi'nde{kaliteMerkezi ? <> · <Link to="/kalite-merkezi">Kalite Merkezi'ni aç</Link></> : null}</small>
  );
}

// 3718 a: yoldaki numunede ölçüm ve karar yoktur; teslim alınınca "Teslim alındı" bölümüne geçer.
function YoldakiNumune({ r, teslimAlabilir, teslimAl }: { r: KaliteNumunesi; teslimAlabilir: boolean; teslimAl: () => void }) {
  const t = new Date(r.at);
  return (
    <div className="tc-ay1-kart" data-durum="yolda">
      <span className="tc-ay1-kart-govde">
        <b>{r.no} · {r.part}</b>
        <small>{r.machine} · gönderildi {iki(t.getHours())}:{iki(t.getMinutes())} · {sayi(r.items.length)} ölçü{r.reason ? ` · ${r.reason}` : ''}</small>
      </span>
      <span className="tc-ay1-kalite-dugmeler">
        {teslimAlabilir ? <Dugme tur="ikincil" simge="cube" onClick={teslimAl}>Teslim al</Dugme> : null}
      </span>
    </div>
  );
}

function NumuneSatiri({ r, izinli, kuyrugaGec, olc, karar }: {
  r: KaliteNumunesi; izinli: boolean; kuyrugaGec: (() => void) | null; olc: () => void; karar: (s: 'approved' | 'rejected', not: string) => void;
}) {
  const [red, redYaz] = useState(false);
  const [not, notYaz] = useState('');
  const olculen = olculenSayisi(r);
  const ilk = ilkParcaNumunesi(r);
  const eksik = numuneReddiEksigi(olculen, not);
  const t = new Date(r.at);
  return (
    <div className="tc-ay1-kart" data-durum={r.status === 'measuring' ? 'ayar' : undefined}>
      <span className="tc-ay1-kart-govde">
        <b>{r.no} · {r.part}</b>
        <small>{r.machine} · {iki(t.getHours())}:{iki(t.getMinutes())} · {r.status === 'measuring' ? 'ölçülüyor' : 'bekliyor'} · {sayi(olculen)} ölçü{r.reason ? ` · ${r.reason}` : ''}{teslimMetni(r)}</small>
        {ilk ? <IlkParcaNotu kuyrugaGec={kuyrugaGec} /> : null}
        {red ? (
          <>
            <textarea className="tc-ay1-kalite-not" rows={2} value={not} placeholder="Red gerekçesi" aria-label="Red gerekçesi" onChange={(e) => notYaz(e.target.value)} />
            {eksik ? <small className="tc-ay1-hata">{eksik}</small> : null}
          </>
        ) : null}
      </span>
      <span className="tc-ay1-kalite-dugmeler">
        {kmNumunesi(r) !== null ? <Dugme tur="ikincil" simge="ruler" onClick={olc}>Ölç</Dugme> : null}
        {izinli && !red && !ilk ? <Dugme simge="check" onClick={() => karar('approved', '')}>Kabul</Dugme> : null}
        {izinli && !red && !ilk ? <Dugme tur="tehlike" simge="x" onClick={() => redYaz(true)}>Red</Dugme> : null}
        {izinli && red ? <Dugme tur="tehlike" simge="x" disabled={!!eksik} onClick={() => karar('rejected', not)}>Reddet</Dugme> : null}
        {izinli && red ? <Dugme tur="ikincil" onClick={() => { redYaz(false); notYaz(''); }}>Vazgeç</Dugme> : null}
      </span>
    </div>
  );
}

function KararKaydi({ k }: { k: LotKarari }) {
  const ret = k.karar === 'ret';
  return (
    <div className="tc-ay1-kart" data-durum={ret ? 'durdu' : 'calisiyor'}>
      <Simge ad={ret ? 'x' : 'check'} />
      <span className="tc-ay1-kart-govde">
        <b>{ret ? 'Lot reddedildi' : 'Lot kabul edildi'}{k.kayit ? ` · ${k.kayit.no}` : ''}</b>
        <small>{[k.by, ...LOT_SINIFLARI.map((s) => (k.bulunan[s] === null ? null : `${s} ${k.bulunan[s]}`)), k.kayit?.redde ? `redde ${k.kayit.redde} parça` : null, k.N ? `yeniden sunulan ${sayi(k.N)} parça` : null, k.not].filter(Boolean).join(' · ')}</small>
      </span>
    </div>
  );
}

// 4816: reddedilen lottan kusurlular ayrılınca kalan parça yeniden karara girer.
const ayrilmadi = (k: LotKarari | null, N: number): boolean => k?.kayit?.adet !== undefined && N >= k.kayit.adet;
const AyrilmadiNotu = () => <div className="tc-ay1-not" role="note"><Simge ad="alert" boyut="k" /><span>Retten sonra kusurlu parça ayrılmadı.</span></div>;
function YenidenKarar({ sunum, yolda, degisti, ac }: { sunum: Pick<YenidenSunum, 'N' | 'kabulden'> | null; yolda: boolean; degisti: boolean; ac: () => void }) {
  if (sunum?.N === 0) return null;
  const kabulden = sunum?.kabulden;
  const neden = sunum === null || yolda ? 'Kalan adet okunuyor.'
    : kabulden?.engel ? kabulden.engel
    : sunum.N === 1 ? 'Tek parça kaldı, lot kararı verilmez: "Hatalı ayır" ile Kalite Merkezi\'ne gönderin.' : null;
  return (
    <>
      {degisti && neden === null ? <small className="tc-ay1-hata" role="status">Lotta şimdi {sayi(sunum!.N)} parça var; numuneye yeniden bakın.</small> : null}
      <div className="tc-ay1-kalite-dugmeler">
        <Dugme tur="ikincil" simge="rotate" disabled={neden !== null} onClick={ac}>{kabulden === undefined ? 'Ayıklandı, yeniden karar ver' : 'Yeniden karar ver'}</Dugme>
      </div>
      <small className="tc-ay1-soluk">{neden ?? (kabulden !== undefined ? `Kabul edilen lotun ${sayi(kabulden.kalkacak)} parçası stokta red duruyor; yeniden kabul edilince serbest kalır.` : `Kusurluları "Hatalı ayır" ile ayırın; kalan ${sayi(sunum!.N)} parça için yeni lot kararı verilir.`)}</small>
    </>
  );
}

// Lot muayenesi durdurulan parçada karar verilemez.
const lotDurduruldu = (o: Is): boolean => { const plan = aqlPlani(o.pkg); return !!plan && 'durduruldu' in plan; };

function LotKarti({ is: o, sonuc, bekler, izinli, sayim, ver }: {
  is: Is; sonuc: Result | null; bekler: boolean; izinli: boolean; sayim: KaliteSayimi | null; ver: (lk: LotKarari, adet: number) => void;
}) {
  const [metin, metinYaz] = useState<Record<LotSinifi, string>>({ Kritik: '', Majör: '', Minör: '' });
  const [not, notYaz] = useState('');
  const kayitli = lotKarariOku(sonuc);
  const sunum = yenidenSunumOku(o.pkg, kayitli);
  // 5572: kabul anındaki uyarı, bugünkü hâl biliniyorsa yazılmaz: uygunsuzluk o günden beri kapanmış olabilir. Hâli gösteren düğmeyi yalnız yetkili görür.
  const uyariEskidi = sunum?.kabulden !== undefined && (izinli || sunum.kabulden.engel === null);
  // 4816: yeniden karar, düğmeye basıldığı andaki ret ve adet içindir: adet değişirse alanlar kapanır, numuneye yeni adetle bakılır.
  const [acilan, acilanYaz] = useState<{ onceki: string; N: number } | null>(null);
  const yeniden = acilan !== null && sunum !== null && acilan.onceki === sunum.onceki && acilan.N === sunum.N ? sunum : null;
  const lotAdedi = yeniden?.N ?? o.target;
  const plan = aqlPlani(yeniden === null ? o.pkg : { tmi: { aql: yeniden.aql } });
  const yenidenAc = () => {
    if (sunum === null) return;
    metinYaz({ Kritik: '', Majör: '', Minör: '' });
    notYaz('');
    adetMetniYaz('');
    acilanYaz({ onceki: sunum.onceki, N: sunum.N });
  };
  const bulunan = Object.fromEntries(LOT_SINIFLARI.map((s) => [s, lotSayisi(metin[s])])) as Record<LotSinifi, number | null | 'hata'>;
  const eksik = (k: LotKarari['karar']) => lotKarariEksigi(k, bulunan, not);
  // Adet yalnız şu an yazılabiliyorsa sorulur; yazılamıyorsa karar yine verilir, kalan Sayım bölümünde görünür.
  const [adetMetni, adetMetniYaz] = useState('');
  const adetSorulur = sayim !== null && sayim.yaz !== null && sayim.kapali === null && sayim.kalan > 0;
  const oneri = adetSorulur ? kabulAdediOnerisi(sayim.kalan, bulunan, yeniden === null ? sayim.ayrilan : 0) : 0;
  const adet = adetSorulur ? kabulAdediOku(adetMetni, oneri, sayim.kalan) : 0;
  const gonder = (karar: LotKarari['karar']) => {
    if (eksik(karar) || (karar === 'kabul' && adet === 'hata')) return;
    ver({ karar, bulunan: bulunan as Record<LotSinifi, number | null>, not: not.trim() || null, at: Date.now(), ...(yeniden === null ? {} : { yeniden: yeniden.onceki, N: yeniden.N }) }, karar === 'kabul' && adet !== 'hata' ? adet : 0);
  };
  return (
    <section className="tc-ay1-toplu" aria-label="Lot kararı">
      <div className="tc-ay1-toplu-ust">
        <Simge ad="layers" boyut="k" /><span className="tc-ay1-ust-yazi">Lot kararı · {o.no}</span>
        <small className="tc-ay1-soluk">{yeniden === null ? 'Lot' : 'Yeniden sunulan lot'} {sayi(lotAdedi)} parça</small>
      </div>
      {plan && 'durduruldu' in plan ? (
        <div className="tc-ay1-not" role="status"><Simge ad="alert" boyut="k" /><span>Bu parçanın lot muayenesi Kalite Merkezi'nde durduruldu; düzeltici faaliyet kapanınca plan gelir.</span></div>
      ) : plan ? (
        <small className="tc-ay1-soluk">Kalite Merkezi AQL planı: numune {sayi(Math.min(plan.n, lotAdedi))} parça, kabul (Ac) {plan.ac}{plan.re !== null ? `, red (Re) ${plan.re}` : ''}</small>
      ) : (
        <small className="tc-ay1-soluk">{yeniden === null ? 'Bu paketin' : 'Yeniden sunulan lotun'} AQL planı yok; karar yine Kalite Merkezi'nin planıyla hesaplanır.</small>
      )}
      {oncekiLotKararlari(sonuc).map((k) => <KararKaydi key={k.at} k={k} />)}
      {kayitli?.kayit ? <KararKaydi k={kayitli} /> : null}
      {kayitli?.kayit?.uyari && !uyariEskidi ? <div className="tc-ay1-not" role="status"><Simge ad="alert" boyut="k" /><span>{kayitli.kayit.uyari}</span></div> : null}
      {izinli && !bekler && (kayitli?.kayit?.karar === 'Ret' || sunum !== null) && yeniden === null && o.state !== 'done' ? (
        <YenidenKarar sunum={sunum} yolda={sayim?.ayrilanYolda === true} degisti={acilan !== null && sunum !== null && acilan.onceki === sunum.onceki} ac={yenidenAc} />
      ) : null}
      {!bekler && yeniden !== null && ayrilmadi(kayitli, yeniden.N) ? <AyrilmadiNotu /> : null}
      {bekler ? (
        <small className="tc-ay1-soluk">Karar gönderildi · Kalite Merkezi kaydı bekleniyor</small>
      ) : kayitli?.kayit && yeniden === null ? null : izinli && !(plan && 'durduruldu' in plan) ? (
        <>
          <div className="tc-ay1-toplu-satir">
            {LOT_SINIFLARI.map((s) => (
              <label key={s} className="tc-ay1-toplu-alan" data-tur={s === 'Kritik' ? 'hurda' : undefined}>
                <span className="tc-ay1-ust-yazi">{s} kusurlu</span>
                <input className="tc-ay1-mono" inputMode="numeric" pattern="[0-9]*" value={metin[s]} placeholder="—" aria-label={`Bulunan ${s} kusurlu`}
                  onChange={(e) => metinYaz((m) => ({ ...m, [s]: e.target.value }))} />
              </label>
            ))}
          </div>
          {yeniden === null && sayim !== null && sayim.ayrilan > 0 ? <small className="tc-ay1-soluk" role="note">{sayi(sayim.ayrilan)} parça {sayim.hataliAdi === 'Hatalı' ? 'hatalı' : 'hurda'} ayrıldı; bulunan kusurlu sayısına onları da yazın.</small> : null}
          <textarea className="tc-ay1-kalite-not" rows={2} value={not} placeholder="Gerekçe (Red için zorunlu)" aria-label="Lot kararı gerekçesi" onChange={(e) => notYaz(e.target.value)} />
          {adetSorulur ? (
            <>
              <div className="tc-ay1-toplu-satir"><AdetAlani etiket="Kabul edilen adet" metin={adetMetni} oneri={oneri} degis={adetMetniYaz} /></div>
              {adet === 'hata' ? <small className="tc-ay1-hata">En çok {sayi(sayim.kalan)} parça kabul edilir.</small>
                : <small className="tc-ay1-soluk">Kabul edilince {sayi(adet)} parça adıma sağlam yazılır.</small>}
            </>
          ) : null}
          <div className="tc-ay1-kalite-dugmeler">
            <Dugme tur="birincil" simge="check" disabled={!!eksik('kabul') || adet === 'hata'} onClick={() => gonder('kabul')}>Kabul</Dugme>
            <Dugme tur="tehlike" simge="x" disabled={!!eksik('ret')} onClick={() => gonder('ret')}>Red</Dugme>
          </div>
          {eksik('ret') && eksik('kabul') ? <small className="tc-ay1-soluk">{eksik('kabul')}</small> : null}
        </>
      ) : !izinli ? <p className="tc-ay1-soluk tc-ay1-izin">Bu rol lot kararı veremez</p> : null}
    </section>
  );
}
