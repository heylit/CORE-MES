import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KlasorDuzeyi, OrtakDosya, SurumlerCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { Dugme, DurumKutusu, Kart, Pencere } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { BilgiOzeti, BilgiPenceresi, useBelgeTurleri } from './BelgeBilgisi.tsx';
import { onizlemeTuruAdla, useOnizlemeAdresi } from './Onizleme.tsx';
import { anahtarlar } from './anahtarlar.ts';

export const DUZEYLER: readonly KlasorDuzeyi[] = ['yok', 'gorur', 'ekler', 'yonetir'];
export const enAz = (d: KlasorDuzeyi, gereken: KlasorDuzeyi): boolean => DUZEYLER.indexOf(d) >= DUZEYLER.indexOf(gereken);
export const boyutMetni = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
export const projeMetni = (p: { kod: string; ad: string } | null): string => (p === null ? '' : `${p.kod} · ${p.ad}`);
export const dosyaYolu = (d: { klasorId: number; id: number }): string => `/ortak-dosyalar/klasorler/${d.klasorId}/dosyalar/${d.id}`;

// İndirme sunucunun ekli cevabıdır (Content-Disposition); aynı köken ve çerezle bağlantı açılır, denetim kaydı sunucuda yazılır.
export function indir(d: { klasorId: number; id: number }, sira: number): void {
  const a = document.createElement('a');
  a.href = `/api${dosyaYolu(d)}/surumler/${sira}/dosya`;
  a.rel = 'noopener';
  a.click();
}

function SurumListesi({ dosya }: { dosya: OrtakDosya }) {
  const q = useQuery({
    queryKey: anahtarlar.surumler(dosya.id),
    queryFn: () => api.get<SurumlerCevabi>(`${dosyaYolu(dosya)}/surumler`),
  });
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Sürümler okunamadı')} />;
  return (
    <ul className="tc-od-olaylar" aria-label="Sürümler">
      {q.data.surumler.map((s) => (
        <li key={s.sira}>
          <span className="mono">s{s.sira}</span>
          <span>{[s.yukleyenAd, boyutMetni(s.boyut)].filter(Boolean).join(' · ')}</span>
          <span className="tc-od-satir-is">
            <time className="mono">{zamanMetni(s.zaman)}</time>
            <Dugme simge="download" aria-label={`s${s.sira} indir`} title="İndir" onClick={() => indir(dosya, s.sira)} />
          </span>
        </li>
      ))}
    </ul>
  );
}

// Chrome'un PDF görüntüleyicisi açılırken odağı kendine çeker; tuşlar o zaman pencereye ulaşmaz ve Esc kapatmaz. Kendiliğinden gelen
// bu ilk odak bulunduğu yere geri verilir; kişinin sonradan PDF'e basması olduğu gibi kalır.
function PdfCercevesi({ baslik, adres, odagiGeriVer }: { baslik: string; adres: string; odagiGeriVer: boolean }) {
  const cerceve = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!odagiGeriVer) return undefined;
    let son: Element | null = document.activeElement;
    const odaklandi = (o: FocusEvent) => { if (o.target instanceof Element && o.target !== cerceve.current) son = o.target; };
    const birak = () => { document.removeEventListener('focusin', odaklandi); window.removeEventListener('blur', cekildi); };
    const cekildi = () => {
      if (cerceve.current === null || document.activeElement !== cerceve.current) return;
      birak();
      // Odak aynı anda geri verilirse sayfa odaklı görünür ama tuşlar görüntüleyicide kalır; geçiş bitince verilir.
      setTimeout(() => {
        if (son instanceof HTMLElement && son.isConnected && document.activeElement === cerceve.current) son.focus();
      });
    };
    document.addEventListener('focusin', odaklandi);
    window.addEventListener('blur', cekildi);
    return birak;
  }, [adres, odagiGeriVer]);
  return <iframe ref={cerceve} title={baslik} src={adres} />;
}

// 4096 a: satıra basınca yanda dosyanın önizlemesi (PDF, resim), bilgisi, sürümleri ve işlemleri. Dar ekranda listenin üstüne gelir.
export function DosyaPaneli({ dosya, klasorSutunu, duzey, kapat, yeniSurum, arsivle, yukleniyor = false, ek, pencerede = false }: {
  dosya: OrtakDosya; klasorSutunu: boolean; duzey: KlasorDuzeyi; kapat: () => void; yeniSurum?: () => void; arsivle?: () => void; yukleniyor?: boolean;
  // İndir'in yanındaki ek düğme.
  ek?: ReactNode;
  // Dar ekranda ortak yan pencere: liste altta yerinde kalır, düğmeler alt şerittedir.
  pencerede?: boolean;
}) {
  const tur = onizlemeTuruAdla(dosya.ad);
  const { adres, hata } = useOnizlemeAdresi(`${dosyaYolu(dosya)}/surumler/${dosya.surumSirasi}/dosya`, dosya.ad, tur);
  const kutu = useRef<HTMLElement>(null);
  const tanim = useBelgeTurleri();
  const [bilgiAcik, bilgiAcikYaz] = useState(false);
  useEffect(() => {
    const k = kutu.current;
    if (k !== null && getComputedStyle(k).order !== '0') k.scrollIntoView?.({ block: 'start' });
  }, [dosya.id]);
  const bilgiler: [string, string][] = [
    ...(klasorSutunu ? [['Klasör', dosya.klasorYolu.join(' / ')] as [string, string]] : []),
    ...(dosya.firma !== null ? [['Müşteri', dosya.firma.ad] as [string, string]] : []),
    ...(dosya.proje !== null ? [['Proje', projeMetni(dosya.proje)] as [string, string]] : []),
    ['Boyut', boyutMetni(dosya.boyut)],
    ['Yükleyen', dosya.yukleyenAd ?? ''],
    ['Tarih', zamanMetni(dosya.zaman)],
  ];
  const icerik = (
    <>
      <div className="tc-od-onizleme">
        {tur === null && <p className="tc-od-bos">Bu tür tarayıcıda gösterilmez; indirip açın.</p>}
        {tur !== null && hata !== null && <DurumKutusu durum="hata" mesaj={hata} />}
        {tur !== null && hata === null && adres === null && <DurumKutusu durum="yukleniyor" />}
        {tur === 'pdf' && adres !== null && <PdfCercevesi baslik={dosya.ad} adres={adres} odagiGeriVer={pencerede} />}
        {tur === 'resim' && adres !== null && <img src={adres} alt={dosya.ad} />}
      </div>
      <BilgiOzeti dosya={dosya} tanim={tanim.data} duzenleyebilir={enAz(duzey, 'ekler')} duzenle={() => bilgiAcikYaz(true)} />
      <dl className="tc-od-bilgi-listesi">
        {bilgiler.map(([a, d]) => <div key={a}><dt>{a}</dt><dd>{d}</dd></div>)}
      </dl>
      {bilgiAcik && <BilgiPenceresi dosya={dosya} yol={dosyaYolu(dosya)} kapat={() => bilgiAcikYaz(false)} />}
      <h3 className="tc-od-alt-baslik">Sürümler</h3>
      <SurumListesi dosya={dosya} />
    </>
  );
  const dugmeler = (
    <>
      <Dugme tur="birincil" simge="download" onClick={() => indir(dosya, dosya.surumSirasi)}>İndir</Dugme>
      {ek}
      {yeniSurum && enAz(duzey, 'ekler') && <Dugme simge="upload" yukleniyor={yukleniyor} onClick={yeniSurum}>Yeni sürüm</Dugme>}
      {arsivle && enAz(duzey, 'yonetir') && <Dugme simge="box" onClick={arsivle}>Arşive kaldır</Dugme>}
    </>
  );
  if (pencerede) return <Pencere acik tur="yan" yaziSorusu={false} baslik={dosya.ad} kapat={kapat} alt={dugmeler}>{icerik}</Pencere>;
  return (
    <aside ref={kutu} className="tc-od-panel" aria-label={`${dosya.ad} önizleme`}>
      <Kart baslik={dosya.ad} simge="file" sag={<Dugme simge="x" aria-label="Önizlemeyi kapat" title="Kapat" onClick={kapat} />}>
        <div className="tc-od-panel-ic">{icerik}</div>
        <div className="tc-od-arac">{dugmeler}</div>
      </Kart>
    </aside>
  );
}
