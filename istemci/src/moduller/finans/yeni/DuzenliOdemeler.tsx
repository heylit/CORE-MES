import { Dugme, FormKarti, Rozet, useBildirim } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { duzenliOdendiKomutu } from './akislar.ts';
import { kisaTarih, tl } from './bicim.ts';
import { ymLong } from './motor.ts';
import { useFinansKomutu, type FinansVerisi } from './veri.ts';

// Bu ayın düzenli ödemeleri: formun alanı değildir, her satır kendi düğmesiyle kaydedilir.
export function DuzenliOdemeler({ finans: { V, motor } }: { finans: FinansVerisi }) {
  const ym = motor.bugun.slice(0, 7), komut = useFinansKomutu(), { bildir } = useBildirim();
  const odendi = (duzenliId: number) => {
    const s = duzenliOdendiKomutu(V, motor, duzenliId);
    if ('hata' in s) { bildir('hata', s.hata); return; }
    komut.mutate({ komutlar: s.komutlar, istekKimligi: yeniIstekKimligi() }, {
      onSuccess: () => { bildir('tamam', s.komutlar[0]!.basari); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Kaydedilemedi.')); },
    });
  };
  return (
    <FormKarti simge="calendar" baslik={`Bu ayın düzenli ödemeleri (${ymLong(ym)})`}>
      {motor.durum.recurring.length === 0 && <p className="tc-fy-not">Henüz düzenli ödeme tanımlanmadı. Ayarlar &gt; Nakit ve düzenli ödemeler'den tanımlanır.</p>}
      {motor.durum.recurring.map((r) => {
        const gecikme = motor.duzenliGecikmesi(r), kayit = gecikme === null ? motor.duzenliKaydi(r, ym) : undefined;
        const dovizli = r.paraBirimi !== undefined && r.paraBirimi !== 'TRY';
        return (
          <div key={r.id} className="tc-fy-satir tc-fy-odeme">
            <span><b>{r.name}</b><small>Her ayın {r.day}. günü · {r.cat}{gecikme !== null && ` · vadesi ${kisaTarih(gecikme)} geçti`}</small></span>
            <span className="tc-fy-odeme-sag">
              <b className="tc-fy-tutar">{r.kursuz ? 'Kur gerekir' : tl(r.amount)}</b>
              {kayit ? <Rozet ton="tamam">Ödendi {kisaTarih(kayit.date)}</Rozet>
                : dovizli ? <small className="tc-fy-not">Dövizli, faturasını girin</small>
                : r._duzenliId !== undefined && <Dugme simge="check" yukleniyor={komut.isPending} onClick={() => { odendi(r._duzenliId!); }}>Ödendi</Dugme>}
            </span>
          </div>
        );
      })}
      <p className="tc-fy-not">Tutar bu ay farklıysa aşağıdan girin.</p>
    </FormKarti>
  );
}
