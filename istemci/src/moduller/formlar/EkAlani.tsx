import { useEffect, useRef, useState } from 'react';
import type { FormEki, Oge } from '#paylasilan/sozlesme/formlar.ts';
import { Dugme, DurumKutusu, Pencere, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { ikiliOku, kaydet } from '../../ortak/veri/dosya-aktarimi.ts';
import { FOTO_KABUL } from '../../ortak/veri/foto-hazirla.ts';
import { TUR_UYMAZ, boyMetni, ekYolu, resimMi, useEkBaglami, type Yukleme } from './ekler.ts';
import { zamanMetni } from './gorunum.ts';

const MIME: Record<FormEki['tur'], string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' };

// Dosya yalnız istenince okunur: her açılış indirme kaydına girer, sayfa kendiliğinden dosya çekmez.
function EkPenceresi({ yol, ek, kapat }: { yol: string; ek: FormEki; kapat: () => void }) {
  const [dosya, dosyaYaz] = useState<{ veri: Uint8Array; adres: string } | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const { tur } = ek;
  useEffect(() => {
    const iptal = new AbortController();
    let adres: string | null = null;
    ikiliOku(`${yol}/dosya`, iptal.signal).then((veri) => {
      if (iptal.signal.aborted) return;
      adres = URL.createObjectURL(new Blob([new Uint8Array(veri)], { type: MIME[tur] }));
      dosyaYaz({ veri, adres });
    }, (h: unknown) => { if (!iptal.signal.aborted) hataYaz(hataIletisi(h, 'Dosya açılamadı')); });
    return () => { iptal.abort(); if (adres !== null) URL.revokeObjectURL(adres); };
  }, [yol, tur]);
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={ek.ad}
      alt={<Dugme simge="download" disabled={dosya === null} onClick={() => { if (dosya) kaydet(dosya.veri, ek.ad, MIME[tur]); }}>İndir</Dugme>}>
      {hata !== null
        ? <DurumKutusu durum="hata" mesaj={hata} />
        : dosya === null
          ? <DurumKutusu durum="yukleniyor" mesaj="Dosya açılıyor" />
          : tur === 'pdf'
            ? <iframe className="tc-frm-pdf" title={ek.ad} src={dosya.adres} />
            : <img className="tc-frm-ek-resim" alt={ek.ad} src={dosya.adres} onError={() => hataYaz('Resim açılamadı; indirip deneyin.')} />}
    </Pencere>
  );
}

function YuklemeSatiri({ y, yeniden, birak }: { y: Yukleme; yeniden: () => void; birak: () => void }) {
  return (
    <li className="tc-frm-ek">
      <Simge ad={y.hata !== null ? 'alert' : resimMi(y.dosya) ? 'camera' : 'file'} boyut="k" />
      <span className="tc-frm-ek-ad">
        {y.dosya.name}
        {y.hata === null
          ? <progress max={1} value={y.oran} aria-label={`${y.dosya.name} yükleniyor`} />
          : <span className="tc-frm-hata" role="alert">{`Eklenmedi. ${y.hata}`}</span>}
      </span>
      {y.hata !== null && (
        <>
          {y.hata !== TUR_UYMAZ && <Dugme simge="rotate" onClick={yeniden}>Yeniden dene</Dugme>}
          <Dugme simge="x" aria-label={`${y.dosya.name}: vazgeç`} title="Vazgeç" onClick={birak} />
        </>
      )}
    </li>
  );
}

export function EkAlani({ oge, kapali, baslikId }: { oge: Extract<Oge, { tur: 'ek' }>; kapali: boolean; baslikId: string }) {
  const b = useEkBaglami();
  const { bildir } = useBildirim();
  const kamera = useRef<HTMLInputElement>(null);
  const secici = useRef<HTMLInputElement>(null);
  const [acik, acikYaz] = useState<FormEki | null>(null);
  const [siliniyor, siliniyorYaz] = useState<string | null>(null);
  if (b === null) return <div className="tc-frm-kutu"><Simge ad="camera" boyut="k" /> Dosyalar form doldurulurken eklenir.</div>;
  const ekler = b.kayit.ekler[oge.anahtar] ?? [];
  const yuklemeler = b.yuklemeler.filter((y) => y.oge === oge.anahtar);
  const gecmis = b.kayit.ekGecmisi.filter((g) => g.oge === oge.anahtar);
  const dolu = ekler.length + yuklemeler.filter((y) => y.hata === null).length >= oge.enCok;
  const secildi = (girdi: HTMLInputElement) => {
    b.ekle(oge.anahtar, oge.enCok, [...(girdi.files ?? [])]);
    girdi.value = '';
  };
  const kaldir = (e: FormEki) => {
    siliniyorYaz(e.ozet);
    b.kaldir(oge.anahtar, e.ozet)
      .then(() => {
        bildir('bilgi', `${e.ad} silindi.`, {
          eylem: { etiket: 'Geri al', yap: () => { b.geriKoy(oge.anahtar, e).catch((h: unknown) => { bildir('hata', hataIletisi(h, 'Dosya geri alınamadı')); }); } },
        });
      })
      .catch((h: unknown) => { bildir('hata', hataIletisi(h, 'Dosya silinemedi')); })
      .finally(() => { siliniyorYaz(null); });
  };
  return (
    <div className="tc-frm-yigin" role="group" aria-labelledby={baslikId}>
      {ekler.length + yuklemeler.length > 0 && (
        <ul className="tc-frm-ekler">
          {ekler.map((e) => (
            <li key={e.ozet} className="tc-frm-ek">
              <Simge ad={e.tur === 'pdf' ? 'file' : 'camera'} boyut="k" />
              <button type="button" className="tc-frm-ek-ad tc-frm-ek-ac" onClick={() => acikYaz(e)}>
                {e.ad}
                <span className="tc-frm-soluk">{`${boyMetni(e.boyut)} · ${e.ekleyen?.ad ?? '—'} · ${zamanMetni(e.zaman)}`}</span>
              </button>
              {!kapali && <Dugme simge="trash" aria-label={`${e.ad}: sil`} title="Sil" yukleniyor={siliniyor === e.ozet} disabled={siliniyor !== null} onClick={() => kaldir(e)} />}
            </li>
          ))}
          {yuklemeler.map((y) => <YuklemeSatiri key={y.kimlik} y={y} yeniden={() => b.yeniden(y)} birak={() => b.birak(y)} />)}
        </ul>
      )}
      {kapali && ekler.length === 0 && <div className="tc-frm-kutu">Dosya yok.</div>}
      {!kapali && (
        <span className="tc-frm-satir">
          <input ref={kamera} hidden type="file" accept="image/*" capture="environment" aria-label={`${oge.baslik}: fotoğraf çek`} onChange={(e) => secildi(e.target)} />
          <input ref={secici} hidden type="file" multiple accept={`${FOTO_KABUL},application/pdf`} aria-label={`${oge.baslik}: dosya seç`} onChange={(e) => secildi(e.target)} />
          <span className="tc-frm-ek-kamera"><Dugme simge="camera" disabled={dolu} onClick={() => kamera.current?.click()}>Fotoğraf çek</Dugme></span>
          <Dugme simge="plus" disabled={dolu} onClick={() => secici.current?.click()}>Dosya seç</Dugme>
          <span className="tc-frm-soluk">{dolu ? `En çok ${String(oge.enCok)} dosya eklendi.` : `En çok ${String(oge.enCok)} dosya; fotoğraf ya da PDF, dosya başına 10 MB.`}</span>
        </span>
      )}
      {gecmis.length > 0 && (
        <div className="tc-frm-soluk">
          Onaya gönderildikten sonra:
          <ul className="tc-frm-ek-gecmis">
            {gecmis.map((g, i) => <li key={i}>{`${g.ad} ${g.olay === 'ek-ekledi' ? 'eklendi' : 'silindi'} · ${g.kisi?.ad ?? '—'} · ${zamanMetni(g.zaman)}`}</li>)}
          </ul>
        </div>
      )}
      {acik !== null && <EkPenceresi yol={ekYolu(b.kayit.id, oge.anahtar, acik.ozet)} ek={acik} kapat={() => acikYaz(null)} />}
    </div>
  );
}
