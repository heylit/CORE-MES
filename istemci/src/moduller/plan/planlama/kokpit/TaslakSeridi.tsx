import type { ReactNode } from 'react';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { useGecenSaniye } from '../motor/ust/HesapSuresi.tsx';
import { isAdi } from './KilitKaydi.tsx';
import { sureYaz, type KokpitModeli } from './kurallar.ts';
import type { SiraSonucu } from './siraya-birakma.ts';
import type { TaslakYazici } from './taslak.ts';
import type { TasimaSonucu } from './tasima-sonucu.ts';
import { SONUC_BILINMIYOR, tasimaMi } from './yazma-sirasi.ts';

// 5518 hemen taşıma: tahtanın ve listenin altındaki yeri sabit şerit. Taşımanın saatinin beklendiğini, sonucunu, reddini ve düşen hesabı yazar;
// yukarıdaki satırlar şerit değişince oynamaz.
const SURE_SN = 3;
const UZUN_SN = 15;
const GEC_YAZILAN = 3;
export const SAATLER_HESAPLANIYOR = 'Saatler hesaplanıyor';
export const SECIM_BEKLIYOR = 'Başkası planı değiştirdi. Önce Canlıya al penceresinde hangisinin kalacağını seçin; sonra taşıma açılır.';
export const UZUN_HESAP = 'Hesap uzun sürüyor. Taşımanız taslakta kayıtlı.';

function Serit({ ton, durum, children }: { ton?: 'uyari' | 'hata' | undefined; durum: string; children: ReactNode }) {
  return <div className="tc-pyq-ps-serit tc-pyq-tasima-seridi" data-ps-serit="tasima" data-ton={ton} data-tasima={durum}>{children}</div>;
}
export interface TaslakSeridiOzellikleri {
  sira: TaslakYazici['sira'];
  m: Pick<KokpitModeli, 'isler' | 'emirler' | 'tezgahlar'>;
  zaman: (t: number) => string;
  sonuc: TasimaSonucu | null;
  yer: SiraSonucu | null;
  uyarilar: readonly string[];
  // Başkasının değişikliği seçim beklerken tahta taşımaya kapalıdır.
  kapali: string | null;
  geriAl: (() => void) | null;
  yenidenHesapla: () => void;
  yenile: () => void;
  kapat: () => void;
}
export function seritVarMi(o: Pick<TaslakSeridiOzellikleri, 'sira' | 'sonuc' | 'uyarilar' | 'kapali'>): boolean {
  const { sira } = o;
  return o.kapali !== null || sira.geriAliniyor > 0 || sira.ileriAliniyor > 0 || sira.hareketler.length > 0 || sira.bekletilen.length > 0 || sira.hesapBasi !== null || sira.hesapHatasi !== null || (sira.son !== null && (sira.son.tur !== 'tamam' || o.sonuc !== null)) || o.uyarilar.length > 0;
}
export function TaslakSeridi({ sira, m, zaman, sonuc, yer, uyarilar, kapali, geriAl, yenidenHesapla, yenile, kapat }: TaslakSeridiOzellikleri) {
  const bekliyor = sira.hesapBasi !== null || (sira.hesapHatasi === null && (sira.hareketler.length > 0 || sira.bekletilen.length > 0));
  const sn = useGecenSaniye(bekliyor);
  const geri = geriAl !== null && <Dugme simge="back" onClick={geriAl}>Geri al</Dugme>, { son } = sira;
  if (son?.tur === 'bilinmiyor') return <Serit ton="hata" durum="bilinmiyor"><p role="alert"><Simge ad="alert" boyut="k" />{SONUC_BILINMIYOR}</p><Dugme simge="rotate" onClick={yenile}>Yeniden oku</Dugme></Serit>;
  // Düğmesizdir: yeniden basmak bir önceki değişikliği de geri alırdı.
  if (sira.geriAliniyor > 0 || sira.ileriAliniyor > 0) {
    const n = sira.geriAliniyor > 0 ? sira.geriAliniyor : sira.ileriAliniyor, [tek, cok] = sira.geriAliniyor > 0 ? ['Geri alınıyor', 'geri alınıyor'] : ['Yeniden yazılıyor', 'yeniden yazılıyor'];
    return <Serit durum="geri"><p><Simge ad="clock" boyut="k" /><span role="status">{n > 1 ? `${String(n)} değişiklik ${cok}` : tek}</span></p></Serit>;
  }
  if (son?.tur === 'red') return (
    <Serit ton="hata" durum="red">
      <p role="alert"><Simge ad="alert" boyut="k" /><span><b>{son.tasima ? `${son.ad} eski yerine döndü.` : `${son.ad} kaldırılmadı.`}</b> {son.neden}{son.dusen > 0 ? ` Ardından yaptığınız ${String(son.dusen)} değişiklik de yazılmadı.` : ''}</span></p>
      <Dugme onClick={kapat}>Tamam</Dugme>
    </Serit>
  );
  if (sira.hesapHatasi !== null && !bekliyor) return (
    <Serit ton="uyari" durum="hesaplanamadi">
      <p role="alert"><Simge ad="alert" boyut="k" /><span><b>{sira.hareketler.length > 0 ? 'Sıra kaydedildi, saatler hesaplanamadı.' : 'Saatler hesaplanamadı.'}</b> {sira.hesapHatasi}</span></p>
      <Dugme tur="birincil" simge="rotate" onClick={yenidenHesapla}>Yeniden hesapla</Dugme>{geri}
    </Serit>
  );
  if (bekliyor) {
    const adlar = [...sira.hareketler, ...sira.bekletilen];
    return (
      <Serit durum="hesap">
        <p><Simge ad="clock" boyut="k" /><span role="status">{adlar.length === 0 ? '' : `${adlar.length === 1 ? adlar[0]!.ad : `${String(adlar.length)} taşıma`}: `}{SAATLER_HESAPLANIYOR}{sn >= UZUN_SN ? `. ${UZUN_HESAP}` : ''}</span>{sn >= SURE_SN && <small aria-hidden="true">{`${String(sn)} sn`}</small>}</p>
        {geri}
      </Serit>
    );
  }
  if (kapali !== null) return <Serit ton="uyari" durum="kapali"><p role="status"><Simge ad="lock" boyut="k" />{kapali}</p></Serit>;
  if (son?.tur === 'tamam' && sonuc !== null) {
    const ad = son.hareketler.length === 1 ? son.hareketler[0]!.ad : `${String(son.hareketler.length)} taşıma`, tek = sonuc.isler.length === 1 ? sonuc.isler[0]! : null;
    const dikkat = sonuc.gecler.length > 0 || yer?.tuttu === false, tezgah = (id: string): string => m.tezgahlar.find((t) => t.id === id)?.kod ?? id;
    return (
      <Serit ton={dikkat ? 'uyari' : undefined} durum="sonuc">
        <p role="status" data-sira-sonucu={yer === null ? undefined : yer.tuttu ? 'tuttu' : 'tutmadi'}>
          <Simge ad={dikkat ? 'alert' : 'check'} boyut="k" />
          <span>
            <b>{tek === null ? `${ad} ${son.hareketler.length === 1 ? (tasimaMi(son.hareketler[0]!) ? 'yeni yerinde.' : 'kaldırıldı.') : 'yerleşti. Geri al sonuncuyu alır.'}` : `${ad}: ${tezgah(tek.tezgah)}, ${zaman(tek.S)}.`}</b>
            {yer !== null && ` ${yer.tuttu ? `İstenen yerde, ${isAdi(m, yer.komsu)} işinin ${yer.once ? 'önünde' : 'ardında'}.` : `İstenen yer (${isAdi(m, yer.komsu)} işinin ${yer.once ? 'önü' : 'ardı'}) tutmadı: ${yer.neden ?? ''}.`}`}
            {sonuc.degisen > 0 && ` ${String(sonuc.degisen)} işin saati değişti.`}
            {sonuc.gecler.length > 0 && <span className="tc-pyq-ps-gec">{` Geç kalan: ${sonuc.gecler.slice(0, GEC_YAZILAN).map((x) => `${x.no} (${x.once === null ? '' : `önce ${sureYaz(x.once)}, şimdi `}${sureYaz(x.sonra)})`).join(', ')}${sonuc.gecler.length > GEC_YAZILAN ? ` ve ${String(sonuc.gecler.length - GEC_YAZILAN)} emir daha` : ''}.`}</span>}
          </span>
        </p>
        {geri}<Dugme onClick={kapat}>Tamam</Dugme>
      </Serit>
    );
  }
  if (uyarilar.length > 0) return <Serit ton="uyari" durum="uyari"><p role="status"><Simge ad="alert" boyut="k" /><span>{uyarilar.slice(0, 2).join(' ')}{uyarilar.length > 2 ? ` ve ${String(uyarilar.length - 2)} uyarı daha; Canlıya al penceresinde` : ''}</span></p></Serit>;
  return null;
}
