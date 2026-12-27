import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Menu } from '../../ortak/arayuz/index.ts';
import { ExcelPenceresi } from '../../ortak/excel/ExcelPenceresi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { tesisTanimi, tesisYaz, yetkinlikTanimi, yetkinlikYaz } from './excel.ts';
import type { TesisVerisi } from './tesisVerisi.ts';

// Excel ile toplu giriş (2627): bölümün ⋯ menüsünde, yalnız yazma yetkisi olana (Arayüz 1). Tesis dosyası iş merkezi, istasyon ve makineyi birlikte taşır.
// Ekran `secenek`i kendi menüsüne koyar, `pencere`yi çizer.
export function useExcelGirisi({ tur, v, yazilirken }: { tur: 'tesis' | 'yetkinlik'; v: TesisVerisi; yazilirken?: (() => void) | undefined }) {
  const [acik, acikYaz] = useState(false);
  const istemci = useQueryClient();
  const tanim = useMemo(() => (!acik || v.yukleniyor ? null : tur === 'tesis' ? tesisTanimi(v) : yetkinlikTanimi(v)), [acik, tur, v]);
  return {
    secenek: { anahtar: 'excel', baslik: 'Excel ile toplu giriş', simge: 'file' as const, sec: () => acikYaz(true) },
    pencere: acik && (
      <ExcelPenceresi
        tanim={tanim}
        kapat={() => acikYaz(false)}
        yaz={async (satirlar, istekKimligi) => {
          yazilirken?.();
          const sonuc = tur === 'tesis' ? await tesisYaz(satirlar, istekKimligi) : await yetkinlikYaz(satirlar);
          await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
          return sonuc;
        }}
      />
    ),
  };
}

export function ExcelMenusu({ tur, v, bolum, yazilirken }: { tur: 'tesis' | 'yetkinlik'; v: TesisVerisi; bolum: string; yazilirken?: () => void }) {
  const excel = useExcelGirisi({ tur, v, yazilirken });
  return (
    <>
      <Menu etiket={`${bolum}: diğer işlemler`} ipucu="Diğer işlemler" ogeler={[excel.secenek]} />
      {excel.pencere}
    </>
  );
}
