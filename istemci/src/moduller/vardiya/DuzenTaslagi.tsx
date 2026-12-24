import type { ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DuzeltmeSatiri, OfisMesaisiCevabi, TakvimCevabi, VardiyaPersoneliCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { tarihMetni } from './gosterim.ts';
import type { Komut, Yazici } from './komut.ts';
import { duzeltmeSatirlari, satirMetni, taslagaUygula } from './taslak.ts';
import type { DuzenTaslagi } from './taslak-deposu.ts';

// Geçmişi düzeltme ve ileri tarihli değişiklik aynı ekranı başka bir günün düzeniyle açar; ikisinin ortak parçaları.
export type Icerik = (t: TakvimCevabi, y: Yazici) => ReactNode;
export type TaslakDegistir = (yeni: (t: DuzenTaslagi) => Partial<DuzenTaslagi>) => void;

// Pencerede ve listede satırların başı yazılır; gerisi sayıyla söylenir.
const GORUNEN_SATIR = 8;
export const anYaz = (an: string): string => { const z = tesisSaati(Date.parse(an)); return `${tarihMetni(z.slice(0, 10))} ${z.slice(11)}`; };

export function SatirListesi({ metinler, gorunen = GORUNEN_SATIR }: { metinler: readonly string[]; gorunen?: number }) {
  return (
    <ul className="tc-vr-degisenler">
      {metinler.slice(0, gorunen).map((m) => <li key={m}>{m}</li>)}
      {metinler.length > gorunen && <li className="tc-vr-ipucu">ve {(metinler.length - gorunen).toLocaleString('tr-TR')} kayıt daha</li>}
    </ul>
  );
}

// Seçilen günün düzeni, üstüne taslaktaki değişiklikler ve ikisinin farkı olan satırlar. Ekranın komutları sunucuya gitmez, taslağa yazılır.
export function useGunTaslagi({ acik, degistir, gecerliGun, mesgul }: { acik: DuzenTaslagi; degistir: TaslakDegistir; gecerliGun: boolean; mesgul: boolean }) {
  const istemci = useQueryClient();
  const { komutlar, ilkGun } = acik;
  const gunu = useQuery({ queryKey: anahtarlar.gununTakvimi(ilkGun), queryFn: () => api.get<TakvimCevabi>(`/vardiya-takvimi?tarih=${ilkGun}`), enabled: gecerliGun });
  const taslak = gunu.data && komutlar.reduce(taslagaUygula, gunu.data);
  const satirlar = gunu.data && taslak ? duzeltmeSatirlari(gunu.data, taslak) : [];
  const ekle = (k: Komut) => degistir((t) => ({ komutlar: [...t.komutlar, k] }));
  const y: Yazici = { taslak: true, isPending: mesgul, mutate: (k, sonuc) => { ekle(k); sonuc?.onSuccess?.(); }, mutateAsync: (k) => { ekle(k); return Promise.resolve(); } };
  // Kişi ve departman adı ekranda açık olan listeden gelir; ayrı istek atılmaz.
  const hedefAdi = (s: DuzeltmeSatiri): string | null => {
    const personel = istemci.getQueryData<VardiyaPersoneliCevabi>(anahtarlar.personel)?.personel;
    const ofis = istemci.getQueryData<OfisMesaisiCevabi>(anahtarlar.ofisMesaisi);
    switch (s.tur) {
      case 'varsayilan': return null;
      case 'matris': return taslak?.isMerkezleri.find((m) => m.id === s.hedefId)?.ad ?? null;
      case 'kisi': return [...(personel ?? []), ...(ofis?.personel ?? [])].find((p) => p.kisiId === s.hedefId)?.ad ?? null;
      case 'departman': return ofis?.departmanlar.find((d) => d.no === s.hedefId)?.ad ?? null;
      case 'vardiya': case 'vardiya-gunu': return taslak?.vardiyalar.find((v) => v.id === s.hedefId)?.ad ?? null;
    }
  };
  return { gunu, taslak, satirlar, y, metinler: satirlar.map((s) => satirMetni(s, hedefAdi(s), taslak?.vardiyalar ?? [])) };
}
