// Sevkiyat işinde seyrek kararlar: adayda firma taşır (yalnız hazırsa, 3361) ve hazır olmadan sevke çıkarma (945); sevkiyattaki kalemde taşıma.
// Erken çıkış gerekçe ister; kim, ne zaman, neden kaleme yazılır.
import { useState } from 'react';
import type { SevkiyatIsi, Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import { CokSatir, Dugme, Pencere, Simge } from '../../ortak/arayuz/index.ts';
import { adayMi, isBasligi, isTuru, serbestKapaliNedeni, tasimaAdi, YON_SIMGESI } from './isler.ts';

const EN_AZ_GEREKCE = 10;

export function DigerPenceresi({ r, erkenZorlar, calisiyor, kapat, serbestBirak, tasimaDegistir }: {
  r: SevkiyatIsi; erkenZorlar: boolean; calisiyor: boolean; kapat: () => void;
  serbestBirak: (tasima: Tasima, gerekce: string | null) => void; tasimaDegistir: (t: Tasima) => void;
}) {
  const [gerekce, gerekceYaz] = useState('');
  const [hata, hataYaz] = useState(false);
  const aday = adayMi(r), kapaliNedeni = serbestKapaliNedeni(r);
  const erken = () => {
    if (gerekce.trim().length < EN_AZ_GEREKCE) { hataYaz(true); return; }
    serbestBirak(r.tasima ?? 'biz', gerekce.trim());
  };
  return (
    <Pencere acik kapat={kapat} baslik={aday ? `${isTuru(r)} · ${isBasligi(r)}` : `Taşıma · ${isBasligi(r)}`} alt={<Dugme onClick={kapat}>Vazgeç</Dugme>}>
      <div className="tc-si-diger">
        {aday ? (
          <button type="button" className="tc-si-secenek" disabled={calisiyor || kapaliNedeni !== null} onClick={() => serbestBirak('firma', null)}>
            <Simge ad="minus" /><span><b>{tasimaAdi('firma', r.yon)}</b><small>{kapaliNedeni ?? 'Firma kendisi alır ya da getirir. Araç işi açılmaz; depo hareketi yine yapılır.'}</small></span>
          </button>
        ) : (['biz', 'firma'] as const).map((t) => (
          <button key={t} type="button" className="tc-si-secenek" aria-pressed={(r.tasima ?? 'biz') === t} disabled={calisiyor} onClick={() => tasimaDegistir(t)}>
            <Simge ad={t === 'firma' ? 'minus' : YON_SIMGESI[r.yon]} />
            <span><b>{tasimaAdi(t, r.yon)}</b>
              <small>{t === 'firma' ? 'Firma kendisi alır ya da getirir: araç işi açılmaz, depo hareketi yine yapılır.' : r.yon === 'gidis' ? 'Biz götürürüz: plan onaylanınca depo çıkışı yapılır.' : 'Biz gidip alırız: plan onaylanınca depo kabulü bekler.'}</small></span>
          </button>
        ))}
        {(r.asama === 'hazir-degil' || r.asama === 'bekliyor') && (!erkenZorlar ? (
          <p className="tc-si-kilit"><Simge ad="lock" boyut="k" />Hazır olmadan sevke çıkarmayı yalnız sevkiyat sorumlusu ya da yönetici yapar.</p>
        ) : (
          <fieldset className="tc-si-erken">
            <legend>Hazır olmadan sevke çıkar</legend>
            <p>Kalem sistemde bitmiş görünmüyor{r.ilerleme ? ` (${r.ilerleme})` : ''}. Gerçekte hazırsa iş şimdi araç bekleyenlere düşer. Kim, ne zaman ve neden yazılır; depo çıkışında stok yoksa uyarı çıkar.</p>
            <CokSatir etiket="Gerekçe (zorunlu)" rows={2} maxLength={400} placeholder="Ör. son kontrol bitti, emir kapatılmadı" value={gerekce}
              onChange={(e) => { gerekceYaz(e.target.value); hataYaz(false); }} {...(hata ? { hata: 'Gerekçe en az 10 karakter olmalı.' } : {})} />
            <Dugme tur="birincil" simge="route" yukleniyor={calisiyor} onClick={erken}>Şimdi sevke çıkar</Dugme>
          </fieldset>
        ))}
      </div>
    </Pencere>
  );
}
