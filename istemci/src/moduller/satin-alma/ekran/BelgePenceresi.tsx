import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Dugme, DurumKutusu, Pencere } from '../../../ortak/arayuz/index.ts';
import { kaydet } from '../../../ortak/veri/dosya-aktarimi.ts';
import { belgePdfAl, type HazirBelge } from '../merkez/belge-pdf.ts';
import { printDoc } from '../merkez/docs.ts';
import { kagidiOlcekle } from '../merkez/istek-formu.ts';
import { SURE, cagri } from '../talep/ortak.ts';
import { SartnameSecimi } from './BelgeEpostasiPenceresi.tsx';
import { TeklifFormuDuzenle } from './TeklifFormuDuzenle.tsx';
import './belge.css';

// 4418 D5/D6: belge (Teklif Talep Formu, Sipariş Emri) ön izleme penceresi. html çağıranın kaçışlı belgesidir; null pencereyi kapalı
// tutar. 4441 madde 2: belge sunucu PDF'ini de taşıyorsa (HazirBelge.pdf) "Yazdır / PDF" e-postaya eklenen PDF'i indirir; taşımıyorsa
// ekrandaki kâğıt tarayıcının yazdır / PDF olarak kaydet yoluyla basılır.
// ust: alt çubukta düğmelerden önce duran seçim (ör. Teklifler'de tedarikçi); eposta: verilirse E-posta düğmesi (4425 kararına bağlı).
export interface BelgePenceresiOzellikleri {
  baslik: string;
  html: string | HazirBelge | null;
  kapat: () => void;
  eposta?: () => void;
  // Yazdır / PDF başarıyla açıldı ya da indi (4450: teklif formu indirilince firma "soruldu" olur); hata olursa çağrılmaz.
  yazdirildi?: () => void;
  ust?: ReactNode;
  // Kâğıdın üstünde, basılmayan not (ör. ayar eksik, belge numarasız).
  uyari?: ReactNode;
}

/** Ölçekli kâğıt: kutuya sığacak kadar küçülür (en çok 1), genişlik değişince yeniden ölçülür. Ayar ön izlemesi de bunu kullanır. */
export function BelgeKagidi({ html, etiket }: { html: string; etiket: string }) {
  const kutu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = kutu.current;
    if (!k) return undefined;
    kagidiOlcekle(k);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const g = new ResizeObserver(() => { kagidiOlcekle(k); });
    g.observe(k);
    return () => { g.disconnect(); };
  }, [html]);
  // Belge HTML'i kaçışlı üretilir (belge-parcalari.ts esc).
  return <div ref={kutu} className="sa-belge-kutu sa-kok" aria-label={etiket} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function BelgePenceresi({ baslik, html: belge, kapat, eposta, yazdirildi, ust, uyari }: BelgePenceresiOzellikleri) {
  const html = typeof belge === 'string' || belge === null ? belge : belge.html;
  const pdf = typeof belge === 'string' || belge === null ? null : belge.pdf;
  const [bekliyor, bekliyorYaz] = useState(false);
  const [hata, hataYaz] = useState<unknown>(null);
  const anahtar = pdf ? `${pdf.tur}:${pdf.talepId}:${String(pdf.firmaId)}` : '';
  useEffect(() => { hataYaz(null); }, [anahtar]);
  // 4441 madde 6: düzenleme alanları kapalı gelir; "Düzenle" açar. Pencere kapanınca ya da başka talebin formu açılınca yeniden kapanır.
  const formTalepId = typeof belge === 'string' || belge === null ? null : belge.formTalepId ?? null;
  const bosAyarlar = typeof belge === 'string' || belge === null ? [] : belge.bosAyarlar ?? [];
  const bosBant = bosAyarlar.filter((x) => x !== 'Logo');
  // 4441 referans 2b: Sipariş Emri'nde şartname sipariş başına seçilir; seçim alt parçadan gelir (undefined: sunucu varsayılanı).
  const siparisEmri = pdf?.tur === 'siparis-emri';
  const [sartnameli, sartnameliYaz] = useState<boolean | undefined>(undefined);
  const [duzenle, duzenleYaz] = useState(false);
  const duzenleAnahtari = html === null ? '' : formTalepId ?? '';
  useEffect(() => { duzenleYaz(false); }, [duzenleAnahtari]);
  const yazdir = async () => {
    if (html === null) return;
    if (!pdf) { printDoc(html); yazdirildi?.(); return; }
    bekliyorYaz(true);
    hataYaz(null);
    try {
      const d = await belgePdfAl(siparisEmri && sartnameli !== undefined ? { ...pdf, sartname: sartnameli } : pdf);
      kaydet(d.veri, d.dosyaAdi, 'application/pdf');
      yazdirildi?.();
    } catch (h) {
      hataYaz(h);
    } finally {
      bekliyorYaz(false);
    }
  };
  return (
    <Pencere acik={html !== null} kapat={kapat} baslik={baslik} tur="tam" alt={html !== null && (
      <>
        {ust !== undefined && <div className="sa-belge-ust">{ust}</div>}
        <Dugme onClick={kapat}>Kapat</Dugme>
        {formTalepId !== null && (
          <Dugme simge="edit" aria-expanded={duzenle} aria-controls="sa-belge-duzenle" onClick={() => { duzenleYaz((x) => !x); }}>Düzenle</Dugme>
        )}
        {eposta && <Dugme simge="mail" onClick={eposta}>E-posta</Dugme>}
        <Dugme tur="birincil" simge="printer" yukleniyor={bekliyor} disabled={bekliyor} onClick={() => { void yazdir(); }}>Yazdır / PDF</Dugme>
      </>
    )}>
      <div className="sa-belge-govde">
        {bosAyarlar.length > 0 && (
          <p className="sa-ekran-not sa-belge-uyari sa-belge-bos-ayar" role="note">
            {`Formun ayarında boş: ${bosAyarlar.join(', ')}. Kâğıtta bu yerler boş kalır; bu not basılmaz. `}
            {bosBant.length > 0 && <Link to="/ayarlar?sekme=formlar">Sistem Ayarları &gt; Formlar</Link>}
            {bosBant.length > 0 && bosAyarlar.includes('Logo') && ' · '}
            {bosAyarlar.includes('Logo') && <Link to="/ayarlar?sekme=genel">Sistem Ayarları &gt; Genel (logo)</Link>}
          </p>
        )}
        {uyari}
        {siparisEmri && html !== null && <SiparisSartnamesi key={anahtar} bildir={sartnameliYaz} />}
        {hata !== null && <DurumKutusu durum="hata" mesaj="PDF alınamadı." hata={hata} />}
        {html !== null && (duzenle && formTalepId !== null
          ? <div className="sa-belge-icerik"><TeklifFormuDuzenle talepId={formTalepId} /><BelgeKagidi html={html} etiket={`${baslik} ön izlemesi`} /></div>
          : <BelgeKagidi html={html} etiket={`${baslik} ön izlemesi`} />)}
      </div>
    </Pencere>
  );
}

// Yüklü şartnameyi okur (yazar ve ayarcı okuyabilir); yüklüyse kutu açık gelir. Okunamazsa seçim gösterilmez, sunucu varsayılanı geçer.
function SiparisSartnamesi({ bildir }: { bildir: (x: boolean | undefined) => void }) {
  const durum = useQuery({ queryKey: ['satin-alma', 'siparis-emri-sartnamesi'] as const, queryFn: () => cagri.get('/satin-alma-siparis-emri-sartnamesi', SURE) });
  const [secili, seciliYaz] = useState(true);
  const sartname = durum.data?.dosya ?? null;
  useEffect(() => { bildir(sartname === null ? undefined : secili); }, [sartname, secili, bildir]);
  useEffect(() => () => { bildir(undefined); }, [bildir]);
  return durum.data ? <SartnameSecimi sartname={sartname} secili={secili} sec={seciliYaz} /> : null;
}
