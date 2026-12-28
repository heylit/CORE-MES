import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AcilirBolum, Rozet, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, RequestItem } from '../merkez/tipler.ts';
import { fmtDate, numIn } from '../merkez/util.ts';
import { revYaz } from '../rev-yaz.ts';
import { CIZIM_CAPASI, useDarEkran } from '../talep/Cizimler.tsx';
import { UYGULANACAK } from '../talep/KalemSutunlari.tsx';
import { fasonAdimiYaz } from '../talep/satin-alma-kalemi.tsx';
import { ParcaHali } from './ParcaHali.tsx';
import { kalemKisaOzeti } from './MalzemeSeridi.tsx';

// Teklif toplanırken neyin istendiği sayfadan ayrılmadan okunur: teklif tablosu yalnız kalem adını ve miktarını taşır.
const ONCELIK_ADI = { low: 'Düşük', normal: 'Normal', urgent: 'Acil' } as const;
const uygulanan = (k: RequestItem): string | null =>
  (k.parca ? [k.parca.ad, k.parca.kod, revYaz(k.parca.revizyon)].filter(Boolean).join(' · ') || `kart ${String(k.parca.no)}` : null);
const hizmetMi = (k: RequestItem): boolean => k.malzeme?.kart?.tur === 'hizmet' || !!k.fason;

export function TalepBilgisi({ r, ilkAcik }: { r: PurchaseRequest; ilkAcik: boolean }) {
  const kalemler = r.items ?? [];
  const telefon = useDarEkran();
  const bilgiler: [string, ReactNode][] = [
    ['Talep eden', [r.requester, r.department].filter(Boolean).join(' · ')],
    ['İhtiyaç tarihi', r.needDate ? fmtDate(r.needDate) : ''],
    ['Öncelik', r.priority === 'urgent' ? <Rozet key="o" ton="hata" gorunum="cizgi">Acil</Rozet> : ONCELIK_ADI[r.priority]],
    ['Üretim emri', r.uretimEmriNo ?? ''],
    ['Proje', r.proje ? `${r.proje.kod} · ${r.proje.ad}` : ''],
    ['Çizim', r.cizimSayisi ? <Link key="c" className="sa-tl-bag" to={`/satin-alma/talepler?talep=${encodeURIComponent(r.id)}${CIZIM_CAPASI}`}>{`${String(r.cizimSayisi)} çizim`}</Link> : ''],
    ['Talep notu', r.notes.trim()],
  ];
  const sutunlar: Sutun<RequestItem>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', kartta: true, hucre: (k) => (k.spec.trim() ? <span className="sa-tb-kalem"><b>{k.name}</b><small>{k.spec.trim()}</small></span> : <b>{k.name}</b>) },
    { anahtar: 'uygulanan', baslik: UYGULANACAK, kartta: true, kartTamSatir: true, bossaGizle: true, hucre: (k) => (uygulanan(k) !== null ? <span className="sa-tb-kalem"><span>{uygulanan(k)}</span><ParcaHali h={k.fason?.parcaHali} /></span> : hizmetMi(k) ? <Rozet ton="uyari" gorunum="cizgi">Belirtilmedi</Rozet> : null) },
    { anahtar: 'fason', baslik: 'Fason adım', kartta: true, bossaGizle: true, hucre: (k) => (k.fason ? fasonAdimiYaz(k.fason) || null : null) },
    { anahtar: 'kart', baslik: 'Kart bilgisi', kartta: true, bossaGizle: true, hucre: (k) => kalemKisaOzeti(k) || null },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, hucre: (k) => (k.qty === null ? null : [`${numIn(k.qty)} ${k.unit}`.trim(), k.karsilik].filter(Boolean).join(' ')) },
    // Talebinkinden farklı günü olan kalem yoksa sütun çizilmez; talebin günü üstte yazar.
    { anahtar: 'tarih', baslik: 'İhtiyaç tarihi', kirilmaz: true, kartta: true, bossaGizle: true, hucre: (k) => (k.istenenTermin && k.istenenTermin !== r.needDate ? fmtDate(k.istenenTermin) : null) },
  ];
  const tablo = <Tablo kip="kayit" etiket="Talebin kalemleri" sutunlar={sutunlar} satirlar={kalemler} satirAnahtari={(k) => k.id} bosMesaj="Kalem yok." />;
  return (
    <section className="sa-tb" aria-label="Talep ve kalem bilgisi">
      <AcilirBolum baslik="Talep ve kalem bilgisi" simge="list" sayi={kalemler.length} ilkAcik={ilkAcik}>
        <div className="sa-tb-ic">
          <dl className="sa-tb-ust">
            {bilgiler.map(([ad, deger]) => (deger === '' ? null : <div key={ad}><dt>{ad}</dt><dd>{deger}</dd></div>))}
          </dl>
          {/* Telefonda kalem kartları teklif tablosunu ekranın çok altına iter. */}
          {telefon ? <AcilirBolum baslik="Kalemler" sayi={kalemler.length}>{tablo}</AcilirBolum> : tablo}
        </div>
      </AcilirBolum>
    </section>
  );
}
