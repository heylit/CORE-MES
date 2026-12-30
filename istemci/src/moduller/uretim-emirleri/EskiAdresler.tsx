import { Navigate, useSearchParams } from 'react-router-dom';

// 5655, 5656: Adım Durumu, Üretim girişi ve kayıtlar ayrı sekmeydi. Eski bağlantı (bildirim, yer imi, başka ekran) aramasıyla yeni yerine gider.
export const SABLON_ADRESI = '/uretim-emirleri/hazirlik-listesi?sekme=sablon';
export const GIRIS_YOLU = '/uretim-emirleri/giris';
const LISTE = '/uretim-emirleri';
const adresYap = (yol: string, sorgu: URLSearchParams) => ({ pathname: yol, search: sorgu.toString() });
const aramali = (yol: string, ara: string) => adresYap(yol, new URLSearchParams(ara === '' ? {} : { ara }));

function adimDurumununYeri(adres: URLSearchParams) {
  const emir = adres.get('emir') ?? '';
  if (/^[1-9]\d*$/.test(emir)) return adresYap(`${LISTE}/${emir}`, new URLSearchParams());
  return aramali(LISTE, adres.get('adim-ara') ?? adres.get('ara') ?? '');
}
// Üretim Emirleri listesine gelen eski görünüm adresi; listenin kendi adresiyse null.
export function listeninYeniYeri(adres: URLSearchParams): ReturnType<typeof adresYap> | null {
  const ara = adres.get('ara') ?? '';
  const akis = adres.get('akis');
  if (adres.get('gorunum') === 'adim-durumu') return adimDurumununYeri(adres);
  if (adres.get('gorunum') !== 'akis') return null;
  // 5425: görünümü yazmayan aramalı bağlantı kayıtlarındır.
  return aramali(akis === 'kayitlar' || (akis === null && ara !== '') ? `${LISTE}/kayitlar` : GIRIS_YOLU, ara);
}

export function EskiAdimDurumu() {
  const [adres] = useSearchParams();
  if (adres.get('gorunum') === 'sablon') return <Navigate replace to={SABLON_ADRESI} />;
  return <Navigate replace to={adimDurumununYeri(adres)} />;
}
