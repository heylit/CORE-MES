import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { KapasiteUrunu, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { ayMi, type UrunSonucu } from '#paylasilan/urun-kapasitesi.ts';
import { AramaliSecim, Dugme, DurumKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { Gecis, Hal, Uyari } from '../ortak/sayfa/Sayfa.tsx';
import { Denemeler, Denenenler } from './Denemeler.tsx';
import { Egri } from './Egri.tsx';
import {
  AY_SAYISI, EN_GERI, EN_ILERI, KAYDIRMA_AYI, ayUzun, denenmisCevap, denenmisSonuclar, fazlasiz, gerideMi, gerilikBasliktaMi, gerilikMetni, gosterilenAylar, ilkAyOku, kaydir, notlar, ozet, sayi,
  sonucBasligi, sonuclariHesapla, talebi, topla, urunAdi, urunleriSirala, type Denemeler as DenemeListesi, type Not,
} from './kurallar.ts';
import { usePlanYazma, type PlanYazma } from './plan-yazma.ts';
import { RotaTablosu } from './RotaTablosu.tsx';
import './urun-kapasitesi.css';

// Ürün kapasite planı (5548): ürünün bütün rotası on iki ay boyunca yetişiyor mu. Sayılar sunucudan, sonuç ortak hesaptan gelir;
// yazılan tek şey ürünün aylık plan adedidir. Denemeler yalnız ekrandadır.
export const URUN_KAPASITESI_YOLU = '/plan/urun-kapasitesi';
const COK_ACIK = 3;
const DENEME_YOK: DenemeListesi = new Map();
type Etkinlik = 'hedef' | 'gerceklesen';

export function UrunKapasitesi() {
  const [sorgu, sorguYaz] = useSearchParams();
  const [paylas, paylasYaz] = useState(true);
  const [oneUret, oneUretYaz] = useState(true);
  const ay = sorgu.get('ilkAy');
  const etkinlik: Etkinlik = sorgu.get('etkinlik') === 'gerceklesen' ? 'gerceklesen' : 'hedef';
  const istenen = new URLSearchParams({ ...(ay !== null && ayMi(ay) ? { ilkAy: ay } : {}), ...(etkinlik === 'gerceklesen' ? { etkinlik } : {}) }).toString();
  const q = useQuery({
    queryKey: ['plan', 'urun-kapasitesi', istenen], placeholderData: keepPreviousData,
    queryFn: () => api.get<UrunKapasitesiCevabi>(`${URUN_KAPASITESI_YOLU}${istenen === '' ? '' : `?${istenen}`}`),
  });
  const adres = (d: Record<string, string | null>): void => {
    sorguYaz((s) => { const y = new URLSearchParams(s); for (const [k, v] of Object.entries(d)) { if (v === null) y.delete(k); else y.set(k, v); } return y; }, { replace: true });
  };
  const yenile = (): void => { void q.refetch(); };
  return (
    <div className="tc-yp tc-ykp" aria-busy={q.isFetching}>
      <header className="tc-yp-ust"><h1>Ürün kapasite planı</h1></header>
      {q.isPending ? <DurumKutusu durum="yukleniyor" />
        : q.data === undefined ? <DurumKutusu durum="hata" mesaj="Ürün kapasite planı alınamadı" hata={q.error} yenile={yenile}>{ay !== null && <Dugme onClick={() => { adres({ ilkAy: null }); }}>Bu aya dön</Dugme>}</DurumKutusu>
          : <>
            {q.isError && <Uyari yenile={yenile}>Yenilenemedi; ekrandaki sayılar eski olabilir.</Uyari>}
            <Govde c={q.data} ayar={{ paylas, oneUret }} paylasYaz={paylasYaz} oneUretYaz={oneUretYaz} etkinlik={etkinlik} urun={sorgu.get('urun')} adres={adres} />
          </>}
    </div>
  );
}

function Govde({ c, ayar, paylasYaz, oneUretYaz, etkinlik, urun, adres }: {
  c: UrunKapasitesiCevabi; ayar: { paylas: boolean; oneUret: boolean }; paylasYaz: (x: boolean) => void; oneUretYaz: (x: boolean) => void; etkinlik: Etkinlik; urun: string | null;
  adres: (d: Record<string, string | null>) => void;
}) {
  const { paylas, oneUret } = ayar;
  const sonuclar = useMemo(() => sonuclariHesapla(c, { paylas, oneUret }), [c, paylas, oneUret]);
  const sirali = useMemo(() => [...c.urunler].sort((a, b) => urunleriSirala(sonuclar.get(a.id)!, a, sonuclar.get(b.id)!, b) || urunAdi(a).localeCompare(urunAdi(b), 'tr')), [c, sonuclar]);
  const [hepsi, hepsiYaz] = useState(false);
  const ilkAy = ilkAyOku(c.ilkAy, c.buAy);
  const aylar = gosterilenAylar(ilkAy, c.buAy);
  const u = sirali.find((x) => String(x.id) === urun) ?? sirali[0];
  // Deneme ürüne aittir; ürün değişince kalkar. Sıra ve liste denemeyle değişmez, yalnız yazan sonuç değişir: denerken seçim kaymaz.
  const [deneme, denemeYaz] = useState<{ urun: number; l: DenemeListesi }>({ urun: 0, l: DENEME_YOK });
  const denemeler = u !== undefined && deneme.urun === u.id ? deneme.l : DENEME_YOK;
  const denenmis = useMemo(() => (u === undefined || denemeler.size === 0 ? { c, sonuclar } : { c: denenmisCevap(c, u.id, denemeler), sonuclar: denenmisSonuclar(c, { paylas, oneUret }, u.id, denemeler) }), [c, sonuclar, u, denemeler, paylas, oneUret]);
  const metni = (x: KapasiteUrunu) => ozet(denenmis.sonuclar.get(x.id)!, x);
  const yetismeyen = sirali.filter((x) => sonuclar.get(x.id)!.ilkAcik !== null || gerideMi(x));
  const eksikSonuc = sirali.filter((x) => sonuclar.get(x.id)!.durum === 'bilinmiyor').length;
  const kay = (n: number): void => { const y = kaydir(ilkAy, c.buAy, n); adres({ ilkAy: y === c.buAy ? null : y }); };
  const uc = (n: number): boolean => kaydir(ilkAy, c.buAy, n) === ilkAy;
  return (
    <>
      <div className="tc-ykp-ayar">
        <div className="tc-ykp-donem" role="group" aria-label="Dönem">
          <button type="button" aria-label={`${String(KAYDIRMA_AYI)} ay geri`} title={uc(-KAYDIRMA_AYI) ? `En çok ${String(EN_GERI)} ay geri bakılır.` : undefined} disabled={uc(-KAYDIRMA_AYI)} onClick={() => { kay(-KAYDIRMA_AYI); }}><Simge ad="chev-left" /></button>
          <b>{ayUzun(aylar[0]!.ay)} – {ayUzun(aylar[AY_SAYISI - 1]!.ay)}</b>
          <button type="button" aria-label={`${String(KAYDIRMA_AYI)} ay ileri`} title={uc(KAYDIRMA_AYI) ? `En çok ${String(EN_ILERI)} ay ileri bakılır.` : undefined} disabled={uc(KAYDIRMA_AYI)} onClick={() => { kay(KAYDIRMA_AYI); }}><Simge ad="chev-right" /></button>
          {ilkAy !== c.buAy && <button type="button" className="tc-ykp-bag" onClick={() => { adres({ ilkAy: null }); }}>Bu aya dön</button>}
        </div>
        {c.gerceklesenAcik
          ? <Gecis<Etkinlik> etiket="Etkinlik" secili={etkinlik} sec={(k) => { adres({ etkinlik: k === 'hedef' ? null : k }); }} l={[['hedef', `Hedef %${sayi(c.kullanilabilirlik * 100)}`, 'target'], ['gerceklesen', 'Gerçekleşen, son 3 ay', 'gauge']]} />
          : <span className="tc-yp-soluk">Etkinlik: hedef %{sayi(c.kullanilabilirlik * 100)}. Gerçekleşen için tezgâh verimliliğini (OEE) görme yetkisi gerekir.</span>}
        <label><input type="checkbox" checked={paylas} onChange={(e) => { paylasYaz(e.target.checked); }} /> Öteki ürünlerin işini de say</label>
        <label><input type="checkbox" checked={oneUret} onChange={(e) => { oneUretYaz(e.target.checked); }} /> Boş ayda öne üret</label>
      </div>
      {u === undefined ? <DurumKutusu durum="bos" mesaj={c.gizli.length > 0 ? 'Görebildiğiniz açık sipariş ya da üretim emri yok' : 'Açık sipariş ve üretim emri yok'} />
        : <>
          <div className="tc-ykp-urunler">
            <AramaliSecim etiket="Ürün" genis deger={String(u.id)} sec={(d) => { adres({ urun: d }); }}
              secenekler={sirali.map((x) => ({ deger: String(x.id), baslik: urunAdi(x), alt: [x.kod === null ? null : x.ad, metni(x).metin].filter((y) => y !== null).join(', ') }))} />
            <div className="tc-ykp-cipler" role="group" aria-label="Yetişmeyen ürünler">
              {yetismeyen.length === 0 && <span className="tc-yp-soluk">{eksikSonuc > 0 ? `${String(eksikSonuc)} ürünün sonucu eksik; geri kaldığı kesin olan yok.` : 'Geri kalan ürün yok.'}</span>}
              {(hepsi ? yetismeyen : yetismeyen.slice(0, COK_ACIK)).map((x) => { const o = metni(x); return (
                <button key={x.id} type="button" aria-pressed={x === u} title={x.ad ?? undefined} onClick={() => { adres({ urun: String(x.id) }); }}><b>{urunAdi(x)}</b><Hal ton={o.ton}>{o.metin}</Hal></button>
              ); })}
              {yetismeyen.length > COK_ACIK && <button type="button" className="tc-ykp-bag" onClick={() => { hepsiYaz(!hepsi); }}>{hepsi ? 'Daha az göster' : `Tümünü göster (${String(yetismeyen.length)})`}</button>}
            </div>
          </div>
          <UrunGorunumu key={u.id} ham={{ u, c, r: sonuclar.get(u.id)! }} c={denenmis.c} r={denenmis.sonuclar.get(u.id)!} aylar={aylar} ayar={ayar} denemeler={denemeler} dene={(l) => { denemeYaz({ urun: u.id, l }); }} />
        </>}
    </>
  );
}

function NotListesi({ l, u, buAy, yaz }: { l: readonly Not[]; u: KapasiteUrunu; buAy: string; yaz: PlanYazma | null }) {
  const rotaGorur = useYetki().var('sayfa.recete-rota');
  if (l.length === 0) return null;
  return (
    <ul className="tc-ykp-notlar" aria-label="Notlar">
      {l.map((n) => <li key={n.metin} data-ton={n.ton}>{n.ton === 'uyari' && <Simge ad="alert" boyut="k" />}<span>{n.metin}{n.rota === true && rotaGorur && <> <Link to={`/recete-rota/schema?urun=${String(u.id)}`}>Rotayı aç</Link></>}
        {n.fazla === true && yaz !== null && <> <button type="button" className="tc-ykp-bag" disabled={yaz.suruyor} onClick={() => { yaz.gonder(fazlasiz(u, buAy), 'Fazlası kaldırıldı'); }}>Fazlasını kaldır</button></>}</span></li>)}
    </ul>
  );
}

function UrunGorunumu({ ham, c, r, aylar, ayar, denemeler, dene }: {
  // Ham cevap yazmanın ve notların dayanağıdır; c ve r denemeler uygulanmış hâldir (deneme yoksa aynısı).
  ham: { u: KapasiteUrunu; c: UrunKapasitesiCevabi; r: UrunSonucu }; c: UrunKapasitesiCevabi; r: UrunSonucu; aylar: ReturnType<typeof gosterilenAylar>; ayar: { paylas: boolean; oneUret: boolean };
  denemeler: DenemeListesi; dene: (l: DenemeListesi) => void;
}) {
  const u = c.urunler.find((x) => x.id === ham.u.id)!;
  const yazma = usePlanYazma(ham.u);
  const yaz = c.yazabilir ? yazma : null;
  const tek = useMemo(() => sonuclariHesapla({ ...c, urunler: [u] }, { paylas: false, oneUret: ayar.oneUret }).get(u.id)!, [c, u, ayar.oneUret]);
  const l = notlar(ham.u, ham.c), eksik = l.some((n) => n.ton === 'uyari'), geri = gerilikMetni(u);
  const ad = (id: number): string => c.istasyonlar.find((i) => i.id === id)?.ad ?? '';
  const adlar = (idler: readonly number[]): string => idler.map(ad).join(', ');
  const gorunen = (x: readonly number[]): string => sayi(topla(aylar.map((a) => (a.sira === null ? 0 : x[a.sira]))));
  const talep = talebi(u, c.aylar), ton = ozet(r, u).ton;
  return (
    <>
      <section className="tc-ykp-sonuc" data-ton={ton} aria-label="Sonuç">
        <Simge ad={ton === 'tamam' ? 'check' : 'alert'} />
        <div>
          <p className="tc-ykp-urun"><b>{urunAdi(u)}</b>{u.kod !== null && u.ad !== null && <> {u.ad}</>}</p>
          <h2>{sonucBasligi(r, c.aylar, eksik, u)}</h2>
          {geri !== null && !gerilikBasliktaMi(r) && <p>Yazılan planda {geri}.</p>}
          {r.darbogazlar.length > 0 && (
            <p>
              {r.enAcik > 0 ? 'Darboğaz' : 'En dolu yer'} <b>{adlar(r.darbogazlar)}</b>.{r.ilkAcik !== null && <> İlk açık <b>{ayUzun(c.aylar[r.ilkAcik]!)}</b>.</>}
              {ayar.paylas && tek.enAcik === 0 && r.enAcik > 0 && r.paylasilan.length > 0 && <> Ürün tek başına sığıyor; açık, <b>{adlar(r.paylasilan)}</b> öteki ürünlerle paylaşıldığı için çıkıyor.</>}
            </p>
          )}
        </div>
        <div className="tc-ykp-adet">
          <dl>
          <div><dt>Emirde</dt><dd>{gorunen(u.emirli)}</dd></div><div><dt>Emri açılmamış</dt><dd>{gorunen(u.acilmamis)}</dd></div>
          {u.serbestStok !== null && <div><dt>Serbest stok</dt><dd>{sayi(u.serbestStok)}</dd></div>}
          </dl>
          <small>Emirde ve emri açılmamış: görünen ayların teslimi</small>
        </div>
      </section>
      <Denenenler c={ham.c} denemeler={denemeler} dene={dene} />
      <NotListesi l={l} u={ham.u} buAy={c.buAy} yaz={yaz} />
      <RotaTablosu u={u} r={r} c={c} aylar={aylar} paylas={ayar.paylas} eksik={eksik} yaz={yaz} />
      <Denemeler ham={ham} c={c} r={r} ayar={ayar} denemeler={denemeler} dene={dene} />
      <Egri aylar={c.aylar} talep={talep} karsilanan={r.karsilanan} acik={r.acik} />
      <section className="tc-ykp-bolum" aria-label="Hesabın dayandıkları">
        <h2>Hesabın dayandıkları</h2>
        <ul className="tc-ykp-dayanak">
          <li>İş, plan adedinin yazdığı ayda yapılır sayılır (elle yazılmadıysa teslim ayında); “Boş ayda öne üret” açıkken boş kalan saat sonraki ayların işine verilir.</li>
          <li>Tezgâhın saati vardiya, tatil ve planlı duruşlardan gelir. Tezgâhı çalıştıracak kişi sayısı hesapta yok.</li>
          <li>Dolan istasyonun saati, ürünlerin istediği saatle orantılı bölünür; teslim önceliği hesapta yok.</li>
          <li>{c.varsayilanOran ? 'Hedef etkinlik girilmemiş, varsayılan' : 'Hedef etkinlik'} %{sayi(c.kullanilabilirlik * 100)}; hazırlık süresi ayrıca eklenir.</li>
          <li>Vardiya satırları tek ürünün en çok adedidir; hazırlık ve öteki ürünler düşülmez.</li>
          <li>Süren işte hurdaya ayrılan adet, iş kapanınca yeniden üretilecek görünür.</li>
          {u.serbestStok !== null && <li>Serbest stok plan adedinden düşülmez.</li>}
        </ul>
      </section>
    </>
  );
}
