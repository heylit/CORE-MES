import type { ReactNode } from 'react';
import type { Etki } from '#paylasilan/sozlesme/ayarlar.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import './etki-onizleme.css';

// Etkinin küçük sahnesi: ne yaptığını iki kez oynatır, sonra durur. `tur` değişince baştan oynar; 0 iken durağan hâli görünür.
// Sahne yalnız anlatımdır, ekran okuyucu adını ve açıklamasını satırdan okur.
const satirlar = (n: number, sinif = '') => Array.from({ length: n }, (_, i) => <i key={i} className={`tc-es-satir ${sinif}`} />);
const cubuklar = () => Array.from({ length: 5 }, (_, i) => <i key={i} className="tc-es-cubuk" />);
const SAHNELER: Readonly<Record<Etki, () => ReactNode>> = {
  'grafik-hareket': cubuklar,
  'deger-balonu': () => <>{cubuklar()}<b className="tc-es-balon">42</b></>,
  dalga: () => <span className="tc-es-dugme">Düğme<i className="tc-es-halka" /></span>,
  'pencere-kayma': () => <>{satirlar(3)}<span className="tc-es-pencere">{satirlar(2)}</span></>,
  'pencere-cekme': () => <span className="tc-es-telefon">{satirlar(4)}<span className="tc-es-cekmece"><i className="tc-es-tutamak" />{satirlar(2)}</span><i className="tc-es-parmak" /></span>,
  'sekme-cizgi': () => <span className="tc-es-sekmeler"><b>Bir</b><b>İki</b><b>Üç</b><i className="tc-es-cizgi" /></span>,
  'menu-gecis': () => <span className="tc-es-menulu"><span className="tc-es-dugme">Menü</span><span className="tc-es-menu">{satirlar(3)}</span></span>,
  'bildirim-kayma': () => <>{satirlar(3)}<span className="tc-es-bildirim"><Simge ad="check" />Kaydedildi</span></>,
  'tablo-iskelet': () => satirlar(4),
  kopyala: () => <span className="tc-es-numara">ORN-0042<span className="tc-es-degis"><Simge ad="kopya" /><Simge ad="check" /></span></span>,
  'canli-vurgu': () => satirlar(4),
  'yukleme-cizgisi': () => <><i className="tc-es-yukleme" />{satirlar(3)}</>,
  'hata-odagi': () => <span className="tc-es-kayan">{satirlar(3, 'tc-es-alan')}<i className="tc-es-satir tc-es-alan tc-es-hatali" />{satirlar(1, 'tc-es-alan')}</span>,
  'toplu-islem': () => <>{satirlar(4, 'tc-es-secilen')}<span className="tc-es-toplu">2 satır seçili</span></>,
  'kisayol-yardimi': () => <><kbd className="tc-es-tus">?</kbd><span className="tc-es-pencere">{satirlar(3)}</span></>,
  kaydedildi: () => <span className="tc-es-dugme tc-es-kaydet"><span>Kaydet</span><span><Simge ad="check" />Kaydedildi</span></span>,
  'yapiskan-baslik': () => <><span className="tc-es-kayan">{satirlar(9)}</span><i className="tc-es-baslik" /></>,
  'takilma-korumasi': () => <><i className="tc-es-kutu" /><b className="tc-es-sade">Sade</b></>,
};

export function EtkiOnizleme({ etki, tur }: { etki: Etki; tur: number }) {
  return (
    <span key={tur} className="tc-es" data-etki={etki} data-oynar={tur > 0 ? '' : undefined} aria-hidden="true">
      {SAHNELER[etki]()}
    </span>
  );
}
