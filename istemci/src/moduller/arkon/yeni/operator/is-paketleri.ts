import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ArkonDeposu, Ileti } from '../veri/depo.ts';
import type { AnlikVardiya } from '../cekirdek/vardiya.ts';
import { durumEsitle, durumIletisi, durumunIsiMi, type DurumEsitleme } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { kaliteMerkeziNumuneYamasi } from '../../../../../../arkon/web/src/data/ilk-parca.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { sonNumuneDurumu } from '../../../../../../arkon/web/src/data/numune.ts';
import { operatoreAcik } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import { bip } from '../cekirdek/ses.ts';
import { isKurallari, sinirYakin } from '../hazirlik/index.tsx';
import { gitmemisKayitVar } from './es-cihaz.ts';
import {
  bekleyenHaller, bekleyenSayimlar, devirNotuAnahtari, ekrandakiBiteniTut, eksikTakimTabanlari, ESKI_DEVIR_NOTU, etkinIsSirasi, gosterilecekDevir,
  ilkParcaKalemleri, kararOzeti, KAYIT_ILETISI_BEKLEME_MS, kayitIletisiYenilemeIster, kuyrukSonrasiOkunur, paketIletisiYenilemeIster, paketleriBirlestir,
  type DevirNotu,
} from './kurallar.ts';
import type { Cagri, Is, Pkg, Result, SampleRequest } from './tipler.ts';
import type { CanliEkran, Devir, Pencereler, Say, Yaz } from './operator-ortak.ts';

interface IsPaketleriGirdisi {
  onizleme: string | null;
  depo: ArkonDeposu;
  telefon: boolean;
  pv: boolean;
  MACHINE: string;
  siraHaliYaz: Yaz<{ isler: Is[]; ai: number }>;
  ai: number;
  islerYaz: (f: (l: Is[]) => Is[]) => void;
  isler: Is[];
  kendiligindenAcildi: MutableRefObject<boolean>;
  islerRef: MutableRefObject<Is[]>;
  ovYaz: Yaz<Pencereler | null>;
  cagriYaz: (t0: unknown, f: (c: Cagri) => Cagri) => void;
  handoverYaz: Yaz<Devir | null>;
  vardiya: AnlikVardiya;
  vardiyaBasiRef: MutableRefObject<number>;
  say: Say;
  autoRef: MutableRefObject<{ state: boolean; cnt: boolean }>;
}

// İstasyonun iş paketleri: okuma, listeye yazma, dosya indirme ve sunucu iletilerinin aboneliği.
export function useIsPaketleri({
  onizleme, depo, telefon, pv, MACHINE, siraHaliYaz, ai, islerYaz, isler, kendiligindenAcildi, islerRef, ovYaz, cagriYaz, handoverYaz, vardiya,
  vardiyaBasiRef, say, autoRef,
}: IsPaketleriGirdisi) {
  /* paketler */
  const pkgsRef = useRef<Record<string, Pkg>>({});
  const sonuclarRef = useRef<Record<string, Result>>({});
  const live = useRef<CanliEkran>({});
  const kuyruktanAcilan = useRef(new Set<string>());
  const [listeOkundu, listeOkunduYaz] = useState(false);
  const paketIletisiniSoyle = (msg: Ileti) => {
    if (msg.type === 'pkg' && msg['machine'] === MACHINE && !operatoreAcik(pkgsRef.current[String(msg['id'])] as Parameters<typeof operatoreAcik>[0])) return;
    if (msg.type === 'pkg') {
      bip('call');
      if (msg['machine'] === MACHINE) say(`${Number(msg['version']) > 1 ? 'Paket güncellendi: ' : 'Yeni iş paketi: '}${String(msg['no'])} · Rev ${String(msg['rev'])}`, 'layers', 'hazard');
      else say(`${String(msg['machine'])} için iş terminale gönderildi · bu makine değil`, 'layers', 'idle');
    }
    if (msg.type === 'pin-resolved') say(`Hazırlık notunu yanıtladı: ${String(msg['reply'] || 'çözüldü')}`, 'check', 'run');
  };
  // Art arda okumaların cevabı ters sırada gelebilir: sonra başlamış okuma ekrana yazıldıysa öncekinin eski listesi yazılmaz. Ağ kesilince
  // okunan cihaz kopyası yeni sayılmaz: sunucunun geç gelen cevabını düşürmez, okuması sürerken yazılan sunucu listesinin de üstüne yazılmaz.
  const okumaNo = useRef({ baslayan: 0, yazilan: 0 });
  const loadPkgs = async (msg?: Ileti) => {
    const no = ++okumaNo.current.baslayan, baslarkenYazilan = okumaNo.current.yazilan;
    // Kuyruk paketlerden önce okunur: kayıt iki okuma arasında giderse CORE'un sayısında ya da burada görünür, ikisinden de düşmez.
    const once = pv ? [] : await depo.Log.bekleyenler();
    const bekleyen = bekleyenSayimlar(once);
    const haller = bekleyenHaller(once);
    const pk = (await depo.DB.all('pkgs')) as Pkg[];
    const rs = Object.fromEntries(((await depo.DB.all('results')) as Result[]).map((r) => [r.id, r]));
    const kuyruk = pv ? [] : await depo.Log.bekleyenler();
    const gitmemis = new Set(pk.flatMap((p) => (gitmemisKayitVar(kuyruk, p.id) ? [p.id] : [])));
    const rq = pv ? [] : ((await depo.DB.all('requests').catch(() => [])) as SampleRequest[]);
    const kopya = depo.DB.aynadanMi(pk);
    if (kopya ? okumaNo.current.yazilan !== baslarkenYazilan : no < okumaNo.current.yazilan) { if (msg) paketIletisiniSoyle(msg); return; }
    if (!kopya) okumaNo.current.yazilan = no;
    pkgsRef.current = Object.fromEntries(pk.map((p) => [p.id, p]));
    for (const p of pk) if (kuyrukSonrasiOkunur(p, bekleyen)) kuyruktanAcilan.current.add(p.id);
    sonuclarRef.current = rs;
    // Kalitede bekleyen numune ve son ret yenilemede de görünür; ekranda canlı numune durumu varsa ona dokunulmaz.
    const numuneli = (l: Is[]) => l.map((x) => {
      if (!x.pkg || x.pendingReq || x.lastDecision) return x;
      const d = sonNumuneDurumu(rq, x.pkg.id, x.pkg.plan);
      return d ? ({ ...x, ...d } as Is) : x;
    });
    // Kalite Merkezi'nin ilk parça kararı kalitede bekleyen ilk parça numunesini terminalde kapatır (Arkon numune kaydı açık kalsa da).
    const kmKararli = (l: Is[]) => l.map((x) => {
      const y = x.pkg ? kaliteMerkeziNumuneYamasi(x, x.pkg, ilkParcaKalemleri(x).map((b) => b.id)) : null;
      return y ? ({ ...x, ...y } as Is) : x;
    });
    // Sayacı olmayan takımlar işin şimdiki sayısının ömre göre tabanıyla başlar (kayda değişiklik olarak yazılmaz).
    const takimli = (l: Is[]) => l.map((x) => { if (!x.pkg || pv) return x; const t = eksikTakimTabanlari(x, isKurallari(x.pkg).prod.tools); return t ? { ...x, toolsAt: t } : x; });
    siraHaliYaz(({ isler: prev, ai: onceki }) => {
      const etkin = prev[onceki];
      const etkinAnahtar = etkin ? siraAnahtari(etkin) : null;
      const okunan = takimli(kmKararli(numuneli(paketleriBirlestir(prev, pk, rs, MACHINE, onizleme, vardiyaBasiRef.current, gitmemis, bekleyen, haller))));
      const nx = pv ? okunan : ekrandakiBiteniTut(okunan, etkin, rs, vardiyaBasiRef.current);
      const idx = pv ? 0 : etkinIsSirasi(nx, siraAnahtari, etkinAnahtar, onceki);
      if (etkinAnahtar !== null && !nx.some((x) => siraAnahtari(x) === etkinAnahtar)) kendiligindenAcildi.current = true;
      // 4695: bitişi CORE'da geri alınan ekrandaki iş açılır; duraklama kaydını sunucu yazdı, buradan ikincisi gitmez.
      if (etkin && etkin.state === 'done' && nx[idx]?.state === 'paused' && siraAnahtari(nx[idx]) === etkinAnahtar) autoRef.current.state = true;
      return { isler: nx, ai: idx };
    });
    listeOkunduYaz(true);
    if (msg) paketIletisiniSoyle(msg);
  };
  const loadRef = useRef(loadPkgs);
  loadRef.current = loadPkgs;
  // 4059 a: vardiya değişince önceki vardiyada biten işler listeden kalkar; liste yeni vardiya başıyla yeniden kurulur.
  const yuklenenVardiya = useRef(vardiya.s);
  useEffect(() => {
    if (yuklenenVardiya.current === vardiya.s) return;
    yuklenenVardiya.current = vardiya.s;
    void loadRef.current().catch(() => undefined);
  }, [vardiya.s]);
  // Bu istasyonun işlerinin dosyaları arka planda cihaza iner (karar 726 a): açık iş önce, sonra kuyruk. Öteki istasyonların paketi
  // indirilmez: cihaz sınırı aşılınca silinip yeniden inmesin.
  const indirmeAnahtari = ai + '|' + isler.map((x) => (x.pkg ? x.pkg.id + ':' + x.pkg.version : '')).join(',');
  useEffect(() => {
    if (pv || telefon) return;
    depo.dosyalariIndir([isler[ai], ...isler.filter((_, i) => i !== ai)].flatMap((x) => (x && x.pkg ? [x.pkg] : [])));
  }, [indirmeAnahtari, telefon]);

  useEffect(() => {
    void (async () => {
      await loadRef.current().catch(() => undefined);
      if (!pv) {
        const [kendi, eski] = await Promise.all([devirNotuAnahtari(MACHINE), ESKI_DEVIR_NOTU].map((k) => depo.DB.get('kv', k).catch(() => null) as Promise<DevirNotu | null>));
        handoverYaz(gosterilecekDevir(kendi, eski, Date.now()));
      }
    })();
    if (pv) return;
    let kayitBekleyen: ReturnType<typeof setTimeout> | null = null;
    const birak = depo.Bus.on((m) => {
      if (kayitBekleyen === null && kayitIletisiYenilemeIster(m, MACHINE, pkgsRef.current)) {
        kayitBekleyen = setTimeout(() => { kayitBekleyen = null; void loadRef.current().catch(() => undefined); }, KAYIT_ILETISI_BEKLEME_MS);
      }
      if (m.type === 'pkg' && !paketIletisiYenilemeIster(m['machine'], m['id'], MACHINE, pkgsRef.current)) {
        bip('call');
        say(`${String(m['machine'])} için iş terminale gönderildi · bu makine değil`, 'layers', 'idle');
      } else if (m.type === 'pkg' || m.type === 'pkg-removed' || m.type === 'pin-resolved') void loadRef.current(m);
      if (m.type === 'pkg-order' && m['machine'] === MACHINE) void loadRef.current();
      if (m.type === '$merged' && (m.store === 'results' || m.store === 'pkgs')) void loadRef.current();
      // 4695: burada bitmiş görünen işin sonucu CORE'da değişti (bitiş başka terminalden ya da emir sayfasından geri alındı).
      if (m.type === '$db' && m.store === 'results' && islerRef.current.some((x) => x.state === 'done' && x.pkg?.id === m['id'])) void loadRef.current();
      if (m.type === 'mc' && m['st'] === MACHINE) live.current.mcData?.(m);
      if (m.type === 'call-ack' && m['machine'] === MACHINE) {
        bip('call');
        cagriYaz(m['t0'], (x) => ({ ...x, stage: Math.max(x.stage, 1), who: String(m['who']), times: [...x.times, Date.now()], msgs: [...x.msgs, { from: 'them', text: `${String(m['who'])} çağrıyı aldı · geliyor`, at: Date.now() }] }));
      }
      if (m.type === 'sample-result' && m['machine'] === MACHINE) void onSampleRef.current(m);
      const ds = durumIletisi(m, MACHINE);
      if (ds) onTmiDurumRef.current(ds);
    });
    return () => { birak(); if (kayitBekleyen !== null) clearTimeout(kayitBekleyen); };
  }, []); // eslint olmayan bağımlılık: abonelik ekran ömrünce bir kez kurulur

  // Makine devralındı: TMI'deki hâl gelir, ekran ona eşitlenir; eşitleme yeni durum kaydı yazmaz.
  const onTmiDurum = (ds: DurumEsitleme) => {
    const a = live.current.o;
    if (a && durumunIsiMi(a, ds) && a.state !== ds.state) {
      autoRef.current.state = true;
      // 4649 3a: devredilen iş CORE'da "Başka cihaza devredildi" nedeniyle durur (neden pasifse eski duraklatma gelir).
      if (a.state === 'running' && (ds.state === 'stopped' || ds.state === 'paused')) say(`Makine başka cihaza devredildi · iş ${ds.state === 'stopped' ? 'durduruldu' : 'duraklatıldı'}`, 'alert', 'hazard', { islem: true });
    }
    islerYaz((l) => durumEsitle(l, ds));
  };
  const onTmiDurumRef = useRef(onTmiDurum);
  onTmiDurumRef.current = onTmiDurum;

  const onSampleResult = async (m: Ileti) => {
    const rq = await depo.DB.get('requests', String(m['reqId'])) as SampleRequest | null;
    if (!rq) return;
    const paket = Object.values(pkgsRef.current).find((p) => p.id === rq.pkgId);
    const plan = paket?.plan || [];
    const { kotuMetni, olcumler } = kararOzeti(rq, plan);
    islerYaz((l) => l.map((x) => (x.pkg && x.pkg.id === rq.pkgId
      ? { ...x, meas: { ...x.meas, ...olcumler }, pendingReq: null, pendingItems: null, lastDecision: { status: rq.status, bad: kotuMetni, note: rq.note ?? '', at: Date.now() } }
      : x)));
    const QR = isKurallari(paket).q;
    const L = live.current;
    if (rq.status === 'rejected') {
      bip('nok');
      // 564 7 a: kalite reddi makineyi durdurmaz; durdurmak operatörün kararıdır (eski 'stop' kuralı uyarı olur).
      if (QR.nok === 'call') {
        const k = CAGRI_EKIPLERI.find((c) => c.k === 'kalite');
        if (k) L.startCall?.(k);
        say(`Kalite RED · kalite çağrıldı · ${kotuMetni}`, 'x', 'stop', { islem: true });
      } else say(`Kalite RED · ${kotuMetni}`, 'x', 'stop', { islem: true, action: { l: 'Durdur', fn: () => ovYaz('reason') } });
    } else {
      bip('ok');
      say(rq.status === 'deviation' ? 'Sapma izni ile onaylandı' : `Kalite onayladı · ${rq.items.length} ölçü uygun`, 'check', 'run');
      const kenar = rq.items.map((id) => ({ b: plan.find((q) => q.id === id), r: rq.results[id] }))
        .filter((x) => x.b && x.r && x.r.ok && sinirYakin(x.b, x.r.v, QR.band));
      if (kenar.length) {
        setTimeout(() => say(`Sınıra yakın: ${kenar.map((x) => `${x.b!.nom} = ${String(x.r!.v)} (%${sinirYakin(x.b, x.r!.v, QR.band)})`).join(', ')} · takımı kontrol et`, 'alert', 'hazard'), 3000);
      }
    }
  };
  const onSampleRef = useRef(onSampleResult);
  onSampleRef.current = onSampleResult;
  return {
    pkgsRef, sonuclarRef, live, kuyruktanAcilan, listeOkundu, loadRef,
  };
}
