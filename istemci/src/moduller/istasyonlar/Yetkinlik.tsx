import { useState } from 'react';
import { Bant, Dugme, DurumKutusu, Secim, Sekmeler, useBildirim } from '../../ortak/arayuz/index.ts';
import { useExcelGirisi } from './ExcelGirisi.tsx';
import { useAdresSekmesi } from './ModulTablosu.tsx';
import { merkezBasligi } from './tesisSatirlari.ts';
import { useTopluYaz, type TesisVerisi, type TesisYaz } from './tesisVerisi.ts';
import type { TopluDegisiklik } from './topluYetkinlik.ts';
import { YetkinlikCaprazi } from './YetkinlikCaprazi.tsx';
import { YetkinlikListesi } from './YetkinlikListesi.tsx';

const SEKMELER = ['istasyon', 'makine', 'liste'] as const;

export function Yetkinlik({ v, y, yazabilir }: { v: TesisVerisi; y: TesisYaz; yazabilir: boolean }) {
  const [sekme, sekmeYaz] = useAdresSekmesi(SEKMELER);
  const [merkez, merkezYaz] = useState('');
  // Son toplu değişiklik ya da kaldırılan yetkinlik. Üç sekmede ortaktır: herhangi birinde (Excel girişi de) sonradan yazılan değer onu unutturur
  // ki geri alma arada yapılanı ezmesin.
  const [son, sonYaz] = useState<TopluDegisiklik | null>(null);
  const t = useTopluYaz();
  const { bildir } = useBildirim();
  const excel = useExcelGirisi({ tur: 'yetkinlik', v, yazilirken: () => { sonYaz(null); } });
  if (v.yetkinlikler === null) return <DurumKutusu durum="hata" mesaj="Yetkinlikler alınamadı." yenile={v.yenile} />;
  const geriAl = () => {
    if (son) t.gonder({ yol: '/kisi-yetkinlikleri/toplu', govde: son.geri, tamam: () => { sonYaz(null); bildir('tamam', 'Geri alındı.'); } });
  };
  return (
    <>
      <Sekmeler etiket="Yetkinlik görünümü" secili={sekme} sec={sekmeYaz}
        sekmeler={[{ anahtar: 'istasyon', baslik: 'Kişi × istasyon' }, { anahtar: 'makine', baslik: 'Kişi × makine' }, { anahtar: 'liste', baslik: 'Liste' }]} />
      {son && (
        <div className="tc-ist-geri">
          <Bant ton="tamam" eylem={<Dugme simge="back" yukleniyor={t.mesgul} onClick={geriAl}>Geri al</Dugme>}>
            {son.sonuc}
            {t.ret && <span role="alert" className="tc-ist-hata"> Geri alınamadı: {t.ret.ileti}</span>}
          </Bant>
        </div>
      )}
      {sekme === 'liste' ? <YetkinlikListesi v={v} y={y} yazabilir={yazabilir} yazildi={() => { sonYaz(null); }} /> : (
        <YetkinlikCaprazi key={sekme} tur={sekme} v={v} y={y} t={t} yazabilir={yazabilir} merkez={merkez} sonDegisiklik={sonYaz} excel={excel.secenek}
          merkezSecimi={(
            <div className="tc-ist-etiketsiz">
              <Secim etiket="İş merkezi" bosSecenek="Bütün iş merkezleri" value={merkez} onChange={(o) => { merkezYaz(o.target.value); }}
                secenekler={v.merkezler.filter((m) => m.aktif).map((m) => ({ deger: String(m.id), baslik: merkezBasligi(m) }))} />
            </div>
          )} />
      )}
      <p className="tc-ist-ipucu">
        Sayı düzeydir: 1 hiç bilmez, 5 çok iyi bilir; 3 ve altı gözetimle çalışır (göz.), işi engellenmez. Var: düzeyi girilmemiş. Doldu: süresi dolmuş, iş başlatmaz.
        {sekme === 'makine' && ' Makinesi seçilmeyen istasyonda plan istasyon yetkinliğine bakar.'} Aynı anda en çok tezgâh Personel'de yazılır.
      </p>
      {excel.pencere}
    </>
  );
}
