import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Dugme, DurumKutusu, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { OLAY_YOK, eskiEkranYolu, useOlayAc, type PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { kokpitteGoster } from '../kokpitte.ts';
import { ekMesaiTezgahiMi, gunYaz, saatYaz } from '../maliyet/kurallar.ts';
import { Gecis, Sayfa } from '../ortak/sayfa/Sayfa.tsx';
import type { PlanVerisi } from '../tipler.ts';
import type { Arac } from './araclar.tsx';
import { kullanilabilirlik } from '../ufuk/kurallar.ts';
import { useKapasiteVerisi, type KapasiteVerisi } from './kanca.ts';
import { doluKademesi, kapasiteAra, kapasiteSatirlari, kaynakOku, sureOku, suzgeceUyar, type Aralik, type Boy, type KapasiteHucresi, type KapasiteSatiri, type Kaynak, type Suzgec } from './kurallar.ts';
import { KapasitePaneli } from './Panel.tsx';
import '../satis/satis.css';
import '../tedarik/tedarik.css';
import './kapasite.css';

// Kapasite: tezgâh, grup ya da kişi hangi gün ne kadar dolu; hücre günün işlerini ve ek mesaisini açar. Süre ve kaynak adrestedir.
const AracPenceresi = lazy(() => import('./araclar.tsx'));
const YillikPlan = lazy(async () => ({ default: (await import('../ufuk/YillikPlan.tsx')).YillikPlan }));
type Sure = Boy | 'yil';
const KAYNAK_ADI: Readonly<Record<Kaynak, string>> = { tezgah: 'Tezgâh', grup: 'Grup', kisi: 'Kişi' };

const aralikBasligi = (D: PlanVerisi, x: Aralik, boy: Boy): string[] => { const g = gunYaz(D, x.a).split(' '); return boy === 'gun' ? g : [g[0] ?? '', 'haftası']; };
function hucreNotu(h: KapasiteHucresi): string {
  const dolu = h.plansiz ? 'plan bu tarihe uzanmıyor' : h.yuzde === null ? 'çalışma yok' : `yüzde ${String(h.yuzde)} dolu, ${saatYaz(Math.max(0, h.acik - h.dolu))} boş`;
  return h.ek.length === 0 ? dolu : `${dolu}, ${String(h.ek.length)} ek mesai`;
}

function Izgara({ l, aralik, boy, kaynak, v, mesaiAcilir, secili, ac }: { l: readonly KapasiteSatiri[]; aralik: readonly Aralik[]; boy: Boy; kaynak: Kaynak; v: KapasiteVerisi; mesaiAcilir: boolean; secili: { id: string; a: number } | null; ac: (id: string, a: number) => void }) {
  const D = v.c.D; const baslik = (x: Aralik): string[] => aralikBasligi(D, x, boy);
  return (
    <>
      <ul className="tc-ypt-aciklama"><li>Çalışma saatinin dolu yüzdesi. <i data-kd="3">Turuncu</i> dolmak üzere, <i data-kd="4">kırmızı</i> tam dolu; <b>+</b> ek mesai var. Boş hücrede çalışma yok{mesaiAcilir ? '; basınca ek mesai açılır' : ''}.</li>{boy === 'hafta' && kaynak === 'grup' && <li>Yüzde çalışma saatinin tamamına göredir; Uzun dönem yük yüzde {String(Math.round(kullanilabilirlik(D)))} kullanılabilirlikle hesaplar, orada daha yüksek çıkar.</li>}</ul>
      <div className="tc-ypt-kap" tabIndex={0} role="group" aria-label={boy === 'gun' ? '14 günlük doluluk' : '8 haftalık doluluk'}>
        <table className="tc-ypt-gunler tc-ypk-izgara" data-boy={boy}>
          <thead><tr><th>{KAYNAK_ADI[kaynak]}</th>{aralik.map((x) => <th key={x.a} data-bugun={x.bugun ? '' : undefined}>{baslik(x).map((p) => <span key={p}>{p}</span>)}</th>)}</tr></thead>
          <tbody>
            {l.map((r) => (
              <tr key={r.id}>
                <th scope="row"><b>{r.ad}</b>{r.alt !== '' && <small>{r.alt}</small>}</th>
                {r.h.map((h) => {
                  const acik = secili?.id === r.id && secili.a === h.a; const not = hucreNotu(h);
                  return (
                    <td key={h.a}>
                      <button type="button" data-kd={h.yuzde === null ? undefined : doluKademesi(h.yuzde)} data-acik={acik ? '' : undefined} aria-expanded={acik} title={not}
                        aria-label={`${r.ad}, ${baslik(h).join(' ')}: ${not}`} onClick={() => { ac(r.id, h.a); }}>{h.yuzde !== null && `%${String(h.yuzde)}`}{h.ek.length > 0 && <b> +</b>}</button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Kapasite(o: PlanlamaEkranOzellikleri) {
  const v = useKapasiteVerisi(o); const [sorgu, sorguYaz] = useSearchParams(); const git = useNavigate(); const olayAc = useOlayAc();
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi'); const [ara, araYaz] = useState(''); const [acik, acikYaz] = useState<{ id: string; a: number } | null>(null); const [arac, aracYaz] = useState<Arac | null>(null);
  const sure: Sure = sureOku(sorgu.get('sure')); const kaynak = kaynakOku(sorgu.get('kaynak')); const boy: Boy = sure === 'hafta' ? 'hafta' : 'gun';
  const satirlar = useMemo(() => (v === null ? [] : kapasiteSatirlari({ ...v, kaynak, boy })), [v, kaynak, boy]);
  const kapat = useCallback((): void => { acikYaz(null); }, []);
  const aramada = ara.trim() !== ''; const l = v === null ? [] : aramada ? kapasiteAra(satirlar, ara, v.adlar.emir) : satirlar.filter((r) => suzgeceUyar(r, suzgec));
  const r = acik === null ? undefined : satirlar.find((x) => x.id === acik.id); const h = r?.h.find((x) => x.a === acik?.a);
  const adres = (d: { sure?: Sure; kaynak?: Kaynak }): void => {
    // Kişiye ek mesai buradan açılmaz; süzgeci de yoktur.
    if (d.kaynak === 'kisi' && suzgec === 'ek') suzgecYaz('hepsi');
    sorguYaz((q) => {
      const s = new URLSearchParams(q);
      if (d.sure !== undefined) { if (d.sure === 'gun') s.delete('sure'); else s.set('sure', d.sure); }
      if (d.kaynak !== undefined) { if (d.kaynak === 'tezgah') s.delete('kaynak'); else s.set('kaynak', d.kaynak); }
      return s;
    }, { replace: true });
  };
  const ac = (id: string, a: number): void => { acikYaz(acik?.id === id && acik.a === a ? null : { id, a }); };
  const aralik = satirlar[0]?.h ?? [];
  const csv = (): void => {
    if (v === null) return;
    csvIndir('kapasite', [KAYNAK_ADI[kaynak], 'Açıklama', ...aralik.map((x) => `${aralikBasligi(v.c.D, x, boy).join(' ')}, dolu %`)], l.map((x) => [x.ad, x.alt, ...x.h.map((y) => y.yuzde)]));
  };
  const aracOgesi = (anahtar: Arac, baslik: string, simge: MenuOgesi['simge']): MenuOgesi => ({ anahtar, baslik, simge, sec: () => { aracYaz(anahtar); }, ...(v === null ? { pasif: true, pasifNedeni: 'Önce plan kurulmalı.' } : {}) });
  const diger: MenuOgesi[] = [
    ...(o.yetki.planYaz ? [{ anahtar: 'olay', baslik: 'Olay ekle', simge: 'plus' as const, sec: () => { olayAc?.('ariza'); }, ...(olayAc === null ? { pasif: true, pasifNedeni: OLAY_YOK } : {}) }] : []),
    aracOgesi('mesailer', 'Ek mesailer', 'clock'), aracOgesi('kurallar', 'Mesai kuralları ve kişi sayacı', 'book'), aracOgesi('yuk', 'Uzun dönem yük', 'chart'), aracOgesi('malzeme', 'Uzun dönem malzeme ihtiyacı', 'box'),
    ...(sure === 'yil' ? [] : [{ anahtar: 'csv', baslik: 'Listeyi indir (CSV)', simge: 'download' as const, sec: csv }]),
    { anahtar: 'eski-yuk', baslik: 'Eski görünüm: Yük haritası', simge: 'gauge', sec: () => { void git(eskiEkranYolu('ufuk')); } },
    { anahtar: 'eski-mesai', baslik: 'Eski görünüm: Ek mesai', simge: 'clock', sec: () => { void git(eskiEkranYolu('mesaiplan')); } },
  ];
  const cip = (k: Suzgec, ad: string) => ({ k, ad, n: satirlar.filter((x) => suzgeceUyar(x, k)).length });
  return (
    <Sayfa<Suzgec> baslik="Kapasite" o={o} secili={aramada ? null : suzgec} sec={(k) => { araYaz(''); kapat(); suzgecYaz(k); }}
      suzgecler={sure === 'yil' ? [] : [cip('hepsi', 'Hepsi'), { ...cip('dolu', boy === 'gun' ? 'Tam dolu günü olan' : 'Tam dolu haftası olan'), ton: 'hata' }, ...(kaynak === 'kisi' ? [] : [cip('ek', 'Ek mesaili')])]}
      ara={ara} araYaz={araYaz} araYeri={`${KAYNAK_ADI[kaynak]}, iş emri ara`} diger={diger}
      sag={(
        <>
          {sure !== 'yil' && <Gecis<Kaynak> etiket="Neyin doluluğu" secili={kaynak} sec={(k) => { kapat(); adres({ kaynak: k }); }} l={[['tezgah', 'Tezgâh', 'gauge'], ['grup', 'Grup', 'layers'], ['kisi', 'Kişi', 'user']]} />}
          <Gecis<Sure> etiket="Süre" secili={sure} sec={(s) => { kapat(); adres({ sure: s }); }} l={[['gun', '14 gün', 'clock'], ['hafta', '8 hafta', 'gantt'], ['yil', 'Yıl', 'chart']]} />
        </>
      )}
      kapat={kapat}
      panel={sure === 'yil' || v === null || r === undefined || h === undefined ? null : {
        ad: `${r.ad}, ${aralikBasligi(v.c.D, h, boy).join(' ')}`,
        icerik: <KapasitePaneli key={`${r.id}|${String(h.a)}`} r={r} h={h} boy={boy} kisi={kaynak === 'kisi'} v={v} o={o} kaynakAc={(id, a) => { adres({ kaynak: ekMesaiTezgahiMi(id) ? 'tezgah' : 'kisi' }); acikYaz({ id, a }); }} />,
      }}
    >
      {sure === 'yil' ? <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><YillikPlan {...o} /></Suspense>
        : v === null ? <div className="tc-ypt-bos"><DurumKutusu durum="bos" mesaj="Plan yok. Kurulunca tezgâhların doluluğu burada görünür." /><Dugme simge="target" onClick={() => { kokpitteGoster(o); }}>Kokpit&apos;e git</Dugme></div>
          : (
            <>
              {boy === 'hafta' && v.planDisi > 0 && <p className="tc-yp-soluk">{`${String(v.planDisi)} sipariş plana alınmadı; yükü burada sayılmıyor.`} <button type="button" className="tc-ypt-bag" onClick={() => { aracYaz('yuk'); }}>Uzun dönem yükü aç</button></p>}
              {l.length === 0
                ? <DurumKutusu durum="bos" mesaj={aramada ? 'Aramaya uyan kayıt yok.' : suzgec === 'dolu' ? 'Tam dolu olan yok.' : suzgec === 'ek' ? 'Planlı ek mesai yok.' : kaynak === 'kisi' ? 'Planda kişiyle yürüyen iş yok.' : 'Planda tezgâh yok.'} />
                : <Izgara l={l} aralik={aralik} boy={boy} kaynak={kaynak} v={v} mesaiAcilir={o.komut !== null && boy === 'gun' && kaynak === 'tezgah'} secili={acik} ac={ac} />}
            </>
          )}
      {arac !== null && v !== null && <Suspense fallback={null}><AracPenceresi arac={arac} v={v} o={o} kapat={() => { aracYaz(null); }} /></Suspense>}
    </Sayfa>
  );
}
