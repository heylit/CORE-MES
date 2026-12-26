import type { HizSatiri, PerformansAyrintisi, PerformansTuru } from '#paylasilan/sozlesme/performans.ts';
import { BilgiListesi, DurumKutusu, Pencere, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { CizgiGrafik } from './CizgiGrafik.tsx';
import { FARK_TONU, HIZ_ACIKLAMASI, farkMetni, satirAdi, sureYaz, surumYaz } from './hiz-yorumu.ts';
import { usePerformansAyrintisi } from './hiz-sorgusu.ts';
import { gunluSaat } from './izleme-yorumu.ts';
import { sayiMetni } from './performans.ts';
import './sorun.css';

// `gun` takvim günüdür: tarayıcının saat dilimi günü kaydırmasın.
const gunAni = (gun: string): Date => new Date(`${gun}T00:00:00`);
const gunEtiketi = (an: Date): string => `${String(an.getDate()).padStart(2, '0')}.${String(an.getMonth() + 1).padStart(2, '0')}`;

// Saniyeyi aşan süre saniyeyle çizilir: eksende beş haneli milisaniye sığmaz.
function GunGrafigi({ gunler }: { gunler: PerformansAyrintisi['gunler'] }) {
  const saniye = gunler.some((g) => (g.olcu.sureMs ?? 0) >= 1000);
  const noktalar = gunler.map((g) => ({ an: gunAni(g.gun), deger: g.olcu.sureMs === null || !saniye ? g.olcu.sureMs : g.olcu.sureMs / 1000 }));
  return (
    <div className="tc-hiz-grafik">
      <CizgiGrafik baslik="Son 14 gün" aciklama={`günün süresi, ${saniye ? 'sn' : 'ms'}`} birim={saniye ? ' sn' : ' ms'} etiket={gunEtiketi} seriler={[{ ad: 'Süre', ton: 'birinci', noktalar }]} />
    </div>
  );
}

type SurumSatiri = PerformansAyrintisi['surumler'][number];

function surumSutunlari(tur: PerformansTuru, simdi: number): readonly Sutun<SurumSatiri>[] {
  return [
    { anahtar: 'surum', baslik: 'Sürüm', mono: true, kirilmaz: true, hucre: (s) => surumYaz(s) },
    { anahtar: 'ilk', baslik: 'İlk ölçüm', kartta: true, kirilmaz: true, hucre: (s) => gunluSaat(s.ilkOlcum, simdi) },
    { anahtar: 'sure', baslik: 'Süre', kartta: true, hizala: 'sag', kirilmaz: true, hucre: (s) => sureYaz(s.olcu.sureMs) },
    { anahtar: 'sayi', baslik: tur === 'ekran' ? 'Açılış' : 'İstek', kartta: true, hizala: 'sag', hucre: (s) => sayiMetni(s.olcu.sayi) },
    { anahtar: 'hata', baslik: 'Hata', kartta: true, hizala: 'sag', hucre: (s) => sayiMetni(s.olcu.hata) },
  ];
}

export function HizPenceresi({ tur, satir, kapat, simdi }: { tur: PerformansTuru; satir: HizSatiri; kapat: () => void; simdi: number }) {
  const q = usePerformansAyrintisi(tur, satir);
  const { bu } = satir;
  return (
    <Pencere acik kapat={kapat} baslik={satirAdi(satir)} tur="yan" genis>
      <div className="tc-sorun-ayrinti">
        <p className="tc-sorun-durum"><Rozet ton={FARK_TONU[satir.fark]}>{farkMetni(satir)}</Rozet>{tur === 'ekran' && <span className="mono">{satir.yol}</span>}</p>
        <p className="tc-sistem-soluk">{HIZ_ACIKLAMASI[tur]}</p>
        <BilgiListesi satirlar={[
          ['Bu sürüm', sureYaz(bu.sureMs)],
          ['Önceki sürüm', sureYaz(satir.onceki?.sureMs)],
          ...(tur === 'ekran'
            ? [['Açılış', sayiMetni(bu.sayi)], ['Açılamadı ya da süresi doldu', sayiMetni(bu.hata)], ['Açılmadan çıkıldı', bu.terk === null ? '—' : sayiMetni(bu.terk)]] as const
            : [['Ortalama', sureYaz(bu.ortalamaMs)], ['İstek', sayiMetni(bu.sayi)], ['Sunucu hatası', sayiMetni(bu.hata)], ['İstek başına sorgu', bu.sorguIstekBasina === null ? '—' : sayiMetni(bu.sorguIstekBasina)]] as const),
        ]} />
        {q.isError ? <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} /> : q.data === undefined ? <DurumKutusu durum="yukleniyor" /> : (
          <>
            <GunGrafigi gunler={q.data.gunler} />
            <section>
              <h3 className="tc-sistem-baslik">Son sürümler</h3>
              <Tablo etiket="Son sürümler" sutunlar={surumSutunlari(tur, simdi)} satirlar={q.data.surumler} satirAnahtari={(s) => s.commit ?? 'bilinmiyor'} />
            </section>
          </>
        )}
      </div>
    </Pencere>
  );
}
