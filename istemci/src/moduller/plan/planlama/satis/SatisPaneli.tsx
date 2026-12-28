import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { ONCELIK } from '../ic/veri/kurallar.ts';
import { EMIR_SAYFASI, uretimEmriKimligi } from '../kokpit/hazirlik.ts';
import { KOKPITTE_GOSTER_NOTU, kokpitteGoster } from '../kokpitte.ts';
import type { MaliyetBaglami } from '../maliyet/kurallar.ts';
import { Bilgi, Hal } from '../ortak/sayfa/Sayfa.tsx';
import { zamanYaz } from './BitisGecmisi.tsx';
import { gunYaz, saatOku } from '../siparis/kurallar.ts';
import { adimAdi, siparisRotasi, type PlanVerisi } from '../tipler.ts';
import { bitisGecmisi, emirAdimlari } from './adimlar.ts';
import type { Arac } from './araclar.tsx';
import { FasonGunuFormu } from './FasonGunuFormu.tsx';
import type { SatisVerisi } from './kanca.ts';
import { FIYAT_OKUMA, MaliyetBolumu } from './Maliyet.tsx';
import { DALDA_PARCA_KALMADI, gunBekler, nedenYazisi, planaAlinir, sonraBiten, uzatmaGunu, type EmirKaydi, type SatisKaydi } from './kurallar.ts';
import { fasonGunYazisi, type FasonGunu } from './nedenler.ts';

export const SIPARIS_SAYFASI = { yol: (id: string): string => `/siparisler/${id}`, islem: 'sayfa.siparisler' } as const;
export const gunYazisi = (D: PlanVerisi, t: number | null): string => (t === null ? '—' : gunYaz(D, t));
export const kayitAdi = (x: SatisKaydi): string => (x.siparissiz || x.gizli ? `İş emri ${x.no}` : x.no);

// Fason adımının ekrandaki adı; emirde tek fason adım varsa ad yazılmaz.
function fasonAdi(D: PlanVerisi, x: FasonGunu, tek: boolean): string {
  if (tek) return '';
  const rota = siparisRotasi(x.f.s, D.urunler.find((u) => u.id === x.f.s.urun)); const i = rota.findIndex((a) => `${x.f.r.job}.${a.k}` === x.f.id);
  return i < 0 ? '' : adimAdi(rota, i);
}

function Adimlar({ e, v }: { e: EmirKaydi; v: SatisVerisi }) {
  const l = useMemo(() => emirAdimlari(v.c, v.biten, e, v.yer), [v, e]); const n = l.reduce((a, g) => a + g.adimlar.length, 0);
  if (n === 0 || e.hal === 'disi') return null;
  return (
    <details className="tc-yps-alt"><summary>Adımlar ({n})</summary>
      {l.map((g) => (
        <div key={g.id}>
          {l.length > 1 && <p className="tc-yp-soluk">{g.parca ?? e.urun}</p>}
          <ol className="tc-yps-adimlar">
            {g.adimlar.map((a) => <li key={a.id} data-hal={a.hal}><b>{a.ad}</b><time>{a.zaman}</time>{a.yer !== '' && <span>{a.yer}</span>}</li>)}
          </ol>
        </div>
      ))}
    </details>
  );
}

function Gecmis({ e, v }: { e: EmirKaydi; v: SatisVerisi }) {
  const l = useMemo(() => bitisGecmisi(v.c, e.id), [v, e]);
  if (l.length === 0) return null;
  return (
    <details className="tc-yps-alt"><summary>Bitiş günü nasıl değişti</summary>
      <ol className="tc-yps-adimlar">
        {l.map((k) => <li key={k.sira}><b>{k.yazi}</b><time>{zamanYaz(k.t)}</time><span>{k.fark === null ? 'İlk plan' : `${k.fark}, ${k.kaynak}`}</span></li>)}
      </ol>
    </details>
  );
}

function EmirAyrintisi({ e, v, o, aracAc }: { e: EmirKaydi; v: SatisVerisi; o: PlanlamaEkranOzellikleri; aracAc: (a: Arac) => void }) {
  const D = v.D; const emir = uretimEmriKimligi(e.id); const emriAcabilir = emir !== null && o.yetki.islemVar(EMIR_SAYFASI.islem);
  const fason = v.fason.filter((x) => e.isler.includes(x.f.r.job)); const komut = o.komut;
  const s = D.siparisler.find((y) => y.id === e.id); const oncelik = ONCELIK[Number(s?.oncelik)]?.[0]; const serbest = saatOku(D, s?.serbest);
  // Termin denemesi kârı da gösterir, birim maliyet okuyanındır; bölme denemesi planı değiştirebilenin.
  const terminDene = o.yetki.maliyetOku && (e.hal === 'gec' || e.hal === 'disi') && e.besler === null; const bolDene = o.yetki.planYaz && e.hal === 'gec' && (e.adet ?? 0) >= 2;
  return (
    <div className="tc-yps-emir-ic">
      {e.nedenler.length > 0 && <ul className="tc-yps-nedenler">{e.nedenler.map((n) => <li key={n.tur}>{n.yazi}</li>)}</ul>}
      {e.parcaKalmadi === 'dal' && <p>{DALDA_PARCA_KALMADI}: önceki adımlarda o dalın parçaları hurda ya da red oldu. Öteki dal sürüyor.</p>}
      {(e.rotaBekliyor || e.parcaKalmadi === 'hepsi') && <p>{nedenYazisi(e)}.</p>}
      {planaAlinir(e) && <p>{e.terminGecti ? 'Termini geçti. ' : ''}Bu iş emri plana alınmamış; plan onu hesaba katmıyor.</p>}
      {e.hal === 'yersiz' && e.parcaKalmadi !== 'hepsi' && <p>{e.cikarildi ? "Kokpit'te plandan çıkarıldı. Orada seçilip yerleştirilene kadar planda yeri olmaz." : "Planda yeri yok. Planı Kokpit'te güncelleyince yerleşir."}</p>}
      {e.takvim !== null && <p>{e.takvim}</p>}
      {komut !== null && fason.map((x) => <FasonGunuFormu key={`${x.f.id}:${String(x.f.T)}`} x={x} D={D} komut={komut} ad={fasonAdi(D, x, fason.length === 1)} emirNo={e.no} />)}
      <Bilgi l={[
        ['Ürün', e.urun === '' ? '—' : e.urun], ['Adet', e.adet === null ? '—' : e.adet.toLocaleString('tr-TR')], ['Termin', gunYazisi(D, e.termin)], ['Plana göre biter', gunYazisi(D, e.bitis)],
        ...(oncelik === undefined ? [] : [['Öncelik', oncelik] as const]), ...(serbest === null ? [] : [['En erken başlar', gunYaz(D, serbest)] as const]),
        ...(komut === null ? fason.map((x) => { const ad = fasonAdi(D, x, fason.length === 1); return [`Fasondan geliş günü${ad === '' ? '' : `, ${ad}`}`, fasonGunYazisi(D, x)] as const; }) : []),
      ]} />
      <div className="tc-yp-eylemler">
        {e.hal !== 'disi' && e.hal !== 'bitti' && <Dugme simge="target" title={KOKPITTE_GOSTER_NOTU} onClick={() => { kokpitteGoster(o, e.id); }}>Kokpit'te aç</Dugme>}
        {emriAcabilir && <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={EMIR_SAYFASI.yol(emir)}>{planaAlinir(e) ? 'Emri aç, plana al' : 'Emri aç'}</Link>}
      </div>
      {(terminDene || bolDene) && (
        <div className="tc-yps-azalt" role="group" aria-label={e.hal === 'gec' ? 'Gecikmeyi azalt' : 'Ne zaman yetişir'}>
          <b>{e.hal === 'gec' ? 'Gecikmeyi azalt' : 'Ne zaman yetişir'}</b>
          <div className="tc-yp-eylemler">
            {terminDene && <Dugme simge="flag" onClick={() => { aracAc({ tur: 'termin', id: e.id }); }}>Termin seçeneklerini dene</Dugme>}
            {bolDene && <Dugme simge="ruler" onClick={() => { aracAc({ tur: 'bol', id: e.id }); }}>Partiye bölmeyi dene</Dugme>}
          </div>
        </div>
      )}
      <Adimlar e={e} v={v} />
      <Gecmis e={e} v={v} />
    </div>
  );
}

// maliyet: birim maliyeti okuyamayanda null; maliyetAcik: maliyet görünümünden açılınca bölüm açık gelir.
export function SatisPaneli({ x, v, o, maliyet, maliyetAcik, aracAc }: { x: SatisKaydi; v: SatisVerisi; o: PlanlamaEkranOzellikleri; maliyet: MaliyetBaglami | null; maliyetAcik: boolean; aracAc: (a: Arac) => void }) {
  const hepsi = [...x.emirler, ...x.besleyen]; const tek = hepsi.length === 1; const uzat = uzatmaGunu(x); const son = sonraBiten(x);
  // Geliş günü bekleyen geç emir varsa o açık gelir: girilecek kutu görünür olsun.
  const acik = (hepsi.find((e) => e.hal === 'gec' && gunBekler(e)) ?? x.agir).id;
  const para = maliyet === null ? null : (
    <details className="tc-yps-emir" open={maliyetAcik}>
      <summary><b>Maliyet ve kâr</b></summary>
      <div className="tc-yps-emir-ic"><MaliyetBolumu x={x} b={maliyet} v={v} komut={o.komut} fiyatGorur={o.yetki.islemVar(FIYAT_OKUMA)} /></div>
    </details>
  );
  return (
    <>
      <p className="tc-yps-durum" data-ton={x.agir.ton}>{x.agir.durum}</p>
      {x.siparissiz
        ? <p className="tc-yp-soluk">{v.bagYok ? 'Sipariş bilgisi okunamadı.' : 'Bu iş emri bir satış siparişine bağlı değil.'}</p>
        : (
          <Bilgi l={[
            ...(x.gizli ? [['Satış siparişi', 'Görme yetkiniz yok'] as const] : [['Müşteri', x.musteri ?? '—'] as const]), ['Açık iş emri', x.emirler.length],
            ['Termin', gunYazisi(v.D, x.agir.termin)], ['Plana göre biter', gunYazisi(v.D, x.agir.bitis)], ...(son === null ? [] : [['Son iş emri biter', gunYazisi(v.D, son)] as const]),
          ]} />
        )}
      {uzat !== null && <p className="tc-yps-uzat"><Simge ad="flag" boyut="k" /><span>{v.eskidi ? 'Son plana göre müşteri' : 'Müşteri'} {uzat} gün uzatırsa zamanında biter. Termin satış siparişinde değiştirilir.</span></p>}
      {!x.gizli && x.siparisId !== null && o.yetki.islemVar(SIPARIS_SAYFASI.islem) && (
        <div className="tc-yp-eylemler"><Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={SIPARIS_SAYFASI.yol(x.siparisId)}>Satış siparişini aç</Link></div>
      )}
      {maliyetAcik && para}
      {hepsi.map((e) => (
        <details key={e.id} className="tc-yps-emir" open={!maliyetAcik && (tek || e.id === acik)}>
          <summary><b>{e.no}</b>{!tek && <Hal ton={e.ton}>{e.durum}</Hal>}{e.besler !== null && <small>{e.besler} emrini besliyor</small>}</summary>
          <EmirAyrintisi e={e} v={v} o={o} aracAc={aracAc} />
        </details>
      ))}
      {!maliyetAcik && para}
    </>
  );
}
