import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { DurumKutusu, kisaParca, Sekmeler, type Sutun } from '../../ortak/arayuz/index.ts';
import { Ekipler } from './Ekipler.tsx';
import { Kisiler, type KisiYetkisi } from './Kisiler.tsx';
import { kadroSatirlari, type KadroSatiri } from './kisiSatirlari.ts';
import { ModulTablosu, useAdresSekmesi } from './ModulTablosu.tsx';
import { TAKVIM_ANAHTARI, type TesisVerisi, type TesisYaz } from './tesisVerisi.ts';

function VardiyaKadrosu({ v, takvim }: { v: TesisVerisi; takvim: TakvimCevabi }) {
  const satirlar = useMemo(() => kadroSatirlari(v, takvim), [v, takvim]);
  const vardiyalar = useMemo(() => takvim.vardiyalar.filter((x) => x.aktif), [takvim]);
  const sutunlar = useMemo((): Sutun<KadroSatiri>[] => [
    { anahtar: 'merkez', baslik: 'İş merkezi', sabit: 'sol', hucre: (r) => r.merkez },
    ...vardiyalar.map((x): Sutun<KadroSatiri> => ({ anahtar: `v${String(x.id)}`, baslik: `${x.ad} ${x.baslangic}-${x.bitis}`, hizala: 'sag', mono: true, hucre: (r) => r.vardiyalar.get(x.id)?.length ?? 0 })),
    { anahtar: 'toplam', baslik: 'Toplam', hizala: 'sag', mono: true, hucre: (r) => r.toplam },
  ], [vardiyalar]);
  return (
    <>
      <ModulTablosu<KadroSatiri>
        ad="Vardiya kadrosu" anahtar="istasyonlar-kadro" satirlar={satirlar} sutunlar={sutunlar} satirAnahtari={(r) => `merkez:${String(r.id)}`} yerTutucu="İş merkezi"
        cip="" cipDegistir={() => {}} cipler={[{ deger: '', baslik: 'Hepsi', uyar: () => true, sayi: satirlar.length }]} bosMesaj="İş merkezine atanmış kişi yok."
        ayrinti={(r) => (
          <dl className="tc-ist-kadro">
            {vardiyalar.map((x) => <div key={x.id}><dt>{x.ad}</dt><dd>{r.vardiyalar.get(x.id)?.join(', ') || 'Kimse yok'}</dd></div>)}
          </dl>
        )}
        kisa={(r) => ({ baslik: kisaParca(r.merkez, 'merkez'), satirlar: vardiyalar.map((x) => [kisaParca(`${x.ad}: ${String(r.vardiyalar.get(x.id)?.length ?? 0)}`, `v${String(x.id)}`)]) })}
      />
      <p className="tc-ist-ipucu">Vardiyası seçilmeyen kişi iş merkezinin bütün açık vardiyalarında sayılır; toplamda bir kez yazar.</p>
    </>
  );
}

const SEKMELER = ['kisiler', 'ekipler', 'kadro'] as const;
export function Personel({ v, y, yetki, ekipYazabilir }: { v: TesisVerisi; y: TesisYaz; yetki: KisiYetkisi; ekipYazabilir: boolean }) {
  const istemci = useQueryClient();
  const [sekme, sekmeYaz] = useAdresSekmesi(SEKMELER);
  return (
    <>
      <Sekmeler etiket="Personel" secili={sekme} sekmeler={[{ anahtar: 'kisiler', baslik: 'Kişiler' }, { anahtar: 'ekipler', baslik: 'Ekipler' }, { anahtar: 'kadro', baslik: 'Vardiya kadrosu' }]}
        sec={(s) => {
          // Kadro atamadan da değişir; atama komutları takvimi tazelemez.
          if (s === 'kadro') void istemci.invalidateQueries({ queryKey: TAKVIM_ANAHTARI });
          sekmeYaz(s);
        }} />
      {sekme === 'kisiler' && <Kisiler v={v} y={y} yetki={yetki} />}
      {sekme === 'ekipler' && <Ekipler v={v} yazabilir={ekipYazabilir} />}
      {sekme === 'kadro' && (v.takvim ? <VardiyaKadrosu v={v} takvim={v.takvim} /> : <DurumKutusu durum="hata" mesaj="Vardiya bilgisi alınamadı; Vardiya sayfasını görme yetkiniz olmayabilir." />)}
    </>
  );
}
