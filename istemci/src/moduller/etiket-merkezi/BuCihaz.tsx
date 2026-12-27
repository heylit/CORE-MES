import { useState } from 'react';
import { ETIKET_OLCULERI, TUR_TASARIMLARI, type EtiketOlcusu } from '#paylasilan/etiket-sabitleri.ts';
import type { SablonTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { Bant, Dugme, Kart } from '../../ortak/arayuz/index.ts';
import { useBasim } from './basim.tsx';
import { gecisiGordu, gecistenKalanlar, olcuYazicilari, tasarimAnahtari, type YaziciYolu } from './cihaz-yazicisi.ts';
import { olcuYazisi } from './ozel-olcu.ts';
import { YaziciPenceresi } from './YaziciPenceresi.tsx';

const YOL_ADI: Record<YaziciYolu, string> = { ag: 'ağ', usb: 'USB, bu bilgisayar', dosya: 'komut dosyası', tarayici: 'Windows yazdırma' };
const KISA_AD: Record<SablonTuru, string> = {
  teslim: 'teslim', lot: 'mal kabul', 'kalite-durum': 'kalite', 'hatali-parca': 'hatalı parça', 'sevk-koli': 'sevk kolisi', malzeme: 'malzeme kodu', konum: 'yer', istasyon: 'teslim yeri', raf: 'raf', refakat: 'refakat kartı', deneme: '',
};
const kullananlar = (o: EtiketOlcusu): string =>
  (Object.keys(TUR_TASARIMLARI) as SablonTuru[]).filter((t) => t !== 'deneme' && tasarimAnahtari(t, o) !== null).map((t) => KISA_AD[t]).join(', ');

// 4871: bu cihazın yazıcıları ölçü başınadır (rulo yazıcının içindedir). Deneme etiketi seçilen yazıcıyı gerçek kâğıtta sınar.
export function BuCihaz() {
  const [, yenile] = useState(0);
  const [sec, setSec] = useState<EtiketOlcusu | null>(null);
  const [sonuc, setSonuc] = useState<{ ton: 'tamam' | 'uyari' | 'hata'; metin: string } | null>(null);
  const [kalan, setKalan] = useState(gecistenKalanlar);
  const { bas, basiyor, sayfalar } = useBasim();
  const yazicilar = olcuYazicilari();
  const dene = async (o: EtiketOlcusu, anahtar: string) => {
    const yazici = yazicilar[o];
    if (yazici === undefined) return;
    const c = await bas({ sablonAnahtar: anahtar, adet: 1, yazici }, false);
    if (c.durum === 'gitti') setSonuc({ ton: 'tamam', metin: `${o} deneme etiketi ${yazici.yaziciAd} yazıcısına gönderildi. Kenarda kesilen yazı var mı bakın, kodu okutun.` });
    else if (c.durum === 'belirsiz') setSonuc({ ton: 'uyari', metin: 'Deneme etiketi çıktı mı bilinmiyor, yazıcıya bakın.' });
    else if (c.durum === 'gitmedi') setSonuc({ ton: 'hata', metin: `Deneme etiketi basılmadı. ${c.neden}` });
  };
  return (
    <Kart baslik="Bu cihaz" simge="printer">
      <div className="tc-etk-form">
        <p className="tc-etk-not">Her etiket ölçüsünün yazıcısı bir kez seçilir. Bu cihazda basılan bütün etiketler, terminaldekiler de, oraya gider.</p>
        {kalan.length > 0 && (
          <Bant ton="uyari" eylem={<Dugme onClick={() => { gecisiGordu(); setKalan([]); }}>Tamam</Dugme>}>
            {`Yazıcı artık etiket türüne göre değil ölçüye göre seçiliyor. Eskiden seçili ${kalan.join(', ')} bırakıldı; aşağıdaki seçimi kontrol edin.`}
          </Bant>
        )}
        {sonuc && <Bant ton={sonuc.ton}>{sonuc.metin}</Bant>}
        <ul className="tc-etk-kayitlar-listesi" aria-label="Etiket ölçüleri">
          {ETIKET_OLCULERI.map((o) => {
            const y = yazicilar[o];
            const deneme = tasarimAnahtari('deneme', o);
            return (
              <li key={o} className="tc-etk-kayit">
                <span className="tc-etk-kayit-govde">
                  <strong className="tc-etk-no">{`${o} mm`}</strong>
                  <span>{y ? `${y.yaziciAd} · ${YOL_ADI[y.baglanti]}${y.kagit === 'a4' ? ' · A4 kâğıt' : ''}${y.olcu ? ` · takılı rulo ${olcuYazisi(y.olcu)}` : ''}` : 'Yazıcı seçilmedi'}</span>
                  <span className="tc-etk-not">{kullananlar(o)}</span>
                </span>
                <div className="tc-etk-kayit-son">
                  {y && deneme !== null && <Dugme simge="printer" disabled={basiyor} aria-label={`${o} deneme bas`} onClick={() => { void dene(o, deneme); }}>Deneme bas</Dugme>}
                  <Dugme tur={y ? 'ikincil' : 'birincil'} aria-label={`${o} ${y ? 'yazıcısını değiştir' : 'yazıcısını seç'}`} onClick={() => setSec(o)}>{y ? 'Değiştir' : 'Yazıcı seç'}</Dugme>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      {sec !== null && <YaziciPenceresi olculer={[sec]} olcu={sec} kapat={() => setSec(null)} kaydedildi={() => { setSonuc(null); yenile((n) => n + 1); }} />}
      {sayfalar}
    </Kart>
  );
}
