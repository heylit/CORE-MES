import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KaynakBalonu, KaynakKatman, Katman, KatmanBolumu, KatmanKaynagi, KatmanlarCevabi, KatmanOgesi } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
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

// 4184-3: başka ekrandan gelen salt okunur katmanlar bölüm katmanlarının altında; anahtar kaynağın anahtarıdır (kimlikle çakışmaz).
export const KAYNAK_ADI: Readonly<Record<KatmanKaynagi, string>> = { 'kalite-merkezi': 'Kalite Merkezi', toplanti: 'Toplantı' };
const KAYNAK_RENGI: Readonly<Record<KatmanKaynagi, KatmanRengi>> = { 'kalite-merkezi': 'done', toplanti: 'stop' };
export const kaynakOzeti = (k: KaynakKatman): KatmanOzeti => ({
  anahtar: k.anahtar, ad: k.kaynak === 'toplanti' ? `Toplantı · ${k.ad}` : `Kalite · ${k.ad}`, alt: k.alt,
  renk: KAYNAK_RENGI[k.kaynak], tur: 'isaret', duzenler: false, kaynak: KAYNAK_ADI[k.kaynak],
});

// Görüntüleyiciye yalnız görünen katmanların öğeleri ve balonları gider; "Yalnız kök"te hiçbiri.
export function gorunenOgeler(katmanlar: readonly Katman[], gorunum: KatmanGorunumu, kaynakli: readonly KaynakKatman[] = []): KatmanOgesi[] {
  const acik = new Set(gorunenler(gorunum, [...katmanlar.map((k) => ({ anahtar: String(k.id) })), ...kaynakli]));
  return [...katmanlar.filter((k) => acik.has(String(k.id))).flatMap((k) => k.ogeler), ...kaynakli.filter((k) => acik.has(k.anahtar)).flatMap((k) => k.ogeler)];
}
export function gorunenBalonlar(katmanlar: readonly Katman[], gorunum: KatmanGorunumu, kaynakli: readonly KaynakKatman[]): KaynakBalonu[] {
  const acik = new Set(gorunenler(gorunum, [...katmanlar.map((k) => ({ anahtar: String(k.id) })), ...kaynakli]));
  return kaynakli.filter((k) => acik.has(k.anahtar)).flatMap((k) => k.balonlar);
}

export function useKatmanlar(belgeId: number, revizyonId: number, acik: boolean) {
  const sorgu = useQuery({
    queryKey: anahtarlar.katmanlar(belgeId, revizyonId),
    queryFn: () => api.get<KatmanlarCevabi>(`/cizimler/${String(belgeId)}/revizyonlar/${String(revizyonId)}/katmanlar`),
    enabled: acik,
  });
  const [gorunum, gorunumYaz] = useState<KatmanGorunumu>(gorunumBaslat);
  const katmanlar = sorgu.data?.katmanlar ?? [];
  const kaynakli = sorgu.data?.kaynakli ?? [];
  const ozetler = [...katmanlar.map(katmanOzeti), ...kaynakli.map(kaynakOzeti)];
  const ogeler = gorunenOgeler(katmanlar, gorunum, kaynakli);
  const balonlar = gorunenBalonlar(katmanlar, gorunum, kaynakli);
  return { sorgu, gorunum, gorunumYaz, ozetler, ogeler, balonlar };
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
