import { useState } from 'react';
import type { SiparisDegerlendirmesi } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';
import {
  DEGERLENDIRME_NOTU_SINIRI, SIPARIS_OLCUTLERI, SIPARIS_OLCUT_ADLARI, SIPARIS_OLCUT_AGIRLIKLARI, type SiparisOlcutu,
} from '#paylasilan/sozlesme/siparis-degerlendirme-sabitleri.ts';
import { CokSatir, Dugme, Pencere, Rozet } from '../../../ortak/arayuz/index.ts';
import { backend } from '../merkez/store.ts';
import './siparis-degerlendir.css';

// 4509 (karar a, A): teslim sonrası sipariş değerlendirmesi. Ölçüt başına Uygun / Uygun değil; puan Uygun ölçütlerin ağırlık toplamı
// (ekranda canlı, kayıtta sunucu hesaplar). Termin ve Kalite öneriyle dolu gelir; düzeltmede son kayıt gelir.
type Degerler = Partial<Record<SiparisOlcutu, boolean>>;

function baslangic(d: SiparisDegerlendirmesi): Degerler {
  if (d.kayit !== null) return { fiyat: d.kayit.fiyat, vade: d.kayit.vade, termin: d.kayit.termin, kalite: d.kayit.kalite, dfYok: d.kayit.dfYok };
  return {
    ...(d.oneri.termin === null ? {} : { termin: d.oneri.termin }),
    ...(d.oneri.kalite === null ? {} : { kalite: d.oneri.kalite }),
  };
}
const oneriMetni = (v: boolean | null | undefined) => (v === true ? 'Öneri: Uygun' : v === false ? 'Öneri: Uygun değil' : null);

export function SiparisDegerlendirPenceresi({ siparisId, siparisNo, tedarikci, degerlendirme, kapat }: {
  siparisId: number; siparisNo: string; tedarikci: string; degerlendirme: SiparisDegerlendirmesi; kapat: () => void;
}) {
  const [d, dYaz] = useState<Degerler>(() => baslangic(degerlendirme));
  const [not, notYaz] = useState(degerlendirme.kayit?.notlar ?? '');
  const [mesgul, mesgulYaz] = useState(false);
  const yaz = (k: SiparisOlcutu, v: boolean) => dYaz((m) => ({ ...m, [k]: v }));
  const bos = SIPARIS_OLCUTLERI.filter((k) => d[k] === undefined).length;
  const puan = SIPARIS_OLCUTLERI.reduce((t, k) => t + (d[k] === true ? SIPARIS_OLCUT_AGIRLIKLARI[k] : 0), 0);
  const uygunsuzVar = SIPARIS_OLCUTLERI.some((k) => d[k] === false);
  const notEksik = uygunsuzVar && not.trim() === '';
  const ipucu = (k: SiparisOlcutu) => (k === 'termin' || k === 'kalite' ? oneriMetni(degerlendirme.oneri[k]) : null);
  const kaydet = () => {
    if (bos > 0 || notEksik) return;
    mesgulYaz(true);
    const olcutler = { fiyat: d.fiyat!, vade: d.vade!, termin: d.termin!, kalite: d.kalite!, dfYok: d.dfYok! };
    void backend.siparisDegerlendir(siparisId, { olcutler, notlar: not, surum: degerlendirme.kayit?.surum ?? null }).then((tamam) => {
      mesgulYaz(false);
      if (tamam) kapat();
    });
  };
  const duzeltme = degerlendirme.kayit !== null;
  return (
    <Pencere acik kapat={kapat} baslik={`Sipariş değerlendirmesi · ${siparisNo}`}
      alt={<div className="sa-sd-alt">
        <span className="sa-sd-puan">Puan <strong>{bos ? '–' : String(puan)}</strong> / 100{bos ? <small>{` · ${String(bos)} ölçüt boş`}</small> : null}</span>
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={bos > 0 || notEksik || mesgul} onClick={kaydet}>{duzeltme ? 'Düzeltmeyi kaydet' : 'Değerlendirmeyi kaydet'}</Dugme>
      </div>}>
      <p className="sa-sd-ust">
        {duzeltme
          ? `${tedarikci} · son değerlendirme ${degerlendirme.kayit!.degerlendirenAdi}, puan ${String(degerlendirme.kayit!.puan)}. Değişiklik Geçmiş'e eski ve yeni puanla yazılır.`
          : `${tedarikci} · teslim tamamlandı. Her ölçütü Uygun ya da Uygun değil olarak işaretleyin; puan Uygun ölçütlerin ağırlık toplamıdır.`}
      </p>
      <ul className="sa-sd-liste">
        {SIPARIS_OLCUTLERI.map((k) => (
          <li key={k} className="sa-sd-satir">
            <span className="sa-sd-ad"><strong>{SIPARIS_OLCUT_ADLARI[k]}</strong><small>{`Ağırlık ${String(SIPARIS_OLCUT_AGIRLIKLARI[k])}`}{ipucu(k) ? ` · ${ipucu(k) ?? ''}` : ''}</small></span>
            <span className="sa-sd-secim" role="group" aria-label={SIPARIS_OLCUT_ADLARI[k]}>
              <Dugme aria-pressed={d[k] === true} tur={d[k] === true ? 'birincil' : 'ikincil'} simge="check" onClick={() => yaz(k, true)}>Uygun</Dugme>
              <Dugme aria-pressed={d[k] === false} tur={d[k] === false ? 'tehlike' : 'ikincil'} simge="x" onClick={() => yaz(k, false)}>Uygun değil</Dugme>
            </span>
          </li>
        ))}
      </ul>
      <CokSatir etiket={uygunsuzVar ? 'Not (Uygun değil için zorunlu)' : 'Not'} value={not} onChange={(e) => notYaz(e.target.value)} maxLength={DEGERLENDIRME_NOTU_SINIRI} />
      {notEksik ? <p className="sa-sd-uyari"><Rozet ton="uyari">Not gerekli</Rozet> Uygun değil işaretlenen ölçüt için kısa gerekçe yazın.</p> : null}
    </Pencere>
  );
}
