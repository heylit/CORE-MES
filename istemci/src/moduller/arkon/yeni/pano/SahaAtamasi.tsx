import { useState } from 'react';
import type { SAHA_ATAMASI_NEDENLERI } from '#paylasilan/sozlesme/arkon.ts';
import type { SahaAtamasi } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import type { Pkg, Result } from '../../../../../../arkon/shared/model.ts';
import { CokSatir, OnayPenceresi, Secim } from '../../../../ortak/arayuz/index.ts';
import { gunAySaat, sayi } from '../cekirdek/bicim.ts';
import { Cip, Secmeli } from './ortak.tsx';
import type { SahaHedefi } from './kurallar.ts';

// Saha ataması penceresi (kart 3784, karar B): iş başka şeride bırakılınca ya da telefonda karta uzun basınca açılır. Neden zorunludur,
// "Diğer"de not da. Çalışan işte pencere duraklatmayı adetlerle söyler; plan değişmez.

type Neden = (typeof SAHA_ATAMASI_NEDENLERI)[number];
// Sözleşmedeki neden listesi zod taşıdığı için yalnız tip olarak gelir; Record her nedenin adı olmasını derlemede zorlar.
const NEDEN_ADLARI: Record<Neden, string> = {
  ariza: 'Makine arızalı', 'operator-yok': 'Operatör yok', aparat: 'Aparat ya da malzeme orada', oncelik: 'Öncelik', diger: 'Diğer',
};
const NEDENLER = Object.keys(NEDEN_ADLARI) as Neden[];
// uyari: hedef planın istasyonunda değilse onay metni (başka istasyon ya da tip); pencere gösterir, gönderen onayı ekler.
export interface SahaIstegi {
  p: Pkg; hedef: SahaHedefi | null; secenekler: readonly SahaHedefi[]; plandaki: string; sabit: 'kilitli' | 'dondurulmus' | null;
  uyari: (h: SahaHedefi) => string | null;
}
export interface SahaSonucu { hedef: SahaHedefi; neden: Neden; aciklama?: string }

export function SahaPenceresi({ istek, sonuc, gonder, vazgec, yukleniyor }: {
  istek: SahaIstegi | null; sonuc: Result | undefined; gonder: (s: SahaSonucu) => void; vazgec: () => void; yukleniyor: boolean;
}) {
  const [neden, nedenYaz] = useState<Neden | null>(null);
  const [aciklama, aciklamaYaz] = useState('');
  const [secili, seciliYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const kapat = () => { nedenYaz(null); aciklamaYaz(''); seciliYaz(''); hataYaz(null); vazgec(); };
  const hedef = istek?.hedef ?? istek?.secenekler.find((h) => h.kod === secili) ?? null;
  const calisiyor = sonuc?.state === 'running';
  const yapilan = sonuc?.good ?? 0;
  const hedefAdet = istek?.p.target ?? 0;
  const uyari = hedef && istek ? istek.uyari(hedef) : null;
  const onayla = () => {
    if (!hedef) { hataYaz('Hedef seçin'); return; }
    if (!neden) { hataYaz('Neden seçin'); return; }
    const not = aciklama.trim();
    if (neden === 'diger' && !not) { hataYaz('"Diğer" için kısa not yazın'); return; }
    gonder({ hedef, neden, ...(not ? { aciklama: not } : {}) });
    nedenYaz(null); aciklamaYaz(''); seciliYaz(''); hataYaz(null);
  };
  return (
    <OnayPenceresi acik={istek !== null} baslik={istek ? `${istek.p.no} başka yere ver` : ''} yukleniyor={yukleniyor}
      onayMetni={`${calisiyor ? 'Duraklat ve ver' : 'Ver'}${uyari ? ' (başka istasyon)' : ''}`} onayla={onayla} vazgec={kapat}>
      {istek && (
        <div className="tc-ay3-saha-pencere">
          <p className="tc-ay3-not">Plandaki yer: <b className="mono">{istek.plandaki}</b>. Plan değişmez; "Plana dön" atamayı kaldırır.</p>
          {istek.hedef && <p>Hedef: <b className="mono">{istek.hedef.ad}</b></p>}
          {istek.sabit && (
            <p className="tc-ay3-saha-uyari" role="note">
              Plan bu işi {istek.sabit === 'kilitli' ? 'kilitli' : 'dondurulmuş'} tutuyor; plan değişmez, iş yine verilir.
            </p>
          )}
          {istek.hedef === null && (
            <Secim etiket="Hedef" required value={secili} onChange={(o) => seciliYaz(o.target.value)} bosSecenek="Seçin"
              secenekler={istek.secenekler.map((h) => ({ deger: h.kod, baslik: h.ad }))} />
          )}
          {uyari && <p className="tc-ay3-saha-uyari" role="note">{uyari}</p>}
          {calisiyor && (
            <p className="tc-ay3-saha-uyari" role="note">
              İş çalışıyor: eski yerde duraklatılır. Yapılan {sayi(yapilan)} adet eski kaynakta kalır, kalan {sayi(Math.max(0, hedefAdet - yapilan))} adet yeni yere geçer.
              {uyari ? ' İş eski istasyonun terminalinden çıkar: son sayımı vermeden önce girdirin.' : ' Operatör son sayımı girmeli.'}
            </p>
          )}
          <div className="tc-ay3-saha-neden">
            <small className="tc-ay3-not">Neden (zorunlu)</small>
            <Secmeli etiket="Neden" deger={neden ?? ('' as Neden)} degistir={(k) => nedenYaz(k)}
              secenekler={NEDENLER.map((k) => ({ k, etiket: NEDEN_ADLARI[k] }))} />
          </div>
          <CokSatir etiket="Not" required={neden === 'diger'} maxLength={200} rows={2} value={aciklama} onChange={(o) => aciklamaYaz(o.target.value)} />
          {hata && <p className="tc-ay3-gec" role="alert">{hata}</p>}
        </div>
      )}
    </OnayPenceresi>
  );
}

// Kartta atamanın izi: kim, ne zaman, neden; "Plana dön" yalnız yetkiliye.
export function SahaRozeti({ s, planaDon }: { s: SahaAtamasi; planaDon: (() => void) | null }) {
  const neden = (NEDEN_ADLARI as Record<string, string>)[s.neden] ?? s.neden;
  return (
    <div className="tc-ay3-saha-iz">
      <Cip renk="cmm" simge="user" baslik="Üretim Hazırlık planı ezerek verdi; plan değişmedi">
        Hazırlık verdi: {s.hedef}{s.plan ? ` (plan: ${s.plan})` : ''}
      </Cip>
      <small className="tc-ay3-not">{s.kisi} · {gunAySaat(Date.parse(s.zaman))} · {neden}{s.aciklama ? `: ${s.aciklama}` : ''}</small>
      {planaDon && <button type="button" className="tc-ay3-secim" onClick={planaDon}>Plana dön</button>}
    </div>
  );
}
