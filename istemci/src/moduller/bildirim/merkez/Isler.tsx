import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { BekleyenIs, IsBolumu } from '#paylasilan/sozlesme/bildirim-is.ts';
import { GECIKME_NEDENI_ADLARI } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import { KADEME_ADLARI, type Kademe } from '#paylasilan/sozlesme/kademe-sabitleri.ts';
import { Dugme, Simge } from '../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';
import { gecenZaman, modulAdi, modulSimgesi, ONEM_ADI, satirSimgesi, YAYIN_TURU } from '../gorunum.ts';
import { SecimKutusu } from '../ortak.tsx';
import { Bos, Kalan } from './parcalar.tsx';
import { okunmamislar, SECIM_KAPALI, secimDurumu, useIslem, type GecikmeKaydi, type SecimKipi } from './veri.ts';

const BOLUMLER: readonly { anahtar: IsBolumu; baslik: string; simge: SimgeAdi }[] = [
  { anahtar: 'gecikti', baslik: 'Gecikti', simge: 'alert' },
  { anahtar: 'yaklasiyor', baslik: 'Son günü yaklaşıyor', simge: 'clock' },
  { anahtar: 'onay', baslik: 'Okuyup onaylaman gerekenler', simge: 'flag' },
  { anahtar: 'diger', baslik: 'Diğer işler', simge: 'list' },
];

// Bildirim metninin sonundaki "Neden aldın" cümlesi işin bütün bildirimlerinde aynıdır; satırda değil ayrıntıda bir kez durur.
const NEDEN_ALDIN = /(?:\s*·\s*)?(Neden aldın: .*)$/s;
const kisaMetin = (metin: string | null): string | null => metin?.replace(NEDEN_ALDIN, '').trim() || null;
const nedenAldin = (is: BekleyenIs): string | null => [is.metin, ...is.olaylar.map((b) => b.metin)].map((m) => NEDEN_ALDIN.exec(m ?? '')?.[1]).find((m) => m !== undefined) ?? null;
const agirKademe = (is: BekleyenIs): string | null => (is.kademe !== null && is.kademe >= 4 ? KADEME_ADLARI[is.kademe as Kademe] : null);
// Süren gecikme arşive kaldırılsa da listede kalır; düğmesi gösterilmez.
export const arsivlenirMi = (is: BekleyenIs): boolean => is.gecikme === null && is.onayBekleyen.length === 0 && is.olaylar.length > 0;

interface SatirOzellikleri { is: BekleyenIs; kisa: boolean; secim: SecimKipi; acildi?: () => void; gecikmeAc: (g: GecikmeKaydi) => void }

function Durum({ is }: { is: BekleyenIs }) {
  const kademe = agirKademe(is);
  return (
    <span className="bm-durum">
      {is.gecikmeGun !== null && is.bolum === 'gecikti' && <span className="bm-gecikme">{is.gecikmeGun === 0 ? 'Bugün gecikti' : `${String(is.gecikmeGun)} iş günü gecikti`}</span>}
      {kademe !== null && <span className="bm-gun bm-kademe">{kademe}</span>}
      {is.bolum === 'yaklasiyor' && is.sonGun !== null && <span className="bm-gun">{`Son gün ${tarihMetni(is.sonGun)}`}</span>}
      {is.gecikmeGun === null && is.sonGun === null && is.son !== null && <span className="bm-gun">{gecenZaman(is.son, new Date())}</span>}
    </span>
  );
}

function IsSatiri({ is, kisa, secim, acildi, gecikmeAc }: SatirOzellikleri) {
  const git = useNavigate();
  const islem = useIslem();
  const [ayrinti, ayrintiYaz] = useState(false);
  const idler = is.olaylar.map((b) => b.id);
  const yayin = is.olaylar[0]?.yayin ?? null;
  const metin = kisaMetin(is.metin);
  const ad = metin === null ? is.baslik : `${is.baslik}, ${metin}`;
  const ac = () => {
    if (secim.acik) { secim.degistir(idler, secimDurumu(secim, idler) !== 'hepsi'); return; }
    const yeni = okunmamislar(is.olaylar);
    if (yeni.length > 0) islem.mutate({ idler: yeni, islem: 'okundu' });
    if (is.yol !== null) { void git(is.yol); acildi?.(); } else if (!kisa) ayrintiYaz(!ayrinti);
  };
  const gecikme = secim.acik ? null : is.gecikme;
  return (
    <li className="bm-is" data-yeni={is.okunmamis ? '' : undefined} data-bolum={is.bolum}>
      <div className="bm-satir">
        {secim.acik && <SecimKutusu etiket={`Seç: ${ad}`} durum={secimDurumu(secim, idler)} disabled={idler.length === 0} degistir={(a) => secim.degistir(idler, a)} />}
        <button type="button" className="bm-ac" onClick={ac} aria-label={`${ad}${is.okunmamis ? ', okunmamış' : ''}`}>
          <span className="bm-simge" title={modulAdi(is.kaynakModul)} data-onem={is.bolum === 'gecikti' ? 'acil' : is.bolum === 'diger' ? is.onem : 'uyari'}>
            <Simge ad={yayin === null ? modulSimgesi(is.kaynakModul) : satirSimgesi({ yayin, kaynakModul: is.kaynakModul })} />
          </span>
          <span className="bm-govde">
            <span className="bm-baslik">{is.baslik}</span>
            {yayin !== null && <span className="bm-alt">{[YAYIN_TURU[yayin.tur].ad, yayin.gonderen].filter(Boolean).join(' · ')}</span>}
            {metin !== null && <span className="bm-alt">{metin}</span>}
          </span>
          <Durum is={is} />
        </button>
        {is.onayBekleyen.length > 0 && !secim.acik && (
          <Dugme simge="check" className="bm-eylem" onClick={() => islem.mutate({ idler: is.onayBekleyen, islem: 'onayla' })} disabled={islem.isPending} aria-label={`Okudum, anladım: ${is.baslik}`}>Okudum, anladım</Dugme>
        )}
        {gecikme !== null && (is.kokNeden === null
          ? <button type="button" className="bm-neden" data-bos="" onClick={() => gecikmeAc(gecikme)} aria-label={`Nedeni yaz: ${ad}`}><b><Simge ad="edit" boyut="k" />Nedeni yaz</b></button>
          : <button type="button" className="bm-neden" title={[GECIKME_NEDENI_ADLARI[is.kokNeden], is.aksiyon].filter(Boolean).join(': ')} onClick={() => gecikmeAc(gecikme)}><b>{GECIKME_NEDENI_ADLARI[is.kokNeden]}</b>{is.aksiyon !== null && <span>{is.aksiyon}</span>}</button>)}
        {!kisa && !secim.acik && (
          <button type="button" className="bm-ok" aria-expanded={ayrinti} onClick={() => ayrintiYaz(!ayrinti)} aria-label={`${String(is.olaylar.length)} bildirim: ${ad}`} title="Bu işin bildirimleri">
            <span>{is.olaylar.length}</span><Simge ad="chev-right" boyut="k" />
          </button>
        )}
      </div>
      {ayrinti && !secim.acik && (
        <div className="bm-ayrinti">
          <p>{[modulAdi(is.kaynakModul), ONEM_ADI[is.onem], agirKademe(is), nedenAldin(is)].filter(Boolean).join(' · ')}</p>
          {is.olaylar.length > 0 && (
            <ol>{is.olaylar.map((b) => <li key={b.id}><time dateTime={b.olusturuldu}>{gecenZaman(b.olusturuldu, new Date())}</time><span>{b.baslik}{b.tekrarSayisi > 1 && ` ×${String(b.tekrarSayisi)}`}</span></li>)}</ol>
          )}
          {(is.okunmamis || arsivlenirMi(is)) && (
            <div className="bm-ayrinti-eylem">
              {is.okunmamis && <Dugme simge="check" disabled={islem.isPending} onClick={() => islem.mutate({ idler: okunmamislar(is.olaylar), islem: 'okundu' })}>Okundu yap</Dugme>}
              {arsivlenirMi(is) && <Dugme simge="layers" disabled={islem.isPending} onClick={() => islem.mutate({ idler, islem: 'arsivle' })}>Arşive kaldır</Dugme>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function Isler({ isler, ilk = 10, kisa = false, secim = SECIM_KAPALI, acildi, gecikmeAc, bosMetin = 'Senden bekleyen iş yok.', bos }: {
  isler: readonly BekleyenIs[]; ilk?: number; kisa?: boolean; secim?: SecimKipi; acildi?: () => void; gecikmeAc: (g: GecikmeKaydi) => void; bosMetin?: string; bos?: ReactNode;
}) {
  const [acik, acikYaz] = useState<ReadonlySet<IsBolumu>>(new Set());
  if (isler.length === 0) return <Bos metin={bosMetin}>{bos}</Bos>;
  return BOLUMLER.map((b) => {
    const l = isler.filter((i) => i.bolum === b.anahtar);
    if (l.length === 0) return null;
    const gorunen = acik.has(b.anahtar) ? l : l.slice(0, ilk);
    return (
      <section key={b.anahtar} className="bm-bolum" data-bolum={b.anahtar} aria-label={b.baslik}>
        <h3><Simge ad={b.simge} boyut="k" />{b.baslik}<span>{l.length}</span></h3>
        <ul>{gorunen.map((i) => <IsSatiri key={i.anahtar} is={i} kisa={kisa} secim={secim} acildi={acildi} gecikmeAc={gecikmeAc} />)}</ul>
        <Kalan n={l.length - gorunen.length} ac={() => acikYaz(new Set([...acik, b.anahtar]))} />
      </section>
    );
  });
}
