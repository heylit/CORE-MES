import { useState } from 'react';
import type { EtiketOlcusu } from '#paylasilan/etiket-sabitleri.ts';
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { a4OlurMu } from './a4.ts';
import { olcuYazicilari, olcuYazicisiKaydet } from './cihaz-yazicisi.ts';
import { olcuCoz } from './ozel-olcu.ts';
import { eslesmeKaldirilabilir, eslesmeyiKaldir, usbHatasi, yaziciDegistir, yaziciEsle, type UsbAygit } from './web-usb.ts';
import { useUsb, useYaziciYollari, yolDegeri } from './yazici-yollari.ts';

function UsbEslesmesi({ usb, setUsb }: { usb: UsbAygit | null; setUsb: (a: UsbAygit | null) => void }) {
  const [hata, setHata] = useState<string | null>(null);
  const dene = (is: () => Promise<void>) => { setHata(null); is().catch((h: unknown) => setHata(usbHatasi(h).message)); };
  return (
    <div className="tc-etk-hucre">
      <p className="tc-etk-not">{usb ? `USB: ${usb.productName ?? 'yazıcı'} bu bilgisayarda bağlı.` : 'USB yazıcı bu bilgisayara henüz bağlanmadı.'}</p>
      {hata !== null && <p className="tc-etk-hata" role="alert">{hata}</p>}
      <div className="tc-etk-dugmeler">
        {usb
          ? <Dugme simge="rotate" onClick={() => dene(async () => { const a = await yaziciDegistir(usb); if (a) setUsb(a); })}>Başka USB yazıcı seç</Dugme>
          : <Dugme simge="laptop" onClick={() => dene(async () => { const a = await yaziciEsle(); if (a) setUsb(a); })}>USB yazıcıyı bu bilgisayara bağla</Dugme>}
        {usb && eslesmeKaldirilabilir(usb) && <Dugme simge="x" onClick={() => dene(async () => { await eslesmeyiKaldir(usb); setUsb(null); })}>Eşleşmeyi kaldır</Dugme>}
      </div>
    </div>
  );
}

// 4871: bir ölçünün bu cihazdaki yazıcısı. Seçim yalnız "Kaydet" ile yazılır; `olculer` birden çoksa hangi rulo olduğu da burada seçilir.
export function YaziciPenceresi({ olculer, olcu: ilk, kapat, kaydedildi }: {
  olculer: readonly EtiketOlcusu[]; olcu: EtiketOlcusu; kapat: () => void; kaydedildi?: (olcu: EtiketOlcusu) => void;
}) {
  const { liste, yollar, agKapali } = useYaziciYollari(true);
  const [olcu, setOlcu] = useState(ilk);
  const kayitli = olcuYazicilari()[olcu];
  const [secilen, setSecilen] = useState<string | null>(null);
  const yol = yollar.find((y) => y.deger === (secilen ?? (kayitli ? yolDegeri(kayitli) : ''))) ?? null;
  const [rulo, setRulo] = useState(() => ({ acik: kayitli?.olcu !== undefined, en: String(kayitli?.olcu?.genislik ?? ''), boy: String(kayitli?.olcu?.yukseklik ?? '') }));
  const [a4, setA4] = useState(kayitli?.kagit === 'a4');
  const kagitSorulur = yol?.tur === 'tarayici' && a4OlurMu(olcu);
  const a4Secili = kagitSorulur && a4;
  const cozum = olcuCoz(rulo.en, rulo.boy);
  const [usb, setUsb] = useUsb(yol?.tur === 'usb');
  const uygun = yol !== null && (a4Secili || !rulo.acik || cozum.olcu !== null) && (yol.tur !== 'usb' || Boolean(usb));
  const olcuSec = (o: EtiketOlcusu) => {
    const k = olcuYazicilari()[o];
    const y = k?.olcu;
    setA4(k?.kagit === 'a4');
    setOlcu(o); setSecilen(null); setRulo({ acik: y !== undefined, en: String(y?.genislik ?? ''), boy: String(y?.yukseklik ?? '') });
  };
  return (
    <Pencere acik kapat={kapat} baslik={olculer.length > 1 ? 'Bu cihazın yazıcısı' : `Bu cihazın ${olcu} yazıcısı`} alt={(<>
      <Dugme onClick={kapat}>Vazgeç</Dugme>
      <Dugme tur="birincil" simge="check" disabled={!uygun} onClick={() => {
        if (yol === null) return;
        olcuYazicisiKaydet(olcu, { yaziciId: yol.yaziciId, yaziciAd: yol.ad, baglanti: yol.tur, ...(a4Secili ? { kagit: 'a4' as const } : rulo.acik && cozum.olcu ? { olcu: cozum.olcu } : {}) });
        kaydedildi?.(olcu);
        kapat();
      }}>Kaydet</Dugme>
    </>)}>
      <div className="tc-etk-form">
        {liste.isPending && <DurumKutusu durum="yukleniyor" />}
        {liste.isError && <DurumKutusu durum="hata" mesaj="Yazıcı listesi alınamadı." yenile={() => { void liste.refetch(); }} />}
        {olculer.length > 1 && <Secim etiket="Takılı etiket" value={olcu} onChange={(e) => olcuSec(e.target.value as EtiketOlcusu)} secenekler={olculer.map((o) => ({ deger: o, baslik: `${o} mm` }))} />}
        {liste.isSuccess && (
          <Secim etiket="Yazıcı" value={yol?.deger ?? ''} onChange={(e) => setSecilen(e.target.value)}
            secenekler={[...(yol === null ? [{ deger: '', baslik: 'Seçin' }] : []), ...yollar.map((y) => ({ deger: y.deger, baslik: y.baslik }))]} />
        )}
        {agKapali !== null && <p className="tc-etk-not">{agKapali}</p>}
        {yol?.tur === 'usb' && usb !== undefined && <UsbEslesmesi usb={usb} setUsb={setUsb} />}
        {yol?.tur === 'dosya' && <p className="tc-etk-not">Her basımda komut dosyası iner; yazıcının kendi aracıyla gönderirsiniz.</p>}
        {yol?.tur === 'tarayici' && <p className="tc-etk-not">Her basımda Windows yazdırma penceresi açılır. Terminaldeki etiketler için ağ ya da USB yazıcı seçin.</p>}
        {kagitSorulur && (
          <Secim etiket="Kâğıt" value={a4 ? 'a4' : 'rulo'} onChange={(e) => setA4(e.target.value === 'a4')}
            secenekler={[{ deger: 'rulo', baslik: 'Etiket rulosu, her etiket ayrı sayfa' }, { deger: 'a4', baslik: 'A4 kâğıt, etiketler yan yana, kesilir' }]} />
        )}
        {a4Secili && <p className="tc-etk-not">Yazdırma penceresinde kâğıt A4, ölçek %100 olsun; "sayfaya sığdır" etiketi küçültür.</p>}
        {(yol?.tur === 'ag' || yol?.tur === 'usb') && <p className="tc-etk-not">{`Bu cihazda basılan bütün ${olcu} etiketler buraya gider; terminaldeki de.`}</p>}
        {!a4Secili && <IsaretKutusu etiket="Rulonun ölçüsü farklı" checked={rulo.acik} onChange={(e) => setRulo({ ...rulo, acik: e.target.checked })} />}
        {!a4Secili && rulo.acik && (<>
          <div className="tc-etk-secimler">
            <Girdi etiket="Etiket eni (mm)" inputMode="decimal" value={rulo.en} onChange={(e) => setRulo({ ...rulo, en: e.target.value })} hata={rulo.en === '' ? undefined : cozum.enHatasi} />
            <Girdi etiket="Etiket boyu (mm)" inputMode="decimal" value={rulo.boy} onChange={(e) => setRulo({ ...rulo, boy: e.target.value })} hata={rulo.boy === '' ? undefined : cozum.boyHatasi} />
          </div>
          <p className="tc-etk-not">{`${olcu} tasarımı bu ölçüye orantılı yerleşir. Okunmayacak kadar küçükse basılmaz.`}</p>
        </>)}
      </div>
    </Pencere>
  );
}
