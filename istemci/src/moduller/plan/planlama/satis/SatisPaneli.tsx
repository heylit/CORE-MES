import { Link } from 'react-router-dom';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { EMIR_SAYFASI, uretimEmriKimligi } from '../kokpit/hazirlik.ts';
import { KOKPITTE_GOSTER_NOTU, kokpitteGoster } from '../kokpitte.ts';
import { Bilgi, Hal } from '../ortak/sayfa/Sayfa.tsx';
import { gunYaz } from '../siparis/kurallar.ts';
import { adimAdi, siparisRotasi, type PlanVerisi } from '../tipler.ts';
import { FasonGunuFormu } from './FasonGunuFormu.tsx';
import type { SatisVerisi } from './kanca.ts';
import { gunBekler, sonraBiten, uzatmaGunu, type EmirKaydi, type SatisKaydi } from './kurallar.ts';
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

function EmirAyrintisi({ e, v, o }: { e: EmirKaydi; v: SatisVerisi; o: PlanlamaEkranOzellikleri }) {
  const D = v.D; const emir = uretimEmriKimligi(e.id); const emriAcabilir = emir !== null && o.yetki.islemVar(EMIR_SAYFASI.islem);
  const fason = v.fason.filter((x) => e.isler.includes(x.f.r.job)); const komut = o.komut;
  return (
    <div className="tc-yps-emir-ic">
      {e.nedenler.length > 0 && <ul className="tc-yps-nedenler">{e.nedenler.map((n) => <li key={n.tur}>{n.yazi}</li>)}</ul>}
      {e.hal === 'disi' && <p>{e.ton === 'hata' ? 'Termini geçti. ' : ''}Bu iş emri plana alınmamış; plan onu hesaba katmıyor.</p>}
      {e.hal === 'yersiz' && <p>Planda yeri yok. Planı Kokpit'te güncelleyince yerleşir.</p>}
      {e.takvim !== null && <p>{e.takvim}</p>}
      {komut !== null && fason.map((x) => <FasonGunuFormu key={`${x.f.id}:${String(x.f.T)}`} x={x} D={D} komut={komut} ad={fasonAdi(D, x, fason.length === 1)} emirNo={e.no} />)}
      <Bilgi l={[
        ['Ürün', e.urun === '' ? '—' : e.urun], ['Adet', e.adet === null ? '—' : e.adet.toLocaleString('tr-TR')], ['Termin', gunYazisi(D, e.termin)], ['Plana göre biter', gunYazisi(D, e.bitis)],
        ...(komut === null ? fason.map((x) => { const ad = fasonAdi(D, x, fason.length === 1); return [`Fasondan geliş günü${ad === '' ? '' : `, ${ad}`}`, fasonGunYazisi(D, x)] as const; }) : []),
      ]} />
      <div className="tc-yp-eylemler">
        {e.hal !== 'disi' && e.hal !== 'bitti' && <Dugme simge="target" title={KOKPITTE_GOSTER_NOTU} onClick={() => { kokpitteGoster(o, e.id); }}>Kokpit'te aç</Dugme>}
        {emriAcabilir && <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={EMIR_SAYFASI.yol(emir)}>{e.hal === 'disi' ? 'Emri aç, plana al' : 'Emri aç'}</Link>}
      </div>
    </div>
  );
}

export function SatisPaneli({ x, v, o }: { x: SatisKaydi; v: SatisVerisi; o: PlanlamaEkranOzellikleri }) {
  const hepsi = [...x.emirler, ...x.besleyen]; const tek = hepsi.length === 1; const uzat = uzatmaGunu(x); const son = sonraBiten(x);
  // Geliş günü bekleyen geç emir varsa o açık gelir: girilecek kutu görünür olsun.
  const acik = (hepsi.find((e) => e.hal === 'gec' && gunBekler(e)) ?? x.agir).id;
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
      {hepsi.map((e) => (
        <details key={e.id} className="tc-yps-emir" open={tek || e.id === acik}>
          <summary><b>{e.no}</b>{!tek && <Hal ton={e.ton}>{e.durum}</Hal>}{e.besler !== null && <small>{e.besler} emrini besliyor</small>}</summary>
          <EmirAyrintisi e={e} v={v} o={o} />
        </details>
      ))}
    </>
  );
}
