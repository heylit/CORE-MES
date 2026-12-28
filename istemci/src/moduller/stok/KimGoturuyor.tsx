// 5416: "Kim götürüyor?" sorusu. Depodan gönderme taşımaya bağlı değildir; önceden seçilen taşıma işaretli gelir, seçilmemişse boştur.
import { useId, type ReactNode } from 'react';
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { Secim } from '../../ortak/arayuz/index.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { bugun, useSoforler, YER_ADI } from '../sevkiyat/disari.ts';
import { aracindaKalir, type GonderimSecimi } from './gonderim.ts';
import { useIslem } from './ortak.tsx';

const SECENEKLER = [{ tasima: 'firma', ad: 'Firma alır' }, { tasima: 'biz', ad: 'Bizim araç' }] as const;
const kimlikMetni = (id: number | null): string => (id === null ? '' : String(id));
const kimlikOku = (deger: string): number | null => (deger === '' ? null : Number(deger));
const aracAdi = (a: { ad: string; plaka: string | null }): string => [a.ad, a.plaka].filter(Boolean).join(' · ');

// Taşımayı önceden kimin, nerede seçtiği. Kişi pencerede başkasını işaretlediyse satır önceki seçimi söyler; işareti o kişi koymuş gibi okunmaz.
function oncekiMetni({ tasima, secen }: DepoGonderimBilgisi, secim: GonderimSecimi): string | null {
  if (tasima === null) return secim.tasima === null ? 'Henüz seçilmedi.' : null;
  const kunye = secen === null ? [] : [secen.yer === 'satin-alma' ? 'Siparişten geldi' : YER_ADI[secen.yer], secen.kisiAd, tarihSaatMetni(secen.zaman)];
  const degisti = secim.tasima !== tasima;
  const parcalar = [degisti ? SECENEKLER.find((x) => x.tasima === tasima)?.ad : null, ...kunye].filter(Boolean);
  return parcalar.length === 0 ? null : `${degisti ? 'Önceki seçim' : 'Seçen'}: ${parcalar.join(' · ')}`;
}

// arac: aracı onaylayabilen kişinin araç seçimi (AraclaSecim); verilmezse yalnız kayda yazılacak araç ve şoför seçilir.
export function KimGoturuyor({ bilgi, secim, sec, aracYazilir, kapali, arac }: {
  bilgi: DepoGonderimBilgisi; secim: GonderimSecimi; sec: (s: GonderimSecimi) => void; aracYazilir: boolean; kapali: boolean; arac: ReactNode | null;
}) {
  const ad = useId();
  const onceki = oncekiMetni(bilgi, secim);
  return (
    <>
      <fieldset className="tc-stok-kim" disabled={kapali}>
        <legend>Kim götürüyor?</legend>
        {SECENEKLER.map((x) => (
          <label key={x.tasima}>
            <input type="radio" name={ad} checked={secim.tasima === x.tasima} onChange={() => sec({ ...secim, tasima: x.tasima })} />
            <span>{x.ad}</span>
          </label>
        ))}
        {onceki !== null && <p className="tc-stok-not">{onceki}</p>}
      </fieldset>
      {secim.tasima === 'biz' && aracYazilir && (arac ?? <AracSofor bilgi={bilgi} secim={secim} sec={sec} kapali={kapali} />)}
    </>
  );
}

function AracSofor({ bilgi, secim, sec, kapali }: { bilgi: DepoGonderimBilgisi; secim: GonderimSecimi; sec: (s: GonderimSecimi) => void; kapali: boolean }) {
  const secer = useIslem('sevkiyat.plan-yaz');
  const plan = bilgi.is?.arac ?? null;
  const degisir = secer && bilgi.is?.onayli !== true;
  const soforler = useSoforler(bugun(), degisir);
  if (!degisir) {
    return plan === null ? null : <p className="tc-stok-bilgi">{`Araç: ${aracAdi(plan)} · Şoför: ${bilgi.is?.sofor?.ad ?? 'seçilmedi'}`}</p>;
  }
  const planSoforu = aracindaKalir(bilgi, secim) ? bilgi.is?.sofor ?? null : null;
  const araclar = plan === null || bilgi.araclar.some((a) => a.id === plan.id) ? bilgi.araclar : [plan, ...bilgi.araclar];
  const son = soforler.data?.sonSoforler.find((s) => s.aracId === secim.aracId)?.kisiId ?? null;
  const kisiler = (soforler.data?.soforler ?? []).map((k) => ({ deger: String(k.id), baslik: `${k.ad}${k.yok ? ' (bugün yok)' : k.id === son ? ' (son şoför)' : ''}` }));
  return (
    <div className="tc-stok-iki">
      <Secim etiket="Araç" value={kimlikMetni(secim.aracId)} disabled={kapali} {...(plan === null ? { bosSecenek: 'Seçilmedi' } : {})}
        secenekler={araclar.map((a) => ({ deger: String(a.id), baslik: `${aracAdi(a)}${a.id === plan?.id ? ' (planda)' : ''}` }))}
        onChange={(e) => { const aracId = kimlikOku(e.target.value); sec({ ...secim, aracId, soforKisiId: aracId !== null && aracId === plan?.id ? bilgi.is?.sofor?.id ?? null : secim.soforKisiId }); }} />
      {planSoforu === null
        ? <Secim etiket="Şoför" value={kimlikMetni(secim.soforKisiId)} disabled={kapali || !soforler.isSuccess} bosSecenek="Seçilmedi" secenekler={kisiler}
            hata={soforler.isError ? 'Şoför listesi okunamadı; şoför seçmeden gönderebilirsiniz.' : undefined}
            onChange={(e) => sec({ ...secim, soforKisiId: kimlikOku(e.target.value) })} />
        : <Secim etiket="Şoför" value={String(planSoforu.id)} disabled secenekler={[{ deger: String(planSoforu.id), baslik: planSoforu.ad }]} ipucu="Plandaki şoför; Sevkiyat planından değişir." />}
    </div>
  );
}
