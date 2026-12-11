import { useState } from 'react';
import type { KartsizTeslimAyrintisi, RefakatPartisiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';

// 3337 (3337-2 a): emre giden lotlu hammadde kartsız gitmez. Sunucu gönderimi kartın emri ve lotuyla reddeder; pencere kartı açar,
// bu cihazın varsayılan yazıcısına basar ve gönderimi kartla yineler. Varsayılan yazıcı yoksa kart Etiket Merkezi'nde bekler.
export type KartsizBilgi = { uretimEmriId: number; partiId: number; malzemeId: number };
export function kartsizBilgisi(hata: unknown): KartsizBilgi | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'DOGRULAMA') return null;
  const k = (hata.govde as { ayrinti?: Partial<KartsizTeslimAyrintisi> }).ayrinti?.kartsiz;
  return k && typeof k.uretimEmriId === 'number' && typeof k.partiId === 'number' && typeof k.malzemeId === 'number' ? k : null;
}

// 4348 A1: lot emrin reçetesinde yoksa sunucu (Uyarır ayarında) 409 `receteDisi` döner; istek `receteDisiOnay: true` ile yinelenir.
export function receteDisiMi(hata: unknown): boolean {
  return hata instanceof ApiHatasi && (hata.govde as { ayrinti?: { receteDisi?: unknown } }).ayrinti?.receteDisi === true;
}

// 4404 D7: kart açılınca basılmaz (D5 ile aynı); teslimin malzeme etiketi basılır, kartın kâğıdı gerekirse Etiket Merkezi'nden.
// lot: çağıran lotu adıyla biliyorsa (teslim penceresi birkaç kartsız lotu sırayla sorar) hangisi olduğu pencerede yazılır.
export function KartaDonusturPenceresi({ bilgi, yukleniyor, gonder, vazgec, lot }: {
  bilgi: KartsizBilgi | null; yukleniyor: boolean; gonder: (refakatPartisiId: number, partiId: number) => void; vazgec: () => void; lot?: string | null;
}) {
  const { bildir } = useBildirim();
  const [aciliyor, setAciliyor] = useState(false);
  const [receteDisi, setReceteDisi] = useState<string | null>(null);
  const donustur = async () => {
    if (bilgi === null) return;
    setAciliyor(true);
    try {
      const c = await api.post<RefakatPartisiCevabi>('/stok/refakat-partileri/ac', { uretimEmriId: bilgi.uretimEmriId, partiId: bilgi.partiId, ...(receteDisi !== null ? { receteDisiOnay: true } : {}) }, { istekKimligi: yeniIstekKimligi() });
      setReceteDisi(null);
      bildir('bilgi', `Kart ${c.refakat.etiket} açıldı; teslim kartla yapılır, malzeme etiketi basılır.`);
      gonder(c.refakat.id, bilgi.partiId);
    } catch (h) {
      if (receteDisiMi(h)) setReceteDisi(hataIletisi(h, 'Lot emrin reçetesinde yok.'));
      else bildir('hata', hataIletisi(h, 'Refakat kartı açılamadı.'));
    } finally {
      setAciliyor(false);
    }
  };
  return (
    <Pencere acik={bilgi !== null} kapat={() => { setReceteDisi(null); vazgec(); }} baslik="Refakat kartıyla gider"
      alt={(
        <>
          <Dugme onClick={() => { setReceteDisi(null); vazgec(); }} disabled={aciliyor || yukleniyor} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" simge={receteDisi !== null ? 'alert' : 'route'} onClick={() => { void donustur(); }} yukleniyor={aciliyor || yukleniyor}>{receteDisi !== null ? 'Yine de aç' : 'Refakat kartına dönüştür'}</Dugme>
        </>
      )}>
      {lot && <p><strong>{lot}</strong></p>}
      {receteDisi !== null && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{receteDisi}</p>}
      <p className="tc-stok-not">
        Lot etiketi depoda kalır; emre giden malzeme refakat kartıyla gider. Kart açılır, teslim kartla yapılır ve malzeme etiketi basılır; kartın kâğıdı gerekirse Etiket Merkezi'nden basılır.
      </p>
    </Pencere>
  );
}
