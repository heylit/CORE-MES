import { Fragment, useState, type ReactNode } from 'react';
import { useAcilisFormu } from '../../../ortak/veri/acilis-kaydi.ts';
import type { KmKoleksiyonTipleri, KmKoleksiyonu } from './tipler.ts';
import { yeniKimlik, type KmVerisi } from './veri.ts';

export interface AcikKayitDegeri<T> {
  // Formun açıldığı andaki kayıt (sürümüyle); yeni kayıtta null.
  kayit: T | null;
  // Kaydın kimliği: yeni kayıtta da form açık kaldıkça aynıdır, yeniden Kaydet ikinci kayıt açmaz.
  kimlik: string;
  // Form yeni kayıt için açıldı; kayıt bu arada yazılmış olsa da değişmez.
  yeniAcildi: boolean;
  // Kayıt açılıştan sonra değiştiyse vardır: formu güncel kayıttan yeniden kurar.
  yenile: (() => void) | undefined;
  // İki kayıt yazan formda ilk yazımın sonucu: alanlar durur, yeniden Kaydet bu sürümle gider.
  al: (kayit: T) => void;
}

// Akış ekranı arkada yeniler; form ise açıldığı anki kaydı ve onun sürümünü tutar. İkisi ayrılırsa başkasının yazdığı uyarısız silinirdi.
export function AcikKayit<K extends KmKoleksiyonu>({ veri, kol, acilan, onek = kol, children }: {
  veri: KmVerisi; kol: K; acilan: { _id: string } | null; onek?: string; children: (a: AcikKayitDegeri<KmKoleksiyonTipleri[K]>) => ReactNode;
}) {
  type Kayit = KmKoleksiyonTipleri[K];
  const [kimlik] = useState(() => acilan?._id || yeniKimlik(onek));
  const [yeniAcildi] = useState(acilan === null);
  const canli = (veri[kol] as readonly Kayit[]).find((x) => x._id === kimlik) ?? null;
  // Zarf boş olmaz: yeni kaydı bu arada başkası yazmışsa da "Kaydı yenile" çıkar.
  const f = useAcilisFormu({ kayit: canli ?? (acilan as Kayit | null) }, { surumu: (z) => z.kayit?._surum ?? null });
  return <Fragment key={f.anahtar}>{children({ kayit: f.kayit.kayit, kimlik, yeniAcildi, yenile: f.yenile, al: (kayit) => { f.al({ kayit }); } })}</Fragment>;
}
