import { useQuery } from '@tanstack/react-query';
import type { AlternatifKullanimlariCevabi } from '#paylasilan/sozlesme/emir-alternatifleri.ts';
import type { AlternatifOnayi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { DurumKutusu } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { MALZEMELER_YENI } from '../veri.ts';

// 4280 D6a iz: alternatif kartının emirlerdeki kullanımı (emir, kart, miktar, onay, kaynak). Miktar onayın kalanından düşülen
// kullanımdır (sunucu aynı hesabı yapar). Ayrıntı müşteri onayı bilgisidir: yalnız tanım yazan ya da emirde alternatif seçen görür (d3-1).
export const kullanimAnahtari = (setId: number) => [...MALZEMELER_YENI, 'alternatifler', 'kullanim', setId] as const;

export function useIzGorur(): boolean {
  const islemler = useOturum().data?.islemler ?? [];
  return islemler.includes('malzemeler.tanim-yaz') || islemler.includes('uretim-emirleri.duzenle');
}

export function useAlternatifKullanimlari(setId: number | null, acik = true) {
  const gorur = useIzGorur();
  return useQuery({
    queryKey: kullanimAnahtari(setId ?? 0), enabled: gorur && acik && setId !== null,
    queryFn: () => api.get<AlternatifKullanimlariCevabi>(`/uretim-emirleri/alternatif-kullanimlari?setId=${String(setId ?? 0)}`),
  });
}

const miktar = (m: string): string => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 3 });

// Onay başına kullanılan miktar (iz listesinden); onaysız satırlar sayılmaz.
export function onayKullanimlari(v: AlternatifKullanimlariCevabi | undefined): Map<number, number> {
  const m = new Map<number, number>();
  for (const x of v?.satirlar ?? []) if (x.onayId !== null) m.set(x.onayId, (m.get(x.onayId) ?? 0) + Number(x.kullanim));
  return m;
}
export const kullanimMetni = (n: number): string => miktar(String(n));

export function KullanimIzi({ setId, onaylar }: { setId: number; onaylar: readonly AlternatifOnayi[] }) {
  const q = useAlternatifKullanimlari(setId);
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Kullanım izi okunamadı.')} yenile={() => { void q.refetch(); }} />;
  const v = q.data;
  const onayNo = new Map(onaylar.map((o) => [o.id, o.onayNo]));
  const emirSayisi = new Set(v.satirlar.map((x) => x.emirId)).size;
  return (
    <div className="tc-kalt-iz">
      <span className="tc-alt-soluk" role="status">
        {v.satirlar.length === 0 ? 'Henüz kullanılmadı.' : `${String(emirSayisi)} emirde kullanıldı · toplam ${miktar(v.toplam)}`}
      </span>
      {v.satirlar.length > 0 && (
        <ul className="tc-kalt-liste" aria-label="Kullanım izi">
          {v.satirlar.map((x) => (
            <li key={`${String(x.emirId)}:${x.anaKod}`} className="tc-kalt-satir">
              <span className="mono">{x.emirNo}</span>
              <span className="tc-kalt-ad-metin">
                {[`${x.anaKod} yerine ${x.alternatifKod}`, miktar(x.kullanim), x.onayId === null ? null : `onay ${onayNo.get(x.onayId) ?? `#${String(x.onayId)}`}`,
                  x.kaynak, tarihSaatMetni(x.zaman)].filter((p) => p !== null).join(' · ')}
              </span>
            </li>
          ))}
          {v.satirlar.length >= 200 && <li className="tc-alt-soluk">Son 200 kullanım gösterilir.</li>}
        </ul>
      )}
    </div>
  );
}
