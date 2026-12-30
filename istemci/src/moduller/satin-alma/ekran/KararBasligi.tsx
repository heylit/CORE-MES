import type { ReactNode } from 'react';
import { SayfaBasligi, Simge } from '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { gelisGunu } from '../merkez/kimlik.ts';
import { fmtDate } from '../merkez/util.ts';

type Alan = { ad: string; simge: Parameters<typeof Simge>[0]['ad']; deger: string; alt?: string };
/** Teklif ve onay sayfasının ortak başlığı: talebin adı ve durumu, altında kimlik kartı. Kartın sütunları karar özetininkilerle aynı hizadadır; telefonda kart yerine tek satır künye yazar. */
export function KararBasligi({ r, geri, ek, telefon }: { r: PurchaseRequest; geri: { etiket: string; yap: () => void }; ek: ReactNode; telefon: boolean }) {
  if (telefon) return <SayfaBasligi baslik={`${r.rfqNo ?? r.no} · ${r.title}`} simge="tag" geri={geri} ek={ek} alt={`${r.rfqNo ? `${r.no} · ` : ''}${String((r.items ?? []).length)} kalem${r.needDate ? ` · istenen ${fmtDate(r.needDate)}` : ''}`} />;
  const gelis = gelisGunu(r);
  const alanlar: Alan[] = [
    { ad: 'Talep no', simge: 'tag', deger: r.no, ...(r.rfqNo ? { alt: `Teklif isteği ${r.rfqNo}` } : {}) },
    { ad: 'Talep eden', simge: 'user', deger: r.requester || r.department || '–', ...(r.requester && r.department ? { alt: r.department } : {}) },
    { ad: 'İhtiyaç tarihi', simge: 'calendar', deger: r.needDate ? fmtDate(r.needDate) : 'Yazılmamış' },
    { ad: 'Talep tarihi', simge: 'clock', deger: gelis ? fmtDate(gelis) : '–' },
  ];
  return (
    <>
      <SayfaBasligi baslik={r.title} geri={geri} ek={ek} />
      <dl className="tk-kunye" aria-label="Talep bilgileri">{alanlar.map((a) => <div key={a.ad}><dt><Simge ad={a.simge} boyut="k" />{a.ad}</dt><dd><b className={a.simge === 'tag' ? 'sa-kimlik-no' : undefined}>{a.deger}</b>{a.alt && <small title={a.alt}>{a.alt}</small>}</dd></div>)}</dl>
    </>
  );
}
