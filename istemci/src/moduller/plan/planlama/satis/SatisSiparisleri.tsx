import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Dugme, DurumKutusu, Simge, useBildirim, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { OLAY_YOK, eskiEkranYolu, useOlayAc, type PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { EMIR_SAYFASI, uretimEmriKimligi } from '../kokpit/hazirlik.ts';
import { KOKPITTE_GOSTER_NOTU, kokpitteGoster } from '../kokpitte.ts';
import { maliyetBaglami } from '../maliyet/kurallar.ts';
import { Gecis, Hal, Sayfa, type SuzgecCipi } from '../ortak/sayfa/Sayfa.tsx';
import { useSatisVerisi, type SatisVerisi } from './kanca.ts';
import { SUZGECLER, acilisSuzgeci, ara as aramaSonucu, dikkatYazisi, emirEylemi, siparissizGec, suzgeceUyar, suzgecSayisi, type SatisKaydi, type Suzgec } from './kurallar.ts';
import type { Arac } from './araclar.tsx';
import { FIYAT_OKUMA, MaliyetTablosu } from './Maliyet.tsx';
import { eksikYazisi, satisMaliyeti, satisYazilari } from './maliyet.ts';
import { SatisPaneli, gunYazisi, kayitAdi } from './SatisPaneli.tsx';
import { Takvim } from './Takvim.tsx';
import './satis.css';

// Satış siparişleri: hangi sipariş geç, neden ve ne yapılmalı. Satır bir satış siparişidir; iş emirleri ayrıntıdadır. Süzgeç ve görünüm
// adrestedir (Kokpit'ten geri dönünce aynı liste açılır).
type Bakis = 'liste' | 'takvim' | 'maliyet';
const AracPenceresi = lazy(() => import('./araclar.tsx'));
const suzgecOku = (x: string | null): Suzgec | null => SUZGECLER.find((s) => s === x) ?? null;

function Eylem({ x, o }: { x: SatisKaydi; o: PlanlamaEkranOzellikleri }) {
  const e = x.agir; const eylem = emirEylemi(e); const emir = uretimEmriKimligi(e.id);
  if (eylem === 'kokpit') return <Dugme title={KOKPITTE_GOSTER_NOTU} onClick={() => { kokpitteGoster(o, e.id); }}>Kokpit'te aç</Dugme>;
  if (eylem === 'emri-ac' && emir !== null && o.yetki.islemVar(EMIR_SAYFASI.islem)) return <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={EMIR_SAYFASI.yol(emir)}>Emri aç, plana al</Link>;
  return null;
}

function Tablo({ l, v, o, acik, ac, emirListesi }: { l: readonly SatisKaydi[]; v: SatisVerisi; o: PlanlamaEkranOzellikleri; acik: string | null; ac: (id: string) => void; emirListesi: boolean }) {
  const sayi = emirListesi ? 'Adet' : 'Açık iş emri';
  return (
    <table className="tc-yps-tablo">
      <thead><tr><th>Durum</th><th>{emirListesi ? 'İş emri' : 'Satış siparişi'}</th><th data-sayi="">{sayi}</th><th>Termin</th><th>Plana göre biter</th><th data-dikkat="">Dikkat</th><th data-eylem=""><span className="tc-yps-gizli">İşlem</span></th></tr></thead>
      <tbody>
        {l.map((x) => {
          const dikkat = dikkatYazisi(v.D, x);
          return (
            <tr key={x.id} data-acik={x.id === acik ? '' : undefined} onClick={() => { ac(x.id); }}>
              <td><Hal ton={x.agir.ton}>{x.agir.durum}</Hal></td>
              <th scope="row">
                <button type="button" aria-expanded={x.id === acik} onClick={(e) => { e.stopPropagation(); ac(x.id); }}>{emirListesi ? x.no : kayitAdi(x)}</button>
                {!emirListesi && <small className="tc-yps-mus">{x.siparissiz ? 'Satış siparişi yok' : x.gizli ? 'Siparişi görme yetkiniz yok' : x.musteri ?? '—'}</small>}
                <small>{x.urun}</small>
                {dikkat !== '' && <small className="tc-yps-dar">{dikkat}</small>}
              </th>
              <td data-sayi="" data-ad={sayi}>{emirListesi ? x.agir.adet?.toLocaleString('tr-TR') ?? '—' : x.emirler.length}</td>
              <td data-ad="Termin">{gunYazisi(v.D, x.agir.termin)}</td><td data-ad="Biter">{gunYazisi(v.D, x.agir.bitis)}</td>
              <td data-dikkat="">{dikkat}</td>
              <td data-eylem="" onClick={(e) => { e.stopPropagation(); }}><Eylem x={x} o={o} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Liste({ v, o }: { v: SatisVerisi; o: PlanlamaEkranOzellikleri }) {
  const [sorgu, sorguYaz] = useSearchParams(); const git = useNavigate(); const { bildir } = useBildirim(); const olayAc = useOlayAc();
  const [ara, araYaz] = useState(''); const [acik, acikYaz] = useState<{ id: string; ad: string } | null>(null);
  // Açılış süzgeci bir kez seçilir: son geç sipariş düzelince liste kendiliğinden başka süzgece atlamasın.
  const [acilis] = useState(() => acilisSuzgeci(v.kayitlar));
  const istenen = sorgu.get('bakis'); const bakis: Bakis = istenen === 'takvim' || istenen === 'maliyet' ? istenen : 'liste'; const yazili = suzgecOku(sorgu.get('liste'));
  const secili: Suzgec = v.bagYok ? 'siparissiz' : yazili ?? (bakis !== 'liste' && acilis !== 'siparissiz' ? 'hepsi' : acilis);
  const [arac, aracYaz] = useState<Arac | null>(null); const paraGorur = o.yetki.maliyetOku; const fiyatGorur = o.yetki.islemVar(FIYAT_OKUMA);
  const emirDurumu = o.depo.durum?.emirler ?? null;
  const maliyet = useMemo(() => (paraGorur && (bakis === 'maliyet' || acik !== null) ? maliyetBaglami(v.c, emirDurumu) : null), [paraGorur, bakis, acik !== null, v.c, emirDurumu]);
  const aramada = ara.trim() !== '';
  const l = aramada ? aramaSonucu(v.kayitlar, ara) : v.kayitlar.filter((x) => suzgeceUyar(x, secili));
  const emirListesi = !aramada && secili === 'siparissiz'; const gecEmir = siparissizGec(v.kayitlar);
  const x = acik === null ? null : v.kayitlar.find((y) => y.id === acik.id) ?? null;
  const kapat = useCallback((): void => { acikYaz(null); }, []);
  // Açık kayıt plandan çıktıysa (emirleri bitti ya da iptal edildi) ayrıntı kapanır ve bu söylenir.
  const dusen = acik !== null && x === null ? acik.ad : null;
  useEffect(() => {
    if (dusen === null) return;
    acikYaz(null); bildir('bilgi', `${dusen} artık planda yok; ayrıntısı kapandı.`);
  }, [dusen, bildir]);
  const ac = (id: string): void => {
    const y = v.kayitlar.find((k) => k.id === id);
    acikYaz(y === undefined || acik?.id === id ? null : { id, ad: kayitAdi(y) });
  };
  const adres = (d: { liste?: Suzgec; bakis?: Bakis }): void => {
    sorguYaz((q) => {
      const s = new URLSearchParams(q);
      if (d.liste !== undefined) s.set('liste', d.liste);
      if (d.bakis === 'liste') s.delete('bakis'); else if (d.bakis !== undefined) s.set('bakis', d.bakis);
      return s;
    }, { replace: true });
  };
  const suzgecSec = (liste: Suzgec): void => {
    araYaz(''); kapat(); adres({ liste });
  };
  const cip = (k: Suzgec, ad: string, ton?: 'hata' | 'uyari'): SuzgecCipi<Suzgec> => ({ k, ad, n: suzgecSayisi(v.kayitlar, k), ...(ton === undefined ? {} : { ton }) });
  const suzgecler: SuzgecCipi<Suzgec>[] = v.bagYok ? [cip('siparissiz', 'İş emirleri')]
    : [cip('gec', 'Geç', 'hata'), cip('sinirda', 'Son gününde', 'uyari'), cip('disi', 'Plana alınmamış', 'uyari'), cip('hepsi', 'Hepsi'), { ...cip('siparissiz', 'Siparişsiz'), ...(gecEmir > 0 ? { ek: `${String(gecEmir)} geç` } : {}) }];
  const csv = (): void => {
    if (bakis === 'maliyet' && maliyet !== null) {
      const tam = (n: number): string => String(Math.round(n));
      csvIndir('satis-siparisi-maliyetleri', ['Satış siparişi', 'Müşteri', 'İş emirleri', 'Ürün', 'Satış', 'Maliyet', 'Gecikme bedeli', 'Kâr', 'Not'], l.map((y) => {
        const m = satisMaliyeti(maliyet, y); const s = satisYazilari(y, m, fiyatGorur, tam); const deger = (z: { yazi: string; eksik: boolean }): string | null => (z.yazi === '—' ? null : z.yazi);
        return [y.siparissiz || y.gizli ? null : y.no, y.musteri, [...y.emirler, ...y.besleyen].map((e) => e.no).join(', '), y.urun, deger(s.tutar), deger(s.maliyet), deger(s.gec), deger(s.kar), eksikYazisi(m.eksik, v.yer) ?? s.maliyet.not];
      }));
      return;
    }
    csvIndir('satis-siparisleri', ['Durum', 'Satış siparişi', 'Müşteri', 'İş emirleri', 'Ürün', 'Termin', 'Plana göre biter', 'Son iş emri biter', 'Dikkat'], l.map((y) => [
      y.agir.durum, y.siparissiz || y.gizli ? null : y.no, y.musteri, [...y.emirler, ...y.besleyen].map((e) => e.no).join(', '), y.urun,
      y.agir.termin === null ? null : gunYazisi(v.D, y.agir.termin), y.agir.bitis === null ? null : gunYazisi(v.D, y.agir.bitis), y.son === null ? null : gunYazisi(v.D, y.son), dikkatYazisi(v.D, y),
    ]));
  };
  const diger: MenuOgesi[] = [
    ...(o.yetki.planYaz ? [{ anahtar: 'olay', baslik: 'Olay ekle', simge: 'plus' as const, sec: () => { olayAc?.('ariza'); }, ...(olayAc === null ? { pasif: true, pasifNedeni: OLAY_YOK } : {}) }] : []),
    { anahtar: 'csv', baslik: 'Listeyi indir (CSV)', simge: 'download', sec: csv },
    ...(paraGorur ? [{ anahtar: 'secenek', baslik: 'Plan seçenekleri', simge: 'gauge' as const, sec: () => { aracYaz({ tur: 'secenek' }); } }] : []),
    { anahtar: 'akis', baslik: 'Bitiş günleri nasıl değişti', simge: 'clock', sec: () => { aracYaz({ tur: 'akis' }); } },
    { anahtar: 'eski-risk', baslik: 'Eski görünüm: Termin riski', simge: 'list', sec: () => { void git(eskiEkranYolu('ysiparis')); } },
    { anahtar: 'eski-sevk', baslik: 'Eski görünüm: Sevk takvimi', simge: 'truck', sec: () => { void git(eskiEkranYolu('sevkiyat')); } },
    ...(paraGorur ? [{ anahtar: 'eski-denge', baslik: 'Eski görünüm: Termin ve kâr', simge: 'lira' as const, sec: () => { void git(eskiEkranYolu('denge')); } }] : []),
  ];
  const bos = aramada ? 'Aramaya uyan kayıt yok.' : secili === 'siparissiz' ? (v.bagYok ? 'Açık iş emri yok.' : 'Siparişsiz iş emri yok.') : 'Bu listede sipariş yok.';
  return (
    <Sayfa<Suzgec> baslik="Satış siparişleri" o={o} suzgecler={suzgecler} secili={aramada ? null : secili} sec={suzgecSec}
      ara={ara} araYaz={araYaz} araYeri="Sipariş, müşteri, ürün ara" diger={diger}
      sag={<Gecis<Bakis> etiket="Görünüm" secili={bakis} sec={(b) => { kapat(); adres({ bakis: b }); }} l={[['liste', 'Liste', 'list'], ['takvim', 'Takvim', 'clock'], ...(paraGorur ? [['maliyet', 'Maliyet', 'lira'] as const] : [])]} />}
      panel={x === null ? null : { ad: kayitAdi(x), icerik: <SatisPaneli key={x.id} x={x} v={v} o={o} maliyet={maliyet} maliyetAcik={bakis === 'maliyet'} aracAc={aracYaz} /> }} kapat={kapat}>
      {v.bagYok && <p className="tc-yp-soluk" role="status">Sipariş bilgisi okunamadı; iş emirleri tek tek listelenir.</p>}
      {!v.bagYok && !aramada && gecEmir > 0 && (secili === 'gec' || secili === 'hepsi') && (
        <button type="button" className="tc-yps-not" onClick={() => { suzgecSec('siparissiz'); }}><Simge ad="alert" boyut="k" /><span>{`Siparişsiz ${String(gecEmir)} iş emri de geç`}</span><b>Göster</b></button>
      )}
      {bakis === 'maliyet' && maliyet !== null && l.length > 0 && <p className="tc-yp-soluk"><b>Açık iş emirlerinin maliyeti.</b> Biten iş emirleri içinde değildir. Kâr = satış − maliyet − gecikme bedeli − vade ve bekleme gideri.</p>}
      {l.length === 0 ? <DurumKutusu durum="bos" mesaj={bos} />
        : bakis === 'maliyet' ? (maliyet === null ? <DurumKutusu durum="bos" mesaj="Maliyet plandan çıkar. Planı Kokpit'te kurunca burada görünür." />
          : <MaliyetTablosu l={l} b={maliyet} v={v} fiyatGorur={fiyatGorur} acik={x?.id ?? null} ac={ac} emirListesi={emirListesi} ad={kayitAdi} />)
        : bakis === 'takvim' ? <Takvim l={l} D={v.D} simdi={v.simdi} acik={x?.id ?? null} ac={ac} siparissiz={emirListesi} />
          : <Tablo l={l} v={v} o={o} acik={x?.id ?? null} ac={ac} emirListesi={emirListesi} />}
      {arac !== null && <Suspense fallback={null}><AracPenceresi arac={arac} v={v} o={o} kapat={() => { aracYaz(null); }} /></Suspense>}
    </Sayfa>
  );
}

export function SatisSiparisleri(o: PlanlamaEkranOzellikleri) {
  const v = useSatisVerisi(o);
  return v === null ? <DurumKutusu durum="bos" mesaj="Planlama çalışması yok; açılınca siparişler burada görünür." /> : <Liste v={v} o={o} />;
}
