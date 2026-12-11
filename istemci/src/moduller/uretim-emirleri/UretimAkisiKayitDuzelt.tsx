import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ElleDuzeltmeBilgisi, ElleDuzeltmeGovdesi } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { Bant, Dugme, Girdi, Menu, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';

// 4401: satırdaki Düzelt'in yanında "Diğer düzeltmeler". Nötrle satırı sıfırlar (adımın sayacından düşer, stok olayı ters yazılır);
// kayıt silinmez, satır "Geri alındı" olarak kalır ve düzeltme kim, ne zaman, neden ile defterdedir. Engel (kapanış onaylı, yetki)
// pencerede sunucudan okunur: satır başına önceden sorgu atılmaz.
type Pencereler = 'notr' | null;

export function UretimAkisiKayitDuzelt({ satir, sayimId, tur }: { satir: UretimAkisiSatiri; sayimId: number; tur: 'saglam' | 'hurda' }) {
  const [acik, setAcik] = useState<Pencereler>(null);
  const adi = `${zamanMetni(satir.zaman) ?? ''} ${tur === 'saglam' ? 'Sağlam' : 'Hurda'} ${String((tur === 'saglam' ? satir.saglam : satir.hurda) ?? '')}`.trim();
  return (
    <>
      <Menu etiket={`Diğer düzeltmeler: ${adi}`} ipucu="Diğer düzeltmeler" ogeler={[
        { anahtar: 'notr', baslik: 'Nötrle (satırı sıfırla)', simge: 'rotate', sec: () => { setAcik('notr'); } },
      ]} />
      {acik === 'notr' && <NotrlePenceresi satir={satir} sayimId={sayimId} adi={adi} kapat={() => { setAcik(null); }} />}
    </>
  );
}

export function KapanisKilidiBandi({ emirId, engel }: { emirId: number; engel: string }) {
  return (
    <Bant ton="uyari" eylem={<Link className="tc-ua-baglanti" to={`/uretim-emirleri/kapanis?emir=${String(emirId)}`}>Kapanışı geri aç</Link>}>{engel}</Bant>
  );
}

function NotrlePenceresi({ satir, sayimId, adi, kapat }: { satir: UretimAkisiSatiri; sayimId: number; adi: string; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const bilgi = useQuery({
    queryKey: [...anahtarlar.hepsi, 'uretim-akisi', 'elle-duzeltme', sayimId] as const,
    queryFn: () => api.get<ElleDuzeltmeBilgisi>(`/adimli-emirler/elle-duzeltme/${String(sayimId)}`),
  });
  const [neden, setNeden] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [kimlik] = useState(yeniIstekKimligi);
  // Çift tık: bekleme durumu bir sonraki çizimde gelir; araya düşen ikinci tık ikinci istek göndermez.
  const kilit = useRef(false);
  const b = bilgi.data;
  const engel = b?.engel ?? null;
  const onayla = async () => {
    if (b === undefined || engel !== null) return;
    if (neden.trim() === '') { setHata('Nötrleme nedenini yazın.'); return; }
    if (kilit.current) return;
    kilit.current = true;
    setGonderiliyor(true);
    const govde: ElleDuzeltmeGovdesi = { sayimId, adet: 0, hurdaNedeniId: null, neden: neden.trim(), notr: true };
    try {
      await tekrarKorumaliGonder((d) => api.post(`/adimli-emirler/${String(b.emirId)}/elle-duzeltme`, govde, d), { istekKimligi: kimlik });
      bildirim.bildir('tamam', `${adi}: nötrlendi; satır "Geri alındı" olarak kaldı.`);
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      kapat();
    } catch (h) {
      setHata(hataIletisi(h, 'Nötrlenemedi.'));
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };
  const baslik = `Nötrle: ${satir.emir?.no ?? ''}${satir.adim === null ? '' : ` · OP ${String(satir.adim.opNo)}`}`;
  return (
    <Pencere acik kapat={kapat} baslik={baslik} alt={(
      <>
        <Dugme onClick={kapat} disabled={gonderiliyor}>Vazgeç</Dugme>
        <Dugme tur="tehlike" simge="rotate" yukleniyor={gonderiliyor} disabled={b === undefined || engel !== null}
          onClick={() => { void onayla(); }}>Nötrle</Dugme>
      </>
    )}>
      <div className="tc-emir-form">
        <p>
          {b === undefined ? adi : `${zamanMetni(satir.zaman) ?? ''} ${b.tur === 'saglam' ? 'Sağlam' : 'Hurda'} ${String(b.adet)}`} satırı sıfırlanır:
          adımın sayacından düşer, stok olayı ters yazılır. Satır silinmez, "Geri alındı" olarak kalır.
        </p>
        {bilgi.isError && <Bant ton="hata" rol="alert">{hataIletisi(bilgi.error, 'Satırın durumu okunamadı.')}</Bant>}
        {b !== undefined && engel !== null && (b.kapanisKilitli
          ? <KapanisKilidiBandi emirId={b.emirId} engel={engel} />
          : <Bant ton="uyari">{engel}</Bant>)}
        <Girdi etiket="Nötrleme nedeni" value={neden} maxLength={200} required autoFocus disabled={engel !== null}
          onChange={(o) => { setNeden(o.target.value); setHata(null); }} />
        {hata !== null && <Bant ton="hata" rol="alert">{hata}</Bant>}
      </div>
    </Pencere>
  );
}
