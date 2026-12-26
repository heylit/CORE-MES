import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { PlanOnTalep } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, DurumKutusu, useBildirim, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { OLAY_YOK, eskiEkranYolu, useOlayAc, type PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { kokpitteGoster } from '../kokpitte.ts';
import { kovaBasi } from '../malzeme/kurallar.ts';
import { gerekenGun, talepEksigi } from '../malzeme/liste.ts';
import { TALEP_YOLU } from '../malzeme/TopluPlan.tsx';
import { VERILEN_OKUNAMADI } from '../malzeme/kalan.ts';
import { isoGun } from '../malzeme/toplu-talep.ts';
import { Gecis, Hal, Sayfa, Uyari } from '../ortak/sayfa/Sayfa.tsx';
import { fasonGunYazisi } from '../satis/nedenler.ts';
import { gunYaz } from '../siparis/kurallar.ts';
import type { Arac } from './araclar.tsx';
import { GunTablosu } from './GunTablosu.tsx';
import { useTedarikVerisi, type TedarikVerisi } from './kanca.ts';
import { acilisListesi, listeOku, listeSayisi, listeyeUyar, tedarikAra, type Liste, type TedarikKaydi } from './kurallar.ts';
import { TedarikPaneli } from './Panel.tsx';
import '../satis/satis.css';
import './tedarik.css';

// Malzeme ve fason: planın dışarıdan beklediği malzeme ve parça; ne eksik, ne geç, kim ne yapmalı. Süzgeç ve görünüm adrestedir.
const AracPenceresi = lazy(() => import('./araclar.tsx'));
type Bakis = 'liste' | 'takvim';
const tarih = (v: TedarikVerisi, t: number | null): string => (t === null ? '—' : gunYaz(v.D, t));

// Talep satın almanın formuna malzeme, miktar ve gerekli günle dolu gider; kaydetmek kullanıcıdadır.
export function talepTaslagi(v: TedarikVerisi, l: readonly TedarikKaydi[]): PlanOnTalep[] {
  const { d, simdi } = v;
  if (d === null) return [];
  return l.flatMap(({ m, eylem }) => {
    const q = m === undefined ? 0 : talepEksigi(m, v.talepler?.get(m.kod) ?? 0);
    if (m === undefined || eylem !== 'talep' || q <= 0) return [];
    const g = gerekenGun(m);
    return [{
      kaynak: 'plan' as const, malzeme: { no: Number(m.kod), kod: d.kod(m.kod), ad: d.ad(m.kod) }, miktar: q, birim: d.birim(m.kod), gerekenTarih: isoGun(d.taban, g === null ? simdi : Math.max(kovaBasi(d.taban, 'gun', simdi), g)),
      emirler: [...new Set(m.isler.map(v.emirNo))], stokBilinmiyor: d.stok(m.kod) === null, hesap: { eksik: q, siparis: 0, talep: 0, yoksayilan: 0 },
    }];
  });
}
const gunuGir = (): void => { setTimeout(() => { document.querySelector<HTMLElement>(':is(.tc-yp-panel, .tc-yp-panel-ic) .tc-yps-fason input')?.focus(); }, 80); };

function Icerik({ v, o }: { v: TedarikVerisi; o: PlanlamaEkranOzellikleri }) {
  const [sorgu, sorguYaz] = useSearchParams(); const git = useNavigate(); const { bildir } = useBildirim(); const olayAc = useOlayAc();
  const [ara, araYaz] = useState(''); const [acik, acikYaz] = useState<{ id: string; ad: string } | null>(null); const [arac, aracYaz] = useState<Arac | null>(null);
  // Açılış listesi bir kez seçilir: son iş bitince liste kendiliğinden değişmesin.
  const [acilis] = useState(() => acilisListesi(v.kayitlar));
  const bakis: Bakis = sorgu.get('bakis') === 'takvim' ? 'takvim' : 'liste'; const secili: Liste = listeOku(sorgu.get('liste')) ?? (bakis === 'takvim' ? 'hepsi' : acilis);
  const aramada = ara.trim() !== ''; const l = aramada ? tedarikAra(v.kayitlar, ara, v.emirNo, v.D) : v.kayitlar.filter((x) => listeyeUyar(x, secili));
  const x = acik === null ? null : v.kayitlar.find((y) => y.id === acik.id) ?? null; const kapat = useCallback((): void => { acikYaz(null); }, []);
  const dusen = acik !== null && x === null ? acik.ad : null;
  useEffect(() => {
    if (dusen === null) return;
    acikYaz(null); bildir('bilgi', `${dusen} artık listede yok; ayrıntısı kapandı.`);
  }, [dusen, bildir]);
  const goster = (id: string): void => { const y = v.kayitlar.find((k) => k.id === id); if (y !== undefined) acikYaz({ id, ad: y.ad }); };
  const ac = (id: string): void => { if (acik?.id === id) acikYaz(null); else goster(id); };
  const adres = (d: { liste?: Liste; bakis?: Bakis }): void => {
    sorguYaz((q) => {
      const s = new URLSearchParams(q);
      if (d.liste !== undefined) s.set('liste', d.liste);
      if (d.bakis === 'liste') s.delete('bakis'); else if (d.bakis !== undefined) s.set('bakis', d.bakis);
      return s;
    }, { replace: true });
  };
  const talepAcar = o.yetki.islemVar('satin-alma.talep-ac'); const talepBekler = v.talepler === undefined;
  const talepAc = talepAcar ? (k: readonly TedarikKaydi[]): void => { void git(TALEP_YOLU, { state: { taslak: talepTaslagi(v, k) } }); } : null;
  // İşe verilen malzeme bilinmiyorsa miktar fazla olabilir: tek tek açılır, toplu açılmaz.
  const verilenYok = v.d !== null && v.d.k.kalan === null;
  const acil = v.kayitlar.filter((y) => y.eylem === 'talep' && y.ton === 'hata');
  const csv = (): void => {
    csvIndir('malzeme-ve-fason', ['Tür', 'Durum', 'Malzeme ya da fasoncu', 'Açıklama', 'Ayrıntı', 'Gereken gün', 'Fasondan geliş günü', 'Bekleyen iş emirleri'], l.map((y) => [
      y.tur === 'fason' ? 'Fason' : 'Malzeme', y.durum, y.ad, y.alt, y.ayrinti, y.gerekli === null ? null : tarih(v, y.gerekli), y.f === undefined || y.f.gun === null ? null : fasonGunYazisi(v.D, y.f), y.isler.map(v.emirNo).join(', '),
    ]));
  };
  const aracOgesi = (anahtar: Arac, baslik: string, simge: MenuOgesi['simge']): MenuOgesi => ({ anahtar, baslik, simge, sec: () => { aracYaz(anahtar); } });
  const diger: MenuOgesi[] = [
    ...(o.yetki.planYaz ? [{ anahtar: 'olay', baslik: 'Olay ekle', simge: 'plus' as const, sec: () => { olayAc?.('ariza'); }, ...(olayAc === null ? { pasif: true, pasifNedeni: OLAY_YOK } : {}) }] : []),
    ...(verilenYok ? [] : [aracOgesi('toplu', 'Toplu talep hazırla', 'box')]), aracOgesi('one-cek', 'Öne çekme önerileri', 'truck'), aracOgesi('gunler', 'Tedarikçi geliş günleri', 'flag'), aracOgesi('butce', 'Malzeme bütçesi', 'lira'), aracOgesi('karar', 'Fason kararları', 'target'),
    { anahtar: 'csv', baslik: 'Listeyi indir (CSV)', simge: 'download', sec: csv },
    { anahtar: 'eski-malzeme', baslik: 'Eski görünüm: İhtiyaç ve satın alma', simge: 'box', sec: () => { void git(eskiEkranYolu('malzplan')); } },
    { anahtar: 'eski-termin', baslik: 'Eski görünüm: Terminler', simge: 'flag', sec: () => { void git(eskiEkranYolu('terminler')); } },
    { anahtar: 'eski-fason', baslik: 'Eski görünüm: Fason', simge: 'truck', sec: () => { void git(eskiEkranYolu('fasonplan')); } },
  ];
  const cip = (k: Liste, ad: string) => ({ k, ad, n: listeSayisi(v.kayitlar, k) });
  return (
    <Sayfa<Liste> baslik="Malzeme ve fason" o={o} secili={aramada ? null : secili} sec={(liste) => { araYaz(''); kapat(); adres({ liste }); }}
      suzgecler={[{ ...cip('yapilacak', 'Yapılacak'), ton: 'hata' }, cip('malzeme', 'Malzeme'), cip('fason', 'Fason'), cip('yolda', 'Yolda'), cip('hepsi', 'Hepsi')]}
      ara={ara} araYaz={araYaz} araYeri="Malzeme, fasoncu, iş emri ara" diger={diger}
      sag={(
        <>
          {/* Açık talepler okunamıyorsa toplu düğme çizilmez: talebi olan malzemeyi yeniden isterdi. */}
          {talepAc !== null && v.talepler !== null && !verilenYok && acil.length > 1 && <Dugme tur="birincil" simge="plus" disabled={talepBekler} onClick={() => { talepAc(acil); }}>{`${String(acil.length)} eksik için talep aç`}</Dugme>}
          <Gecis<Bakis> etiket="Görünüm" secili={bakis} sec={(b) => { kapat(); adres({ bakis: b }); }} l={[['liste', 'Liste', 'list'], ['takvim', '14 gün', 'clock']]} />
        </>
      )}
      panel={x === null ? null : { ad: x.ad, icerik: <TedarikPaneli key={x.id} x={x} v={v} o={o} talepAc={talepAc} talepBekler={talepBekler} /> }} kapat={kapat}>
      {v.d?.k.nereden === 'belge' && <p className="tc-yp-soluk" role="status">Stok okunamadı; miktarlar planın kendi kaydındandır.</p>}
      {v.d?.k.nereden === 'sahip' && v.d.k.alimNereden === 'belge' && <p className="tc-yp-soluk" role="status">Verilen satın alma siparişleri okunamadı; planın kaydındandır.</p>}
      {verilenYok && <Uyari>{VERILEN_OKUNAMADI}</Uyari>}
      {v.d !== null && v.d.plan.plansiz > 0 && <p className="tc-yp-soluk" role="status">{`Plana girmemiş ${String(v.d.plan.plansiz)} iş emrinin malzemesi bu listede yok.`}</p>}
      {v.talepler === null && <p className="tc-yp-soluk" role="status">Açık talepler okunamadı; eksikten düşülmedi.</p>}
      {!v.planVar ? <div className="tc-ypt-bos"><DurumKutusu durum="bos" mesaj="Plan yok. Kurulunca eksik malzeme ve fason işleri burada görünür." /><Dugme simge="target" onClick={() => { kokpitteGoster(o); }}>Kokpit'e git</Dugme></div>
        : bakis === 'takvim' ? <GunTablosu l={l} v={v} acik={x?.id ?? null} ac={ac} fasoncuAc={(ad) => { araYaz(ad); adres({ bakis: 'liste' }); }} />
          : l.length === 0 ? <DurumKutusu durum="bos" mesaj={aramada ? 'Aramaya uyan kayıt yok.' : secili === 'yapilacak' ? 'Yapılacak iş yok: malzeme ve fason zamanında.' : 'Bu listede kayıt yok.'} />
            : (
              <table className="tc-yps-tablo tc-ypt-tablo">
                <thead><tr><th>Durum</th><th>Malzeme ya da fasoncu</th><th data-dikkat="">Ayrıntı</th><th>Gereken gün</th><th data-eylem=""><span className="tc-yps-gizli">İşlem</span></th></tr></thead>
                <tbody>
                  {l.map((y) => (
                    <tr key={y.id} data-acik={y.id === x?.id ? '' : undefined} onClick={() => { ac(y.id); }}>
                      <td><Hal ton={y.ton}>{y.durum}</Hal></td>
                      <th scope="row">
                        <button type="button" aria-expanded={y.id === x?.id} onClick={(e) => { e.stopPropagation(); ac(y.id); }}>{y.ad}</button>
                        <small>{y.tur === 'fason' ? `Fason, ${y.alt}` : y.alt}</small><small className="tc-yps-dar">{y.ayrinti}</small>
                        {y.tur === 'malzeme' && <small>{y.isler.length} iş emri bekliyor</small>}
                      </th>
                      <td data-dikkat="">{y.ayrinti}</td><td data-ad="Gereken gün">{tarih(v, y.gerekli)}</td>
                      <td data-eylem="" onClick={(e) => { e.stopPropagation(); }}>
                        {y.eylem === 'talep' && talepAc !== null && <Dugme disabled={talepBekler} aria-label={`${y.ad} için talep aç`} onClick={() => { talepAc([y]); }}>Talep aç</Dugme>}
                        {y.eylem === 'gun' && o.komut !== null && <Dugme aria-label={`${y.ad}, ${y.alt}: fasondan geliş günü gir`} onClick={() => { goster(y.id); gunuGir(); }}>Fasondan geliş günü gir</Dugme>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
      {arac !== null && <Suspense fallback={null}><AracPenceresi arac={arac} v={v} o={o} kapat={() => { aracYaz(null); }} malzemeAc={(kod) => { aracYaz(null); goster(`m:${kod}`); }} /></Suspense>}
    </Sayfa>
  );
}

export function MalzemeVeFason(o: PlanlamaEkranOzellikleri) {
  const v = useTedarikVerisi(o);
  if (v === null) return <DurumKutusu durum="bos" mesaj="Planlama çalışması yok; açılınca malzeme ve fason burada görünür." />;
  return v.okunuyor ? <DurumKutusu durum="yukleniyor" /> : <Icerik v={v} o={o} />;
}
