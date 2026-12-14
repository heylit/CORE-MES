import { useCallback, useEffect, useState } from 'react';
import { kayitIlgili, seyrelt } from '../../../../../../arkon/web/src/data/log-tepki.ts';
import { yuzdeMetni } from '../../../../../../arkon/web/src/data/yuzde.ts';
import type { LogCall, LogCount, LogEvent, Maint, Pkg, Result } from '../../../../../../arkon/shared/model.ts';
import { DurumKutusu, Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { dakikaMetni, sayi } from '../cekirdek/bicim.ts';
import { useArkon, useSimdi } from '../veri/baglam.ts';
import { anlikVardiyasi, cagrilariTopla, panoOzeti, type PanoVerisi, type Renk } from './kurallar.ts';
import { DikkatPaneli } from './DikkatPaneli.tsx';
import { IstasyonTablosu } from './IstasyonTablosu.tsx';
import { IsMerkeziSuzgeci, SayfaCercevesi, useTesisSecimi } from './ortak.tsx';

// Fabrika panosu (pano-planlama.ts BoardApp): bütün istasyonlar canlı, vardiya OEE'si, açık çağrı ve arıza, yaklaşan planlı duruş; TV modu.
// 3885 B: üstte özet şeridi, solda iş merkezine göre gruplu istasyon tablosu (veri ızgarası), sağda "Dikkat isteyenler" paneli.

export function PanoSayfasi() {
  const { depo, ayarlar } = useArkon();
  const [wc, wcYaz, ortakTesis] = useTesisSecimi('boardWc');
  const [tv, tvYaz] = useState(false);
  const [d, dYaz] = useState<PanoVerisi | null>(null);
  const simdi = useSimdi(5000);

  const ayarlarRef = useAyarRef(ayarlar);
  const yukle = useCallback(async () => {
    const t = Date.now();
    const sh = anlikVardiyasi(ayarlarRef.current, t);
    try {
      const [ev, cn, calls, pk, rs, mt] = await Promise.all([
        depo.Log.query('events', { from: t - 3 * 864e5, limit: 20000 }), depo.Log.query('counts', { from: sh.s, limit: 20000 }),
        depo.Log.query('calls', { from: t - 12 * 3600e3, limit: 5000 }), depo.DB.all('pkgs'), depo.DB.all('results'), depo.DB.all('maint'),
      ]);
      dYaz({
        ev: ev as unknown as LogEvent[], cn: cn as unknown as LogCount[], calls: cagrilariTopla(calls as unknown as LogCall[]), pk: pk as Pkg[],
        rs: Object.fromEntries((rs as Result[]).map((r) => [r.id, r])), mt: mt as Maint[], sh, at: t,
      });
    } catch { /* okunamayan tur bir sonraki yenilemede tekrar denenir */ }
  }, [depo, ayarlarRef]);
  useEffect(() => {
    void yukle();
    const s = seyrelt(() => { void yukle(); }, 300);
    const birak1 = depo.Log.on((k) => { if (kayitIlgili(k, null, ['events', 'counts', 'calls'], null)) s.tetikle(); });
    const birak2 = depo.Bus.on((m) => { if (/^(call|progress|pkg|maint|downs|cfg)/.test(m.type) || m.type === '$log') s.tetikle(); });
    const t = setInterval(() => { void yukle(); }, 20000);
    return () => { birak1(); birak2(); s.birak(); clearInterval(t); };
  }, [depo, yukle]);

  // TV modunda yalnız pano ekranı kaplar: kabuk (yan menü, üst bant), Arkon'un gezinmesi ve çağrı bandı panonun altında
  // kalır, yazılar büyür (eski html.tv). Tam ekran belgeye istenir ki gövdeye açılan bildirimler de görünsün; tarayıcı izin
  // vermezse katman yine ekranı kaplar. Tarayıcının kendi çıkışı (Escape, F11) TV modunu da kapatır.
  useEffect(() => {
    document.documentElement.classList.toggle('tc-ay-tv', tv);
    return () => document.documentElement.classList.remove('tc-ay-tv');
  }, [tv]);
  useEffect(() => {
    if (!tv) return undefined;
    const degisti = () => { if (!document.fullscreenElement) tvYaz(false); };
    const tus = (o: KeyboardEvent) => { if (o.key === 'Escape' && !document.fullscreenElement) tvYaz(false); };
    document.addEventListener('fullscreenchange', degisti);
    window.addEventListener('keydown', tus);
    return () => { document.removeEventListener('fullscreenchange', degisti); window.removeEventListener('keydown', tus); };
  }, [tv]);
  useEffect(() => () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); }, []);

  const tvDegistir = () => {
    const ac = !tv;
    tvYaz(ac);
    const kok = document.documentElement;
    if (ac && typeof kok.requestFullscreen === 'function' && !document.fullscreenElement) void kok.requestFullscreen().catch(() => undefined);
    else if (!ac && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  };

  const o = d ? panoOzeti(d, simdi, ayarlar, wc) : null;
  const ek = <Dugme simge="expand" onClick={tvDegistir}>{tv ? 'TV modundan çık' : 'TV modu'}</Dugme>;
  return (
    <div className="tc-ay-tv-kap" data-tv={tv || undefined}>
      <SayfaCercevesi simge="grid" baslik="Fabrika panosu" renk="run" ek={ek} tam={tv}>
        {ortakTesis && !tv ? null : <div className="tc-ay3-arac"><IsMerkeziSuzgeci deger={wc} degistir={wcYaz} /></div>}
        <div className="tc-ay3-ozet tc-ay3-pano-ozet" role="group" aria-label="Vardiya özeti" tabIndex={0}>
          {d?.sh.tanimsiz
            ? <VardiyaTanimsiz />
            : <OzetKutu ust={`OEE · Vardiya ${d ? d.sh.name : ''}`} renk="hazard" deger={yuzdeMetni(o?.oee)} alt={`K\u00a0${yuzdeMetni(o?.A)} · P\u00a0${yuzdeMetni(o?.P)} · Q\u00a0${yuzdeMetni(o?.Q)}`} />}
          <OzetKutu ust="Çalışıyor" renk="run" deger={String(o?.calisan ?? 0)} alt={`/ ${o?.karolar.length ?? 0} istasyon`} />
          <OzetKutu ust="Plansız duruş" renk="stop" deger={String(o?.plansiz ?? 0)} alt={`${dakikaMetni(o?.toplam.stop)} bu vardiya`} />
          <OzetKutu ust="Planlı duruş" renk="done" deger={String(o?.planli ?? 0)} alt="takvim + planlı neden" />
          <OzetKutu ust="Üretim · vardiya" deger={sayi(o?.toplam.good ?? 0)} alt={`${sayi(o?.toplam.scrap ?? 0)} hurda`} />
          <OzetKutu ust="Açık çağrı" renk={o?.acikCagrilar.length ? 'stop' : undefined} deger={String(o?.acikCagrilar.length ?? 0)}
            alt={o?.yukseltilen ? `${o.yukseltilen} yükseltildi` : 'yükseltilen yok'} />
        </div>
        {!o ? <DurumKutusu durum="yukleniyor" />
          : !o.karolar.length ? <DurumKutusu durum="bos" mesaj={depo.status().mode === 'server' ? 'İstasyon yok. İstasyonlar CORE\'da İstasyonlar sayfasından eklenir.' : 'İstasyon yok. Ayarlar › Tesis yapısı\'ndan istasyon ekleyin.'} />
          : (
            <div className="tc-ay3-pano-ana">
              <div className="tc-ay3-pano-tablo"><IstasyonTablosu karolar={o.karolar} simdi={simdi} /></div>
              <DikkatPaneli o={o} simdi={simdi} />
            </div>
          )}
      </SayfaCercevesi>
    </div>
  );
}

// Yükleme işlevi ayarlar değişince yeniden kurulmasın (abonelikler bozulmasın) diye son ayarlar ref'te tutulur.
function useAyarRef<T>(v: T): { current: T } {
  const [ref] = useState(() => ({ current: v }));
  ref.current = v;
  return ref;
}

function OzetKutu({ ust, deger, alt, renk }: { ust: string; deger: string; alt: string; renk?: Renk }) {
  return (
    <div className="tc-ay3-ozet-kutu" data-renk={renk}>
      <span className="tc-ay3-ozet-ust">{ust}</span><b>{deger}</b><small>{alt}</small>
    </div>
  );
}

export function VardiyaTanimsiz() {
  return (
    <div className="tc-ay3-ozet-kutu" role="status">
      <span className="tc-ay3-uyari"><Simge ad="alert" /> Vardiya tanımsız</span>
      <small>Aktif vardiya tanımlanmadığı için OEE ve vardiya süresi gösterilmiyor. Yönetici Ayarlar › Vardiyalar&apos;dan tanımlar.</small>
    </div>
  );
}
