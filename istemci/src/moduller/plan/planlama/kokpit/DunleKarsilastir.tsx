import { useEffect, useState } from 'react';
import type { DunkuPlanCevabi } from '#paylasilan/sozlesme/plan-dunle.ts';
import { Dugme, DurumKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { dunBuSaat, enGec, girdiAni, yerelGirdi } from './dunle.ts';
import './dunle.css';

type Okuma = { tur: 'okunuyor' } | { tur: 'hata'; ileti: string } | { tur: 'tamam'; cevap: DunkuPlanCevabi };

// 4236 K4: seçilen andaki onaylı plan ile tahtadaki planın karşılaştırması. Yalnız okur; planı değiştirmez. Açılışta dün bu saat seçilidir.
export function DunleKarsilastir({ kapat }: { kapat: () => void }) {
  const [simdi] = useState(() => Date.now());
  const [an, setAn] = useState(() => dunBuSaat(simdi));
  const [okuma, setOkuma] = useState<Okuma>({ tur: 'okunuyor' });
  useEffect(() => {
    let gecerli = true; setOkuma({ tur: 'okunuyor' });
    api.get<DunkuPlanCevabi>(`/plan/planlama-calismasi/dunku-plan?an=${encodeURIComponent(new Date(an).toISOString())}`).then(
      (cevap) => { if (gecerli) setOkuma({ tur: 'tamam', cevap }); },
      (h: unknown) => { if (gecerli) setOkuma({ tur: 'hata', ileti: hataIletisi(h, 'Dünkü plan okunamadı.') }); },
    );
    return () => { gecerli = false; };
  }, [an]);
  return (
    <section className="tc-pyq-dunle" aria-label="Dünle karşılaştır" data-dunle="">
      <div className="tc-pyq-dunle-bas">
        <Simge ad="rotate" boyut="k" />
        <h2>Dünle karşılaştır</h2>
        <label>
          Karşılaştırılan
          <input
            type="datetime-local" value={yerelGirdi(an)} max={yerelGirdi(enGec(simdi))} aria-label="Karşılaştırılan an"
            onChange={(ev) => { const ms = girdiAni(ev.target.value); if (ms !== null && ms <= enGec(simdi)) setAn(ms); }}
          />
        </label>
        <Dugme className="tc-pyq-dunle-kapat" simge="x" onClick={kapat}>Kapat</Dugme>
      </div>
      {okuma.tur === 'okunuyor' && <DurumKutusu durum="yukleniyor" />}
      {okuma.tur === 'hata' && <p className="tc-pyq-dunle-ozet" role="alert">{okuma.ileti}</p>}
      {okuma.tur === 'tamam' && (
        <p className="tc-pyq-dunle-ozet" role="status" data-dunle-kayit={okuma.cevap.kayitVar ? 'var' : 'yok'}>
          {okuma.cevap.kayitVar
            ? `Onaylı plan kaydı var (kayıt ${tarihSaatMetni(okuma.cevap.kayitBasi)} tarihinden beri). Yalnız okur; planı değiştirmez.`
            : okuma.cevap.kayitBasi === null
              ? 'Onaylı plan geçmişinde kayıt yok.'
              : `Bu saatte kayıtlı onaylı plan yok; geçmiş ${tarihSaatMetni(okuma.cevap.kayitBasi)} tarihinden beri tutuluyor.`}
        </p>
      )}
    </section>
  );
}
