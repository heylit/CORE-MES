import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Katman, KatmanBolumu, KatmanlarCevabi, KatmanOgesi } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import { DurumKutusu } from '../../../ortak/arayuz/index.ts';
import { KatmanPaneli } from '../../../ortak/cizim/KatmanPaneli.tsx';
import { gorunenler, gorunumBaslat, type KatmanGorunumu, type KatmanOzeti, type KatmanRengi } from '../../../ortak/cizim/isaret/katmanlar.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { zamanMetni } from '../gosterim.ts';

// 4184 (yerleşim A): kök revizyonun katmanları. Panel görünümü seçer; görüntüleyici yalnız görünen katmanların öğelerini çizer.
export const BOLUM_ADI: Readonly<Record<KatmanBolumu, string>> = {
  kalite: 'Kalite', 'satin-alma': 'Satın alma', uretim: 'Üretim', teklif: 'Teklif', cizim: 'Çizim',
};
export const BOLUM_RENGI: Readonly<Record<KatmanBolumu, KatmanRengi>> = {
  kalite: 'done', 'satin-alma': 'hold', uretim: 'run', teklif: 'cmm', cizim: 'grafik',
};

export const katmanOzeti = (k: Katman): KatmanOzeti => ({
  anahtar: String(k.id),
  ad: `${BOLUM_ADI[k.bolum]} · ${k.ad}`,
  alt: `${String(k.ogeler.length)} öğe · ${k.acan.ad || 'bilinmiyor'} · ${zamanMetni(k.guncellendi ?? k.acildi)}`,
  renk: BOLUM_RENGI[k.bolum],
  tur: k.tur,
  duzenler: k.duzenler,
});

// Görüntüleyiciye yalnız görünen katmanların öğeleri gider; "Yalnız kök"te hiçbiri.
export function gorunenOgeler(katmanlar: readonly Katman[], gorunum: KatmanGorunumu): KatmanOgesi[] {
  const acik = new Set(gorunenler(gorunum, katmanlar.map((k) => ({ anahtar: String(k.id) }))));
  return katmanlar.filter((k) => acik.has(String(k.id))).flatMap((k) => k.ogeler);
}

export function useKatmanlar(belgeId: number, revizyonId: number, acik: boolean) {
  const sorgu = useQuery({
    queryKey: anahtarlar.katmanlar(belgeId, revizyonId),
    queryFn: () => api.get<KatmanlarCevabi>(`/cizimler/${String(belgeId)}/revizyonlar/${String(revizyonId)}/katmanlar`),
    enabled: acik,
  });
  const [gorunum, gorunumYaz] = useState<KatmanGorunumu>(gorunumBaslat);
  const katmanlar = sorgu.data?.katmanlar ?? [];
  const ozetler = katmanlar.map(katmanOzeti);
  const ogeler = gorunenOgeler(katmanlar, gorunum);
  return { sorgu, gorunum, gorunumYaz, ozetler, ogeler };
}

export function KatmanKarti({ kokAdi, k }: { kokAdi: string; k: ReturnType<typeof useKatmanlar> }) {
  if (k.sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(k.sorgu.error, 'Katmanlar alınamadı')} yenile={() => { void k.sorgu.refetch(); }} />;
  if (!k.sorgu.data) return <DurumKutusu durum="yukleniyor" mesaj="Katmanlar okunuyor" />;
  return (
    <KatmanPaneli
      kokAdi={kokAdi} katmanlar={k.ozetler} gorunum={k.gorunum} degisti={k.gorunumYaz}
      not="Eski türev belgeler ayrı belge olarak kalır; revizyon ağacında görünür."
    />
  );
}
